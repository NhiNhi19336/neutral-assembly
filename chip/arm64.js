// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Bảng lệnh ARM64 (AArch64) của dự án phụ chip/. ARM64 không có byte lệnh: mỗi lệnh là một từ 32 bit, các trường nằm rải.
// Vì vậy số @N ở đây là số thứ tự trong bảng, cố định mãi (chỉ thêm vào cuối, không đổi số cũ).
// Mỗi số là đúng một cách mã hóa, toàn bộ dạng 64 bit (thanh ghi X), trừ ldrb/strb đọc ghi một byte qua thanh ghi W.
// ARM64 has no opcode byte, so @N is the row number of this table, fixed forever (append only).
// Thanh ghi 0..30 là X0..X30; số 31 là SP ở chỗ bảng ghi "sp", là XZR (số 0) ở chỗ khác.
"use strict";

// kieu: r3 (d,n,m), i12 (d,n,imm 0..4095), m16 (d,imm16,dịch 0/16/32/48), r4 (d,n,m,a), o8 (t,[n+off] off chia hết 8, 0..32760),
//       o1 (t,[n+off] 0..4095), cap (t1,t2,[n+off] off chia hết 8, -512..504), b26 (nhãn), bc (điều kiện, nhãn),
//       cb (t, nhãn), rn (n), svc (imm16), cs (d,n,m,điều kiện), adr (d, nhãn), khong,
//       đợt 2: sh6 (d,n,số bit 0..63: lsl/lsr/asr là ubfm/sbfm), tb (t, bit 0..63, nhãn ±32 KiB), lit (t, nhãn: nạp 64 bit tại nhãn),
//       o (t,[n+off], off chia hết c, 0..4095*c; t là W hay X theo cột w), rr (t, n, m: ô nhớ [n + m*c]), i9 (t,[n+off] -256..255, ghi lại),
//       r2 (d, n),
//       đợt 3: dạng 32 bit (w32: thanh ghi W, 31 là WZR hoặc WSP), fp (thanh ghi số thực theo cột lop), fcs (fcsel d, n, m, điều kiện),
//       o với cột w là d hay s (nạp/lưu số thực)
// sp: các trường được hiểu là SP khi bằng 31 (chỉ để in ra hợp ngữ chuẩn; mã máy không đổi)
const B = [
  ["add", "r3", 0x8b000000], ["sub", "r3", 0xcb000000], ["adds", "r3", 0xab000000], ["subs", "r3", 0xeb000000],
  ["and", "r3", 0x8a000000], ["orr", "r3", 0xaa000000], ["eor", "r3", 0xca000000],
  ["add", "i12", 0x91000000, "dn"], ["sub", "i12", 0xd1000000, "dn"], ["adds", "i12", 0xb1000000, "n"], ["subs", "i12", 0xf1000000, "n"],
  ["movz", "m16", 0xd2800000], ["movk", "m16", 0xf2800000], ["movn", "m16", 0x92800000],
  ["madd", "r4", 0x9b000000], ["msub", "r4", 0x9b008000],
  ["sdiv", "r3", 0x9ac00c00], ["udiv", "r3", 0x9ac00800], ["lslv", "r3", 0x9ac02000], ["lsrv", "r3", 0x9ac02400], ["asrv", "r3", 0x9ac02800],
  ["ldr", "o8", 0xf9400000, "n"], ["str", "o8", 0xf9000000, "n"], ["ldrb", "o1", 0x39400000, "n"], ["strb", "o1", 0x39000000, "n"],
  ["stp", "cap", 0xa9000000, "n"], ["ldp", "cap", 0xa9400000, "n"],
  ["stp", "cap", 0xa9800000, "n", "!"], ["ldp", "cap", 0xa8c00000, "n", "sau"],
  ["b", "b26", 0x14000000], ["bl", "b26", 0x94000000], ["b.", "bc", 0x54000000],
  ["cbz", "cb", 0xb4000000], ["cbnz", "cb", 0xb5000000],
  ["ret", "rn", 0xd65f0000], ["br", "rn", 0xd61f0000], ["blr", "rn", 0xd63f0000],
  ["svc", "svc", 0xd4000001], ["csel", "cs", 0x9a800000], ["csinc", "cs", 0x9a800400],
  ["nop", "khong", 0xd503201f], ["adr", "adr", 0x10000000],
  // Đợt 2 (21/12/2026), từ @43: chỉ thêm vào cuối, không đổi số cũ.
  ["ands", "r3", 0xea000000], ["bic", "r3", 0x8a200000], ["orn", "r3", 0xaa200000], ["eon", "r3", 0xca200000],
  ["umulh", "r3", 0x9bc07c00], ["smulh", "r3", 0x9b407c00], ["rorv", "r3", 0x9ac02c00],
  ["lsl", "sh6", 0xd3400000], ["lsr", "sh6", 0xd340fc00], ["asr", "sh6", 0x9340fc00],
  ["csinv", "cs", 0xda800000], ["csneg", "cs", 0xda800400],
  ["tbz", "tb", 0x36000000], ["tbnz", "tb", 0x37000000],
  ["ldr", "lit", 0x58000000],
  ["ldr", "o", 0xb9400000, "n", "", 4, "w"], ["str", "o", 0xb9000000, "n", "", 4, "w"], ["ldrsw", "o", 0xb9800000, "n", "", 4, "x"],
  ["ldrh", "o", 0x79400000, "n", "", 2, "w"], ["strh", "o", 0x79000000, "n", "", 2, "w"], ["ldrsh", "o", 0x79800000, "n", "", 2, "x"],
  ["ldrsb", "o", 0x39800000, "n", "", 1, "x"],
  ["ldr", "rr", 0xf8607800, "n", "", 8, "x"], ["str", "rr", 0xf8207800, "n", "", 8, "x"],
  ["ldrb", "rr", 0x38606800, "n", "", 1, "w"], ["strb", "rr", 0x38206800, "n", "", 1, "w"],
  ["str", "i9", 0xf8000c00, "n", "!"], ["ldr", "i9", 0xf8400400, "n", "sau"],
  ["clz", "r2", 0xdac01000], ["rbit", "r2", 0xdac00000], ["rev", "r2", 0xdac00c00],
].map(([ten, kieu, goc, sp = "", them = "", c = 0, w = ""]) => ({ ten, kieu, goc, sp, them, c, w }));

