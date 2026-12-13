// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Kiểm tra nghĩa: mỗi lệnh số (@69 tới @191) được ghép, chạy thật trên máy WebAssembly của Node,
// rồi so với một bản tính độc lập viết bằng JavaScript. Nếu bảng gán nhầm tên cho byte
// (ví dụ @106 mà thực ra là trừ), bài này sẽ hỏng.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const BM = require("../src/bang-ma.js");
const { assemble } = require("../src/ghep.js");

const fr = Math.fround;
const I32 = x => x | 0, U32 = x => x >>> 0;
const I64 = x => BigInt.asIntN(64, x), U64 = x => BigInt.asUintN(64, x);
const nearest = x => { if (!Number.isFinite(x) || x === 0) return x; const f = Math.floor(x), d = x - f; const r = d < 0.5 ? f : d > 0.5 ? f + 1 : (f % 2 === 0 ? f : f + 1); return r === 0 ? (x < 0 ? -0 : 0) : r; };
const copysign = (a, b) => { const neg = b < 0 || Object.is(b, -0) || (Number.isNaN(b) && false); return neg ? -Math.abs(a) : Math.abs(a); };
const bits = (v, from, to) => { const dv = new DataView(new ArrayBuffer(8)); ({ f32: () => dv.setFloat32(0, v, true), f64: () => dv.setFloat64(0, v, true), i32: () => dv.setInt32(0, v, true), i64: () => dv.setBigInt64(0, v, true) })[from]();
  return ({ f32: () => dv.getFloat32(0, true), f64: () => dv.getFloat64(0, true), i32: () => dv.getInt32(0, true), i64: () => dv.getBigInt64(0, true) })[to](); };
const clz64 = a => { a = U64(a); let n = 0; for (let i = 63n; i >= 0n && !((a >> i) & 1n); i--) n++; return BigInt(n); };
const ctz64 = a => { a = U64(a); if (!a) return 64n; let n = 0n; while (!(a & 1n)) { a >>= 1n; n++; } return n; };
const pop64 = a => { a = U64(a); let n = 0n; while (a) { n += a & 1n; a >>= 1n; } return n; };
const b = x => x ? 1 : 0;

