// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Bảng lệnh x86-64 của dự án phụ chip/. Số @A hoặc @A:B lấy thẳng từ byte máy:
//   @A    = byte lệnh A (thập phân), ví dụ @137 = 0x89 (mov r/m64, r64).
//   @15:B = hai byte 0F B, ví dụ @15:132 = 0F 84 (je rel32).
//   @A:k  = byte A với số k ở ô reg của ModRM (dạng "/k" trong sách Intel), ví dụ @129:5 = 81 /5 (sub r/m64, imm32).
// Mỗi số là đúng một cách mã hóa: luôn 64 bit (REX.W) trừ push/pop/nhảy/ret/syscall/nop; ô nhớ luôn [thanh ghi + disp32].
// Each number is exactly one encoding, taken from the machine bytes. Memory operands are always [register + disp32].
"use strict";

const CC = ["o", "no", "b", "ae", "e", "ne", "be", "a", "s", "ns", "p", "np", "l", "ge", "le", "g"];   // mã điều kiện 0..15 của Intel

// kieu: rm_r (đích r/m, nguồn r), r_rm, r_m (lea), rm_i32, rm_i8, rm_sh (dịch, imm8 0..63), rm (một toán hạng),
//       r_i64 (B8+r), r_cong (50+r, 58+r), rel32 (nhãn), khong (không toán hạng),
//       đợt 2: rm8_r8 (byte, đích r/m8), m_i8 (ô nhớ byte, imm8), rm8_i8, rm8 (setcc), r_rmx (r64 nhận r/m 8/16/32 bit mở rộng),
//       rm_cl (dịch theo cl), rm_n (gọi/nhảy gián tiếp, không REX.W), r_rm_i32 / r_rm_i8 (imul ba toán hạng), p_i32 / p_i8 (push số)
// Thanh ghi byte: 0 al, 1 cl, 2 dl, 3 bl, 4 spl, 5 bpl, 6 sil, 7 dil (4..7 cần tiền tố REX 0x40), 8..15 r8b..r15b. Không dùng ah/ch/dh/bh.
const B = [
  ["@1", "add", "rm_r", [0x01]], ["@9", "or", "rm_r", [0x09]], ["@33", "and", "rm_r", [0x21]], ["@41", "sub", "rm_r", [0x29]],
  ["@49", "xor", "rm_r", [0x31]], ["@57", "cmp", "rm_r", [0x39]], ["@133", "test", "rm_r", [0x85]],
  ["@137", "mov", "rm_r", [0x89]], ["@139", "mov", "r_rm", [0x8b]], ["@141", "lea", "r_m", [0x8d]],
  ["@15:175", "imul", "r_rm", [0x0f, 0xaf]],
  ...[[0, "add"], [1, "or"], [4, "and"], [5, "sub"], [6, "xor"], [7, "cmp"]].map(([k, t]) => [`@129:${k}`, t, "rm_i32", [0x81], k]),
  ...[[0, "add"], [1, "or"], [4, "and"], [5, "sub"], [6, "xor"], [7, "cmp"]].map(([k, t]) => [`@131:${k}`, t, "rm_i8", [0x83], k]),
  ["@199:0", "mov", "rm_i32", [0xc7], 0],
  ["@184", "movabs", "r_i64", [0xb8]],
  ["@193:4", "shl", "rm_sh", [0xc1], 4], ["@193:5", "shr", "rm_sh", [0xc1], 5], ["@193:7", "sar", "rm_sh", [0xc1], 7],
  ["@247:2", "not", "rm", [0xf7], 2], ["@247:3", "neg", "rm", [0xf7], 3], ["@247:6", "div", "rm", [0xf7], 6], ["@247:7", "idiv", "rm", [0xf7], 7],
  ["@153", "cqo", "khong", [0x48, 0x99]],
  ["@80", "push", "r_cong", [0x50]], ["@88", "pop", "r_cong", [0x58]],
  ["@232", "call", "rel32", [0xe8]], ["@233", "jmp", "rel32", [0xe9]],
  ...CC.map((c, i) => [`@15:${128 + i}`, "j" + c, "rel32", [0x0f, 0x80 + i]]),
  ["@195", "ret", "khong", [0xc3]], ["@15:5", "syscall", "khong", [0x0f, 0x05]], ["@144", "nop", "khong", [0x90]],
  // Đợt 2 (21/12/2026): đủ để viết chương trình thật (byte, cờ, gọi gián tiếp, nhân chia, ngăn xếp). Chỉ thêm, không đổi số cũ.
  ...[[3, "add"], [11, "or"], [19, "adc"], [27, "sbb"], [35, "and"], [43, "sub"], [51, "xor"], [59, "cmp"]]
    .map(([b, t]) => [`@${b}`, t, "r_rm", [b], undefined, { ld: 1 }]),
  ["@17", "adc", "rm_r", [0x11]], ["@25", "sbb", "rm_r", [0x19]],
  ["@129:2", "adc", "rm_i32", [0x81], 2], ["@129:3", "sbb", "rm_i32", [0x81], 3],
  ["@131:2", "adc", "rm_i8", [0x83], 2], ["@131:3", "sbb", "rm_i8", [0x83], 3],
  ["@136", "mov", "rm8_r8", [0x88]], ["@56", "cmp", "rm8_r8", [0x38]],
  ["@198:0", "mov", "m_i8", [0xc6], 0], ["@128:7", "cmp", "rm8_i8", [0x80], 7],
  ["@15:182", "movzx", "r_rmx", [0x0f, 0xb6], undefined, { a: "movzbq", w: 8 }], ["@15:183", "movzx", "r_rmx", [0x0f, 0xb7], undefined, { a: "movzwq", w: 16 }],
  ["@15:190", "movsx", "r_rmx", [0x0f, 0xbe], undefined, { a: "movsbq", w: 8 }], ["@15:191", "movsx", "r_rmx", [0x0f, 0xbf], undefined, { a: "movswq", w: 16 }],
  ["@99", "movsxd", "r_rmx", [0x63], undefined, { a: "movslq", w: 32 }],
  ...CC.map((c, i) => [`@15:${144 + i}`, "set" + c, "rm8", [0x0f, 0x90 + i], 0]),
  ...CC.map((c, i) => [`@15:${64 + i}`, "cmov" + c, "r_rm", [0x0f, 0x40 + i], undefined, { a: "cmov" + c }]),
  ["@193:0", "rol", "rm_sh", [0xc1], 0], ["@193:1", "ror", "rm_sh", [0xc1], 1],
  ...[[0, "rol"], [1, "ror"], [4, "shl"], [5, "shr"], [7, "sar"]].map(([k, t]) => [`@211:${k}`, t, "rm_cl", [0xd3], k]),
  ["@255:0", "inc", "rm", [0xff], 0], ["@255:1", "dec", "rm", [0xff], 1], ["@247:4", "mul", "rm", [0xf7], 4], ["@247:5", "imul", "rm", [0xf7], 5],
  ["@255:2", "call", "rm_n", [0xff], 2], ["@255:4", "jmp", "rm_n", [0xff], 4],
  ["@105", "imul", "r_rm_i32", [0x69]], ["@107", "imul", "r_rm_i8", [0x6b]],
  ["@247:0", "test", "rm_i32", [0xf7], 0],
  ["@104", "push", "p_i32", [0x68]], ["@106", "push", "p_i8", [0x6a]],
  ["@201", "leave", "khong", [0xc9]],
].map(([so, ten, kieu, op, k, x]) => ({ so, ten, kieu, op, k, ...x }));

