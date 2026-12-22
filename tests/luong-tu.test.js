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
const { State, GATES, rzMatrix, Rng, noise, noisePauli, idle, thermalP1 } = require("../luong-tu/tham-chieu.js");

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

// ---------------- nhiễu / noise ----------------
// Kiểm thống kê dùng ngưỡng 5 độ lệch chuẩn; hạt giống cố định nên kết quả không đổi giữa các lần chạy.
// Statistical checks use a 5-sigma bound; seeds are fixed, so results do not change between runs.
const within5 = (count, total, p) => Math.abs(count / total - p) <= 5 * Math.sqrt(p * (1 - p) / total) + 1e-12;

test("splitmix64 khớp số chuẩn và bản BigInt / splitmix64 matches the known value and the BigInt model", () => {
  const e = load();
  e.noise_seed(0);
  assert.equal(e.rand(), Number(0xE220A8397B1DCDAFn >> 11n) / 2 ** 53);   // số ra đầu tiên của splitmix64 hạt 0 / first output for seed 0
  for (const seed of [0, 1, 12345, 0xFFFFFFFF]) {
    e.noise_seed(seed | 0); const g = new Rng(seed);
    for (let i = 0; i < 2000; i++) { const v = e.rand(); assert.equal(v, g.next()); assert.ok(v >= 0 && v < 1); }
  }
  e.noise_seed(7); let sum = 0; const N = 200000;
  for (let i = 0; i < N; i++) sum += e.rand();
  assert.ok(Math.abs(sum / N - 0.5) <= 5 * Math.sqrt(1 / 12 / N), String(sum / N));
});

test("nhiễu: bẫy và trường hợp biên / noise: traps and edge cases", () => {
  const e = load();
  e.q_init(2); e.noise_seed(3);
  assert.throws(() => e.noise(2, 0.1, 0.1), WebAssembly.RuntimeError);
  assert.throws(() => e.noise(0, -0.1, 0), WebAssembly.RuntimeError);
  assert.throws(() => e.noise(0, 0, 1.5), WebAssembly.RuntimeError);
  assert.throws(() => e.noise(0, NaN, 0), WebAssembly.RuntimeError);
  for (let i = 0; i < 100; i++) assert.equal(e.noise(1, 0, 0), 0);
  for (let i = 0; i < 100; i++) assert.equal(e.noise(1, 1, 1), 3);
});

test("mạch có nhiễu so mô hình tham chiếu / noisy circuits vs reference", () => {
  const e = load(), r = rng(31);
  for (let c = 0; c < 30; c++) {
    const n = 1 + (c % 8), px = r() * 0.3, pz = r() * 0.3;
    e.q_init(n); e.noise_seed(c * 977); const ref = new State(n), g = new Rng(c * 977);
    for (const op of circuit(r, n, 80)) {
      run(e, op); ref.apply(op);
      for (const q of op[0] === "cnot" ? [op[1], op[2]] : [op[1]]) assert.equal(e.noise(q, px, pz), noise(ref, g, q, px, pz));
    }
    assert.ok(maxDiff(state(e, n), ref.amp) <= EPS, `mạch ${c}`);
    assert.ok(Math.abs(e.total_prob() - 1) <= EPS);
  }
});

test("tần suất lật bit, lật pha bằng p / bit and phase flip rates equal p", () => {
  const e = load(), N = 20000;
  e.noise_seed(11);
  for (const p of [0.01, 0.1, 0.3]) {
    let odd = 0, plus = 0;
    for (let i = 0; i < N; i++) {
      e.q_init(2); e.h(0); e.cnot(0, 1); e.noise(0, p, 0);                // Bell, lật bit qubit 0 / bit flip on qubit 0
      odd += Math.round(e.prob(1) + e.prob(2));                           // chẵn lẻ lẻ đúng bằng 0 hoặc 1 / parity is exactly 0 or 1
      e.q_init(1); e.h(0); e.noise(0, 0, p); e.h(0);                      // |+>, lật pha, H: ra 1 khi bị lật / reads 1 iff flipped
      plus += Math.round(e.prob1(0));
    }
    assert.ok(within5(odd, N, p), `lật bit p = ${p}: ${odd / N}`);
    assert.ok(within5(plus, N, p), `lật pha p = ${p}: ${plus / N}`);
  }
});

