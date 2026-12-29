// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Đồ nghề cho tests/soi-tep-2.test.js. Chỉ dùng trong bài thử: in cây của soi-tep/doc-nguoc.js ra JavaScript chạy được, để so kết quả với chính tệp .wasm do mình tự viết.
// Tests only: prints doc-nguoc trees as runnable JavaScript, compared against running our own .wasm files. Never used on unknown files.
"use strict";
const LEB = require("../src/leb.js"), { OPS } = require("../src/bang-ma.js"), { doc } = require("../soi-tep/doc.js"), NGUOC = require("../soi-tep/doc-nguoc.js");

const dv = new DataView(new ArrayBuffer(16)), S = BigInt.asIntN, U = BigInt.asUintN, bay = s => { throw new WebAssembly.RuntimeError(s); };
const nguyen = (x, a, b) => Number.isNaN(x) || !(x > a && x < b) ? bay("trunc") : Math.trunc(x), kep = (x, a, b) => Number.isNaN(x) ? 0 : x < a ? a : x > b ? b : Math.trunc(x) + 0;
const kep64 = (x, a, b) => Number.isNaN(x) ? 0n : x < Number(a) ? a : x >= Number(b) ? b : BigInt(Math.trunc(x)), chan = x => { if (!Number.isFinite(x) || Math.abs(x) >= 2 ** 52) return x; const f = Math.floor(x), d = x - f, y = d < 0.5 || d === 0.5 && f % 2 === 0 ? f : f + 1; return y === 0 && (x < 0 || Object.is(x, -0)) ? -0 : y; };
const f32Tu = n => { const am = n < 0n; if (am) n = -n; const d = n.toString(2).length; if (d > 53) { const k = BigInt(d - 53), du = n & ((1n << k) - 1n); n = (n >> k | (du ? 1n : 0n)) << k; } const v = Math.fround(Number(n)); return am ? -v : v; };   // làm tròn một lần / single rounding
const H = {
  "i32.div_s": (a, b) => !b ? bay("chia 0") : a === -2147483648 && b === -1 ? bay("tràn") : a / b | 0, "i32.div_u": (a, b) => b ? (a >>> 0) / (b >>> 0) | 0 : bay("chia 0"), "i32.rem_s": (a, b) => b ? a % b | 0 : bay("chia 0"), "i32.rem_u": (a, b) => b ? (a >>> 0) % (b >>> 0) | 0 : bay("chia 0"),
  "i32.rotl": (a, b) => a << (b & 31) | a >>> (32 - (b & 31)) % 32 * +!!(b & 31) && (b & 31 ? a << (b & 31) | a >>> 32 - (b & 31) : a), "i32.rotr": (a, b) => b & 31 ? a >>> (b & 31) | a << 32 - (b & 31) : a, "i32.ctz": a => a ? 31 - Math.clz32(a & -a) : 32, "i32.popcnt": a => { let n = 0; for (; a; a &= a - 1) n++; return n; },
  "i64.div_s": (a, b) => !b ? bay("chia 0") : a === -(1n << 63n) && b === -1n ? bay("tràn") : a / b, "i64.div_u": (a, b) => b ? S(64, U(64, a) / U(64, b)) : bay("chia 0"), "i64.rem_s": (a, b) => b ? a % b : bay("chia 0"), "i64.rem_u": (a, b) => b ? S(64, U(64, a) % U(64, b)) : bay("chia 0"),
  "i64.rotl": (a, b) => { b &= 63n; a = U(64, a); return S(64, a << b | a >> 64n - b); }, "i64.rotr": (a, b) => { b &= 63n; a = U(64, a); return S(64, a >> b | a << 64n - b); }, "i64.clz": a => a ? BigInt(64 - U(64, a).toString(2).length) : 64n, "i64.ctz": a => { if (!a) return 64n; let n = 0n; while (!(a & 1n)) { a >>= 1n; n++; } return n; }, "i64.popcnt": a => BigInt(U(64, a).toString(2).replace(/0/g, "").length),
  nearest: chan, copysign: (a, b) => Object.is(Math.sign(b), -0) || b < 0 ? -Math.abs(a) : Math.abs(a), f32Tu,
  "i32.trunc_s": a => nguyen(a, -2147483649, 2147483648) | 0, "i32.trunc_u": a => nguyen(a, -1, 4294967296) | 0, "i64.trunc_s": a => a >= -(2 ** 63) && a < 2 ** 63 ? BigInt(Math.trunc(a)) : bay("trunc"), "i64.trunc_u": a => a > -1 && a < 2 ** 64 ? S(64, BigInt(Math.trunc(a))) : bay("trunc"),
  "i32.sat_s": a => kep(a, -2147483648, 2147483647), "i32.sat_u": a => kep(a, 0, 4294967295) | 0, "i64.sat_s": a => kep64(a, -(1n << 63n), (1n << 63n) - 1n), "i64.sat_u": a => S(64, kep64(a, 0n, (1n << 64n) - 1n)),
  "i32.reinterpret_f32": a => (dv.setFloat32(0, a), dv.getInt32(0)), "f32.reinterpret_i32": a => (dv.setInt32(0, a), dv.getFloat32(0)), "i64.reinterpret_f64": a => (dv.setFloat64(0, a), dv.getBigInt64(0)), "f64.reinterpret_i64": a => (dv.setBigInt64(0, a), dv.getFloat64(0)),
};
H["i32.rotl"] = (a, b) => b & 31 ? a << (b & 31) | a >>> 32 - (b & 31) : a;
const DOC = { "": { i32: "getInt32", i64: "getBigInt64", f32: "getFloat32", f64: "getFloat64" }, "8_s": "getInt8", "8_u": "getUint8", "16_s": "getInt16", "16_u": "getUint16", "32_s": "getInt32", "32_u": "getUint32" };
function phep(o, a) {
  const [t, op] = o.split(/\.(.*)/s), [x, y] = a, w = t === "i32" ? 32 : 64, f = t === "f32" ? s => `Math.fround(${s})` : s => s, h = (k = o) => `H[${JSON.stringify(k)}](${a.join(", ")})`; let m;
  if (t === "i32" || t === "i64") {
    const k = { add: "+", sub: "-", mul: "*", and: "&", or: "|", xor: "^" }[op], c = { eq: "===", ne: "!==", lt: "<", gt: ">", le: "<=", ge: ">=" };
    if (op === "mul" && w === 32) return `Math.imul(${x}, ${y})`; if (k) return w === 32 ? `(${x} ${k} ${y} | 0)` : `S(64, ${x} ${k} ${y})`;
    if (op === "shl" || op === "shr_s" || op === "shr_u") return w === 32 ? `(${x} ${{ shl: "<<", shr_s: ">>", shr_u: ">>>" }[op]} ${y} | 0)` : op === "shl" ? `S(64, ${x} << (${y} & 63n))` : op === "shr_s" ? `(${x} >> (${y} & 63n))` : `S(64, U(64, ${x}) >> (${y} & 63n))`;
    if (op === "eqz") return w === 32 ? `+(${x} === 0)` : `+(${x} === 0n)`; if (op === "nez") return `+(${x} !== 0n)`;
    if (c[op]) return `+(${x} ${c[op]} ${y})`; if ((m = /^(lt|gt|le|ge)_([su])$/.exec(op))) { const u = s => m[2] === "s" ? s : w === 32 ? `(${s} >>> 0)` : `U(64, ${s})`; return `+(${u(x)} ${c[m[1]]} ${u(y)})`; }
    if (op === "clz" && w === 32) return `Math.clz32(${x})`; if (op === "wrap_i64") return `Number(S(32, ${x}))`; if (op === "extend_i32_s") return `BigInt(${x})`; if (op === "extend_i32_u") return `BigInt(${x} >>> 0)`;
    if ((m = /^extend(\d+)_s$/.exec(op))) return w === 32 ? `(${x} << ${32 - m[1]} >> ${32 - m[1]})` : `S(${m[1]}, ${x})`;
    if ((m = /^trunc_(sat_)?f\d\d_([su])$/.exec(op))) return h(`${t}.${m[1] ? "sat" : "trunc"}_${m[2]}`); if (H[o]) return h();
  } else if (t === "f32" || t === "f64") {
    const k = { add: "+", sub: "-", mul: "*", div: "/" }[op], c = { eq: "===", ne: "!==", lt: "<", gt: ">", le: "<=", ge: ">=" }[op];
    if (k) return f(`(${x} ${k} ${y})`); if (c) return `+(${x} ${c} ${y})`; if (op === "neg") return `(-${x})`; if (/^(abs|ceil|floor|trunc|sqrt|min|max)$/.test(op)) return f(`Math.${op}(${a.join(", ")})`); if (op === "nearest" || op === "copysign") return h(op);
    if (op === "convert_i32_s") return f(x); if (op === "convert_i32_u") return f(`(${x} >>> 0)`); if ((m = /^convert_i64_([su])$/.exec(op))) { const v = m[1] === "s" ? x : `U(64, ${x})`; return t === "f32" ? `H.f32Tu(${v})` : `Number(${v})`; }
    if (op === "demote_f64" || op === "promote_f32") return f(x); if (H[o]) return h();
  }
  throw new Error("chưa có phép " + o);
}
const K = {
  bay: 'bay("unreachable")', L: i => "v" + i, G: i => `G[${i}]`, bang: (t, v) => `${t} = ${v[0]}`,
  bieu(q, v) {
    const a = v.map(z => z[0]); let s;
    if (q.k === "so") s = q.t === "i64" ? `(${BigInt(q.v)}n)` : Object.is(q.v, -0) ? "(-0)" : `(${q.v})`;
    else if (q.k === "L") s = "v" + q.i; else if (q.k === "T") s = "t" + q.i; else if (q.k === "G") s = `G[${q.i}]`;
    else if (q.k === "goi") s = `F[${q.i}](${a.join(", ")})`; else if (q.k === "goiB") { const c = a.pop(); s = `B(${[...a.map(x => x), c].length ? `[${a.join(", ")}], ${c}` : ""}, ${q.i})`; }
    else if (q.k === "chon") s = `(${a[0]} ? ${a[1]} : ${a[2]})`; else if (q.k === "va") s = `(${a[0]} && ${a[1]})`; else if (q.k === "hoac") s = `(${a[0]} || ${a[1]})`;
    else if (q.k === "nap") { const [t, d] = q.o.split(".load"), g = d ? DOC[d] : DOC[""][t]; if (!g || q.im) throw new Error("chưa có " + q.o); s = `M().${g}((${a[0]} >>> 0) + ${q.lech}, true)`; if (d && t === "i64") s = `BigInt(${s})`; }
    else if (q.o === "memory.size") s = "(MEM.buffer.byteLength / 65536)"; else if (q.o === "memory.grow") s = `MEM.grow(${a[0]})`; else s = phep(q.o, a);
    return [s, 20];
  },
  lenh(s, v) {
    const a = v.map(z => z[0]);
    if (s.k === "cat") { const [t, d] = s.o.split(".store"), g = d ? "setInt" + d : { i32: "setInt32", i64: "setBigInt64", f32: "setFloat32", f64: "setFloat64" }[t]; if (!g || s.im) throw new Error("chưa có " + s.o); return `M().${g}((${a[0]} >>> 0) + ${s.lech}, ${d && t === "i64" ? `Number(S(32, ${a[1]}))` : a[1]}, true)`; }
    if (s.o === "memory.copy") return `CP(${a.join(", ")})`; if (s.o === "memory.fill") return `FI(${a.join(", ")})`; throw new Error("chưa có " + s.o);
  },
};
const khong = t => t === "i64" ? "0n" : "0";
// Dựng cả mô-đun bằng JavaScript đọc ngược ra. nhap giống importObject. / Rebuilds a whole module from the decompiled JavaScript.
function dungJs(b, nhap, { cay, viet } = NGUOC) {
  const r = doc(b), F = [], nh = r.nhap.filter(x => x.loai === 0); let n = 0;
  const MEM = new WebAssembly.Memory({ initial: r.boNho[0] ? r.boNho[0].min : 0, ...(r.boNho[0] && r.boNho[0].max !== null ? { maximum: r.boNho[0].max } : {}) }), G = r.toanCuc.map(g => g.dau ?? (g.t === 0x7E ? 0n : 0)), bang = new Map();
  const M = () => new DataView(MEM.buffer), u8 = () => new Uint8Array(MEM.buffer), trong = (...k) => k.every(([p, l]) => (p >>> 0) + (l >>> 0) <= MEM.buffer.byteLength) || bay("ngoài bộ nhớ");
  const CP = (d, s, l) => { trong([d, l], [s, l]); u8().copyWithin(d >>> 0, s >>> 0, (s >>> 0) + (l >>> 0)); }, FI = (d, v, l) => { trong([d, l]); u8().fill(v, d >>> 0, (d >>> 0) + (l >>> 0)); }, kh = i => JSON.stringify(r.kieu[i]);
  const B = (a, i, k) => { const f = bang.get(i >>> 0); if (f === undefined || kh(r.kieuHam[f]) !== kh(k)) bay("gọi gián tiếp"); return F[f](...a); };
  const ma = new Map();
  nh.forEach((x, i) => { F[i] = (...a) => nhap[x.mo][x.ten](...a); });
  for (let i = nh.length; i < nh.length + r.than; i++) { const c = cay(b, r, i), v = c.vao.length, dau = c.bien.slice(v).map((t, j) => `v${v + j} = ${khong(t)}`).concat(Array.from({ length: c.soT }, (_, j) => "t" + j)); const s = `return function (${c.vao.map((_, j) => "v" + j).join(", ")}) {\n${dau.length ? `let ${dau.join(", ")};\n` : ""}${viet(c, K).join("\n")}\n}`; ma.set(i, s); F[i] = new Function("H", "S", "U", "M", "MEM", "G", "F", "B", "CP", "FI", "bay", s)(H, S, U, M, MEM, G, F, B, CP, FI, bay); n++; }
  for (const p of r.phanTu) if (typeof p.dau === "number") p.ham.forEach((f, i) => bang.set(p.dau + i, f)); for (const d of r.duLieu) if (typeof d.dau === "number") u8().set(b.subarray(d.tu, d.den), d.dau);
  const ra = { memory: MEM }; for (const x of r.xuat) if (x.loai === 0) ra[x.ten] = F[x.i]; if (r.khoiDong) F[r.khoiDong.i](); return { exports: ra, n, ma, F, bang };
}

