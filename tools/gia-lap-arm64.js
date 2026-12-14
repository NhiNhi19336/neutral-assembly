// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Bộ giả lập ARM64 (AArch64) nhỏ để chạy tệp ELF tĩnh do LLVM (clang + ld.lld) dịch ra, trên máy không phải ARM.
// Chỉ có chế độ người dùng Linux: nạp ELF, chạy lệnh số nguyên, nạp/ghi bộ nhớ, rẽ nhánh, và bốn lời gọi hệ thống
// read (63), write (64), exit (93), exit_group (94). Gặp lệnh chưa biết thì dừng và báo rõ mã lệnh, không đoán.
// Ngữ nghĩa từng lệnh viết theo mã giả trong sách Arm Architecture Reference Manual (Armv8-A).
// Bộ giả lập được kiểm riêng: chương trình C dịch bằng clang cho ARM64 chạy ở đây phải in ra giống hệt
// cùng chương trình đó dịch cho x86-64 chạy thật (tests/arm64.test.js).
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

class Cpu {
  constructor(elf, opts = {}) {
    this.mem = new Mem();
    this.x = new Array(31).fill(0n); this.sp = 0n; this.pc = 0;
    this.n = this.z = this.c = this.v = false;
    this.stdin = opts.stdin || new Uint8Array(0); this.inPos = 0;
    this.out = []; this.err = []; this.steps = 0; this.maxSteps = opts.maxSteps || 2e8;
    this.load(elf);
  }
  load(e) {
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
    this.sp = 0x7fff0000n;                                                     // ngăn xếp: argc = 0, argv/envp rỗng
    this.mem.write(Number(this.sp), 8, 0n); this.mem.write(Number(this.sp) + 8, 8, 0n); this.mem.write(Number(this.sp) + 16, 8, 0n);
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
      if ((i >>> 26) & 1) this.bad(i, pc);                                      // thanh ghi số thực/vectơ: chưa có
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
