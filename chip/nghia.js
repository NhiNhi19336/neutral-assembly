// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Kiểm nghĩa bằng chạy thật: mỗi dạng lệnh (số nguyên, số thực, nạp/ghi bộ nhớ, rẽ nhánh, ngăn xếp) được chạy trên chip với
// nhiều bộ số biên, rồi so kết quả (thanh ghi, cờ, thanh ghi số thực) với cách tính riêng viết bằng JavaScript ở tệp này.
// Bài so byte (kiem.js) chỉ chứng minh mã máy khớp trình hợp ngữ chuẩn; tệp này kiểm thêm rằng số @ làm đúng việc tài liệu nói
// (toán hạng nào là đích, 32 bit có xóa nửa cao không, cờ ra sao, số thực làm tròn thế nào).
// Run-time semantic check: each integer/float form runs on the chip with edge inputs; results are compared with an independent
// JavaScript model in this file.
//
//   node chip/nghia.js x86-64        (chạy thẳng, cần Linux x86-64)
//   node chip/nghia.js arm64 [qemu]  (chạy trong bộ giả lập tools/gia-lap-arm64.js, hoặc qemu-aarch64 nếu ghi qemu)
"use strict";
const { CHIP, ghep, elf } = require("./ghep.js");

const M64 = (1n << 64n) - 1n, u64 = v => BigInt.asUintN(64, BigInt(v)), s64 = v => BigInt.asIntN(64, BigInt(v));
const mk = w => (1n << BigInt(w)) - 1n;
const f64b = x => { const d = new DataView(new ArrayBuffer(8)); d.setFloat64(0, x, true); return d.getBigUint64(0, true); };
const bf64 = b => { const d = new DataView(new ArrayBuffer(8)); d.setBigUint64(0, u64(b), true); return d.getFloat64(0, true); };
const f32b = x => { const d = new DataView(new ArrayBuffer(4)); d.setFloat32(0, x, true); return BigInt(d.getUint32(0, true)); };
const bf32 = b => { const d = new DataView(new ArrayBuffer(4)); d.setUint32(0, Number(BigInt(b) & 0xffffffffn), true); return d.getFloat32(0, true); };
const parity8 = v => { let p = 1; for (let i = 0; i < 8; i++) if ((v >> BigInt(i)) & 1n) p ^= 1; return p; };
const rne = x => { const f = Math.floor(x), d = x - f; return d > 0.5 || (d === 0.5 && f % 2 !== 0) ? f + 1 : f; };   // làm tròn gần nhất, hòa về chẵn

// ---------------------------------------------------------------- x86-64 --------------------------------------------------------
// Trạng thái: rax rcx rdx, cờ (CF PF ZF SF OF), xmm0 xmm1 (64 bit thấp). Mỗi ca: đặt rax=A, rcx=B, rdx=C, xmm0=A, xmm1=B,
// đặt CF (clc/stc), có thể "cmp rax, rcx" trước (cho setcc/cmov), chạy một lệnh, ghi rax rcx rdx cờ xmm0.
const sx = (v, n) => BigInt.asUintN(64, BigInt.asIntN(n, v));          // mở rộng dấu n bit lên 64 bit
const XF = { CF: 1n, PF: 4n, ZF: 0x40n, SF: 0x80n, OF: 0x800n }, XMASK = 0x8c5n;
const xCond = (c, f) => {
  const b = k => (f & XF[k]) !== 0n, t = [b("OF"), b("CF"), b("ZF"), b("CF") || b("ZF"), b("SF"), b("PF"), b("SF") !== b("OF"), b("ZF") || b("SF") !== b("OF")][c >> 1];
  return c & 1 ? !t : t;
};
// Cờ của phép cộng/trừ rộng w bit (kết quả r đã cắt), a, b, cin.
function xFlags(w, a, b, r, sub, cf) {
  const top = 1n << BigInt(w - 1);
  let f = 0n;
  if (cf) f |= XF.CF;
  if (r === 0n) f |= XF.ZF;
  if (r & top) f |= XF.SF;
  if (parity8(r & 0xffn)) f |= XF.PF;
  const of = sub ? ((a ^ b) & (a ^ r) & top) : (~(a ^ b) & (a ^ r) & top);
  if (of) f |= XF.OF;
  return f;
}
const xLogic = (w, r) => (r === 0n ? XF.ZF : 0n) | (r & (1n << BigInt(w - 1)) ? XF.SF : 0n) | (parity8(r & 0xffn) ? XF.PF : 0n);

