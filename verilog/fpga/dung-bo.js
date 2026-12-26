// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Dựng tệp nạp cho một bo trong bo.js. Cần gói Ubuntu 24.04: yosys, nextpnr-ecp5, fpga-trellis. Tệp nạp không đưa vào repo.
// Build the bitstream for a board listed in bo.js. Needs the Ubuntu 24.04 packages above. Bitstreams stay out of the repo.
//
//   node verilog/fpga/dung-bo.js colorlight-i5 <thư mục ra / output folder>
"use strict";
const fs = require("fs"), path = require("path"), cp = require("child_process");
const BO = require("./bo.js"), [ten, ra] = process.argv.slice(2), bo = BO[ten];
if (!bo || !ra) { console.error(`dùng / usage: node verilog/fpga/dung-bo.js ${Object.keys(BO).join("|")} <thư mục ra>`); process.exit(2); }
fs.mkdirSync(ra, { recursive: true });
const H = path.join(__dirname, ".."), f = duoi => path.join(ra, `atx-${ten}.${duoi}`);
const chay = (lenh, doi) => {
  const r = cp.spawnSync(lenh, doi, { encoding: "utf8", maxBuffer: 1 << 28 }), out = (r.stdout || "") + (r.stderr || "");
  if (r.status !== 0) { console.error(r.error ? r.error.message : out.split("\n").slice(-20).join("\n")); process.exit(1); }
  return out;
};
const src = fs.readdirSync(H).filter(x => x.endsWith(".v") && x !== "tb.v").map(x => path.join(H, x)).concat(["vo_uart.v", ten + ".v"].map(x => path.join(__dirname, x)));
const ts = Object.entries({ ...bo.thamSo, CPB: bo.CPB }).map(([k, v]) => `-set ${k} ${v}`).join(" ");
chay("yosys", ["-q", "-p", `read_verilog ${src.join(" ")}; chparam ${ts} atx_bo; synth_ecp5 -top atx_bo -json ${f("json")}`]);
// Không đạt nhịp ghi trong .lpf thì nextpnr báo lỗi và dừng. / nextpnr fails if the clock in the .lpf is not met.
const o = chay("nextpnr-ecp5", [...bo.chip, "--json", f("json"), "--lpf", path.join(__dirname, ten + ".lpf"), "--textcfg", f("config"), "--seed", "1"]);
chay("ecppack", ["--compress", f("config"), f("bit")]);
for (const d of ["json", "config"]) fs.rmSync(f(d));
console.log(o.split("\n").filter(l => /^Info:\s+(TRELLIS_COMB|TRELLIS_FF|DP16KD):/.test(l)).map(l => l.replace(/^Info:\s+/, "")).join("\n"));
console.log("tần số tối đa ước / estimated max frequency:", [...o.matchAll(/Max frequency for clock\s+'[^']+':\s+([\d.]+) MHz/g)].pop()[1], "MHz");
console.log(require("crypto").createHash("sha256").update(fs.readFileSync(f("bit"))).digest("hex"), path.basename(f("bit")));
