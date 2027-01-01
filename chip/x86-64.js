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

// Đợt 3 (22/12/2026): dạng 32 bit. Số = "@256:" + số của dạng 64 bit (256 không phải một byte, nên không trùng số nào lấy từ byte máy).
// Mã máy y như dạng 64 bit nhưng không có REX.W (REX chỉ thêm khi cần r8..r15). Ghi vào thanh ghi 32 bit thì 32 bit cao về 0.
const W32 = new Set(["rm_r", "r_rm", "r_m", "rm_i32", "rm_i8", "rm_sh", "rm_cl", "rm", "r_rm_i32", "r_rm_i8"]);
B.push(...B.filter(e => W32.has(e.kieu) || (e.kieu === "r_rmx" && e.w !== 32))
  .map(e => ({ ...e, so: "@256:" + e.so.slice(1), w32: true, ...(e.a ? { a: e.kieu === "r_rmx" ? e.a.replace(/q$/, "l") : e.a } : {}) })),
  { so: "@256:184", ten: "mov", kieu: "r_i32", op: [0xb8], w32: true }, { so: "@256:153", ten: "cdq", kieu: "khong", op: [0x99], w32: true, a: "cltd" });

// Đợt 3: số thực vô hướng SSE/SSE2 (thanh ghi xmm0..xmm15, số 0..15). Số lấy thẳng từ byte máy, gồm cả tiền tố:
// "@242:15:88" = F2 0F 58 (addsd). REX (nếu cần, hoặc REX.W ở các lệnh đổi sang/từ số nguyên 64 bit) nằm giữa tiền tố và 0F, không vào số.
// kieu: x_xm (đích xmm, nguồn xmm hoặc ô nhớ), xm_x (lưu: đích xmm hoặc ô nhớ, nguồn xmm), x_rm (xmm ← r/m64, có W),
//       r_xm (r64 ← xmm hoặc ô nhớ, có W), x_r (xmm ← r64, có W), r_x (r64 ← xmm, có W)
const SSE = [
  [[0xf2], 0x10, "movsd", "x_xm"], [[0xf2], 0x11, "movsd", "xm_x"], [[0xf2], 0x58, "addsd", "x_xm"], [[0xf2], 0x59, "mulsd", "x_xm"],
  [[0xf2], 0x5c, "subsd", "x_xm"], [[0xf2], 0x5e, "divsd", "x_xm"], [[0xf2], 0x51, "sqrtsd", "x_xm"], [[0xf2], 0x5d, "minsd", "x_xm"],
  [[0xf2], 0x5f, "maxsd", "x_xm"], [[0xf2], 0x5a, "cvtsd2ss", "x_xm"], [[0xf2], 0x2a, "cvtsi2sdq", "x_rm"], [[0xf2], 0x2c, "cvttsd2si", "r_xm"],
  [[0xf2], 0x2d, "cvtsd2si", "r_xm"],
  [[0xf3], 0x10, "movss", "x_xm"], [[0xf3], 0x11, "movss", "xm_x"], [[0xf3], 0x58, "addss", "x_xm"], [[0xf3], 0x59, "mulss", "x_xm"],
  [[0xf3], 0x5c, "subss", "x_xm"], [[0xf3], 0x5e, "divss", "x_xm"], [[0xf3], 0x51, "sqrtss", "x_xm"], [[0xf3], 0x5d, "minss", "x_xm"],
  [[0xf3], 0x5f, "maxss", "x_xm"], [[0xf3], 0x5a, "cvtss2sd", "x_xm"], [[0xf3], 0x2a, "cvtsi2ssq", "x_rm"], [[0xf3], 0x2c, "cvttss2si", "r_xm"],
  [[0x66], 0x2e, "ucomisd", "x_xm"], [[0x66], 0x2f, "comisd", "x_xm"], [[0x66], 0x57, "xorpd", "x_xm"], [[0x66], 0x54, "andpd", "x_xm"],
  [[0x66], 0x6e, "movq", "x_r"], [[0x66], 0x7e, "movq", "r_x"],
  [[], 0x2e, "ucomiss", "x_xm"], [[], 0x2f, "comiss", "x_xm"], [[], 0x57, "xorps", "x_xm"],
];
B.push(...SSE.map(([pre, b, ten, kieu]) => ({ so: "@" + [...pre, 15, b].join(":"), ten, kieu, pre, op: [0x0f, b], wq: ["x_rm", "r_xm", "x_r", "r_x"].includes(kieu) })));