// Trả { s (trạng thái mới), fm (mặt nạ cờ đem so; 0 = không so cờ) } hoặc null nếu dạng không thuộc bài này.
function x86Ref(e, s, imm) {
  const w = e.w32 ? 32 : e.w16 ? 16 : 64, m = mk(w), o = { ...s };
  const gop = (cu, v) => e.w16 ? (cu & ~m) | (v & m) : v;                // 16 bit: 48 bit cao giữ nguyên
  const A = s.rax & m, B = s.rcx & m, put = v => { o.rax = gop(s.rax, e.w32 ? v & m : v & M64); };
  const alu = (t, a, b) => {
    const cin = s.f & XF.CF ? 1n : 0n;
    switch (t) {
      case "add": { const r = (a + b) & m; return [r, xFlags(w, a, b, r, false, a + b > m)]; }
      case "adc": { const r = (a + b + cin) & m; return [r, xFlags(w, a, b, r, false, a + b + cin > m)]; }
      case "sub": case "cmp": { const r = (a - b) & m; return [r, xFlags(w, a, b, r, true, a < b)]; }
      case "sbb": { const r = (a - b - cin) & m; return [r, xFlags(w, a, b, r, true, a < b + cin)]; }
      case "and": case "test": { const r = a & b; return [r, xLogic(w, r)]; }
      case "or": { const r = a | b; return [r, xLogic(w, r)]; }
      case "xor": { const r = a ^ b; return [r, xLogic(w, r)]; }
    }
  };
  const ALU = ["add", "adc", "sub", "cmp", "sbb", "and", "test", "or", "xor"];
  if (ALU.includes(e.ten) && ["rm_r", "r_rm", "rm_i32", "rm_i8"].includes(e.kieu)) {
    const b = e.kieu === "rm_i32" || e.kieu === "rm_i8" ? sx(u64(imm), e.kieu === "rm_i8" ? 8 : 32) & m : B;
    const [r, f] = alu(e.ten, A, b);
    if (e.ten !== "cmp" && e.ten !== "test") put(r);
    o.f = f; return { s: o, fm: XMASK };
  }
  if (e.ten === "mov" && (e.kieu === "rm_r" || e.kieu === "r_rm")) { put(B); return { s: o, fm: 0n }; }
  if (e.ten === "mov" && e.kieu === "rm_i32") { put(sx(u64(imm), 32)); return { s: o, fm: 0n }; }
  if (e.ten === "xchg") { o.rcx = gop(s.rcx, A); put(B); return { s: o, fm: 0n }; }
  if (e.ten === "popcnt") { put(BigInt(B.toString(2).replace(/0/g, "").length)); o.f = B ? 0n : XF.ZF; return { s: o, fm: XMASK }; }
  if (e.ten === "bsf" || e.ten === "bsr") {                               // nguồn 0: chỉ ZF có nghĩa, ca thử đặt lại đích sau lệnh
    const b = B.toString(2); put(B ? BigInt(e.ten === "bsr" ? b.length - 1 : b.length - 1 - b.lastIndexOf("1")) : 7n); o.f = B ? 0n : XF.ZF; return { s: o, fm: XF.ZF };
  }
  if (e.ten === "btc") { const k = 1n << (BigInt(imm) & 63n); put(A ^ k); o.f = A & k ? XF.CF : 0n; return { s: o, fm: XF.CF }; }
  if (e.kieu === "r_i32" || e.kieu === "r_i64") { put(u64(imm)); return { s: o, fm: 0n }; }
  if (e.ten === "lea") { put((s.rcx + s.rdx * 4n + 8n) & M64); return { s: o, fm: 0n }; }
  if (e.ten === "imul" && (e.kieu === "r_rm" || e.kieu === "r_rm_i32" || e.kieu === "r_rm_i8")) {
    const b = e.kieu === "r_rm" ? B : sx(u64(imm), e.kieu === "r_rm_i8" ? 8 : 32) & m;                       // imul r, rm, imm: đích = rm * imm (rm là rcx)
    const p = BigInt.asIntN(w, e.kieu === "r_rm" ? A : B) * BigInt.asIntN(w, b), r = BigInt.asUintN(w, p);
    put(r); o.f = BigInt.asIntN(w, r) !== p ? XF.CF | XF.OF : 0n; return { s: o, fm: XF.CF | XF.OF };
  }
  if (e.kieu === "rm" && ["mul", "imul"].includes(e.ten)) {            // toán hạng rcx; rdx:rax = rax * rcx
    const p = e.ten === "mul" ? A * B : BigInt.asIntN(w, A) * BigInt.asIntN(w, B), lo = BigInt.asUintN(w, p), hi = BigInt.asUintN(w, p >> BigInt(w));
    o.rax = gop(s.rax, lo); o.rdx = gop(s.rdx, hi);
    const ov = e.ten === "mul" ? hi !== 0n : BigInt.asIntN(w, lo) !== p;
    o.f = ov ? XF.CF | XF.OF : 0n; return { s: o, fm: XF.CF | XF.OF };
  }
  if (e.kieu === "rm" && ["div", "idiv"].includes(e.ten)) {
    const D = s.rdx & m;
    if (e.ten === "div") { const n = (D << BigInt(w)) | A; o.rax = n / B; o.rdx = n % B; }
    else { const n = BigInt.asIntN(2 * w, (D << BigInt(w)) | A), d = BigInt.asIntN(w, B), q = n / d; o.rax = BigInt.asUintN(w, q); o.rdx = BigInt.asUintN(w, n - q * d); }
    o.rax = gop(s.rax, o.rax); o.rdx = gop(s.rdx, o.rdx);
    return { s: o, fm: 0n };
  }
  if (e.kieu === "rm" && ["not", "neg", "inc", "dec"].includes(e.ten)) {
    if (e.ten === "not") { put(~A & m); return { s: o, fm: 0n }; }
    if (e.ten === "neg") { const r = (0n - A) & m; put(r); o.f = xFlags(w, 0n, A, r, true, A !== 0n); return { s: o, fm: XMASK }; }
    const r = (e.ten === "inc" ? A + 1n : A - 1n) & m; put(r);
    o.f = (xFlags(w, A, 1n, r, e.ten === "dec", false) & ~XF.CF) | (s.f & XF.CF); return { s: o, fm: XMASK };
  }
  if (e.kieu === "rm_sh" || e.kieu === "rm_cl") {
    const n = (e.kieu === "rm_sh" ? BigInt(imm) : s.rcx) & (w === 64 ? 63n : 31n), q = n % BigInt(w);   // CPU lấy 5 bit cả ở dạng 16 bit
    let r;
    switch (e.ten) {
      case "shl": r = (A << n) & m; break;
      case "shr": r = A >> n; break;
      case "sar": r = BigInt.asUintN(w, BigInt.asIntN(w, A) >> n); break;
      case "rol": r = q ? ((A << q) | (A >> (BigInt(w) - q))) & m : A; break;
      case "ror": r = q ? ((A >> q) | (A << (BigInt(w) - q))) & m : A; break;
      default: return null;
    }
    put(r); return { s: o, fm: 0n };                                    // cờ của phép dịch không so (phụ thuộc số bit dịch)
  }
  if (e.kieu === "r_rmx") {
    const v = e.w === 8 ? s.rcx & 0xffn : e.w === 16 ? s.rcx & 0xffffn : s.rcx & 0xffffffffn;
    const r = e.ten === "movzx" ? v : sx(v, e.w);
    put(r); return { s: o, fm: 0n };
  }
  if (e.ten === "cqo") { o.rdx = s.rax >> 63n ? M64 : 0n; return { s: o, fm: 0n }; }
  if (e.ten === "cdq") { o.rdx = s.rax & 0x80000000n ? 0xffffffffn : 0n; return { s: o, fm: 0n }; }
  if (e.ten === "cwd") { o.rdx = gop(s.rdx, s.rax & 0x8000n ? 0xffffn : 0n); return { s: o, fm: 0n }; }
  if (e.ten.startsWith("cmov")) {                                        // sau "cmp rax, rcx"
    const t = xCond(x86CC(e.ten.slice(4)), s.f);
    put(t ? B : A); return { s: o, fm: 0n };
  }
  if (e.kieu === "rm8" && e.ten.startsWith("set")) { o.rax = (s.rax & ~0xffn) | (xCond(x86CC(e.ten.slice(3)), s.f) ? 1n : 0n); return { s: o, fm: 0n }; }
  if (e.kieu === "rm8_r8" && e.ten === "mov") { o.rax = (s.rax & ~0xffn) | (s.rcx & 0xffn); return { s: o, fm: 0n }; }
  if ((e.kieu === "rm8_r8" && e.ten === "cmp") || (e.kieu === "rm8_i8" && e.ten === "cmp")) {
    const a = s.rax & 0xffn, b = e.kieu === "rm8_r8" ? s.rcx & 0xffn : u64(imm) & 0xffn, r = (a - b) & 0xffn;
    o.f = xFlags(8, a, b, r, true, a < b); return { s: o, fm: XMASK };
  }
  if (["and", "or", "test"].includes(e.ten)) {                            // byte
    const a = s.rax & 0xffn, b = e.kieu === "rm8_r8" ? s.rcx & 0xffn : u64(imm) & 0xffn, r = e.ten === "or" ? a | b : a & b;
    if (e.ten !== "test") o.rax = (s.rax & ~0xffn) | r;
    o.f = xLogic(8, r); return { s: o, fm: XMASK };
  }
  return x86Sse(e, s, o, imm);
}
const tron = (x, k) => { const r = [rne, Math.floor, Math.ceil, Math.trunc][k & 3](x); return r === 0 && (x < 0 || Object.is(x, -0)) ? -0 : r; };   // 0 gần nhất, 1 xuống, 2 lên, 3 cắt
const x86CC = c => CHIP["x86-64"].CC.indexOf(c);

function x86Sse(e, s, o, imm) {
  const d0 = bf64(s.x0), d1 = bf64(s.x1), f0 = bf32(s.x0), f1 = bf32(s.x1), hi0 = s.x0 & 0xffffffff00000000n;
  const setD = x => { o.x0 = f64b(x); }, setF = x => { o.x0 = hi0 | f32b(x); };
  const cmpFlags = (a, b) => (Number.isNaN(a) || Number.isNaN(b)) ? XF.ZF | XF.PF | XF.CF : a < b ? XF.CF : a === b ? XF.ZF : 0n;
  const minmax = (a, b, isMin) => (isMin ? a < b : a > b) ? a : b;          // NaN, hoặc hai số 0: lấy toán hạng nguồn (b)
  const cvtt = (x, w) => { const lim = 2 ** (w - 1); return Number.isNaN(x) || x >= lim || x < -lim ? 1n << BigInt(w - 1) : BigInt(Math.trunc(x)); };
  switch (e.ten) {
    case "movsd": o.x0 = (s.x1) ; return { s: o, fm: 0n };              // dạng thanh ghi: 64 bit thấp lấy từ xmm1
    case "movss": o.x0 = hi0 | (s.x1 & 0xffffffffn); return { s: o, fm: 0n };
    case "addsd": setD(d0 + d1); break; case "subsd": setD(d0 - d1); break; case "mulsd": setD(d0 * d1); break; case "divsd": setD(d0 / d1); break;
    case "sqrtsd": setD(Math.sqrt(d1)); break;
    case "minsd": setD(minmax(d0, d1, true)); if (d0 === 0 && d1 === 0) o.x0 = s.x1; break;
    case "maxsd": setD(minmax(d0, d1, false)); if (d0 === 0 && d1 === 0) o.x0 = s.x1; break;
    case "addss": setF(Math.fround(f0 + f1)); break; case "subss": setF(Math.fround(f0 - f1)); break;
    case "mulss": setF(Math.fround(f0 * f1)); break; case "divss": setF(Math.fround(f0 / f1)); break;
    case "sqrtss": setF(Math.fround(Math.sqrt(f1))); break;
    case "minss": setF(minmax(f0, f1, true)); if (f0 === 0 && f1 === 0) o.x0 = hi0 | (s.x1 & 0xffffffffn); break;
    case "maxss": setF(minmax(f0, f1, false)); if (f0 === 0 && f1 === 0) o.x0 = hi0 | (s.x1 & 0xffffffffn); break;
    case "cvtsd2ss": setF(Math.fround(d1)); break;
    case "cvtss2sd": setD(f1); break;
    case "cvtsi2sdq": setD(Number(s64(s.rcx))); break;
    case "cvtsi2ssq": setF(Math.fround(Number(s64(s.rcx)))); break;
    case "cvtsi2sdl": setD(Number(BigInt.asIntN(32, s.rcx))); break;
    case "cvtsi2ssl": setF(Math.fround(Number(BigInt.asIntN(32, s.rcx)))); break;
    case "roundsd": setD(tron(d1, imm)); break;
    case "roundss": setF(tron(f1, imm)); break;
    case "cvttsd2si": o.rax = BigInt.asUintN(e.w32 ? 32 : 64, cvtt(d1, e.w32 ? 32 : 64)); break;
    case "cvtsd2si": o.rax = u64(cvtt(rne(d1), 64)); break;
    case "cvttss2si": o.rax = BigInt.asUintN(e.w32 ? 32 : 64, cvtt(f1, e.w32 ? 32 : 64)); break;
    case "ucomisd": case "comisd": o.f = cmpFlags(d0, d1); return { s: o, fm: XMASK };
    case "ucomiss": case "comiss": o.f = cmpFlags(f0, f1); return { s: o, fm: XMASK };
    case "xorpd": case "xorps": o.x0 = s.x0 ^ s.x1; break;
    case "andpd": case "andps": o.x0 = s.x0 & s.x1; break;
    case "orpd": case "orps": o.x0 = s.x0 | s.x1; break;
    case "movaps": o.x0 = s.x1; break;
    case "movd": if (e.kieu === "x_r") o.x0 = s.rcx & 0xffffffffn; else o.rax = s.x1 & 0xffffffffn; break;
    case "movq": if (e.kieu === "x_r") o.x0 = s.rcx; else o.rax = s.x1; break;
    default: return null;
  }
  return { s: o, fm: 0n };
}

