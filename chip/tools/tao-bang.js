// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Sinh chip/BANG-MA.md từ bảng trong chip/x86-64.js và chip/arm64.js. Chạy: node chip/tools/tao-bang.js > chip/BANG-MA.md
// Generates chip/BANG-MA.md from the tables. tools/kiem-het.js checks the committed file equals this output.
"use strict";
const x = require("../x86-64.js"), a = require("../arm64.js");
const hex = b => b.toString(16).toUpperCase().padStart(2, "0");
const TH = { rm: "r/m", r: "r", m: "[r±d]", i8: "imm8", i6: "0..63", i32: "imm32", i64: "imm64 | nhãn", nhan: "nhãn", u12: "0..4095", u16: "0..65535",
  dich: "0/16/32/48", dk: "đk 0..15" };
const o = [];
o.push("# Bảng mã chip / Chip opcode tables", "",
  "Tệp này sinh bằng `node chip/tools/tao-bang.js`, đừng sửa tay. / Generated, do not edit by hand.", "",
  "Mỗi chip một bảng riêng. Chương trình viết bằng bảng x86-64 không chạy trên ARM64 và ngược lại.",
  "Each chip has its own table. A program written with one table does not run on the other chip.", "",
  `## x86-64 (${x.bang.length} dạng / forms)`, "",
  "`r/m` là thanh ghi (0..15) hoặc ô nhớ `[r+d]`, mã hóa luôn bằng disp32. `W` = tiền tố REX.W (0x48, cộng bit R/B khi dùng r8..r15).",
  "`r/m` is a register (0..15) or memory `[r+d]`, always encoded with disp32. `W` = REX.W prefix.", "",
  "| Số | Tên | Toán hạng | Mã máy |", "|---|---|---|---|");
for (const e of x.bang) {
  const op = e.op.map(hex).join(" ");
  const ma = { rm_r: `W ${op} /r`, r_rm: `W ${op} /r`, r_m: `W ${op} /r`, rm_i32: `W ${op} /${e.k} id`, rm_i8: `W ${op} /${e.k} ib`, rm_sh: `W ${op} /${e.k} ib`,
    rm: `W ${op} /${e.k}`, r_i64: `W ${op}+r io`, r_cong: `${op}+r (41 khi r ≥ 8)`, rel32: `${op} cd`, khong: op }[e.kieu];
  o.push(`| \`${e.so}\` | ${e.ten} | ${x.TOAN_HANG[e.kieu].map(t => TH[t]).join(", ") || "-"} | \`${ma}\` |`);
}
o.push("", `## ARM64 (${a.bang.length} dạng / forms)`, "",
  "Số là thứ tự hàng, cố định, chỉ thêm vào cuối. Thanh ghi 0..30 = X0..X30; 31 = SP ở cột có ghi sp, XZR ở chỗ khác.",
  "Numbers are row numbers, fixed, append only. Register 31 = SP where marked sp, XZR elsewhere.",
  `Điều kiện / conditions: ${a.DK.map((d, i) => `${i} ${d}`).join(", ")}.`, "",
  "| Số | Tên | Toán hạng | Từ gốc (hex) | Ghi chú |", "|---|---|---|---|---|");
const GC = { o8: "độ dời chia hết 8, 0..32760", o1: "độ dời 0..4095, thanh ghi W", cap: "độ dời chia hết 8, -512..504", m16: "", b26: "±128 MiB", bc: "±1 MiB", cb: "±1 MiB", adr: "±1 MiB" };
for (const e of a.bang) {
  const note = [GC[e.kieu] || "", e.them === "!" ? "ghi lại trước / pre-index" : e.them === "sau" ? "ghi lại sau / post-index" : "", e.sp ? `sp: ${e.sp.split("").join(", ")}` : ""].filter(Boolean).join("; ");
  o.push(`| \`${e.so}\` | ${e.ten} | ${a.TOAN_HANG[e.kieu].map(t => TH[t]).join(", ") || "-"} | \`${e.goc.toString(16).toUpperCase().padStart(8, "0")}\` | ${note} |`);
}
process.stdout.write(o.join("\n") + "\n");
