// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Bộ thử SIMD (v128) dùng chung cho ARM64 và x86-64 (tests/arm64.test.js, tests/x64.test.js): mô-đun hàm bọc cho từng
// lệnh @253, dãy lệnh gọi (ngẫu nhiên, mẫu biên, sát mép bộ nhớ) và cách so số thực theo luật NaN của WebAssembly.
// Mỗi lệnh SIMD có một hàm bọc: vectơ vào đặt ở byte 0/16/32, vectơ ra ghi ở byte 48. Số thực vô hướng vào/ra đi qua
// bit (reinterpret, ghi bộ nhớ) để so được từng bit. Mỗi lần thử là một dãy lệnh gọi: w64 ghi đầu vào, gọi hàm bọc,
// r64 đọc 16 byte kết quả. Phần 1: 184 lệnh làn số nguyên, logic, bộ nhớ, làn (so từng bit). Phần 2: 52 lệnh làn số
// thực, so từng bit trừ làn NaN: Node ra NaN thì máy thật cũng phải ra NaN theo luật NaN của WebAssembly.
"use strict";
const fs = require("fs");
const path = require("path");
const Q = require("./arm64/quet-so-thuc.js");
function rng(seed) { let x = seed >>> 0 || 1; return () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x; }; }
const pick = (r, a) => a[r() % a.length];
const isNaNb = (v, t) => t === 125 ? ((v >> 23n) & 0xffn) === 0xffn && (v & 0x7fffffn) !== 0n : ((v >> 52n) & 0x7ffn) === 0x7ffn && (v & 0xfffffffffffffn) !== 0n;
const BM = require("../src/bang-ma.js");
const SIMDOPS = BM.OPS.filter(o => o.code === 253);
const FLOAT_LANE = r => /f32|f64/.test(r) && !/splat|extract_lane|replace_lane/.test(r);   // phần 2
const VTC = { i32: 127, i64: 126, f32: 125, f64: 124, v128: 123 };
const VSHIFTS = [0, 1, 7, 8, 9, 15, 16, 17, 31, 32, 33, 63, 64, 65, -1, -8, -65, 2147483647, -2147483648];
const VEDGE = {
  8: [0n, 1n, -1n, 127n, -128n, 126n, -127n, 2n, 0x55n, -0x56n, 64n, -64n],
  16: [0n, 1n, -1n, 32767n, -32768n, 32766n, -32767n, 255n, 256n, -256n, 0x5555n, 16384n, -16384n],
  32: [0n, 1n, -1n, 2147483647n, -2147483648n, 65535n, 65536n, -65536n, 0x55555555n, 1073741824n, -1073741824n, 32767n, -32768n],
  64: [0n, 1n, -1n, (1n << 63n) - 1n, -(1n << 63n), 1n << 32n, -(1n << 32n), 0xffffffffn, 0x80000000n, 2147483647n, -2147483648n],
};
const VW = { i8x16: 8, i16x8: 16, i32x4: 32, i64x2: 64, f32x4: 32, f64x2: 64 };
// 16 byte -> [lo, hi] (2 số 64 bit không dấu)
function vecPair(r, shape) {
  const b = Buffer.alloc(16);
  if (!shape || r() % 4 === 0) { for (let i = 0; i < 16; i++) b[i] = r() & 255; }
  else {
    const w = VW[shape], n = 128 / w;
    for (let i = 0; i < n; i++) {
      let x = r() % 4 ? pick(r, VEDGE[w]) : BigInt(r()) << 32n | BigInt(r());
      x = BigInt.asUintN(w, x);
      for (let k = 0; k < w / 8; k++) b[i * w / 8 + k] = Number((x >> BigInt(8 * k)) & 255n);
    }
  }
  return [b.readBigUInt64LE(0), b.readBigUInt64LE(8)];
}
function vecSrc(want = op => !FLOAT_LANE(op.ref)) {
  const lines = ["@0:5 1", "@0:7 2 0 m",
    "@0:1 w64 127 126", "@32 0 @32 1 @55 3 0", "@11",                 // w64(địa chỉ, giá trị)
    "@0:1 r64 127 : 126", "@32 0 @41 3 0", "@11"];                    // r64(địa chỉ)
  const fns = [];
  const add = (name, params, results, body) => lines.push(`@0:1 ${name} ${params.map(t => VTC[t]).join(" ")} : ${results.map(t => VTC[t]).join(" ")}`, body, "@11");
  function lanewise(op, name, imm) {
    const res = op.push[0], viaMem = res === "v128" || res === "f32" || res === "f64";
    let vi = 0, pi = 0, body = viaMem ? "@65 48 " : "";
    const params = [];
    for (const t of op.pop) {
      if (t === "v128") body += `@65 ${16 * vi++} @253:0 `;
      else if (t === "f32") { body += `@32 ${pi++} @190 `; params.push("i32"); }
      else if (t === "f64") { body += `@32 ${pi++} @191 `; params.push("i64"); }
      else { body += `@32 ${pi++} `; params.push(t); }
    }
    body += op.at + (imm !== undefined ? " " + imm : "") + (res === "v128" ? " @253:11" : res === "f32" ? " @56 2 0" : res === "f64" ? " @57 3 0" : "");
    add(name, params, viaMem ? [] : [res], body);
    return params;
  }
  const sh = [[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], [16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31],
    [31, 0, 16, 15, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 30], [0, 16, 1, 17, 2, 18, 3, 19, 4, 20, 5, 21, 6, 22, 7, 23],
    [3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3], [5, 29, 12, 18, 0, 31, 7, 23, 16, 2, 27, 9, 14, 20, 1, 30]];
  const consts = [Array(16).fill(0), Array(16).fill(255), [0, 1, 127, 128, 255, 255, 128, 7, 8, 9, 10, 11, 12, 13, 14, 15], [222, 173, 190, 239, 1, 2, 3, 4, 250, 251, 252, 253, 0, 128, 64, 32]];
  for (const op of SIMDOPS) {
    if (!want(op)) continue;
    const id = `s${op.sub}`;
    const shape = (op.ref.match(/(i8x16|i16x8|i32x4|i64x2|f32x4|f64x2)/g) || []).pop() || null;   // dạng đầu vào (chữ cuối)
    if (!op.imm) fns.push({ name: id, op, kind: "lane", shape, params: lanewise(op, id) });
    else if (op.imm === "ln") for (let L = 0; L < op.lanes; L++) fns.push({ name: `${id}_${L}`, op, kind: "lane", shape, params: lanewise(op, `${id}_${L}`, String(L)) });
    else if (op.imm === "shf") sh.forEach((ix, k) => fns.push({ name: `${id}_${k}`, op, kind: "lane", shape, params: lanewise(op, `${id}_${k}`, ix.join(" ")) }));
    else if (op.imm === "v16") consts.forEach((bs, k) => { add(`${id}_${k}`, [], [], `@65 48 ${op.at} ${bs.join(" ")} @253:11`); fns.push({ name: `${id}_${k}`, op, kind: "lane", params: [] }); });
    else if (op.imm === "mem") for (const off of [0, 7]) {
      const name = `${id}_${off}`;
      if (op.push.length) add(name, ["i32"], [], `@65 48 @32 0 ${op.at} ${op.align} ${off} @253:11`);
      else add(name, ["i32"], [], `@32 0 @65 0 @253:0 ${op.at} 0 ${off}`);
      fns.push({ name, op, kind: "mem", off, store: !op.push.length });
    }
    else if (op.imm === "ml") for (let L = 0; L < op.lanes; L++) {
      const name = `${id}_${L}`, off = L % 2 ? 9 : 0;
      if (op.push.length) add(name, ["i32"], [], `@65 48 @32 0 @65 0 @253:0 ${op.at} ${op.align} ${off} ${L} @253:11`);
      else add(name, ["i32"], [], `@32 0 @65 0 @253:0 ${op.at} ${op.align} ${off} ${L}`);
      fns.push({ name, op, kind: "mem", off, store: !op.push.length });
    }
  }
  return { src: lines.join("\n") + "\n", fns };
}
const VEC = vecSrc();
function scalarArg(r, t, op) {
  if (/\.sh[lr]/.test(op.ref)) return BigInt.asUintN(32, BigInt(pick(r, [...VSHIFTS, r()])));
  if (t === "i64") return BigInt.asUintN(64, r() % 3 ? pick(r, VEDGE[64]) : BigInt(r()) << 32n | BigInt(r()));
  if (t === "i32" && /^f32/.test(op.ref)) return BigInt(r() % 4 ? pick(r, [0, 0x80000000, 0x7f800000, 0xff800000, 0x7fc00001, 0x7fa00000, 0x3f800000, 1]) : r());
  return BigInt.asUintN(32, r() % 3 ? pick(r, [...VEDGE[8], ...VEDGE[16], ...VEDGE[32]]) : BigInt(r()));
}
const R48 = [["r64", [48]], ["r64", [56]]];
function vecCalls(seed, trials) {
  const r = rng(seed), calls = [];
  for (const f of VEC.fns) {
    for (let t = 0; t < (f.kind === "mem" ? Math.max(4, trials >> 2) : trials); t++) {
      if (f.kind === "mem") {
        const addr = 1024 + r() % 32;
        for (let k = 0; k < 8; k++) calls.push(["w64", [1024 + 8 * k, vecPair(r, null)[0]]]);
        vecPair(r, null).forEach((x, k) => calls.push(["w64", [8 * k, x]]));
        calls.push(["w64", [48, 0xeeeeeeeeeeeeeeeen]], ["w64", [56, 0xeeeeeeeeeeeeeeeen]]);
        calls.push([f.name, [addr]]);
        if (f.store) for (let k = 0; k < 8; k++) calls.push(["r64", [1024 + 8 * k]]);
        else calls.push(...R48);
        continue;
      }
      const src = f.shape && !/swizzle|shuffle/.test(f.op.ref) ? f.shape : null;
      const vs = [0, 1, 2].map(() => vecPair(r, r() % 5 ? src : pick(r, [null, "i8x16", "i16x8", "i32x4", "i64x2"])));
      // một phần lần thử: b = a, hoặc b chỉ khác a ở bit dấu của mỗi làn (bắt lỗi so bằng, lấy nhỏ/lớn, bão hoà)
      if (r() % 4 === 0) vs[1] = r() & 1 ? vs[0].slice() : vs[0].map(x => x ^ 0x8080808080808080n);
      // nửa vectơ bằng 0 (hay toàn bit 1): bắt lỗi chỉ xét 8 byte thấp hoặc cao (any_true, all_true, bitmask)
      if (r() % 6 === 0) vs[0][r() & 1] = r() & 1 ? 0n : 0xffffffffffffffffn;
      if (t === 0) vs[0] = [0n, 0x0000008000000000n]; else if (t === 1) vs[0] = [0x0000000000800000n, 0n];   // ca cố định
      else if (t === 2) {                             // mọi làn của cả hai vectơ là số nhỏ nhất (q15mulr -1 * -1, abs, neg, bão hoà)
        const mn = { i16x8: 0x8000800080008000n, i32x4: 0x8000000080000000n, i64x2: 0x8000000000000000n }[src] || 0x8080808080808080n;
        vs[0] = [mn, mn]; vs[1] = [mn, mn];
      }
      if (/swizzle/.test(f.op.ref) && r() & 1) vs[1] = [0, 1].map(() => Buffer.from(Array.from({ length: 8 }, () => pick(r, [0, 1, 15, 16, 17, 31, 127, 128, 255, r() % 16]))).readBigUInt64LE(0));
      vs.forEach(([lo, hi], k) => calls.push(["w64", [32 * k / 2, lo]], ["w64", [32 * k / 2 + 8, hi]]));
      calls.push([f.name, f.params.map(t => scalarArg(r, t, f.op))]);
      if (!f.op.push.length || f.op.push[0] !== "i32" && f.op.push[0] !== "i64") calls.push(...R48);
    }
  }
  return calls;
}
// địa chỉ sát mép bộ nhớ 1 trang: ea + cỡ = 65536 thì được, lố 1 byte thì bẫy; địa chỉ quay vòng 32 bit cũng bẫy
function vecEdgeCalls() {
  const calls = [];
  for (const f of VEC.fns.filter(f => f.kind === "mem"))
    for (const s of [0, 1, 2, 3, 4, 5, 7, 8, 9, 15, 16, 17]) calls.push([f.name, [65536 - f.off - s]]);
  for (const f of VEC.fns.filter(f => f.kind === "mem")) for (const a of [0xffffffff, 0xfffffff9, 0x80000000, 65536]) calls.push([f.name, [a]]);
  return calls;
}
const VCTL = () => fs.readFileSync(path.join(__dirname, "arm64", "vecto-khac.lenh"), "utf8");

