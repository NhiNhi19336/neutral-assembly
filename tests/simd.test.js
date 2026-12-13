// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Chạy thật cả 236 lệnh SIMD trong WebAssembly của Node và so từng làn với một cách tính viết riêng bằng JavaScript.
// Cách tính tham chiếu viết theo định nghĩa trong đặc tả 2.0 (mục Numerics), không dựa vào trình ghép.
// Vectơ v128 không qua được ranh giới JS, nên đầu vào đặt ở bộ nhớ (byte 0, 16, 32), kết quả ghi ở byte 48.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const BM = require("../src/bang-ma.js");
const { assemble } = require("../src/ghep.js");

const SIMD = BM.OPS.filter(o => o.code === 253);
const TC = { i32: 127, i64: 126, f32: 125, f64: 124, v128: 123 };

// ---------- Số ngẫu nhiên có hạt giống (chạy lại ra đúng như cũ) ----------
let seed = 0x5eed1234;
const rnd = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 4294967296; };
const pick = a => a[Math.floor(rnd() * a.length)];
const rbytes = n => Uint8Array.from({ length: n }, () => Math.floor(rnd() * 256));

// ---------- Đọc, ghi làn ----------
const SH = { i8x16: [16, 8, "i"], i16x8: [8, 16, "i"], i32x4: [4, 32, "i"], i64x2: [2, 64, "i"], f32x4: [4, 32, "f"], f64x2: [2, 64, "f"] };
const dv = b => new DataView(b.buffer, b.byteOffset, b.byteLength);
function getI(b, w, i, s) {
  const d = dv(b), o = i * w / 8;
  switch (w) {
    case 8: return BigInt(s ? d.getInt8(o) : d.getUint8(o));
    case 16: return BigInt(s ? d.getInt16(o, true) : d.getUint16(o, true));
    case 32: return BigInt(s ? d.getInt32(o, true) : d.getUint32(o, true));
    case 64: return s ? d.getBigInt64(o, true) : d.getBigUint64(o, true);
  }
}
function setI(b, w, i, x) {
  const d = dv(b), o = i * w / 8; x = BigInt.asIntN(w, BigInt(x));
  switch (w) {
    case 8: d.setInt8(o, Number(x)); break;
    case 16: d.setInt16(o, Number(x), true); break;
    case 32: d.setInt32(o, Number(x), true); break;
    case 64: d.setBigInt64(o, x, true); break;
  }
}
const getF = (b, w, i) => w === 32 ? dv(b).getFloat32(i * 4, true) : dv(b).getFloat64(i * 8, true);
const fr = (w, x) => w === 32 ? Math.fround(x) : x;
const sat = (x, lo, hi) => x < lo ? lo : x > hi ? hi : x;
const range = (w, s) => s ? [-(1n << BigInt(w - 1)), (1n << BigInt(w - 1)) - 1n] : [0n, (1n << BigInt(w)) - 1n];
// làm tròn về số nguyên gần nhất, hòa thì về số chẵn (fnearest)
function nearest(x) {
  if (!Number.isFinite(x) || x === 0) return x;
  const f = Math.floor(x), d = x - f;
  const r = d < 0.5 ? f : d > 0.5 ? f + 1 : (f % 2 === 0 ? f : f + 1);
  return r === 0 ? (x < 0 ? -0 : 0) : r;
}

// Kết quả tham chiếu: 16 byte, kèm danh sách làn số thực mà mọi NaN đều được chấp nhận
// (đặc tả cho phép NaN tùy ý ở phép tính số thực, chỉ abs, neg, pmin, pmax phải đúng từng bit).
function Out() { return { out: new Uint8Array(16), nan: [] }; }
function setF(R, w, i, x) { if (Number.isNaN(x)) R.nan.push([w, i]); else if (w === 32) dv(R.out).setFloat32(i * 4, x, true); else dv(R.out).setFloat64(i * 8, x, true); }
const srcShape = op => { const m = op.match(/(i8x16|i16x8|i32x4|f32x4|f64x2)/); return m ? m[1] : null; };
const isU = op => /_u(_|$)/.test(op);

