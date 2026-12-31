// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Bộ dịch x86-64 nhanh (src/x64-nhanh.js): chạy thẳng trên máy Linux x86-64, so với cùng mô-đun trên Node, có và không có rào.
// Dùng lại mô-đun thử của tests/x64.test.js, thêm các ca riêng cho việc giữ giá trị trong thanh ghi.
"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const fs = require("fs"), os = require("os"), path = require("path"), cp = require("child_process");
const { assemble } = require("../src/ghep.js"), N = require("../src/x64-nhanh.js"), C = require("../src/x64.js");
const K = require("../tools/kiem-x64.js"), B = require("./x64/bai-thu.js");
const ROOT = path.join(__dirname, ".."), has = c => process.env.PATH.split(path.delimiter).some(d => fs.existsSync(path.join(d, c)));
const skip = has("clang") && has("ld.lld") && process.platform === "linux" && process.arch === "x64" ? false : "cần Linux x86-64, clang, ld.lld";
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "atx-nhanh-")); test.after(() => fs.rmSync(TMP, { recursive: true, force: true }));
let n = 0; const DA = [];
function build(src, opts) {
  const bytes = typeof src === "string" ? assemble(src).bytes : src, r = N.compile(bytes, opts), d = path.join(TMP, String(n++)); fs.mkdirSync(d);
  assert.ok(r.nhanh, "phải dịch bằng bộ nhanh"); const elf = N.link(r.asm, "linux", d); DA.push(elf);
  return { bytes, elf, funcs: r.funcs, wide: r.wide };
}
const { f64bits, f32bits } = K, NaN64 = f64bits(NaN), NaN32 = f32bits(NaN);

// Ca riêng. a: địa chỉ đổi giữa hai lần đọc. b: đổi ở cuối vòng. c: tám biến sống qua hai lệnh gọi, đổi ở giữa.
// h: biến đổi giữa hai lệnh gọi liền nhau. k: tự gọi với tham số đổi chỗ. m: ghi đè biến còn nằm trên ngăn xếp. o: biến phải bằng 0.
// p: hằng 0 khi đang giữ cờ, hằng đứng trước phép so. d*: so bằng với NaN rồi rẽ, chọn. chia: chia cho -1 không biết trước.
const RIENG = `
@0:5 1 1
@0:1 a 127 127 : 127
@32 0 @40 2 0 @26 @32 1 @33 0 @32 0 @40 2 0
@11
@0:1 b 127 127 127 : 127
@0:2 127
@32 0 @40 2 0 @33 3
@3 64
@32 3 @32 0 @40 2 0 @106 @33 3
@32 1 @33 0
@32 2 @65 1 @107 @34 2 @13 0
@11
@32 3
@11
@0:1 -tang 127 : 127
@32 0 @65 1 @106
@11
@0:1 c 127 : 127
@0:2 127 127 127 127 127 127 127 127
${[1, 2, 3, 4, 5, 6, 7, 8].map(i => `@32 0 @65 ${i} @108 @33 ${i}`).join("\n")}
@32 0 @16 2 @33 0
${"@3 64\n" + [1, 2, 3, 4, 5, 6, 7, 8].map(i => `@32 ${i} @32 ${i % 8 + 1} @106 @33 ${i}`).join("\n")}
@32 0 @65 1 @107 @34 0 @65 0 @74 @13 0
@11
@32 0 @16 2 @33 0
${[1, 2, 3, 4, 5, 6, 7, 8].map(i => `@32 0 @32 ${i} @115 @65 ${i} @108 @33 0`).join("\n")}
@32 0
@11
${[["d", 124, 97], ["e", 124, 98], ["f", 125, 91], ["g", 125, 92]].map(([t, k, m]) => `@0:1 ${t}1 ${k} ${k} : 127
@2 64 @32 0 @32 1 @${m} @13 0 @65 7 @15 @11 @65 9
@11
@0:1 ${t}2 ${k} ${k} : 127
@32 0 @32 1 @${m} @4 127 @65 7 @5 @65 9 @11
@11
@0:1 ${t}3 ${k} ${k} : 127
@65 7 @65 9 @32 0 @32 1 @${m} @27
@11
@0:1 ${t}4 ${k} ${k} : 127
@32 0 @32 1 @${m} @69
@11`).join("\n")}
@0:1 h 127 : 127
@0:2 127 127 127 127 127 127 127 127
@3 64
${[1, 2, 3, 4, 5, 6, 7, 8].map(i => `@32 ${i} @32 0 @106 @65 ${i} @115 @33 ${i}`).join("\n")}
@32 0 @65 1 @107 @34 0 @65 0 @74 @13 0
@11
@32 0 @16 2 @33 0
${[1, 2, 3, 4, 5, 6, 7, 8].map(i => `@32 ${i} @65 ${i} @108 @33 ${i}`).join("\n")}
@32 0 @16 2 @33 0
${[1, 2, 3, 4, 5, 6, 7, 8].map(i => `@32 0 @65 31 @108 @32 ${i} @106 @33 0`).join("\n")}
@32 0
@11
@0:1 k 127 127 127 : 127
@32 2 @69 @4 127 @32 0 @65 10 @108 @32 1 @106 @5 @32 1 @32 0 @32 2 @65 1 @107 @16 21 @11
@11
@0:1 m 127 127 : 127
@32 0 @32 1 @33 0 @32 0 @107
@11
@0:1 o 127 : 127
@0:2 127 127
@32 0 @4 64 @32 0 @33 1 @11 @32 1 @32 2 @106
@11
@0:1 p 127 127 : 127
@65 0 @65 5 @32 0 @32 1 @72 @27 @65 3 @32 0 @76 @106
@11
@0:1 chia 127 127 : 127
@32 0 @32 1 @109
@11
@0:1 du 126 126 : 126
@32 0 @32 1 @129
@11
`;
const RCALLS = [["a", [0, 65532]], ["a", [0, 65533]], ["a", [65533, 0]], ["b", [0, 8, 3]], ["b", [0, 65533, 2]], ["b", [65532, 0, 2]], ...[0, 1, 2, 5, 9].map(v => ["c", [v]]),
  ...["d", "e"].flatMap(t => [1, 2, 3, 4].flatMap(i => [[f64bits(1), f64bits(1)], [f64bits(1), f64bits(2)], [NaN64, NaN64], [NaN64, 0n], [0n, f64bits(-0)]].map(a => [t + i, a]))),
  ...["f", "g"].flatMap(t => [1, 2, 3, 4].flatMap(i => [[f32bits(1), f32bits(1)], [f32bits(1), f32bits(2)], [NaN32, NaN32], [NaN32, 0n], [0n, f32bits(-0)]].map(a => [t + i, a]))),
  ...[1, 3, 6].map(v => ["h", [v]]), ...[0, 1, 2, 3].map(v => ["k", [1, 2, v]]), ["m", [9, 4]], ["o", [0]], ["o", [6]], ...[[1, 2], [2, 1], [3, 3], [4, 0xffffffff]].map(a => ["p", a]),
  ["chia", [7, 0xffffffff]], ["chia", [0x80000000, 0xffffffff]], ["chia", [0x80000000, 2]], ["chia", [1, 0]], ["du", [1n << 63n, (1n << 64n) - 1n]], ["du", [100n, 7n]]];