// Ca thử cho một dạng: dòng lệnh @ (toán hạng theo quy ước ở trên) và các bộ số vào [A, B, C, cf, imm].
const NX = ["0", "1", "0x7f", "0x80", "0xff", "0x7fffffff", "0x80000000", "0xffffffff", "0x100000000", "0x7fffffffffffffff",
  "0x8000000000000000", "0xffffffffffffffff", "0x123456789abcdef0", "0xfedcba9876543210"].map(BigInt);
const FD = [0, -0, 1, -1.5, 0.1, 2.5, 3.5, -2.5, 1e300, -1e-300, 123456789.75, Infinity, -Infinity, NaN, 9.2e18, -9.3e18].map(f64b);
const FS = [0, -0, 1, -1.5, 0.1, 2.5, 3.5, -2.5, 3e38, -1e-30, 12345.75, Infinity, NaN, 9.3e18].map(x => 0x4142434400000000n | f32b(x));
function x86Ca(e) {
  const op = s => `${e.so} ${s}`;
  const intPairs = () => { const o = []; for (let i = 0; i < NX.length; i++) for (const j of [i, (i + 3) % NX.length, (i + 7) % NX.length]) o.push([NX[i], NX[j]]); return o; };
  const fl = (A, B, C = 0x5555n) => [0, 1].map(cf => ({ A, B, C, cf }));
  const ca = [];
  if (e.day) return x86CaDay(e);
  switch (e.kieu) {
    case "rm_r": case "r_rm": if (e.ten === "lea") return null;
      if (e.ten.startsWith("cmov")) { for (const [A, B] of intPairs()) ca.push({ line: op("0 1"), A, B, C: 0n, cf: 0, cmp: true }); break; }
      for (const [A, B] of intPairs()) for (const x of fl(A, B)) ca.push({ line: op("0 1") + (/^bs/.test(e.ten) && !(B & mk(e.w32 ? 32 : 64)) ? "\n@184 0 7" : ""), ...x }); break;
    case "rm_i32": case "rm_i8": { const ims = e.kieu === "rm_i8" ? [0, 1, -1, 127, -128] : e.w16 ? [0, 1, -1, 32767, -32768, 0x1234] : [0, 1, -1, 2147483647, -2147483648, 0x12345678];
      for (const A of NX) for (const im of ims) for (const x of fl(A, 0x77n)) ca.push({ line: op(`0 ${im}`), ...x, imm: im }); break; }
    case "r_i32": case "r_i64": for (const im of e.w16 ? [0, 1, -1, 32767, 65535] : e.kieu === "r_i32" ? [0, 1, -1, 2147483647, 4294967295] : ["0", "18446744073709551615", "1311768467463790320"])
      ca.push({ line: op(`0 ${im}`), A: 0xaaaaaaaaaaaaaaaan, B: 0n, C: 0n, cf: 0, imm: im }); break;
    case "r_m": ca.push({ line: op("0 [1+2*4+8]"), A: 0n, B: 0x1000n, C: 0x20n, cf: 0 }, { line: op("0 [1+2*4+8]"), A: 1n, B: M64 - 3n, C: 0x7fffffffn, cf: 0 }); break;
    case "r_rm_i32": case "r_rm_i8": for (const A of NX) for (const B of [1n, 0xffffffffn, M64, 0x40000000n])
      for (const im of e.kieu === "r_rm_i8" ? [3, -128, 127] : e.w16 ? [300, -1, 32767] : [65536, -1, 2147483647]) ca.push({ line: op(`0 1 ${im}`), A, B, C: 0n, cf: 0, imm: im }); break;
    case "rm": if (["mul", "imul"].includes(e.ten)) { for (const [A, B] of intPairs()) ca.push({ line: op("1"), A, B, C: 0n, cf: 0 }); break; }
      if (["div", "idiv"].includes(e.ten)) {                      // chỉ các ca không bẫy: thương vừa, số chia khác 0
        const w = e.w32 ? 32 : e.w16 ? 16 : 64, m = mk(w);
        for (const [A, B, C] of [[100n, 7n, 0n], [m, 3n, 0n], [5n, m, 0n], [0x123n, 0x10n, 0xfn], [m - 9n, m - 1n, m], [0n, 1n, 0n], [42n, m, m]]) {
          const ok = e.ten === "div" ? ((C << BigInt(w)) | A) / B <= m
            : (() => { const n = BigInt.asIntN(2 * w, (C << BigInt(w)) | A), d = BigInt.asIntN(w, B), q = n / d; return d !== 0n && q === BigInt.asIntN(w, BigInt.asUintN(w, q)); })();
          if (ok) ca.push({ line: op("1"), A, B, C, cf: 0 });
        }
        break;
      }
      for (const A of NX) for (const cf of [0, 1]) ca.push({ line: op("0"), A, B: 0n, C: 0n, cf }); break;
    case "rm_sh": for (const A of NX) for (const n of [0, 1, 4, 31, 32, 63]) ca.push({ line: op(`0 ${n}`), A, B: 0n, C: 0n, cf: 0, imm: n }); break;
    case "rm_cl": for (const A of NX) for (const n of [0n, 1n, 5n, 31n, 32n, 63n, 64n, 0x1234567891n]) ca.push({ line: op("0"), A, B: n, C: 0n, cf: 0 }); break;
    case "r_rmx": for (const B of NX) ca.push({ line: op("0 1"), A: M64, B, C: 0n, cf: 0 }); break;
    case "khong": if (!["cqo", "cdq", "cwd"].includes(e.ten)) return x86CaKhac(e, op, intPairs);
      for (const A of NX) ca.push({ line: e.so, A, B: 0n, C: 0x1111n, cf: 0 }); break;
    case "rm8": for (const [A, B] of intPairs()) ca.push({ line: op("0"), A, B, C: 0n, cf: 0, cmp: true }); break;
    case "rm8_r8": for (const [A, B] of intPairs()) ca.push({ line: op("0 1"), A, B, C: 0n, cf: 0 }); break;
    case "rm8_i8": for (const A of NX) for (const im of [0, 1, -1, 127, -128]) ca.push({ line: op(`0 ${im}`), A, B: 0n, C: 0n, cf: 0, imm: im }); break;
    case "x_xm": case "xm_x": { const P = /ss$|ps$/.test(e.ten) || e.ten === "cvtss2sd" ? FS : FD;
      for (let i = 0; i < P.length; i++) for (const j of [i, (i + 1) % P.length, (i + 5) % P.length, (i + 11) % P.length]) ca.push({ line: op("0 1"), A: P[i], B: P[j], C: 0n, cf: 0 }); break; }
    case "x_xm_i8": for (const B of e.ten === "roundss" ? FS : FD) for (const im of [0, 1, 2, 3, 8, 9, 10, 11]) ca.push({ line: op(`0 1 ${im}`), A: FD[4], B, C: 0n, cf: 0, imm: im }); break;
    case "x_rm": for (const B of [0n, 1n, M64, 0x7fffffffn, 1n << 52n, (1n << 53n) - 1n, u64(-123456789n), 1n << 62n]) ca.push({ line: op("0 1"), A: FD[3], B, C: 0n, cf: 0 }); break;
    case "r_xm": for (const B of e.ten === "cvttss2si" ? FS : FD) ca.push({ line: op("0 1"), A: 0x5an, B, C: 0n, cf: 0 }); break;
    case "x_r": case "r_x": for (const B of NX) ca.push({ line: op("0 1"), A: FD[4], B, C: 0n, cf: 0 }); break;
    case "rel32": case "rm_n": case "p_i32": case "p_i8": case "r_cong": case "m_i8": return x86CaKhac(e, op, intPairs);
    default: return null;
  }
  return ca;
}