// Đợt 4 (26/12/2026): dạng 16 bit và SSE2 128 bit, đúng byte máy (102 = 0x66). Chỉ thêm vào cuối, số cũ không đổi.
// "@102:" + số của dạng 64 bit: thêm tiền tố 66, bỏ REX.W; 48 bit cao của thanh ghi đích giữ nguyên; số viết liền chỉ 16 bit.
// 16-bit forms: 0x66 prefix, no REX.W, the upper 48 bits are kept. Then packed SSE2, 128 bits per operation.
B.push(...B.filter(e => !e.w32 && (W32.has(e.kieu) || (e.kieu === "r_rmx" && e.w === 8)))
  .map(e => ({ ...e, so: "@102:" + e.so.slice(1), w16: true, ...(e.a ? { a: e.kieu === "r_rmx" ? e.a.replace(/q$/, "w") : e.a } : {}) })),
  { so: "@102:184", ten: "mov", kieu: "r_i32", op: [0xb8], w16: true }, { so: "@102:153", ten: "cwd", kieu: "khong", op: [0x66, 0x99], w16: true, a: "cwtd" });
const DAY = [
  [[0xf3], 0x6f, "movdqu"], [[0xf3], 0x7f, "movdqu", "xm_x"], [[0x66], 0x6f, "movdqa"], [[0x66], 0x7f, "movdqa", "xm_x"],
  [[0x66], 0x6c, "punpcklqdq"], [[0x66], 0x6d, "punpckhqdq"],
  ...[[0xfc, "paddb"], [0xfd, "paddw"], [0xfe, "paddd"], [0xd4, "paddq"], [0xf8, "psubb"], [0xf9, "psubw"], [0xfa, "psubd"], [0xfb, "psubq"],
    [0xd5, "pmullw"], [0xf4, "pmuludq"], [0xdb, "pand"], [0xdf, "pandn"], [0xeb, "por"], [0xef, "pxor"],
    [0x74, "pcmpeqb"], [0x75, "pcmpeqw"], [0x76, "pcmpeqd"], [0x64, "pcmpgtb"], [0x65, "pcmpgtw"], [0x66, "pcmpgtd"],
    [0x58, "addpd"], [0x59, "mulpd"], [0x5c, "subpd"], [0x5e, "divpd"], [0x51, "sqrtpd"]].map(([b, t]) => [[0x66], b, t]),
  ...[[0x58, "addps"], [0x59, "mulps"], [0x5c, "subps"], [0x5e, "divps"], [0x51, "sqrtps"]].map(([b, t]) => [[], b, t]),
];
B.push(...DAY.map(([pre, b, ten, kieu = "x_xm"]) => ({ so: "@" + [...pre, 15, b].join(":"), ten, kieu, pre, op: [0x0f, b], day: true })));

// Đợt 5 (31/12/2026): các dạng còn thiếu để viết chương trình thật mà không phải ghép vòng. Mọi số là byte máy, chỉ thêm vào cuối.
// x_xm_i8: như x_xm, thêm imm8 (cách làm tròn). / Fifth batch: real machine bytes only, appended.
B.push(...[
  ["@8", "or", "rm8_r8", [0x08]], ["@32", "and", "rm8_r8", [0x20]], ["@246:0", "test", "rm8_i8", [0xf6], 0],
  ["@135", "xchg", "rm_r", [0x87]], ["@256:135", "xchg", "rm_r", [0x87], undefined, { w32: true }],
  ...[[188, "bsf"], [189, "bsr"]].flatMap(([b, t]) => [["", {}], ["256:", { w32: true }]].map(([d, x]) => [`@${d}15:${b}`, t, "r_rm", [15, b], undefined, x])),
  ["@243:15:184", "popcnt", "r_rm", [15, 184], undefined, { pre: [0xf3] }], ["@256:243:15:184", "popcnt", "r_rm", [15, 184], undefined, { pre: [0xf3], w32: true }],
  ["@15:186:7", "btc", "rm_sh", [15, 186], 7],
  ["@15:40", "movaps", "x_xm", [15, 40]], ["@15:84", "andps", "x_xm", [15, 84]], ["@15:86", "orps", "x_xm", [15, 86]], ["@102:15:86", "orpd", "x_xm", [15, 86], undefined, { pre: [0x66] }],
  ["@102:15:58:10", "roundss", "x_xm_i8", [15, 58, 10], undefined, { pre: [0x66] }], ["@102:15:58:11", "roundsd", "x_xm_i8", [15, 58, 11], undefined, { pre: [0x66] }],
  ["@256:242:15:42", "cvtsi2sdl", "x_rm", [15, 42], undefined, { pre: [0xf2], w32: true }], ["@256:243:15:42", "cvtsi2ssl", "x_rm", [15, 42], undefined, { pre: [0xf3], w32: true }],
  ["@256:242:15:44", "cvttsd2si", "r_xm", [15, 44], undefined, { pre: [0xf2], w32: true }], ["@256:243:15:44", "cvttss2si", "r_xm", [15, 44], undefined, { pre: [0xf3], w32: true }],
  ["@256:102:15:110", "movd", "x_r", [15, 110], undefined, { pre: [0x66], w32: true }], ["@256:102:15:126", "movd", "r_x", [15, 126], undefined, { pre: [0x66], w32: true }],
  ["@243:164", "rep movsb", "khong", [0xf3, 0xa4]], ["@243:165", "rep movsq", "khong", [0xf3, 0x48, 0xa5]],
  ["@243:170", "rep stosb", "khong", [0xf3, 0xaa]], ["@243:171", "rep stosq", "khong", [0xf3, 0x48, 0xab]],
  ["@252", "cld", "khong", [0xfc]], ["@253", "std", "khong", [0xfd]], ["@15:11", "ud2", "khong", [15, 11]],
].map(([so, ten, kieu, op, k, x]) => ({ so, ten, kieu, op, k, ...x })));

