// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Bộ giả lập ARM64 (AArch64) nhỏ để chạy tệp ELF tĩnh do LLVM (clang + ld.lld) dịch ra, trên máy không phải ARM.
// Chỉ có chế độ người dùng Linux: nạp ELF, chạy lệnh số nguyên, số thực vô hướng (thanh ghi s, d), các lệnh NEON số nguyên và
// số thực mà bộ dịch dùng (thanh ghi q đủ 128 bit; phần này chỉ đối chiếu với qemu), nạp/ghi bộ nhớ, rẽ nhánh,
// và các lời gọi hệ thống mà bộ dịch dùng (lớp Os ở dưới): đọc/ghi (kể cả theo vị trí và nhiều iovec), mở/đóng, thư mục
// (getdents64, mkdirat, unlinkat, renameat2, linkat, symlinkat, readlinkat), stat, utimensat, ftruncate, fsync, fcntl,
// lseek, fadvise64, ppoll, kill/getpid, ổ cắm (sendmsg, recvmsg, shutdown, accept4, getsockopt, getsockname), đồng hồ,
// getrandom, sched_yield, rt_sigaction (không làm gì), exit. Tệp và thư mục là thật (qua fs của Node, đường tương đối
// tính từ opts.cwd); fd 0..2 giả làm ổ cắm như Node tạo cho tiến trình con. Gặp lệnh chưa biết thì dừng và báo rõ mã lệnh, không đoán.
// opts.args, opts.env (mảng chuỗi) được đặt ở đỉnh ngăn xếp như Linux (argc, argv, envp) cho chương trình WASI.
// Ngữ nghĩa từng lệnh viết theo mã giả trong sách Arm Architecture Reference Manual (Armv8-A).
// Bộ giả lập được kiểm riêng: chương trình C dịch bằng clang cho ARM64 chạy ở đây phải in ra giống hệt
// cùng chương trình đó dịch cho x86-64 chạy thật; phần số thực chạy chương trình quét tests/arm64/quet-so-thuc.js
// và phải in giống hệt qemu-aarch64 đến từng bit (tests/arm64.test.js).
//
// Dùng: node tools/gia-lap-arm64.js tệp-elf < đầu-vào > đầu-ra   (mã thoát là mã chương trình trả).
// Đầu vào đọc hết từ stdin trước khi chạy; không có gì để đưa vào thì viết < /dev/null, kẻo lệnh chờ mãi.
"use strict";

const M64 = (1n << 64n) - 1n, M32 = (1n << 32n) - 1n;
const PAGE = 65536;

class Mem {
  constructor() { this.pages = new Map(); }
  page(a) { const k = Math.floor(a / PAGE); let p = this.pages.get(k); if (!p) { p = new Uint8Array(PAGE); this.pages.set(k, p); } return p; }
  r8(a) { return this.page(a)[a % PAGE]; }
  w8(a, v) { this.page(a)[a % PAGE] = v; }
  read(a, n) { let v = 0n; for (let i = n - 1; i >= 0; i--) v = (v << 8n) | BigInt(this.r8(a + i)); return v; }
  write(a, n, v) { for (let i = 0; i < n; i++) { this.w8(a + i, Number(v & 0xffn)); v >>= 8n; } }
  bytes(a, n) { const o = new Uint8Array(n); for (let i = 0; i < n; i++) o[i] = this.r8(a + i); return o; }
  set(a, b) { for (let i = 0; i < b.length; i++) this.w8(a + i, b[i]); }
}

const bits = (x, hi, lo) => (x >>> lo) & ((hi - lo === 31) ? 0xffffffff : ((1 << (hi - lo + 1)) - 1));
const sext = (v, n) => (v & (1 << (n - 1))) ? v - (1 << n) : v;              // số Number tới 32 bit
const mask = n => n === 64 ? M64 : (1n << BigInt(n)) - 1n;
const sint = (v, n) => BigInt.asIntN(n, v);
const ones = n => (1n << BigInt(n)) - 1n;
const lane = (v, e, k) => (v >> BigInt(e * k)) & mask(e);                       // làn k (cỡ e bit) của vectơ v
const fromLanes = (ls, e) => ls.reduce((a, x, k) => a | ((x & mask(e)) << BigInt(e * k)), 0n);
function ror(v, r, n) { r %= n; if (!r) return v & mask(n); return ((v >> BigInt(r)) | (v << BigInt(n - r))) & mask(n); }
function replicate(v, e, n) { let o = 0n; for (let i = 0; i < n; i += e) o |= v << BigInt(i); return o & mask(n); }
function highestSetBit(x, n) { for (let i = n - 1; i >= 0; i--) if ((x >> i) & 1) return i; return -1; }
// DecodeBitMasks trong sách Arm (dùng cho lệnh logic hằng và lệnh trường bit)
function decodeBitMasks(N, imms, immr, immediate, M) {
  const len = highestSetBit((N << 6) | (~imms & 0x3f), 7);
  if (len < 1) throw new Error("DecodeBitMasks: len < 1");
  const levels = (1 << len) - 1;
  if (immediate && (imms & levels) === levels) throw new Error("DecodeBitMasks: dạng dành riêng");
  const S = imms & levels, R = immr & levels, diff = (S - R) & 0x3f;
  const esize = 1 << len, d = diff & levels;
  const welem = ones(S + 1), telem = ones(d + 1);
  return { wmask: replicate(ror(welem, R, esize), esize, M), tmask: replicate(telem, esize, M) };
}

// ---- số thực: làm việc trên bit, đổi sang số JavaScript (f64) chỉ khi tính ----
const fdv = new DataView(new ArrayBuffer(8));
function roundEven(x) {                                                        // làm tròn tới số nguyên, hoà thì lấy số chẵn
  const f = Math.floor(x), d = x - f;
  return d < 0.5 ? f : d > 0.5 ? f + 1 : (f % 2 === 0 ? f : f + 1);
}
function roundAway(x) {                                                        // FRINTA: hoà thì ra xa số không
  const f = Math.trunc(x);
  return Math.abs(x - f) >= 0.5 ? f + Math.sign(x) : f;
}
function fpKind(W) {
  const E = W === 32 ? 8 : 11, Fb = W - 1 - E;
  const k = {
    SIGN: 1n << BigInt(W - 1), EXP: ((1n << BigInt(E)) - 1n) << BigInt(Fb), FRAC: (1n << BigInt(Fb)) - 1n, QUIET: 1n << BigInt(Fb - 1),
    isNaN: b => (b & k.EXP) === k.EXP && (b & k.FRAC) !== 0n,
    isSNaN: b => k.isNaN(b) && (b & k.QUIET) === 0n,
    quiet: b => b | k.QUIET,
    num: b => { if (W === 32) { fdv.setUint32(0, Number(b)); return fdv.getFloat32(0); } fdv.setBigUint64(0, b); return fdv.getFloat64(0); },
    bits: x => { if (W === 32) { fdv.setFloat32(0, x); return BigInt(fdv.getUint32(0)); } fdv.setFloat64(0, x); return fdv.getBigUint64(0); },
    processNaNs: (a, b) => k.isSNaN(a) ? k.quiet(a) : k.isSNaN(b) ? k.quiet(b) : k.isNaN(a) ? a : k.isNaN(b) ? b : null,
    fromInt: v => {                                                             // số nguyên BigInt -> số thực, làm tròn MỘT lần
      if (W === 64) return k.bits(Number(v));                                   // Number(BigInt) làm tròn đúng gần nhất chẵn
      const neg = v < 0n; let a = neg ? -v : v, sh = 0n;
      const L = a.toString(2).length;
      if (a !== 0n && L > 24) {
        sh = BigInt(L - 24); let q = a >> sh; const rem = a - (q << sh), half = 1n << (sh - 1n);
        if (rem > half || (rem === half && (q & 1n))) q++;
        a = q;
      }
      const x = Number(a) * 2 ** Number(sh);
      return k.bits(neg ? -x : x);
    },
  };
  k.DNAN = k.EXP | k.QUIET;                                                     // NaN mặc định: dấu dương, bit yên
  return k;
}
const FS = fpKind(32), FD = fpKind(64);
// Phép tính trên bit của một làn, dùng chung cho lệnh vô hướng và lệnh vectơ.
// hai nguồn: op theo mã lệnh vô hướng (0 FMUL, 1 FDIV, 2 FADD, 3 FSUB, 4 FMAX, 5 FMIN, 6 FMAXNM, 7 FMINNM)
function fpBin(F, op, a, b) {
  if (op >= 6) {                                                              // FMAXNM, FMINNM: NaN yên nhường số kia
    const qa = F.isNaN(a) && !F.isSNaN(a), qb = F.isNaN(b) && !F.isSNaN(b), inf = op === 6 ? F.SIGN | F.EXP : F.EXP;
    if (qa && !qb) a = inf; else if (qb && !qa) b = inf;
  }
  const nan = F.processNaNs(a, b);
  if (nan !== null) return nan;
  const x = F.num(a), y = F.num(b);
  let r;
  if (op === 0) r = x * y; else if (op === 1) r = x / y; else if (op === 2) r = x + y; else if (op === 3) r = x - y;
  else r = op === 4 || op === 6 ? Math.max(x, y) : Math.min(x, y);           // Math.max/min coi -0 < +0, như FMAX/FMIN
  return Number.isNaN(r) ? F.DNAN : F.bits(r);                                // inf-inf, 0*inf, 0/0: NaN mặc định
}
// một nguồn: op theo mã lệnh vô hướng (3 FSQRT, 8 FRINTN, 9 FRINTP, 10 FRINTM, 11 FRINTZ, 12 FRINTA); null = không có
function fpUn(F, op, a) {
  const rint = { 8: roundEven, 9: Math.ceil, 10: Math.floor, 11: Math.trunc, 12: roundAway }[op];
  if (op !== 3 && !rint) return null;
  if (F.isNaN(a)) return F.quiet(a);
  const x = F.num(a);
  if (op === 3) return x < 0 ? F.DNAN : F.bits(Math.sqrt(x));                // FSQRT (-0 cho -0)
  let y = rint(x); if (y === 0) y = (a & F.SIGN) ? -0 : 0;                    // giữ dấu của số không
  return F.bits(y);
}
// đổi độ chính xác f32 <-> f64 (FCVT, FCVTN, FCVTL)
function fpConv(F, to, a) {
  if (F.isNaN(a)) {                                                           // giữ dấu và các bit phân số cao nhất, bật bit yên
    const sign = (a & F.SIGN) !== 0n, frac = a & F.FRAC;
    const f2 = to === FD ? frac << 29n : frac >> 29n;
    return (sign ? to.SIGN : 0n) | to.EXP | to.QUIET | f2;
  }
  return to.bits(F.num(a));                                                   // f32 -> f64 đúng; f64 -> f32 làm tròn một lần
}
// số thực -> số nguyên N bit, cắt về 0, bão hoà, NaN ra 0 (FCVTZS, FCVTZU); trả BigInt có dấu
function fpToInt(F, b, signed, N) {
  if (F.isNaN(b)) return 0n;
  const x = F.num(b);
  const lo = signed ? -(1n << BigInt(N - 1)) : 0n, hi = signed ? (1n << BigInt(N - 1)) - 1n : (1n << BigInt(N)) - 1n;
  let v = x === Infinity ? hi : x === -Infinity ? lo : BigInt(Math.trunc(x));
  if (v < lo) v = lo; if (v > hi) v = hi;
  return v;
}
// so sánh: 0 FCMEQ, 1 FCMGE, 2 FCMGT (NaN cho sai)
function fpCmp(F, op, a, b) {
  if (F.isNaN(a) || F.isNaN(b)) return false;
  const x = F.num(a), y = F.num(b);
  return op === 0 ? x === y : op === 1 ? x >= y : x > y;
}