// ---- phần 2: làn số thực ----
const VECF = vecSrc(op => FLOAT_LANE(op.ref));
const F32E = [...Q.F32, 0x4b800000n, 0xcb800000n, 0x4b800001n, 0x3f7ffffen, 0x00400000n, 0x80400000n, 0x7fffffffn, 0xffffffffn];
const F64E = [...Q.F64, 0x4330000000000000n, 0xc330000000000000n, 0x7fffffffffffffffn, 0xffffffffffffffffn, 0x3ff0000000000001n];
const I32E = [0n, 1n, -1n, 2147483647n, -2147483648n, 16777216n, 16777217n, 16777219n, -16777217n, 0x7fffffc0n, 0x7fffffbfn, 0xffffff80n, 0xffffff7fn, 0x80000080n, 0x80000081n, 33554435n];
const F_NAN_OK = /\.(add|sub|mul|div|min|max|sqrt|ceil|floor|trunc|nearest|demote_f64x2_zero|promote_low_f32x4)$/;   // kết quả NaN được khác bit
// một vectơ theo dạng đầu vào: làn số thực lấy từ mẫu biên (NaN có tải, ±0, vô cực, dưới chuẩn, biên đổi kiểu) hay ngẫu nhiên
function vecPairF(r, shape) {
  const w = shape === "f64x2" ? 64 : 32, n = 128 / w, ls = [];
  for (let i = 0; i < n; i++) {
    let x;
    if (shape === "f32x4") x = r() % 5 ? pick(r, F32E) : BigInt(r());
    else if (shape === "f64x2") x = r() % 5 ? pick(r, F64E) : BigInt(r()) << 32n | BigInt(r());
    else x = r() % 4 ? pick(r, I32E) : BigInt(r());
    ls.push(BigInt.asUintN(w, x));
  }
  return w === 64 ? ls : [ls[0] | ls[1] << 32n, ls[2] | ls[3] << 32n];
}
const lanesOf = ([lo, hi], w) => w === 64 ? [lo, hi] : [lo & 0xffffffffn, lo >> 32n, hi & 0xffffffffn, hi >> 32n];
const fNaN = (v, w) => w === 32 ? isNaNb(v, 125) : isNaNb(v, 124);
// một lần thử: ghi hai vectơ vào, gọi hàm bọc, đọc 16 byte ra
function fTrial(f, a, b, calls, meta) {
  [a, b, [0n, 0n]].forEach(([lo, hi], k) => calls.push(["w64", [16 * k, lo]], ["w64", [16 * k + 8, hi]]));
  calls.push([f.name, []]);
  meta.push({ f, a, b, at: calls.length });
  calls.push(...R48);
}
function vecCallsF(seed, trials) {
  const r = rng(seed), calls = [], meta = [];
  for (const f of VECF.fns) {
    const shape = f.shape;
    for (let t = 0; t < trials; t++) {
      const a = vecPairF(r, shape); let b = vecPairF(r, shape);
      const sgn = shape === "f64x2" ? 1n << 63n : 0x80000000n | 0x80000000n << 32n;
      const k = r() % 6;
      if (k === 0) b = a.slice(); else if (k === 1) b = a.map(x => x ^ sgn);   // bằng nhau, hay chỉ khác dấu (±0, NaN đổi dấu)
      fTrial(f, a, b, calls, meta);
    }
  }
  return { calls, meta };
}
// quét có hệ thống: mọi cặp mẫu biên gặp nhau ở một làn (lệnh hai ngôi), mọi mẫu ở mọi làn (lệnh một ngôi)
function vecGridF() {
  const calls = [], meta = [];
  for (const f of VECF.fns) {
    const shape = f.shape, w = shape === "f64x2" ? 64 : 32, n = 128 / w, E = shape === "f32x4" ? F32E : shape === "f64x2" ? F64E : I32E;
    const pack = ls => w === 64 ? ls : [ls[0] | ls[1] << 32n, ls[2] | ls[3] << 32n];
    const m = (1n << BigInt(w)) - 1n;
    if (f.op.pop.length === 2) {
      const pairs = []; for (const x of E) for (const y of E) pairs.push([x & m, y & m]);
      for (let i = 0; i < pairs.length; i += n) {
        const ch = Array.from({ length: n }, (_, j) => pairs[(i + j) % pairs.length]);
        fTrial(f, pack(ch.map(p => p[0])), pack(ch.map(p => p[1])), calls, meta);
      }
    } else for (let i = 0; i < E.length; i++) fTrial(f, pack(Array.from({ length: n }, (_, j) => E[(i + j * 7) % E.length] & m)), [0n, 0n], calls, meta);
  }
  return { calls, meta };
}
// so: kết quả 16 byte theo làn; làn Node ra NaN (với lệnh tính toán) thì ARM64 phải ra NaN, NaN chuẩn nếu mọi NaN vào đều
// chuẩn, và luôn có bit yên; còn lại phải giống từng bit
function compareF(b, { calls, meta }, runT, runN, who) {
  const A_ = runT(b, calls), N_ = runN(b, calls), bad = [], st = { nan: 0, lanes: 0 };
  for (const { f, a, b: bv, at } of meta) {
    const ref = f.op.ref, av = [A_[at].vals[0], A_[at + 1].vals[0]], nv = [N_[at].vals[0], N_[at + 1].vals[0]];
    if (A_[at].trap || N_[at].trap) { bad.push(`${ref}: bẫy lạ`); continue; }
    const ow = /^f64x2/.test(ref) ? 64 : 32, iw = f.shape === "f64x2" ? 64 : 32, tag = `${ref}(${[...a, ...bv].map(x => x.toString(16)).join(",")})`;
    const al = lanesOf(av, ow), nl = lanesOf(nv, ow), ia = lanesOf(a, iw), ib = lanesOf(bv, iw);
    const tol = F_NAN_OK.test(ref) && /^f/.test(ref);
    for (let k = 0; k < al.length; k++) {
      st.lanes++;
      const hasIn = /demote/.test(ref) ? k < 2 : true;
      if (tol && hasIn && fNaN(nl[k], ow)) {
        st.nan++;
        const QU = ow === 64 ? 1n << 51n : 1n << 22n, FR = ow === 64 ? (1n << 52n) - 1n : (1n << 23n) - 1n;
        const IQ = iw === 64 ? 1n << 51n : 1n << 22n, IF = iw === 64 ? (1n << 52n) - 1n : (1n << 23n) - 1n;
        const ins = (f.op.pop.length === 2 ? [ia[k], ib[k]] : [ia[k]]).filter(x => fNaN(x, iw));
        if (!fNaN(al[k], ow)) { bad.push(`${tag} làn ${k}: Node ra NaN, ${who} 0x${al[k].toString(16)}`); continue; }
        if (ins.every(x => (x & IF) === IQ) && (al[k] & FR) !== QU) bad.push(`${tag} làn ${k}: NaN ra phải chuẩn, ${who} 0x${al[k].toString(16)}`);
        if (!(al[k] & QU)) bad.push(`${tag} làn ${k}: NaN thiếu bit yên`);
        continue;
      }
      if (al[k] !== nl[k]) bad.push(`${tag} làn ${k}: ${who} 0x${al[k].toString(16)}, Node 0x${nl[k].toString(16)}`);
    }
  }
  return { bad, n: calls.length, trials: meta.length, st };
}

module.exports = { SIMDOPS, FLOAT_LANE, VTC, VEC, VECF, vecCalls, vecEdgeCalls, vecCallsF, vecGridF, compareF, VCTL, R48 };
