// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Chạy các bài mẫu WASI trên máy ảo JS đang dùng và in kết quả dạng JSON, để so giữa hai máy ảo:
//   node tools/chay-cheo-wasi.js > /tmp/node.json
//   bun  tools/chay-cheo-wasi.js > /tmp/bun.json      (Bun chạy trên JavaScriptCore, khác V8 của Node)
//   cmp /tmp/node.json /tmp/bun.json
// Mỗi bài chạy hai lần: qua node:wasi của máy ảo đó, và qua mini() trong src/wasi.js; hai lần phải như nhau.
"use strict";
process.emitWarning = () => {};                      // tắt cảnh báo "WASI thử nghiệm" của Node, phải trước require("node:wasi")
const fs = require("fs");
const path = require("path");
const { WASI } = require("node:wasi");
const { assemble } = require("../src/ghep.js");
const W = require("../src/wasi.js");

const ROOT = path.join(__dirname, "..");
const CASES = [
  ["vi-du/xin-chao-wasi.lenh", ["x"]],
  ["vi-du/doi-so-wasi.lenh", ["p"]],
  ["vi-du/doi-so-wasi.lenh", ["p", "mot", "hai ba", "", "chữ có dấu"]],
];

// Chạy như chương trình thật trong một tiến trình con cùng máy ảo: in thẳng ra stdout, proc_exit kết thúc tiến trình.
// (Bun bỏ qua tuỳ chọn stdout và returnOnExit của node:wasi, nên không chạy chung tiến trình được.)
if (process.argv[2] === "--mot") {
  const [file, ...args] = process.argv.slice(3);
  const wasi = new WASI({ version: "preview1", args, env: {}, returnOnExit: false });   // Node mặc định true; đặt false để proc_exit kết thúc tiến trình như Bun
  const c = wasi.start(new WebAssembly.Instance(new WebAssembly.Module(assemble(fs.readFileSync(path.join(ROOT, file), "utf8")).bytes),
    { wasi_snapshot_preview1: wasi.wasiImport }));
  if (typeof c === "number") process.exitCode = c;
  return;
}
function viaWasi(file, args) {
  const r = require("child_process").spawnSync(process.execPath, [__filename, "--mot", file, ...args], { encoding: "utf8" });
  if (r.error) throw r.error;
  return { code: r.status, text: r.stdout };
}
function viaMini(bytes, args) {
  let mem, text = "", code = 0;
  const dec = new TextDecoder();
  const inst = new WebAssembly.Instance(new WebAssembly.Module(bytes),
    { [W.MODULE]: W.mini({ memory: () => mem, args, write: (fd, b) => { text += dec.decode(b); } }) });
  mem = inst.exports.memory;
  try { inst.exports._start(); } catch (e) { if (e instanceof W.WasiExit) code = e.code; else throw e; }
  return { code, text };
}

const res = [];
let bad = 0;
for (const [file, args] of CASES) {
  const bytes = assemble(fs.readFileSync(path.join(ROOT, file), "utf8")).bytes;
  const a = viaWasi(file, args), b = viaMini(bytes, args);
  if (a.code !== b.code || a.text !== b.text) { bad++; process.stderr.write(`KHÁC giữa node:wasi và mini(): ${file} ${JSON.stringify(args)}\n`); }
  res.push({ file, args, ...a });
}
process.stdout.write(JSON.stringify(res, null, 1) + "\n");
process.exitCode = bad ? 1 : 0;