const TOAN_HANG = { rm_r: ["rm", "r"], r_rm: ["r", "rm"], r_m: ["r", "m"], rm_i32: ["rm", "i32"], rm_i8: ["rm", "i8"], rm_sh: ["rm", "i6"],
  rm: ["rm"], r_i64: ["r", "i64"], r_cong: ["r"], rel32: ["nhan"], khong: [],
  rm8_r8: ["rm", "r"], m_i8: ["m", "i8"], rm8_i8: ["rm", "i8"], rm8: ["rm"], r_rmx: ["r", "rm"], rm_cl: ["rm"], rm_n: ["rm"],
  r_rm_i32: ["r", "rm", "i32"], r_rm_i8: ["r", "rm", "i8"], p_i32: ["i32"], p_i8: ["i8"], r_i32: ["r", "i32u"],
  x_xm: ["x", "xm"], xm_x: ["xm", "x"], x_rm: ["x", "rm"], r_xm: ["r", "xm"], x_r: ["x", "r"], r_x: ["r", "x"], x_xm_i8: ["x", "xm", "i8"] };
const TEN_THANH_GHI = ["rax", "rcx", "rdx", "rbx", "rsp", "rbp", "rsi", "rdi", "r8", "r9", "r10", "r11", "r12", "r13", "r14", "r15"];
const TEN_8 = ["al", "cl", "dl", "bl", "spl", "bpl", "sil", "dil", ...Array.from({ length: 8 }, (_, i) => `r${i + 8}b`)];
const TEN_16 = ["ax", "cx", "dx", "bx", "sp", "bp", "si", "di", ...Array.from({ length: 8 }, (_, i) => `r${i + 8}w`)];
const TEN_32 = ["eax", "ecx", "edx", "ebx", "esp", "ebp", "esi", "edi", ...Array.from({ length: 8 }, (_, i) => `r${i + 8}d`)];
const byteCanRex = t => t.r !== undefined && t.r >= 4 && t.r <= 7;   // spl, bpl, sil, dil chỉ gọi được khi có REX

const le = (v, n) => { const o = []; let x = BigInt.asUintN(8 * n, BigInt(v)); for (let i = 0; i < n; i++) { o.push(Number(x & 0xffn)); x >>= 8n; } return o; };

// ModRM (+SIB, +disp32) cho ô reg = g và toán hạng r/m = t ({r}, {m, d} hay {m, i, s, d}). Trả [bit X|B của REX, các byte].
// Ô nhớ luôn mod=10 (disp32), trừ [nhãn+d] là mod=00, r/m=101. Có chỉ số thì luôn có SIB: scale, chỉ số, gốc. Chỉ số không được là rsp (4).
function modrm(g, t) {
  if (t.r !== undefined) return [t.r >> 3, [0xc0 | (g & 7) << 3 | (t.r & 7)]];
  if (t.nhan !== undefined) return [0, [(g & 7) << 3 | 5, ...le(t.d, 4)]];      // [nhãn+d]: tính từ cuối lệnh (RIP), độ lệch do ghep.js điền
  if (t.i !== undefined) {
    if (t.i === 4) throw new Error("chỉ số không được là rsp (4)");
    const sc = { 1: 0, 2: 1, 4: 2, 8: 3 }[t.s];
    return [(t.i >> 3) << 1 | t.m >> 3, [0x84 | (g & 7) << 3, sc << 6 | (t.i & 7) << 3 | (t.m & 7), ...le(t.d, 4)]];
  }
  const b = t.m & 7, o = [0x80 | (g & 7) << 3 | b];
  if (b === 4) o.push(0x24);                                   // rsp, r12 cần SIB: không chỉ số, gốc = b
  return [t.m >> 3, o.concat(le(t.d, 4))];
}
// Ô nhớ theo cú pháp AT&T: d(%gốc) hoặc d(%gốc,%chỉ số,scale).
const memAtt = x => x.nhan !== undefined ? `${x.nhan}${x.d < 0 ? "" : "+"}${x.d}(%rip)` : x.i !== undefined ? `${x.d}(%${TEN_THANH_GHI[x.m]},%${TEN_THANH_GHI[x.i]},${x.s})` : `${x.d}(%${TEN_THANH_GHI[x.m]})`;