// SSE2 128 bit: đích xmm0 = (A thấp, C cao), nguồn xmm1 = (B thấp, A cao), qua thanh ghi và qua ô nhớ căn 16 byte (r9). Nửa cao của
// kết quả chuyển sang rax. Số thực: bỏ ca ra NaN (dạng vô hướng đã so NaN). / Packed: low half in xmm0, high half moved to rax.
const lan = (v, w) => Array.from({ length: 64 / w }, (_, i) => (v >> BigInt(i * w)) & mk(w));
const DAY_TINH = { add: (a, b) => a + b, sub: (a, b) => a - b, mull: (a, b) => a * b, cmpeq: (a, b) => a === b ? -1n : 0n };
function daySo(ten, d, s) {                                                 // một nửa 64 bit: d đích, s nguồn
  const logic = { pand: d & s, pandn: ~d & s & M64, por: d | s, pxor: d ^ s, pmuludq: (d & mk(32)) * (s & mk(32)) };
  if (ten in logic) return logic[ten];
  const f = /^(add|sub|mul|div|sqrt)p([sd])$/.exec(ten);
  const w = f ? (f[2] === "d" ? 64 : 32) : { b: 8, w: 16, d: 32, q: 64 }[ten.at(-1)], S = lan(s, w);
  return lan(d, w).reduce((r, a, i) => {
    const b = S[i]; let v;
    if (f) {
      const [doc, ghi] = w === 64 ? [bf64, f64b] : [bf32, x => f32b(Math.fround(x))], x = doc(a), y = doc(b);
      const k = { add: x + y, sub: x - y, mul: x * y, div: x / y, sqrt: Math.sqrt(y) }[f[1]];
      if (Number.isNaN(k)) r = null; else v = ghi(k);
    } else v = ten.startsWith("pcmpgt") ? (BigInt.asIntN(w, a) > BigInt.asIntN(w, b) ? -1n : 0n) : DAY_TINH[ten.slice(1, -1)](a, b);
    return r === null ? null : r | BigInt.asUintN(w, v) << BigInt(i * w);
  }, 0n);
}
function x86CaDay(e) {
  const ca = [], thuc = /p[sd]$/.test(e.ten), F = e.ten.endsWith("s") ? FS.map((v, i) => (v & mk(32)) | (FS[(i + 2) % FS.length] & mk(32)) << 32n) : FD, P = thuc ? F : NX;
  const dau = "@102:15:110 2 2\n@102:15:108 0 2\n@102:15:110 3 0\n@102:15:108 1 3\n@137 9 4\n@131:5 9 64\n@131:4 9 -16", cuoi = "@243:15:111 2 0\n@102:15:109 2 2\n@102:15:126 0 2";
  P.forEach((A, i) => [i, (i + 3) % P.length, (i + 7) % P.length].forEach(j => {
    const B = P[j], C = P[(i + j + 1) % P.length], [d, s] = [[A, C], [B, A]];
    const kq = e.ten.startsWith("movdq") ? s : e.ten === "punpcklqdq" ? [d[0], s[0]] : e.ten === "punpckhqdq" ? [d[1], s[1]] : [daySo(e.ten, d[0], s[0]), daySo(e.ten, d[1], s[1])];
    if (kq.includes(null)) return;
    const o = e.kieu === "xm_x" ? `${e.so} [9+0] 1\n@243:15:111 0 [9+0]` : `@243:15:127 [9+0] 1\n${e.so} 0 [9+0]`;
    for (const giua of [`${e.so} 0 1`, o]) ca.push({ line: [dau, giua, cuoi].join("\n"), A, B, C, cf: 0, ref: q => ({ ...q, x0: kq[0], rax: kq[1] }) });
  }));
  return ca;
}

// Dạng điều khiển và ngăn xếp: chạy vài dòng quanh lệnh, kết quả mong đợi tính bằng ref(s).
let soNhan = 0;
const nhanMoi = () => `nghia_${soNhan++}`;                                     // [15-16]: ô nháp 16 byte ngay trước vùng kết quả
function x86CaKhac(e, op, intPairs) {
  const ca = [];
  switch (e.kieu) {
    case "rel32": if (e.ten === "call") { const t = nhanMoi(), u = nhanMoi();            // call t; jmp u; t: mov rax, 9; ret; u:
        ca.push({ line: [`@232 ${t}`, `@233 ${u}`, `@0:1 ${t}`, "@184 0 9", "@195", `@0:1 ${u}`].join("\n"), A: 5n, B: 6n, C: 7n, cf: 0, ref: s => ({ ...s, rax: 9n }) }); break; }
      for (const [A, B] of intPairs()) { const t = nhanMoi();                              // nhảy qua "mov rax, 7" nếu điều kiện đúng
        const di = e.ten === "jmp" ? () => true : f => xCond(x86CC(e.ten.slice(1)), f);
        ca.push({ line: [`${e.so} ${t}`, "@184 0 7", `@0:1 ${t}`].join("\n"), A, B, C: 0n, cf: 0, cmp: true, fm: XMASK, ref: s => ({ ...s, rax: di(s.f) ? s.rax : 7n }) }); }
      break;
    case "rm_n": { const t = nhanMoi(), u = nhanMoi();                                     // gián tiếp qua r9
      if (e.ten === "call") ca.push({ line: [`@184 9 ${t}`, "@255:2 9", `@233 ${u}`, `@0:1 ${t}`, "@184 0 9", "@195", `@0:1 ${u}`].join("\n"), A: 5n, B: 6n, C: 7n, cf: 0, ref: s => ({ ...s, rax: 9n }) });
      else ca.push({ line: [`@184 9 ${u}`, "@255:4 9", "@184 0 7", `@0:1 ${u}`].join("\n"), A: 5n, B: 6n, C: 7n, cf: 0, ref: s => ({ ...s }) });
      break; }
    case "p_i32": case "p_i8": for (const im of e.kieu === "p_i8" ? [0, 1, -1, 127, -128] : [0, -1, 2147483647, -2147483648, 0x12345678])
      ca.push({ line: `${op(im)}\n@88 0`, A: 0x5an, B: 0n, C: 0n, cf: 0, ref: s => ({ ...s, rax: sx(u64(im), e.kieu === "p_i8" ? 8 : 32) }) }); break;
    case "r_cong": if (e.ten === "push") for (const B of NX) ca.push({ line: "@80 1\n@88 0", A: 0x5an, B, C: 0n, cf: 0, ref: s => ({ ...s, rax: s.rcx }) }); break;
    case "m_i8": for (const im of [0, 1, -1, 127, -128]) {                                  // ghi 1 byte vào ô nháp rồi đọc lại bằng movzx
      ca.push({ line: `@137 [15-16] 1\n${op(`[15-16] ${im}`)}\n@15:182 0 [15-16]\n@139 2 [15-16]`, A: 0x5an, B: M64, C: 0n, cf: 0,
        ref: s => ({ ...s, rax: u64(im) & 0xffn, rdx: (M64 & ~0xffn) | (u64(im) & 0xffn) }) }); } break;
    case "khong": if (e.ten === "nop") ca.push({ line: e.so, A: 1n, B: 2n, C: 3n, cf: 1, fm: XF.CF, ref: s => ({ ...s }) });          // chỉ CF được đặt trước (stc), cờ khác còn từ ca trước
      if (e.ten === "leave") for (const B of NX.slice(0, 4)) ca.push({ line: "@80 1\n@137 5 4\n@201\n@137 0 5", A: 0x5an, B, C: 0n, cf: 0, ref: s => ({ ...s, rax: s.rcx }) });
      if (/^rep/.test(e.ten)) {                                                              // rcx phần tử, từ ô nháp [15-16] sang [15-8] (std thì lùi)
        const q = e.ten.endsWith("q"), dat = "@80 7\n@137 [15-16] 1\n@137 [15-8] 2\n@141 6 [15-16]\n@141 7 [15-8]", lay = "@139 0 [15-8]\n@88 7";
        for (const B of NX) for (const n of q ? [0, 1] : [0, 3, 8]) ca.push({ line: [dat, `@184 1 ${n}`, "@184 0 90", e.so, lay].join("\n"), A: 0n, B, C: 0x1122334455667788n, cf: 0,
          ref: s => { const k = mk(q ? 64 * n : 8 * n), v = e.ten.includes("movs") ? s.rcx : q ? 90n : 0x5a5a5a5a5a5a5a5an; return { ...s, rcx: 0n, rax: (v & k) | (s.rdx & ~k & M64) }; } });
      }
      if (e.ten === "cld" || e.ten === "std") for (const B of NX.slice(0, 4))                // hướng đi thấy qua rdi sau rep stosb 3 byte
        ca.push({ line: `@80 7\n@${e.ten === "cld" ? 253 : 252}\n${e.so}\n@141 7 [15-8]\n@184 1 3\n@243:170\n@252\n@141 0 [15-8]\n@256:41 7 0\n@99 0 7\n@88 7`, A: 0n, B, C: 0n, cf: 0, ref: s => ({ ...s, rcx: 0n, rax: e.ten === "cld" ? 3n : M64 - 2n }) });
      return ca.length ? ca : null;
    default: return null;
  }
  return ca;
}

