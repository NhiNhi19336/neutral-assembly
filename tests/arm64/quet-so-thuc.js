// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Sinh một chương trình hợp ngữ AArch64 chạy MỌI lệnh số thực mà bộ dịch dùng (và vài lệnh bài đột biến dùng)
// trên nhiều mẫu bit
// (NaN yên và báo hiệu có tải, ±0, ±vô cực, số dưới chuẩn, các biên đổi kiểu, số ngẫu nhiên),
// rồi in kết quả dưới dạng bit (và cờ NZCV sau fcmp). Chạy trên qemu và trên bộ giả lập thì hai bên
// phải in giống hệt nhau đến từng byte: đó là cách kiểm phần số thực của bộ giả lập.
"use strict";

function lcg(seed) { let s = BigInt(seed); return () => { s = (s * 6364136223846793005n + 1442695040888963407n) & ((1n << 64n) - 1n); return s; }; }

const F32 = [0x00000000, 0x80000000, 0x3f800000, 0xbf800000, 0x3f000000, 0xbf000000, 0x3fc00000, 0x40200000, 0xc0200000,
  0x40600000, 0x3effffff, 0x3f7fffff, 0x7f7fffff, 0xff7fffff, 0x00800000, 0x007fffff, 0x00000001, 0x80000001,
  0x7f800000, 0xff800000, 0x7fc00000, 0xffc00000, 0x7fc12345, 0x7f800001, 0xff812345, 0x7fbfffff,
  0x4f000000, 0xcf000000, 0x4effffff, 0xcf000001, 0x4f800000, 0x4f7fffff, 0x5f000000, 0xdf000000, 0x5effffff,
  0x5f800000, 0x5f7fffff, 0xbf7fffff, 0x4b000001, 0x4b7fffff, 0x40490fdb].map(BigInt);
const F64 = [0n, 1n << 63n, 0x3ff0000000000000n, 0xbff0000000000000n, 0x3fe0000000000000n, 0xbfe0000000000000n,
  0x3ff8000000000000n, 0x4004000000000000n, 0xc004000000000000n, 0x3fdfffffffffffffn, 0x7fefffffffffffffn,
  0x0010000000000000n, 0x000fffffffffffffn, 1n, 0x8000000000000001n, 0x7ff0000000000000n, 0xfff0000000000000n,
  0x7ff8000000000000n, 0xfff8000000000000n, 0x7ff8000000012345n, 0x7ff0000000000001n, 0xfff0123456789abcn,
  0x7ff7ffffffffffffn, 0x41e0000000000000n, 0xc1e0000000000000n, 0x41dfffffffc00000n, 0xc1e0000000200000n,
  0xc1e00000001fffffn, 0x41efffffffe00000n, 0x41f0000000000000n, 0x43e0000000000000n, 0xc3e0000000000000n,
  0x43dfffffffffffffn, 0x43f0000000000000n, 0x43efffffffffffffn, 0xbfefffffffffffffn, 0x4330000000000001n,
  0x400921fb54442d18n, 0x36a0000000000000n, 0x47efffffe0000000n, 0x47efffff00000000n, 0x380fffffe0000000n].map(BigInt);
const INTS = [0n, 1n, -1n, 2n, 3n, 0x7fffffffn, 0x80000000n, 0xffffffffn, 0x1000001n, 0x1000003n, 0x1000002n, 0x2000005n,
  (1n << 53n) + 1n, (1n << 53n) + 3n, (1n << 63n) - 1n, -(1n << 63n), (1n << 62n) + (1n << 39n), (1n << 62n) + (1n << 38n) + 1n,
  0xffffffffffffffffn, 0x8000008000000000n, 0x8000008000000001n, -0x1000001n].map(v => BigInt.asUintN(64, v));

function patterns(base, W, n, seed) {
  const r = lcg(seed), out = base.slice(), m = (1n << BigInt(W)) - 1n;
  for (let i = 0; i < n; i++) out.push(r() & m);
  return out;
}

