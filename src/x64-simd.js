// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// SIMD (@253:k) cho x86-64: bảng lệnh @ ↔ mã máy. Mỗi dòng của bảng là đúng các lệnh máy bộ dịch sinh cho một mã,
// chỉ dùng SSE tới SSE4.2 (có trên Ivy Bridge, không cần AVX). tools/tao-simd-x64.js in bảng này ra docs/X64-SIMD.md
// và kiểm: đủ 236 mã, mọi lệnh nằm trong LENH_DUOC_DUNG.
//
// Cách đặt: v128 nằm nguyên 16 byte trong ô (làn 0 ở byte thấp), đúng thứ tự làn khi nạp vào xmm bằng movups.
// Kiểu "v": n toán hạng v128 nạp vào xmm0, xmm1, xmm2 theo thứ tự trên ngăn xếp; lệnh máy để kết quả ở xmm0.
// Kiểu "s": một v128 ở xmm0, kết quả i32 ở eax. Các kiểu khác (nạp, ghi, làn, dịch bit, hằng) có ghi chú riêng.
// Chỗ giữ: K(tên) = hằng 16 byte trong vùng dữ liệu; {m} = ô nhớ tuyến tính [r15 + rax] (rax đã kiểm biên);
// {s} = ô vô hướng trên ngăn xếp; {l} = byte đầu của làn trong ô v128; {n} = số làn trong lệnh.
"use strict";
const B = require("./bang-ma.js");

const SIMD_OPS = B.OPS.filter(o => o.key.startsWith("253:"));
const SIMD_IMM = Object.fromEntries(SIMD_OPS.map(o => [o.sub, o.imm || ""]));
const SIMD_NAME = Object.fromEntries(SIMD_OPS.map(o => [o.sub, o.ref]));

// hằng 16 byte, viết thành 2 số 64 bit (byte thấp trước)
const f64bits = x => { const v = new DataView(new ArrayBuffer(8)); v.setFloat64(0, x, true); return v.getBigUint64(0, true); };
const rep64 = (v, w) => { let r = 0n; for (let i = 0; i < 64 / w; i++) r |= BigInt(v) << BigInt(i * w); return [r, r]; };
const KONST = {
  b01: rep64(0x01, 8), b0f: rep64(0x0f, 8), b70: rep64(0x70, 8), w0001: rep64(1, 16), w8000: rep64(0x8000, 16),
  popc: [0x0302020102010100n, 0x0403030203020201n],          // số bit 1 của 0..15
  k4330: rep64(0x43300000, 32), d2p52: rep64(f64bits(2 ** 52), 64),
  dmaxi32: rep64(f64bits(2147483647), 64), dmaxu32: rep64(f64bits(4294967295), 64),
};

