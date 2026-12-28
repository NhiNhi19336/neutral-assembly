// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Bảng từ của trình hợp ngữ x86-64 (x64-ma.mam): tên -> [dạng, x, mã, y] / the x86-64 assembler's word table.
"use strict";
const DANG = ["", "FIXED", "REP", "JUMP", "CALL", "PUSH", "UNARY", "SET", "IMUL", "SSE", "CMPPS", "ALU", "MOV", "MOVABS", "LEA", "TEST", "SHIFT", "BT", "GPRM", "MOVX", "SSESHIFT", "MOVPS", "MOVD", "CVTIN", "CVTOUT"];
const I = Object.fromEntries(DANG.map((d, i) => [d, i])), LENH = {}, THANH_GHI = {}, CHI_THI = {};
const f = (d, s) => s.trim().split(/\s+/).forEach(x => { const [t, ...b] = x.split(":"); LENH[t] = [I[d], ...b.map(h => parseInt(h, 16))]; });
f("FIXED", "ret:0:c3 cld:0:fc std:0:fd cdq:0:99 cqo:48:99 syscall:f:5 movsb:0:a4 movsq:48:a5 stosb:0:aa stosq:48:ab"); f("REP", "rep");
const CC = "o no b ae e ne be a s ns p np l ge le g".split(" "), CUNG = { z: "e", nz: "ne", c: "b", nc: "ae" }, cc = [...CC.map((c, i) => [c, i]), ...Object.entries(CUNG).map(([a, b]) => [a, CC.indexOf(b)])];
for (const [c, i] of cc) { LENH["j" + c] = [I.JUMP, 0, 0x70 + i]; LENH["set" + c] = [I.SET, 0, 0x90 + i]; LENH["cmov" + c] = [I.GPRM, 1, 0x40 + i]; }
f("JUMP", "jmp:0:eb"); f("CALL", "call"); f("PUSH", "push:0:50 pop:0:58");
f("UNARY", "not:2:f6 neg:3:f6 mul:4:f6 div:6:f6 idiv:7:f6 inc:0:fe dec:1:fe"); f("IMUL", "imul");
"add or adc sbb and sub xor cmp".split(" ").forEach((t, i) => { LENH[t] = [I.ALU, i, 8 * i]; });
f("MOV", "mov"); f("MOVABS", "movabs"); f("LEA", "lea"); f("TEST", "test"); f("SHIFT", "rol:0 ror:1 shl:4 shr:5 sar:7"); f("BT", "btr:6 btc:7");
f("GPRM", "bsf:1:bc bsr:1:bd popcnt:9:b8 movsxd:0:63"); f("MOVX", "movzx:0:b6 movsx:0:be");
f("MOVPS", "movups:1:10 movaps:1:28 movss:9:10 movsd:d:10"); f("MOVD", "movd:0 movq:1");
f("CVTIN", "cvtsi2ss:9 cvtsi2sd:d"); f("CVTOUT", "cvttss2si:9 cvttsd2si:d");
f("SSESHIFT", "psllw:6:f1:71 pslld:6:f2:72 psllq:6:f3:73 psrlw:2:d1:71 psrld:2:d2:72 psrlq:2:d3:73 psraw:4:e1:71 psrad:4:e2:72 psrldq:3:0:73");
// tên:mã, theo tiền tố và bảng (pm trong x64-ma.mam) / name:opcode per prefix and map
const SSE = {
  1: "ucomiss:2e xorps:57 andps:54 orps:56 addps:58 subps:5c mulps:59 divps:5e sqrtps:51 minps:5d maxps:5f andnps:55 movmskps:50 shufps:c6 unpcklps:14 cvtdq2ps:5b cvtps2pd:5a",
  5: "ucomisd:2e andpd:54 orpd:56 xorpd:57 addpd:58 subpd:5c mulpd:59 divpd:5e sqrtpd:51 minpd:5d maxpd:5f andnpd:55 movmskpd:50 cvtpd2ps:5a cvttpd2dq:e6 paddb:fc paddw:fd paddd:fe paddq:d4 " +
    "paddsb:ec paddsw:ed paddusb:dc paddusw:dd psubb:f8 psubw:f9 psubd:fa psubq:fb psubsb:e8 psubsw:e9 psubusb:d8 psubusw:d9 pmullw:d5 pmulhw:e5 pmulhuw:e4 pmuludq:f4 pmaddwd:f5 " +
    "pminsw:ea pmaxsw:ee pminub:da pmaxub:de pavgb:e0 pavgw:e3 pcmpeqb:74 pcmpeqw:75 pcmpeqd:76 pcmpgtb:64 pcmpgtw:65 pcmpgtd:66 pand:db pandn:df por:eb pxor:ef pshufd:70 " +
    "punpcklbw:60 punpckhbw:68 punpcklwd:61 punpckhwd:69 punpcklqdq:6c packsswb:63 packuswb:67 packssdw:6b pmovmskb:d7",
  6: "pshufb:0 pabsb:1c pabsw:1d pabsd:1e pmaddubsw:4 pmulhrsw:b pminsb:38 pmaxsb:3c pminuw:3a pmaxuw:3e pminsd:39 pmaxsd:3d pminud:3b pmaxud:3f pmulld:40 pmuldq:28 pcmpeqq:29 packusdw:2b " +
    "pmovsxbw:20 pmovsxwd:23 pmovsxdq:25 pmovzxbw:30 pmovzxwd:33 pmovzxdq:35 ptest:17 pcmpgtq:37",
  7: "roundss:a roundsd:b pblendw:e roundps:8 roundpd:9",
  9: "addss:58 subss:5c mulss:59 divss:5e sqrtss:51 minss:5d maxss:5f cvtss2sd:5a cvttps2dq:5b cvtdq2pd:e6",
  13: "addsd:58 subsd:5c mulsd:59 divsd:5e sqrtsd:51 minsd:5d maxsd:5f cvtsd2ss:5a pshuflw:70",
};
for (const [pm, s] of Object.entries(SSE)) for (const x of s.split(" ")) { const [t, m] = x.split(":"); LENH[t] = [I.SSE, +pm, parseInt(m, 16)]; }
["eq", "lt", "le", "unord", "neq"].forEach((c, i) => ["ps", "pd"].forEach((s, j) => { LENH["cmp" + c + s] = [I.CMPPS, 1 + 4 * j, 0xc2, i]; }));
// thanh ghi: [số, cỡ]; 32 = chữ chỉ cỡ, 33 = rip / registers: [number, size]; 32 = size word, 33 = rip
"ax cx dx bx sp bp si di".split(" ").forEach((t, i) => { THANH_GHI["r" + t] = [i, 64]; THANH_GHI["e" + t] = [i, 32]; THANH_GHI[t] = [i, 16]; });
"al cl dl bl spl bpl sil dil".split(" ").forEach((t, i) => { THANH_GHI[t] = [i, 8]; });
for (let i = 8; i < 16; i++) [["", 64], ["d", 32], ["w", 16], ["b", 8]].forEach(([d, z]) => { THANH_GHI["r" + i + d] = [i, z]; });
for (let i = 0; i < 16; i++) THANH_GHI["xmm" + i] = [i, 128];
[["byte", 8], ["word", 16], ["dword", 32], ["qword", 64], ["xmmword", 128]].forEach(([t, z]) => { THANH_GHI[t] = [32, z]; });
THANH_GHI.rip = [33, 64];
[".globl:0 .intel_syntax:0 .text:1 .data:2 .bss:3 .p2align:4 .zero:5 .ascii:6 .byte:11 .short:12 .long:14 .quad:18"].join().split(" ").forEach(x => { const [t, n] = x.split(":"); CHI_THI[t] = [+n]; });
const bang = [[1, THANH_GHI], [2, CHI_THI], [3, LENH]].flatMap(([k, b]) => Object.entries(b).flatMap(([t, v]) => [k, t.length, ...[0, 1, 2, 3].map(i => v[i] || 0), ...Buffer.from(t)])).concat(0);
module.exports = { bang, DANG, LENH };
