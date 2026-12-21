// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Lấy ca thử từ i32.wast của bộ thử chính thức WebAssembly (Apache-2.0), ghi ra verilog/ca-dac-ta.json.
// Extract the cases of i32.wast from the official WebAssembly testsuite (Apache-2.0) into verilog/ca-dac-ta.json.
//
//   curl -sSfL -o /tmp/i32.wast https://raw.githubusercontent.com/WebAssembly/testsuite/<COMMIT>/i32.wast
//   node verilog/tao-ca-dac-ta.js /tmp/i32.wast > verilog/ca-dac-ta.json
//
// Chỉ đọc assert_return và assert_trap gọi hàm có tên; mọi dòng assert khác phải nằm trong danh sách bỏ có lý do.
// Only assert_return and assert_trap on named functions are read; any other assert must be in the skip list with a reason.
"use strict";
const fs = require("fs");
const COMMIT = "8e2554a5363cfc97c12b99604cde12bd04c4e11c";
const text = fs.readFileSync(process.argv[2], "utf8");
const num = s => { const c = s.replace(/_/g, ""), neg = c.startsWith("-"), n = BigInt(neg ? c.slice(1) : c); return Number(BigInt.asUintN(32, neg ? -n : n)); };
const TRAP = { "integer divide by zero": 2, "integer overflow": 3 };
const ca = [], boQua = {};
for (const line of text.split("\n")) {
  const t = line.trim();
  if (!t.startsWith("(assert_")) continue;
  let m = t.match(/^\(assert_return \(invoke "(\w+)"((?: \(i32\.const [-0-9a-fx_]+\))*)\)(?: \(i32\.const ([-0-9a-fx_]+)\))?\)$/i);
  if (m) { ca.push({ ham: m[1], args: [...m[2].matchAll(/i32\.const ([-0-9a-fx_]+)/gi)].map(x => num(x[1])), kq: m[3] === undefined ? null : num(m[3]) }); continue; }
  m = t.match(/^\(assert_trap \(invoke "(\w+)"((?: \(i32\.const [-0-9a-fx_]+\))*)\) "([^"]+)"\)$/i);
  if (m && TRAP[m[3]]) { ca.push({ ham: m[1], args: [...m[2].matchAll(/i32\.const ([-0-9a-fx_]+)/gi)].map(x => num(x[1])), bay: TRAP[m[3]] }); continue; }
  const k = t.match(/^\(assert_\w+/)[0];
  boQua[k] = (boQua[k] || 0) + 1;                   // assert_invalid, assert_malformed: kiểm bộ ghép, không phải lõi / test the assembler, not the core
}
for (const k of Object.keys(boQua)) if (k !== "(assert_invalid" && k !== "(assert_malformed") { console.error("dòng lạ / unexpected: " + k); process.exit(1); }
process.stdout.write(JSON.stringify({
  nguon: `https://github.com/WebAssembly/testsuite/blob/${COMMIT}/i32.wast`,
  giay_phep: "Apache-2.0 (WebAssembly testsuite)",
  bo_qua: boQua,
  ca,
}, null, 0).replace(/\},\{/g, "},\n{") + "\n");
