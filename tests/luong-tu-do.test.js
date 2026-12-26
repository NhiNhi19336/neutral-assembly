// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Bài thử đo, nhiễu đo, nhiễu hai qubit, rơi 1 -> 0 của luong-tu/. Ba lớp: cùng hạt giống so bản JS từng bước; trung bình
// nhiều quỹ đạo so ma trận mật độ tính đúng; bản cố ý hỏng phải bị bắt. Mô phỏng trên máy thường, không phải lượng tử thật.
// Tests for measurement, readout error, two-qubit noise and 1 -> 0 decay: same-seed runs against the JS model, trajectory
// averages against the exact density matrix, and deliberately broken sources that must be caught.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { assemble } = require("../src/ghep.js");
const R = require("../luong-tu/tham-chieu.js");

const SRC = fs.readFileSync(path.join(__dirname, "..", "luong-tu", "luong-tu.lenh"), "utf8");
const load = (src = SRC) => new WebAssembly.Instance(new WebAssembly.Module(assemble(src).bytes)).exports;
const state = (e, n) => { const f = new Float64Array(e.memory.buffer, 0, 2 * 2 ** n); return Array.from({ length: 2 ** n }, (_, k) => [f[2 * k], f[2 * k + 1]]); };
const diff = (a, b) => { let d = 0; a.forEach((x, k) => { const v = Math.max(Math.abs(x[0] - b[k][0]), Math.abs(x[1] - b[k][1])); if (!(v <= d)) d = v; }); return d; };   // NaN cũng bị bắt / NaN is caught too
const run = (e, op) => op[0] === "rz" ? e.rz(op[1], op[2]) : op[0] === "cnot" ? e.cnot(op[1], op[2]) : e[op[0]](op[1]);
const near = (count, total, p) => Math.abs(count / total - p) <= 5 * Math.sqrt(p * (1 - p) / total) + 1e-12;      // 5 độ lệch chuẩn / 5 sigma
const trap = f => assert.throws(f, WebAssembly.RuntimeError);
const PREP = [["h", 0], ["t", 0], ["h", 0], ["cnot", 0, 1], ["h", 1], ["s", 1], ["rz", 0, 0.7], ["cnot", 1, 0]];   // rối, biên độ phức / entangled, complex

// Một mạch trộn đủ loại, cùng hạt giống ở hai bên. Trả bước đầu tiên lệch, hay -1. / First differing step, or -1.
function compare(e, seed, steps = 60) {
  const g = new R.Rng(seed ^ 0x5a5a), n = 2 + (seed % 5), pick = k => Math.floor(g.next() * k);
  const ref = new R.State(n), rr = new R.Rng(seed);
  e.q_init(n); e.noise_seed(seed);
  for (let i = 0; i < steps; i++) {
    const q = pick(n), b = (q + 1 + pick(n - 1)) % n, p = g.next(), p2 = g.next(), T1 = 1 + 50 * g.next(), T2 = 2 * T1 * (1 - g.next());
    let x = 0, y = 0;
    try {
      switch (pick(9)) {
        case 0: x = e.measure(q); y = R.measure(ref, rr, q); break;
        case 1: x = e.measure_noisy(q, p, p2); y = R.measureNoisy(ref, rr, q, p, p2); break;
        case 2: x = e.noise2(q, b, p); y = R.noise2(ref, rr, q, b, p); break;
        case 3: x = e.damp(q, p); y = R.damp(ref, rr, q, p); break;
        case 4: x = e.noise_t1t2(q, 60 * p, T1, T2); y = R.noiseT1T2(ref, rr, q, 60 * p, T1, T2); break;
        case 5: e.cnot(q, b); ref.apply(["cnot", q, b]); break;
        case 6: e.rz(q, p); ref.apply(["rz", q, p]); break;
        default: e.h(q); ref.apply(["h", q]);
      }
    } catch (err) { if (err instanceof WebAssembly.RuntimeError) return i; throw err; }
    if (x !== y || diff(state(e, n), ref.amp) > 1e-12 || Math.abs(e.total_prob() - 1) > 1e-12) return i;
  }
  return -1;
}
// Trung bình |psi><psi| của N lần chạy so ma trận mật độ; mỗi ô lệch chuẩn <= 0.5. / Each entry has a standard deviation <= 0.5.
function averageError(e, seed, N, noisy, exact) {
  const sum = Array.from({ length: 16 }, () => [0, 0]), d = new R.Density(2);
  e.noise_seed(seed);
  for (let i = 0; i < N; i++) {
    e.q_init(2); for (const op of PREP) run(e, op); noisy(e);
    const a = state(e, 2);
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) { const s = sum[4 * r + c]; s[0] += a[r][0] * a[c][0] + a[r][1] * a[c][1]; s[1] += a[r][1] * a[c][0] - a[r][0] * a[c][1]; }
  }
  for (const op of PREP) d.apply(op); exact(d);
  return diff(sum.map(([x, y]) => [x / N, y / N]), d.rho.flat()) / (2.5 / Math.sqrt(N));       // <= 1 là đạt / <= 1 passes
}
const N = 20000;
const CHANNELS = {
  "T1/T2": [e => e.noise_t1t2(1, 20, 30, 40), d => d.t1t2(1, 20, 30, 40)],
  "chỉ T1 / T1 only (T2 = 2·T1)": [e => e.noise_t1t2(0, 20, 30, 60), d => d.t1t2(0, 20, 30, 60)],
  "hai qubit / two-qubit": [e => e.noise2(0, 1, 0.4), d => d.noise2(0, 1, 0.4)],
};