const T = {};                                         // k -> [kiểu, cỡ hoặc số toán hạng, "lệnh; lệnh; ..."]
const v = (k, n, s) => { T[k] = ["v", n, s]; };
// số nguyên hai ngôi một lệnh
const INT1 = {
  110: "paddb", 111: "paddsb", 112: "paddusb", 113: "psubb", 114: "psubsb", 115: "psubusb", 118: "pminsb", 119: "pminub", 120: "pmaxsb", 121: "pmaxub", 123: "pavgb",
  142: "paddw", 143: "paddsw", 144: "paddusw", 145: "psubw", 146: "psubsw", 147: "psubusw", 149: "pmullw", 150: "pminsw", 151: "pminuw", 152: "pmaxsw", 153: "pmaxuw", 155: "pavgw",
  174: "paddd", 177: "psubd", 181: "pmulld", 182: "pminsd", 183: "pminud", 184: "pmaxsd", 185: "pmaxud", 186: "pmaddwd",
  206: "paddq", 209: "psubq", 78: "pand", 80: "por", 81: "pxor",
  228: "addps", 229: "subps", 230: "mulps", 231: "divps", 240: "addpd", 241: "subpd", 242: "mulpd", 243: "divpd",
  65: "cmpeqps", 66: "cmpneqps", 67: "cmpltps", 69: "cmpleps", 71: "cmpeqpd", 72: "cmpneqpd", 73: "cmpltpd", 75: "cmplepd",
};
for (const [k, ins] of Object.entries(INT1)) v(k, 2, `${ins} xmm0, xmm1`);
// gt, ge số thực: đổi chỗ hai nguồn của lt, le (NaN cho sai như WebAssembly)
v(68, 2, "cmpltps xmm1, xmm0; movaps xmm0, xmm1"); v(70, 2, "cmpleps xmm1, xmm0; movaps xmm0, xmm1");
v(74, 2, "cmpltpd xmm1, xmm0; movaps xmm0, xmm1"); v(76, 2, "cmplepd xmm1, xmm0; movaps xmm0, xmm1");
// so sánh số nguyên: SSE chỉ có eq và gt có dấu; ne, le, ge thêm phép đảo bit; không dấu so qua min/max: a <= b khi min(a, b) = a
const NOT = "pcmpeqd xmm1, xmm1; pxor xmm0, xmm1";
[[35, "b", "pminub", "pmaxub"], [45, "w", "pminuw", "pmaxuw"], [55, "d", "pminud", "pmaxud"]].forEach(([k, s, mn, mx]) => {
  const eq = `pcmpeq${s}`, gt = `pcmpgt${s}`;
  v(k, 2, `${eq} xmm0, xmm1`); v(k + 1, 2, `${eq} xmm0, xmm1; ${NOT}`);                         // eq ne
  v(k + 2, 2, `${gt} xmm1, xmm0; movaps xmm0, xmm1`);                                            // lt_s
  v(k + 3, 2, `movaps xmm2, xmm0; ${mx} xmm2, xmm1; ${eq} xmm0, xmm2; ${NOT}`);                  // lt_u = không (a >= b)
  v(k + 4, 2, `${gt} xmm0, xmm1`);                                                               // gt_s
  v(k + 5, 2, `movaps xmm2, xmm0; ${mn} xmm2, xmm1; ${eq} xmm0, xmm2; ${NOT}`);                  // gt_u = không (a <= b)
  v(k + 6, 2, `${gt} xmm0, xmm1; ${NOT}`);                                                       // le_s
  v(k + 7, 2, `movaps xmm2, xmm0; ${mn} xmm2, xmm1; ${eq} xmm0, xmm2`);                          // le_u
  v(k + 8, 2, `${gt} xmm1, xmm0; pcmpeqd xmm0, xmm0; pxor xmm0, xmm1`);                          // ge_s
  v(k + 9, 2, `movaps xmm2, xmm0; ${mx} xmm2, xmm1; ${eq} xmm0, xmm2`);                          // ge_u
});
v(214, 2, "pcmpeqq xmm0, xmm1"); v(215, 2, `pcmpeqq xmm0, xmm1; ${NOT}`);
v(216, 2, "pcmpgtq xmm1, xmm0; movaps xmm0, xmm1"); v(217, 2, "pcmpgtq xmm0, xmm1");
v(218, 2, `pcmpgtq xmm0, xmm1; ${NOT}`); v(219, 2, "pcmpgtq xmm1, xmm0; pcmpeqd xmm0, xmm0; pxor xmm0, xmm1");
// bit
v(77, 1, NOT);
v(79, 2, "pandn xmm1, xmm0; movaps xmm0, xmm1");                                                  // a and not b
v(82, 3, "pand xmm0, xmm2; pandn xmm2, xmm1; por xmm0, xmm2");                                    // (a and c) or (b and not c)
// một ngôi số nguyên
v(96, 1, "pabsb xmm0, xmm0"); v(128, 1, "pabsw xmm0, xmm0"); v(160, 1, "pabsd xmm0, xmm0");
v(192, 1, "pxor xmm1, xmm1; pcmpgtq xmm1, xmm0; pxor xmm0, xmm1; psubq xmm0, xmm1");                // dấu ? -a : a
[[97, "b"], [129, "w"], [161, "d"], [193, "q"]].forEach(([k, s]) => v(k, 1, `pxor xmm1, xmm1; psub${s} xmm1, xmm0; movaps xmm0, xmm1`));
v(98, 1, "movaps xmm1, K(b0f); movaps xmm2, xmm0; psrlw xmm2, 4; pand xmm2, xmm1; pand xmm0, xmm1; " +
  "movaps xmm3, K(popc); movaps xmm4, xmm3; pshufb xmm3, xmm0; pshufb xmm4, xmm2; paddb xmm3, xmm4; movaps xmm0, xmm3");