// Dựng chương trình x86-64: r15 = vùng kết quả; mỗi ca ghi 5 ô 8 byte: rax, rcx, rdx, cờ, xmm0 (64 bit thấp).
function x86Prog(cases) {
  const L = ["@184 15 kq"];
  cases.forEach((c, k) => {
    L.push(`@184 0 ${u64(c.A)}`, `@184 1 ${u64(c.B)}`, `@184 2 ${u64(c.C)}`, "@102:15:110 0 0", "@102:15:110 1 1", `@0:2 ${c.cf ? 249 : 248}`);
    if (c.cmp) L.push("@57 0 1");
    L.push(c.line, "@0:2 156", "@88 3", "@102:15:126 8 0");                         // pushfq; pop rbx; movq r8, xmm0
    [0, 1, 2, 3, 8].forEach((r, j) => L.push(`@137 [15+${40 * k + 8 * j}] ${r}`));
  });
  L.push("@184 6 kq", `@184 2 ${40 * cases.length}`, "@199:0 7 1", "@199:0 0 1", "@15:5", "@199:0 7 0", "@199:0 0 60", "@15:5", `@0:2 ${Array(16).fill(0).join(" ")}`, "@0:1 kq", `@0:2 ${Array(Math.max(1, 40 * cases.length)).fill(0).join(" ")}`);
  return L.join("\n");
}

