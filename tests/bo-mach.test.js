// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Bo trong verilog/fpga/bo.js: đỉnh dịch được đúng cỡ đã khai, tệp chân đủ cổng, máy chủ gửi và nhận từng lượt khớp Node trên lõi mô phỏng.
// Boards in verilog/fpga/bo.js: the top elaborates at the declared size, the pin file covers every port, and the host's turns match Node on the simulated core.
"use strict";
const test = require("node:test"), assert = require("node:assert");
const cp = require("child_process"), fs = require("fs"), os = require("os"), path = require("path");
const V = path.join(__dirname, "..", "verilog"), F = path.join(V, "fpga");
const BO = require("../verilog/fpga/bo.js"), M = require("../verilog/fpga/may-chu.js"), { load } = require("../verilog/nap.js");
const { runNode } = require("../verilog/chay.js"), { assemble } = require("../src/ghep.js");
const LOI = fs.readdirSync(V).filter(x => x.endsWith(".v") && x !== "tb.v").map(x => path.join(V, x)).concat(path.join(F, "vo_uart.v"));
const skip = cp.spawnSync("iverilog", ["-V"]).status !== 0 && "máy không có iverilog / iverilog not installed";
const dich = (ra, ...a) => { const r = cp.spawnSync("iverilog", ["-g2005", "-Wall", "-o", ra, ...a, ...LOI], { encoding: "utf8" }); assert.strictEqual(r.status, 0, r.stderr); };

for (const [ten, bo] of Object.entries(BO)) test(`bo ${ten}: đỉnh và tệp chân / top and pin file`, { skip }, () => {
  dich(os.devNull, "-s", "atx_bo", ...Object.entries({ ...bo.thamSo, CPB: bo.CPB }).map(([k, v]) => `-Patx_bo.${k}=${v}`), path.join(F, ten + ".v"));
  const cong = [...fs.readFileSync(path.join(F, ten + ".v"), "utf8").matchAll(/(?:input|output) wire (\w+)/g)].map(m => m[1]);
  const lpf = fs.readFileSync(path.join(F, ten + ".lpf"), "utf8"), chan = [...lpf.matchAll(/^LOCATE COMP "(\w+)" SITE "(\w+)"/gm)];
  assert.deepStrictEqual(chan.map(m => m[1]).sort(), cong.sort());
  assert.strictEqual(new Set(chan.map(m => m[2])).size, chan.length, "hai cổng chung một chân / two ports on one pin");
  const mhz = +lpf.match(/FREQUENCY PORT "clk" ([\d.]+) MHZ/)[1];
  assert.ok(Math.abs(mhz * 1e6 / bo.CPB / bo.baud - 1) < 0.01, "CPB lệch baud quá 1% / CPB is off by more than 1%");
});

test("máy chủ: từng lượt gửi, chờ khớp Node trên lõi mô phỏng / host turns match Node on the simulated core", { skip }, () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "atx-bo-")), hex = path.join(tmp, "d.hex"), vvp = path.join(tmp, "tb.vvp");
  try {
    dich(vvp, path.join(F, "tb_uart.v"));
    const moPhong = (cong, baud, luot) => {                      // thay cho cổng nối tiếp / stands in for the serial port
      const d = Buffer.concat(luot.map(x => x[0]));
      fs.writeFileSync(hex, [...d].map(x => x.toString(16).padStart(2, "0")).join("\n") + "\n");
      const o = cp.spawnSync("vvp", ["-n", vvp, "+tep=" + hex, "+n=" + d.length], { encoding: "utf8" }).stdout;
      const rx = Buffer.from([...o.matchAll(/^RX (\w\w)$/gm)].map(m => parseInt(m[1], 16)));
      assert.strictEqual(rx.length, luot.reduce((s, x) => s + x[1], 0), "số byte trả lời / reply length");
      return rx;
    };
    for (const [tep, goi] of [["bai/goi-ham.lenh", [["fib", 7], ["fib", 1]]], ["bai/bo-nho.lenh", [["tong", 4], ["doc8u", 65536]]]]) {
      const bytes = assemble(fs.readFileSync(path.join(V, tep), "utf8")).bytes, mod = load(bytes);
      const dong = M.taoDong(mod, goi.map(([h, ...a]) => ({ fn: mod.exports[h], args: a.map(BigInt) })), BO["colorlight-i5"].thamSo);
      assert.deepStrictEqual(M.chayTrenBo("", 0, dong, moPhong), goi.map(([h, ...a]) => runNode(bytes, h, a, mod.fns[mod.exports[h]].pt)));
    }
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});