// Mã hóa một lệnh. ops: toán hạng đã đọc (theo TOAN_HANG), pc: địa chỉ ngay sau lệnh chưa biết nên truyền hàm.
function ma(e, ops, cuoi) {
  if (e.w16 && e.kieu !== "khong") return [0x66, ...ma64(e, ops, cuoi)];                // tiền tố 66 đứng trước REX
  return ma64(e, ops, cuoi);
}
function ma64(e, ops, cuoi) {
  const n32 = e.w16 ? 2 : 4;                                   // số viết liền: 16 bit ở dạng 16 bit
  // REX cho dạng 64 bit luôn có W; dạng 32 bit (e.w32) chỉ có REX khi cần bit R, X hay B. Trả mảng 0 hoặc 1 byte.
  const rex = (R, XB) => { const v = (e.w32 || e.w16 ? 0x40 : 0x48) | R << 2 | XB; return v === 0x40 ? [] : [v]; };
  switch (e.kieu) {
    case "rm_r": case "r_rm": case "r_m": {
      const [rm, r] = e.kieu === "rm_r" ? ops : [ops[1], ops[0]];
      const [b, m] = modrm(r.r, rm);
      return [...(e.pre || []), ...rex(r.r >> 3, b), ...e.op, ...m];
    }
    case "r_rmx": {                                             // nguồn byte spl/bpl/sil/dil cần REX dù là dạng 32 bit
      const [b, m] = modrm(ops[0].r, ops[1]), x = rex(ops[0].r >> 3, b);
      return [...(x.length === 0 && e.w === 8 && byteCanRex(ops[1]) ? [0x40] : x), ...e.op, ...m];
    }
    case "r_rm_i32": case "r_rm_i8": {
      const [b, m] = modrm(ops[0].r, ops[1]);
      return [...rex(ops[0].r >> 3, b), ...e.op, ...m, ...le(ops[2], e.kieu === "r_rm_i32" ? n32 : 1)];
    }
    case "r_i32": return [...rex(0, ops[0].r >> 3), e.op[0] + (ops[0].r & 7), ...le(ops[1], n32)];
    case "x_xm_i8": return [...ma64({ ...e, kieu: "x_xm" }, ops), ...le(ops[2], 1)];
    case "x_xm": case "xm_x": case "x_rm": case "r_xm": case "x_r": case "r_x": {   // tiền tố, REX, 0F op, ModRM
      const [g, t] = ["xm_x", "r_x"].includes(e.kieu) ? [ops[1], ops[0]] : [ops[0], ops[1]];
      const [b, m] = modrm(g.r, t), v = (e.wq ? 0x48 : 0x40) | (g.r >> 3) << 2 | b;
      return [...(e.pre || []), ...(v === 0x40 ? [] : [v]), ...e.op, ...m];
    }
    case "rm8_r8": {                                            // REX chỉ khi cần: r8..r15, hoặc spl/bpl/sil/dil
      const [rm, r] = ops, [b, m] = modrm(r.r, rm), rex = 0x40 | (r.r >> 3) << 2 | b;
      return [...(rex !== 0x40 || byteCanRex(r) || byteCanRex(rm) ? [rex] : []), ...e.op, ...m];
    }
    case "rm8": case "rm8_i8": case "m_i8": {
      const [b, m] = modrm(e.k, ops[0]), rex = 0x40 | b;
      return [...(rex !== 0x40 || byteCanRex(ops[0]) ? [rex] : []), ...e.op, ...m, ...(e.kieu === "rm8" ? [] : le(ops[1], 1))];
    }
    case "rm_n": { const [b, m] = modrm(e.k, ops[0]); return [...(b ? [0x40 | b] : []), ...e.op, ...m]; }
    case "p_i32": return [...e.op, ...le(ops[0], 4)];
    case "p_i8": return [...e.op, ...le(ops[0], 1)];
    case "rm_cl":
    case "rm_i32": case "rm_i8": case "rm_sh": case "rm": {
      const [b, m] = modrm(e.k, ops[0]);
      const imm = e.kieu === "rm_i32" ? le(ops[1], n32) : e.kieu === "rm" || e.kieu === "rm_cl" ? [] : le(ops[1], 1);
      return [...rex(0, b), ...e.op, ...m, ...imm];
    }
    case "r_i64": return [...rex(0, ops[0].r >> 3), e.op[0] + (ops[0].r & 7), ...le(ops[1], 8)];
    case "r_cong": return [...(ops[0].r > 7 ? [0x41] : []), e.op[0] + (ops[0].r & 7)];
    case "rel32": { const n = e.op.length + 4; return [...e.op, ...le(cuoi(n, ops[0]), 4)]; }
    case "khong": return [...e.op];
  }
  throw new Error("kiểu lạ " + e.kieu);
}