// nhân
v(130, 2, "pmulhrsw xmm0, xmm1; movaps xmm1, K(w8000); pcmpeqw xmm1, xmm0; pxor xmm0, xmm1");     // -1 * -1 tràn ra 0x8000: sửa thành 0x7fff
v(213, 2, "movaps xmm2, xmm0; psrlq xmm2, 32; pmuludq xmm2, xmm1; movaps xmm3, xmm1; psrlq xmm3, 32; pmuludq xmm3, xmm0; " +
  "paddq xmm2, xmm3; psllq xmm2, 32; pmuludq xmm0, xmm1; paddq xmm0, xmm2");                       // thấp*thấp + (cao*thấp + thấp*cao) << 32
const HI = "psrldq xmm0, 8; psrldq xmm1, 8; ";
[[156, "pmovsxbw"], [158, "pmovzxbw"]].forEach(([k, ext]) => {
  v(k, 2, `${ext} xmm0, xmm0; ${ext} xmm1, xmm1; pmullw xmm0, xmm1`);
  v(k + 1, 2, `${HI}${ext} xmm0, xmm0; ${ext} xmm1, xmm1; pmullw xmm0, xmm1`);
});
[[188, "pmulhw"], [190, "pmulhuw"]].forEach(([k, mh]) => ["punpcklwd", "punpckhwd"].forEach((un, j) =>
  v(k + j, 2, `movaps xmm2, xmm0; pmullw xmm2, xmm1; ${mh} xmm0, xmm1; ${un} xmm2, xmm0; movaps xmm0, xmm2`)));
[[220, "pmuldq"], [222, "pmuludq"]].forEach(([k, mu]) => [0x50, 0xfa].forEach((sel, j) =>
  v(k + j, 2, `pshufd xmm0, xmm0, ${sel}; pshufd xmm1, xmm1, ${sel}; ${mu} xmm0, xmm1`)));