// Mô-đun ngẫu nhiên: luôn hợp lệ, luôn dừng (biến toàn cục 0 đếm nhiên liệu), địa chỉ luôn trong bộ nhớ.
// Random modules: always valid, always stop (global 0 is fuel), addresses always in bounds.
const u = n => LEB.uleb(n), I = 0x7F, L = 0x7E, D = 0x7C, FL = 0x7D, KT = { i32: I, i64: L, f64: D, f32: FL };
const PHEP = OPS.filter(o => o.pop && o.push && o.push.length === 1 && o.pop.length && !o.imm && o.code < 0xFD && o.pop.concat(o.push).every(t => KT[t]) && !/copysign|reinterpret|rem|div_[su]|trunc_f/.test(o.ref));
const NGUY = OPS.filter(o => /^i\d\d\.(rem|div)_[su]$/.test(o.ref));
const slebB = v => { v = BigInt(v); const o = []; for (;;) { const c = Number(v & 127n); v >>= 7n; if (v === 0n && !(c & 64) || v === -1n && c & 64) { o.push(c); return o; } o.push(c | 128); } };
function sinhMoDun(seed) {
  let h = seed * 7919 + 1; const R = n => { h = Math.imul(h ^ h >>> 15, 0x2C1B3C6D) + 0x9E3779B9 | 0; return (h >>> 8) % n; }, chon = a => a[R(a.length)];
  const TY = [I, I, I, L, L, D, FL], kieu = [[[I, L, D], []], [[], []]], tk = (v, r) => { const s = JSON.stringify([v, r]), i = kieu.findIndex(k => JSON.stringify(k) === s); return i >= 0 ? i : kieu.push([v, r]) - 1; };
  const nh = 3 + R(3), ham = Array.from({ length: nh }, () => { const v = Array.from({ length: R(4) }, () => chon(TY)), r = R(5) ? [chon(TY)] : R(2) ? [] : [chon(TY), chon(TY)]; return { v, r, k: tk(v, r) }; });
  const HANG = { [I]: () => [0x41, ...slebB(chon([0, 1, -1, 2, 7, 255, 65535, -2147483648, 2147483647, R(1000), R(60000)]))], [L]: () => [0x42, ...slebB(chon([0n, 1n, -1n, 63n, 1n << 40n, -(1n << 63n), BigInt(R(100000)) * 4294967311n]))], [D]: () => { const b = Buffer.alloc(9); b[0] = 0x44; b.writeDoubleLE(chon([0, -0, 1, -1.5, 2.5, 1e10, 4294967296.5, R(1000) / 8]), 1); return [...b]; }, [FL]: () => { const b = Buffer.alloc(5); b[0] = 0x43; b.writeFloatLE(chon([0, -0, 1, -1.5, 0.1, 1e10, R(1000) / 8]), 1); return [...b]; } };
  const NAP = OPS.filter(o => /\.load/.test(o.ref) && o.imm === "mem" && KT[o.push[0]]), CAT = OPS.filter(o => /\.store/.test(o.ref) && o.imm === "mem" && KT[o.pop[1]]);
  const GL = [I, I, L, D];
  function than(f, fi) {
    const loc = [...f.v, ...Array.from({ length: 3 + R(4) }, () => chon(TY)), FL, D, I], x = loc.length - 1, o = []; let con = 60 + R(140);
    const lv = t => { const c = loc.map((y, i) => i < x - 2 && y === t ? i : -1).filter(i => i >= 0); return c.length ? chon(c) : -1; };
    // sinh một biểu thức kiểu t / emit an expression of type t
    const bt = (t, d, nhan) => {
      con--; const k = d > 5 || con < 0 ? R(2) : R(18);
      if (k === 0) return o.push(...HANG[t]()); if (k <= 3) { const i = lv(t); return i < 0 ? o.push(...HANG[t]()) : o.push(0x20, i); }
      if (k === 4) { const g = GL.map((y, i) => y === t && i ? i : -1).filter(i => i >= 0); return g.length ? o.push(0x23, chon(g)) : bt(t, d + 1, nhan); }
      if (k === 5) { const i = lv(t); bt(t, d + 1, nhan); if (i >= 0) o.push(0x22, i); return; }
      if (k <= 7) { const c = chon(NAP.filter(q => KT[q.push[0]] === t)); bt(I, d + 1, nhan); o.push(0x41, ...slebB(31), 0x71, c.code, 0, ...u(R(12))); return; }
      if (k === 8) { const c = ham.map((g, i) => g.r.length === 1 && g.r[0] === t && i < fi ? i : -1).filter(i => i >= 0); if (c.length) { const g = chon(c); goi(g, d, nhan); return; } }
      if (k === 9) { bt(t, d + 1, nhan); bt(t, d + 1, nhan); bt(I, d + 1, nhan); return o.push(0x1B); }
      if (k === 10) { bt(I, d + 1, nhan); o.push(0x04, t); khoi([t], d + 1, [[t], ...nhan]); o.push(0x05); khoi([t], d + 1, [[t], ...nhan]); return o.push(0x0B); }
      if (k === 11) { o.push(0x02, t); khoi([t], d + 1, [[t], ...nhan]); return o.push(0x0B); }
      if (k === 12 && (t === I || t === L)) { const c = chon(NGUY.filter(q => KT[q.push[0]] === t)); bt(t, d + 1, nhan); bt(t, d + 1, nhan); o.push(...(!R(4) ? [] : t === I ? [0x41, 7, 0x72] : [0x42, 7, 0x84]), c.code); return; }   // phần lớn mẫu số khác 0, thỉnh thoảng để bẫy thật / mostly non-zero, sometimes a real trap
      if (k >= 16) { bt(t, d + 1, nhan); return cau(d + 1, nhan); }              // câu lệnh chen vào khi giá trị còn nằm trên ngăn xếp / a statement while a value waits on the stack
      if (k === 13) { const n = nhan.findIndex(q => q && q.length === 1 && q[0] === t); if (n >= 0) { bt(t, d + 1, nhan); bt(I, d + 1, nhan); return o.push(0x0D, n); } }
      const c = chon(PHEP.filter(q => KT[q.push[0]] === t)); for (const q of c.pop) bt(KT[q], d + 1, nhan); o.push(c.code, ...(c.sub === undefined ? [] : u(c.sub)));
    };
    const goi = (g, d, nhan) => { for (const t of ham[g].v) bt(t, d + 1, nhan); if (R(4)) o.push(0x10, g + 1); else o.push(0x41, g, 0x11, ...u(ham[g].k), 0); };
    const nl = () => o.push(0x23, 0, 0x45, 0x04, 0x40, 0x00, 0x0B, 0x23, 0, 0x41, 1, 0x6B, 0x24, 0);
    const cau = (d, nhan) => {
      con--; const k = con < 0 ? 0 : R(14);
      if (k <= 2) { const t = chon(TY), i = lv(t); bt(t, 1, nhan); return i < 0 ? o.push(0x1A) : o.push(0x21, i); }
      if (k === 3) { const i = 1 + R(3); bt(GL[i], 1, nhan); return o.push(0x24, i); }
      if (k <= 5) { const c = chon(CAT); bt(I, 1, nhan); o.push(0x41, ...slebB(31), 0x71); const t = KT[c.pop[1]]; bt(t, 1, nhan); if (t === FL || t === D) { const s = t === FL ? x - 2 : x - 1; o.push(0x22, s, ...(t === FL ? [0x43, 0, 0, 0, 0] : [0x44, 0, 0, 0, 0, 0, 0, 0, 0]), 0x20, s, 0x20, s, t === FL ? 0x5B : 0x61, 0x1B); }   // NaN thành 0: bit của NaN tùy máy
        return o.push(c.code, 0, ...u(R(12))); }
      if (k === 6) { bt(I, 1, nhan); bt(L, 1, nhan); bt(D, 1, nhan); return o.push(0x10, 0); }
      if (d > 5) return;
      if (k === 7) { bt(I, 1, nhan); o.push(0x04, 0x40); khoi([], d + 1, [[], ...nhan]); if (R(2)) { o.push(0x05); khoi([], d + 1, [[], ...nhan]); } return o.push(0x0B); }
      if (k === 8) { o.push(0x02, 0x40); khoi([], d + 1, [[], ...nhan]); return o.push(0x0B); }
      if (k === 9) { o.push(0x03, 0x40); nl(); khoi([], d + 1, [[], ...nhan]); if (R(2)) { bt(I, 2, [[], ...nhan]); o.push(0x0D, 0); } return o.push(0x0B); }
      if (k === 10) { const n = 1 + R(4), v = Array.from({ length: n + 1 }, () => []); for (let i = 0; i <= n; i++) o.push(0x02, 0x40); const vong = R(2); if (vong) { o.push(0x03, 0x40); nl(); v.push([]); if (R(2)) cau(d + 1, v.concat(nhan)); } bt(I, 1, v.concat(nhan)); if (R(2)) o.push(0x41, 7, 0x71); const m = 1 + R(6); o.push(0x0E, m, ...Array.from({ length: m + 1 }, () => R(n + 1 + vong)), 0x0B); if (vong) { v.pop(); o.push(0x0B); } for (let i = 1; i <= n; i++) { khoi([], d + 1, v.slice(i).concat(nhan)); o.push(0x0B); } return; }
      if (k === 11) { const n = nhan.map((q, i) => q && !q.length ? i : -1).filter(i => i >= 0); if (n.length) { bt(I, 2, nhan); return o.push(0x0D, chon(n)); } }
      if (k === 12) { const g = R(ham.length); if (g < fi) { goi(g, 2, nhan); for (const _ of ham[g].r) o.push(0x1A); return; } }
      if (k === 13 && R(2)) { const t = chon(TY), n = [[t, I], ...nhan]; bt(t, 2, nhan); bt(I, 2, nhan); o.push(0x03, ...u(tk([t, I], [t]))); nl(); if (R(2)) cau(d + 1, n); bt(I, 2, n); o.push(0x6A); bt(I, 2, n); o.push(0x0D, 0, 0x1A); const i = lv(t); if (i >= 0) o.push(0x22, i); o.push(0x0B, 0x1A); return; }
      if (k === 13) { const a = [chon(TY), chon(TY)], b = [chon(TY)]; for (const t of a) bt(t, 2, nhan); o.push(0x02, ...u(tk(a, b))); const n = [b, ...nhan]; o.push(0x1A, 0x1A); khoi(b, d + 1, n); o.push(0x0B, 0x1A); return; }
    };
    const khoi = (ra, d, nhan) => { for (let n = R(4); n--;) cau(d, nhan); if (con > 0 && !R(7)) { const c = nhan.map((q, i) => q ? i : -1).filter(i => i >= 0), n = chon(c); for (const t of nhan[n]) bt(t, 2, nhan); if (n === nhan.length - 1 && R(2)) o.push(0x0F); else o.push(0x0C, n); if (R(2)) { o.push(0x41, 1, 0x1A); } return; } for (const t of ra) bt(t, 1, nhan); };
    nl(); khoi(f.r, 0, [f.r]);
    const b = [...u(loc.length - f.v.length), ...loc.slice(f.v.length).flatMap(t => [1, t]), ...o, 0x0B]; return [...u(b.length), ...b];
  }
  const ma = ham.map(than), ph = (id, d) => [id, ...u(d.length), ...d], ten = s => [s.length, ...Buffer.from(s)];
  return { b: Buffer.from([0, 0x61, 0x73, 0x6D, 1, 0, 0, 0, ...ph(1, [...u(kieu.length), ...kieu.flatMap(([v, r]) => [0x60, v.length, ...v, r.length, ...r])]), ...ph(2, [1, ...ten("m"), ...ten("ghi"), 0, 0]), ...ph(3, [nh, ...ham.flatMap(f => u(f.k))]), ...ph(4, [1, 0x70, 0, nh]), ...ph(5, [1, 0, 1]),
    ...ph(6, [4, I, 1, 0x41, ...slebB(400), 0x0B, I, 1, 0x41, 5, 0x0B, L, 1, 0x42, 0, 0x0B, D, 1, 0x44, 0, 0, 0, 0, 0, 0, 0, 0, 0x0B]), ...ph(7, [nh + 1, ...ten("mem"), 2, 0, ...ham.flatMap((_, i) => [...ten("h" + i), 0, i + 1])]), ...ph(9, [1, 0, 0x41, 0, 0x0B, nh, ...ham.map((_, i) => i + 1)]), ...ph(10, [nh, ...ma.flat()]), ...ph(11, [1, 0, 0x41, 0, 0x0B, 64, ...Array.from({ length: 64 }, () => R(256))])]), ham };
}
module.exports = { dungJs, sinhMoDun };