const TOAN_HANG = { rm_r: ["rm", "r"], r_rm: ["r", "rm"], r_m: ["r", "m"], rm_i32: ["rm", "i32"], rm_i8: ["rm", "i8"], rm_sh: ["rm", "i6"],
  rm: ["rm"], r_i64: ["r", "i64"], r_cong: ["r"], rel32: ["nhan"], khong: [],
  rm8_r8: ["rm", "r"], m_i8: ["m", "i8"], rm8_i8: ["rm", "i8"], rm8: ["rm"], r_rmx: ["r", "rm"], rm_cl: ["rm"], rm_n: ["rm"],
  r_rm_i32: ["r", "rm", "i32"], r_rm_i8: ["r", "rm", "i8"], p_i32: ["i32"], p_i8: ["i8"] };
const TEN_THANH_GHI = ["rax", "rcx", "rdx", "rbx", "rsp", "rbp", "rsi", "rdi", "r8", "r9", "r10", "r11", "r12", "r13", "r14", "r15"];
const TEN_8 = ["al", "cl", "dl", "bl", "spl", "bpl", "sil", "dil", ...Array.from({ length: 8 }, (_, i) => `r${i + 8}b`)];
const TEN_16 = ["ax", "cx", "dx", "bx", "sp", "bp", "si", "di", ...Array.from({ length: 8 }, (_, i) => `r${i + 8}w`)];
const TEN_32 = ["eax", "ecx", "edx", "ebx", "esp", "ebp", "esi", "edi", ...Array.from({ length: 8 }, (_, i) => `r${i + 8}d`)];
const byteCanRex = t => t.r !== undefined && t.r >= 4 && t.r <= 7;   // spl, bpl, sil, dil chỉ gọi được khi có REX