// cộng cặp kề nhau
v(124, 1, "movaps xmm1, K(b01); pmaddubsw xmm1, xmm0; movaps xmm0, xmm1");
v(125, 1, "pmaddubsw xmm0, K(b01)"); v(126, 1, "pmaddwd xmm0, K(w0001)");
v(127, 1, "movaps xmm1, xmm0; psrld xmm1, 16; pxor xmm2, xmm2; pblendw xmm0, xmm2, 0xaa; paddd xmm0, xmm1");
// thu hẹp (bão hoà), nới rộng
v(101, 2, "packsswb xmm0, xmm1"); v(102, 2, "packuswb xmm0, xmm1"); v(133, 2, "packssdw xmm0, xmm1"); v(134, 2, "packusdw xmm0, xmm1");
[[135, "bw"], [167, "wd"], [199, "dq"]].forEach(([k, s]) => {
  v(k, 1, `pmovsx${s} xmm0, xmm0`); v(k + 1, 1, `psrldq xmm0, 8; pmovsx${s} xmm0, xmm0`);
  v(k + 2, 1, `pmovzx${s} xmm0, xmm0`); v(k + 3, 1, `psrldq xmm0, 8; pmovzx${s} xmm0, xmm0`);
});
// số thực một ngôi
v(224, 1, "pcmpeqd xmm1, xmm1; psrld xmm1, 1; andps xmm0, xmm1"); v(225, 1, "pcmpeqd xmm1, xmm1; pslld xmm1, 31; xorps xmm0, xmm1");
v(236, 1, "pcmpeqd xmm1, xmm1; psrlq xmm1, 1; andpd xmm0, xmm1"); v(237, 1, "pcmpeqd xmm1, xmm1; psllq xmm1, 63; xorpd xmm0, xmm1");
v(227, 1, "sqrtps xmm0, xmm0"); v(239, 1, "sqrtpd xmm0, xmm0");
[[103, 2], [104, 1], [105, 3], [106, 0]].forEach(([k, md]) => v(k, 1, `roundps xmm0, xmm0, ${md}`));
[[116, 2], [117, 1], [122, 3], [148, 0]].forEach(([k, md]) => v(k, 1, `roundpd xmm0, xmm0, ${md}`));
// pmin, pmax: b < a ? b : a (minps lấy toán hạng nguồn khi bằng nhau hay có NaN, đúng định nghĩa)
v(234, 2, "minps xmm1, xmm0; movaps xmm0, xmm1"); v(235, 2, "maxps xmm1, xmm0; movaps xmm0, xmm1");
v(246, 2, "minpd xmm1, xmm0; movaps xmm0, xmm1"); v(247, 2, "maxpd xmm1, xmm0; movaps xmm0, xmm1");
// min, max theo WebAssembly (có NaN ra NaN, -0 < +0): làm hai chiều rồi gộp, cách của V8
[["ps", 232, 233, "psrld xmm0, 10"], ["pd", 244, 245, "psrlq xmm0, 13"]].forEach(([t, kmin, kmax, sh]) => {
  v(kmin, 2, `movaps xmm2, xmm1; min${t} xmm2, xmm0; min${t} xmm0, xmm1; orp${t[1]} xmm2, xmm0; cmpunord${t} xmm0, xmm2; orp${t[1]} xmm2, xmm0; ${sh}; andnp${t[1]} xmm0, xmm2`);
  v(kmax, 2, `movaps xmm2, xmm1; max${t} xmm2, xmm0; max${t} xmm0, xmm1; xorp${t[1]} xmm0, xmm2; orp${t[1]} xmm2, xmm0; sub${t} xmm2, xmm0; cmpunord${t} xmm0, xmm2; ${sh}; andnp${t[1]} xmm0, xmm2`);
});
// đổi kiểu
v(94, 1, "cvtpd2ps xmm0, xmm0"); v(95, 1, "cvtps2pd xmm0, xmm0"); v(250, 1, "cvtdq2ps xmm0, xmm0"); v(254, 1, "cvtdq2pd xmm0, xmm0");
v(251, 1, "pxor xmm1, xmm1; pblendw xmm1, xmm0, 0x55; psubd xmm0, xmm1; cvtdq2ps xmm1, xmm1; psrld xmm0, 1; cvtdq2ps xmm0, xmm0; addps xmm0, xmm0; addps xmm0, xmm1");
v(255, 1, "unpcklps xmm0, K(k4330); subpd xmm0, K(d2p52)");                                       // 2^52 + u32, rồi trừ 2^52
v(248, 1, "movaps xmm1, xmm0; cmpeqps xmm1, xmm1; pand xmm0, xmm1; pxor xmm1, xmm0; cvttps2dq xmm0, xmm0; pand xmm1, xmm0; psrad xmm1, 31; pxor xmm0, xmm1");
v(249, 1, "pxor xmm1, xmm1; maxps xmm0, xmm1; pcmpeqd xmm1, xmm1; psrld xmm1, 1; cvtdq2ps xmm1, xmm1; movaps xmm2, xmm0; subps xmm2, xmm1; " +
  "cmpleps xmm1, xmm2; cvttps2dq xmm2, xmm2; pxor xmm2, xmm1; pxor xmm1, xmm1; pmaxsd xmm2, xmm1; cvttps2dq xmm0, xmm0; paddd xmm0, xmm2");
