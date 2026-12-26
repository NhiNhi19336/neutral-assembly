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

// Nhánh không chạy có rất nhiều khối lồng nhau (WebAssembly không giới hạn). Bản trước đếm độ sâu bằng 9 bit nên từ 512 khối
// là sai kết quả mà không báo. / A skipped branch with very many nested blocks (WebAssembly sets no limit). The previous core
// counted the depth in 9 bits, so from 512 blocks on it silently gave a wrong result.
test("quét qua 100, 255 tới 257, 512, 5000 khối lồng nhau / scanning over 100, 255 to 257, 512, 5000 nested blocks", t => {
  if (NO) return t.skip(SKIP);
  const tests = [100, 255, 256, 257, 512, 5000].map(n => ({ ten: "long " + n, calls: [{ ham: "f", args: [0] }, { ham: "g", args: [1] }],
    src: `@0:1 f 127 : 127\n@32 0 @4 127 ${"@2 ".repeat(n)}${"@11 ".repeat(n)}@65 1 @5 @65 2 @11\n@11\n` +
         `@0:1 g 127 : 127\n@2 @32 0 @13 0 ${"@2 ".repeat(n)}${"@11 ".repeat(n)}@65 7 @15 @11 @65 3\n@11\n` }));
  const r = V.compareAll(V.build(), tests);
  assert.deepStrictEqual(r.lech, []);
  assert.strictEqual(r.tong, 12);
});

// Ngăn xếp khối và ngăn xếp lời gọi có 256 ô: đầy đúng 256 vẫn khớp Node, thêm một thì bẫy 5 chứ không sai lặng lẽ.
// f: n khối đang mở, vòng ngoài cùng lặp lại; g: đệ quy n lần, mỗi lời gọi mở một khối.
// The block and call stacks hold 256 entries: exactly full still matches Node, one more traps 5, never a silent wrong result.
test("ngăn xếp khối, lời gọi đầy đúng 256 ô / block and call stacks exactly full at 256", t => {
  if (NO) return t.skip(SKIP);
  const f = n => ({ ten: "mở " + n, calls: [{ ham: "f", args: [3] }],
    src: `@0:1 f 127 : 127\n@3 127 ${"@2 ".repeat(n - 1)}@32 0 @65 1 @107 @34 0 @13 ${n - 1} ${"@11 ".repeat(n - 1)}@65 9 @11\n@11\n` });
  const g = n => ({ ten: "gọi " + n, calls: [{ ham: "g", args: [n - 1] }],
    src: "@0:1 g 127 : 127\n@32 0 @69 @4 127 @65 0 @5 @32 0 @65 1 @107 @16 0 @65 1 @106 @11\n@11\n" });
  const vvp = V.build(), r = V.compareAll(vvp, [255, 256].flatMap(n => [f(n), g(n)]));
  assert.deepStrictEqual(r.lech, []);
  assert.strictEqual(r.tong, 4);
  const day = V.compareAll(vvp, [257, 512].flatMap(n => [f(n), g(n)]));
  assert.strictEqual(day.lech.length, 4);
  for (const l of day.lech) assert.match(l, /chip bẫy 5/);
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
  ["LOI_CAI_BO_BYTE", "bộ tính", "div_u("],
  ["LOI_CAI_NOI", "bai/goi-ham", "tong_tim("],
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

// Vỏ UART và chương trình máy chủ: may-chu.js dựng dòng byte, tb_uart.v gửi từng bit vào vỏ, kết quả đọc về phải khớp Node.
// UART wrapper and host program: may-chu.js builds the byte stream, tb_uart.v sends it bit by bit, the replies must match Node.
test("vỏ UART + máy chủ: kết quả qua đường nối tiếp khớp Node / UART wrapper + host: results over serial match Node", t => {
  if (NO) return t.skip(SKIP);
  const cp = require("child_process"), fs = require("fs"), os = require("os"), path = require("path");
  const H = path.join(__dirname, "..", "verilog"), M = require("../verilog/fpga/may-chu.js");
  const { assemble } = require("../src/ghep.js"), { load } = require("../verilog/nap.js");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "atx-uart-"));
  const TS = { ROM_AW: 16, MEM_AW: 16, VS_AW: 10, NF_AW: 8, TB_AW: 8, TY_AW: 8 };   // khớp tb_uart.v / same as tb_uart.v
  const dich = d => { const o = path.join(tmp, d + ".vvp");
    const r = cp.spawnSync("iverilog", ["-g2005", "-Wall", "-o", o, ...(d ? ["-D", d] : []), ...["chia.v", "alu.v", "loi.v", "fpga/vo_uart.v", "fpga/tb_uart.v"].map(f => path.join(H, f))], { encoding: "utf8" });
    assert.strictEqual(r.status, 0, r.stderr); return o; };
  const chay = (vvp, src, calls) => {
    const bytes = src.endsWith(".lenh") ? assemble(fs.readFileSync(path.join(H, src), "utf8")).bytes : assemble(src).bytes;
    const mod = load(bytes), d = M.taoDong(mod, calls.map(([h, ...a]) => ({ fn: mod.exports[h], args: a.map(BigInt) })), TS);
    const hex = path.join(tmp, "dong.hex"); fs.writeFileSync(hex, [...d].map(x => x.toString(16).padStart(2, "0")).join("\n") + "\n");
    const o = cp.spawnSync("vvp", ["-n", vvp, "+tep=" + hex, "+n=" + d.length], { encoding: "utf8", maxBuffer: 1 << 26 }).stdout;
    assert.ok(o.includes("XONG"), "bàn thử UART không xong / UART testbench did not finish");
    const res = M.docTraLoi(Buffer.from(o.split("\n").filter(l => l.startsWith("RX ")).map(l => parseInt(l.slice(3), 16))));
    return calls.map(([h, ...a], i) => ({ ten: `${h}(${a.join(", ")})`, chip: res[i], node: V.runNode(bytes, h, a, mod.fns[mod.exports[h]].pt) }));
  };
  const BAI = [[V.ALU_SRC, [["add", 1, 2], ["div_s", 7, 0], ["div_s", -2147483648, -1], ["div_s", -7, 2], ["rem_u", 100, 7], ["mul", 123456, 789], ["clz", 1]]],
               ["bai/goi-ham.lenh", [["fib", 10]]],
               ["bai/bo-nho.lenh", [["doc8u", 12], ["ghi16", 1, -1], ["tong", 4], ["doc32", 65532], ["doc8u", 65536]]]];
  try {
    const vvp = dich(""); let n = 0;
    for (const [src, calls] of BAI) for (const x of chay(vvp, src, calls)) { assert.deepStrictEqual(x.chip, x.node, x.ten); n++; }
    t.diagnostic(`${n} lời gọi qua UART khớp Node / calls over UART match Node`);
    const hong = chay(dich("LOI_CAI_DIV_TRAN"), BAI[0][0], BAI[0][1]);
    assert.ok(hong.some(x => JSON.stringify(x.chip) !== JSON.stringify(x.node)), "lỗi cài không bị bắt qua UART / planted fault not caught over UART");
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});