test("bẫy và trường hợp biên / traps and edge cases", () => {
  const e = load();
  trap(() => e.measure(0)); e.q_init(2); e.noise_seed(1);
  for (const f of [() => e.measure(2), () => e.measure_noisy(0, -0.1, 0), () => e.measure_noisy(0, 0, NaN), () => e.noise2(1, 1, 0.1), () => e.noise2(0, 2, 0.1),
    () => e.noise2(0, 1, 1.1), () => e.damp(0, 1.5), () => e.damp(-1, 0.5), () => e.noise_t1t2(0, 1, 10, 21), () => e.noise_t1t2(0, -1, 10, 10), () => e.noise_t1t2(2, 1, 10, 10)]) trap(f);
  for (let i = 0; i < 200; i++) {
    e.q_init(2); assert.equal(e.measure(0), 0); assert.equal(e.damp(0, 1), 0); assert.equal(e.noise2(0, 1, 0), 0);   // |0>: không rơi / no decay
    assert.equal(e.noise_t1t2(0, 0, 10, 10), 0); assert.equal(e.measure_noisy(0, 1, 0), 1);
    e.x(0); assert.equal(e.measure(0), 1); assert.equal(e.measure_noisy(0, 0, 1), 0); assert.equal(e.prob1(0), 1);   // đọc sai nhưng trạng thái vẫn 1 / wrong reading, state still 1
    assert.equal(e.damp(0, 1), 1); assert.equal(e.prob1(0), 0);
    const k = e.noise2(0, 1, 1); assert.ok(k >= 1 && k <= 15);
  }
});

test("cùng hạt giống, khớp bản JS từng bước / same seed, matches the JS model step by step", () => {
  const e = load();
  for (let s = 1; s <= 120; s++) assert.equal(compare(e, s), -1, `hạt / seed ${s}`);
});

test("đo: GHZ ra cùng kết quả, đo lại không đổi, tần suất đúng / measurement: GHZ agrees, repeats, right rates", () => {
  const e = load(); e.noise_seed(4); let ones = 0, tilt = 0;
  for (let i = 0; i < N; i++) {
    e.q_init(3); e.h(0); e.cnot(0, 1); e.cnot(1, 2);
    const a = e.measure(1); ones += a;
    assert.ok(e.measure(0) === a && e.measure(2) === a && e.measure(1) === a);
    e.q_init(1); e.h(0); e.t(0); e.h(0); tilt += e.measure(0);                      // P(1) = sin²(π/8)
  }
  assert.ok(near(ones, N, 0.5) && near(tilt, N, Math.sin(Math.PI / 8) ** 2), `${ones} ${tilt}`);
});

test("nhiễu đo: đọc sai đúng tỉ lệ từng chiều / readout error: right rate in each direction", () => {
  const e = load(); e.noise_seed(8); let w0 = 0, w1 = 0;
  for (let i = 0; i < N; i++) { e.q_init(1); w0 += e.measure_noisy(0, 0.03, 0.2); e.q_init(1); e.x(0); w1 += 1 - e.measure_noisy(0, 0.03, 0.2); }
  assert.ok(near(w0, N, 0.03) && near(w1, N, 0.2), `${w0 / N} ${w1 / N}`);
});