for (const rao of [false, true]) {
  const o = { rao }, ten = rao ? " (rào)" : "";
  const khop = (nm, src, calls, t) => { const r = K.compare(build(src, o), calls); assert.deepEqual(r.bad.slice(0, 8), [], nm); if (t) t.diagnostic(`${nm}: ${calls.length} lệnh gọi`); };
  test("ca riêng của việc giữ giá trị trong thanh ghi" + ten, { skip }, () => khop("riêng", RIENG, RCALLS));
  test("66 lệnh số nguyên với giá trị biên" + ten, { skip, timeout: 120000 }, t => khop("số nguyên", B.opModule(), B.opCalls(), t));
  test("bộ nhớ khối" + ten, { skip, timeout: 120000 }, t => { for (let s = 1; s <= 5; s++) khop("khối " + s, B.BULK(), B.bulkCalls(s * 7919, 60)); });
  test("bảng hàm" + ten, { skip, timeout: 120000 }, t => { for (let s = 1; s <= 5; s++) khop("bảng " + s, B.TBL(), B.tableCalls(s * 7919, 60)); });
  // bài thật: trình ghép và bộ dịch viết bằng @_x phải ra y như bản dịch cũ
  test("tu-ghep và tu-dich ra trùng từng byte" + ten, { skip, timeout: 120000 }, () => {
    const g = f => assemble(fs.readFileSync(path.join(ROOT, f), "utf8")).bytes, x64 = g("tu-dich/x64.lenh"), chay = (e, i) => { const r = cp.spawnSync(e, [], { input: i, maxBuffer: 1 << 28 }); assert.equal(r.status, 0, r.stderr); return r.stdout; };
    assert.ok(chay(build(g("tu-ghep/atx.lenh"), o).elf, fs.readFileSync(path.join(ROOT, "tu-dich/x64.lenh"))).equals(Buffer.from(x64)), "trình ghép");
    const d = path.join(TMP, "cu" + n++); fs.mkdirSync(d); const cu = C.link(C.compile(x64).asm, "linux", d);
    assert.ok(chay(build(x64, o).elf, x64).equals(chay(cu, x64)), "bộ dịch");
  });
}
test("mô-đun có v128 giao lại cho bộ dịch cũ, ra y như cũ", () => { const b = assemble(fs.readFileSync(path.join(ROOT, "vi-du/tong-vecto.lenh"), "utf8")).bytes, r = N.compile(b); assert.equal(r.nhanh, false); assert.equal(r.asm, C.compile(b).asm); });
test("chỉ dùng lệnh chip Ivy Bridge có", { skip }, () => {
  const duoc = new Set((Object.values(N.LENH_DUOC_DUNG).join(" ") + " nop nopw nopl xchg").split(" ")), dk = /^(j|set|cmov)n?(o|b|ae?|e|be|s|p|le?|ge?)$/, la = new Set();
  for (const e of DA) for (const l of cp.execFileSync("llvm-objdump", ["-d", "--no-show-raw-insn", "--x86-asm-syntax=intel", e], { maxBuffer: 1 << 28 }).toString().split("\n")) { const m = /^\s*[0-9a-f]+:\s+(\S+)/.exec(l); if (m && !duoc.has(m[1]) && !dk.test(m[1])) la.add(m[1]); }
  assert.deepEqual([...la], []);
});
