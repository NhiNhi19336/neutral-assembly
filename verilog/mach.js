// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Chạy Yosys trên lõi / run Yosys on the core:
//   node verilog/mach.js hinh-thuc   chứng các tính chất trong hinh-thuc/tinh-chat.v / prove the properties
//   node verilog/mach.js tong-hop    tổng hợp lõi cỡ nhỏ ra cổng chung, in số ô, báo nếu có chốt / synthesize a small core
//   node verilog/mach.js chia        chứng bộ chia (hinh-thuc/chia.v): bước, quy nạp 32 và 64 bit, nối, kiểm chéo / prove the divider
"use strict";
const cp = require("child_process"), path = require("path");
const H = __dirname, f = n => path.join(H, n);
const SMALL = "-set ROM_AW 8 -set MEM_AW 6 -set VS_AW 4 -set CS_AW 3 -set FS_AW 3 -set NF_AW 2 -set TB_AW 2 -set TY_AW 2";
const JOBS = {
  "hinh-thuc": `read_verilog -formal ${f("chia.v")} ${f("alu.v")} ${f("hinh-thuc/tinh-chat.v")}; prep -flatten -top tinh_chat; sat -prove-asserts -verify`,
  "tong-hop": `read_verilog ${f("chia.v")} ${f("alu.v")} ${f("loi.v")}; chparam ${SMALL} atx_core; synth -top atx_core; check -assert; stat`,
};
// Bộ chia: [module, W, lệnh sat]. Mỗi dòng một lần Yosys. / The divider: one Yosys run per line.
const CHIA = [
  ["chia_buoc_chung", 32, "-prove-asserts", "một bước, mọi đầu vào / one step, all inputs"],
  ["chia_buoc_chung", 64, "-prove-asserts", "một bước, mọi đầu vào / one step, all inputs"],
  ["chia_quy_nap", 32, "-tempinduct -prove-asserts -set-assumes", "quy nạp, có dấu và không dấu / induction, signed and unsigned"],
  ["chia_quy_nap", 64, "-tempinduct -prove-asserts -set-assumes", "quy nạp, có dấu và không dấu / induction, signed and unsigned"],
  ["chia_noi", 8, "-seq 9 -prove-asserts", "vòng lặp = bộ chia tổ hợp (BMC) / loop = combinational divider (BMC)"],
  ["chia_tron", 8, "-prove-asserts", "kiểm chéo với phép * của Yosys / cross-check with Yosys's *"],
];
if (process.argv[2] === "chia") {
  const def = process.argv.slice(3).filter(x => /^-D\w+$/.test(x)).join(" ");      // -DLOI_CAI_... để thử lỗi cài / planted faults
  let bad = 0;
  for (const [m, w, cmd, what] of CHIA) {
    const t = Date.now();
    const r = cp.spawnSync("yosys", ["-p", `read_verilog -formal ${def} ${f("chia.v")} ${f("hinh-thuc/chia.v")}; chparam -set W ${w} ${m}; prep -flatten -top ${m}; sat ${cmd} -verify`], { encoding: "utf8", maxBuffer: 1 << 28 });
    const ok = r.status === 0 && /SUCCESS!/.test(r.stdout);
    if (!ok) bad++;
    console.log(`${ok ? "✓" : "✗"} ${m} W=${w}: ${what} (${((Date.now() - t) / 1000).toFixed(1)} s)`);
  }
  process.exit(bad ? 1 : 0);
}
const job = JOBS[process.argv[2]];
if (!job) { console.error("dùng / usage: node verilog/mach.js hinh-thuc|tong-hop|chia"); process.exit(2); }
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
