// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Chương trình máy chủ: nạp chương trình @_x (.lenh hoặc .wasm) vào lõi Verilog trên bo qua cáp USB nối tiếp (vỏ fpga/vo_uart.v),
// chạy một hàm, đọc kết quả, so với Node. Chỉ dùng Node và lệnh stty có sẵn (Linux, Raspberry Pi, macOS); không thư viện ngoài.
// Host program: loads an @_x program (.lenh or .wasm) into the Verilog core on a board over a USB serial cable (wrapper
// fpga/vo_uart.v), runs one function, reads the result, compares with Node. Node and stty only; no outside libraries.
//
//   node verilog/fpga/may-chu.js <tệp.lenh|tệp.wasm> <hàm> [đối số...] --cong /dev/ttyUSB1 [--baud 115200] [--chi-i32]
//        [--tham-so ROM_AW=8,MEM_AW=6,...]   tham số đúng như lúc dựng tệp nạp bo / parameters exactly as the bitstream was built
//   --mo-phong <tệp.hex>: không mở cổng, chỉ ghi dòng byte cho fpga/tb_uart.v / no port, only write the byte stream
"use strict";
const fs = require("fs"), path = require("path"), cp = require("child_process");
const { assemble } = require("../../src/ghep.js");
const { load } = require("../nap.js");

// Tham số mặc định của vỏ, khớp fpga/vo_uart.v / the wrapper's default parameters
const MAC_DINH = { ROM_AW: 8, MEM_AW: 6, VS_AW: 4, NF_AW: 2, TB_AW: 2, TY_AW: 2 };

// Kiểm chương trình vừa vỏ; không vừa thì báo, không đoán. / Check the program fits the wrapper; refuse otherwise.
function kiemVua(mod, ts) {
  const loi = [], n = k => 2 ** ts[k];
  if (mod.rom.length > n("ROM_AW")) loi.push(`ROM ${mod.rom.length} byte, vỏ có ${n("ROM_AW")} (ROM_AW) / ROM too large`);
  if (mod.fns.length > n("NF_AW")) loi.push(`${mod.fns.length} hàm, vỏ có ${n("NF_AW")} (NF_AW) / too many functions`);
  if (mod.memLimit > n("MEM_AW")) loi.push(`bộ nhớ ${mod.memLimit} byte, vỏ có ${n("MEM_AW")} (MEM_AW) / memory too large`);
  if (mod.tbl.length > n("TB_AW")) loi.push(`bảng ${mod.tbl.length} ô, vỏ có ${n("TB_AW")} (TB_AW) / table too large`);
  if (mod.tyc.length > n("TY_AW")) loi.push(`${mod.tyc.length} kiểu, vỏ có ${n("TY_AW")} (TY_AW) / too many types`);
  return loi;
}

// Dòng byte cho một mô-đun và các lời gọi. / Byte stream for a module and its calls.
// calls: [{ fn, args: [BigInt...] }]; đối số chỉ 32 bit vì cổng nạp 32 bit / args 32-bit only: the load port is 32 bits
function taoDong(mod, calls, ts) {
  const loi = kiemVua(mod, ts);
  const b = [];
  const L = (sel, a, d) => { b.push(0x4c, sel); for (const v of [a, d]) for (let i = 0; i < 4; i++) b.push(Number((BigInt(v) >> BigInt(8 * i)) & 0xffn)); };
  mod.rom.forEach((x, i) => L(0, i, x));
  mod.fns.forEach((f, i) => [f.start, f.np, f.nl, f.nr].forEach((v, j) => L(1, i * 4 + j, v)));
  [mod.memLimit, mod.fns.length, mod.tblSize, 0].forEach((v, i) => L(2, i, v));
  mod.tbl.forEach((v, i) => L(5, i, v));
  mod.fty.forEach((v, i) => L(6, i, v));
  mod.tyc.forEach((v, i) => L(7, i, v));
  for (const c of calls) {
    if (c.args.length > 2 ** ts.VS_AW) loi.push(`${c.args.length} đối số, ngăn xếp có ${2 ** ts.VS_AW} ô / too many arguments`);
    const pt = mod.fns[c.fn].pt;                                 // i32 lấy 32 bit thấp; i64 phải vừa 32 bit không dấu / i64 must fit 32 bits unsigned
    c.args.forEach((a, k) => { if (pt[k] === 0x7e && BigInt.asUintN(64, BigInt(a)) >> 32n) loi.push(`đối số i64 ${a} quá 32 bit: cổng nạp chỉ 32 bit / i64 argument wider than 32 bits`); });
    if (mod.memLimit) { b.push(0x5a); mod.mem.forEach((x, i) => { if (x) L(3, i, x); }); }   // xóa rồi nạp bộ nhớ đầu / clear, then the data
    c.args.forEach((a, k) => L(4, k, BigInt.asUintN(32, BigInt(a))));
    b.push(0x52, c.fn, c.args.length);
  }
  if (loi.length) throw new Error("không vừa vỏ / does not fit the wrapper:\n  " + [...new Set(loi)].join("\n  "));
  return Buffer.from(b);
}