const le = (v, n) => { const o = []; let x = BigInt.asUintN(8 * n, BigInt(v)); for (let i = 0; i < n; i++) { o.push(Number(x & 0xffn)); x >>= 8n; } return o; };

// ModRM (+SIB, +disp32) cho ô reg = g và toán hạng r/m = t ({r} hay {m, d}). Trả [rexB, các byte].
function modrm(g, t) {
  if (t.r !== undefined) return [t.r >> 3, [0xc0 | (g & 7) << 3 | (t.r & 7)]];
  const b = t.m & 7, o = [0x80 | (g & 7) << 3 | b];
  if (b === 4) o.push(0x24);                                   // rsp, r12 cần SIB: không chỉ số, gốc = b
  return [t.m >> 3, o.concat(le(t.d, 4))];
}

// Mã hóa một lệnh. ops: toán hạng đã đọc (theo TOAN_HANG), pc: địa chỉ ngay sau lệnh chưa biết nên truyền hàm.
function ma(e, ops, cuoi) {
  const rexW = (R, Bb) => 0x48 | R << 2 | Bb;
  switch (e.kieu) {
    case "rm_r": case "r_rm": case "r_m": {
      const [rm, r] = e.kieu === "rm_r" ? ops : [ops[1], ops[0]];
      const [b, m] = modrm(r.r, rm);
      return [rexW(r.r >> 3, b), ...e.op, ...m];
    }
    case "r_rmx": {
      const [b, m] = modrm(ops[0].r, ops[1]);
      return [rexW(ops[0].r >> 3, b), ...e.op, ...m];
    }
    case "r_rm_i32": case "r_rm_i8": {
      const [b, m] = modrm(ops[0].r, ops[1]);
      return [rexW(ops[0].r >> 3, b), ...e.op, ...m, ...le(ops[2], e.kieu === "r_rm_i32" ? 4 : 1)];
    }
    case "rm8_r8": {                                            // REX chỉ khi cần: r8..r15, hoặc spl/bpl/sil/dil
      const [rm, r] = ops, [b, m] = modrm(r.r, rm), rex = 0x40 | (r.r >> 3) << 2 | b;
      return [...(rex !== 0x40 || byteCanRex(r) || byteCanRex(rm) ? [rex] : []), ...e.op, ...m];
    }
    case "rm8": case "rm8_i8": case "m_i8": {
      const [b, m] = modrm(e.k, ops[0]), rex = 0x40 | b;
      return [...(rex !== 0x40 || byteCanRex(ops[0]) ? [rex] : []), ...e.op, ...m, ...(e.kieu === "rm8" ? [] : le(ops[1], 1))];
    }
    case "rm_n": { const [b, m] = modrm(e.k, ops[0]); return [...(b ? [0x41] : []), ...e.op, ...m]; }
    case "p_i32": return [...e.op, ...le(ops[0], 4)];
    case "p_i8": return [...e.op, ...le(ops[0], 1)];
    case "rm_cl":
    case "rm_i32": case "rm_i8": case "rm_sh": case "rm": {
      const [b, m] = modrm(e.k, ops[0]);
      const imm = e.kieu === "rm_i32" ? le(ops[1], 4) : e.kieu === "rm" || e.kieu === "rm_cl" ? [] : le(ops[1], 1);
      return [rexW(0, b), ...e.op, ...m, ...imm];
    }
    case "r_i64": return [rexW(0, ops[0].r >> 3), e.op[0] + (ops[0].r & 7), ...le(ops[1], 8)];
    case "r_cong": return [...(ops[0].r > 7 ? [0x41] : []), e.op[0] + (ops[0].r & 7)];
    case "rel32": { const n = e.op.length + 4; return [...e.op, ...le(cuoi(n, ops[0]), 4)]; }
    case "khong": return [...e.op];
  }
  throw new Error("kiểu lạ " + e.kieu);
}