class Cpu {
  constructor(elf, opts = {}) {
    this.mem = new Mem();
    this.x = new Array(31).fill(0n); this.sp = 0n; this.pc = 0;
    this.f = new Array(32).fill(0n);                                           // 64 bit thấp của v0..v31 (s, d là phần thấp của chúng)
    this.fh = new Array(32).fill(0n);                                          // 64 bit cao của v0..v31 (lệnh NEON); ghi s, d thì xoá về 0
    this.n = this.z = this.c = this.v = false;
    this.stdin = opts.stdin || new Uint8Array(0); this.inPos = 0;
    this.out = []; this.err = []; this.steps = 0; this.maxSteps = opts.maxSteps || 2e8;
    this.os = new Os(this, opts);
    this.load(elf, opts);
  }
  load(e, opts = {}) {
    const dv = new DataView(e.buffer, e.byteOffset, e.byteLength);
    if (dv.getUint32(0) !== 0x7f454c46 || e[4] !== 2 || e[5] !== 1) throw new Error("không phải ELF64 byte thấp trước");
    if (dv.getUint16(18, true) !== 183) throw new Error("ELF không phải AArch64 (e_machine 183)");
    this.pc = Number(dv.getBigUint64(24, true));
    const phoff = Number(dv.getBigUint64(32, true)), phsz = dv.getUint16(54, true), phn = dv.getUint16(56, true);
    for (let i = 0; i < phn; i++) {
      const o = phoff + i * phsz;
      if (dv.getUint32(o, true) !== 1) continue;                               // PT_LOAD
      const off = Number(dv.getBigUint64(o + 8, true)), va = Number(dv.getBigUint64(o + 16, true)), fsz = Number(dv.getBigUint64(o + 32, true));
      this.mem.set(va, e.subarray(off, off + fsz));                            // phần còn lại (bss) là 0 sẵn
    }
    // ngăn xếp đầu như Linux: argc, argv[...], NULL, envp[...], NULL, rồi auxv rỗng; chuỗi UTF-8 đặt phía trên
    const enc = new TextEncoder(), args = (opts.args || []).map(a => enc.encode(a + "\0")), env = (opts.env || []).map(a => enc.encode(a + "\0"));
    let top = 0x7fff8000;
    const ptrs = [...args, ...env].map(b => { top -= b.length; this.mem.set(top, b); return BigInt(top); });
    const words = [BigInt(args.length), ...ptrs.slice(0, args.length), 0n, ...ptrs.slice(args.length), 0n, 0n, 0n];
    this.sp = BigInt((top - 8 * words.length) & ~15);
    words.forEach((w, i) => this.mem.write(Number(this.sp) + 8 * i, 8, w));
  }
  // r: số thanh ghi; 31 là XZR (hoặc SP khi sp = true)
  get(r, sf, sp) { const v = r === 31 ? (sp ? this.sp : 0n) : this.x[r]; return sf ? v : v & M32; }
  set(r, sf, v, sp) { v &= sf ? M64 : M32; if (r === 31) { if (sp) this.sp = v; return; } this.x[r] = v; }
  cond(c) {
    let r;
    switch (c >> 1) {
      case 0: r = this.z; break; case 1: r = this.c; break; case 2: r = this.n; break; case 3: r = this.v; break;
      case 4: r = this.c && !this.z; break; case 5: r = this.n === this.v; break; case 6: r = this.n === this.v && !this.z; break;
      default: r = true;
    }
    return (c & 1) && c !== 15 ? !r : r;
  }
  addc(a, b, carry, n, setf) {                                                  // AddWithCarry
    const m = mask(n), us = (a & m) + (b & m) + BigInt(carry), ss = sint(a, n) + sint(b, n) + BigInt(carry), r = us & m;
    if (setf) { this.n = ((r >> BigInt(n - 1)) & 1n) === 1n; this.z = r === 0n; this.c = r !== us; this.v = sint(r, n) !== ss; }
    return r;
  }
  shift(v, type, amt, n) {
    const m = mask(n); v &= m;
    switch (type) { case 0: return (v << BigInt(amt)) & m; case 1: return v >> BigInt(amt); case 2: return BigInt.asUintN(n, sint(v, n) >> BigInt(amt)); default: return ror(v, amt, n); }
  }
  extend(v, opt, sh, n) {
    let r;
    switch (opt) {
      case 0: r = v & 0xffn; break; case 1: r = v & 0xffffn; break; case 2: r = v & M32; break; case 3: r = v & M64; break;
      case 4: r = BigInt.asUintN(64, sint(v & 0xffn, 8)); break; case 5: r = BigInt.asUintN(64, sint(v & 0xffffn, 16)); break;
      case 6: r = BigInt.asUintN(64, sint(v & M32, 32)); break; default: r = v;
    }
    return (r << BigInt(sh)) & mask(n);
  }
  run() {
    for (;;) {
      if (++this.steps > this.maxSteps) throw new Error("chạy quá số bước cho phép");
      const pc = this.pc, i = Number(this.mem.read(pc, 4));
      this.pc = pc + 4;
      const r = this.step(i, pc);
      if (r !== undefined) return r;
    }
  }
  bad(i, pc) { throw new Error(`lệnh ARM64 chưa hỗ trợ: 0x${(i >>> 0).toString(16).padStart(8, "0")} ở 0x${pc.toString(16)}`); }
  step(i, pc) {
    const sf = (i >>> 31) === 1, n = sf ? 64 : 32, Rd = i & 31, Rn = (i >>> 5) & 31, Rm = (i >>> 16) & 31;
    const op0 = bits(i, 28, 25);
    // ---- xử lý dữ liệu, hằng ----
    if ((op0 & 0b1110) === 0b1000) {
      const o = bits(i, 25, 23);
      if (bits(i, 28, 24) === 0b10000) {                                        // ADR, ADRP
        const imm = sext((bits(i, 23, 5) << 2) | bits(i, 30, 29), 21);
        this.set(Rd, true, (i >>> 31) ? BigInt((Math.floor(pc / 4096) * 4096) + imm * 4096) : BigInt(pc + imm)); return;
      }
      if (o === 0b010) {                                                        // ADD/SUB hằng
        const op = (i >>> 30) & 1, S = (i >>> 29) & 1, imm = BigInt(bits(i, 21, 10) << ((i >>> 22) & 1 ? 12 : 0));
        const a = this.get(Rn, sf, true);
        const res = op ? this.addc(a, ~imm & mask(n), 1, n, S) : this.addc(a, imm, 0, n, S);
        this.set(Rd, sf, res, !S); return;
      }
      if (o === 0b100) {                                                        // logic hằng
        const opc = bits(i, 30, 29), N = (i >>> 22) & 1;
        if (!sf && N) this.bad(i, pc);
        const imm = decodeBitMasks(N, bits(i, 15, 10), bits(i, 21, 16), true, n).wmask, a = this.get(Rn, sf);
        let res = opc === 0 || opc === 3 ? a & imm : opc === 1 ? a | imm : a ^ imm;
        if (opc === 3) { this.n = ((res >> BigInt(n - 1)) & 1n) === 1n; this.z = res === 0n; this.c = this.v = false; }
        this.set(Rd, sf, res, opc !== 3); return;
      }
      if (o === 0b101) {                                                        // MOVN, MOVZ, MOVK
        const opc = bits(i, 30, 29), hw = bits(i, 22, 21), imm = BigInt(bits(i, 20, 5)) << BigInt(16 * hw);
        if (!sf && hw > 1) this.bad(i, pc);
        if (opc === 0) this.set(Rd, sf, ~imm);
        else if (opc === 2) this.set(Rd, sf, imm);
        else if (opc === 3) this.set(Rd, sf, (this.get(Rd, sf) & ~(0xffffn << BigInt(16 * hw))) | imm);
        else this.bad(i, pc);
        return;
      }
      if (o === 0b110) {                                                        // SBFM, BFM, UBFM
        const opc = bits(i, 30, 29), N = (i >>> 22) & 1, immr = bits(i, 21, 16), imms = bits(i, 15, 10);
        if (opc === 3 || N !== (sf ? 1 : 0)) this.bad(i, pc);
        const { wmask, tmask } = decodeBitMasks(N, imms, immr, false, n);
        const dst = opc === 1 ? this.get(Rd, sf) : 0n, src = this.get(Rn, sf);
        const bot = (dst & ~wmask) | (ror(src, immr, n) & wmask);
        const top = opc === 0 ? (((src >> BigInt(imms)) & 1n) ? mask(n) : 0n) : dst;
        this.set(Rd, sf, (top & ~tmask) | (bot & tmask)); return;
      }
      if (o === 0b111) {                                                        // EXTR
        const lsb = bits(i, 15, 10), cat = (this.get(Rn, sf) << BigInt(n)) | this.get(Rm, sf);
        this.set(Rd, sf, (cat >> BigInt(lsb)) & mask(n)); return;
      }
      this.bad(i, pc);
    }
    // ---- rẽ nhánh, gọi hệ thống ----
    if ((op0 & 0b1110) === 0b1010) {
      if (bits(i, 30, 26) === 0b00101) {                                        // B, BL
        if (i >>> 31) this.x[30] = BigInt(pc + 4);
        this.pc = pc + sext(bits(i, 25, 0), 26) * 4; return;
      }
      if (bits(i, 31, 24) === 0b01010100 && !(i & 16)) { if (this.cond(i & 15)) this.pc = pc + sext(bits(i, 23, 5), 19) * 4; return; }
      if (bits(i, 30, 25) === 0b011010) {                                       // CBZ, CBNZ
        const zero = this.get(i & 31, sf) === 0n;
        if (zero !== (((i >>> 24) & 1) === 1)) this.pc = pc + sext(bits(i, 23, 5), 19) * 4; return;
      }
      if (bits(i, 30, 25) === 0b011011) {                                       // TBZ, TBNZ
        const b = ((i >>> 31) << 5) | bits(i, 23, 19), set = ((this.get(i & 31, true) >> BigInt(b)) & 1n) === 1n;
        if (set === (((i >>> 24) & 1) === 1)) this.pc = pc + sext(bits(i, 18, 5), 14) * 4; return;
      }
      if (bits(i, 31, 25) === 0b1101011 && bits(i, 20, 10) === 0b11111000000 && (i & 31) === 0) {
        const opc = bits(i, 24, 21), t = this.get(Rn, true);
        if (opc === 1) this.x[30] = BigInt(pc + 4);
        if (opc > 2) this.bad(i, pc);
        this.pc = Number(t); return;
      }
      if ((i & 0xffe0001f) >>> 0 === 0xd4000001) return this.svc();
      if ((i & 0xfffff01f) >>> 0 === 0xd503201f) return;                         // NOP và các lệnh gợi ý
      this.bad(i, pc);
    }
    // ---- nạp, ghi ----
    if ((op0 & 0b0101) === 0b0100) {
      if ((i >>> 26) & 1) {                                                     // LDR/STR thanh ghi s, d, q (độ lệch không dấu)
        const size = bits(i, 31, 30), opc = bits(i, 23, 22), Rt = i & 31;
        if (bits(i, 29, 24) !== 0b111101) this.bad(i, pc);
        if (size === 0 && opc >= 2) {                                           // q: 16 byte
          const a = Number(this.get(Rn, true, true)) + bits(i, 21, 10) * 16;
          if (opc === 3) this.setV(Rt, this.mem.read(a, 16)); else this.mem.write(a, 16, this.V(Rt));
          return;
        }
        if (size < 2 || opc > 1) this.bad(i, pc);
        const bytes = 1 << size, a = Number(this.get(Rn, true, true)) + bits(i, 21, 10) * bytes;
        if (opc) { this.f[Rt] = this.mem.read(a, bytes); this.fh[Rt] = 0n; }    // ghi s, d xoá phần trên
        else this.mem.write(a, bytes, this.f[Rt] & mask(8 * bytes));
        return;
      }
      const g = bits(i, 29, 27);
      if (g === 0b011) {                                                        // LDR (hằng theo PC)
        const opc = bits(i, 31, 30), a = pc + sext(bits(i, 23, 5), 19) * 4;
        if (opc === 0) this.set(i & 31, false, this.mem.read(a, 4));
        else if (opc === 1) this.set(i & 31, true, this.mem.read(a, 8));
        else if (opc === 2) this.set(i & 31, true, BigInt.asUintN(64, sint(this.mem.read(a, 4), 32)));
        else this.bad(i, pc);
        return;
      }
      if (g === 0b101) {                                                        // LDP, STP
        const opc = bits(i, 31, 30), L = (i >>> 22) & 1, mode = bits(i, 24, 23), Rt2 = bits(i, 14, 10), Rt = i & 31;
        if (opc === 3 || (opc === 1 && !L)) this.bad(i, pc);
        const size = opc === 2 ? 8 : 4, off = sext(bits(i, 21, 15), 7) * size;
        let base = Number(this.get(Rn, true, true));
        const a = mode === 1 ? base : base + off;
        if (L) {
          const v1 = this.mem.read(a, size), v2 = this.mem.read(a + size, size);
          const fix = v => opc === 1 ? BigInt.asUintN(64, sint(v, 32)) : v;
          this.set(Rt, opc === 2 || opc === 1, fix(v1)); this.set(Rt2, opc === 2 || opc === 1, fix(v2));
        } else { this.mem.write(a, size, this.get(Rt, size === 8)); this.mem.write(a + size, size, this.get(Rt2, size === 8)); }
        if (mode === 1 || mode === 3) this.set(Rn, true, BigInt(base + off), true);
        return;
      }
      if (g === 0b111) {                                                        // LDR/STR một thanh ghi
        const size = bits(i, 31, 30), opc = bits(i, 23, 22), Rt = i & 31, bytes = 1 << size;
        let a, wb = null;
        const base = Number(this.get(Rn, true, true));
        if ((i >>> 24) & 1) a = base + bits(i, 21, 10) * bytes;                  // độ lệch không dấu, nhân cỡ
        else if ((i >>> 21) & 1) {
          if (bits(i, 11, 10) !== 2) this.bad(i, pc);                           // độ lệch thanh ghi
          const opt = bits(i, 15, 13); if (!(opt & 2)) this.bad(i, pc);
          a = Number(BigInt.asUintN(64, BigInt(base) + this.extend(this.get(Rm, true), opt, (i >>> 12) & 1 ? size : 0, 64)));
        } else {
          const imm = sext(bits(i, 20, 12), 9), m = bits(i, 11, 10);
          if (m === 0) a = base + imm; else if (m === 1) { a = base; wb = base + imm; } else if (m === 3) { a = base + imm; wb = a; } else this.bad(i, pc);
        }
        if (opc === 0) this.mem.write(a, bytes, this.get(Rt, size === 3));
        else if (opc === 1) this.set(Rt, true, this.mem.read(a, bytes));
        else if (opc === 2) { if (size === 3) { /* PRFM */ } else this.set(Rt, true, BigInt.asUintN(64, sint(this.mem.read(a, bytes), 8 * bytes))); }
        else { if (size >= 2) this.bad(i, pc); this.set(Rt, false, BigInt.asUintN(32, sint(this.mem.read(a, bytes), 8 * bytes))); }
        if (wb !== null) this.set(Rn, true, BigInt(wb), true);
        return;
      }
      this.bad(i, pc);
    }
    // ---- xử lý dữ liệu, thanh ghi ----
    if ((op0 & 0b0111) === 0b0101) {
      const g = bits(i, 28, 24);
      if (g === 0b01010) {                                                      // logic thanh ghi có dịch
        const opc = bits(i, 30, 29), Nn = (i >>> 21) & 1, amt = bits(i, 15, 10);
        if (!sf && amt > 31) this.bad(i, pc);
        let b = this.shift(this.get(Rm, sf), bits(i, 23, 22), amt, n); if (Nn) b = ~b & mask(n);
        const a = this.get(Rn, sf);
        const res = opc === 0 || opc === 3 ? a & b : opc === 1 ? a | b : a ^ b;
        if (opc === 3) { this.n = ((res >> BigInt(n - 1)) & 1n) === 1n; this.z = res === 0n; this.c = this.v = false; }
        this.set(Rd, sf, res); return;
      }
      if (g === 0b01011) {
        const op = (i >>> 30) & 1, S = (i >>> 29) & 1;
        let a, b, toSp;
        if ((i >>> 21) & 1) {                                                   // cộng/trừ thanh ghi nới rộng
          const imm3 = bits(i, 12, 10); if (imm3 > 4) this.bad(i, pc);
          a = this.get(Rn, sf, true); b = this.extend(this.get(Rm, true), bits(i, 15, 13), imm3, n); toSp = !S;
        } else {                                                                // cộng/trừ thanh ghi có dịch
          const t = bits(i, 23, 22), amt = bits(i, 15, 10); if (t === 3 || (!sf && amt > 31)) this.bad(i, pc);
          a = this.get(Rn, sf); b = this.shift(this.get(Rm, sf), t, amt, n); toSp = false;
        }
        const res = op ? this.addc(a, ~b & mask(n), 1, n, S) : this.addc(a, b, 0, n, S);
        this.set(Rd, sf, res, toSp); return;
      }
      if (g === 0b11010) {
        const o = bits(i, 23, 21);
        if (o === 0b000) {                                                      // ADC, SBC (và ADCS, SBCS)
          if (bits(i, 15, 10)) this.bad(i, pc);
          const op = (i >>> 30) & 1, S = (i >>> 29) & 1, a = this.get(Rn, sf), b0 = this.get(Rm, sf);
          this.set(Rd, sf, this.addc(a, op ? ~b0 & mask(n) : b0, this.c ? 1 : 0, n, S)); return;
        }
        if (o === 0b010) {                                                      // CCMN, CCMP
          if (!((i >>> 29) & 1) || (i & 0x410)) this.bad(i, pc);
          if (this.cond(bits(i, 15, 12))) {
            const a = this.get(Rn, sf), b = (i >>> 11) & 1 ? BigInt(Rm) : this.get(Rm, sf);
            if ((i >>> 30) & 1) this.addc(a, ~b & mask(n), 1, n, true); else this.addc(a, b, 0, n, true);
          } else { const f = i & 15; this.n = !!(f & 8); this.z = !!(f & 4); this.c = !!(f & 2); this.v = !!(f & 1); }
          return;
        }
        if (o === 0b100) {                                                      // CSEL, CSINC, CSINV, CSNEG
          const op = (i >>> 30) & 1, o2 = bits(i, 11, 10); if ((i >>> 29) & 1 || o2 > 1) this.bad(i, pc);
          let res;
          if (this.cond(bits(i, 15, 12))) res = this.get(Rn, sf);
          else { res = this.get(Rm, sf); if (op) res = ~res & mask(n); if (o2) res = (res + 1n) & mask(n); }
          this.set(Rd, sf, res); return;
        }
        if (o === 0b110) {
          const opc = bits(i, 15, 10);
          if ((i >>> 30) & 1) {                                                 // một nguồn
            if (Rm !== 0 || (i >>> 29) & 1) this.bad(i, pc);
            const a = this.get(Rn, sf); let res = 0n;
            if (opc === 0) { for (let k = 0; k < n; k++) if ((a >> BigInt(k)) & 1n) res |= 1n << BigInt(n - 1 - k); }
            else if (opc === 4) { res = BigInt(n); for (let k = n - 1; k >= 0; k--) if ((a >> BigInt(k)) & 1n) { res = BigInt(n - 1 - k); break; } }
            else if (opc === 1 || opc === 2 || opc === 3) {                     // REV16, REV32/REV, REV
              const cs = opc === 1 ? 16 : opc === 2 ? 32 : 64;
              if (cs > n) this.bad(i, pc);
              for (let c0 = 0; c0 < n; c0 += cs) for (let k = 0; k < cs; k += 8) res |= ((a >> BigInt(c0 + k)) & 0xffn) << BigInt(c0 + cs - 8 - k);
            } else this.bad(i, pc);
            this.set(Rd, sf, res); return;
          }
          if ((i >>> 29) & 1) this.bad(i, pc);                                  // hai nguồn
          const a = this.get(Rn, sf), b = this.get(Rm, sf);
          let res;
          if (opc === 2) res = b === 0n ? 0n : a / b;                            // UDIV: chia cho 0 ra 0
          else if (opc === 3) { const sa = sint(a, n), sb = sint(b, n); res = sb === 0n ? 0n : BigInt.asUintN(n, sa / sb); }  // SDIV: làm tròn về 0, tràn thì giữ phần thấp
          else if (opc >= 8 && opc <= 11) res = this.shift(a, opc - 8, Number(b % BigInt(n)), n);
          else this.bad(i, pc);
          this.set(Rd, sf, res); return;
        }
        this.bad(i, pc);
      }
      if ((g & 0b11000) === 0b11000) {                                          // ba nguồn
        const o31 = bits(i, 23, 21), o0 = (i >>> 15) & 1, Ra = bits(i, 14, 10);
        if (bits(i, 30, 29)) this.bad(i, pc);
        if (o31 === 0) { const p = this.get(Rn, sf) * this.get(Rm, sf), a = this.get(Ra, sf); this.set(Rd, sf, o0 ? a - p : a + p); return; }
        if (!sf) this.bad(i, pc);
        if (o31 === 1 || o31 === 5) {                                           // SMADDL/SMSUBL, UMADDL/UMSUBL
          const ex = v => o31 === 1 ? sint(v & M32, 32) : v & M32, p = ex(this.x[Rn] ?? 0n) * ex(Rm === 31 ? 0n : this.x[Rm]);
          const a = this.get(Ra, true); this.set(Rd, true, BigInt.asUintN(64, o0 ? a - p : a + p)); return;
        }
        if ((o31 === 2 || o31 === 6) && !o0) {                                  // SMULH, UMULH
          const p = o31 === 2 ? sint(this.get(Rn, true), 64) * sint(this.get(Rm, true), 64) : this.get(Rn, true) * this.get(Rm, true);
          this.set(Rd, true, BigInt.asUintN(64, p >> 64n)); return;
        }
        this.bad(i, pc);
      }
      this.bad(i, pc);
    }
    // ---- số thực vô hướng ----
    if ((i & 0x7f200000) === 0x1e200000) { this.fp(i, pc); return; }
    // ---- NEON (Advanced SIMD, dạng vectơ) ----
    if ((i >>> 31) === 0 && bits(i, 28, 25) === 0b0111) { this.simd(i, pc); return; }
    this.bad(i, pc);
  }
  V(r) { return (this.fh[r] << 64n) | this.f[r]; }
  setV(r, v, q = true) { this.f[r] = v & M64; this.fh[r] = q ? (v >> 64n) & M64 : 0n; }      // Q = 0: ghi 64 bit thấp, xoá phần cao
  // Lệnh NEON mà bộ dịch dùng, theo mã giả trong sách Arm (phần C7 Advanced SIMD). Lệnh khác dừng lại, không đoán.
  simd(i, pc) {
    const Q = (i >>> 30) & 1, U = (i >>> 29) & 1, size = bits(i, 23, 22), Rd = i & 31, Rn = (i >>> 5) & 31, Rm = (i >>> 16) & 31;
    const W = Q ? 128 : 64;
    const out = v => this.setV(Rd, v & mask(W), Q === 1);
    if (bits(i, 28, 24) === 0b01110 && (i >>> 21) & 1) {
      if ((i >>> 10) & 1) return this.simd3(i, pc, Q, U, size, Rd, Rn, Rm, W, out);
      const o = bits(i, 11, 10), mid = bits(i, 20, 17);
      if (o === 2 && mid === 0) return this.simd2(i, pc, Q, U, size, Rd, Rn, W, out);
      if (o === 2 && mid === 0b1000) {                                          // theo cả vectơ: SMAXV, UMAXV, SMINV, UMINV
        const op = bits(i, 16, 12), e = 8 << size;
        if (size === 3 || (size === 2 && !Q) || (op !== 10 && op !== 26)) this.bad(i, pc);
        const a = this.V(Rn); let r = null;
        for (let k = 0; k < W / e; k++) {
          const x = U ? lane(a, e, k) : sint(lane(a, e, k), e);
          if (r === null || (op === 10 ? x > r : x < r)) r = x;
        }
        this.setV(Rd, BigInt.asUintN(e, r), false); return;
      }
      if (o === 0 && bits(i, 15, 12) === 0b1100 && size < 3) {                  // SMULL, UMULL (Q = 1: SMULL2, UMULL2 lấy nửa cao)
        const e = 8 << size, a = this.V(Rn), b = this.V(Rm), base = Q ? 64 / e : 0, r = [];
        for (let k = 0; k < 64 / e; k++) {
          const x = lane(a, e, base + k), y = lane(b, e, base + k);
          r.push(U ? x * y : sint(x, e) * sint(y, e));
        }
        this.setV(Rd, fromLanes(r, 2 * e)); return;
      }
      this.bad(i, pc);
    }
    if (bits(i, 28, 21) === 0b01110000 && !((i >>> 15) & 1) && (i >>> 10) & 1) {   // chép làn: DUP, INS, SMOV, UMOV
      const imm5 = bits(i, 20, 16), imm4 = bits(i, 14, 11);
      if (!(imm5 & 15)) this.bad(i, pc);
      const sz = imm5 & 1 ? 0 : imm5 & 2 ? 1 : imm5 & 4 ? 2 : 3, e = 8 << sz, idx = imm5 >> (sz + 1);
      const put = (v, k, x) => (v & ~(mask(e) << BigInt(e * k))) | ((x & mask(e)) << BigInt(e * k));
      if (U) {                                                                  // INS (phần tử): Vd.T[idx] = Vn.T[imm4 >> sz]
        if (!Q) this.bad(i, pc);
        this.setV(Rd, put(this.V(Rd), idx, lane(this.V(Rn), e, imm4 >> sz))); return;
      }
      if (imm4 === 0 || imm4 === 1) {                                           // DUP (phần tử), DUP (thanh ghi thường)
        if (sz === 3 && !Q) this.bad(i, pc);
        const x = imm4 === 0 ? lane(this.V(Rn), e, idx) : this.get(Rn, true) & mask(e);
        out(fromLanes(Array(W / e).fill(x), e)); return;
      }
      if (imm4 === 3) { if (!Q) this.bad(i, pc); this.setV(Rd, put(this.V(Rd), idx, this.get(Rn, true))); return; }   // INS (thanh ghi thường)
      if (imm4 === 5 || imm4 === 7) {                                           // SMOV, UMOV: Q chọn đích w hay x
        const x = lane(this.V(Rn), e, idx);
        if (imm4 === 7 && (Q ? sz !== 3 : sz === 3)) this.bad(i, pc);
        if (imm4 === 5 && (Q ? sz > 2 : sz > 1)) this.bad(i, pc);
        this.set(Rd, Q === 1, imm4 === 7 ? x : BigInt.asUintN(64, sint(x, e))); return;
      }
      this.bad(i, pc);
    }
    if (!U && bits(i, 28, 21) === 0b01110000 && !((i >>> 15) & 1) && bits(i, 12, 10) === 0) {   // TBL (TBX chưa dùng)
      const regs = bits(i, 14, 13) + 1, idx = this.V(Rm);
      let tab = 0n; for (let k = 0; k < regs; k++) tab |= this.V((Rn + k) % 32) << BigInt(128 * k);
      const r = [];
      for (let k = 0; k < W / 8; k++) { const j = Number(lane(idx, 8, k)); r.push(j < 16 * regs ? lane(tab, 8, j) : 0n); }
      out(fromLanes(r, 8)); return;
    }
    if (bits(i, 28, 23) === 0b011110 && bits(i, 22, 19) && bits(i, 15, 10) === 0b101001) {   // SSHLL, USHLL (SXTL, UXTL là độ dịch 0)
      const immh = bits(i, 22, 19), e = immh === 1 ? 8 : immh >> 1 === 1 ? 16 : immh >> 2 === 1 ? 32 : 0;
      if (!e) this.bad(i, pc);
      const sh = BigInt(((immh << 3) | bits(i, 18, 16)) - e), a = this.V(Rn), base = Q ? 64 / e : 0, r = [];
      for (let k = 0; k < 64 / e; k++) { const x = lane(a, e, base + k); r.push((U ? x : sint(x, e)) << sh); }
      this.setV(Rd, fromLanes(r, 2 * e)); return;
    }
    this.bad(i, pc);
  }
  // ba thanh ghi cùng cỡ làn
  simd3(i, pc, Q, U, size, Rd, Rn, Rm, W, out) {
    const op = bits(i, 15, 11), a = this.V(Rn) & mask(W), b = this.V(Rm) & mask(W);
    if (op === 3) {                                                             // AND BIC ORR ORN / EOR BSL BIT BIF (size chọn lệnh)
      const d = this.V(Rd) & mask(W), nb = ~b & mask(W);
      const r = U ? [a ^ b, (d & a) | (~d & mask(W) & b), (d & ~b & mask(W)) | (a & b), (d & b) | (a & nb)][size] : [a & b, a & nb, a | b, a | nb][size];
      return out(r);
    }
    if (op >= 24) {                                                             // số thực vectơ: size<1> chọn lệnh, size<0> chọn f32/f64
      const sz = size & 1, hiBit = size >> 1, e = sz ? 64 : 32, F = sz ? FD : FS;
      if (sz && !Q) this.bad(i, pc);
      const key = `${U}${hiBit}${op}`;
      const BIN = { "0026": 2, "0126": 3, "1027": 0, "1031": 1, "0030": 4, "0130": 5 };   // FADD FSUB FMUL FDIV FMAX FMIN
      const CMP = { "0028": 0, "1028": 1, "1128": 2 };                                     // FCMEQ FCMGE FCMGT
      let f;
      if (BIN[key] !== undefined) f = (x, y) => fpBin(F, BIN[key], x, y);
      else if (CMP[key] !== undefined) f = (x, y) => fpCmp(F, CMP[key], x, y) ? mask(e) : 0n;
      else this.bad(i, pc);
      const r = []; for (let k = 0; k < W / e; k++) r.push(f(lane(a, e, k), lane(b, e, k)));
      return out(fromLanes(r, e));
    }
    const e = 8 << size, L = W / e;
    if (size === 3 && !Q) this.bad(i, pc);
    const lo = -(1n << BigInt(e - 1)), hi = (1n << BigInt(e - 1)) - 1n, uhi = mask(e);
    const sat = (x, l, h) => x < l ? l : x > h ? h : x;
    const S = x => sint(x, e);
    let f;
    switch (op) {
      case 1: f = U ? (x, y) => sat(x + y, 0n, uhi) : (x, y) => sat(S(x) + S(y), lo, hi); break;                  // SQADD, UQADD
      case 2: f = U ? (x, y) => (x + y + 1n) >> 1n : (x, y) => (S(x) + S(y) + 1n) >> 1n; break;                    // SRHADD, URHADD
      case 5: f = U ? (x, y) => sat(x - y, 0n, uhi) : (x, y) => sat(S(x) - S(y), lo, hi); break;                  // SQSUB, UQSUB
      case 6: f = U ? (x, y) => x > y ? -1n : 0n : (x, y) => S(x) > S(y) ? -1n : 0n; break;                      // CMGT, CMHI
      case 7: f = U ? (x, y) => x >= y ? -1n : 0n : (x, y) => S(x) >= S(y) ? -1n : 0n; break;                    // CMGE, CMHS
      case 8: f = (x, y) => {                                                   // SSHL, USHL: độ dịch là byte thấp có dấu của làn y
        const s = Number(sint(y & 0xffn, 8)), v = U ? x : S(x);
        if (s >= 0) return s >= e ? 0n : v << BigInt(s);
        return -s >= e ? (U ? 0n : (v < 0n ? -1n : 0n)) : v >> BigInt(-s);
      }; break;
      case 12: f = U ? (x, y) => x > y ? x : y : (x, y) => S(x) > S(y) ? x : y; break;                             // SMAX, UMAX
      case 13: f = U ? (x, y) => x < y ? x : y : (x, y) => S(x) < S(y) ? x : y; break;                             // SMIN, UMIN
      case 16: f = U ? (x, y) => x - y : (x, y) => x + y; break;                                                   // ADD, SUB
      case 17: f = U ? (x, y) => x === y ? -1n : 0n : (x, y) => (x & y) ? -1n : 0n; break;                         // CMTST, CMEQ
      case 19: if (U || size === 3) this.bad(i, pc); f = (x, y) => x * y; break;                                   // MUL
      case 22: if (size === 0 || size === 3) this.bad(i, pc);                                                      // SQDMULH, SQRDMULH
        f = (x, y) => sat((2n * S(x) * S(y) + (U ? 1n << BigInt(e - 1) : 0n)) >> BigInt(e), lo, hi); break;
      case 23: {                                                                // ADDP: cộng từng cặp của Vn rồi của Vm
        if (U) this.bad(i, pc);
        const r = []; for (let k = 0; k < L; k++) { const src = k < L / 2 ? a : b, j = 2 * (k % (L / 2)); r.push(lane(src, e, j) + lane(src, e, j + 1)); }
        return out(fromLanes(r, e));
      }
      default: this.bad(i, pc);
    }
    const r = []; for (let k = 0; k < L; k++) r.push(f(lane(a, e, k), lane(b, e, k)));
    out(fromLanes(r, e));
  }
  // hai thanh ghi, các lệnh một ngôi
  simd2(i, pc, Q, U, size, Rd, Rn, W, out) {
    const op = bits(i, 16, 12), a = this.V(Rn) & mask(W), e = 8 << size;
    if (op === 2) {                                                             // SADDLP, UADDLP
      if (size === 3) this.bad(i, pc);
      const r = []; for (let k = 0; k < W / (2 * e); k++) { const x = lane(a, e, 2 * k), y = lane(a, e, 2 * k + 1); r.push(U ? x + y : sint(x, e) + sint(y, e)); }
      return out(fromLanes(r, 2 * e));
    }
    if (op === 5 && size === 0) {                                               // CNT, NOT
      if (U) return out(~a & mask(W));
      const r = []; for (let k = 0; k < W / 8; k++) { let x = lane(a, 8, k), c = 0n; while (x) { c += x & 1n; x >>= 1n; } r.push(c); }
      return out(fromLanes(r, 8));
    }
    if (op === 11) {                                                            // ABS, NEG (quấn vòng, không bão hoà)
      if (size === 3 && !Q) this.bad(i, pc);
      const r = []; for (let k = 0; k < W / e; k++) { const x = sint(lane(a, e, k), e); r.push(U ? -x : x < 0n ? -x : x); }
      return out(fromLanes(r, e));
    }
    if (op === 18 || op === 20) {                                               // XTN, SQXTUN, SQXTN, UQXTN (Q = 1: ghi nửa cao, giữ nửa thấp)
      if (size === 3) this.bad(i, pc);
      const src = this.V(Rn), r = [], e2 = 2 * e;
      const lo = -(1n << BigInt(e - 1)), hi = (1n << BigInt(e - 1)) - 1n, uhi = mask(e);
      for (let k = 0; k < 64 / e; k++) {
        const x = lane(src, e2, k), s = sint(x, e2);
        r.push(op === 18 ? (U ? (s < 0n ? 0n : s > uhi ? uhi : s) : x) : U ? (x > uhi ? uhi : x) : (s < lo ? lo : s > hi ? hi : s));
      }
      const v = fromLanes(r, e);
      if (Q) this.setV(Rd, (this.V(Rd) & M64) | (v << 64n)); else this.setV(Rd, v, false);
      return;
    }
    if (op >= 12) return this.simd2f(i, pc, Q, U, size, Rd, Rn, W, out, op);
    this.bad(i, pc);
  }
  // hai thanh ghi, số thực: size<1> chọn lệnh, size<0> chọn f32/f64 (chỉ các lệnh bộ dịch dùng)
  simd2f(i, pc, Q, U, size, Rd, Rn, W, out, op) {
    const sz = size & 1, hiBit = size >> 1, src = this.V(Rn);
    if (!hiBit && (op === 22 || op === 23)) {                                   // FCVTN (f64 -> f32, Q = 0 ghi nửa thấp), FCVTL (f32 -> f64)
      if (U || !sz || Q) this.bad(i, pc);
      const r = [];
      if (op === 22) { for (let k = 0; k < 2; k++) r.push(fpConv(FD, FS, lane(src, 64, k))); this.setV(Rd, fromLanes(r, 32), false); }
      else { for (let k = 0; k < 2; k++) r.push(fpConv(FS, FD, lane(src, 32, k))); this.setV(Rd, fromLanes(r, 64)); }
      return;
    }
    const e = sz ? 64 : 32, F = sz ? FD : FS, a = src & mask(W);
    if (sz && !Q) this.bad(i, pc);
    const key = `${U}${hiBit}${op}`;
    const UN = { "0024": 8, "0124": 9, "0025": 10, "0125": 11, "1131": 3 };     // FRINTN FRINTP FRINTM FRINTZ FSQRT
    let f;
    if (UN[key] !== undefined) f = x => fpUn(F, UN[key], x);
    else if (key === "0115") f = x => x & ~F.SIGN;                              // FABS: chỉ xoá bit dấu, kể cả NaN
    else if (key === "1115") f = x => x ^ F.SIGN;                               // FNEG
    else if (key === "0127" || key === "1127") f = x => fpToInt(F, x, !U, e);   // FCVTZS, FCVTZU (bão hoà, NaN ra 0)
    else if (key === "0029" || key === "1029") f = x => F.fromInt(U ? x : sint(x, e));   // SCVTF, UCVTF
    else this.bad(i, pc);
    const r = []; for (let k = 0; k < W / e; k++) r.push(f(lane(a, e, k)) & mask(e));
    out(fromLanes(r, e));
  }
  // Lệnh số thực vô hướng (s = f32, d = f64), theo mã giả FPAdd, FPMin, FPRoundInt, FPCompare, FPToFixed, FixedToFP
  // trong sách Arm, với FPCR mặc định của Linux: làm tròn gần nhất chẵn, không xả số dưới chuẩn (FZ = 0), DN = 0.
  fp(i, pc) {
    const t = bits(i, 23, 22), Rd = i & 31, Rn = (i >>> 5) & 31, Rm = (i >>> 16) & 31;
    if (t > 1) this.bad(i, pc);
    const W = t ? 64 : 32, F = t ? FD : FS;
    const rd = r => this.f[r] & mask(W), wr = v => { this.f[Rd] = v & mask(W); this.fh[Rd] = 0n; };
    if (bits(i, 15, 10) === 0) {                                                // đổi giữa số thực và số nguyên
      const sf = i >>> 31, rmode = bits(i, 20, 19), op = bits(i, 18, 16), N = sf ? 64 : 32;
      if (bits(i, 30, 29)) this.bad(i, pc);
      if (rmode === 0 && op === 6 && W === N) { this.set(Rd, sf === 1, rd(Rn)); return; }          // FMOV Wd/Xd, Sn/Dn
      if (rmode === 0 && op === 7 && W === N) { wr(this.get(Rn, sf === 1)); return; }               // FMOV Sd/Dd, Wn/Xn
      if (rmode === 0 && (op === 2 || op === 3)) {                                                  // SCVTF, UCVTF
        let v = this.get(Rn, sf === 1); if (op === 2) v = sint(v, N);
        wr(F.fromInt(v)); return;
      }
      if (rmode === 3 && (op === 0 || op === 1)) {                                                  // FCVTZS, FCVTZU
        this.set(Rd, sf === 1, BigInt.asUintN(64, fpToInt(F, rd(Rn), op === 0, N))); return;
      }
      this.bad(i, pc);
    }
    if (bits(i, 31, 29)) this.bad(i, pc);
    if (bits(i, 14, 10) === 0b10000) {                                          // một nguồn
      const op = bits(i, 20, 15), a = rd(Rn);
      if (op === 0) return wr(a);                                               // FMOV
      if (op === 1) return wr(a & ~F.SIGN);                                     // FABS: chỉ xoá bit dấu, kể cả NaN
      if (op === 2) return wr(a ^ F.SIGN);                                      // FNEG
      if (op === 4 || op === 5) {                                               // FCVT đổi độ chính xác
        const to = op === 4 ? FS : FD;
        if (to === F) this.bad(i, pc);
        this.f[Rd] = fpConv(F, to, a); this.fh[Rd] = 0n; return;
      }
      const r = fpUn(F, op, a);
      if (r === null) this.bad(i, pc);
      return wr(r);
    }
    if (bits(i, 13, 10) === 0b1000 && bits(i, 15, 14) === 0) {                  // FCMP, FCMPE
      const op2 = i & 31; if (op2 & 7) this.bad(i, pc);
      const a = rd(Rn), b = op2 & 8 ? 0n : rd(Rm);
      let f;
      if (F.isNaN(a) || F.isNaN(b)) f = 0b0011;
      else { const x = F.num(a), y = F.num(b); f = x === y ? 0b0110 : x < y ? 0b1000 : 0b0010; }
      this.n = !!(f & 8); this.z = !!(f & 4); this.c = !!(f & 2); this.v = !!(f & 1); return;
    }
    if (bits(i, 11, 10) === 0b10) {                                             // hai nguồn
      const op = bits(i, 15, 12);
      if (op > 7) this.bad(i, pc);
      return wr(fpBin(F, op, rd(Rn), rd(Rm)));
    }
    this.bad(i, pc);
  }
  svc() {
    const r = this.os.call(Number(this.x[8]), this.x.slice(0, 6));
    if (r && r.exit !== undefined) return r.exit;
    if (r && r.signal) { this.signal = r.signal; return null; }
    this.x[0] = BigInt.asUintN(64, BigInt(r));
  }
}