const REF = {
  "i32.eqz": a => b(a === 0), "i32.eq": (a, c) => b(a === c), "i32.ne": (a, c) => b(a !== c),
  "i32.lt_s": (a, c) => b(a < c), "i32.lt_u": (a, c) => b(U32(a) < U32(c)), "i32.gt_s": (a, c) => b(a > c), "i32.gt_u": (a, c) => b(U32(a) > U32(c)),
  "i32.le_s": (a, c) => b(a <= c), "i32.le_u": (a, c) => b(U32(a) <= U32(c)), "i32.ge_s": (a, c) => b(a >= c), "i32.ge_u": (a, c) => b(U32(a) >= U32(c)),
  "i64.eqz": a => b(a === 0n), "i64.eq": (a, c) => b(a === c), "i64.ne": (a, c) => b(a !== c),
  "i64.lt_s": (a, c) => b(a < c), "i64.lt_u": (a, c) => b(U64(a) < U64(c)), "i64.gt_s": (a, c) => b(a > c), "i64.gt_u": (a, c) => b(U64(a) > U64(c)),
  "i64.le_s": (a, c) => b(a <= c), "i64.le_u": (a, c) => b(U64(a) <= U64(c)), "i64.ge_s": (a, c) => b(a >= c), "i64.ge_u": (a, c) => b(U64(a) >= U64(c)),
  "eq": (a, c) => b(a === c), "ne": (a, c) => b(a !== c), "lt": (a, c) => b(a < c), "gt": (a, c) => b(a > c), "le": (a, c) => b(a <= c), "ge": (a, c) => b(a >= c),
  "i32.clz": a => Math.clz32(a), "i32.ctz": a => a === 0 ? 32 : 31 - Math.clz32(a & -a), "i32.popcnt": a => { let n = 0; a = U32(a); while (a) { n += a & 1; a >>>= 1; } return n; },
  "i32.add": (a, c) => I32(a + c), "i32.sub": (a, c) => I32(a - c), "i32.mul": (a, c) => Math.imul(a, c),
  "i32.div_s": (a, c) => I32(Math.trunc(a / c)), "i32.div_u": (a, c) => I32(Math.trunc(U32(a) / U32(c))),
  "i32.rem_s": (a, c) => I32(a % c), "i32.rem_u": (a, c) => I32(U32(a) % U32(c)),
  "i32.and": (a, c) => a & c, "i32.or": (a, c) => a | c, "i32.xor": (a, c) => a ^ c,
  "i32.shl": (a, c) => a << (c & 31), "i32.shr_s": (a, c) => a >> (c & 31), "i32.shr_u": (a, c) => I32(a >>> (c & 31)),
  "i32.rotl": (a, c) => { c &= 31; return I32((a << c) | (a >>> ((32 - c) & 31))); }, "i32.rotr": (a, c) => { c &= 31; return I32((a >>> c) | (a << ((32 - c) & 31))); },
  "i64.clz": clz64, "i64.ctz": ctz64, "i64.popcnt": pop64,
  "i64.add": (a, c) => I64(a + c), "i64.sub": (a, c) => I64(a - c), "i64.mul": (a, c) => I64(a * c),
  "i64.div_s": (a, c) => I64(a / c), "i64.div_u": (a, c) => I64(U64(a) / U64(c)), "i64.rem_s": (a, c) => I64(a % c), "i64.rem_u": (a, c) => I64(U64(a) % U64(c)),
  "i64.and": (a, c) => I64(a & c), "i64.or": (a, c) => I64(a | c), "i64.xor": (a, c) => I64(a ^ c),
  "i64.shl": (a, c) => I64(a << (U64(c) & 63n)), "i64.shr_s": (a, c) => I64(a >> (U64(c) & 63n)), "i64.shr_u": (a, c) => I64(U64(a) >> (U64(c) & 63n)),
  "i64.rotl": (a, c) => { const k = U64(c) & 63n, x = U64(a); return I64((x << k) | (x >> ((64n - k) & 63n))); },
  "i64.rotr": (a, c) => { const k = U64(c) & 63n, x = U64(a); return I64((x >> k) | (x << ((64n - k) & 63n))); },
  "abs": Math.abs, "neg": a => -a, "ceil": Math.ceil, "floor": Math.floor, "trunc": Math.trunc, "nearest": nearest, "sqrt": Math.sqrt,
  "add": (a, c) => a + c, "sub": (a, c) => a - c, "mul": (a, c) => a * c, "div": (a, c) => a / c,
  "min": (a, c) => Math.min(a, c), "max": (a, c) => Math.max(a, c), "copysign": copysign,
  "i32.wrap_i64": a => Number(BigInt.asIntN(32, a)),
  "i32.trunc_f32_s": a => I32(Math.trunc(a)), "i32.trunc_f32_u": a => I32(Math.trunc(a)), "i32.trunc_f64_s": a => I32(Math.trunc(a)), "i32.trunc_f64_u": a => I32(Math.trunc(a)),
  "i64.extend_i32_s": a => BigInt(a), "i64.extend_i32_u": a => BigInt(U32(a)),
  "i64.trunc_f32_s": a => BigInt(Math.trunc(a)), "i64.trunc_f32_u": a => BigInt(Math.trunc(a)), "i64.trunc_f64_s": a => BigInt(Math.trunc(a)), "i64.trunc_f64_u": a => BigInt(Math.trunc(a)),
  "f32.convert_i32_s": a => fr(a), "f32.convert_i32_u": a => fr(U32(a)), "f32.convert_i64_s": a => fr(Number(a)), "f32.convert_i64_u": a => fr(Number(U64(a))),
  "f32.demote_f64": fr,
  "f64.convert_i32_s": a => a, "f64.convert_i32_u": a => U32(a), "f64.convert_i64_s": a => Number(a), "f64.convert_i64_u": a => Number(U64(a)),
  "f64.promote_f32": a => a,
  "i32.reinterpret_f32": a => bits(a, "f32", "i32"), "i64.reinterpret_f64": a => bits(a, "f64", "i64"),
  "f32.reinterpret_i32": a => bits(a, "i32", "f32"), "f64.reinterpret_i64": a => bits(a, "i64", "f64"),
};

const INPUT = {
  i32: [0, 1, -1, 7, -13, 31, 32, 123456789, -2147483648, 2147483647],
  i64: [0n, 1n, -1n, 7n, -13n, 63n, 64n, 2n ** 62n, -(2n ** 63n), 2n ** 63n - 1n],
  f32: [0, -0, 1.5, -2.5, 2.5, 3.75, 0.1, 1e30, -Infinity, NaN].map(fr),
  f64: [0, -0, 1.5, -2.5, 2.5, 3.75, 0.1, 1e300, -Infinity, NaN],
};
// Lệnh có thể bẫy (chia 0, tràn, cắt số thực ngoài khoảng): chỉ dùng đầu vào an toàn
const SAFE_TRUNC = { s: [0, 1.5, -2.5, 3.75, 100.9, -0.5], u: [0, 1.5, 3.75, 100.9, -0.5] };
const SIG = { i32: 127, i64: 126, f32: 125, f64: 124 };