// Trả về { asm, count } — count là số ô 8 byte chương trình sẽ in ra.
function generate(opts = {}) {
  const P32 = patterns(F32, 32, opts.random ?? 12, 7), P64 = patterns(F64, 64, opts.random ?? 12, 11);
  const PI = patterns(INTS, 64, opts.random ?? 12, 13);
  const data = [], code = [];
  let outCount = 0, lab = 0;
  const table = vals => { const name = `T${lab++}`; data.push(`${name}:`); for (const v of vals) data.push(`    .quad ${v}`); return name; };
  // vòng lặp qua một bảng: mỗi phần tử chiếm "stride" byte; body nhận x19 trỏ tới phần tử, ghi vào [x21] rồi tăng x21
  const loop = (name, n, stride, body) => {
    const L = `L${lab++}`;
    code.push(`    adrp x19, ${name}`, `    add x19, x19, :lo12:${name}`, `    mov x20, #${n}`, `${L}:`);
    body.forEach(l => code.push("    " + l));
    outCount += n * body.filter(l => l.startsWith("str ") && l.includes("[x21]\n")).length;
    code.push(`    add x19, x19, #${stride}`, `    subs x20, x20, #1`, `    b.ne ${L}`);
  };
  // ghi một ô 8 byte rồi tiến x21 (dùng độ lệch không dấu cho cả thanh ghi số thực)
  const out = reg => `str ${reg}, [x21]\n    add x21, x21, #8`;
  for (const [P, r] of [[P32, "s"], [P64, "d"]]) {
    const pairs = []; for (const a of P) for (const b of P) pairs.push(a, b);
    const T2 = table(pairs), T1 = table(P), np = P.length * P.length;
    for (const op of ["fadd", "fsub", "fmul", "fdiv", "fmin", "fmax", "fminnm", "fmaxnm"])
      loop(T2, np, 16, [`ldr ${r}0, [x19]`, `ldr ${r}1, [x19, #8]`, `${op} ${r}0, ${r}0, ${r}1`, out("d0")]);
    // fcmp: ghi 4 cờ bằng cset
    loop(T2, np, 16, [`ldr ${r}0, [x19]`, `ldr ${r}1, [x19, #8]`, `fcmp ${r}0, ${r}1`, "cset x9, mi", "cset x10, eq", "cset x11, cs", "cset x12, vs",
      "orr x9, x10, x9, lsl #1", "orr x9, x11, x9, lsl #1", "orr x9, x12, x9, lsl #1", out("x9")]);
    // nạp s/d khi 64 bit cao của d0 đang bẩn: lệnh nạp phải xoá phần trên
    loop(T1, P.length, 8, ["fmov d0, x23", `ldr ${r}0, [x19]`, out("d0")]);
    for (const op of ["fsqrt", "frintn", "frintp", "frintm", "frintz", "frinta", "fabs", "fneg"])
      loop(T1, P.length, 8, [`ldr ${r}0, [x19]`, `${op} ${r}0, ${r}0`, out("d0")]);
    const o = r === "s" ? "d" : "s";
    loop(T1, P.length, 8, [`ldr ${r}0, [x19]`, `fcvt ${o}0, ${r}0`, out("d0")]);
    for (const g of ["w", "x"]) for (const op of ["fcvtzs", "fcvtzu"])
      loop(T1, P.length, 8, [`ldr ${r}0, [x19]`, `${op} ${g}9, ${r}0`, out("x9")]);
    // fmov qua thanh ghi số nguyên, cả hai chiều
    const g = r === "s" ? "w" : "x";
    loop(T1, P.length, 8, [`ldr ${g}9, [x19]`, `fmov ${r}0, ${g}9`, `fmov ${g}10, ${r}0`, out("x10"), out("d0")]);
    const TI = table(PI);
    for (const g2 of ["w", "x"]) for (const op of ["scvtf", "ucvtf"])
      loop(TI, PI.length, 8, [`ldr x9, [x19]`, `${op} ${r}0, ${g2}9`, out("d0")]);
  }
  // Lệnh NEON số thực (SIMD làn số thực): mỗi vectơ ghép các mẫu ở vị trí khác nhau, nên mọi cặp mẫu đều gặp nhau ở làn 0
  // và mỗi làn đều nhận đủ loại mẫu. Ghi cả 16 byte kết quả (hai ô 8 byte).
  const outQ = reg => [out(`d${reg}`), `umov x9, v${reg}.d[1]`, out("x9")];
  const vec = (P, W, idx) => {                                              // các làn -> các số 64 bit của bảng
    const m = (1n << BigInt(W)) - 1n, ls = idx.map(k => P[k % P.length] & m);
    if (W === 64) return ls;
    return [ls[0] | (ls[1] << 32n), ls[2] | (ls[3] << 32n)];
  };
  for (const [P, a, W] of [[P32, "4s", 32], [P64, "2d", 64]]) {
    const n = P.length, rows2 = [], rows1 = [];
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++)
      rows2.push(...vec(P, W, [i, j, i + j, 7 * i + j]), ...vec(P, W, [j, i, i + 3 * j, 5 * i + j]));
    for (let i = 0; i < n; i++) rows1.push(...vec(P, W, [i, i + 1, i + 5, i + 11]));
    const T2 = table(rows2), T1 = table(rows1);
    for (const op of ["fadd", "fsub", "fmul", "fdiv", "fmin", "fmax", "fcmeq", "fcmge", "fcmgt"])
      loop(T2, n * n, 32, ["ldr q0, [x19]", "ldr q1, [x19, #16]", `${op} v0.${a}, v0.${a}, v1.${a}`, ...outQ(0)]);
    // pmin/pmax của bộ dịch: so rồi chọn bit
    loop(T2, n * n, 32, ["ldr q0, [x19]", "ldr q1, [x19, #16]", `fcmgt v2.${a}, v0.${a}, v1.${a}`, "bsl v2.16b, v1.16b, v0.16b", ...outQ(2)]);
    for (const op of ["fsqrt", "frintn", "frintp", "frintm", "frintz", "fabs", "fneg", "fcvtzs", "fcvtzu"])
      loop(T1, n, 16, ["ldr q0, [x19]", `${op} v0.${a}, v0.${a}`, ...outQ(0)]);
  }
  {
    // đổi độ chính xác: fcvtn ghi .2s phải xoá nửa cao (nguồn có nửa cao khác 0), fcvtl lấy nửa thấp
    const n64 = P64.length, n32 = P32.length, rD = [], rS = [], rI = [];
    for (let i = 0; i < n64; i++) rD.push(...vec(P64, 64, [i, i + 3]));
    for (let i = 0; i < n32; i++) rS.push(...vec(P32, 32, [i, i + 1, i + 2, i + 7]));
    for (let i = 0; i < PI.length; i++) rI.push(PI[i], PI[(i + 5) % PI.length]);
    const TD = table(rD), TS = table(rS), TI = table(rI);
    loop(TD, n64, 16, ["ldr q0, [x19]", "fcvtn v0.2s, v0.2d", ...outQ(0)]);
    loop(TS, n32, 16, ["ldr q0, [x19]", "fcvtl v0.2d, v0.2s", ...outQ(0)]);
    // số nguyên -> số thực theo làn, và các lệnh đi kèm của trunc_sat_zero, convert_low
    for (const ins of ["scvtf v0.4s, v0.4s", "ucvtf v0.4s, v0.4s", "scvtf v0.2d, v0.2d", "ucvtf v0.2d, v0.2d", "sqxtn v0.2s, v0.2d", "uqxtn v0.2s, v0.2d",
      "sxtl v0.2d, v0.2s", "uxtl v0.2d, v0.2s"])
      loop(TI, PI.length, 16, ["ldr q0, [x19]", ins, ...outQ(0)]);
  }
  const asm = [
    "    .text", "    .globl _start", "_start:",
    "    adrp x21, OUT", "    add x21, x21, :lo12:OUT", "    mov x22, x21",
    // làm bẩn 64 bit cao của d0 để thấy lệnh s có xoá phần trên không
    "    mov x23, #-1", "    fmov d0, x23", "    fmov d1, x23",
    ...code,
    "    mov x0, #1", "    mov x1, x22", "    sub x2, x21, x22", "    mov x8, #64", "    svc #0",
    "    mov x0, #0", "    mov x8, #93", "    svc #0",
    "    .data", "    .p2align 3", ...data,
    "    .bss", "    .p2align 3", "OUT:", `    .zero ${8 * outCount}`, "",
  ].join("\n");
  return { asm, count: outCount };
}

module.exports = { generate, F32, F64, INTS };
if (require.main === module) process.stdout.write(generate().asm);