// ---------------------------------------------------------------- ARM64 ---------------------------------------------------------
// Trạng thái: x0 x1 x2, cờ NZCV, d0 (64 bit). Mỗi ca: x0=A, x1=B, x2=C, d0=A, d1=B (fmov), có thể "cmp x0, x1" hoặc "fcmp d0, d1"
// trước, chạy một lệnh, ghi x0 x1 x2, N Z C V (bằng csinc, mỗi cờ một ô) và d0.
const aCond = (c, f) => {
  const N = !!(f & 8), Z = !!(f & 4), C = !!(f & 2), V = !!(f & 1);
  const t = [Z, C, N, V, C && !Z, N === V, N === V && !Z, true][c >> 1];
  return c === 15 ? true : c & 1 ? !t : t;
};
const aSubFlags = (w, a, b, cin) => {                                    // a + ~b + cin (subs) hoặc a + b + cin (adds) tùy b truyền vào
  const m = mk(w), r = (a + b + cin) & m, top = 1n << BigInt(w - 1);
  return { r, f: (r & top ? 8 : 0) | (r === 0n ? 4 : 0) | (a + b + cin > m ? 2 : 0) | ((~(a ^ b) & (a ^ r) & top) ? 1 : 0) };
};
function armRef(e, s, imm) {
  const w = e.w32 ? 32 : 64, m = mk(w), o = { ...s }, A = s.x0 & m, B = s.x1 & m, Cc = s.x2 & m;
  const put = v => { o.x0 = v & m; };
  const shAmt = v => v & BigInt(w - 1);
  switch (e.kieu) {
    case "r3": {
      switch (e.ten) {
        case "add": put(A + B); break; case "sub": put(A - B); break;
        case "adds": { const x = aSubFlags(w, A, B, 0n); put(x.r); o.f = x.f; return { s: o, fm: 15 }; }
        case "subs": { const x = aSubFlags(w, A, ~B & m, 1n); put(x.r); o.f = x.f; return { s: o, fm: 15 }; }
        case "and": put(A & B); break; case "orr": put(A | B); break; case "eor": put(A ^ B); break;
        case "ands": { const r = A & B; put(r); o.f = (r & (1n << BigInt(w - 1)) ? 8 : 0) | (r === 0n ? 4 : 0); return { s: o, fm: 15 }; }
        case "bic": put(A & ~B); break; case "orn": put(A | ~B); break; case "eon": put(A ^ ~B); break;
        case "sdiv": { const d = BigInt.asIntN(w, B), n = BigInt.asIntN(w, A); put(d === 0n ? 0n : BigInt.asUintN(w, n / d)); break; }
        case "udiv": put(B === 0n ? 0n : A / B); break;
        case "lslv": put(A << shAmt(B)); break; case "lsrv": put(A >> shAmt(B)); break;
        case "asrv": put(BigInt.asUintN(w, BigInt.asIntN(w, A) >> shAmt(B))); break;
        case "rorv": { const n = shAmt(B); put(n ? (A >> n) | (A << (BigInt(w) - n)) : A); break; }
        case "umulh": put((A * B) >> 64n); break;
        case "smulh": put(BigInt.asUintN(64, (BigInt.asIntN(64, A) * BigInt.asIntN(64, B)) >> 64n)); break;
        default: return null;
      }
      return { s: o, fm: 0 };
    }
    case "i12": {
      const b = BigInt(imm);
      if (e.ten === "add") put(A + b); else if (e.ten === "sub") put(A - b);
      else { const x = e.ten === "adds" ? aSubFlags(w, A, b, 0n) : aSubFlags(w, A, ~b & m, 1n); put(x.r); o.f = x.f; return { s: o, fm: 15 }; }
      return { s: o, fm: 0 };
    }
    case "m16": { const [v, sh] = imm, x = BigInt(v) << BigInt(sh);
      put(e.ten === "movz" ? x : e.ten === "movn" ? ~x : (A & ~(0xffffn << BigInt(sh))) | x); return { s: o, fm: 0 }; }
    case "r4": put(e.ten === "madd" ? Cc + A * B : Cc - A * B); return { s: o, fm: 0 };
    case "sh6": { const n = BigInt(imm);
      put(e.ten === "lsl" ? A << n : e.ten === "lsr" ? A >> n : BigInt.asUintN(w, BigInt.asIntN(w, A) >> n)); return { s: o, fm: 0 }; }
    case "cs": { const t = aCond(imm, s.f);
      put(t ? A : e.ten === "csel" ? B : e.ten === "csinc" ? B + 1n : e.ten === "csinv" ? ~B : 0n - B); return { s: o, fm: 0 }; }
    case "r2": {
      if (e.ten === "clz") { let n = 0; for (let i = w - 1; i >= 0 && !((B >> BigInt(i)) & 1n); i--) n++; put(BigInt(n)); }
      else if (e.ten === "rbit") { let r = 0n; for (let i = 0; i < w; i++) if ((B >> BigInt(i)) & 1n) r |= 1n << BigInt(w - 1 - i); put(r); }
      else { let r = 0n; for (let i = 0; i < w / 8; i++) r |= ((B >> BigInt(8 * i)) & 0xffn) << BigInt(w - 8 - 8 * i); put(r); }
      return { s: o, fm: 0 };
    }
    case "fp": case "fcs": return armFp(e, s, o, imm);
  }
  return null;
}
function armFp(e, s, o, imm) {
  const d0 = bf64(s.d0), d1 = bf64(s.d1), s0 = bf32(s.d0), s1 = bf32(s.d1);
  // Ghi S thì 32 bit cao của D về 0. Số vào không có NaN, nên NaN ra chỉ do phép không hợp lệ: ARM trả NaN mặc định
  // dương (0x7ff8.../0x7fc00000), khác x86 (NaN âm), nên không lấy bit NaN của JS.
  const D = x => { o.d0 = Number.isNaN(x) ? 0x7ff8000000000000n : f64b(x); }, S = x => { o.d0 = Number.isNaN(x) ? 0x7fc00000n : f32b(x); };
  const fminmax = (a, b, isMin) => (a === 0 && b === 0) ? ((isMin ? (Object.is(a, -0) || Object.is(b, -0)) : !(Object.is(a, 0) || Object.is(b, 0))) ? -0 : 0)
    : isMin ? Math.min(a, b) : Math.max(a, b);
  const cvz = (x, w, uns) => { if (Number.isNaN(x)) return 0n; const t = Math.trunc(x), lo = uns ? 0 : -(2 ** (w - 1)), hi = uns ? 2 ** w : 2 ** (w - 1);
    return t < lo ? BigInt(lo) : t >= hi ? BigInt(hi) - 1n : BigInt(t); };
  const fcmp = (a, b) => (Number.isNaN(a) || Number.isNaN(b)) ? 3 : a < b ? 8 : a === b ? 6 : 2;
  const lop = e.lop || "ddd";
  if (e.kieu === "fcs") { o.d0 = aCond(imm, s.f) ? s.d0 : s.d1; return { s: o, fm: 0 }; }
  const dbl = lop.includes("d") && !lop.includes("s") || ["ds-", "sd-"].includes(lop);
  switch (e.ten) {
    case "fmov":
      if (lop === "dd-") o.d0 = s.d1; else if (lop === "ss-") o.d0 = s.d1 & 0xffffffffn;
      else if (lop === "dx-") o.d0 = s.x1; else if (lop === "xd-") o.x0 = s.d1;
      else if (lop === "sw-") o.d0 = s.x1 & 0xffffffffn; else if (lop === "ws-") o.x0 = s.d1 & 0xffffffffn;
      return { s: o, fm: 0 };
    case "fadd": lop[0] === "d" ? D(d0 + d1) : S(Math.fround(s0 + s1)); break;
    case "fsub": lop[0] === "d" ? D(d0 - d1) : S(Math.fround(s0 - s1)); break;
    case "fmul": lop[0] === "d" ? D(d0 * d1) : S(Math.fround(s0 * s1)); break;
    case "fdiv": lop[0] === "d" ? D(d0 / d1) : S(Math.fround(s0 / s1)); break;
    case "fsqrt": lop[0] === "d" ? D(Math.sqrt(d1)) : S(Math.fround(Math.sqrt(s1))); break;
    case "fabs": o.d0 = s.d1 & ~(1n << 63n); break;
    case "fneg": o.d0 = s.d1 ^ (1n << 63n); break;
    case "fmin": D(fminmax(d0, d1, true)); break;
    case "fmax": D(fminmax(d0, d1, false)); break;
    case "fcmp": o.f = lop === "-dd" ? fcmp(d0, d1) : fcmp(s0, s1); return { s: o, fm: 15 };
    case "scvtf": lop === "dx-" ? D(Number(s64(s.x1))) : S(Math.fround(Number(BigInt.asIntN(32, s.x1 & 0xffffffffn)))); break;
    case "ucvtf": D(Number(s.x1)); break;
    case "fcvtzs": o.x0 = lop === "xd-" ? u64(cvz(d1, 64, false)) : BigInt.asUintN(32, cvz(s1, 32, false)); break;
    case "fcvtzu": o.x0 = u64(cvz(d1, 64, true)); break;
    case "fcvt": lop === "ds-" ? D(s1) : S(Math.fround(d1)); break;
    default: return null;
  }
  void dbl;
  return { s: o, fm: 0 };
}
const AD = [0, -0, 1, -1.5, 0.1, 2.5, -2.5, 1e300, -1e-300, 123456789.75, Infinity, -Infinity, 9.2e18, -9.3e18, 4e9].map(f64b);
const AS = [0, -0, 1, -1.5, 0.1, 2.5, 3e38, -1e-30, 12345.75, Infinity, 3e9].map(f32b);
function armCa(e) {
  const op = s => `${e.so} ${s}`, ca = [];
  const pairs = () => { const o = []; for (let i = 0; i < NX.length; i++) for (const j of [i, (i + 3) % NX.length, (i + 7) % NX.length]) o.push([NX[i], NX[j]]); return o; };
  if (["o8", "o1", "o", "cap", "rr", "i9", "b26", "bc", "cb", "rn", "tb", "khong"].includes(e.kieu)) return armCaKhac(e, pairs);
  switch (e.kieu) {
    case "r3": for (const [A, B] of pairs()) { if (e.ten === "rorv" || e.ten.endsWith("v")) ca.push({ line: op("0 0 1"), A, B: B % 200n, C: 0n }); ca.push({ line: op("0 0 1"), A, B, C: 0n }); } break;
    case "i12": for (const A of NX) for (const im of [0, 1, 4095]) ca.push({ line: op(`0 0 ${im}`), A, B: 0n, C: 0n, imm: im }); break;
    case "m16": for (const A of [0n, M64, 0x123456789abcdef0n]) for (const v of [0, 1, 0xffff, 0x8000]) for (const sh of e.w32 ? [0, 16] : [0, 16, 32, 48])
      ca.push({ line: op(`0 ${v} ${sh}`), A, B: 0n, C: 0n, imm: [v, sh] }); break;
    case "r4": for (const [A, B] of pairs()) ca.push({ line: op("0 0 1 2"), A, B, C: 0x123456789n }); break;
    case "sh6": for (const A of NX) for (const n of e.w32 ? [0, 1, 5, 31] : [0, 1, 5, 31, 32, 63]) ca.push({ line: op(`0 0 ${n}`), A, B: 0n, C: 0n, imm: n }); break;
    case "cs": for (const [A, B] of pairs().slice(0, 24)) for (const c of [0, 1, 2, 3, 4, 5, 8, 9, 10, 11, 12, 13, 14]) ca.push({ line: op(`0 0 1 ${c}`), A, B, C: 0n, imm: c, cmp: "x" }); break;
    case "r2": for (const B of NX) ca.push({ line: op("0 1"), A: 0n, B, C: 0n }); break;
    case "fcs": for (let i = 0; i < AD.length; i++) for (const c of [0, 1, 4, 10, 11, 12, 13]) ca.push({ line: op(`0 0 1 ${c}`), A: AD[i], B: AD[(i + 4) % AD.length], C: 0n, imm: c, cmp: "d" }); break;
    case "fp": {
      const lop = e.lop, src = lop.includes("x") || lop.includes("w");
      if (src && (lop[0] === "d" || lop[0] === "s")) { for (const B of [...NX, 1n << 53n, u64(-123456789n)]) ca.push({ line: op("0 1"), A: AD[3], B, C: 0n }); break; }
      const P = lop === "ds-" || lop.includes("s") && lop !== "sd-" ? AS : AD;
      const n = [...lop].filter(c => c !== "-").length;
      for (let i = 0; i < P.length; i++) for (const j of [i, (i + 1) % P.length, (i + 5) % P.length]) {
        if (["fmin", "fmax"].includes(e.ten) && (Number.isNaN(bf64(P[i])) || Number.isNaN(bf64(P[j])))) continue;
        ca.push({ line: op(n === 3 ? "0 0 1" : "0 1"), A: P[i], B: P[j], C: 0n });
      }
      break;
    }
    default: return null;
  }
  return ca;
}
// Dựng chương trình ARM64: x28 = vùng kết quả, hằng nạp bằng ldr theo nhãn. Mỗi ca 8 ô: x0 x1 x2 N Z C V d0.
// Dạng nạp/ghi bộ nhớ và rẽ nhánh: chạy vài dòng quanh lệnh; x9 = x11 = ô nháp 64 byte (adr), kết quả mong đợi tính bằng ref(s).
function armCaKhac(e, pairs) {
  const ca = [], N = "@42 9 nhap\n@42 11 nhap", sx = (v, n) => BigInt.asUintN(64, BigInt.asIntN(n, v)), so = e.so;
  const them = (dong, ref, x = {}) => ca.push({ line: [N, ...dong].join("\n"), A: 0x1111n, B: 0x8899aabbccddeeffn, C: 0x0123456789abcdefn, ...x, ref });
  const moiB = (dong, ref) => { for (const B of [0x8899aabbccddeeffn, 0x7f7f7f7f7f7f7f7fn, 0n, M64]) them(dong, ref, { B }); };
  switch (so) {
    case "@22": case "@23": moiB(["@23 1 [9+8]", "@22 0 [9+8]"], s => ({ ...s, x0: s.x1 })); break;
    case "@24": case "@25": moiB(["@23 2 [9+16]", "@25 1 [9+17]", "@22 0 [9+16]", "@24 2 [9+17]"],
      s => ({ ...s, x0: (s.x2 & ~0xff00n) | ((s.x1 & 0xffn) << 8n), x2: s.x1 & 0xffn })); break;
    case "@58": case "@59": moiB(["@23 2 [9+8]", "@59 1 [9+12]", "@22 0 [9+8]", "@58 2 [9+12]"],
      s => ({ ...s, x0: (s.x2 & 0xffffffffn) | ((s.x1 & 0xffffffffn) << 32n), x2: s.x1 & 0xffffffffn })); break;
    case "@60": moiB(["@59 1 [9+4]", "@60 0 [9+4]"], s => ({ ...s, x0: sx(s.x1, 32) })); break;
    case "@61": case "@62": moiB(["@23 2 [9+8]", "@62 1 [9+10]", "@22 0 [9+8]", "@61 2 [9+10]"],
      s => ({ ...s, x0: (s.x2 & ~0xffff0000n) | ((s.x1 & 0xffffn) << 16n), x2: s.x1 & 0xffffn })); break;
    case "@63": moiB(["@62 1 [9+2]", "@63 0 [9+2]"], s => ({ ...s, x0: sx(s.x1, 16) })); break;
    case "@64": moiB(["@25 1 [9+3]", "@64 0 [9+3]"], s => ({ ...s, x0: sx(s.x1, 8) })); break;
    case "@26": case "@27": moiB(["@26 1 2 [9+16]", "@27 2 0 [9+16]"], s => ({ ...s, x0: s.x2, x2: s.x1 })); break;
    case "@28": moiB(["@28 1 2 [9+16]", "@27 0 2 [9]", "@2 1 9 11"], s => ({ ...s, x0: s.x1, x1: 16n, x2: s.x2 })); break;
    case "@29": moiB(["@26 1 2 [9]", "@29 0 2 [9+16]", "@2 1 9 11"], s => ({ ...s, x0: s.x1, x1: 16n })); break;
    case "@65": case "@66": moiB(["@12 10 2 0", "@66 1 9 10", "@22 0 [9+16]", "@65 2 9 10"], s => ({ ...s, x0: s.x1, x2: s.x1 })); break;
    case "@67": case "@68": moiB(["@12 10 5 0", "@23 2 [9]", "@68 1 9 10", "@22 0 [9]", "@67 2 9 10"],
      s => ({ ...s, x0: (s.x2 & ~(0xffn << 40n)) | ((s.x1 & 0xffn) << 40n), x2: s.x1 & 0xffn })); break;
    case "@69": moiB(["@69 1 [9+16]", "@22 0 [9]", "@2 1 9 11"], s => ({ ...s, x0: s.x1, x1: 16n })); break;
    case "@70": moiB(["@23 1 [9]", "@70 0 [9+8]", "@2 1 9 11"], s => ({ ...s, x0: s.x1, x1: 8n })); break;
    case "@143": case "@144": moiB(["@144 1 [9+8]", "@143 0 [9+8]"], s => ({ ...s, d0: s.d1 })); break;
    case "@145": case "@146": moiB(["@23 2 [9+8]", "@146 1 [9+8]", "@22 0 [9+8]", "@145 0 [9+8]"],
      s => ({ ...s, x0: (s.x2 & ~0xffffffffn) | (s.d1 & 0xffffffffn), d0: s.d1 & 0xffffffffn })); break;
    case "@30": case "@31": case "@35": { const t = nhanMoi(), u = nhanMoi();               // bl t; b u; t: movz x0, 9; ret; u:
      them([`@31 ${t}`, `@30 ${u}`, `@0:1 ${t}`, "@12 0 9 0", "@35 30", `@0:1 ${u}`], s => ({ ...s, x0: 9n })); break; }
    case "@36": { const u = nhanMoi(); them([`@42 9 ${u}`, "@36 9", "@12 0 7 0", `@0:1 ${u}`], s => ({ ...s })); break; }
    case "@37": { const t = nhanMoi(), u = nhanMoi(); them([`@42 9 ${t}`, "@37 9", `@30 ${u}`, `@0:1 ${t}`, "@12 0 9 0", "@35 30", `@0:1 ${u}`], s => ({ ...s, x0: 9n })); break; }
    case "@41": them(["@41"], s => ({ ...s }), { fm: 15 }); break;
    case "@32": for (let dk = 0; dk < 16; dk++) for (const [A, B] of pairs()) { const t = nhanMoi();   // b.dk qua "movz x0, 7"
      ca.push({ line: `@32 ${dk} ${t}\n@12 0 7 0\n@0:1 ${t}`, A, B, C: 0n, cmp: "x", fm: 15, ref: s => ({ ...s, x0: aCond(dk, s.f) ? s.x0 : 7n }) }); } break;
    case "@33": case "@34": case "@95": case "@96": { const w = e.w32 ? 32 : 64, nz = e.ten === "cbnz";
      for (const A of NX) { const t = nhanMoi();
        ca.push({ line: `${so} 0 ${t}\n@12 1 7 0\n@0:1 ${t}`, A, B: 0x55n, C: 0n, ref: s => ({ ...s, x1: ((BigInt.asUintN(w, s.x0) === 0n) !== nz) ? s.x1 : 7n }) }); } break; }
    case "@55": case "@56": { const nz = e.ten === "tbnz";
      for (const A of NX) for (const b of [0, 5, 31, 32, 63]) { const t = nhanMoi();
        ca.push({ line: `${so} 0 ${b} ${t}\n@12 1 7 0\n@0:1 ${t}`, A, B: 0x55n, C: 0n, ref: s => ({ ...s, x1: (((s.x0 >> BigInt(b)) & 1n) === 0n) !== nz ? s.x1 : 7n }) }); } break; }
    default: return null;
  }
  return ca;
}