// Đợt 3 (22/12/2026), từ @74: dạng 32 bit (thanh ghi W) cho các phép số nguyên, theo đúng thứ tự hàng 64 bit ở trên.
// Phần lớn là từ gốc 64 bit bỏ bit 31 (sf = 0); lsl/lsr/asr, rev, cbz/cbnz có từ gốc riêng vì trường khác.
const RIENG32 = { lsl: 0x53000000, lsr: 0x53007c00, asr: 0x13007c00, rev: 0x5ac00800 };
const KHONG32 = new Set(["umulh", "smulh", "clz_x"]);
B.push(...B.filter(e => ["r3", "i12", "m16", "r4", "sh6", "cs", "r2", "cb"].includes(e.kieu) && !KHONG32.has(e.ten))
  .map(e => ({ ...e, goc: (RIENG32[e.ten] ?? (e.goc & 0x7fffffff)) >>> 0, w32: true })));

// Đợt 3, sau dạng 32 bit: số thực (thanh ghi D = số thực 64 bit, S = 32 bit; số 0..31). Cột lop: loại thanh ghi của Rd, Rn, Rm
// (d, s, x, w; "-" là không có trường đó).
B.push(...[
  ["fmov", "fp", 0x1e604000, "dd-"], ["fadd", "fp", 0x1e602800, "ddd"], ["fsub", "fp", 0x1e603800, "ddd"], ["fmul", "fp", 0x1e600800, "ddd"],
  ["fdiv", "fp", 0x1e601800, "ddd"], ["fsqrt", "fp", 0x1e61c000, "dd-"], ["fabs", "fp", 0x1e60c000, "dd-"], ["fneg", "fp", 0x1e614000, "dd-"],
  ["fmin", "fp", 0x1e605800, "ddd"], ["fmax", "fp", 0x1e604800, "ddd"], ["fcmp", "fp", 0x1e602000, "-dd"],
  ["fmov", "fp", 0x9e670000, "dx-"], ["fmov", "fp", 0x9e660000, "xd-"], ["scvtf", "fp", 0x9e620000, "dx-"], ["fcvtzs", "fp", 0x9e780000, "xd-"],
  ["ucvtf", "fp", 0x9e630000, "dx-"], ["fcvtzu", "fp", 0x9e790000, "xd-"],
  ["fcvt", "fp", 0x1e22c000, "ds-"], ["fcvt", "fp", 0x1e624000, "sd-"],
  ["fmov", "fp", 0x1e204000, "ss-"], ["fadd", "fp", 0x1e202800, "sss"], ["fsub", "fp", 0x1e203800, "sss"], ["fmul", "fp", 0x1e200800, "sss"],
  ["fdiv", "fp", 0x1e201800, "sss"], ["fsqrt", "fp", 0x1e21c000, "ss-"], ["fcmp", "fp", 0x1e202000, "-ss"],
  ["fmov", "fp", 0x1e270000, "sw-"], ["fmov", "fp", 0x1e260000, "ws-"], ["scvtf", "fp", 0x1e220000, "sw-"], ["fcvtzs", "fp", 0x1e380000, "ws-"],
  ["fcsel", "fcs", 0x1e600c00, "ddd"],
  ["ldr", "o", 0xfd400000, "n", "", 8, "d"], ["str", "o", 0xfd000000, "n", "", 8, "d"],
  ["ldr", "o", 0xbd400000, "n", "", 4, "s"], ["str", "o", 0xbd000000, "n", "", 4, "s"],
].map(([ten, kieu, goc, a4 = "", them = "", c = 0, w = ""]) => kieu === "o" ? { ten, kieu, goc, sp: a4, them, c, w } : { ten, kieu, goc, lop: a4, sp: "" }));
B.forEach((e, i) => { e.so = "@" + (i + 1); });