// v: các vectơ đầu vào (Uint8Array 16); sc: số đầu vào; L: số làn ghi trong lệnh
function ref(name, v, sc, L) {
  const dot = name.indexOf("."), shape = name.slice(0, dot), op = name.slice(dot + 1);
  const [a, b, c] = v, R = Out();
  if (shape === "v128") {
    switch (op) {
      case "not": a.forEach((x, i) => R.out[i] = ~x); return R;
      case "and": a.forEach((x, i) => R.out[i] = x & b[i]); return R;
      case "andnot": a.forEach((x, i) => R.out[i] = x & ~b[i]); return R;
      case "or": a.forEach((x, i) => R.out[i] = x | b[i]); return R;
      case "xor": a.forEach((x, i) => R.out[i] = x ^ b[i]); return R;
      case "bitselect": a.forEach((x, i) => R.out[i] = (x & c[i]) | (b[i] & ~c[i])); return R;
      case "any_true": return { scalar: a.some(x => x !== 0) ? 1 : 0 };
    }
    throw new Error("thiếu cách tính cho " + name);
  }
  if (op === "swizzle") { a.forEach((_, i) => R.out[i] = b[i] < 16 ? a[b[i]] : 0); return R; }
  const [n, w, kind] = SH[shape];
  const s = !isU(op);
  if (kind === "i") {
    const bin = {
      add: (x, y) => x + y, sub: (x, y) => x - y, mul: (x, y) => x * y,
      add_sat_s: (x, y) => sat(x + y, ...range(w, true)), add_sat_u: (x, y) => sat(x + y, ...range(w, false)),
      sub_sat_s: (x, y) => sat(x - y, ...range(w, true)), sub_sat_u: (x, y) => sat(x - y, ...range(w, false)),
      min_s: (x, y) => x < y ? x : y, min_u: (x, y) => x < y ? x : y, max_s: (x, y) => x > y ? x : y, max_u: (x, y) => x > y ? x : y,
      avgr_u: (x, y) => (x + y + 1n) >> 1n,
      q15mulr_sat_s: (x, y) => sat((x * y + 0x4000n) >> 15n, ...range(16, true)),
      eq: (x, y) => x === y ? -1n : 0n, ne: (x, y) => x !== y ? -1n : 0n,
      lt_s: (x, y) => x < y ? -1n : 0n, lt_u: (x, y) => x < y ? -1n : 0n, gt_s: (x, y) => x > y ? -1n : 0n, gt_u: (x, y) => x > y ? -1n : 0n,
      le_s: (x, y) => x <= y ? -1n : 0n, le_u: (x, y) => x <= y ? -1n : 0n, ge_s: (x, y) => x >= y ? -1n : 0n, ge_u: (x, y) => x >= y ? -1n : 0n,
    }[op];
    if (bin) { for (let i = 0; i < n; i++) setI(R.out, w, i, bin(getI(a, w, i, s), getI(b, w, i, s))); return R; }
    const un = { abs: x => x < 0n ? -x : x, neg: x => -x, popcnt: x => BigInt([...x.toString(2)].filter(ch => ch === "1").length) }[op];
    if (un) { for (let i = 0; i < n; i++) setI(R.out, w, i, un(getI(a, w, i, op !== "popcnt"))); return R; }
    if (op === "shl" || op === "shr_s" || op === "shr_u") {
      const k = BigInt((sc[0] >>> 0) % w);
      for (let i = 0; i < n; i++) setI(R.out, w, i, op === "shl" ? getI(a, w, i, true) << k : getI(a, w, i, op === "shr_s") >> k);
      return R;
    }
    if (op === "all_true") { let t = 1; for (let i = 0; i < n; i++) if (getI(a, w, i, false) === 0n) t = 0; return { scalar: t }; }
    if (op === "bitmask") { let m = 0; for (let i = 0; i < n; i++) if (getI(a, w, i, true) < 0n) m |= 1 << i; return { scalar: m }; }
    if (op === "splat") { for (let i = 0; i < n; i++) setI(R.out, w, i, sc[0]); return R; }
    if (op.startsWith("extract_lane")) { const x = getI(a, w, L, s); return { scalar: w === 64 ? x : Number(x) }; }
    if (op === "replace_lane") { R.out.set(a); setI(R.out, w, L, sc[0]); return R; }
    const src = srcShape(op);
    if (op.startsWith("narrow_")) {
      const [m, w2] = SH[src], [lo, hi] = range(w, s);
      for (let i = 0; i < m; i++) { setI(R.out, w, i, sat(getI(a, w2, i, true), lo, hi)); setI(R.out, w, m + i, sat(getI(b, w2, i, true), lo, hi)); }
      return R;
    }
    if (op.startsWith("extend_") || op.startsWith("extmul_")) {
      const w2 = SH[src][1], base = op.includes("_high_") ? n : 0;
      for (let i = 0; i < n; i++) {
        const x = getI(a, w2, base + i, s);
        setI(R.out, w, i, op.startsWith("extmul_") ? x * getI(b, w2, base + i, s) : x);
      }
      return R;
    }
    if (op.startsWith("extadd_pairwise_")) { const w2 = SH[src][1]; for (let i = 0; i < n; i++) setI(R.out, w, i, getI(a, w2, 2 * i, s) + getI(a, w2, 2 * i + 1, s)); return R; }
    if (op === "dot_i16x8_s") { for (let i = 0; i < n; i++) setI(R.out, w, i, getI(a, 16, 2 * i, true) * getI(b, 16, 2 * i, true) + getI(a, 16, 2 * i + 1, true) * getI(b, 16, 2 * i + 1, true)); return R; }
    if (op.startsWith("trunc_sat_")) {
      const w2 = SH[src][1], m = op.endsWith("_zero") ? 2 : n, [lo, hi] = range(32, s);
      for (let i = 0; i < m; i++) { const x = getF(a, w2, i); setI(R.out, 32, i, Number.isNaN(x) ? 0n : sat(BigInt(Math.trunc(sat(x, -1e300, 1e300))), lo, hi)); }
      return R;  // làn 2, 3 của dạng _zero giữ 0
    }
  } else {
    const bin = {
      add: (x, y) => x + y, sub: (x, y) => x - y, mul: (x, y) => x * y, div: (x, y) => x / y,
      min: (x, y) => (Number.isNaN(x) || Number.isNaN(y)) ? NaN : Math.min(x, y),
      max: (x, y) => (Number.isNaN(x) || Number.isNaN(y)) ? NaN : Math.max(x, y),
    }[op];
    if (bin) { for (let i = 0; i < n; i++) setF(R, w, i, fr(w, bin(getF(a, w, i), getF(b, w, i)))); return R; }
    const cmp = { eq: (x, y) => x === y, ne: (x, y) => x !== y, lt: (x, y) => x < y, gt: (x, y) => x > y, le: (x, y) => x <= y, ge: (x, y) => x >= y }[op];
    if (cmp) { for (let i = 0; i < n; i++) setI(R.out, w, i, cmp(getF(a, w, i), getF(b, w, i)) ? -1n : 0n); return R; }
    // pmin, pmax, abs, neg: đúng từng bit, kể cả NaN
    if (op === "pmin" || op === "pmax") {
      for (let i = 0; i < n; i++) {
        const x = getF(a, w, i), y = getF(b, w, i), takeB = op === "pmin" ? y < x : x < y;
        setI(R.out, w, i, getI(takeB ? b : a, w, i, false));
      }
      return R;
    }
    if (op === "abs" || op === "neg") {
      const sign = 1n << BigInt(w - 1);
      for (let i = 0; i < n; i++) { const x = getI(a, w, i, false); setI(R.out, w, i, op === "abs" ? x & ~sign : x ^ sign); }
      return R;
    }
    const un = { sqrt: Math.sqrt, ceil: Math.ceil, floor: Math.floor, trunc: Math.trunc, nearest }[op];
    if (un) { for (let i = 0; i < n; i++) setF(R, w, i, fr(w, un(getF(a, w, i)))); return R; }
    if (op === "splat") { for (let i = 0; i < n; i++) setF(R, w, i, fr(w, sc[0])); return R; }
    if (op === "extract_lane") return { scalar: getF(a, w, L) };
    if (op === "replace_lane") {
      for (let i = 0; i < n; i++) if (i === L) setF(R, w, i, fr(w, sc[0])); else { const x = getF(a, w, i); if (Number.isNaN(x)) R.nan.push([w, i]); else setF(R, w, i, x); }
      return R;
    }
    if (op.startsWith("convert_")) {
      const m = op.includes("_low_") ? 2 : n;
      for (let i = 0; i < m; i++) setF(R, w, i, fr(w, Number(getI(a, 32, i, s))));
      return R;
    }
    if (op === "demote_f64x2_zero") { for (let i = 0; i < 2; i++) setF(R, 32, i, Math.fround(getF(a, 64, i))); return R; }
    if (op === "promote_low_f32x4") { for (let i = 0; i < 2; i++) setF(R, 64, i, getF(a, 32, i)); return R; }
  }
  throw new Error("thiếu cách tính cho " + name);
}

