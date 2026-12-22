// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Mô hình tham chiếu viết độc lập bằng JavaScript (f64), chỉ dùng để so với luong-tu.lenh trong bài thử.
// Independent JavaScript reference model (f64), only used to check luong-tu.lenh in the tests.
// Cách viết cố ý khác bản @_x: ma trận là mảng số phức, CNOT là hoán vị chỉ số, sin/cos lấy từ Math.
// Deliberately written differently from the @_x version: matrices as complex arrays, CNOT as an index permutation, Math.sin/cos.
"use strict";
const R = Math.SQRT1_2;
const GATES = {
  h: [[[R, 0], [R, 0]], [[R, 0], [-R, 0]]],
  x: [[[0, 0], [1, 0]], [[1, 0], [0, 0]]],
  y: [[[0, 0], [0, -1]], [[0, 1], [0, 0]]],
  z: [[[1, 0], [0, 0]], [[0, 0], [-1, 0]]],
  s: [[[1, 0], [0, 0]], [[0, 0], [0, 1]]],
  t: [[[1, 0], [0, 0]], [[0, 0], [Math.cos(Math.PI / 4), Math.sin(Math.PI / 4)]]],
};
const rzMatrix = th => [[[Math.cos(th / 2), -Math.sin(th / 2)], [0, 0]], [[0, 0], [Math.cos(th / 2), Math.sin(th / 2)]]];
const mul = (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1]];

class State {
  constructor(n) { this.n = n; this.amp = Array.from({ length: 2 ** n }, (_, k) => [k === 0 ? 1 : 0, 0]); }
  gate(m, q) {
    const out = this.amp.map(a => a.slice());
    for (let k = 0; k < this.amp.length; k++) {
      const bit = (k >> q) & 1, k0 = k & ~(1 << q), k1 = k | (1 << q);
      out[k] = add(mul(m[bit][0], this.amp[k0]), mul(m[bit][1], this.amp[k1]));   // hàng = bit của k / row = bit of k
    }
    this.amp = out;
  }
  cnot(c, t) { this.amp = this.amp.map((_, k) => this.amp[((k >> c) & 1) ? k ^ (1 << t) : k].slice()); }
  apply(op) { if (op[0] === "cnot") this.cnot(op[1], op[2]); else if (op[0] === "rz") this.gate(rzMatrix(op[2]), op[1]); else this.gate(GATES[op[0]], op[1]); }
  probs() { return this.amp.map(([r, i]) => r * r + i * i); }
}
// splitmix64 viết lại bằng BigInt, độc lập với bản @_x / splitmix64 in BigInt, independent of the @_x version.
class Rng {
  constructor(seed) { this.s = BigInt(seed >>> 0); }
  next() {
    const M = (1n << 64n) - 1n;
    this.s = (this.s + 0x9E3779B97F4A7C15n) & M;
    let z = this.s;
    z = ((z ^ (z >> 30n)) * 0xBF58476D1CE4E5B9n) & M;
    z = ((z ^ (z >> 27n)) * 0x94D049BB133111EBn) & M;
    return Number((z ^ (z >> 31n)) >> 11n) / 2 ** 53;
  }
}
// Nhiễu Pauli như noise() của bản @_x: luôn tung hai lần / Pauli noise as in noise(): always two draws.
function noise(state, rng, q, px, pz) {
  const a = rng.next(), b = rng.next();
  let m = 0;
  if (a < px) { state.apply(["x", q]); m |= 1; }
  if (b < pz) { state.apply(["z", q]); m |= 2; }
  return m;
}
// Một lần tung: X, Y hay Z, như noise_pauli / one draw: X, Y or Z, as noise_pauli.
function noisePauli(state, rng, q, px, py, pz) {
  const a = rng.next();
  if (a < px) { state.apply(["x", q]); return 1; }
  if (a < px + py) { state.apply(["y", q]); return 3; }
  if (a < px + py + pz) { state.apply(["z", q]); return 2; }
  return 0;
}
// Công thức vật lý viết lại bằng Math.exp / physics formulas with Math.exp.
const H = 6.62607015e-34, KB = 1.380649e-23;                       // SI 2019, giá trị đúng / exact values
const idle = (t, T1, T2) => { const px = (1 - Math.exp(-t / T1)) / 4; return { px, pz: Math.max(0, (1 - Math.exp(-t / T2)) / 2 - px) }; };
const thermalP1 = (f, T) => 1 / (1 + Math.exp(H * f / (KB * T)));
module.exports = { State, GATES, rzMatrix, Rng, noise, noisePauli, idle, thermalP1 };