v(252, 1, "movaps xmm1, xmm0; cmpeqpd xmm1, xmm1; andps xmm1, K(dmaxi32); minpd xmm0, xmm1; cvttpd2dq xmm0, xmm0");
v(253, 1, "pxor xmm1, xmm1; maxpd xmm0, xmm1; minpd xmm0, K(dmaxu32); roundpd xmm0, xmm0, 3; addpd xmm0, K(d2p52); shufps xmm0, xmm1, 0x88");
// tráo byte: chỉ số >= 16 cộng bão hoà 0x70 thành >= 0x80, pshufb ghi 0
v(14, 2, "paddusb xmm1, K(b70); pshufb xmm0, xmm1");
// v128 -> i32
T[83] = ["s", 1, "ptest xmm0, xmm0; setne al; movzx eax, al"];
[[99, "b"], [131, "w"], [163, "d"], [195, "q"]].forEach(([k, s]) => { T[k] = ["s", 1, `pxor xmm1, xmm1; pcmpeq${s} xmm1, xmm0; ptest xmm1, xmm1; sete al; movzx eax, al`]; });
T[100] = ["s", 1, "pmovmskb eax, xmm0"]; T[132] = ["s", 1, "packsswb xmm0, xmm0; pmovmskb eax, xmm0; movzx eax, al"];
T[164] = ["s", 1, "movmskps eax, xmm0"]; T[196] = ["s", 1, "movmskpd eax, xmm0"];
// dịch bit: số bước ở ecx (đã lấy theo mô-đun độ rộng làn), v128 ở xmm0. Byte không có lệnh dịch: dịch theo 16 bit rồi che,
// hoặc (shr_s) nới ra 16 bit, dịch thêm 8 rồi thu lại.
const MASKB = "imul eax, eax, 0x01010101; movd xmm2, eax; pshufd xmm2, xmm2, 0; pand xmm0, xmm2";
T[107] = ["sh", 8, `movd xmm1, ecx; psllw xmm0, xmm1; mov eax, 0xff; shl eax, cl; movzx eax, al; ${MASKB}`];
T[109] = ["sh", 8, `movd xmm1, ecx; psrlw xmm0, xmm1; mov eax, 0xff; shr eax, cl; ${MASKB}`];
T[108] = ["sh", 8, "movaps xmm2, xmm0; punpcklbw xmm2, xmm2; punpckhbw xmm0, xmm0; add ecx, 8; movd xmm1, ecx; psraw xmm2, xmm1; psraw xmm0, xmm1; packsswb xmm2, xmm0; movaps xmm0, xmm2"];
[[139, 16, "w"], [171, 32, "d"], [203, 64, "q"]].forEach(([k, w, s]) => {
  T[k] = ["sh", w, `movd xmm1, ecx; psll${s} xmm0, xmm1`]; T[k + 2] = ["sh", w, `movd xmm1, ecx; psrl${s} xmm0, xmm1`];
  if (w < 64) T[k + 1] = ["sh", w, `movd xmm1, ecx; psra${s} xmm0, xmm1`];
});
T[204] = ["sh", 64, "movd xmm1, ecx; psrlq xmm0, xmm1; pcmpeqd xmm2, xmm2; psllq xmm2, 63; psrlq xmm2, xmm1; pxor xmm0, xmm2; psubq xmm0, xmm2"];   // ((x >>> n) ^ m) - m, m = dấu >>> n
// tạo v128 từ một số
T[15] = ["splat", 4, "movd xmm0, dword ptr {s}; pxor xmm1, xmm1; pshufb xmm0, xmm1"];
T[16] = ["splat", 4, "movd xmm0, dword ptr {s}; pshuflw xmm0, xmm0, 0; pshufd xmm0, xmm0, 0"];
T[17] = T[19] = ["splat", 4, "movd xmm0, dword ptr {s}; pshufd xmm0, xmm0, 0"];
T[18] = T[20] = ["splat", 8, "movq xmm0, qword ptr {s}; punpcklqdq xmm0, xmm0"];
// làn: đọc, thay thẳng trên ô (không qua thanh ghi xmm). [kiểu, cỡ làn, lệnh]
T[21] = ["ext", 1, "movsx eax, byte ptr {l}"]; T[22] = ["ext", 1, "movzx eax, byte ptr {l}"];
T[24] = ["ext", 2, "movsx eax, word ptr {l}"]; T[25] = ["ext", 2, "movzx eax, word ptr {l}"];
T[27] = T[31] = ["ext", 4, "mov eax, dword ptr {l}"]; T[29] = T[33] = ["ext", 8, "mov rax, qword ptr {l}"];
T[23] = ["rep", 1, "mov eax, dword ptr {s}; mov byte ptr {l}, al"]; T[26] = ["rep", 2, "mov eax, dword ptr {s}; mov word ptr {l}, ax"];
T[28] = T[32] = ["rep", 4, "mov eax, dword ptr {s}; mov dword ptr {l}, eax"]; T[30] = T[34] = ["rep", 8, "mov rax, qword ptr {s}; mov qword ptr {l}, rax"];
// nạp, ghi bộ nhớ: [kiểu, số byte chạm tới, lệnh]
const ld = (k, n, s) => { T[k] = ["ld", n, s]; };
ld(0, 16, "movups xmm0, xmmword ptr {m}");
[[1, "bw"], [3, "wd"], [5, "dq"]].forEach(([k, s]) => { ld(k, 8, `pmovsx${s} xmm0, qword ptr {m}`); ld(k + 1, 8, `pmovzx${s} xmm0, qword ptr {m}`); });
ld(7, 1, "movzx ecx, byte ptr {m}; movd xmm0, ecx; pxor xmm1, xmm1; pshufb xmm0, xmm1");
ld(8, 2, "movzx ecx, word ptr {m}; movd xmm0, ecx; pshuflw xmm0, xmm0, 0; pshufd xmm0, xmm0, 0");
ld(9, 4, "movd xmm0, dword ptr {m}; pshufd xmm0, xmm0, 0"); ld(10, 8, "movq xmm0, qword ptr {m}; punpcklqdq xmm0, xmm0");
ld(92, 4, "movd xmm0, dword ptr {m}"); ld(93, 8, "movq xmm0, qword ptr {m}");
T[11] = ["st", 16, "movups xmm0, xmmword ptr {s}; movups xmmword ptr {m}, xmm0"];
const R = { 1: ["cl", "byte"], 2: ["cx", "word"], 4: ["ecx", "dword"], 8: ["rcx", "qword"] };
[1, 2, 4, 8].forEach((n, j) => {
  const [r, ptr] = R[n];
  T[84 + j] = ["ldl", n, `${n < 4 ? `movzx ecx, ${ptr}` : `mov ${r}, ${ptr}`} ptr {m}; mov ${ptr} ptr {l}, ${r}`];
  T[88 + j] = ["stl", n, `mov ${r}, ${ptr} ptr {l}; mov ${ptr} ptr {m}, ${r}`];
});
T[12] = ["const", 16, "mov rax, (8 byte thấp); mov qword ptr {s}, rax; mov rax, (8 byte cao); mov qword ptr {s}+8, rax"];
T[13] = ["shuffle", 2, "pshufb xmm0, K(chọn từ a); pshufb xmm1, K(chọn từ b); por xmm0, xmm1"];