// ---------------- Lớp hệ điều hành giả lập ----------------
// Chỉ đủ cho phần chạy WASI của src/arm64-wasi.js. Bảng fd riêng: 0, 1, 2 là ổ cắm luồng UNIX giả (như khi Node
// chạy chương trình con với stdio "pipe": libuv dùng socketpair); tệp và thư mục mở thật bằng fs của Node (đọc ghi
// theo vị trí do bộ giả lập giữ), lời gọi *at ghép chuỗi "đường thư mục/đường tương đối" rồi gọi fs (bộ dịch đã
// tự đi các liên kết mềm, phần cuối có O_NOFOLLOW). Lỗi của fs trả nguyên errno âm của Linux.
// Giới hạn đã biết (bài thử tránh): đặt giờ qua fs chỉ chính xác tới số thực double; ppoll không chờ thật quá 2 giây;
// kill chỉ biết tín hiệu bị bỏ qua mặc định (CHLD, CONT, URG, WINCH), SIGPIPE (đã đặt bỏ qua) và tín hiệu kết thúc.
const fsm = require("fs");
const OFL = { CREAT: 0x40, EXCL: 0x80, TRUNC: 0x200, APPEND: 0x400, NONBLOCK: 0x800, DSYNC: 0x1000, DIRECTORY: 0x4000, NOFOLLOW: 0x8000, SYNC: 0x101000 };
const E = n => -n;                                                           // errno âm như lời gọi hệ thống Linux
const errno = e => (typeof e.errno === "number" && e.errno < 0 ? e.errno : -5);
const SIGNAME = { 1: "SIGHUP", 2: "SIGINT", 3: "SIGQUIT", 4: "SIGILL", 5: "SIGTRAP", 6: "SIGABRT", 7: "SIGBUS", 8: "SIGFPE", 9: "SIGKILL", 10: "SIGUSR1",
  11: "SIGSEGV", 12: "SIGUSR2", 13: "SIGPIPE", 14: "SIGALRM", 15: "SIGTERM", 16: "SIGSTKFLT", 24: "SIGXCPU", 25: "SIGXFSZ", 26: "SIGVTALRM", 27: "SIGPROF", 29: "SIGIO", 30: "SIGPWR", 31: "SIGSYS" };
