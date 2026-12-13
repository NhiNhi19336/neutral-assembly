#!/usr/bin/env node
// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Dòng lệnh:
//   node lenh.js ghep  tep.lenh [-o tep.wasm] [--goi goi/x.json]   ghép ra .wasm (kiểm tra hợp lệ nếu máy có WebAssembly)
//   node lenh.js chay  tep.lenh <hàm> [số...] [--goi ...]          ghép rồi chạy một hàm đã xuất
//   node lenh.js wasi  tep.lenh [đối số...] [--goi ...]            ghép rồi chạy như chương trình WASI (gọi _start)
//   node lenh.js tach  tep.wasm [--goi ...] [--gon]                 đọc ngược .wasm ra .lenh
//   node lenh.js doi   tep.lenh --tu goi/a.json --sang goi/b.json  đổi gói hiển thị (bỏ một bên = dạng @)
//   node lenh.js byte  tep.lenh                                    xem từng dòng sinh ra byte nào
//   node lenh.js khung-goi [tên]                                   in khung gói trống để điền
"use strict";
const fs = require("fs");
const { assemble } = require("./src/ghep.js");
const { disassemble } = require("./src/tach.js");
const G = require("./src/goi.js");

const argv = process.argv.slice(2);
const opt = (flag) => { const i = argv.indexOf(flag); if (i < 0) return null; const v = argv[i + 1]; argv.splice(i, 2); return v; };
const has = (flag) => { const i = argv.indexOf(flag); if (i < 0) return false; argv.splice(i, 1); return true; };
const pack = f => f ? G.loadPack(fs.readFileSync(f, "utf8")) : null;

function read(file, packFile) {
  let src = fs.readFileSync(file, "utf8");
  const p = pack(packFile);
  return p ? G.toNeutral(src, p) : src;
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
    const g = opt("--goi");
    const [file, ...rest] = argv;
    const r = assemble(read(file, g));
    process.emitWarning = () => {};                          // Node ghi WASI là thử nghiệm; tắt dòng cảnh báo
    const { WASI } = require("node:wasi");
    const wasi = new WASI({ version: "preview1", args: [file, ...rest], env: {}, returnOnExit: true });
    const inst = new WebAssembly.Instance(new WebAssembly.Module(r.bytes), wasi.getImportObject());
    process.exitCode = wasi.start(inst);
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
  console.error("Lỗi: " + e.message);
  process.exit(1);
}
