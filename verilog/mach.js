// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Chạy Yosys trên lõi / run Yosys on the core:
//   node verilog/mach.js hinh-thuc   chứng các tính chất trong hinh-thuc/tinh-chat.v / prove the properties
//   node verilog/mach.js hinh-thuc64 chứng các tính chất bộ tính i64 trong hinh-thuc/tinh-chat64.v / i64 unit properties
//   node verilog/mach.js tong-hop    tổng hợp lõi cỡ nhỏ ra cổng chung, in số ô, báo nếu có chốt / synthesize a small core
//   node verilog/mach.js fpga [--dat] tổng hợp cho iCE40, ECP5; --dat: đặt, đi dây trên iCE40-HX8K (chỉ i32), ECP5-45F / FPGA fit and timing
//   node verilog/mach.js chia        chứng bộ chia (hinh-thuc/chia.v): bước, quy nạp 32 và 64 bit, nối, kiểm chéo / prove the divider
"use strict";
const cp = require("child_process"), path = require("path"), fs = require("fs");
const H = __dirname, f = n => path.join(H, n);
const SMALL = "-set ROM_AW 8 -set MEM_AW 6 -set VS_AW 4 -set CS_AW 3 -set FS_AW 3 -set NF_AW 2 -set TB_AW 2 -set TY_AW 2";
const JOBS = {
  "hinh-thuc": `read_verilog -formal ${f("alu.v")} ${f("hinh-thuc/tinh-chat.v")}; prep -flatten -top tinh_chat; sat -prove-asserts -verify`,
  "hinh-thuc64": `read_verilog -formal ${f("alu64.v")} ${f("hinh-thuc/tinh-chat64.v")}; prep -flatten -top tinh_chat64; sat -prove-asserts -verify`,
  "tong-hop": `read_verilog ${f("chia.v")} ${f("alu.v")} ${f("alu64.v")} ${f("loi.v")}; chparam ${SMALL} atx_core; synth -top atx_core; check -assert; stat`,
};
// Bộ chia: [module, W, lệnh sat]. Mỗi dòng một lần Yosys. / The divider: one Yosys run per line.
const CHIA = [
  ["chia_buoc_chung", 64, "-prove-asserts", "một bước, mọi đầu vào / one step, all inputs"],
  ["chia_nhip", 8, "-tempinduct -prove-asserts -set-assumes", "quy nạp trên module bộ chia của lõi / induction on the core's divider module"],
  ["chia_nhip", 64, "-tempinduct -prove-asserts -set-assumes", "quy nạp trên module bộ chia của lõi / induction on the core's divider module"],
  ["chia_tron", 8, "-seq 10 -prove-asserts -set-assumes", "kiểm chéo với phép * của Yosys (BMC) / cross-check with Yosys's *"],
  ["nhan_tron", 8, "-seq 10 -prove-asserts", "bộ nhân = phép * của Yosys (BMC) / multiplier = Yosys's *"],
];
if (process.argv[2] === "chia") {
  const def = process.argv.slice(3).filter(x => /^-D\w+$/.test(x)).join(" ");      // -DLOI_CAI_... để thử lỗi cài / planted faults
  let bad = 0;
  // Có lỗi cài thì bỏ dòng 64 bit: quy nạp hỏng sẽ tăng độ dài tới 65 nhịp, rất lâu / with a planted fault skip the
  // 64-bit rows: a failing induction keeps growing towards 65 steps
  for (const [m, w, cmd, what] of CHIA.filter(x => !def || x[1] <= 8)) {
    const t = Date.now();
    const r = cp.spawnSync("yosys", ["-p", `read_verilog -formal ${def} ${f("chia.v")} ${f("hinh-thuc/chia.v")}; chparam -set W ${w} ${m}; prep -flatten -top ${m}; sat ${cmd} -verify`], { encoding: "utf8", maxBuffer: 1 << 28 });
    const ok = r.status === 0 && /SUCCESS!/.test(r.stdout);
    if (!ok) bad++;
    console.log(`${ok ? "✓" : "✗"} ${m} W=${w}: ${what} (${((Date.now() - t) / 1000).toFixed(1)} s)`);
  }
  process.exit(bad ? 1 : 0);
}
// FPGA: tổng hợp cho iCE40 và ECP5, rồi (cờ --dat) đặt và đi dây bằng nextpnr trên iCE40-HX8K (bản chỉ i32) và ECP5-45F. Chỉ đo, không sinh bitstream,
// chưa nạp bo thật. Gói Ubuntu 24.04: nextpnr-ecp5, nextpnr-ice40 0.6-3build5.
// FPGA: synthesize for iCE40 and ECP5, then (with --dat) place and route with nextpnr on iCE40-HX8K (i32-only build) and ECP5-45F. Measurement only:
// no bitstream, never run on a board.
if (process.argv[2] === "fpga") {
  const os = require("os"), tmp = fs.mkdtempSync(path.join(os.tmpdir(), "atx-fpga-"));
  const src = ["chia.v", "alu.v", "alu64.v", "loi.v", "fpga/vo.v"].map(f).join(" ");
  const stat = (log, names) => names.map(n => [n, +((log.match(new RegExp("^\\s+" + n + "\\s+(\\d+)", "m")) || [])[1] || 0)]);
  // Bản đủ i64 và bản chỉ i32 (ATX_CHI_I32). iCE40: bản chỉ i32 là bản để nạp; bản đủ chỉ để biết còn thiếu bao nhiêu.
  // Full i64 build and i32-only build (ATX_CHI_I32). iCE40: the i32-only build is the one to load; the full one shows how far off it is.
  const ICE = ["SB_LUT4", "SB_CARRY", "SB_DFFE", "SB_DFFESR", "SB_RAM40_4K", "SB_MAC16"];
  for (const [fam, ten, def, cells] of [["ice40", "ice40", "", ICE], ["ice40", "ice40_i32", "-DATX_CHI_I32 ", ICE],
                                         ["ecp5", "ecp5", "", ["LUT4", "CCU2C", "TRELLIS_FF", "TRELLIS_DPR16X4", "DP16KD", "MULT18X18D"]]]) {
    const t = Date.now();
    const r = cp.spawnSync("yosys", ["-q", "-l", path.join(tmp, ten + ".log"), "-p", `read_verilog ${def}${src}; synth_${fam} -top atx_fpga -json ${path.join(tmp, ten + ".json")}`], { encoding: "utf8" });
    if (r.status !== 0) { console.error(r.stdout + r.stderr); process.exit(1); }
    const log = fs.readFileSync(path.join(tmp, ten + ".log"), "utf8");
    console.log(`✓ synth_${fam}${def ? " chỉ i32 / i32 only" : ""} (${((Date.now() - t) / 1000).toFixed(0)} s): ` + stat(log, cells).map(([n, v]) => `${n} ${v}`).join(", "));
  }
  if (process.argv.includes("--dat")) {
    let t = Date.now();
    const ri = cp.spawnSync("nextpnr-ice40", ["--hx8k", "--package", "ct256", "--json", path.join(tmp, "ice40_i32.json"), "--freq", "10", "--seed", "1", "--timing-allow-fail"], { encoding: "utf8", maxBuffer: 1 << 28, timeout: 3600e3 });
    const oi = (ri.stdout || "") + (ri.stderr || "");
    const ui = oi.split("\n").filter(l => /^Info:\s+(ICESTORM_LC|ICESTORM_RAM|SB_IO):/.test(l)).map(l => l.replace(/^Info:\s+/, ""));
    const fi = [...oi.matchAll(/Max frequency for clock\s+'[^']+':\s+([\d.]+) MHz/g)].map(m => m[1]).pop();
    console.log(`${ri.status === 0 ? "✓" : "✗"} nextpnr-ice40 --hx8k chỉ i32 / i32 only (${((Date.now() - t) / 60000).toFixed(1)} phút / min): ${ui.join("; ")}; tần số tối đa / max frequency ${fi} MHz`);
    if (ri.status !== 0) process.exit(1);
    t = Date.now();
    const r = cp.spawnSync("nextpnr-ecp5", ["--45k", "--package", "CABGA381", "--json", path.join(tmp, "ecp5.json"), "--freq", "10", "--seed", "1", "--timing-allow-fail"], { encoding: "utf8", maxBuffer: 1 << 28, timeout: 3600e3 });
    const out = (r.stdout || "") + (r.stderr || "");
    const util = out.split("\n").filter(l => /^Info:\s+(TRELLIS_SLICE|TRELLIS_FF|TRELLIS_COMB|DP16KD|MULT18X18D|TRELLIS_IO):/.test(l)).map(l => l.replace(/^Info:\s+/, ""));
    const fmax = [...out.matchAll(/Max frequency for clock\s+'[^']+':\s+([\d.]+) MHz/g)].map(m => m[1]).pop();
    console.log(`${r.status === 0 ? "✓" : "✗"} nextpnr-ecp5 --45k (${((Date.now() - t) / 60000).toFixed(1)} phút / min): ${util.join("; ")}; tần số tối đa / max frequency ${fmax} MHz`);
    if (r.status !== 0) process.exit(1);
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(0);
}
const job = JOBS[process.argv[2]];
if (!job) { console.error("dùng / usage: node verilog/mach.js hinh-thuc|hinh-thuc64|tong-hop|chia|fpga [--dat]"); process.exit(2); }
const r = cp.spawnSync("yosys", ["-p", job], { encoding: "utf8", maxBuffer: 1 << 28 });
const out = (r.stdout || "") + (r.stderr || "");
if (r.status !== 0) { console.error(out.split("\n").filter(l => /ERROR|fail|FAIL/.test(l)).slice(0, 5).join("\n") || out.slice(-2000)); process.exit(1); }
if (/\$_?(D?LATCH|dlatch)/i.test(out)) { console.error("có chốt (latch) / latches found"); process.exit(1); }
if (process.argv[2].startsWith("hinh-thuc")) {
  // Yosys bỏ những assert đã rút gọn thành hằng đúng trước khi giải; đếm cả hai / Yosys drops asserts it simplified to true
  const w = process.argv[2] === "hinh-thuc" ? 32 : 64;
  const src = fs.readFileSync(f(w === 32 ? "hinh-thuc/tinh-chat.v" : "hinh-thuc/tinh-chat64.v"), "utf8");
  const all = (src.match(/^\s*(?:if \(.*\) )?assert \(/gm) || []).length, n = (out.match(/Import proof for assert/g) || []).length;
  if (!/SUCCESS!/.test(out) || n < 10) { console.error("không thấy chứng xong / proof not complete"); process.exit(1); }
  console.log(`✓ ${all} tính chất đúng với mọi a, b ${w} bit (${n} giải bằng SAT, ${all - n} Yosys rút gọn thành hằng đúng)` +
    ` / ${all} properties hold for all ${w}-bit a, b (${n} by SAT, ${all - n} simplified to true)`);
} else {
  const cells = [...out.matchAll(/Number of cells:\s+(\d+)/g)].map(m => +m[1]).pop();
  console.log(`✓ tổng hợp được, ${cells} ô cổng chung (tham số nhỏ: ${SMALL}) / synthesizes, ${cells} generic cells`);
}