// Mã lặp 3 qubit: mã hóa a|000> + b|111>, lật bit từng qubit với xác suất p, đo hội chứng bằng 2 qubit phụ (CNOT),
// giải mã bằng rep_decode của giai-ma/ (mô-đun riêng, nối qua JS), sửa, rồi xem trạng thái logic còn đúng không.
// 3-qubit repetition code: encode, bit-flip noise, syndrome via 2 ancillas, decode with giai-ma/'s rep_decode
// (a separate module, joined through JS), correct, then check the logical state.
function repetitionRun(e, dec, a, p) {
  e.q_init(5);
  for (const op of a) run(e, op);                                         // chuẩn bị qubit 0 / prepare qubit 0
  const f0 = state(e, 1).slice(0, 2);                                     // biên độ a, b trước khi mã hóa / amplitudes before encoding
  e.cnot(0, 1); e.cnot(0, 2);
  let flips = 0;
  for (let q = 0; q < 3; q++) flips += e.noise(q, p, 0) & 1;
  e.cnot(0, 3); e.cnot(1, 3); e.cnot(1, 4); e.cnot(2, 4);                 // hội chứng vào qubit 3, 4 / syndrome into qubits 3, 4
  const p3 = e.prob1(3), p4 = e.prob1(4), s0 = Math.round(p3), s1 = Math.round(p4);
  assert.ok(Math.abs(p3 - s0) <= 1e-14 && Math.abs(p4 - s1) <= 1e-14, "hội chứng phải chắc chắn (0 hay 1) / syndrome must be certain");
  const c = Number(dec.rep_decode(3, BigInt(s0 | (s1 << 1))));
  for (let q = 0; q < 3; q++) if ((c >> q) & 1) e.x(q);
  const st = state(e, 5), k = (s0 | (s1 << 1)) << 3;                      // qubit phụ giữ hội chứng / ancillas keep the syndrome
  const ok = maxDiff([st[k], st[k | 7]], f0) <= 1e-14;
  const flipped = maxDiff([st[k | 7], st[k]], f0) <= 1e-14;
  assert.ok(ok || flipped, "trạng thái phải là đúng hoặc lật logic / must be correct or logically flipped");
  return { logical: !ok, flips };
}
const loadDecoder = () => new WebAssembly.Instance(new WebAssembly.Module(assemble(fs.readFileSync(path.join(__dirname, "..", "giai-ma", "giai-ma.lenh"), "utf8")).bytes)).exports;

test("mã lặp 3 qubit với giai-ma: lỗi logic khi và chỉ khi lật >= 2, tỉ lệ = 3p² - 2p³ / repetition code with giai-ma", () => {
  const e = load(), dec = loadDecoder(), N = 20000;
  const prep = [["h", 0], ["t", 0], ["h", 0], ["s", 0]];                  // a, b phức, không tầm thường / non-trivial complex a, b
  e.noise_seed(2026);
  for (const p of [0.02, 0.1, 0.25]) {
    let bad = 0;
    for (let i = 0; i < N; i++) {
      const r = repetitionRun(e, dec, prep, p);
      assert.equal(r.logical, r.flips >= 2);
      bad += r.logical;
    }
    const theory = 3 * p * p - 2 * p ** 3;
    assert.ok(within5(bad, N, theory), `p = ${p}: đo ${bad / N}, lý thuyết ${theory}`);
  }
});