// ---------- Giá trị biên cho từng kiểu làn ----------
const nanBits32 = [0x7fc00000, 0x7fa00000, 0xffc00001, 0x7f800001];
const nanBits64 = [0x7ff8000000000000n, 0x7ff4000000000000n, 0xfff8000000000001n];
const EDGE = {
  i8x16: [0, 1, -1, 127, -128, 126, -127, 2, 85, -86, 64, -64],
  i16x8: [0, 1, -1, 32767, -32768, 32766, -32767, 255, 256, -256, 16384, -16384, 127, 128, -129],
  i32x4: [0, 1, -1, 2147483647, -2147483648, 65535, 65536, -65536, 1 << 30, 32767, -32768, 255],
  i64x2: [0n, 1n, -1n, (1n << 63n) - 1n, -(1n << 63n), 1n << 32n, -(1n << 32n), 4294967295n, 2147483648n],
  f32x4: [0, -0, 1, -1, 0.5, -0.5, 1.5, -1.5, 2.5, -2.5, 3.5, Infinity, -Infinity, NaN, 3.4028234663852886e38, -3.4028234663852886e38,
    1.401298464324817e-45, -1.401298464324817e-45, 1.1754943508222875e-38, 2147483648, -2147483648, 2147483520, -2147483904,
    4294967296, 4294967040, 8388607.5, 0.4999999701976776, 16777216, 1e10, -1e10, 0.1, -0.75],
  f64x2: [0, -0, 1, -1, 0.5, -0.5, 1.5, 2.5, -2.5, Infinity, -Infinity, NaN, Number.MAX_VALUE, -Number.MAX_VALUE, 5e-324, -5e-324,
    2147483647, 2147483647.9, 2147483648, -2147483648.9, -2147483649, 4294967295.5, 4294967296, -0.9,
    3.4028235677973366e38, 3.4028234663852886e38, 1.401298464324817e-45, 7e-46, 4503599627370495.5, 0.1, 1e300, -1e300],
};
function vecOf(shape) {
  if (!shape || rnd() < 0.25) return rbytes(16);
  const [n, w, kind] = SH[shape], b = new Uint8Array(16);
  for (let i = 0; i < n; i++) {
    const r = rnd();
    if (kind === "i") setI(b, w, i, r < 0.75 ? BigInt(pick(EDGE[shape])) : getI(rbytes(8), w, 0, true));
    else if (r < 0.1) setI(b, w, i, w === 32 ? BigInt(pick(nanBits32)) : pick(nanBits64));    // NaN có đuôi khác nhau
    else if (r < 0.8) { const x = pick(EDGE[shape]); if (w === 32) dv(b).setFloat32(i * 4, x, true); else dv(b).setFloat64(i * 8, x, true); }
    else b.set(rbytes(w / 8), i * w / 8);
  }
  return b;
}
const anyShape = () => pick([null, ...Object.keys(SH)]);
function scalarOf(type, name) {
  if (/\.sh[lr]/.test(name)) return pick([0, 1, 7, 8, 9, 15, 16, 17, 31, 32, 33, 63, 64, 65, -1, -8, 2147483647, Math.floor(rnd() * 4294967296) | 0]);
  const shape = name.slice(0, name.indexOf("."));
  if (type === "i64") return pick([...EDGE.i64x2, getI(rbytes(8), 64, 0, true)]);
  if (type === "i32") return pick([...EDGE.i32x4, ...EDGE[shape === "i8x16" || shape === "i16x8" ? shape : "i32x4"], Math.floor(rnd() * 4294967296) | 0]);
  return pick(EDGE[type === "f32" ? "f32x4" : "f64x2"]);
}

