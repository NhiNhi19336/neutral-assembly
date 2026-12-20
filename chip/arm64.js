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
//       cb (t, nhãn), rn (n), svc (imm16), cs (d,n,m,điều kiện), adr (d, nhãn), khong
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
].map(([ten, kieu, goc, sp = "", them = ""], i) => ({ so: "@" + (i + 1), ten, kieu, goc, sp, them }));

const TOAN_HANG = { r3: ["r", "r", "r"], i12: ["r", "r", "u12"], m16: ["r", "u16", "dich"], r4: ["r", "r", "r", "r"], o8: ["r", "m"], o1: ["r", "m"],
  cap: ["r", "r", "m"], b26: ["nhan"], bc: ["dk", "nhan"], cb: ["r", "nhan"], rn: ["r"], svc: ["u16"], cs: ["r", "r", "r", "dk"], adr: ["r", "nhan"], khong: [] };
const DK = ["eq", "ne", "hs", "lo", "mi", "pl", "vs", "vc", "hi", "ls", "ge", "lt", "gt", "le", "al", "nv"];

const tu = w => [w & 255, w >>> 8 & 255, w >>> 16 & 255, w >>> 24 & 255];
function loi(dk, s) { if (!dk) throw new Error(s); }
function ma(e, o, cuoi) {
  const g = e.goc, R = x => x.r;
  let w;
  switch (e.kieu) {
    case "r3": w = g | R(o[2]) << 16 | R(o[1]) << 5 | R(o[0]); break;
    case "i12": w = g | o[2] << 10 | R(o[1]) << 5 | R(o[0]); break;
    case "m16": loi([0, 16, 32, 48].includes(o[2]), "dịch phải là 0, 16, 32 hay 48"); w = g | (o[2] / 16) << 21 | o[1] << 5 | R(o[0]); break;
    case "r4": w = g | R(o[2]) << 16 | R(o[3]) << 10 | R(o[1]) << 5 | R(o[0]); break;
    case "o8": loi(o[1].d % 8 === 0 && o[1].d >= 0 && o[1].d <= 32760, "độ dời phải chia hết 8, từ 0 tới 32760");
      w = g | (o[1].d / 8) << 10 | o[1].m << 5 | R(o[0]); break;
    case "o1": loi(o[1].d >= 0 && o[1].d <= 4095, "độ dời phải từ 0 tới 4095"); w = g | o[1].d << 10 | o[1].m << 5 | R(o[0]); break;
    case "cap": loi(e.ten !== "ldp" || R(o[0]) !== R(o[1]), "ldp hai thanh ghi đích phải khác nhau");
      loi(!e.them || o[2].m === 31 || (o[2].m !== R(o[0]) && o[2].m !== R(o[1])), "có ghi lại vào thanh ghi gốc thì gốc phải khác thanh ghi dữ liệu");
      loi(o[2].d % 8 === 0 && o[2].d >= -512 && o[2].d <= 504, "độ dời phải chia hết 8, từ -512 tới 504");
      w = g | ((o[2].d / 8) & 0x7f) << 15 | R(o[1]) << 10 | o[2].m << 5 | R(o[0]); break;
    case "b26": { const d = cuoi(4, o[0]) + 4; loi(d % 4 === 0 && d >= -(1 << 27) && d < 1 << 27, "nhảy quá xa"); w = g | (d >> 2) & 0x3ffffff; break; }
    case "bc": case "cb": { const d = cuoi(4, o[1]) + 4; loi(d >= -(1 << 20) && d < 1 << 20, "nhảy quá xa");
      w = g | ((d >> 2) & 0x7ffff) << 5 | (e.kieu === "bc" ? o[0] : R(o[0])); break; }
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
  const x = (v, i) => v.r === 31 ? (e.sp.includes("dn"[i] || "?") ? "sp" : "xzr") : "x" + v.r;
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
    case "khong": return e.ten;
  }
}

module.exports = { ten: "arm64", may: 183, bang: B, TOAN_HANG, so_thanh_ghi: 32, ma, asm, DK, canh: 4 };