test("bản nhiễu cố ý hỏng phải bị bắt / deliberately broken noise sources are caught", () => {
  const MUT = {
    "lật bit thành lật pha / bit flip applies Z": ["@32 4 @32 1 @99 @4 64 @32 0 @16 x", "@32 4 @32 1 @99 @4 64 @32 0 @16 z"],
    "so sánh ngược / comparison reversed": ["@32 4 @32 1 @99", "@32 4 @32 1 @100"],
    "hằng splitmix sai / wrong splitmix constant": ["@66 -4658895280553007687", "@66 -4658895280553007686"],
    "chỉ tung một lần / only one draw": ["@16 rand @33 4 @16 rand", "@16 rand @34 4"],
  };
  for (const [name, [from, to]] of Object.entries(MUT)) {
    assert.ok(SRC.includes(from), name);
    const e = new WebAssembly.Instance(new WebAssembly.Module(assemble(SRC.replace(from, to)).bytes)).exports;
    let caught = false;
    try {
      e.q_init(2); e.noise_seed(5); const ref = new State(2), g = new Rng(5);
      for (let i = 0; i < 200 && !caught; i++) {
        e.h(i % 2); ref.apply(["h", i % 2]);
        if (e.noise(i % 2, 0.3, 0.3) !== noise(ref, g, i % 2, 0.3, 0.3) || maxDiff(state(e, 2), ref.amp) > 1e-9) caught = true;
      }
    } catch (err) { caught = true; }
    assert.ok(caught, name);
  }
});

// ---------------- nhiễu từ thông số vật lý / noise from physical parameters ----------------

test("exp, T1/T2, nhiệt so công thức JS / exp, T1/T2, thermal vs JS formulas", () => {
  const e = load(), r = rng(21);
  assert.equal(e.q_exp(0), 1);
  for (let i = 0; i < 50000; i++) {
    const x = (r() * 2 - 1) * (i % 2 ? 700 : 5);
    assert.ok(Math.abs(e.q_exp(x) - Math.exp(x)) <= 4.5e-16 * Math.exp(x), String(x));
  }
  for (const x of [700.0001, -701, NaN, Infinity]) assert.throws(() => e.q_exp(x), WebAssembly.RuntimeError);
  for (let i = 0; i < 5000; i++) {
    const T1 = 1 + r() * 200, T2 = r() * 2 * T1 + 1e-9, t = r() * 300, w = idle(t, T1, T2);
    assert.ok(Math.abs(e.idle_px(t, T1, T2) - w.px) <= 1e-15 && Math.abs(e.idle_pz(t, T1, T2) - w.pz) <= 1e-15, `${t} ${T1} ${T2}`);
    assert.ok(e.idle_pz(t, T1, T2) >= 0);
  }
  assert.equal(e.idle_px(0, 10, 20), 0); assert.equal(e.idle_pz(0, 10, 20), 0);
  assert.equal(e.idle_px(1e9, 1, 2), 0.25); assert.equal(e.idle_pz(1e9, 1, 2), 0.25);   // để rất lâu: mất hết / fully mixed
  for (const a of [[1, 10, 20.0001], [1, 0, 1], [-1, 10, 10], [1, 10, 0], [NaN, 1, 1]]) assert.throws(() => e.idle_px(...a), WebAssembly.RuntimeError);
  for (const [f, T] of [[5e9, 0.02], [5e9, 0.1], [5e9, 4], [5e9, 300], [1e9, 0.01], [8e9, 0.05]])
    assert.ok(Math.abs(e.thermal_p1(f, T) - thermalP1(f, T)) <= 1e-15 * Math.max(thermalP1(f, T), 1e-300) + 1e-300, `${f} ${T}`);
  assert.equal(e.thermal_p1(1e15, 1e-3), 0);                                          // hf/kT > 700
  assert.equal(e.thermal_p1(1, 1e30), 0.5);
  for (const a of [[0, 1], [1, 0], [NaN, 1], [1, -1]]) assert.throws(() => e.thermal_p1(...a), WebAssembly.RuntimeError);
});