// Viết lại lệnh theo cú pháp AT&T của GNU as (dùng trong bài thử so khớp). {disp32} ép disp và nhảy 32 bit.
function att(e, ops) {
  const r = x => "%" + TEN_THANH_GHI[x.r];
  const rm = x => x.r !== undefined ? r(x) : `${x.d}(%${TEN_THANH_GHI[x.m]})`;
  const r8 = x => "%" + TEN_8[x.r], rm8 = x => x.r !== undefined ? r8(x) : `${x.d}(%${TEN_THANH_GHI[x.m]})`;
  const rmw = (x, w) => x.r !== undefined ? "%" + { 8: TEN_8, 16: TEN_16, 32: TEN_32 }[w][x.r] : `${x.d}(%${TEN_THANH_GHI[x.m]})`;
  const q = e.a || e.ten + (["push", "pop", "call", "jmp", "ret", "syscall", "nop", "cqo", "movabs", "leave"].includes(e.ten) || e.kieu === "rel32" ? "" : "q");
  const p = e.kieu === "rel32" || (ops.some(x => x && x.m !== undefined)) ? "{disp32} " : "";
  switch (e.kieu) {
    case "rm_r": return `${p}${q} ${r(ops[1])}, ${rm(ops[0])}`;
    case "r_rm": case "r_m": return `${p}${(e.ten === "mov" || e.ld) && ops[1].r !== undefined ? "{load} " : ""}${q} ${rm(ops[1])}, ${r(ops[0])}`;
    case "r_rmx": return `${p}${q} ${rmw(ops[1], e.w)}, ${r(ops[0])}`;
    case "r_rm_i32": case "r_rm_i8": return `${p}${q} $${ops[2]}, ${rm(ops[1])}, ${r(ops[0])}`;
    case "rm8_r8": return `${p}${e.ten}b ${r8(ops[1])}, ${rm8(ops[0])}`;
    case "m_i8": case "rm8_i8": return `${p}${e.ten}b $${ops[1]}, ${rm8(ops[0])}`;
    case "rm8": return `${p}${e.ten} ${rm8(ops[0])}`;
    case "rm_cl": return `${p}${q} %cl, ${rm(ops[0])}`;
    case "rm_n": return `${p}${e.ten} *${rm(ops[0])}`;
    case "p_i32": case "p_i8": return `pushq $${ops[0]}`;
    case "rm_i32": case "rm_i8": case "rm_sh": return `${p}${q} $${ops[1]}, ${rm(ops[0])}`;
    case "rm": return `${p}${q} ${rm(ops[0])}`;
    case "r_i64": return `movabsq $${ops[1]}, ${r(ops[0])}`;
    case "r_cong": return `${q} ${r(ops[0])}`;
    case "rel32": return `${p}${e.ten} ${ops[0]}`;
    case "khong": return e.ten;
  }
}

module.exports = { ten: "x86-64", may: 62, bang: B, TOAN_HANG, so_thanh_ghi: 16, ma, att, TEN_THANH_GHI, CC, canh: 1 };