const TOAN_HANG = { r3: ["r", "r", "r"], i12: ["r", "r", "u12"], m16: ["r", "u16", "dich"], r4: ["r", "r", "r", "r"], o8: ["r", "m"], o1: ["r", "m"],
  cap: ["r", "r", "m"], b26: ["nhan"], bc: ["dk", "nhan"], cb: ["r", "nhan"], rn: ["r"], svc: ["u16"], cs: ["r", "r", "r", "dk"], adr: ["r", "nhan"], khong: [],
  sh6: ["r", "r", "i6"], tb: ["r", "i6", "nhan"], lit: ["r", "nhan"], o: ["r", "m"], rr: ["r", "r", "r"], i9: ["r", "m"], r2: ["r", "r"],
  fcs: ["r", "r", "r", "dk"] };
// Dạng fp có số toán hạng theo cột lop (bỏ "-"). / fp forms take one register per non-"-" letter of lop.
const toanHang = e => e.kieu === "fp" ? [...e.lop].filter(c => c !== "-").map(() => "r") : TOAN_HANG[e.kieu];
const DK = ["eq", "ne", "hs", "lo", "mi", "pl", "vs", "vc", "hi", "ls", "ge", "lt", "gt", "le", "al", "nv"];

const tu = w => [w & 255, w >>> 8 & 255, w >>> 16 & 255, w >>> 24 & 255];
function loi(dk, s) { if (!dk) throw new Error(s); }
function ma(e, o, cuoi) {
  const g = e.goc, R = x => x.r;
  let w;
  switch (e.kieu) {
    case "r3": w = g | R(o[2]) << 16 | R(o[1]) << 5 | R(o[0]); break;
    case "i12": w = g | o[2] << 10 | R(o[1]) << 5 | R(o[0]); break;
    case "m16": loi((e.w32 ? [0, 16] : [0, 16, 32, 48]).includes(o[2]), e.w32 ? "dịch phải là 0 hay 16 (thanh ghi W)" : "dịch phải là 0, 16, 32 hay 48");
      w = g | (o[2] / 16) << 21 | o[1] << 5 | R(o[0]); break;
    case "r4": w = g | R(o[2]) << 16 | R(o[3]) << 10 | R(o[1]) << 5 | R(o[0]); break;
    case "o8": loi(o[1].d % 8 === 0 && o[1].d >= 0 && o[1].d <= 32760, "độ dời phải chia hết 8, từ 0 tới 32760");
      w = g | (o[1].d / 8) << 10 | o[1].m << 5 | R(o[0]); break;
    case "o1": loi(o[1].d >= 0 && o[1].d <= 4095, "độ dời phải từ 0 tới 4095"); w = g | o[1].d << 10 | o[1].m << 5 | R(o[0]); break;
    case "cap": loi(e.ten !== "ldp" || R(o[0]) !== R(o[1]), "ldp hai thanh ghi đích phải khác nhau");
      loi(!e.them || o[2].m === 31 || (o[2].m !== R(o[0]) && o[2].m !== R(o[1])), "có ghi lại vào thanh ghi gốc thì gốc phải khác thanh ghi dữ liệu");
      loi(o[2].d % 8 === 0 && o[2].d >= -512 && o[2].d <= 504, "độ dời phải chia hết 8, từ -512 tới 504");
      w = g | ((o[2].d / 8) & 0x7f) << 15 | R(o[1]) << 10 | o[2].m << 5 | R(o[0]); break;
    case "b26": { const d = cuoi(4, o[0]) + 4; loi(d % 4 === 0 && d >= -(1 << 27) && d < 1 << 27, "nhảy quá xa"); w = g | (d >> 2) & 0x3ffffff; break; }
    case "bc": case "cb": case "lit": { const d = cuoi(4, o[1]) + 4; loi(d >= -(1 << 20) && d < 1 << 20, "nhảy quá xa");
      loi(d % 4 === 0, "nhãn phải cách lệnh một bội của 4 byte");
      w = g | ((d >> 2) & 0x7ffff) << 5 | (e.kieu === "bc" ? o[0] : R(o[0])); break; }
    case "tb": { const d = cuoi(4, o[2]) + 4; loi(d % 4 === 0 && d >= -(1 << 15) && d < 1 << 15, "nhảy quá xa (±32 KiB) hoặc lệch 4 byte");
      w = g | (o[1] >> 5) << 31 | (o[1] & 31) << 19 | ((d >> 2) & 0x3fff) << 5 | R(o[0]); break; }
    case "sh6": { const s = o[2], n = e.w32 ? 32 : 64; loi(s < n, `số bit dịch phải từ 0 tới ${n - 1}`);
      const [immr, imms] = e.ten === "lsl" ? [(n - s) & (n - 1), n - 1 - s] : [s, 0];
      w = g | immr << 16 | imms << 10 | R(o[1]) << 5 | R(o[0]); break; }
    case "o": loi(o[1].d % e.c === 0 && o[1].d >= 0 && o[1].d <= 4095 * e.c, `độ dời phải chia hết ${e.c}, từ 0 tới ${4095 * e.c}`);
      w = g | (o[1].d / e.c) << 10 | o[1].m << 5 | R(o[0]); break;
    case "rr": w = g | R(o[2]) << 16 | R(o[1]) << 5 | R(o[0]); break;
    case "i9": loi(o[1].d >= -256 && o[1].d <= 255, "độ dời phải từ -256 tới 255");
      loi(o[1].m === 31 || o[1].m !== R(o[0]), "có ghi lại vào thanh ghi gốc thì gốc phải khác thanh ghi dữ liệu");
      w = g | (o[1].d & 0x1ff) << 12 | o[1].m << 5 | R(o[0]); break;
    case "r2": w = g | R(o[1]) << 5 | R(o[0]); break;
    case "fp": { const f = [...e.lop].map((c, k) => c === "-" ? -1 : k), v = []; let j = 0;
      for (const k of f) if (k >= 0) v[k] = R(o[j++]);
      w = g | (v[2] ?? 0) << 16 | (v[1] ?? 0) << 5 | (v[0] ?? 0); break; }
    case "fcs": w = g | R(o[2]) << 16 | o[3] << 12 | R(o[1]) << 5 | R(o[0]); break;
    case "adr": { const d = cuoi(4, o[1]) + 4; loi(d >= -(1 << 20) && d < 1 << 20, "nhãn quá xa"); w = g | (d & 3) << 29 | ((d >> 2) & 0x7ffff) << 5 | R(o[0]); break; }
    case "rn": w = g | R(o[0]) << 5; break;
    case "svc": w = g | o[0] << 5; break;
    case "cs": w = g | R(o[2]) << 16 | o[3] << 12 | R(o[1]) << 5 | R(o[0]); break;
    case "khong": w = g; break;
  }
  return tu(w >>> 0);
}

