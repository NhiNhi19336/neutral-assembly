// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Chạy Yosys trên lõi / run Yosys on the core:
//   node verilog/mach.js hinh-thuc   chứng các tính chất trong hinh-thuc/tinh-chat.v / prove the properties
//   node verilog/mach.js tong-hop    tổng hợp lõi cỡ nhỏ ra cổng chung, in số ô, báo nếu có chốt / synthesize a small core
"use strict";
const cp = require("child_process"), path = require("path");
const H = __dirname, f = n => path.join(H, n);
const SMALL = "-set ROM_AW 8 -set MEM_AW 6 -set VS_AW 4 -set CS_AW 3 -set FS_AW 3 -set NF_AW 2";
const JOBS = {
  "hinh-thuc": `read_verilog -formal ${f("alu.v")} ${f("hinh-thuc/tinh-chat.v")}; prep -flatten -top tinh_chat; sat -prove-asserts -verify`,
  "tong-hop": `read_verilog ${f("alu.v")} ${f("loi.v")}; chparam ${SMALL} atx_core; synth -top atx_core; check -assert; stat`,
};
const job = JOBS[process.argv[2]];
if (!job) { console.error("dùng / usage: node verilog/mach.js hinh-thuc|tong-hop"); process.exit(2); }
const r = cp.spawnSync("yosys", ["-p", job], { encoding: "utf8", maxBuffer: 1 << 28 });
const out = (r.stdout || "") + (r.stderr || "");
if (r.status !== 0) { console.error(out.split("\n").filter(l => /ERROR|fail|FAIL/.test(l)).slice(0, 5).join("\n") || out.slice(-2000)); process.exit(1); }
if (/\$_?(D?LATCH|dlatch)/i.test(out)) { console.error("có chốt (latch) / latches found"); process.exit(1); }
if (process.argv[2] === "hinh-thuc") {
  const n = (out.match(/Import proof for assert/g) || []).length;
  if (!/SUCCESS!/.test(out) || n < 15) { console.error("không thấy chứng xong đủ 15 tính chất / proof not complete"); process.exit(1); }
  console.log(`✓ ${n} tính chất đúng với mọi a, b 32 bit / ${n} properties hold for all 32-bit a, b`);
} else {
  const cells = [...out.matchAll(/Number of cells:\s+(\d+)/g)].map(m => +m[1]).pop();
  console.log(`✓ tổng hợp được, ${cells} ô cổng chung (tham số nhỏ: ${SMALL}) / synthesizes, ${cells} generic cells`);
}
