// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Mô hình tham chiếu viết độc lập bằng JS cho giai-ma/: dùng mảng bit, không dùng popcnt hay phép xor dồn.
// Independent JS reference for giai-ma/: plain bit arrays, no popcount tricks, no prefix-xor.
"use strict";
const bits = (x, n) => Array.from({ length: n }, (_, i) => Number((BigInt(x) >> BigInt(i)) & 1n));
const weight = b => b.reduce((a, v) => a + v, 0);
const toBig = b => b.reduce((a, v, i) => a | (BigInt(v) << BigInt(i)), 0n);

// Hội chứng mã lặp từ lỗi / repetition-code syndrome of an error
function repSyndrome(d, e) { const b = bits(e, d); return toBig(b.slice(0, d - 1).map((v, i) => v ^ b[i + 1])); }

// Mã lặp, vét cạn mọi lỗi (d nhỏ), lập bảng một lần / repetition code by exhaustive search (small d), one table per d
const repTables = new Map();
function repBrute(d, s) {
  if (!repTables.has(d)) {
    const t = new Map();
    for (let e = 0; e < 2 ** d; e++) { const k = repSyndrome(d, e), w = weight(bits(e, d)); if (!t.has(k) || w < t.get(k)[1]) t.set(k, [BigInt(e), w]); }
    repTables.set(d, t);
  }
  return repTables.get(d).get(s)[0];
}

// Mã lặp, d lớn: dựng lại từ trái sang phải với hai giả định bit đầu, lấy cái nhẹ hơn.
// Large d: rebuild left to right from both guesses for the first bit, keep the lighter one.
function repBuild(d, s) {
  const sb = bits(s, d - 1), cand = [0, 1].map(first => { const c = [first]; for (let i = 0; i < d - 1; i++) c.push(sb[i] ? 1 - c[i] : c[i]); return c; });
  return toBig(weight(cand[0]) <= weight(cand[1]) ? cand[0] : cand[1]);
}

// Mã nhỏ bất kỳ: hàng là mảng chỉ số qubit; thử theo trọng số tăng dần, cùng trọng số thì e nhỏ nhất.
// Any small code: rows as lists of qubit indices; search by increasing weight, smallest e within a weight.
function syndromeOf(rows, e) { return rows.reduce((s, row, r) => s | ((row.reduce((p, q) => p ^ ((e >> q) & 1), 0)) << r), 0) >>> 0; }
// Duyệt e tăng dần, chỉ thay khi nhẹ hơn hẳn: cùng trọng số thì giữ e nhỏ nhất. Ascending e, replace only if strictly lighter.
const mwTables = new Map();
function mwBrute(rows, n, s) {
  const key = JSON.stringify([rows, n]);
  if (!mwTables.has(key)) {
    const t = new Map();
    for (let e = 0; e < 2 ** n; e++) { const k = syndromeOf(rows, e), w = weight(bits(e, n)); if (!t.has(k) || w < t.get(k)[1]) t.set(k, [e, w]); }
    mwTables.set(key, t);
  }
  const hit = mwTables.get(key).get(s);
  return hit ? hit[0] : -1;
}
const mask = row => row.reduce((m, q) => m | (1 << q), 0) | 0;

module.exports = { bits, weight, repSyndrome, repBrute, repBuild, syndromeOf, mwBrute, mask };