// ---------- Dựng một mô-đun chứa mọi hàm thử ----------
const fns = [];   // { name, op, kind, L, imm16, off }
const lines = ["@0:5 1", "@0:7 2 0 m"];
function addFn(name, params, results, body) {
  lines.push(`@0:1 ${name} ${params.map(t => TC[t]).join(" ")} : ${results.map(t => TC[t]).join(" ")}`, body, "@11");
}
function lanewise(op, name, immStr) {
  const out = op.push[0] === "v128";
  let vi = 0, pi = 0, body = out ? "@65 48 " : "";
  const params = [];
  for (const t of op.pop) {
    if (t === "v128") body += `@65 ${16 * vi++} @253:0 `;
    else { body += `@32 ${pi++} `; params.push(t); }
  }
  body += op.at + (immStr !== undefined ? " " + immStr : "") + (out ? " @253:11" : "");
  addFn(name, params, out ? [] : op.push, body);
}
const SHUFFLES = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], [16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31],
  [31, 0, 16, 15, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 30], [15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
  [0, 16, 1, 17, 2, 18, 3, 19, 4, 20, 5, 21, 6, 22, 7, 23], [3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3],
  Array.from({ length: 16 }, () => Math.floor(rnd() * 32)), Array.from({ length: 16 }, () => Math.floor(rnd() * 32)),
];
const CONSTS = [
  Array(16).fill(0), Array(16).fill(255), [0, 1, 127, 128, 255, -1, -128, 7, 8, 9, 10, 11, 12, 13, 14, 15],
  Array.from({ length: 16 }, () => Math.floor(rnd() * 384) - 128),
];
for (const op of SIMD) {
  const id = `s${op.sub}`;
  if (op.imm === null || op.imm === undefined) { lanewise(op, id); fns.push({ name: id, op, kind: "lane" }); }
  else if (op.imm === "ln") for (let L = 0; L < op.lanes; L++) { lanewise(op, `${id}_${L}`, String(L)); fns.push({ name: `${id}_${L}`, op, kind: "lane", L }); }
  else if (op.imm === "shf") SHUFFLES.forEach((ix, k) => { lanewise(op, `${id}_${k}`, ix.join(" ")); fns.push({ name: `${id}_${k}`, op, kind: "shf", imm16: ix }); });
  else if (op.imm === "v16") CONSTS.forEach((bs, k) => { addFn(`${id}_${k}`, [], [], `@65 48 ${op.at} ${bs.join(" ")} @253:11`); fns.push({ name: `${id}_${k}`, op, kind: "const", imm16: bs }); });
  else if (op.imm === "mem") for (const off of [0, 7]) {
    const name = `${id}_${off}`;
    if (op.push.length) addFn(name, ["i32"], [], `@65 48 @32 0 ${op.at} ${op.align} ${off} @253:11`);
    else addFn(name, ["i32"], [], `@32 0 @65 0 @253:0 ${op.at} 0 ${off}`);      // v128.store, căn lề 0 để thử địa chỉ lệch
    fns.push({ name, op, kind: "mem", off });
  }
  else if (op.imm === "ml") for (let L = 0; L < op.lanes; L++) {
    const name = `${id}_${L}`, off = L % 2 ? 9 : 0;
    if (op.push.length) addFn(name, ["i32"], [], `@65 48 @32 0 @65 0 @253:0 ${op.at} ${op.align} ${off} ${L} @253:11`);
    else addFn(name, ["i32"], [], `@32 0 @65 0 @253:0 ${op.at} ${op.align} ${off} ${L}`);
    fns.push({ name, op, kind: "ml", L, off });
  }
  else throw new Error("dạng toán hạng lạ " + op.imm);
}
const SRC = lines.join("\n") + "\n";
let X;   // các hàm xuất của mô-đun
const mem = () => new Uint8Array(X.m.buffer);

