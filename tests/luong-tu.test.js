// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Bài thử luong-tu/: kiểm bằng toán (tổng xác suất, H·H = I, Bell, GHZ, tính tay) và so mạch ngẫu nhiên với
// mô hình tham chiếu độc lập; mô hình cố ý hỏng phải bị bắt. Đây là mô phỏng trên máy thường, không phải lượng tử thật.
// Tests for luong-tu/: math checks plus random circuits against an independent reference; broken models must be caught.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { assemble } = require("../src/ghep.js");
const { State, GATES, rzMatrix } = require("../luong-tu/tham-chieu.js");

const SRC = fs.readFileSync(path.join(__dirname, "..", "luong-tu", "luong-tu.lenh"), "utf8");
const BYTES = assemble(SRC).bytes;
const EPS = 1e-12;            // sai số cho phép khi so cả vectơ / tolerance for whole-state comparisons
const load = () => new WebAssembly.Instance(new WebAssembly.Module(BYTES)).exports;
const state = (e, n) => { const f = new Float64Array(e.memory.buffer, 0, 2 * 2 ** n); return Array.from({ length: 2 ** n }, (_, k) => [f[2 * k], f[2 * k + 1]]); };
const maxDiff = (a, b) => Math.max(...a.map((x, k) => Math.max(Math.abs(x[0] - b[k][0]), Math.abs(x[1] - b[k][1]))));
const run = (e, op) => op[0] === "rz" ? e.rz(op[1], op[2]) : op[0] === "cnot" ? e.cnot(op[1], op[2]) : e[op[0]](op[1]);
function rng(seed) { return () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function circuit(r, n, len) {
  const ops = [];
  for (let i = 0; i < len; i++) {
    const kind = ["h", "x", "y", "z", "s", "t", "rz", "cnot"][Math.floor(r() * (n > 1 ? 8 : 7))];
    const q = Math.floor(r() * n);
    if (kind === "cnot") { let t = Math.floor(r() * (n - 1)); if (t >= q) t++; ops.push(["cnot", q, t]); }
    else if (kind === "rz") ops.push(["rz", q, (r() * 2 - 1) * 20]);
    else ops.push([kind, q]);
  }
  return ops;
}

test("ghép hợp lệ / assembles and validates", () => { assert.ok(WebAssembly.validate(BYTES)); });

test("giới hạn qubit và bẫy / qubit limit and traps", () => {
  const e = load();
  assert.equal(e.q_init(0), -1); assert.equal(e.q_init(21), -1); assert.equal(e.q_init(-3), -1);
  assert.throws(() => e.h(0), WebAssembly.RuntimeError);           // chưa khởi tạo / not initialized
  assert.throws(() => e.total_prob(), WebAssembly.RuntimeError);
  assert.equal(e.q_init(3), 0); assert.equal(e.num_qubits(), 3);
  assert.throws(() => e.x(3), WebAssembly.RuntimeError);
  assert.throws(() => e.x(-1), WebAssembly.RuntimeError);
  assert.throws(() => e.cnot(1, 1), WebAssembly.RuntimeError);
  assert.throws(() => e.prob(8), WebAssembly.RuntimeError);
  assert.throws(() => e.rz(0, NaN), WebAssembly.RuntimeError);
  assert.throws(() => e.q_cos(1e7), WebAssembly.RuntimeError);
});

test("20 qubit: H trên mọi qubit, tổng xác suất = 1 / H on all 20 qubits", () => {
  const e = load();
  assert.equal(e.q_init(20), 0);
  for (let q = 0; q < 20; q++) e.h(q);
  assert.ok(Math.abs(e.total_prob() - 1) <= EPS);
  assert.ok(Math.abs(e.prob(12345) - 2 ** -20) <= 1e-18);
  assert.ok(Math.abs(e.prob1(7) - 0.5) <= EPS);
  assert.equal(e.q_init(2), 0);                                     // khởi tạo lại nhỏ hơn / re-init smaller
  assert.deepEqual(state(e, 2), [[1, 0], [0, 0], [0, 0], [0, 0]]);
});

test("Bell và GHZ / Bell and GHZ", () => {
  const e = load();
  e.q_init(2); e.h(0); e.cnot(0, 1);
  const pb = [0, 1, 2, 3].map(e.prob);
  assert.ok(Math.abs(pb[0] - 0.5) <= 1e-15 && Math.abs(pb[3] - 0.5) <= 1e-15 && pb[1] === 0 && pb[2] === 0, String(pb));
  e.q_init(3); e.h(0); e.cnot(0, 1); e.cnot(1, 2);
  const pg = [0, 1, 2, 3, 4, 5, 6, 7].map(e.prob);
  assert.ok(Math.abs(pg[0] - 0.5) <= 1e-15 && Math.abs(pg[7] - 0.5) <= 1e-15 && pg.slice(1, 7).every(p => p === 0), String(pg));
  assert.ok(Math.abs(e.prob1(2) - 0.5) <= 1e-15);
});

test("đẳng thức cổng tính tay / hand-checked gate identities", () => {
  const e = load();
  const r = rng(7);
  const prep = n => { e.q_init(n); for (const op of circuit(r, n, 30)) run(e, op); return state(e, n); };
  for (const [ops, want] of [
    [[["h", 1], ["h", 1]], s => s],                                                   // H·H = I
    [[["s", 0], ["s", 0], ["z", 0]], s => s],                                         // S·S = Z
    [[["t", 2], ["t", 2], ["s", 2], ["z", 2]], s => s],                             // T·T = S, S·S = Z, Z·Z = I
    [[["x", 0], ["x", 0], ["y", 1], ["y", 1], ["cnot", 0, 2], ["cnot", 0, 2]], s => s], // X·X = Y·Y = CNOT·CNOT = I
    [[["rz", 1, 2 * Math.PI]], s => s.map(([a, b]) => [-a, -b])],                    // Rz(2π) = -I
  ]) {
    const before = prep(3);
    for (const op of ops) run(e, op);
    assert.ok(maxDiff(state(e, 3), want(before)) <= 1e-14, JSON.stringify(ops));
  }
  // H·T·H|0> = ½[(1 + e^(iπ/4)), (1 - e^(iπ/4))], viết tay / written out by hand
  e.q_init(1); e.h(0); e.t(0); e.h(0);
  const c = Math.SQRT1_2;
  assert.ok(maxDiff(state(e, 1), [[(1 + c) / 2, c / 2], [(1 - c) / 2, -c / 2]]) <= 1e-15);
  e.q_init(1); e.y(0);
  assert.deepEqual(state(e, 1), [[0, 0], [0, 1]]);                                    // Y|0> = i|1>
});

test("sin, cos so với Math / sin, cos against Math", () => {
  const e = load(), r = rng(11);
  for (const x of [0, -0, Math.PI / 4, Math.PI / 2, Math.PI, -3 * Math.PI / 2, 1e-9, 1e6, -1e6])
    assert.ok(Math.abs(e.q_sin(x) - Math.sin(x)) <= 2.3e-16 && Math.abs(e.q_cos(x) - Math.cos(x)) <= 2.3e-16, String(x));
  for (let i = 0; i < 20000; i++) {
    const x = (r() * 2 - 1) * (i % 2 ? 50 : 1e6);
    assert.ok(Math.abs(e.q_sin(x) - Math.sin(x)) <= 2.3e-16 && Math.abs(e.q_cos(x) - Math.cos(x)) <= 2.3e-16, String(x));
  }
});

test("mạch ngẫu nhiên so mô hình tham chiếu / random circuits vs reference", () => {
  const e = load(), r = rng(2026);
  for (let c = 0; c < 60; c++) {
    const n = 1 + (c % 10), ops = circuit(r, n, 120);
    e.q_init(n); const ref = new State(n);
    for (const op of ops) { run(e, op); ref.apply(op); }
    const d = maxDiff(state(e, n), ref.amp);
    assert.ok(d <= EPS, `mạch ${c}, n = ${n}: lệch ${d}`);
    assert.ok(Math.abs(e.total_prob() - 1) <= EPS);
    for (let q = 0; q < n; q++) assert.ok(Math.abs(e.prob1(q) - ref.probs().reduce((s, p, k) => s + ((k >> q) & 1 ? p : 0), 0)) <= EPS);
  }
});

test("mô hình cố ý hỏng phải bị bắt / deliberately broken models are caught", () => {
  const broken = {
    "CNOT đảo nhầm qubit / CNOT with control and target swapped": (s, op) => op[0] === "cnot" ? s.cnot(op[2], op[1]) : s.apply(op),
    "H sai dấu / H with the wrong sign": (s, op) => op[0] === "h" ? s.gate([[[R, 0], [R, 0]], [[R, 0], [R, 0]]], op[1]) : s.apply(op),
    "Rz sai chiều / Rz in the wrong direction": (s, op) => op[0] === "rz" ? s.gate(rzMatrix(-op[2]), op[1]) : s.apply(op),
    "T thành S / T replaced by S": (s, op) => op[0] === "t" ? s.gate(GATES.s, op[1]) : s.apply(op),
  };
  const R = Math.SQRT1_2;
  for (const [name, applyBad] of Object.entries(broken)) {
    const e = load(), r = rng(99);
    let caught = 0;
    for (let c = 0; c < 10; c++) {
      const n = 2 + (c % 5), ops = circuit(r, n, 60);
      e.q_init(n); const bad = new State(n);
      for (const op of ops) { run(e, op); applyBad(bad, op); }
      if (maxDiff(state(e, n), bad.amp) > 1e-6) caught++;
    }
    assert.equal(caught, 10, `${name}: chỉ bắt được ${caught}/10`);
  }
});

test("bản @_x cố ý hỏng phải bị bắt / deliberately broken @_x sources are caught", () => {
  const MUT = {
    "CNOT đảo nhầm qubit / CNOT swapped": ["@65 1 @32 0 @116 @33 4\n@65 1 @32 1 @116 @33 5", "@65 1 @32 1 @116 @33 4\n@65 1 @32 0 @116 @33 5"],
    "H sai dấu / H sign": ["@68 -0.7071067811865476 @68 0\n@16 gate1", "@68 0.7071067811865476 @68 0\n@16 gate1"],
    "Rz sai chiều / Rz direction": ["@32 0 @32 2 @32 3 @154", "@32 0 @32 2 @32 3"],
    "cos lệch góc phần tư / cos quadrant": ["@32 1 @65 1 @106 @32 2 @16 sin_q", "@32 1 @65 3 @106 @32 2 @16 sin_q"],
  };
  for (const [name, [from, to]] of Object.entries(MUT)) {
    assert.ok(SRC.includes(from), name);
    const e = new WebAssembly.Instance(new WebAssembly.Module(assemble(SRC.replace(from, to)).bytes)).exports, r = rng(5);
    let caught = 0;
    for (let c = 0; c < 10; c++) {
      const n = 2 + (c % 5), ops = circuit(r, n, 60);
      e.q_init(n); const ref = new State(n);
      for (const op of ops) { run(e, op); ref.apply(op); }
      if (maxDiff(state(e, n), ref.amp) > 1e-6) caught++;
    }
    assert.equal(caught, 10, `${name}: chỉ bắt được ${caught}/10`);
  }
});