// Viết lại lệnh theo cú pháp AT&T của GNU as (dùng trong bài thử so khớp). {disp32} ép disp và nhảy 32 bit.
function att(e, ops) {
  const r = x => "%" + (e.w32 ? TEN_32 : e.w16 ? TEN_16 : TEN_THANH_GHI)[x.r];
  const xr = x => "%xmm" + x.r, xm = x => x.r !== undefined ? xr(x) : memAtt(x);
  const rq = x => x.r !== undefined ? "%" + (e.w32 ? TEN_32 : TEN_THANH_GHI)[x.r] : memAtt(x);
  const rm = x => x.r !== undefined ? r(x) : memAtt(x);
  const r8 = x => "%" + TEN_8[x.r], rm8 = x => x.r !== undefined ? r8(x) : memAtt(x);
  const rmw = (x, w) => x.r !== undefined ? "%" + { 8: TEN_8, 16: TEN_16, 32: TEN_32 }[w][x.r] : memAtt(x);
  const q = e.a || e.ten + (["push", "pop", "call", "jmp", "ret", "syscall", "nop", "cqo", "movabs", "leave"].includes(e.ten) || e.kieu === "rel32" ? "" : e.w32 ? "l" : e.w16 ? "w" : "q");
  const p = e.kieu === "rel32" || ops.some(x => x && (x.m !== undefined || x.nhan !== undefined)) ? "{disp32} " : "";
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
    case "r_i32": return `${q} $${ops[1]}, ${r(ops[0])}`;
    case "x_xm": return `${p}${[0x10, 0x6f].includes(e.op[1]) && ops[1].r !== undefined ? "{load} " : ""}${e.ten} ${xm(ops[1])}, ${xr(ops[0])}`;
    case "x_xm_i8": return `${p}${e.ten} $${ops[2] & 255}, ${xm(ops[1])}, ${xr(ops[0])}`;
    case "xm_x": return `${p}${ops[0].r !== undefined ? "{store} " : ""}${e.ten} ${xr(ops[1])}, ${xm(ops[0])}`;
    case "x_rm": return `${p}${e.ten} ${rq(ops[1])}, ${xr(ops[0])}`;
    case "r_xm": return `${p}${e.ten} ${xm(ops[1])}, ${rq(ops[0])}`;
    case "x_r": return `${e.ten} ${rq(ops[1])}, ${xr(ops[0])}`;
    case "r_x": return `${e.ten} ${xr(ops[1])}, ${rq(ops[0])}`;
    case "rm_i32": case "rm_i8": case "rm_sh": return `${p}${q} $${ops[1]}, ${rm(ops[0])}`;
    case "rm": return `${p}${q} ${rm(ops[0])}`;
    case "r_i64": return `movabsq $${ops[1]}, ${r(ops[0])}`;
    case "r_cong": return `${q} ${r(ops[0])}`;
    case "rel32": return `${p}${e.ten} ${ops[0]}`;
    case "khong": return e.a && e.w16 ? e.a : e.ten;
  }
}

module.exports = { ten: "x86-64", may: 62, bang: B, TOAN_HANG, toanHang: e => e.w16 ? TOAN_HANG[e.kieu].map(t => t === "i32" || t === "i32u" ? "i16" : t) : TOAN_HANG[e.kieu], so_thanh_ghi: 16, ma, att, TEN_THANH_GHI, CC, canh: 1, chi_so: true };
