// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Nấc 1: cắt lõi Verilog theo bài. Đọc bài, xem nó dùng những mã lệnh nào, rồi sinh một atx_core chỉ còn mạch của các mã đó.
// Level 1: trim the Verilog core to a program: find which opcodes it uses and emit an atx_core with only their circuits.
//
//   node verilog/rieng/cat.js tệp.lenh [hàm] > loi-rieng.v
//
// Cách làm: không viết lại lõi, chỉ sửa hằng số trong chữ của chia.v, alu.v, loi.v. Mã không dùng 8'hXX thành 9'h1XX, số 9 bit mà
// op 8 bit không bao giờ bằng, nên Yosys tự bỏ mạch đứng sau nó. Trạng thái không tới được cũng vậy (5 bit thành 6 bit). Tập đủ
// mã thì mạch y như lõi gốc. Đầu ra vẫn là atx_core cùng cổng, nên thay thẳng vào fpga/vo.v, fpga/vo_uart.v, tb.v.
// How: the core is not rewritten, only constants in the text of chia.v, alu.v, loi.v change. An unused opcode 8'hXX becomes 9'h1XX,
// a 9-bit number the 8-bit op can never equal, so Yosys drops the circuit behind it. Same for unreachable states (5 to 6 bits).
// The output is still atx_core with the same ports, so it drops into fpga/vo.v, fpga/vo_uart.v and tb.v.
"use strict";
const fs = require("fs"), path = require("path");
const { docTep, docLenh, timHam, parse, I64 } = require("./doc.js"), { load, ikind } = require("../nap.js");
const V = n => fs.readFileSync(path.join(__dirname, "..", n), "utf8");

const DEM = [0x67, 0x68, 0x69, 0x79, 0x7a, 0x7b], NHAN = [0x6c, 0x7e], CHIA = [0x6d, 0x6e, 0x6f, 0x70, 0x7f, 0x80, 0x81, 0x82];
const DOI = [0x74, 0x75, 0x76, 0x77, 0x78, 0x86, 0x87, 0x88, 0x89, 0x8a];            // dời, xoay / shifts, rotates
const laNhieuNhip = o => DEM.includes(o) || NHAN.includes(o) || CHIA.includes(o);
const NAP = [0x28, 0x29, 0x2c, 0x2d, 0x2e, 0x2f, 0x30, 0x31, 0x32, 0x33, 0x34, 0x35], GHI = [0x36, 0x37, 0x3a, 0x3b, 0x3c, 0x3d, 0x3e];

// Thay đúng một chỗ; không thấy thì báo lỗi, vì lõi gốc đã đổi / replace exactly once; if missing, fail: the core has changed
function thay(s, tu, thanh) {
  if (s.split(tu).length !== 2) throw new Error("lõi gốc đã đổi, cat.js cần sửa theo / the core changed, update cat.js: " + tu);
  return s.replace(tu, () => thanh);
}
// Chỉ đụng chỗ so op, rb với một mã, và nhãn case / only comparisons of op or rb with an opcode, and case labels
const boMa = (s, dung) => s.replace(/((?:op|rb) [!=]= )8'h(\w\w)|8'h(\w\w)(?=[,:])/g, (c, t = "", x, y) => dung.has(parseInt(x || y, 16)) ? c : `${t}9'h1${x || y}`);

// Bộ nhiều nhịp chỉ còn nhóm phép có dùng / the multi-cycle unit with only the op groups in use
function nhieuNhip(dung) {
  const co = l => l.some(o => dung.has(o));
  let s = V("chia.v");
  if (!co(CHIA)) s = thay(s, "cd = o[3:0] > 5;", "cd = 1'b0;");
  if (!co(NHAN)) s = thay(s, "o[3:0] == 4'd5,", "1'b0,");
  if (!co(DEM)) s = thay(s, "o[3:0] < 4'd3,", "1'b0,");
  return s;
}