// Đọc các câu trả lời 11 byte 'K' trap has r0..r7. / Parse the 11-byte replies.
function docTraLoi(rx) {
  const out = []; let i = 0;
  while (i < rx.length) {
    if (rx[i] === 0x2e) { i++; continue; }                     // '.' sau lệnh xóa / ack of a clear
    if (rx[i] !== 0x4b || i + 11 > rx.length) throw new Error("trả lời hỏng ở byte " + i + " / bad reply");
    let r = 0n; for (let j = 0; j < 8; j++) r |= BigInt(rx[i + 3 + j]) << BigInt(8 * j);
    out.push(rx[i + 1] ? { bay: rx[i + 1] } : { kq: rx[i + 2] ? r.toString() : null });
    i += 11;
  }
  return out;
}

// Cổng nối tiếp thật: stty đặt tốc độ, đọc có hạn chờ 5 giây. / Real serial port: stty sets the speed, reads time out after 5 s.
function moCong(cong, baud) {
  const f = process.platform === "darwin" ? "-f" : "-F";
  const r = cp.spawnSync("stty", [f, cong, String(baud), "raw", "-echo", "cs8", "-cstopb", "-parenb", "-ixon", "-ixoff", "-crtscts", "min", "0", "time", "50"], { encoding: "utf8" });
  if (r.status !== 0) throw new Error("stty lỗi / failed: " + r.stderr);
  const fd = fs.openSync(cong, "r+");
  const doc = n => { const b = Buffer.alloc(n); let k = 0; while (k < n) { const m = fs.readSync(fd, b, k, n - k, null); if (m === 0) throw new Error(`bo không trả lời sau 5 giây (mới nhận ${k}/${n} byte) / no reply`); k += m; } return b; };
  const ghi = b => { let k = 0; while (k < b.length) k += fs.writeSync(fd, b, k, b.length - k); };
  return { doc, ghi, dong: () => fs.closeSync(fd) };
}
// Gửi dòng byte, chờ trả lời đúng chỗ như tb_uart.v. / Send the stream, waiting for replies where tb_uart.v does.
function chayTrenBo(cong, dong) {
  cong.ghi(Buffer.from("P")); if (cong.doc(1)[0] !== 0x70) throw new Error("bo không đáp lệnh hỏi thăm 'P' / no reply to ping");
  const rx = [];
  for (let p = 0; p < dong.length;) {
    const c = dong[p];
    if (c === 0x4c) { cong.ghi(dong.subarray(p, p + 10)); p += 10; }
    else if (c === 0x5a) { cong.ghi(dong.subarray(p, p + 1)); p += 1; rx.push(...cong.doc(1)); }
    else if (c === 0x52) { cong.ghi(dong.subarray(p, p + 3)); p += 3; rx.push(...cong.doc(11)); }
    else throw new Error("dòng byte hỏng / bad stream");
  }
  return docTraLoi(Buffer.from(rx));
}

module.exports = { taoDong, docTraLoi, kiemVua, MAC_DINH };

if (require.main === module) {
  const a = process.argv.slice(2), opt = {}, pos = [];
  for (let i = 0; i < a.length; i++) {
    if (a[i] === "--chi-i32") opt.chiI32 = true;
    else if (a[i].startsWith("--")) opt[a[i].slice(2)] = a[++i];
    else pos.push(a[i]);
  }
  const [tep, ham, ...doiSo] = pos;
  if (!tep || !ham || (!opt.cong && !opt["mo-phong"])) {
    console.error("dùng / usage: node verilog/fpga/may-chu.js <tệp.lenh|tệp.wasm> <hàm> [đối số...] --cong /dev/ttyUSB1 [--baud 115200] [--chi-i32] [--tham-so ROM_AW=8,...] | --mo-phong out.hex");
    process.exit(2);
  }
  const ts = { ...MAC_DINH };
  for (const kv of (opt["tham-so"] || "").split(",").filter(Boolean)) { const [k, v] = kv.split("="); if (!(k in ts)) throw new Error("tham số lạ / unknown parameter " + k); ts[k] = +v; }
  const bytes = tep.endsWith(".wasm") ? fs.readFileSync(tep) : assemble(fs.readFileSync(tep, "utf8")).bytes;
  const mod = load(bytes, { chiI32: !!opt.chiI32 });
  const fn = mod.exports[ham]; if (fn === undefined) throw new Error("không có hàm xuất / no exported function " + ham);
  const dong = taoDong(mod, [{ fn, args: doiSo.map(BigInt) }], ts);
  if (opt["mo-phong"]) { fs.writeFileSync(opt["mo-phong"], [...dong].map(x => x.toString(16).padStart(2, "0")).join("\n") + "\n"); console.log(dong.length); process.exit(0); }
  const cong = moCong(opt.cong, +(opt.baud || 115200));
  let r; try { r = chayTrenBo(cong, dong)[0]; } finally { cong.dong(); }
  const { runNode } = require("../chay.js");
  const nd = runNode(bytes, ham, doiSo, mod.fns[fn].pt);
  const s = x => x.bay ? `bẫy / trap ${x.bay}` : x.kq === null ? "không kết quả / no result" : x.kq;
  console.log(`bo / board: ${s(r)}\nNode:       ${s(nd)}\n${JSON.stringify(r) === JSON.stringify(nd) ? "✓ khớp / match" : "✗ lệch / differ"}`);
  process.exit(JSON.stringify(r) === JSON.stringify(nd) ? 0 : 1);
}