function same(got, want) {
  if (typeof want === "number" && Number.isNaN(want)) return Number.isNaN(got);
  return Object.is(got, want);
}
function refFor(op) {
  if (REF[op.ref]) return REF[op.ref];
  const stem = op.ref.split(".")[1];
  const f = REF[stem];
  if (!f) return null;
  return op.push[0] === "f32" ? (...a) => fr(f(...a)) : f;
}

test("nghĩa: mọi lệnh số học, so sánh, chuyển kiểu chạy ra đúng như tên tham chiếu", (t) => {
  let checked = 0, ops = 0;
  for (const op of BM.OPS.filter(o => o.code >= 0x45 && o.code <= 0xBF)) {
    const ref = refFor(op);
    assert.ok(ref, `thiếu bản tính đối chiếu cho ${op.ref}`);
    const src = `@0:1 f ${op.pop.map(t => SIG[t]).join(" ")} : ${SIG[op.push[0]]}\n${op.pop.map((_, i) => `@32 ${i}`).join(" ")} @${op.code}\n@11\n`;
    const fn = new WebAssembly.Instance(new WebAssembly.Module(assemble(src).bytes)).exports.f;
    const trunc = /trunc_f(32|64)_([su])$/.exec(op.ref);
    const ins = trunc ? SAFE_TRUNC[trunc[2]].map(x => op.pop[0] === "f32" ? fr(x) : x) : INPUT[op.pop[0]];
    const cases = op.pop.length === 1 ? ins.map(a => [a]) : ins.flatMap(a => INPUT[op.pop[1]].map(c => [a, c]));
    for (const args of cases) {
      if (/\.(div|rem)_[su]$/.test(op.ref) && op.pop[0].startsWith("i")) {
        if (args[1] == 0) continue;                                         // chia 0: bẫy
        if (/div_s/.test(op.ref) && args[1] == -1 && (args[0] === -2147483648 || args[0] === -(2n ** 63n))) continue; // tràn: bẫy
      }
      if (/f32\.convert_i64/.test(op.ref) && (args[0] > 2n ** 53n || args[0] < -(2n ** 53n) || U64(args[0]) > 2n ** 53n && /_u$/.test(op.ref))) continue; // tránh làm tròn hai lần ở bản đối chiếu
      const got = fn(...args), want = ref(...args);
      assert.ok(same(got, want), `${op.at} ${op.ref}(${args.join(", ")}) = ${got}, mong đợi ${want}`);
      checked++;
    }
    ops++;
  }
  assert.equal(ops, 123);
  assert.ok(checked > 3000, "số phép thử quá ít: " + checked);
  t.diagnostic(`${ops} lệnh, ${checked} phép tính đối chiếu`);
});

test("nghĩa: lệnh bộ nhớ đọc/ghi đúng số byte, đúng dấu", () => {
  const mods = BM.OPS.filter(o => o.imm === "mem" && o.code !== 0xFD);   // nạp, ghi SIMD thử ở tests/simd.test.js
  assert.equal(mods.length, 23);
  for (const op of mods) {
    const isLoad = op.ref.includes("load");
    const t = op.ref.split(".")[0];
    const src = isLoad
      ? `@0:5 1\n@0:7 2 0 m\n@0:1 f 127 : ${SIG[t]}\n@32 0 @${op.code} ${op.align} 0\n@11\n`
      : `@0:5 1\n@0:7 2 0 m\n@0:1 f 127 ${SIG[t]}\n@32 0 @32 1 @${op.code} ${op.align} 0\n@11\n`;
    const e = new WebAssembly.Instance(new WebAssembly.Module(assemble(src).bytes)).exports;
    const mem = new Uint8Array(e.m.buffer);
    if (isLoad) {
      mem.fill(0xFF, 8, 16); mem.fill(0, 16, 24);          // 8 byte 0xFF rồi 8 byte 0
      const got = e.f(8);
      const signed = /_s$/.test(op.ref) || !/_[su]$/.test(op.ref);
      let want;
      if (t === "f32") want = bits(-1, "i32", "f32"); else if (t === "f64") want = bits(-1n, "i64", "f64");
      else if (op.bytes * 8 === (t === "i64" ? 64 : 32) || signed) want = t === "i64" ? -1n : -1;
      else want = t === "i64" ? (1n << BigInt(op.bytes * 8)) - 1n : (1 << (op.bytes * 8)) - 1;
      assert.ok(same(got, want), `${op.ref}: ${got} khác ${want}`);
    } else {
      mem.fill(0, 0, 32);
      // 1.1 có mọi byte khác 0 ở cả dạng f32 (0x3F8CCCCD) lẫn f64 (0x3FF199999999999A)
      e.f(8, t === "i64" ? -1n : t.startsWith("f") ? 1.1 : -1);
      const written = mem.slice(8, 16).filter(x => x !== 0).length;
      assert.equal(written, op.bytes, `${op.ref} ghi ${written} byte, mong đợi ${op.bytes}`);
    }
  }
});

