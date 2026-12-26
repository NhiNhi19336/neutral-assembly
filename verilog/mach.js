// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Chạy Yosys trên lõi / run Yosys on the core:
//   node verilog/mach.js hinh-thuc   chứng các tính chất trong hinh-thuc/tinh-chat.v / prove the properties
//   node verilog/mach.js hinh-thuc64 chứng các tính chất bộ tính i64 trong hinh-thuc/tinh-chat64.v / i64 unit properties
//   node verilog/mach.js tong-hop    tổng hợp lõi cỡ nhỏ ra cổng chung, in số ô, báo nếu có chốt / synthesize a small core
//   node verilog/mach.js fpga [--dat] tổng hợp cho iCE40, ECP5; --dat: đặt, đi dây trên iCE40-HX8K, ECP5-45F / FPGA fit and timing
//   node verilog/mach.js chia        chứng bộ nhân, chia, đếm bit (hinh-thuc/chia.v): bước, quy nạp 64 bit, kiểm chéo / prove the multi-cycle unit
"use strict";
const cp = require("child_process"), path = require("path"), fs = require("fs");
const H = __dirname, f = n => path.join(H, n);
const SMALL = "-set ROM_AW 8 -set MEM_AW 6 -set VS_AW 4 -set CS_AW 3 -set FS_AW 3 -set NF_AW 2 -set TB_AW 2 -set TY_AW 2";
const JOBS = {
  "hinh-thuc": `read_verilog -formal ${f("alu.v")} ${f("hinh-thuc/tinh-chat.v")}; prep -flatten -top tinh_chat; sat -prove-asserts -verify`,
  "hinh-thuc64": `read_verilog -formal ${f("alu.v")} ${f("hinh-thuc/tinh-chat64.v")}; prep -flatten -top tinh_chat64; sat -prove-asserts -verify`,
  "tong-hop": `read_verilog ${f("chia.v")} ${f("alu.v")} ${f("loi.v")}; chparam ${SMALL} atx_core; synth -top atx_core; check -assert; stat`,
};
// Bộ nhiều nhịp: [module, tham số, lệnh sat]. Mỗi dòng một lần Yosys. / The multi-cycle unit: one Yosys run per line.
const QN = "-tempinduct -prove-asserts -set-assumes", QN_LA = "quy nạp trên module của lõi / induction on the core's own module";
const CHIA = [
  ["buoc_chung", "W 64", "-prove-asserts", "một bước, mọi đầu vào / one step, all inputs"],
  ["nhieu_nhip", "W 8", QN, QN_LA],
  ["nhieu_nhip", "W 64 -set L 1", QN, QN_LA + ", i32"],
  ["nhieu_nhip", "W 64 -set L 2", QN, QN_LA + ", i64"],
  ["kiem_cheo", "W 8", "-seq 11 -prove-asserts", "kiểm chéo với phép * của Yosys, clz, ctz, popcnt (BMC) / cross-check with Yosys's *, clz, ctz, popcnt"],
];
if (process.argv[2] === "chia") {
  const def = process.argv.slice(3).filter(x => /^-D\w+$/.test(x)).join(" ");      // -DLOI_CAI_... để thử lỗi cài / planted faults
  // Có lỗi cài thì bỏ dòng 64 bit: quy nạp hỏng sẽ tăng độ dài mãi, rất lâu / with a planted fault skip the 64-bit rows:
  // a failing induction keeps growing
  const rows = CHIA.filter(x => !def || x[1] === "W 8");
  let left = rows.length, bad = 0;
  for (const [m, w, cmd, what] of rows) {                                          // chạy song song / in parallel
    const t = Date.now();
    cp.execFile("yosys", ["-p", `read_verilog -formal ${def} ${f("chia.v")} ${f("hinh-thuc/chia.v")}; chparam -set ${w} ${m}; prep -flatten -top ${m}; sat ${cmd} -verify`],
      { maxBuffer: 1 << 28 }, (e, out) => {
        const ok = !e && /SUCCESS!/.test(out);
        if (!ok) bad++;
        console.log(`${ok ? "✓" : "✗"} ${m} ${w}: ${what} (${((Date.now() - t) / 1000).toFixed(1)} s)`);
        if (!--left) process.exit(bad ? 1 : 0);
      });
  }
  return;
}
// FPGA: tổng hợp cho iCE40 và ECP5, rồi (cờ --dat) đặt và đi dây bằng nextpnr trên iCE40-HX8K và ECP5-45F. Chỉ đo, kho_ng sinh
// bitstream, chưa nạp bo thật. Gói Ubuntu 24.04: nextpnr-ecp5, nextpnr-ice40 0.6-3build5.
// FPGA: synthesize for iCE40 and ECP5, then (with --dat) place and route with nextpnr on iCE40-HX8K and ECP5-45F. Measurement
// only: no bitstream, never run on a board.
if (process.argv[2] === "fpga") {
  const os = require("os"), tmp = fs.mkdtempSync(path.join(os.tmpdir(), "atx-fpga-"));
  const src = ["chia.v", "alu.v", "loi.v", "fpga/vo.v"].map(f).join(" ");
  const run = (cmd, args) => new Promise((ok, no) => cp.execFile(cmd, args, { maxBuffer: 1 << 28 }, (e, out, err) => e ? no(new Error(out + err)) : ok(out + err)));
  const ICE = [["nextpnr-ice40", "--hx8k", "--package", "ct256"], /SB_(LUT4|CARRY|DFF\w*|RAM40_4K)/, "ice40"];
  const one = async (ten, def, [pnr, o_, fam]) => {
    const json = path.join(tmp, ten + ".json");
    const log = await run("yosys", ["-p", `read_verilog ${def} ${src}; synth_${fam} -top atx_fpga -json ${json}`]);
    const dem = log.slice(log.lastIndexOf("Number of cells:")).split("\n").filter(l => o_.test(l)).map(l => l.trim().replace(/\s+/, " "));
    let kq = `✓ synth_${fam} ${def || "đủ i64 / full"}: ${dem.join(", ")}`;
    if (process.argv.includes("--dat")) {
      const out = await run(pnr[0], [...pnr.slice(1), "--json", json, "--freq", "10", "--seed", "1", "--timing-allow-fail"]);
      const dung = out.split("\n").filter(l => /^Info:\s+(ICESTORM_LC|ICESTORM_RAM|TRELLIS_COMB|TRELLIS_FF|DP16KD):/.test(l)).map(l => l.replace(/^Info:\s+/, "").replace(/\s+/g, " "));
      const fmax = [...out.matchAll(/Max frequency for clock\s+'[^']+':\s+([\d.]+) MHz/g)].map(m => m[1]).pop();
      kq += `\n  ${pnr.slice(0, 2).join(" ")}: ${dung.join("; ")}; tần số tối đa / max frequency ${fmax} MHz`;
    }
    console.log(kq);
  };
  Promise.all([one("ice40", "", ICE), one("ice40_i32", "-DATX_CHI_I32", ICE),
    one("ecp5", "", [["nextpnr-ecp5", "--45k", "--package", "CABGA381"], /LUT4|CCU2C|TRELLIS_\w+|DP16KD/, "ecp5"])])
    .then(() => 0, e => { console.error(e.message.slice(-2000)); return 1; }).then(c => { fs.rmSync(tmp, { recursive: true, force: true }); process.exit(c); });
  return;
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
  if (!/SUCCESS!/.test(out) || n < 8) { console.error("không thấy chứng xong / proof not complete"); process.exit(1); }
  console.log(`✓ ${all} tính chất đúng với mọi a, b ${w} bit (${n} giải bằng SAT, ${all - n} Yosys rút gọn thành hằng đúng)` +
    ` / ${all} properties hold for all ${w}-bit a, b (${n} by SAT, ${all - n} simplified to true)`);
} else {
  const cells = [...out.matchAll(/Number of cells:\s+(\d+)/g)].map(m => +m[1]).pop();
  console.log(`✓ tổng hợp được, ${cells} ô cổng chung (tham số nhỏ: ${SMALL}) / synthesizes, ${cells} generic cells`);
}
