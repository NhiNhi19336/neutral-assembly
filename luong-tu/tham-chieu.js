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
// ---- đo, nhiễu đo, nhiễu hai qubit, rơi 1 -> 0 / measurement, readout error, two-qubit noise, decay ----
// Cách viết khác bản @_x: chọn nhánh theo xác suất đã chuẩn hóa, rồi áp toán tử Kraus và chia cho chuẩn của vectơ.
// Written differently from the @_x version: pick a branch, apply the Kraus operator, divide by the vector's norm.
const PAULI = { 1: "x", 2: "z", 3: "y" };
const real = m => m.map(r => r.map(v => [v, 0]));
const p1Of = (state, q) => { const p = state.probs(), one = p.filter((_, k) => (k >> q) & 1).reduce((a, b) => a + b, 0); return one / p.reduce((a, b) => a + b, 0); };
function kraus(state, q, m) {
  state.gate(real(m), q);
  const norm = Math.hypot(...state.amp.flat());
  state.amp = state.amp.map(([a, b]) => [a / norm, b / norm]);
}
function measure(state, rng, q) {
  const bit = rng.next() < p1Of(state, q) ? 1 : 0;
  kraus(state, q, bit ? [[0, 0], [0, 1]] : [[1, 0], [0, 0]]);
  return bit;
}
function measureNoisy(state, rng, q, p01, p10) {
  const bit = measure(state, rng, q), wrong = rng.next() < (bit ? p10 : p01);
  return wrong ? 1 - bit : bit;
}
function noise2(state, rng, a, b, p) {
  const u = rng.next();
  if (u >= p) return 0;
  const k = 1 + Math.min(14, Math.floor(u / p * 15));
  if (k & 3) state.apply([PAULI[k & 3], a]);
  if (k >> 2) state.apply([PAULI[k >> 2], b]);
  return k;
}
function damp(state, rng, q, g) {
  const jump = rng.next() < g * p1Of(state, q);
  kraus(state, q, jump ? [[0, Math.sqrt(g)], [0, 0]] : [[1, 0], [0, Math.sqrt(1 - g)]]);
  return jump ? 1 : 0;
}
const t1t2 = (t, T1, T2) => ({ g: 1 - Math.exp(-t / T1), pz: (1 - Math.exp(-t * Math.max(0, 1 / T2 - 1 / (2 * T1)))) / 2 });
function noiseT1T2(state, rng, q, t, T1, T2) {
  const { g, pz } = t1t2(t, T1, T2), fell = damp(state, rng, q, g);
  if (rng.next() < pz) { state.apply(["z", q]); return fell | 2; }
  return fell;
}
// Ma trận mật độ: phép tính đúng (không ngẫu nhiên) mà trung bình các quỹ đạo phải tiến tới.
// Density matrix: the exact, non-random result that the average over trajectories must approach.
class Density {
  constructor(n) { this.n = n; this.N = 2 ** n; this.rho = Array.from({ length: this.N }, (_, i) => Array.from({ length: this.N }, (_, j) => [i + j === 0 ? 1 : 0, 0])); }
  // rho -> tổng K·rho·K†, mỗi K là tích các phép một qubit [[ma trận, qubit], ...] / sum of K rho K†, each K a product of one-qubit maps
  channel(ks) {
    const out = this.rho.map(r => r.map(() => [0, 0]));
    const left = (rho, m, q) => rho.map((_, i) => rho.map((_, j) => add(mul(m[(i >> q) & 1][0], rho[i & ~(1 << q)][j]), mul(m[(i >> q) & 1][1], rho[i | (1 << q)][j]))));
    const dagger = rho => rho.map((_, i) => rho.map((_, j) => [rho[j][i][0], -rho[j][i][1]]));
    for (const k of ks) {
      let r = this.rho;
      for (const [m, q] of k) r = dagger(left(dagger(left(r, m, q)), m, q));
      r.forEach((row, i) => row.forEach((v, j) => { out[i][j] = add(out[i][j], v); }));
    }
    this.rho = out;
  }
  cnot(c, t) { const f = k => ((k >> c) & 1) ? k ^ (1 << t) : k; this.rho = this.rho.map((_, i) => this.rho.map((_, j) => this.rho[f(i)][f(j)].slice())); }
  apply(op) { if (op[0] === "cnot") this.cnot(op[1], op[2]); else this.channel([[[op[0] === "rz" ? rzMatrix(op[2]) : GATES[op[0]], op[1]]]]); }
  noise2(a, b, p) {
    const I = real([[1, 0], [0, 1]]), P = [I, GATES.x, GATES.z, GATES.y], w = (m, s) => m.map(r => r.map(([x, y]) => [x * s, y * s])), ks = [];
    for (let k = 0; k < 16; k++) ks.push([[w(P[k & 3], Math.sqrt(k ? p / 15 : 1 - p)), a], [P[k >> 2], b]]);
    this.channel(ks);
  }
  t1t2(q, t, T1, T2) {
    const { g, pz } = t1t2(t, T1, T2);
    this.channel([[[real([[1, 0], [0, Math.sqrt(1 - g)]]), q]], [[real([[0, Math.sqrt(g)], [0, 0]]), q]]]);
    this.channel([[[real([[Math.sqrt(1 - pz), 0], [0, Math.sqrt(1 - pz)]]), q]], [[real([[Math.sqrt(pz), 0], [0, -Math.sqrt(pz)]]), q]]]);
  }
}
module.exports = { State, GATES, rzMatrix, Rng, noise, noisePauli, idle, thermalP1, measure, measureNoisy, noise2, damp, noiseT1T2, t1t2, Density };