// So 16 byte thật với tham chiếu; làn có trong R.nan chỉ cần là NaN bất kỳ.
function checkVec(R, got, msg) {
  const skip = new Set();
  for (const [w, i] of R.nan) {
    assert.ok(Number.isNaN(getF(got, w, i)), `${msg}: làn ${i} phải là NaN`);
    for (let k = 0; k < w / 8; k++) skip.add(i * w / 8 + k);
  }
  for (let k = 0; k < 16; k++) if (!skip.has(k) && got[k] !== R.out[k]) {
    assert.fail(`${msg}\n  thật: ${[...got].join(" ")}\n  tính: ${[...R.out].join(" ")}`);
  }
}
const hex = b => [...b].map(x => x.toString(16).padStart(2, "0")).join("");

test("SIMD: ghép được một mô-đun có mọi lệnh, Node xác nhận hợp lệ", () => {
  const r = assemble(SRC);
  assert.ok(WebAssembly.validate(r.bytes));
  X = new WebAssembly.Instance(new WebAssembly.Module(r.bytes), {}).exports;
  const covered = new Set(fns.map(f => f.op.sub));
  assert.equal(covered.size, 236, "mọi lệnh SIMD đều có hàm thử");
});

let compares = 0;
test("SIMD: lệnh từng làn, so với cách tính viết riêng (mọi làn, mọi chỉ số làn)", () => {
  for (const f of fns.filter(f => f.kind === "lane")) {
    const op = f.op, fn = X[f.name], src = srcShape(op.ref.slice(op.ref.indexOf(".") + 1)) || op.ref.slice(0, op.ref.indexOf("."));
    const trials = f.L === undefined ? 150 : 40;
    for (let t = 0; t < trials; t++) {
      const v = [0, 1, 2].map(() => vecOf(rnd() < 0.7 ? (SH[src] ? src : null) : anyShape()));
      // một phần lần thử: làn của b bằng làn của a, hoặc chỉ khác bit dấu (bắt lỗi ở 0 và -0, ở so bằng, ở pmin, pmax)
      if (SH[src] && rnd() < 0.3) {
        const [n2, w2] = SH[src], sign = 1n << BigInt(w2 - 1);
        for (let i = 0; i < n2; i++) { const r = rnd(); if (r < 0.6) setI(v[1], w2, i, getI(v[0], w2, i, false) ^ (r < 0.3 ? 0n : sign)); }
      }
      if (op.ref === "i8x16.swizzle" && rnd() < 0.5) v[1] = Uint8Array.from({ length: 16 }, () => pick([0, 1, 15, 16, 17, 31, 127, 128, 255, Math.floor(rnd() * 16)]));
      const sc = op.pop.filter(x => x !== "v128").map(x => scalarOf(x, op.ref));
      v.forEach((b, k) => mem().set(b, 16 * k));
      const got = fn(...sc);
      const R = ref(op.ref, v, sc.map(x => typeof x === "number" && op.pop.includes("f32") ? Math.fround(x) : x), f.L);
      const msg = `${op.at} ${op.ref}${f.L !== undefined ? " làn " + f.L : ""} đầu vào ${v.map(hex).join(" ")} số ${sc.join(",")}`;
      if ("scalar" in R) {
        if (typeof R.scalar === "number" && Number.isNaN(R.scalar)) assert.ok(Number.isNaN(got), msg);
        else assert.ok(Object.is(got, R.scalar), `${msg}: thật ${got}, tính ${R.scalar}`);
      } else checkVec(R, mem().slice(48, 64), msg);
      compares++;
    }
  }
  assert.ok(compares > 20000);
});

