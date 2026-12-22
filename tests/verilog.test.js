// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Bài thử dự án phụ verilog/: lõi Verilog chạy cùng bộ bài với Node (và i32.wast chính thức), phải khớp hết;
// mỗi lỗi cài cố ý phải bị bắt bằng so kết quả (lõi vẫn dịch được), đúng hàm bị ảnh hưởng.
// Tests for the verilog/ side project: the Verilog core runs the same tests as Node (and the official i32.wast) and must
// match all of them; every planted fault must be caught by comparing results (the core still compiles), at the right function.
"use strict";
const test = require("node:test"), assert = require("node:assert");
const V = require("../verilog/chay.js");
const NO = !V.hasTool("iverilog") || !V.hasTool("vvp");
const SKIP = "chưa cài Icarus Verilog (iverilog, vvp) / Icarus Verilog not installed";

test("lõi Verilog khớp Node và i32.wast ở mọi lời gọi / the Verilog core matches Node and i32.wast on every call", t => {
  if (NO) return t.skip(SKIP);
  const r = V.compareAll(V.build());
  t.diagnostic(`${r.bai} mô-đun, ${r.tong} lời gọi, ${r.dacTa} ca i32.wast; bỏ qua ${r.boQua.length} ví dụ ngoài tập`);
  assert.deepStrictEqual(r.lech, []);
  assert.strictEqual(r.dacTa, 374);
  assert.ok(r.dacTaWast >= 570, "ca .wast khớp đặc tả / .wast cases matching the spec: " + r.dacTaWast);
  assert.ok(r.bai >= 14 && r.tong > 25000);
});

test("bản chỉ i32 (ATX_CHI_I32, cho iCE40) khớp Node, bắt lỗi cài / the i32-only build matches Node, catches a planted fault", t => {
  if (NO) return t.skip(SKIP);
  const r = V.compareAll(V.build(["ATX_CHI_I32"]), V.allTests(), { chiI32: true });
  t.diagnostic(`${r.bai} mô-đun, ${r.tong} lời gọi, ${r.dacTa} ca i32.wast`);
  assert.deepStrictEqual(r.lech, []);
  assert.strictEqual(r.dacTa, 374);
  assert.ok(r.tong > 10000);
  const h = V.compareAll(V.build(["ATX_CHI_I32", "LOI_CAI_LOAD16S"]), V.allTests().filter(x => x.ten.includes("bai/bo-nho")), { chiI32: true });
  assert.ok(h.lech.some(l => l.includes("doc16s(")), "lỗi cài không bị bắt / planted fault not caught");
});

// [lỗi cài, phần bài cần chạy, hàm phải lệch] / [planted fault, tests to run, function that must differ]
const CAI = [
  ["LOI_CAI_DIV_TRAN", "i32.wast", "div_s("],
  ["LOI_CAI_LOAD16S", "bai/bo-nho", "doc16s("],
  ["LOI_CAI_BR_GIA_TRI", "bai/dieu-khien", "bo_thua("],
  ["LOI_CAI_QUET", "bai/bo-nho", "quet("],
  ["LOI_CAI_KHUNG", "bai/goi-ham", "tong_tim("],
  ["LOI_CAI_CHIA_BUOC", "bộ tính", "div_u("],
  ["LOI_CAI_NHAN", "bộ tính", "mul("],
  ["LOI_CAI_CHIA_DAU", "bộ tính", "rem_s("],
  ["LOI_CAI_BR_TABLE", "bai/bang", "chon("],
  ["LOI_CAI_KIEU_GOI", "bai/bang", "goi("],
  ["LOI_CAI_I64_DICH", "bộ tính i64", "shl("],
  ["LOI_CAI_I64_TRAN", "bộ tính i64", "div_s("],
  ["LOI_CAI_I64_MO_RONG", "bộ tính i64", "extend_i32_u("],
  ["LOI_CAI_I64_LOAD32S", "bai/so64", "doc_rieng("],
];
for (const [d, phan, ham] of CAI) {
  test(`lỗi cài ${d} bị bắt / planted fault ${d} is caught`, t => {
    if (NO) return t.skip(SKIP);
    const r = V.compareAll(V.build([d]), V.allTests().filter(x => x.ten.includes(phan)));
    assert.ok(r.lech.length > 0, "lỗi cài vào mà so kết quả không thấy / fault not seen");
    assert.ok(r.lech.some(l => l.includes(ham)), "lệch nhưng không ở " + ham + ": " + r.lech[0]);
  });
}

// Chứng hình thức bộ chia (hinh-thuc/chia.v) và: lỗi cài trong bộ chia phải làm phép chứng hỏng.
// Formal proof of the divider, and planted divider faults must break it.
const NOY = !V.hasTool("yosys");
test("bộ chia: chứng hình thức qua, lỗi cài làm chứng hỏng / divider: proofs pass, planted faults break them", t => {
  if (NOY) return t.skip("chưa cài Yosys / Yosys not installed");
  const cp = require("child_process"), path = require("path");
  const run = (...a) => cp.spawnSync(process.execPath, [path.join(__dirname, "../verilog/mach.js"), "chia", ...a], { encoding: "utf8" });
  const ok = run();
  assert.strictEqual(ok.status, 0, ok.stdout + ok.stderr);
  assert.strictEqual((ok.stdout.match(/✓/g) || []).length, 5);
  for (const d of ["-DLOI_CAI_CHIA_BUOC", "-DLOI_CAI_CHIA_DAU", "-DLOI_CAI_NHAN"]) {
    const r = run(d);
    assert.notStrictEqual(r.status, 0, d + " không làm chứng hỏng / did not break the proof");
  }
});