function armProg(cases) {
  const L = ["@42 28 kq"], pool = [];
  const nap = (r, v) => { pool.push(u64(v)); L.push(`@57 ${r} h${pool.length - 1}`); };
  cases.forEach((c, k) => {
    nap(0, c.A); nap(1, c.B); nap(2, c.C); L.push("@123 0 0", "@123 1 1");
    if (c.cmp === "x") L.push("@4 31 0 1"); else if (c.cmp === "d") L.push("@122 0 1"); else L.push("@4 31 31 31");   // cmp xzr, xzr: cờ Z C
    L.push(c.line, "@40 3 31 31 5", "@40 4 31 31 1", "@40 5 31 31 3", "@40 6 31 31 7", "@124 7 0");                 // cset mi/eq/hs/vs; fmov x7, d0
    [0, 1, 2, 3, 4, 5, 6, 7].forEach((r, j) => L.push(`@23 ${r} [28+${(64 * k + 8 * j) % 32768}]`));
    if (64 * (k + 1) % 32768 === 0) L.push("@8 28 28 4095", "@8 28 28 4095", "@8 28 28 4095", "@8 28 28 4095", "@8 28 28 4095", "@8 28 28 4095", "@8 28 28 4095", "@8 28 28 4095", "@8 28 28 8");
  });
  L.push("@12 0 1 0", "@42 1 kq", "@12 2 0 0"); const n = 64 * cases.length;
  [0, 16, 32].forEach(sh => { const v = Math.floor(n / 2 ** sh) & 0xffff; if (v) L.push(`@13 2 ${v} ${sh}`); });
  L.push("@12 8 64 0", "@38 0", "@12 0 0 0", "@12 8 93 0", "@38 0");
  L.push("@0:1 nhap", `@0:2 ${Array(64).fill(0).join(" ")}`);                       // ô nháp cho các ca nạp/ghi
  pool.forEach((v, i) => { L.push(`@0:1 h${i}`, `@0:2 ${Array.from({ length: 8 }, (_, b) => Number((v >> BigInt(8 * b)) & 0xffn)).join(" ")}`); });
  L.push("@0:1 kq", `@0:2 ${Array(Math.max(1, n)).fill(0).join(" ")}`);
  return L.join("\n");
}