class Os {
  constructor(cpu, opts) {
    this.cpu = cpu; this.mem = cpu.mem; this.cwd = opts.cwd || process.cwd();
    this.fds = new Map([0, 1, 2].map(n => [n, { kind: "sock", n }]));
    this.pid = 4242;
  }
  cstr(a) { const b = []; for (let k = 0; ; k++) { const c = this.mem.r8(a + k); if (!c) break; b.push(c); if (k > 65536) break; } return Buffer.from(b); }
  at(dirfd, a) {                                                             // đường máy cho lời gọi *at
    const p = this.cstr(a);
    if (!p.length) return { err: E(2) };
    if (p[0] === 47) return { p };
    const d = BigInt.asIntN(64, dirfd) === -100n ? { kind: "node", dir: true, path: Buffer.from(this.cwd) } : this.fds.get(Number(dirfd));
    if (!d || d.kind !== "node") return { err: d ? E(20) : E(9) };
    if (!d.dir) return { err: E(20) };
    return { p: Buffer.concat([d.path, Buffer.from("/"), p]) };
  }
  newfd(e) { let n = 0; while (this.fds.has(n)) n++; this.fds.set(n, e); return n; }
  ent(fd) { return this.fds.get(Number(BigInt.asUintN(32, fd))); }
  iov(a, n) { const o = []; for (let k = 0; k < n; k++) o.push([Number(this.mem.read(a + 16 * k, 8)), Number(this.mem.read(a + 16 * k + 8, 8))]); return o; }
  stat(a, st) {                                                              // struct stat của aarch64 (128 byte)
    const w = (o, n, v) => this.mem.write(a + o, n, BigInt.asUintN(n * 8, BigInt(v)));
    for (let k = 0; k < 128; k++) this.mem.w8(a + k, 0);
    w(0, 8, st.dev); w(8, 8, st.ino); w(16, 4, st.mode); w(20, 4, st.nlink); w(24, 4, st.uid); w(28, 4, st.gid); w(32, 8, st.rdev);
    w(48, 8, st.size); w(56, 4, st.blksize); w(64, 8, st.blocks);
    for (const [o, ns] of [[72, st.atimeNs], [88, st.mtimeNs], [104, st.ctimeNs]]) { w(o, 8, ns / 1000000000n); w(o + 8, 8, ns % 1000000000n); }
  }
  sockStat() { return { dev: 8n, ino: 1000n, mode: 0xc1ffn, nlink: 1n, uid: 0n, gid: 0n, rdev: 0n, size: 0n, blksize: 4096n, blocks: 0n, atimeNs: 0n, mtimeNs: 0n, ctimeNs: 0n }; }
  readStdin(dst, n) { const k = Math.min(n, this.cpu.stdin.length - this.cpu.inPos); this.mem.set(dst, this.cpu.stdin.subarray(this.cpu.inPos, this.cpu.inPos + k)); this.cpu.inPos += k; return k; }
  sockWrite(e, bytes) { if (e.n === 2) this.cpu.err.push(bytes); else if (e.n === 1) this.cpu.out.push(bytes); return bytes.length; }   // ghi vào fd 0: bên kia không đọc
  // đọc/ghi tệp theo danh sách iovec; pos = null thì dùng và dời vị trí của fd
  fileIO(e, list, write, pos) {
    let total = 0, p = pos === null ? e.pos : pos;
    if (write && (e.flags & OFL.APPEND)) p = Number(fsm.fstatSync(e.nfd).size);   // O_APPEND: luôn ghi cuối (cả pwritev, như Linux)
    for (const [base, len] of list) {
      if (!len) continue;
      if (write) { const b = Buffer.from(this.mem.bytes(base, len)); const k = fsm.writeSync(e.nfd, b, 0, len, p); total += k; p += k; if (k < len) break; }
      else { const b = Buffer.alloc(len); const k = fsm.readSync(e.nfd, b, 0, len, p); this.mem.set(base, b.subarray(0, k)); total += k; p += k; if (k < len) break; }
    }
    if (pos === null) e.pos = p;
    return total;
  }
  call(nr, x) {
    const a = k => x[k], n = k => Number(x[k]), s64 = k => BigInt.asIntN(64, x[k]);
    try {
      switch (nr) {
        case 63: case 64: case 65: case 66: case 69: case 70: {               // read, write, readv, writev, preadv, pwritev
          const e = this.ent(a(0));
          if (!e) return E(9);
          const write = nr === 64 || nr === 66 || nr === 70;
          let list = nr <= 64 ? [[n(1), n(2)]] : (n(2) > 1024 ? null : this.iov(n(1), n(2)));
          if (!list) return E(22);
          if (e.kind === "sock") {
            if (nr >= 69) return E(29);
            let t = 0;
            for (const [b, l] of list) {
              if (write) t += this.sockWrite(e, this.mem.bytes(b, l));
              else { const k = this.readStdin(b, l); t += k; if (k < l) break; }
            }
            return t;
          }
          if (nr >= 69 && s64(3) < 0n) return E(22);
          return this.fileIO(e, list, write, nr >= 69 ? n(3) : null);
        }
        case 25: {                                                            // fcntl: F_GETFL 3, F_SETFL 4
          const e = this.ent(a(0)); if (!e) return E(9);
          if (n(1) === 3) return e.kind === "sock" ? 2 : (e.flags & ~(OFL.CREAT | OFL.EXCL | OFL.TRUNC | OFL.NOFOLLOW | 0x80000)) | 0x20000;
          if (n(1) === 4) { const ch = OFL.APPEND | OFL.NONBLOCK; e.flags = (e.flags & ~ch) | (n(2) & ch); return 0; }
          return E(22);
        }
        case 29: return this.ent(a(0)) ? E(25) : E(9);                        // ioctl: không có tty
        case 34: { const r = this.at(a(0), n(1)); if (r.err) return r.err; fsm.mkdirSync(r.p, n(2) & 0o7777); return 0; }
        case 35: { const r = this.at(a(0), n(1)); if (r.err) return r.err; if (n(2) & 0x200) fsm.rmdirSync(r.p); else fsm.unlinkSync(r.p); return 0; }
        case 36: { const t = this.cstr(n(0)); const r = this.at(a(1), n(2)); if (r.err) return r.err; fsm.symlinkSync(t, r.p); return 0; }
        case 37: { const o = this.at(a(0), n(1)); if (o.err) return o.err; const w = this.at(a(2), n(3)); if (w.err) return w.err; fsm.linkSync(o.p, w.p); return 0; }
        case 276: { if (n(4)) return E(22); const o = this.at(a(0), n(1)); if (o.err) return o.err; const w = this.at(a(2), n(3)); if (w.err) return w.err; fsm.renameSync(o.p, w.p); return 0; }
        case 46: { const e = this.ent(a(0)); if (!e) return E(9); if (e.kind === "sock") return E(22); if (s64(1) < 0n) return E(22); fsm.ftruncateSync(e.nfd, n(1)); return 0; }
        case 56: {                                                            // openat(dirfd, đường, cờ, quyền)
          const r = this.at(a(0), n(1)); if (r.err) return r.err;
          const f = n(2), C = fsm.constants;
          let hf = (f & 3) | (f & OFL.CREAT ? C.O_CREAT : 0) | (f & OFL.EXCL ? C.O_EXCL : 0) | (f & OFL.TRUNC ? C.O_TRUNC : 0) |
            (f & OFL.DIRECTORY ? C.O_DIRECTORY : 0) | (f & OFL.NOFOLLOW ? C.O_NOFOLLOW : 0) | ((f & OFL.SYNC) === OFL.SYNC ? C.O_SYNC : f & OFL.DSYNC ? C.O_DSYNC : 0);
          const nfd = fsm.openSync(r.p, hf, n(3) & 0o7777);
          const dir = fsm.fstatSync(nfd).isDirectory();
          return this.newfd({ kind: "node", nfd, path: r.p, dir, flags: f, pos: 0 });
        }
        case 57: { const e = this.ent(a(0)); if (!e) return E(9); this.fds.delete(Number(BigInt.asUintN(32, a(0)))); if (e.kind === "node") fsm.closeSync(e.nfd); return 0; }
        case 61: {                                                            // getdents64(fd, buf, n)
          const e = this.ent(a(0)); if (!e) return E(9);
          if (e.kind !== "node" || !e.dir) return E(20);
          if (!e.dents) {
            const DT = st => st.isFIFO() ? 1 : st.isCharacterDevice() ? 2 : st.isDirectory() ? 4 : st.isBlockDevice() ? 6 : st.isFile() ? 8 : st.isSymbolicLink() ? 10 : st.isSocket() ? 12 : 0;
            const one = name => { const st = fsm.lstatSync(Buffer.concat([e.path, Buffer.from("/"), name]), { bigint: true }); return { name, ino: st.ino, type: DT(st) }; };
            e.dents = [one(Buffer.from(".")), one(Buffer.from(".."))];
            const d = fsm.opendirSync(e.path, { encoding: "buffer" }); let de;
            while ((de = d.readSync()) !== null) e.dents.push(one(de.name));
            d.closeSync(); e.dpos = 0;
          }
          let off = 0;
          while (e.dpos < e.dents.length) {
            const d = e.dents[e.dpos], rl = (19 + d.name.length + 1 + 7) & ~7;
            if (off + rl > n(2)) break;
            const b = n(1) + off;
            for (let k = 0; k < rl; k++) this.mem.w8(b + k, 0);
            this.mem.write(b, 8, d.ino); this.mem.write(b + 8, 8, BigInt(e.dpos + 1)); this.mem.write(b + 16, 2, BigInt(rl)); this.mem.w8(b + 18, d.type);
            this.mem.set(b + 19, d.name); off += rl; e.dpos++;
          }
          if (!off && e.dpos < e.dents.length) return E(22);
          return off;
        }
        case 62: {                                                            // lseek
          const e = this.ent(a(0)); if (!e) return E(9);
          if (e.kind === "sock") return E(29);
          if (e.dir) { if (n(2) === 0 && s64(1) === 0n) { e.dents = null; e.pos = 0; return 0; } return E(22); }
          const w = n(2), base = w === 0 ? 0n : w === 1 ? BigInt(e.pos) : w === 2 ? fsm.fstatSync(e.nfd, { bigint: true }).size : null;
          if (base === null) return E(22);
          const np = base + s64(1); if (np < 0n) return E(22);
          e.pos = Number(np); return np;
        }
        case 73: {                                                            // ppoll(fds, n, tmo, mask, cỡ)
          const fds = n(0), cnt = n(1); let ready = 0;
          for (let k = 0; k < cnt; k++) {
            const p = fds + 8 * k, fd = BigInt.asIntN(32, this.mem.read(p, 4)), ev = Number(this.mem.read(p + 4, 2));
            let re = 0;
            if (fd >= 0n) {
              const e = this.ent(fd);
              if (!e) re = 0x20;
              else if (e.kind === "sock") re = ev & (e.n === 0 ? 1 : 4);
              else re = ev & 5;
            }
            this.mem.write(p + 6, 2, BigInt(re)); if (re) ready++;
          }
          if (!ready && n(2)) {
            const ms = Number(this.mem.read(n(2), 8)) * 1000 + Number(this.mem.read(n(2) + 8, 8)) / 1e6;
            if (ms > 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Math.min(ms, 2000));
          }
          return ready;
        }
        case 78: {                                                            // readlinkat
          const r = this.at(a(0), n(1)); if (r.err) return r.err;
          if (BigInt.asIntN(64, a(3)) <= 0n) return E(22);
          const t = fsm.readlinkSync(r.p, { encoding: "buffer" }), k = Math.min(t.length, n(3));
          this.mem.set(n(2), t.subarray(0, k)); return k;
        }
        case 79: { const r = this.at(a(0), n(1)); if (r.err) return r.err; this.stat(n(2), (n(3) & 0x100 ? fsm.lstatSync : fsm.statSync)(r.p, { bigint: true })); return 0; }
        case 80: { const e = this.ent(a(0)); if (!e) return E(9); this.stat(n(1), e.kind === "sock" ? this.sockStat() : fsm.fstatSync(e.nfd, { bigint: true })); return 0; }
        case 82: case 83: { const e = this.ent(a(0)); if (!e) return E(9); if (e.kind === "sock") return E(22); (nr === 82 ? fsm.fsyncSync : fsm.fdatasyncSync)(e.nfd); return 0; }
        case 88: {                                                            // utimensat(dirfd, đường|0, giờ, cờ)
          let st, set;
          const t = [0, 1].map(k => [this.mem.read(n(2) + 16 * k, 8), this.mem.read(n(2) + 16 * k + 8, 8)]);
          if (t[0][1] === 0x3ffffffen && t[1][1] === 0x3ffffffen) return 0;     // fs/utimes.c: cả hai UTIME_OMIT thì không tra đường, không xét fd
          if (n(1) === 0) {
            const e = this.ent(a(0)); if (!e) return E(9);
            if (e.kind === "sock") return E(9);
            st = fsm.fstatSync(e.nfd, { bigint: true }); set = (x, y) => fsm.futimesSync(e.nfd, x, y);
          } else {
            const r = this.at(a(0), n(1)); if (r.err) return r.err;
            const nf = n(3) & 0x100;
            st = (nf ? fsm.lstatSync : fsm.statSync)(r.p, { bigint: true }); set = (x, y) => (nf ? fsm.lutimesSync : fsm.utimesSync)(r.p, x, y);
          }
          for (const [, ns] of t) if (ns >= 1000000000n && ns !== 0x3fffffffn && ns !== 0x3ffffffen) return E(22);
          const sec = ([sc, ns], old) => ns === 0x3fffffffn ? Date.now() / 1000 : ns === 0x3ffffffen ? Number(old) / 1e9 : Number(sc) + Number(ns) / 1e9;
          set(sec(t[0], st.atimeNs), sec(t[1], st.mtimeNs)); return 0;
        }
        case 129: {                                                           // kill(pid, sig)
          if (n(0) !== this.pid) return E(3);
          const sg = n(1);
          if (sg === 0 || sg === 13 || sg === 17 || sg === 18 || sg === 23 || sg === 28) return 0;
          if (sg >= 19 && sg <= 22) throw new Error("bộ giả lập không có tín hiệu dừng tiến trình");
          if (!SIGNAME[sg]) return E(22);
          return { signal: SIGNAME[sg] };
        }
        case 172: return this.pid;
        case 209: {                                                           // getsockopt(fd, SOL_SOCKET, SO_TYPE, val, len)
          const e = this.ent(a(0)); if (!e) return E(9); if (e.kind !== "sock") return E(88);
          if (n(1) !== 1 || n(2) !== 3) return E(92);
          this.mem.write(n(3), 4, 1n); this.mem.write(n(4), 4, 4n); return 0;
        }
        case 204: { const e = this.ent(a(0)); if (!e) return E(9); if (e.kind !== "sock") return E(88); this.mem.write(n(1), 2, 1n); this.mem.write(n(2), 4, 2n); return 0; }
        case 210: { const e = this.ent(a(0)); if (!e) return E(9); if (e.kind !== "sock") return E(88); return n(1) > 2 ? E(22) : 0; }
        case 242: { const e = this.ent(a(0)); if (!e) return E(9); return e.kind !== "sock" ? E(88) : E(22); }
        case 211: case 212: {                                                 // sendmsg / recvmsg(fd, msghdr, cờ)
          const e = this.ent(a(0)); if (!e) return E(9); if (e.kind !== "sock") return E(88);
          const h = n(1), list = this.iov(Number(this.mem.read(h + 16, 8)), Number(this.mem.read(h + 24, 8)));
          let t = 0;
          for (const [b, l] of list) {
            if (nr === 211) t += this.sockWrite(e, this.mem.bytes(b, l));
            else { if (e.n !== 0) break; const k = this.readStdin(b, l); t += k; if (k < l) break; }
          }
          if (nr === 212) this.mem.write(h + 48, 4, 0n);
          return t;
        }
        case 223: {                                                           // fadvise64(fd, off, len, advice)
          const e = this.ent(a(0)); if (!e) return E(9);
          if (e.kind === "sock") return E(29);
          if (n(3) > 5 || s64(2) < 0n) return E(22);
          return 0;
        }
        case 113: case 114: {                                                 // clock_gettime / clock_getres(id, ts)
          // Linux nhận đồng hồ 0..7 và 11 (TAI); 8, 9 tuỳ phần cứng nên coi như không có. Giữ giống Linux để bộ dịch
          // phải tự chặn số > 3 (WASI chỉ có 0..3), bài so không dựa vào bộ giả lập từ chối hộ.
          const id = a(0);
          if (id > 11n || id === 8n || id === 9n || id === 10n) return E(22);
          const wall = id === 0n || id === 5n || id === 11n, cpu = id === 2n || id === 3n;
          let ns = id === 5n || id === 6n ? 4000000n : 1n;                    // đồng hồ "coarse": độ phân giải 1 tick (giả sử HZ = 250)
          if (nr === 113) ns = wall ? BigInt(Date.now()) * 1000000n : cpu ? BigInt(process.cpuUsage().user) * 1000n : process.hrtime.bigint();
          this.mem.write(n(1), 8, ns / 1000000000n); this.mem.write(n(1) + 8, 8, ns % 1000000000n); return 0;
        }
        case 278: { const b = new Uint8Array(n(1)); require("crypto").randomFillSync(b); this.mem.set(n(0), b); return n(1); }   // getrandom
        case 124: case 134: return 0;                                         // sched_yield; rt_sigaction (bộ giả lập không có tín hiệu)
        case 93: case 94: return { exit: Number(a(0) & 0xffn) };
      }
    } catch (e) {
      if (e && typeof e.errno === "number") return errno(e);
      throw e;
    }
    throw new Error(`lời gọi hệ thống ${nr} chưa hỗ trợ`);
  }
}

const cat = arr => { const n = arr.reduce((s, b) => s + b.length, 0), o = new Uint8Array(n); let k = 0; for (const b of arr) { o.set(b, k); k += b.length; } return o; };
function run(elf, opts = {}) {
  const cpu = new Cpu(elf instanceof Uint8Array ? elf : new Uint8Array(elf), opts);
  const code = cpu.run();
  return { code, signal: cpu.signal || null, stdout: cat(cpu.out), stderr: cat(cpu.err), steps: cpu.steps };
}

module.exports = { run, Cpu, decodeBitMasks };

if (require.main === module) {
  const fs = require("fs");
  const elf = fs.readFileSync(process.argv[2]);
  let stdin = new Uint8Array(0);
  try { stdin = fs.readFileSync(0); } catch { /* không có đầu vào */ }
  const r = run(elf, { stdin });
  process.stdout.write(r.stdout); process.stderr.write(r.stderr);
  process.exitCode = r.code;
}