test("SIMD: v128.const và i8x16.shuffle với nhiều bộ số ghi trong lệnh", () => {
  for (const f of fns.filter(f => f.kind === "const")) {
    mem().fill(0, 48, 64); X[f.name]();
    assert.deepEqual([...mem().slice(48, 64)], f.imm16.map(x => x & 0xff), f.name);
  }
  for (const f of fns.filter(f => f.kind === "shf")) for (let t = 0; t < 30; t++) {
    const a = rbytes(16), b = rbytes(16); mem().set(a, 0); mem().set(b, 16); X[f.name]();
    assert.deepEqual([...mem().slice(48, 64)], f.imm16.map(i => i < 16 ? a[i] : b[i - 16]), `${f.name} ${f.imm16}`);
  }
});

test("SIMD: nạp, ghi bộ nhớ (cả độ lệch, địa chỉ không chẵn, nạp vào một làn, ghi một làn)", () => {
  const base = 1024;
  for (const f of fns.filter(f => f.kind === "mem" || f.kind === "ml")) {
    const op = f.op, nm = op.ref.slice(5);
    for (let t = 0; t < 40; t++) {
      const area = rbytes(64), v = rbytes(16), addr = base + Math.floor(rnd() * 32);
      mem().set(area, base); mem().set(v, 0); mem().fill(0xEE, 48, 64);
      X[f.name](addr);
      const ea = addr + f.off, src = mem().slice(ea, ea + 16), at = k => area[ea - base + k];
      const want = new Uint8Array(16), m = nm.match(/^load(\d+)x(\d+)_([su])$/);
      if (nm === "load") want.set(area.slice(ea - base, ea - base + 16));
      else if (m) {
        const w = +m[1], n = +m[2], buf = area.slice(ea - base, ea - base + 8);
        for (let i = 0; i < n; i++) setI(want, 2 * w, i, getI(buf, w, i, m[3] === "s"));
      } else if (/^load\d+_splat$/.test(nm)) { const k = op.bytes; for (let i = 0; i < 16; i++) want[i] = at(i % k); }
      else if (/^load\d+_zero$/.test(nm)) { for (let i = 0; i < op.bytes; i++) want[i] = at(i); }
      else if (/^load\d+_lane$/.test(nm)) { want.set(v); for (let i = 0; i < op.bytes; i++) want[f.L * op.bytes + i] = at(i); }
      if (op.push.length) { assert.deepEqual([...mem().slice(48, 64)], [...want], `${f.name} ${op.ref} địa chỉ ${addr}`); compares++; continue; }
      // ghi: chỉ đúng các byte của lệnh đổi, phần còn lại của vùng giữ nguyên
      const exp = area.slice();
      if (nm === "store") exp.set(v, ea - base);
      else for (let i = 0; i < op.bytes; i++) exp[ea - base + i] = v[f.L * op.bytes + i];
      assert.deepEqual([...mem().slice(base, base + 64)], [...exp], `${f.name} ${op.ref} địa chỉ ${addr}`);
      void src; compares++;
    }
  }
});

