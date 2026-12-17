#!/usr/bin/env node
// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Dòng lệnh:
//   node lenh.js ghep  tep.lenh [-o tep.wasm] [--goi goi/x.json]   ghép ra .wasm (kiểm tra hợp lệ nếu máy có WebAssembly)
//   node lenh.js chay  tep.lenh <hàm> [số...] [--goi ...]          ghép rồi chạy một hàm đã xuất
//   node lenh.js wasi  tep.lenh [đối số...] [--goi ...] [--dir máy[:tên]]   ghép rồi chạy như chương trình WASI (gọi _start)
//   node lenh.js arm64 tep.lenh [-o tep.s] [--elf tep] [--dir ...]  dịch thẳng ra hợp ngữ ARM64 (mọi lệnh 2.0 kể cả SIMD, đủ 46 hàm WASI), --elf ghép bằng clang + ld.lld
//   node lenh.js chay-arm64 tep.lenh <hàm> [số...]                 dịch ra ARM64, ghép, chạy trong bộ giả lập tools/gia-lap-arm64.js
//   node lenh.js wasi-arm64 tep.lenh [đối số...]                   chương trình WASI dịch ra ARM64, chạy trong bộ giả lập
//   node lenh.js x64   tep.lenh [-o tep.s] [--exe tep] [--os windows] [--dir ...]  dịch thẳng ra hợp ngữ x86-64 (lệnh 2.0 trừ SIMD; WASI đủ 46 hàm trên Linux, 11 hàm trên Windows), --exe ghép bằng clang + lld
//   node lenh.js chay-x64 tep.lenh <hàm> [số...]                   dịch ra x86-64, ghép, chạy thẳng (cần máy Linux x86-64)
//   node lenh.js tach  tep.wasm [--goi ...] [--gon]                 đọc ngược .wasm ra .lenh
//   node lenh.js doi   tep.lenh --tu goi/a.json --sang goi/b.json  đổi gói hiển thị (bỏ một bên = dạng @)
//   node lenh.js byte  tep.lenh                                    xem từng dòng sinh ra byte nào
//   node lenh.js khung-goi [tên]                                   in khung gói trống để điền
//   node lenh.js <mọi lệnh nhận tep.lenh> ... --lib lib/x.lenh   nạp thư viện (lặp được), xem docs/LIB.md / load a library
"use strict";
const fs = require("fs");
const { assemble } = require("./src/ghep.js");
const { disassemble } = require("./src/tach.js");
const G = require("./src/goi.js");

const argv = process.argv.slice(2);
const opt = (flag) => { const i = argv.indexOf(flag); if (i < 0) return null; const v = argv[i + 1]; argv.splice(i, 2); return v; };
const has = (flag) => { const i = argv.indexOf(flag); if (i < 0) return false; argv.splice(i, 1); return true; };
// --dir máy[:tên] (lặp được): thư mục mở sẵn cho WASI, như preopens của Node; thiếu tên thì tên = đường dẫn máy
const dirs = () => { const r = []; let v; while ((v = opt("--dir")) !== null) { const k = v.lastIndexOf(":"); r.push(k > 0 ? { host: v.slice(0, k), guest: v.slice(k + 1) } : { host: v, guest: v }); } return r; };
const pack = f => f ? G.loadPack(fs.readFileSync(f, "utf8")) : null;

// --lib tệp.lenh (lặp được): thư viện viết bằng @, nối sau chương trình (src/noi.js); lỗi báo theo tệp và dòng gốc
const LIBS = (() => { const r = []; let v; while ((v = opt("--lib")) !== null) if (!r.includes(v)) r.push(v); return r; })();
let where = null;
function read(file, packFile) {
  let src = fs.readFileSync(file, "utf8");
  const p = pack(packFile);
  if (p) src = G.toNeutral(src, p);
  if (!LIBS.length) return src;
  const j = require("./src/noi.js").join({ name: file, text: src }, LIBS.filter(f => f !== file).map(f => ({ name: f, text: fs.readFileSync(f, "utf8") })));
  where = j.where;
  return j.text;
}
function hostImports(info) {                     // cổng gọi ra ngoài mẫu: mô-đun "moi" (môi trường)
  const env = { in_so: x => console.log(String(x)), in_chuoi: () => {} };
  const imp = {};
  for (const im of info.imports) { (imp[im.module] ||= {})[im.field] = env[im.field] || ((...a) => console.log(`[${im.module}.${im.field}]`, ...a)); }
  return imp;
}

