// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Dựng tệp nạp iCE40-HX8K rồi đọc ngược chính tệp đó ra mạch (icebox_vlog của Project IceStorm), mô phỏng mạch đọc ngược qua hai chân
// UART và so với Node. Kiểm được cả đoạn tổng hợp, đặt, đi dây, đóng gói; không thay cho bo thật (không thấy điện, xung nhịp thật).
// Builds the iCE40-HX8K bitstream, turns that very file back into a circuit (icebox_vlog, Project IceStorm), simulates the circuit
// through its two UART pins and compares with Node. Covers synthesis, placement, routing and packing; it is not a real board.
//
//   node verilog/fpga/soi-bit.js <thư mục ra / output folder> [-D LOI_CAI_...]
//   Ubuntu 24.04: yosys nextpnr-ice40 fpga-icestorm verilator
"use strict";
const fs = require("fs"), path = require("path"), cp = require("child_process");
const M = require("./may-chu.js"), H = path.join(__dirname, ".."), [ra, ...co] = process.argv.slice(2);
if (!ra) { console.error("dùng / usage: node verilog/fpga/soi-bit.js <thư mục ra> [-D LOI_CAI_...]"); process.exit(2); }
fs.mkdirSync(ra, { recursive: true });
const f = t => path.join(ra, t), v = t => path.join(H, t), doc = t => fs.readFileSync(t, "utf8");
const dinh = doc(v("fpga/ice40-hx8k.v")), so = k => +dinh.match(new RegExp(`\\.${k}\\((\\d+)\\)`))[1];
const ts = Object.fromEntries(["ROM_AW", "MEM_AW", "VS_AW", "NF_AW", "TB_AW", "TY_AW"].map(k => [k, so(k)]));
const chay = (ten, args) => {
  const r = cp.spawnSync(ten, args, { encoding: "utf8", maxBuffer: 1 << 28 });
  if (r.status !== 0) { console.error(`${ten}: ${(r.stderr || r.stdout || String(r.error)).slice(-1500)}`); process.exit(1); }
  return r.stdout + r.stderr;
};
const nguon = ["chia.v", "alu.v", "loi.v", "fpga/vo_uart.v", "fpga/ice40-hx8k.v"].map(v).join(" ");
chay("yosys", ["-q", "-p", `read_verilog ${co.join(" ")} ${nguon}; synth_ice40 -top atx_hx8k -json ${f("hx8k.json")}`]);
const pnr = chay("nextpnr-ice40", ["--hx8k", "--package", "ct256", "--json", f("hx8k.json"), "--pcf", v("fpga/ice40-hx8k.pcf"), "--asc", f("hx8k.asc"), "--freq", "12", "--seed", "1"]);
chay("icepack", [f("hx8k.asc"), f("atx-hx8k.bin")]);
const mhz = [...pnr.matchAll(/Max frequency for clock\s+'[^']+':\s+([\d.]+)/g)].pop()[1];
console.log(`${pnr.match(/ICESTORM_LC:\s+\S+\s*\d+/)[0].replace(/\s+/g, " ")} ô logic, ước ${mhz} MHz (bo chạy 12) / logic cells, estimated MHz`);

// Từ đây chỉ dùng atx-hx8k.bin / from here on only atx-hx8k.bin is used
chay("iceunpack", [f("atx-hx8k.bin"), f("nguoc.asc")]);
const nguoc = cp.execFileSync("icebox_vlog", ["-s", "-n", "atx_bit", "-p", v("fpga/ice40-hx8k.pcf"), f("nguoc.asc")], { encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "ignore"] })
  // icebox_vlog khai báo chân hai lần; đổi tên ở đầu module rồi nối / icebox_vlog declares pins twice: rename them in the header and connect
  .replace(/^module atx_bit \(.*\);$/m, "module atx_bit (input clk_, input rx_, output tx_, output led_);")
  .replace(/^endmodule/m, "assign clk = clk_, rx = rx_, tx_ = tx, led_ = led;\nendmodule\n");
const vo = `module atx_fpga_uart #(parameter ROM_AW=0,MEM_AW=0,VS_AW=0,CS_AW=0,FS_AW=0,NF_AW=0,TB_AW=0,TY_AW=0,CPB=0)
  (input clk, input rx, output tx, output halted, output [3:0] trap); wire led; atx_bit b(.clk_(clk), .rx_(rx), .tx_(tx), .led_(led)); endmodule\n`;
fs.writeFileSync(f("nguoc.v"), nguoc + vo);
const tb = doc(v("fpga/tb_uart.v")).replace("localparam CPB = 4;", `localparam CPB = ${so("CPB")};`);
fs.writeFileSync(f("tb.v"), tb);
chay("verilator", ["--binary", "--timing", "-O3", "-Wno-fatal", "-Wno-lint", "-Wno-style", "-Wno-TIMESCALEMOD", "--timescale", "1ns/1ps", "-j", "4", "--top-module", "tb_uart",
  "-DNO_ICE40_DEFAULT_ASSIGNMENTS", f("tb.v"), f("nguoc.v"), "/usr/share/yosys/ice40/cells_sim.v", "-Mdir", f("vl"), "-o", "chip"]);

// Mỗi nhân CPU một phần bài; bài quá dài thì bỏ, có đếm / programs split over the CPU cores; very long calls are left out and counted
const { soNode } = require("../vi-mach/kiem.js"), bo = require("../vi-mach/bai.js")(ts, 24), n = require("os").cpus().length;
const phan = k => new Promise((ok, hong) => {
  const cua = bo.bai.map((b, i) => [b, i]).filter(x => x[1] % n === k), d = Buffer.concat(cua.map(([b]) => M.taoDong(b.mod, b.calls, ts))), hex = f(`dong${k}.hex`);
  fs.writeFileSync(hex, [...d].map(x => x.toString(16).padStart(2, "0")).join("\n") + "\n");
  cp.execFile(f("vl/chip"), ["+tep=" + hex, "+n=" + d.length], { maxBuffer: 1 << 28 }, (e, o) => {
    if (e || !o.includes("XONG")) return hong(new Error("mô phỏng hỏng / simulation failed: " + o.slice(-300)));
    const tl = M.docTraLoi(Buffer.from([...o.matchAll(/^RX (\w\w)$/gm)].map(m => parseInt(m[1], 16)))); let j = 0;
    ok(cua.map(([b, i]) => [i, b.calls.map(() => tl[j++])]));
  });
});
Promise.all(Array.from({ length: n }, (_, k) => phan(k))).then(l => {
  const kq = []; for (const [i, x] of l.flat()) kq[i] = x;
  const r = soNode(bo, kq);
  for (const x of r.lech.slice(0, 20)) console.log("✗ " + x);
  console.log(`mạch đọc ngược từ tệp nạp: ${r.khop} ca khớp Node, ${r.lech.length} lệch, ${r.hetCho} ca hết chỗ / circuit read back from the bitstream: matches, mismatches, out of room`);
  console.log(require("crypto").createHash("sha256").update(fs.readFileSync(f("atx-hx8k.bin"))).digest("hex"), "atx-hx8k.bin");
  process.exitCode = r.lech.length ? 1 : 0;
}).catch(e => { console.error(e.message); process.exitCode = 1; });