// Viết lại theo cú pháp hợp ngữ chuẩn của Arm (dùng trong bài thử so khớp với trình hợp ngữ).
function asm(e, o) {
  const p = e.w32 ? "w" : "x";
  const x = (v, i) => v.r === 31 ? (e.sp.includes("dn"[i] || "?") ? (e.w32 ? "wsp" : "sp") : p + "zr") : p + v.r;
  const ten = (c, v) => c === "x" || c === "w" ? (v.r === 31 ? c + "zr" : c + v.r) : c + v.r;   // d, s không có thanh ghi 0 cố định
  const xn = v => v.r === 31 ? "sp" : "x" + v.r;
  const m = v => `[${v.m === 31 ? "sp" : "x" + v.m}, #${v.d}]`;
  switch (e.kieu) {
    case "r3": return `${e.ten} ${x(o[0])}, ${x(o[1])}, ${x(o[2])}`;
    case "i12": return `${e.ten} ${x(o[0], 0)}, ${x(o[1], 1)}, #${o[2]}`;
    case "m16": return `${e.ten} ${x(o[0])}, #${o[1]}, lsl #${o[2]}`;
    case "r4": return `${e.ten} ${x(o[0])}, ${x(o[1])}, ${x(o[2])}, ${x(o[3])}`;
    case "o8": return `${e.ten} ${x(o[0])}, ${m(o[1])}`;
    case "o1": return `${e.ten} ${o[0].r === 31 ? "wzr" : "w" + o[0].r}, ${m(o[1])}`;
    case "cap": { const a = `${e.ten} ${x(o[0])}, ${x(o[1])}, `, b = o[2].m === 31 ? "sp" : "x" + o[2].m;
      return e.them === "!" ? a + `[${b}, #${o[2].d}]!` : e.them === "sau" ? a + `[${b}], #${o[2].d}` : a + m(o[2]); }
    case "b26": return `${e.ten} ${o[0]}`;
    case "bc": return `b.${DK[o[0]]} ${o[1]}`;
    case "cb": return `${e.ten} ${x(o[0])}, ${o[1]}`;
    case "adr": return `adr ${x(o[0])}, ${o[1]}`;
    case "rn": return `${e.ten} ${x(o[0])}`;
    case "svc": return `svc #${o[0]}`;
    case "cs": return `${e.ten} ${x(o[0])}, ${x(o[1])}, ${x(o[2])}, ${DK[o[3]]}`;
    case "sh6": return `${e.ten} ${x(o[0])}, ${x(o[1])}, #${o[2]}`;
    case "tb": return `${e.ten} ${o[1] < 32 ? (o[0].r === 31 ? "wzr" : "w" + o[0].r) : x(o[0])}, #${o[1]}, ${o[2]}`;
    case "lit": return `ldr ${x(o[0])}, ${o[1]}`;
    case "o": return `${e.ten} ${e.w === "w" ? (o[0].r === 31 ? "wzr" : "w" + o[0].r) : e.w === "d" || e.w === "s" ? e.w + o[0].r : x(o[0])}, ${m(o[1])}`;
    case "fp": { const c = [...e.lop].filter(k => k !== "-"); return `${e.ten} ${o.map((v, k) => ten(c[k], v)).join(", ")}`; }
    case "fcs": return `fcsel d${o[0].r}, d${o[1].r}, d${o[2].r}, ${DK[o[3]]}`;
    case "rr": { const t = e.w === "w" ? (o[0].r === 31 ? "wzr" : "w" + o[0].r) : x(o[0]);
      return `${e.ten} ${t}, [${xn(o[1])}, ${x(o[2])}${e.c === 8 ? ", lsl #3" : ""}]`; }
    case "i9": { const b = o[1].m === 31 ? "sp" : "x" + o[1].m;
      return e.them === "!" ? `${e.ten} ${x(o[0])}, [${b}, #${o[1].d}]!` : `${e.ten} ${x(o[0])}, [${b}], #${o[1].d}`; }
    case "r2": return `${e.ten} ${x(o[0])}, ${x(o[1])}`;
    case "khong": return e.ten;
  }
}

module.exports = { ten: "arm64", may: 183, bang: B, TOAN_HANG, toanHang, so_thanh_ghi: 32, ma, asm, DK, canh: 4 };