// ---------------------------------------------------------------- chạy và so ----------------------------------------------------
// chay(bin) -> Buffer stdout. Trả { so_dang, so_ca, loi: [mô tả], dang: [số @ đã chạy] }.
// tungDang: mỗi dạng một chương trình; dạng nào máy chạy báo lỗi (vd bộ giả lập chưa có lệnh) thì ghi vào khong_chay, không tính lệch.
function kiemNghia(chipTen, chay, { tungDang = false } = {}, chip = CHIP[chipTen]) {
  const x86 = chipTen === "x86-64", ds = [];
  for (const e of chip.bang) { const ca = x86 ? x86Ca(e) : armCa(e); if (ca && ca.length) ds.push({ e, ca }); }
  const cases = [];
  for (const { e, ca } of ds) for (const c of ca) {
    const s0 = x86 ? { rax: u64(c.A), rcx: u64(c.B), rdx: u64(c.C), f: 0n, x0: u64(c.A), x1: u64(c.B) }
      : { x0: u64(c.A), x1: u64(c.B), x2: u64(c.C), f: 0, d0: u64(c.A), d1: u64(c.B) };
    if (x86) {
      if (c.cf) s0.f |= XF.CF;
      if (c.cmp) { const a = s0.rax, b = s0.rcx, r = (a - b) & M64; s0.f = xFlags(64, a, b, r, true, a < b); }
    } else if (c.cmp === "x") s0.f = aSubFlags(64, s0.x0, ~s0.x1 & M64, 1n).f;
    else if (c.cmp === "d") { const a = bf64(s0.d0), b = bf64(s0.d1); s0.f = (Number.isNaN(a) || Number.isNaN(b)) ? 3 : a < b ? 8 : a === b ? 6 : 2; }
    else s0.f = 6;
    const r = c.ref ? { s: c.ref({ ...s0 }), fm: c.fm || (x86 ? 0n : 0) } : x86 ? x86Ref(e, s0, c.imm) : armRef(e, s0, c.imm);
    if (!r) throw new Error(`thiếu cách tính riêng cho ${e.so} ${e.ten}`);
    cases.push({ e, c, s0, want: r.s, fm: r.fm });
  }
  const loi = [], daBao = new Set(), khongChay = [], CH = 1000, phan = []; let dem = 0;
  if (tungDang) for (const { e } of ds) phan.push(cases.filter(p => p.e === e));
  else for (let i = 0; i < cases.length; i += CH) phan.push(cases.slice(i, i + CH));   // chia nhiều chương trình cho gọn
  for (const part of phan) {
    const src = x86 ? x86Prog(part.map(p => p.c)) : armProg(part.map(p => p.c)), W = x86 ? 40 : 64;
    let out;
    try { out = chay(elf(chipTen, ghep(chip, src).ma)); }
    catch (err) { if (!tungDang) throw err; khongChay.push(`${part[0].e.so} ${part[0].e.ten}: ${err.message.split("\n")[0]}`); continue; }
    if (out.length !== W * part.length) { dem++; loi.push(`đầu ra ${out.length} byte, cần ${W * part.length}`); continue; }
    part.forEach((p, k) => {
      const g = j => out.readBigUInt64LE(W * k + 8 * j), wv = p.want, bad = [];
      if (x86) {
        [["rax", 0], ["rcx", 1], ["rdx", 2]].forEach(([n, j]) => { if (g(j) !== wv[n]) bad.push(`${n} ${g(j).toString(16)} ≠ ${wv[n].toString(16)}`); });
        if ((g(3) & p.fm) !== (wv.f & p.fm)) bad.push(`cờ ${(g(3) & p.fm).toString(16)} ≠ ${(wv.f & p.fm).toString(16)}`);
        if (g(4) !== wv.x0) bad.push(`xmm0 ${g(4).toString(16)} ≠ ${wv.x0.toString(16)}`);
      } else {
        [["x0", 0], ["x1", 1], ["x2", 2]].forEach(([n, j]) => { if (g(j) !== wv[n]) bad.push(`${n} ${g(j).toString(16)} ≠ ${wv[n].toString(16)}`); });
        const f = Number(g(3)) << 3 | Number(g(4)) << 2 | Number(g(5)) << 1 | Number(g(6));
        if ((f & p.fm) !== (wv.f & p.fm)) bad.push(`NZCV ${f & p.fm} ≠ ${wv.f & p.fm}`);
        if (g(7) !== wv.d0) bad.push(`d0 ${g(7).toString(16)} ≠ ${wv.d0.toString(16)}`);
      }
      if (!bad.length) return;
      dem++;
      if (!daBao.has(p.e.so)) { daBao.add(p.e.so); loi.push(`${p.c.line}  vào ${u64(p.c.A).toString(16)}, ${u64(p.c.B).toString(16)}${p.c.cf ? ", CF=1" : ""}: ${bad.join("; ")}`); }
    });
  }
  return { so_dang: ds.length, so_ca: cases.length, loi, so_loi: dem, dang_loi: daBao.size, khong_chay: khongChay, dang: ds.map(d => d.e.so) };
}

module.exports = { kiemNghia };

if (require.main === module) {
  const cp = require("child_process"), fs = require("fs"), os = require("os"), path = require("path");
  const chipTen = process.argv[2] || "x86-64", qemu = process.argv[3] === "qemu";
  const { run } = require("../tools/gia-lap-arm64.js");
  const chay = bin => {
    if (chipTen === "arm64" && !qemu) { const g = run(bin); if (g.code !== 0) throw new Error("bộ giả lập: mã thoát " + g.code); return Buffer.from(g.stdout); }
    const d = fs.mkdtempSync(path.join(os.tmpdir(), "atx-nghia-")), f = path.join(d, "a.elf");
    try { fs.writeFileSync(f, bin, { mode: 0o755 }); const r = qemu ? cp.spawnSync("qemu-aarch64-static", [f], { maxBuffer: 1 << 28 }) : cp.spawnSync(f, [], { maxBuffer: 1 << 28 });
      if (r.status !== 0) throw new Error("mã thoát " + r.status + " " + (r.signal || "")); return r.stdout; }
    finally { fs.rmSync(d, { recursive: true, force: true }); }
  };
  const r = kiemNghia(chipTen, chay, { tungDang: chipTen === "arm64" && !qemu });
  console.log(`${chipTen}: ${r.so_dang}/${CHIP[chipTen].bang.length} dạng, ${r.so_ca} ca chạy thật: ${r.so_loi ? r.so_loi + " ca lệch ở " + r.dang_loi + " dạng (mỗi dạng in 1 ca)" : "khớp cách tính riêng ở " + (r.so_dang - r.khong_chay.length) + " dạng"}`);
  r.loi.forEach(l => console.log("   " + l));
  if (r.khong_chay.length) { console.log(`${r.khong_chay.length} dạng máy này không chạy được (không tính là khớp):`); r.khong_chay.forEach(l => console.log("   " + l)); }
  process.exitCode = r.so_loi ? 1 : 0;
}
