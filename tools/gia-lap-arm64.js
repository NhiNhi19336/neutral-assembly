// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Bộ giả lập ARM64 (AArch64) nhỏ để chạy tệp ELF tĩnh do LLVM (clang + ld.lld) dịch ra, trên máy không phải ARM.
// Chỉ có chế độ người dùng Linux: nạp ELF, chạy lệnh số nguyên, số thực vô hướng (thanh ghi s, d), nạp/ghi bộ nhớ, rẽ nhánh, và các lời gọi hệ thống
// read (63), write (64), readv (65), writev (66), exit (93), exit_group (94), clock_gettime (113), clock_getres (114),
// sched_yield (124), rt_sigaction (134, không làm gì), getrandom (278). Gặp lệnh chưa biết thì dừng và báo rõ mã lệnh, không đoán.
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

class Cpu {
  constructor(elf, opts = {}) {
    this.mem = new Mem();
    this.x = new Array(31).fill(0n); this.sp = 0n; this.pc = 0;
    this.f = new Array(32).fill(0n);                                           // 64 bit thấp của v0..v31 (chỉ dùng s, d)
    this.n = this.z = this.c = this.v = false;
    this.stdin = opts.stdin || new Uint8Array(0); this.inPos = 0;
    this.out = []; this.err = []; this.steps = 0; this.maxSteps = opts.maxSteps || 2e8;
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
      if ((i >>> 26) & 1) {                                                     // LDR/STR thanh ghi s, d (độ lệch không dấu)
        const size = bits(i, 31, 30), opc = bits(i, 23, 22), Rt = i & 31;
        if (bits(i, 29, 24) !== 0b111101 || size < 2 || opc > 1) this.bad(i, pc);
        const bytes = 1 << size, a = Number(this.get(Rn, true, true)) + bits(i, 21, 10) * bytes;
        if (opc) this.f[Rt] = this.mem.read(a, bytes);                          // ghi s xoá phần trên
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
    this.bad(i, pc);
  }
  // Lệnh số thực vô hướng (s = f32, d = f64), theo mã giả FPAdd, FPMin, FPRoundInt, FPCompare, FPToFixed, FixedToFP
  // trong sách Arm, với FPCR mặc định của Linux: làm tròn gần nhất chẵn, không xả số dưới chuẩn (FZ = 0), DN = 0.
  fp(i, pc) {
    const t = bits(i, 23, 22), Rd = i & 31, Rn = (i >>> 5) & 31, Rm = (i >>> 16) & 31;
    if (t > 1) this.bad(i, pc);
    const W = t ? 64 : 32, F = t ? FD : FS;
    const rd = r => this.f[r] & mask(W), wr = v => { this.f[Rd] = v & mask(W); };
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
        const b = rd(Rn);
        if (F.isNaN(b)) { this.set(Rd, sf === 1, 0n); return; }
        const x = F.num(b);
        const lo = op === 0 ? -(1n << BigInt(N - 1)) : 0n, hi = op === 0 ? (1n << BigInt(N - 1)) - 1n : (1n << BigInt(N)) - 1n;
        let v = x === Infinity ? hi : x === -Infinity ? lo : BigInt(Math.trunc(x));
        if (v < lo) v = lo; if (v > hi) v = hi;
        this.set(Rd, sf === 1, BigInt.asUintN(64, v)); return;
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
        let r;
        if (F.isNaN(a)) {                                                       // giữ dấu và các bit phân số cao nhất, bật bit yên
          const sign = (a & F.SIGN) !== 0n, frac = a & F.FRAC;
          const f2 = to === FD ? frac << 29n : frac >> 29n;
          r = (sign ? to.SIGN : 0n) | to.EXP | to.QUIET | f2;
        } else r = to.bits(F.num(a));                                           // f32 -> f64 đúng; f64 -> f32 làm tròn một lần
        this.f[Rd] = r; return;
      }
      if (F.isNaN(a)) return wr(F.quiet(a));
      const x = F.num(a);
      if (op === 3) return wr(x < 0 ? F.DNAN : F.bits(Math.sqrt(x)));            // FSQRT (-0 cho -0)
      const rint = { 8: roundEven, 9: Math.ceil, 10: Math.floor, 11: Math.trunc, 12: roundAway }[op];
      if (!rint) this.bad(i, pc);
      let y = rint(x); if (y === 0) y = (a & F.SIGN) ? -0 : 0;                  // giữ dấu của số không
      return wr(F.bits(y));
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
      let a = rd(Rn), b = rd(Rm);
      if (op > 7) this.bad(i, pc);
      if (op >= 6) {                                                            // FMAXNM, FMINNM: NaN yên nhường số kia
        const qa = F.isNaN(a) && !F.isSNaN(a), qb = F.isNaN(b) && !F.isSNaN(b), inf = op === 6 ? F.SIGN | F.EXP : F.EXP;
        if (qa && !qb) a = inf; else if (qb && !qa) b = inf;
      }
      const nan = F.processNaNs(a, b);
      if (nan !== null) return wr(nan);
      const x = F.num(a), y = F.num(b);
      let r;
      if (op === 0) r = x * y; else if (op === 1) r = x / y; else if (op === 2) r = x + y; else if (op === 3) r = x - y;
      else r = op === 4 || op === 6 ? Math.max(x, y) : Math.min(x, y);         // Math.max/min coi -0 < +0, như FMAX/FMIN
      return wr(Number.isNaN(r) ? F.DNAN : F.bits(r));                          // inf-inf, 0*inf, 0/0: NaN mặc định
    }
    this.bad(i, pc);
  }
  svc() {
    const nr = Number(this.x[8]), a0 = this.x[0], a1 = Number(this.x[1]), a2 = Number(this.x[2]);
    if (nr === 64) {                                                            // write(fd, buf, n)
      const b = this.mem.bytes(a1, a2);
      if (a0 === 1n) this.out.push(b); else if (a0 === 2n) this.err.push(b); else { this.x[0] = BigInt.asUintN(64, -9n); return; }
      this.x[0] = BigInt(a2); return;
    }
    if (nr === 63) {                                                            // read(fd, buf, n)
      if (a0 !== 0n) { this.x[0] = BigInt.asUintN(64, -9n); return; }
      const k = Math.min(a2, this.stdin.length - this.inPos);
      this.mem.set(a1, this.stdin.subarray(this.inPos, this.inPos + k)); this.inPos += k; this.x[0] = BigInt(k); return;
    }
    if (nr === 65 || nr === 66) {                                              // readv/writev(fd, iov, n): iovec 16 byte
      if (a2 > 1024) { this.x[0] = BigInt.asUintN(64, -22n); return; }
      let total = 0;
      for (let k = 0; k < a2; k++) {
        const base = Number(this.mem.read(a1 + 16 * k, 8)), len = Number(this.mem.read(a1 + 16 * k + 8, 8));
        if (nr === 66) {
          if (a0 !== 1n && a0 !== 2n) { this.x[0] = BigInt.asUintN(64, -9n); return; }
          (a0 === 1n ? this.out : this.err).push(this.mem.bytes(base, len)); total += len;
        } else {
          if (a0 !== 0n) { this.x[0] = BigInt.asUintN(64, -9n); return; }
          const n = Math.min(len, this.stdin.length - this.inPos);
          this.mem.set(base, this.stdin.subarray(this.inPos, this.inPos + n)); this.inPos += n; total += n;
          if (n < len) break;
        }
      }
      this.x[0] = BigInt(total); return;
    }
    if (nr === 113 || nr === 114) {                                            // clock_gettime / clock_getres(id, ts)
      if (a0 > 3n) { this.x[0] = BigInt.asUintN(64, -22n); return; }
      let ns = 1n;
      if (nr === 113) ns = a0 === 0n ? BigInt(Date.now()) * 1000000n : a0 === 1n ? process.hrtime.bigint() : BigInt(process.cpuUsage().user) * 1000n;
      this.mem.write(a1, 8, ns / 1000000000n); this.mem.write(a1 + 8, 8, ns % 1000000000n); this.x[0] = 0n; return;
    }
    if (nr === 278) { const b = new Uint8Array(a1); require("crypto").randomFillSync(b); this.mem.set(Number(a0), b); this.x[0] = BigInt(a1); return; }  // getrandom
    if (nr === 124 || nr === 134) { this.x[0] = 0n; return; }                  // sched_yield; rt_sigaction (bộ giả lập không có tín hiệu)
    if (nr === 93 || nr === 94) return Number(a0 & 0xffn);
    throw new Error(`lời gọi hệ thống ${nr} chưa hỗ trợ`);
  }
}

const cat = arr => { const n = arr.reduce((s, b) => s + b.length, 0), o = new Uint8Array(n); let k = 0; for (const b of arr) { o.set(b, k); k += b.length; } return o; };
function run(elf, opts = {}) {
  const cpu = new Cpu(elf instanceof Uint8Array ? elf : new Uint8Array(elf), opts);
  const code = cpu.run();
  return { code, stdout: cat(cpu.out), stderr: cat(cpu.err), steps: cpu.steps };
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