try {
  const cmd = argv.shift();
  if (cmd === "ghep") {
    const out = opt("-o"), g = opt("--goi");
    const r = assemble(read(argv[0], g));
    if (typeof WebAssembly !== "undefined" && !WebAssembly.validate(r.bytes)) throw new Error("Ghép xong nhưng WebAssembly báo không hợp lệ (sai kiểu trên ngăn xếp?). Chạy 'chay' để xem lỗi chi tiết.");
    const dest = out || argv[0].replace(/\.lenh$/, "") + ".wasm";
    fs.writeFileSync(dest, r.bytes);
    console.log(`${dest}: ${r.bytes.length} byte, hợp lệ`);
  } else if (cmd === "chay") {
    const g = opt("--goi");
    const [file, fn, ...nums] = argv;
    const r = assemble(read(file, g));
    const inst = new WebAssembly.Instance(new WebAssembly.Module(r.bytes), hostImports(r));
    if (!fn) { console.log("Các hàm đã xuất:", Object.keys(inst.exports).join(", ")); process.exit(0); }
    const f = inst.exports[fn];
    if (typeof f !== "function") throw new Error(`không có hàm xuất "${fn}" (có: ${Object.keys(inst.exports).join(", ")})`);
    const meta = r.functions.find(x => x.index === r.exports.find(e => e.name === fn && e.kind === 0).index) || r.imports.find(() => false);
    const args = nums.map((s, i) => (meta && meta.params[i] === "i64") ? BigInt(s) : Number(s));
    const res = f(...args);
    if (res !== undefined) console.log(Array.isArray(res) ? res.map(String).join(" ") : String(res));  // nhiều kết quả: cách nhau bằng dấu cách
  } else if (cmd === "wasi") {
    const g = opt("--goi"), ds = dirs();
    const [file, ...rest] = argv;
    const r = assemble(read(file, g));
    process.emitWarning = () => {};                          // Node ghi WASI là thử nghiệm; tắt dòng cảnh báo
    const { WASI } = require("node:wasi");
    const wasi = new WASI({ version: "preview1", args: [file, ...rest], env: {}, preopens: Object.fromEntries(ds.map(d => [d.guest, d.host])), returnOnExit: true });
    const inst = new WebAssembly.Instance(new WebAssembly.Module(r.bytes), wasi.getImportObject());
    process.exitCode = wasi.start(inst);
  } else if (cmd === "arm64" || cmd === "chay-arm64" || cmd === "wasi-arm64") {
    const A = require("./src/arm64.js");
    const out = opt("-o"), elfOut = opt("--elf"), g = opt("--goi"), ds = dirs();
    const [file, fn, ...nums] = argv;
    const r = A.compile(assemble(read(file, g)).bytes, { ...(cmd === "chay-arm64" ? { mode: "goi" } : cmd === "wasi-arm64" ? { mode: "wasi" } : {}), dirs: ds });
    const linkElf = (dest) => {
      const cp = require("child_process"), os = require("os"), path = require("path");
      const d = fs.mkdtempSync(path.join(os.tmpdir(), "lenh-arm64-"));
      fs.writeFileSync(path.join(d, "p.s"), r.asm);
      cp.execFileSync("clang", ["--target=aarch64-linux-gnu", "-c", path.join(d, "p.s"), "-o", path.join(d, "p.o")], { stdio: "inherit" });
      cp.execFileSync("ld.lld", ["-static", "-e", "_start", path.join(d, "p.o"), "-o", dest || path.join(d, "p")], { stdio: "inherit" });
      return dest || path.join(d, "p");
    };
    if (cmd === "arm64") {
      const dest = out || file.replace(/\.lenh$/, "") + ".s";
      fs.writeFileSync(dest, r.asm);
      console.log(`${dest}: ${r.asm.split("\n").length} dòng hợp ngữ; hàm: ${r.funcs.map(f => f.index + "=" + (f.name || (f.import ? "nhập " + f.import : "?"))).join(" ")}`);
      if (elfOut) console.log(`${linkElf(elfOut)}: ELF tĩnh AArch64${r.module.mode === "wasi" ? ", chương trình WASI (chạy thẳng, đối số dòng lệnh là đối số WASI)" : ""}`);
    } else if (cmd === "wasi-arm64") {
      const res = require("./tools/gia-lap-arm64.js").run(fs.readFileSync(linkElf()), { args: [file, fn, ...nums].filter(x => x !== undefined) });
      process.stdout.write(Buffer.from(res.stdout)); process.stderr.write(Buffer.from(res.stderr));
      process.exitCode = res.code;
    } else {
      const f = r.funcs.find(x => x.name === fn);
      if (!f) throw new Error(`không có hàm xuất "${fn}" (có: ${r.funcs.filter(x => x.name).map(x => x.name).join(", ")})`);
      const S = r.wide ? 16 : 8;                                 // mô-đun có v128: mỗi tham số, kết quả 16 byte
      const buf = Buffer.alloc(8 + S * f.params.length);
      buf.writeBigUInt64LE(BigInt(f.index), 0);
      const dv = new DataView(new ArrayBuffer(8));
      const toBits = (s, t) => {                                // số thực: viết số thập phân; i32/i64: số nguyên
        if (t === 125) { dv.setFloat32(0, Number(s)); return BigInt(dv.getUint32(0)); }
        if (t === 124) { dv.setFloat64(0, Number(s)); return dv.getBigUint64(0); }
        return BigInt.asUintN(t === 123 ? 128 : 64, BigInt(s));   // v128: một số nguyên 128 bit (vd. 0x...)
      };
      f.params.forEach((t, i) => {
        const v = toBits(nums[i] ?? 0, t);
        buf.writeBigUInt64LE(v & 0xffffffffffffffffn, 8 + S * i);
        if (t === 123) buf.writeBigUInt64LE(v >> 64n, 16 + S * i);
      });
      const res = require("./tools/gia-lap-arm64.js").run(fs.readFileSync(linkElf()), { stdin: buf });
      process.stderr.write(Buffer.from(res.stderr));
      const o = Buffer.from(res.stdout), vals = [];
      for (let i = 0; i < f.results.length && 8 + S * (i + 1) <= o.length; i++) {
        const v = o.readBigUInt64LE(8 + S * i);
        const t = f.results[i];
        if (t === 123) { vals.push("0x" + (o.readBigUInt64LE(16 + S * i) << 64n | v).toString(16).padStart(32, "0")); continue; }
        if (t === 125) { dv.setUint32(0, Number(v & 0xffffffffn)); vals.push(String(dv.getFloat32(0))); }
        else if (t === 124) { dv.setBigUint64(0, v); vals.push(String(dv.getFloat64(0))); }
        else vals.push(String(t === 127 ? BigInt.asIntN(32, v) : BigInt.asIntN(64, v)));   // in có dấu như lệnh chay
      }
      if (vals.length) console.log(vals.join(" "));
      process.exitCode = res.code;
    }
  } else if (cmd === "x64" || cmd === "chay-x64") {
    const X = require("./src/x64.js"), os = require("os"), path = require("path");
    const out = opt("-o"), exeOut = opt("--exe"), osName = opt("--os") || "linux", g = opt("--goi"), ds = dirs();
    const [file, fn, ...nums] = argv;
    const r = X.compile(assemble(read(file, g)).bytes, { os: cmd === "chay-x64" ? "linux" : osName, dirs: ds });
    const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "lenh-x64-"));
    if (cmd === "x64") {
      const dest = out || file.replace(/\.lenh$/, "") + ".s";
      fs.writeFileSync(dest, r.asm);
      console.log(`${dest}: ${r.asm.split("\n").length} dòng hợp ngữ x86-64 (${osName}); hàm: ${r.funcs.map(f => f.index + "=" + (f.name || "?")).join(" ")}`);
      if (exeOut) console.log(`${X.link(r.asm, osName, tmp(), exeOut)}: ${osName === "windows" ? "tệp PE x86-64 (chỉ gọi kernel32)" : "ELF tĩnh x86-64"}`);
    } else {
      if (process.platform !== "linux" || process.arch !== "x64") throw new Error("chay-x64 cần máy Linux x86-64 (trên Windows: dùng x64 --os windows --exe rồi chạy tệp .exe)");
      const f = r.funcs.find(x => x.name === fn);
      if (!f) throw new Error(`không có hàm xuất "${fn}" (có: ${r.funcs.filter(x => x.name).map(x => x.name).join(", ")})`);
      const dv = new DataView(new ArrayBuffer(8)), buf = Buffer.alloc(8 + 8 * f.params.length);
      buf.writeBigUInt64LE(BigInt(f.index), 0);
      f.params.forEach((t, i) => {                             // số thực: viết số thập phân; i32/i64: số nguyên
        const s = nums[i] ?? 0;
        if (t === 125) { dv.setFloat32(0, Number(s)); buf.writeBigUInt64LE(BigInt(dv.getUint32(0)), 8 + 8 * i); }
        else if (t === 124) { dv.setFloat64(0, Number(s)); buf.writeBigUInt64LE(dv.getBigUint64(0), 8 + 8 * i); }
        else buf.writeBigUInt64LE(BigInt.asUintN(64, BigInt(s)), 8 + 8 * i);
      });
      const res = require("child_process").spawnSync(X.link(r.asm, "linux", tmp()), [], { input: buf });
      process.stderr.write(res.stderr);
      const o = res.stdout, vals = [];
      for (let i = 0; i < f.results.length && 16 + 8 * i <= o.length; i++) {
        const v = o.readBigUInt64LE(8 + 8 * i), t = f.results[i];
        if (t === 125) { dv.setUint32(0, Number(v & 0xffffffffn)); vals.push(String(dv.getFloat32(0))); }
        else if (t === 124) { dv.setBigUint64(0, v); vals.push(String(dv.getFloat64(0))); }
        else vals.push(String(t === 127 ? BigInt.asIntN(32, v) : t === 126 ? BigInt.asIntN(64, v) : v));   // in có dấu như lệnh chay
      }
      if (vals.length) console.log(vals.join(" "));
      process.exitCode = res.status;
    }
  } else if (cmd === "tach") {
    const g = opt("--goi"), gon = has("--gon");
    let t = disassemble(fs.readFileSync(argv[0]), { comments: !gon });
    const p = pack(g); if (p) t = G.fromNeutral(t, p);
    process.stdout.write(t);
  } else if (cmd === "doi") {
    const tu = opt("--tu"), sang = opt("--sang");
    let src = fs.readFileSync(argv[0], "utf8");
    if (tu) src = G.toNeutral(src, pack(tu));
    if (sang) src = G.fromNeutral(src, pack(sang));
    process.stdout.write(src);
  } else if (cmd === "byte") {
    const r = assemble(read(argv[0], opt("--goi")));
    const hex = a => a.map(x => x.toString(16).padStart(2, "0")).join(" ");
    for (const l of r.listing) console.log(`${String(l.line).padStart(4)} | ${hex(l.bytes).padEnd(30)} | ${l.text}`);
    console.log(`tổng: ${r.bytes.length} byte`);
  } else if (cmd === "khung-goi") {
    process.stdout.write(JSON.stringify(G.packSkeleton(argv[0] || ""), null, 1) + "\n");
  } else {
    console.log(fs.readFileSync(__filename, "utf8").split("\n").filter(l => l.startsWith("//   node")).map(l => l.slice(3)).join("\n"));
    process.exit(cmd ? 1 : 0);
  }
} catch (e) {
  const w = where && e.line ? where(e.line) : null;     // có --lib: đổi "Dòng n" về tệp và dòng gốc
  console.error("Lỗi: " + (w ? e.message.replace(/^Dòng \d+:/, `${w.name}:${w.line}:`) : e.message));
  process.exit(1);
}