test("SIMD: vượt cuối bộ nhớ thì bẫy, kể cả khi chỉ thiếu 1 byte", t => {
  t.diagnostic(`đã so ${compares} lần chạy với cách tính viết riêng, ${fns.length} hàm thử`);
  const trap = (fn, arg) => assert.throws(() => fn(arg), e => e instanceof WebAssembly.RuntimeError && /out of bounds/i.test(e.message));
  trap(X.s0_0, 65536 - 15);                          // v128.load cần 16 byte, chỉ còn 15
  X.s0_0(65536 - 16);                                // vừa đủ: không bẫy
  trap(X.s0_7, 65536 - 22);                          // có độ lệch 7
  trap(X.s11_0, 65536 - 15);                         // v128.store
  trap(X.s87_0, 65536 - 7);                          // v128.load64_lane, làn 0
  X.s87_0(65536 - 8);
  trap(X.s91_1, 65536 - 9 - 7);                      // v128.store64_lane, làn 1, độ lệch 9
  trap(X.s93_0, 65536 - 7);                          // v128.load64_zero
  trap(X.s10_0, 65536 - 7);                          // v128.load64_splat
  X.s7_0(65536 - 1);                                 // v128.load8_splat: 1 byte cuối vẫn đọc được
  trap(X.s1_0, -1);                                  // địa chỉ i32 là số không dấu: -1 là 4294967295
});

test("bài mẫu tong-vecto: cộng 4 số một lúc ra đúng như cộng từng số (tong-mang)", () => {
  const fs = require("fs"), path = require("path");
  const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
  const run = f => new WebAssembly.Instance(new WebAssembly.Module(assemble(read(f)).bytes), {}).exports;
  const v = run("vi-du/tong-vecto.lenh"), s = run("vi-du/tong-mang.lenh");
  for (let i = 0; i < 10; i++) v.ghi(i, i + 1);
  assert.equal(v.tong(10), 55); assert.equal(v.tong(0), 0); assert.equal(v.tong(3), 6); assert.equal(v.tong(4), 10); assert.equal(v.tong(9), 45);
  for (let t = 0; t < 30; t++) {
    const n = Math.floor(rnd() * 70);
    for (let i = 0; i < n; i++) { const x = getI(rbytes(4), 32, 0, true); v.ghi(i, Number(x)); s.ghi(i, Number(x)); }   // có cả số tràn
    assert.equal(v.tong(n), s.tong(n), `n = ${n}`);
  }
});