// ---------- Lệnh thêm ở 2.0: nới dấu (@192..@196) và đổi kiểu bão hòa (@252:0..@252:7) ----------
// Bản tính độc lập. Đổi bão hòa: NaN ra 0, ngoài khoảng lấy giá trị biên, không bẫy.
const satI = (x, lo, hi) => { if (Number.isNaN(x)) return 0n; if (x === Infinity) return hi; if (x === -Infinity) return lo;
  const t = BigInt(Math.trunc(x)); return t < lo ? lo : t > hi ? hi : t; };
const R2 = {
  "i32.extend8_s": a => (a << 24) >> 24, "i32.extend16_s": a => (a << 16) >> 16,
  "i64.extend8_s": a => BigInt.asIntN(8, a), "i64.extend16_s": a => BigInt.asIntN(16, a), "i64.extend32_s": a => BigInt.asIntN(32, a),
  "i32.trunc_sat_f32_s": a => Number(satI(a, -(2n ** 31n), 2n ** 31n - 1n)), "i32.trunc_sat_f64_s": a => Number(satI(a, -(2n ** 31n), 2n ** 31n - 1n)),
  "i32.trunc_sat_f32_u": a => I32(Number(satI(a, 0n, 2n ** 32n - 1n))), "i32.trunc_sat_f64_u": a => I32(Number(satI(a, 0n, 2n ** 32n - 1n))),
  "i64.trunc_sat_f32_s": a => satI(a, -(2n ** 63n), 2n ** 63n - 1n), "i64.trunc_sat_f64_s": a => satI(a, -(2n ** 63n), 2n ** 63n - 1n),
  "i64.trunc_sat_f32_u": a => I64(satI(a, 0n, 2n ** 64n - 1n)), "i64.trunc_sat_f64_u": a => I64(satI(a, 0n, 2n ** 64n - 1n)),
};
const IN2 = {
  i32: [0, 1, -1, 127, 128, 255, 256, 0x7FFF, 0x8000, 0xFFFF, 0x12345678, -129, -32769, -2147483648, 2147483647, 0x7F80],
  i64: [0n, 1n, -1n, 127n, 128n, 255n, 0x8000n, 0xFFFFn, 0x7FFFFFFFn, 0x80000000n, 0xFFFFFFFFn, 0x1234567890ABCDEFn, -(2n ** 63n), 2n ** 63n - 1n, -129n],
  f64: [0, -0, 0.5, -0.5, 1.9, -1.9, 2147483647, 2147483647.9, 2147483648, -2147483648, -2147483648.9, -2147483649, 4294967295, 4294967295.5,
        4294967296, 9223372036854774784, 9223372036854775808, -9223372036854775808, -9223372036854777856, 18446744073709549568, 18446744073709551616,
        1e300, -1e300, Infinity, -Infinity, NaN],
};
IN2.f32 = [...new Set([...IN2.f64, 2147483520, -2147483904, 4294967040, 9223371487098961920, 18446742974197923840].map(fr))];

test("nghĩa: lệnh nới dấu và đổi kiểu bão hòa của 2.0 chạy đúng, kể cả ở biên, NaN và vô cực", (t) => {
  let checked = 0;
  const ops = BM.OPS.filter(o => R2[o.ref]);
  assert.equal(ops.length, 13);
  for (const op of ops) {
    const src = `@0:1 f ${SIG[op.pop[0]]} : ${SIG[op.push[0]]}\n@32 0 ${op.at}\n@11\n`;
    const fn = new WebAssembly.Instance(new WebAssembly.Module(assemble(src).bytes)).exports.f;
    for (const a of IN2[op.pop[0]]) {
      const got = fn(a), want = R2[op.ref](a);
      assert.ok(Object.is(got, want), `${op.at} ${op.ref}(${a}) = ${got}, mong đợi ${want}`);
      checked++;
    }
  }
  t.diagnostic(`13 lệnh, ${checked} phép tính đối chiếu`);
});