test("nhiễu hai qubit: 15 cặp đều nhau / two-qubit noise: 15 equally likely pairs", () => {
  const e = load(), c = Array(16).fill(0), M = 90000; e.q_init(2); e.noise_seed(3);
  for (let i = 0; i < M; i++) c[e.noise2(0, 1, 0.6)]++;
  assert.ok(near(c[0], M, 0.4) && c.slice(1).every(v => near(v, M, 0.04)), String(c));
});

test("rơi đúng chiều 1 -> 0: P(1) = e^(-t/T1) từ |1>, 0 từ |0> / decay direction", () => {
  const e = load(); e.noise_seed(6);
  for (const t of [5, 30, 90]) {
    let up = 0; for (let i = 0; i < N; i++) { e.q_init(1); e.x(0); e.noise_t1t2(0, t, 30, 45); up += Math.round(e.prob1(0)); }
    assert.ok(near(up, N, Math.exp(-t / 30)), `t = ${t}: ${up / N}`);
  }
  e.q_init(1); for (let i = 0; i < 1000; i++) assert.equal(e.noise_t1t2(0, 30, 30, 45) & 1, 0);
  assert.equal(e.prob1(0), 0);
});

test("trung bình quỹ đạo tiến tới ma trận mật độ / trajectory averages approach the density matrix", t => {
  const e = load();
  for (const [name, [a, b]] of Object.entries(CHANNELS)) { const r = averageError(e, 12, N, a, b); t.diagnostic(`${name}: ${r.toFixed(2)} của ngưỡng / of the bound`); assert.ok(r <= 1, name); }
  // Kênh đúng về lý thuyết / the exact channel itself: <X> của |+> = e^(-t/T2), P(1) của |1> = e^(-t/T1)
  const d = new R.Density(1); d.apply(["h", 0]); d.t1t2(0, 20, 30, 40);
  assert.ok(Math.abs(2 * d.rho[0][1][0] - Math.exp(-20 / 40)) <= 1e-15 && Math.abs(d.rho[1][1][0] - Math.exp(-20 / 30) / 2) <= 1e-15);
});

test("bản cố ý hỏng phải bị bắt / deliberately broken sources are caught", () => {
  const MUT = {
    "đo không chuẩn hóa / no renormalization": ["@68 1 @32 1 @159 @163 @68 0", "@68 1 @68 0"],
    "đo ra ngược / outcomes swapped": ["@160 @162 @32 2 @99 @4 127", "@160 @162 @32 2 @100 @4 127"],
    "p01, p10 đổi chỗ / p01 and p10 swapped": ["@16 rand @32 2 @32 1 @32 3 @27", "@16 rand @32 1 @32 2 @32 3 @27"],
    "nhiễu hai qubit đổi a, b / a and b swapped": ["@32 0 @32 4 @65 3 @113 @16 pauli\n@32 1", "@32 1 @32 4 @65 3 @113 @16 pauli\n@32 0"],
    "chỉ 14 cặp / only 14 pairs": ["@163 @68 15 @162", "@163 @68 14 @162"],
    "rơi ngược chiều / decay 0 -> 1": ["@32 0 @68 0 @68 0 @68 1 @32 3 @159 @163 @68 0 @68 0 @68 0 @68 0 @68 0 @16 gate1", "@32 0 @68 0 @68 0 @68 0 @68 0 @68 0 @68 0 @68 1 @32 3 @159 @163 @68 0 @16 gate1"],
    "không rơi thì để nguyên / no-jump branch does nothing": ["@32 4 @68 1 @32 1 @161 @159 @162 @68 0 @16 gate1", "@32 4 @68 0 @16 gate1"],
    "quên trừ 1/(2·T1) / forgets 1/(2·T1)": ["@68 0.5 @32 2 @163 @161 @68 0 @165", "@68 0 @32 2 @163 @161 @68 0 @165"],
  };
  for (const [name, [from, to]] of Object.entries(MUT)) {
    assert.equal(SRC.split(from).length, 2, name);
    const e = load(SRC.replace(from, to));
    let caught = 0; for (let s = 1; s <= 20; s++) if (compare(e, s) >= 0) caught++;
    assert.ok(caught >= 10, `${name}: chỉ bắt được ${caught}/20`);
  }
  // Lớp thứ hai phải tự bắt được, không cần bản JS cùng hạt / the average alone catches a classic mistake
  const [f, to] = MUT["không rơi thì để nguyên / no-jump branch does nothing"];
  assert.ok(averageError(load(SRC.replace(f, to)), 12, N, ...CHANNELS["chỉ T1 / T1 only (T2 = 2·T1)"]) > 1);
});