// Sinh mã cho @253:k. c = ngữ cảnh của bộ dịch (src/x64.js): E, sa, d, ea, memarg, byte, imm, h, push, konst.
function simd(k, c) {
  const t = T[k];
  if (!t) throw new Error(`không có mã @253:${k}`);
  const [kind, n, tpl] = t;
  const K = s => s.replace(/K\((\w+)\)/g, (_, nm) => `xmmword ptr [rip + ${c.konst(nm, KONST[nm])}]`);
  const out = (s, sub = {}) => K(s).split("; ").forEach(line => c.E(line.replace(/\{(\w)\}/g, (_, ph) => sub[ph])));
  const ldv = (j, slot) => c.E(`movups xmm${j}, xmmword ptr [${c.sa(slot)}]`);
  const stv = slot => c.E(`movups xmmword ptr [${c.sa(slot)}], xmm0`);
  c.E(`// ${SIMD_NAME[k]}`);
  const lane = (count) => { const l = c.byte(); if (l >= count) throw new Error(`làn ${l} vượt ${count} làn`); return l; };
  switch (kind) {
    case "v": for (let j = 0; j < n; j++) ldv(j, c.h - n + j); out(tpl); c.h -= n - 1; stv(c.h - 1); break;
    case "s": ldv(0, c.h - 1); out(tpl); c.E(`mov ${c.q(c.h - 1)}, rax`); break;
    case "sh": c.E(`mov ecx, ${c.d(c.h - 1)}`); c.E(`and ecx, ${n - 1}`); c.h--; ldv(0, c.h - 1); out(tpl); stv(c.h - 1); break;
    case "splat": out(tpl, { s: `[${c.sa(c.h - 1)}]` }); stv(c.h - 1); break;
    case "ext": { const l = lane(16 / n); out(tpl, { l: `[${c.sa(c.h - 1)} + ${l * n}]` }); c.E(`mov ${c.q(c.h - 1)}, rax`); break; }
    case "rep": { const l = lane(16 / n); out(tpl, { s: `[${c.sa(c.h - 1)}]`, l: `[${c.sa(c.h - 2)} + ${l * n}]` }); c.h--; break; }
    case "ld": c.needMem(); c.ea(c.h - 1, c.memarg(), n); out(tpl, { m: "[r15 + rax]" }); stv(c.h - 1); break;
    case "st": { c.needMem(); const o = c.memarg(); c.ea(c.h - 2, o, n); out(tpl, { s: `[${c.sa(c.h - 1)}]`, m: "[r15 + rax]" }); c.h -= 2; break; }
    case "ldl": {                                     // địa chỉ ở h-2, v128 ở h-1: thay làn trên ô h-1, rồi chép về ô h-2
      c.needMem(); const o = c.memarg(), l = lane(16 / n); c.ea(c.h - 2, o, n);
      out(tpl, { m: "[r15 + rax]", l: `[${c.sa(c.h - 1)} + ${l * n}]` }); ldv(0, c.h - 1); c.h--; stv(c.h - 1); break;
    }
    case "stl": { c.needMem(); const o = c.memarg(), l = lane(16 / n); c.ea(c.h - 2, o, n); out(tpl, { m: "[r15 + rax]", l: `[${c.sa(c.h - 1)} + ${l * n}]` }); c.h -= 2; break; }
    case "const": {
      const bs = c.bytes(16), dv = new DataView(bs.buffer, bs.byteOffset, 16);
      c.imm("rax", dv.getBigUint64(0, true)); c.E(`mov qword ptr [${c.sa(c.h)}], rax`);
      c.imm("rax", dv.getBigUint64(8, true)); c.E(`mov qword ptr [${c.sa(c.h)} + 8], rax`); c.push(1); break;
    }
    case "shuffle": {                                 // làn 0..15 lấy từ a, 16..31 từ b; pshufb ghi 0 khi bit 7 của chỉ số bật
      const ls = [...c.bytes(16)];
      if (ls.some(l => l > 31)) throw new Error("i8x16.shuffle: chỉ số làn vượt 31");
      const pack = f => { let lo = 0n, hi = 0n; ls.forEach((l, i) => { const b = BigInt(f(l)); if (i < 8) lo |= b << BigInt(8 * i); else hi |= b << BigInt(8 * (i - 8)); }); return [lo, hi]; };
      const ka = pack(l => l < 16 ? l : 0x80), kb = pack(l => l >= 16 ? l - 16 : 0x80);
      const na = "shf" + ka.map(x => x.toString(16)).join("_"), nb = "shf" + kb.map(x => x.toString(16)).join("_");
      ldv(0, c.h - 2); ldv(1, c.h - 1);
      c.E(`pshufb xmm0, xmmword ptr [rip + ${c.konst(na, ka)}]`); c.E(`pshufb xmm1, xmmword ptr [rip + ${c.konst(nb, kb)}]`); c.E("por xmm0, xmm1");
      c.h--; stv(c.h - 1); break;
    }
  }
}

module.exports = { T, KONST, SIMD_IMM, SIMD_NAME, simd };
