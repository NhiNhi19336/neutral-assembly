// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Bài thử verilog/rieng/: lõi cắt theo bài (nấc 1) và hàm thành mạch (nấc 2) phải khớp Node; lỗi cài cố ý phải bị bắt.
// Tests for verilog/rieng/: the trimmed core (level 1) and functions as circuits (level 2) must match Node; planted faults must be caught.
"use strict";
const test = require("node:test"), assert = require("node:assert"), path = require("path");
const V = require("../verilog/chay.js"), R = require("../verilog/rieng/chay.js"), C = require("../verilog/rieng/cat.js"), D = require("../verilog/rieng/dich.js");
const { docTep } = require("../verilog/rieng/doc.js"), { load } = require("../verilog/nap.js"), { assemble } = require("../src/ghep.js");
const NO = !V.hasTool("iverilog") || !V.hasTool("vvp") ? "chưa cài Icarus Verilog / Icarus Verilog not installed" : false;
const NOY = V.hasTool("yosys") ? false : "chưa cài Yosys / Yosys not installed";
const doc = t => docTep(path.join(__dirname, "..", t));
const goi = (ham, ...args) => args.map(a => ({ ham, args: a }));
const BAI = [["vi-du/fibonacci.lenh", goi("fib", ["0"], ["10"], ["40"])], ["vi-du/giai-thua.lenh", goi("giai_thua", ["0"], ["20"], ["21"])],
  ["verilog/bai/do-nhip.lenh", goi("ucln", ["1071", "462"], ["0", "9"])], ["verilog/bai/do-nhip.lenh", goi("bam", ["0"], ["9"])],
  ["verilog/bai/do-nhip.lenh", goi("mu_du", ["123456", "1000003", "2147483647"], ["2", "5", "0"])]];

test("nấc 1, nấc 2 khớp Node; nấc 1 đúng từng nhịp như lõi chung / both levels match Node; level 1 matches the core clock for clock", { skip: NO }, async t => {
  const r = await R.soHet(60);
  t.diagnostic(`${r.bai} bài, ${r.n} lời gọi / programs, calls`);
  assert.deepStrictEqual(r.lech, []);
  assert.ok(r.n > 27000);
});

test("nấc 1: cắt nhầm bất kỳ mã nào bài cần đều bị bắt / trimming away any opcode the program needs is caught", { skip: NO }, t => {
  let so = 0;
  for (const [tep, calls] of BAI) {
    const b = doc(tep), c = C.cat(b, calls[0].ham), want = calls.map(x => R.node(b, c.mod, x));
    for (const o of c.dung) {
      const r = R.chayLoi(C.catMach(new Set([...c.dung].filter(x => x !== o)), c.cs), c.mod, calls, 50000);
      assert.ok(r.some((x, i) => !R.nhu(x, want[i])), `${calls[0].ham}: bỏ @${o} mà không lộ / dropping @${o} went unseen`); so++;
    }
  }
  t.diagnostic(`${so} lỗi cài, bắt hết / planted faults, all caught`);
});

test("nấc 1: nạp nhầm bài khác thì bẫy 6, không ra số sai / loading another program traps 6 instead of a wrong number", { skip: NO }, () => {
  const v = C.cat(doc("vi-du/fibonacci.lenh"), "fib").v, m = load(assemble("@0:1 f 127 127 : 127\n@32 0 @32 1 @115\n@11\n").bytes);
  assert.strictEqual(R.chayLoi(v, m, goi("f", ["5", "3"]))[0].bay, 6);
});

test("nấc 2: bỏ bất kỳ lệnh ghi biến, ngăn xếp, bộ nhân chia nào đều bị bắt / dropping any register write is caught", { skip: NO }, t => {
  let so = 0;
  for (const [tep, calls] of BAI) {
    const b = doc(tep), m = load(b), r = D.dich(b, calls[0].ham), want = calls.map(x => R.node(b, m, x)), dong = r.v.split("\n");
    dong.forEach((l, i) => {
      if (!/^ {12,}(l\d+|s\d+_\d+|go) <= /.test(l)) return;
      const x = R.chayMach({ ...r, v: dong.filter((_, j) => j !== i).join("\n") }, calls, 20000); so++;
      assert.ok(x.some((y, j) => !R.nhu(y, want[j])), `${calls[0].ham}: bỏ "${l.trim()}" mà không lộ / went unseen`);
    });
  }
  t.diagnostic(`${so} lỗi cài, bắt hết / planted faults, all caught`);
});

test("nấc 2: mọi biểu thức = bộ tính của lõi với mọi a, b; biểu thức sai làm phép chứng hỏng / every expression equals the core's unit for all a, b; wrong ones break the proof", { skip: NOY }, async () => {
  assert.deepStrictEqual(await R.hinhThuc(), { so: 50, sai: [] });
  for (const [a, b] of [[">>>", ">>"], ["$signed(", "("], [" < ", " <= "], ["{32'd0, a32}", "{{32{a32[31]}}, a32}"]])
    assert.ok((await R.hinhThuc(s => s.replace(a, b))).sai.length, `${a} -> ${b}`);
});

test("nấc 2: ngoài tập thì từ chối có lý do / outside the subset is refused with a reason", () => {
  for (const [tep, ham, ly] of [["vi-du/tong-mang.lenh", "tong", /bộ nhớ/], ["verilog/bai/goi-ham.lenh", "fib", /đệ quy/], ["verilog/bai/bang.lenh", "goi", /gián tiếp/],
    ["vi-du/so-thuc.lenh", null, /ngoài tập|i32, i64/]]) {
    const b = doc(tep), t = ham || WebAssembly.Module.exports(new WebAssembly.Module(b))[0].name;
    assert.throws(() => D.dich(b, t), ly);
  }
});