// Lõi cho tập mã dung; trả chữ Verilog của cả ba tệp / the core for the opcode set dung; returns the text of all three files
// cs: tham số mặc định mới (nếu có) / new default parameters (optional)
function catMach(dung, cs = {}) {
  const co = l => l.some(o => dung.has(o)), nhay = co([0x0c, 0x0d, 0x0e]);
  const nho = co([...NAP, ...GHI]), nhieu = co([...DEM, ...NHAN, ...CHIA]);
  const them = new Set(dung);
  if (co(NAP)) them.add(0x42);                                 // lõi mượn i64.const để đẩy giá trị vừa nạp / the core reuses i64.const to push a loaded value
  if (dung.has(0x0e)) them.add(0x0c);                          // br_table xong thì nhảy như br / br_table ends as br
  let loi = boMa(V("loi.v"), them);
  // Lệnh tính không dùng cũng phải bẫy 6 nếu lỡ nạp bài khác vào / unused arithmetic must trap 6 too, should another program be loaded
  const tinh = [...dung].filter(o => o >= 0x45).map(o => `o == 8'h${o.toString(16).toUpperCase()}`).join(" || ") || "1'b0";
  loi = loi.replace(/(default: ikind = )\(\(o >= [^?]*\?/, (_, a) => `${a}(${tinh}) ?`);
  if (!loi.includes(`ikind = (${tinh}) ?`)) throw new Error("lõi gốc đã đổi, không thấy ikind / the core changed, ikind not found");
  for (const [k, v] of Object.entries(cs)) loi = loi.replace(new RegExp(`(parameter ${k} *= )\\d+`, "g"), `$1${v}`);
  const tat = [[nho, "S_MEM"], [nhieu, "S_CHO"], [nhay, "S_BR"], [dung.has(0x0e), "S_BRT", "S_SKIPC", "S_SKIPD"], [dung.has(0x11), "S_GT0", "S_GT1", "S_GT2"],
    [nhay || co([0x04, 0x05]), "S_SCAN", "S_SKIP"]];
  for (const [con, ...st] of tat) if (!con) for (const x of st) {
    const m = loi.match(new RegExp(`\\b${x} *= 5'd(\\d+)`));
    if (!m) throw new Error("lõi gốc đã đổi, không thấy trạng thái / the core changed, no state " + x);
    loi = thay(loi, m[0], `${x} = 6'd${32 + +m[1]}`);
  }
  // Không gọi hàm thì khung lời gọi không bao giờ được đọc lại / with no calls the call frame is never read back
  if (!co([0x10, 0x11])) loi = thay(loi, "if (st == S_G0) khung[", "if (1'b0) khung[");
  let alu = boMa(V("alu.v"), them);
  if (!co(DOI)) alu = thay(alu, "dx  = (op >= 8'h74 && op <= 8'h78) || (op >= 8'h86 && op <= 8'h8A);", "dx  = 1'b0;");
  return (nhieu ? nhieuNhip(dung) : BO_TRONG) + alu + loi;
}
const BO_TRONG = `// Bài không nhân, chia, đếm bit / the program never multiplies, divides or counts bits
module atx_nhieu_nhip #(parameter W = 64) (input wire clk, start, input wire [7:0] op, input wire [W-1:0] a, b,
    output wire dai, xong, output wire [W-1:0] kq, output wire [1:0] bay, output wire [2*W+19:0] soi);
    assign {dai, xong, kq, bay, soi} = 0;
endmodule
`;

// ---- Cỡ vừa bài / sizes that fit the program ------------------------------------------------------------------------
// Chiều cao ngăn xếp lớn nhất của một hàm (kể cả biến), độ sâu khối, và các hàm nó gọi kèm chiều cao lúc gọi.
// A function's highest stack (locals included), its block depth, and the functions it calls with the height at the call.
const NGOI = o => o === 0x1b ? [3, 1] : [0x04, 0x0d, 0x0e, 0x1a, 0x21].includes(o) ? [1, 0] : o === 0x22 || NAP.includes(o) || o === 0x45 || o === 0x50 ||
  (o >= 0x67 && o <= 0x69) || (o >= 0x79 && o <= 0x7b) || o >= 0xa0 ? [1, 1] : GHI.includes(o) ? [2, 0] : o === 0x20 || o === 0x41 || o === 0x42 ? [0, 1] :
  o >= 0x45 ? [2, 1] : [0, 0];
function doCao(m, lenh, f) {
  const t = m.types[m.funcTypes[f]], n0 = t.params.length + m.codes[f].locals.length;
  const khoi = [{ h: n0, kq: t.results.length }], goi = [];
  let h = n0, cao = n0, sau = 0, chet = false;
  for (const { o, v } of lenh) {
    const [lay, day] = NGOI(o), k = khoi[khoi.length - 1];
    if (o === 0x05) { h = k.h; chet = false; continue; }
    if (o === 0x0b) { khoi.pop(); h = k.h + k.kq; chet = k.chetNgoai; cao = Math.max(cao, h); continue; }
    if (!chet) {
      h -= lay;
      if (o === 0x10) { const g = m.types[m.funcTypes[v[0]]]; h -= g.params.length; goi.push({ f: v[0], h, sau: khoi.length - 1 }); h += g.results.length; }
      h += day; cao = Math.max(cao, h);
    }
    if (o >= 2 && o <= 4) { khoi.push({ h, kq: v[0] === 0x40 ? 0 : 1, chetNgoai: chet }); sau = Math.max(sau, khoi.length - 1); }
    if (o === 0 || o === 0x0c || o === 0x0e || o === 0x0f) chet = true;
  }
  return { cao, sau, goi };
}
const bitCho = n => Math.max(1, Math.ceil(Math.log2(Math.max(1, n))));      // số bit địa chỉ đủ cho n ô / address bits for n slots

// Cắt cả lõi lẫn cỡ cho một bài / trim both the core and its sizes for a program.
// Trả / returns { v: Verilog, dung: Set mã / opcodes, cs: tham số / parameters, mod: như nap.js / as from nap.js }
function cat(bytes, ten) {
  const mod = load(bytes), m = parse(bytes), than = m.codes.map((_, f) => docLenh(bytes, m, f));
  // Hàm tới được: từ hàm ten (hay mọi hàm), theo lời gọi; có call_indirect thì cả bảng / reachable functions; call_indirect pulls in the whole table
  const den = new Set(), hang = ten ? [timHam(m, ten)] : than.map((_, f) => f), dung = new Set();
  for (const f of hang) {
    if (den.has(f)) continue;
    den.add(f);
    for (const { o, v } of than[f]) { dung.add(o); if (o === 0x10) hang.push(v[0]); if (o === 0x11) hang.push(...mod.tbl.filter(x => x < than.length)); }
  }
  const so = than.map((l, f) => doCao(m, l, f)), dang = new Set();
  const can = f => {                                           // cỡ ngăn xếp cần từ hàm f; null nếu đệ quy hay gọi qua bảng / stack needs from f; null if recursive or indirect
    if (dang.has(f) || than[f].some(x => x.o === 0x11)) return null;
    dang.add(f);
    const r = { cao: so[f].cao, sau: so[f].sau, goi: 1 };
    for (const g of so[f].goi) { const c = can(g.f); if (!c) { dang.delete(f); return null; }
      r.cao = Math.max(r.cao, g.h + c.cao); r.sau = Math.max(r.sau, g.sau + c.sau); r.goi = Math.max(r.goi, 1 + c.goi); }
    dang.delete(f); return r;
  };
  const c = [...den].map(can), i64 = [...den].some(f => [...m.types[m.funcTypes[f]].params, ...m.types[m.funcTypes[f]].results, ...m.codes[f].locals].includes(I64)) ||
    than.some((l, f) => den.has(f) && l.some(x => ikind(x.o, true) === 7 || (x.o <= 4 && x.v[0] === I64)));
  const max = k => Math.max(...c.map(x => x[k]));
  const du = c.includes(null) ? { VS_AW: 12, CS_AW: 8, FS_AW: 8 } : { VS_AW: bitCho(max("cao")), CS_AW: bitCho(max("sau")), FS_AW: bitCho(max("goi") - 1) };
  const cs = { ROM_AW: bitCho(mod.rom.length), MEM_AW: mod.memLimit ? bitCho(mod.memLimit) : 1, ...du, NF_AW: bitCho(mod.fns.length), TB_AW: bitCho(mod.tblSize), TY_AW: bitCho(mod.tyc.length), I64: +i64 };
  return { v: catMach(dung, cs), dung, cs, mod };
}
module.exports = { cat, catMach, nhieuNhip, laNhieuNhip };

if (require.main === module) {
  const [tep, ten] = process.argv.slice(2);
  if (!tep) { console.error("dùng / usage: node verilog/rieng/cat.js tệp.lenh [hàm] > loi-rieng.v"); process.exit(2); }
  try {
    const r = cat(docTep(tep), ten);
    console.error(`${r.dung.size} mã / opcodes: ${[...r.dung].sort((a, b) => a - b).map(o => "@" + o).join(" ")}\n${Object.entries(r.cs).map(x => x.join("=")).join(" ")}`);
    process.stdout.write(r.v);
  } catch (e) { console.error("✗ " + e.message); process.exit(1); }
}