test("noise_pauli khớp tham chiếu và tần suất / noise_pauli matches the reference and its rates", () => {
  const e = load(), r = rng(41);
  for (let c = 0; c < 20; c++) {
    const n = 1 + (c % 6), px = r() * 0.2, py = r() * 0.2, pz = r() * 0.2;
    e.q_init(n); e.noise_seed(c + 100); const ref = new State(n), g = new Rng(c + 100);
    for (const op of circuit(r, n, 60)) {
      run(e, op); ref.apply(op);
      assert.equal(e.noise_pauli(op[1], px, py, pz), noisePauli(ref, g, op[1], px, py, pz));
    }
    assert.ok(maxDiff(state(e, n), ref.amp) <= EPS, `mạch ${c}`);
  }
  e.q_init(1); e.noise_seed(9); const N = 60000, cnt = [0, 0, 0, 0];
  for (let i = 0; i < N; i++) cnt[e.noise_pauli(0, 0.1, 0.05, 0.2)]++;
  assert.ok(within5(cnt[1], N, 0.1) && within5(cnt[3], N, 0.05) && within5(cnt[2], N, 0.2) && within5(cnt[0], N, 0.65), String(cnt));
  assert.throws(() => e.noise_pauli(0, 0.5, 0.4, 0.2), WebAssembly.RuntimeError);
});

test("mất pha theo e^(-t/T2) / coherence decays as e^(-t/T2)", () => {
  // |+>, để yên t, rồi H: P(0) - P(1) trung bình = <X> = 1 - 2(py + pz) = e^(-t/T2), đúng với bản xấp xỉ Pauli.
  // |+>, idle t, then H: the average P(0) - P(1) = <X> = e^(-t/T2), exact for the Pauli approximation.
  const e = load(), N = 20000, T1 = 50, T2 = 70;
  e.noise_seed(77);
  for (const t of [5, 30, 100]) {
    let sum = 0;
    for (let i = 0; i < N; i++) { e.q_init(1); e.h(0); e.noise_idle(0, t, T1, T2); e.h(0); sum += e.prob(0) - e.prob(1); }
    assert.ok(Math.abs(sum / N - Math.exp(-t / T2)) <= 5 / Math.sqrt(N), `t = ${t}: ${sum / N} so với ${Math.exp(-t / T2)}`);
  }
});

test("bản vật lý cố ý hỏng phải bị bắt / deliberately broken physics sources are caught", () => {
  const MUT = {
    "exp sai hệ số / exp coefficient": ["@32 3 @162 @68 0.5 @160", "@32 3 @162 @68 0.49 @160"],
    "pz quên trừ px / pz misses - px": ["@32 0 @32 1 @32 2 @16 idle_px @161 @68 0 @165", "@68 0 @165"],
    "Y thành X / Y applied as X": ["@32 0 @16 y @65 3", "@32 0 @16 x @65 3"],
    "hằng Boltzmann sai / wrong Boltzmann constant": ["@68 1.380649e-23", "@68 1.380649e-22"],
  };
  for (const [name, [from, to]] of Object.entries(MUT)) {
    assert.ok(SRC.includes(from), name);
    const e = new WebAssembly.Instance(new WebAssembly.Module(assemble(SRC.replace(from, to)).bytes)).exports;
    let caught = Math.abs(e.q_exp(1.3) - Math.exp(1.3)) > 1e-12 || Math.abs(e.idle_pz(3, 10, 15) - idle(3, 10, 15).pz) > 1e-12
      || Math.abs(e.thermal_p1(5e9, 0.05) - thermalP1(5e9, 0.05)) > 1e-12;
    e.q_init(1); e.noise_seed(1); const ref = new State(1), g = new Rng(1);
    for (let i = 0; i < 100 && !caught; i++) { e.h(0); ref.apply(["h", 0]); e.noise_pauli(0, 0.2, 0.3, 0.2); noisePauli(ref, g, 0, 0.2, 0.3, 0.2); if (maxDiff(state(e, 1), ref.amp) > 1e-9) caught = true; }
    assert.ok(caught, name);
  }
});
