// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Bài thử giai-ma/: so bản @_x với mô hình JS độc lập (vét cạn và dựng lại), kiểm mã bề mặt d=3, mã Steane,
// và bản cố ý hỏng (cả JS lẫn @_x) phải bị bắt. Chỉ là phép tính bit trên máy thường.
// Tests for giai-ma/: @_x against an independent JS model; surface code d=3, Steane code; broken versions must be caught.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { assemble } = require("../src/ghep.js");
const R = require("../giai-ma/tham-chieu.js");

const SRC = fs.readFileSync(path.join(__dirname, "..", "giai-ma", "giai-ma.lenh"), "utf8");
const make = src => new WebAssembly.Instance(new WebAssembly.Module(assemble(src).bytes)).exports;
function rng(seed) { return () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const rand64 = (r, nbits) => { let x = 0n; for (let i = 0; i < nbits; i++) if (r() < 0.5) x |= 1n << BigInt(i); return x; };

// Mã bề mặt xoay d=3: qubit dữ liệu r*3+c. Rotated surface code d=3, data qubit r*3+c.
const SURF = { X: [[0, 1], [1, 2, 4, 5], [3, 4, 6, 7], [7, 8]], Z: [[0, 1, 3, 4], [4, 5, 7, 8], [2, 5], [3, 6]], ZL: [0, 1, 2], XL: [0, 3, 6] };
const STEANE = [[0, 2, 4, 6], [1, 2, 5, 6], [3, 4, 5, 6]];
const load = (e, rows) => rows.forEach((row, i) => e.mw_row(i, R.mask(row)));

// Bộ kiểm dùng lại cho bản đúng và bản hỏng; trả về số chỗ lệch. Shared check, returns mismatch count.
function mismatches(e) {
  let bad = 0;
  for (let d = 3; d <= 11; d += 2) for (let s = 0n; s < 1n << BigInt(d - 1); s++) if (e.rep_decode(d, s) !== R.repBrute(d, s)) bad++;
  load(e, SURF.Z);
  for (let s = 0; s < 16; s++) if (e.mw_decode(9, 4, s) !== R.mwBrute(SURF.Z, 9, s)) bad++;
  for (let x = 0; x < 512; x++) if (e.mw_syndrome(4, x) !== R.syndromeOf(SURF.Z, x)) bad++;
  load(e, [[0], [1], [2]]);                                     // sửa lỗi nặng đúng bằng n / correction of weight exactly n
  for (let s = 0; s < 8; s++) if (e.mw_decode(3, 3, s) !== R.mwBrute([[0], [1], [2]], 3, s)) bad++;
  return bad;
}

test("ghép hợp lệ / assembles and validates", () => { assert.ok(WebAssembly.validate(assemble(SRC).bytes)); });

test("bẫy khi gọi sai / traps on bad calls", () => {
  const e = make(SRC), T = WebAssembly.RuntimeError;
  for (const d of [1, 2, 4, 64, 65, -1]) assert.throws(() => e.rep_decode(d, 0n), T, `d=${d}`);
  assert.throws(() => e.rep_decode(5, 1n << 4n), T);             // s chỉ có 4 bit / s has only 4 bits
  assert.equal(e.rep_decode(63, (1n << 62n) - 1n), 0x2AAAAAAAAAAAAAAAn);
  assert.throws(() => e.mw_row(32, 1), T);
  assert.throws(() => e.mw_decode(0, 1, 0), T); assert.throws(() => e.mw_decode(21, 1, 0), T);
  assert.throws(() => e.mw_decode(3, 0, 0), T); assert.throws(() => e.mw_decode(3, 33, 0), T);
  assert.throws(() => e.mw_decode(3, 2, 4), T); assert.throws(() => e.mw_syndrome(0, 1), T);
  load(e, [[0, 1], [0, 1]]);
  assert.equal(e.mw_decode(2, 2, 1), -1);                          // hội chứng không thể có / unreachable syndrome
});

test("mã lặp: vét cạn d = 3..15 / repetition code exhaustive", () => {
  const e = make(SRC);
  for (let d = 3; d <= 15; d += 2) for (let s = 0n; s < 1n << BigInt(d - 1); s++) {
    const c = e.rep_decode(d, s);
    assert.equal(c, R.repBrute(d, s), `d=${d} s=${s}`);
    assert.equal(R.repSyndrome(d, c), s);
  }
});

test("mã lặp: mọi lỗi tới (d-1)/2 bit được sửa đúng / every error up to (d-1)/2 is corrected exactly", () => {
  const e = make(SRC);
  for (let d = 3; d <= 13; d += 2) for (let x = 0; x < 2 ** d; x++) {
    const w = R.weight(R.bits(x, d)), c = e.rep_decode(d, R.repSyndrome(d, x));
    if (w <= (d - 1) / 2) assert.equal(c, BigInt(x));
    else assert.equal(c, BigInt(x) ^ ((1n << BigInt(d)) - 1n));    // nặng hơn thì sai thành lỗi logic / heavier: logical error
  }
});

test("mã lặp: 4000 hội chứng ngẫu nhiên tới d = 63 / random syndromes up to d = 63", () => {
  const e = make(SRC), r = rng(11);
  for (let k = 0; k < 4000; k++) {
    const d = 3 + 2 * Math.floor(r() * 31), s = rand64(r, d - 1);
    assert.equal(e.rep_decode(d, s), R.repBuild(d, s), `d=${d} s=${s}`);
  }
});

test("mã bề mặt d=3: phép kiểm giao hoán, mọi lỗi 1 bit được sửa / surface code d=3", () => {
  const all = [...SURF.X.map(r => ["X", r]), ...SURF.Z.map(r => ["Z", r]), ["X", SURF.XL], ["Z", SURF.ZL]];
  for (const [ta, a] of all) for (const [tb, b] of all) if (ta !== tb) {
    const n = a.filter(q => b.includes(q)).length;
    assert.equal(n % 2, a === SURF.XL && b === SURF.ZL || a === SURF.ZL && b === SURF.XL ? 1 : 0, `${a} / ${b}`);
  }
  const e = make(SRC), zl = R.mask(SURF.ZL), xl = R.mask(SURF.XL);
  for (const [rows, logical] of [[SURF.Z, zl], [SURF.X, xl]]) {        // lỗi X đọc bằng phép kiểm Z, và ngược lại
    load(e, rows);
    let fails = 0;
    for (let x = 0; x < 512; x++) {
      const c = e.mw_decode(9, 4, R.syndromeOf(rows, x)), rest = x ^ c;
      assert.equal(c, R.mwBrute(rows, 9, R.syndromeOf(rows, x)));
      assert.equal(R.syndromeOf(rows, rest), 0);
      const fail = R.weight(R.bits(rest & logical, 9)) % 2;
      if (R.weight(R.bits(x, 9)) <= 1) assert.equal(fail, 0, `x=${x}`);
      fails += fail;
    }
    assert.ok(fails > 0 && fails < 512);                          // d=3 nên có lỗi 2 bit hỏng / some weight-2 errors fail
  }
});

test("mã Steane [[7,1,3]] và mã ngẫu nhiên / Steane code and random codes", () => {
  const e = make(SRC);
  load(e, STEANE);
  for (let q = 0; q < 7; q++) assert.equal(e.mw_decode(7, 3, R.syndromeOf(STEANE, 1 << q)), 1 << q);
  const r = rng(3);
  for (let k = 0; k < 40; k++) {
    const n = 2 + Math.floor(r() * 11), m = 1 + Math.floor(r() * 8);
    const rows = Array.from({ length: m }, () => [...Array(n).keys()].filter(() => r() < 0.4));
    load(e, rows);
    for (let t = 0; t < 30; t++) { const s = Math.floor(r() * 2 ** m); assert.equal(e.mw_decode(n, m, s), R.mwBrute(rows, n, s), `n=${n} m=${m} s=${s}`); }
  }
});

test("hai hàm @_x khớp nhau: mã lặp d=19 qua mw_decode (n=19) / both @_x decoders agree", () => {
  const e = make(SRC), r = rng(9), d = 19, rows = Array.from({ length: d - 1 }, (_, i) => [i, i + 1]);
  load(e, rows);
  for (let k = 0; k < 6; k++) { const s = Math.floor(r() * 2 ** (d - 1)); assert.equal(BigInt(e.mw_decode(d, d - 1, s)), e.rep_decode(d, BigInt(s))); }
});

test("mô hình JS cố ý hỏng phải bị bắt / deliberately broken JS models are caught", () => {
  const e = make(SRC), r = rng(5);
  const broken = {
    "không lấy phần bù / never complements": (d, s) => { const sb = R.bits(s, d - 1), c = [0]; for (let i = 0; i < d - 1; i++) c.push(sb[i] ? 1 - c[i] : c[i]); return c.reduce((a, v, i) => a | (BigInt(v) << BigInt(i)), 0n); },
    "lệch một bit / off by one": (d, s) => R.repBuild(d, s) << 1n & ((1n << BigInt(d)) - 1n),
    "hòa chọn bừa / prefers the heavier": (d, s) => R.repBuild(d, s) ^ ((1n << BigInt(d)) - 1n),
  };
  for (const [name, bad] of Object.entries(broken)) {
    let caught = 0;
    for (let k = 0; k < 50; k++) { const d = 3 + 2 * Math.floor(r() * 30), s = rand64(r, d - 1); if (bad(d, s) !== e.rep_decode(d, s)) caught++; }
    assert.ok(caught >= 10, `${name}: chỉ bắt ${caught}/50`);
  }
});

test("bản @_x cố ý hỏng phải bị bắt / deliberately broken @_x sources are caught", () => {
  assert.equal(mismatches(make(SRC)), 0);
  const edits = [
    ["@32 4 @123 @167 @65 1 @116 @32 0 @75", "@32 4 @123 @167 @65 1 @116 @32 0 @73"],   // phần bù ngược chiều / complement test reversed
    ["@32 4 @32 3 @32 2 @65 1 @106 @173", "@32 4 @32 3 @32 2 @173"],                   // c lệch một bit / c off by one
    ["@66 1 @32 0 @173 @134 @66 1 @125", "@66 1 @32 0 @173 @134 @66 2 @125"],           // mặt nạ sai / wrong mask
    ["@105 @65 1 @113 @32 2 @116", "@105 @65 3 @113 @32 2 @116"],                       // chẵn lẻ sai / wrong parity
    ["@32 3 @105 @32 6 @73", "@32 3 @105 @32 6 @77"],                                   // hòa lấy e lớn / ties pick the larger e
    ["@32 0 @65 1 @106 @33 6", "@32 0 @33 6"],                                          // bỏ sót e trọng số n / misses weight-n
  ];
  for (const [from, to] of edits) {
    assert.equal(SRC.split(from).length, 2, `không thấy đúng một chỗ / not exactly one match: ${from}`);
    let bad;
    try { bad = mismatches(make(SRC.replace(from, to))); } catch { bad = Infinity; }
    assert.ok(bad > 0, `không bắt được / not caught: ${to}`);
  }
});
