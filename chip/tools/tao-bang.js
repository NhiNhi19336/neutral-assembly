// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Sinh chip/BANG-MA.md từ bảng trong chip/x86-64.js và chip/arm64.js. Chạy: node chip/tools/tao-bang.js > chip/BANG-MA.md
// Generates chip/BANG-MA.md from the tables. tools/kiem-het.js checks the committed file equals this output.
"use strict";
const x = require("../x86-64.js"), a = require("../arm64.js");
const hex = b => b.toString(16).toUpperCase().padStart(2, "0");
const TH = { rm: "r/m", r: "r", m: "[r±d]", i8: "imm8", i6: "0..63", i32: "imm32", i32u: "imm32 (có hay không dấu)", i16: "imm16 (có hay không dấu)", x: "xmm", xm: "xmm \\| [r±d]", i64: "imm64 \\| nhãn", nhan: "nhãn", u12: "0..4095", u16: "0..65535",
  dich: "0/16/32/48", dk: "đk 0..15" };
const TH8 = { rm: "r/m8", r: "r8" };   // toán hạng byte của x86-64
const o = [];
o.push("# Bảng mã chip / Chip opcode tables", "",
  "Tệp này sinh bằng `node chip/tools/tao-bang.js`, đừng sửa tay. / Generated, do not edit by hand.", "",
  "Mỗi chip một bảng riêng. Chương trình viết bằng bảng x86-64 không chạy trên ARM64 và ngược lại.",
  "Each chip has its own table. A program written with one table does not run on the other chip.", "",
  `## x86-64 (${x.bang.length} dạng / forms)`, "",
  "`r/m` là thanh ghi (0..15) hoặc ô nhớ `[r+d]`, mã hóa luôn bằng disp32. `W` = tiền tố REX.W (0x48, cộng bit R/B khi dùng r8..r15).",
  "`r/m` is a register (0..15) or memory `[r+d]`, always encoded with disp32. `W` = REX.W prefix.",
  "Ô nhớ còn viết được `[r+i*s+d]` (s = 1, 2, 4, 8; i khác 4), mã hóa bằng SIB + disp32, ở mọi dạng có ô nhớ. / Memory may also be `[r+i*s+d]` (SIB + disp32).",
  "Dạng 32 bit có số `@256:…`: mã máy như dạng 64 bit nhưng không có REX.W. Số thực: số gồm cả tiền tố (F2, F3, 66), REX nằm giữa tiền tố và 0F.",
  "Dạng 16 bit có số `@102:…`: thêm tiền tố 66 (102), 48 bit cao của thanh ghi đích giữ nguyên. Dạng SSE2 128 bit cũng mang đúng byte tiền tố. / 16-bit forms add the 66 prefix and keep the upper 48 bits.",
  "Ô nhớ tại nhãn: `[nhãn]`, `[nhãn+d]`, mã hóa theo khoảng cách từ cuối lệnh (RIP). / Memory may also be `[label+d]` (RIP-relative).",
  "32-bit forms are numbered `@256:…`. Scalar float forms include their prefix byte in the number.",
  "`R` = tiền tố REX chỉ khi cần (r8..r15, hoặc thanh ghi byte 4..7 = spl, bpl, sil, dil). Thanh ghi byte: 0 al, 1 cl, 2 dl, 3 bl, 4 spl, 5 bpl, 6 sil, 7 dil, 8..15 r8b..r15b.",
  "`R` = REX prefix only when needed. Byte registers never mean ah/ch/dh/bh.", "",
  "| Số | Tên | Toán hạng | Mã máy |", "|---|---|---|---|");
for (const e of x.bang) {
  const op = e.op.map(hex).join(" ");
  const ma = { rm_r: `W ${op} /r`, r_rm: `${e.pre && e.pre.length ? hex(e.pre[0]) + " " : ""}W ${op} /r`, r_m: `W ${op} /r`, rm_i32: `W ${op} /${e.k} id`, rm_i8: `W ${op} /${e.k} ib`, rm_sh: `W ${op} /${e.k} ib`,
    rm: `W ${op} /${e.k}`, r_i64: `W ${op}+r io`, r_cong: `${op}+r (41 khi r ≥ 8)`, rel32: `${op} cd`, khong: op,
    rm8_r8: `R ${op} /r`, m_i8: `R ${op} /${e.k} ib`, rm8_i8: `R ${op} /${e.k} ib`, rm8: `R ${op} /${e.k}`, r_rmx: `W ${op} /r`, rm_cl: `W ${op} /${e.k}`,
    rm_n: `${op} /${e.k} (REX khi cần)`, r_rm_i32: `W ${op} /r id`, r_rm_i8: `W ${op} /r ib`, p_i32: `${op} id`, p_i8: `${op} ib`,
    r_i32: `${op}+r id`, ...Object.fromEntries(["x_xm", "xm_x", "x_rm", "r_xm", "x_r", "r_x", "x_xm_i8"].map(k => [k, `${(e.pre || []).map(hex).join(" ")}${e.pre && e.pre.length ? " " : ""}${e.wq ? "W" : "R"} ${op} /r${k === "x_xm_i8" ? " ib" : ""}`])) }[e.kieu];
  if (!ma) throw new Error("tao-bang: thiếu cột mã máy cho kiểu " + e.kieu);
  const ma2 = e.w32 ? ma.replace(/(^| )W /, "$1R ") : e.w16 && e.kieu !== "khong" ? "66 " + ma.replace(/^W /, "R ").replace(/ id$/, " iw") : ma;
  const th = x.toanHang(e).map((t, i) => (["rm8_r8", "rm8_i8", "rm8"].includes(e.kieu) ? TH8[t] : e.kieu === "r_rmx" && i === 1 ? `r/m${e.w}` : e.kieu === "m_i8" ? (t === "m" ? "[r±d] byte" : TH[t]) : null) || TH[t]);
  o.push(`| \`${e.so}\` | ${e.ten}${e.w32 ? " (32 bit)" : e.w16 ? " (16 bit)" : e.day ? " (128 bit)" : ""} | ${th.join(", ") || "-"}${e.kieu === "rm_cl" ? ", cl" : ""} | \`${ma2}\` |`);
}
o.push("", `## ARM64 (${a.bang.length} dạng / forms)`, "",
  "Số là thứ tự hàng, cố định, chỉ thêm vào cuối. Thanh ghi 0..30 = X0..X30; 31 = SP ở cột có ghi sp, XZR ở chỗ khác.",
  "Numbers are row numbers, fixed, append only. Register 31 = SP where marked sp, XZR elsewhere.",
  `Điều kiện / conditions: ${a.DK.map((d, i) => `${i} ${d}`).join(", ")}.`, "",
  "| Số | Tên | Toán hạng | Từ gốc (hex) | Ghi chú |", "|---|---|---|---|---|");
const GC = { o8: "độ dời chia hết 8, 0..32760", o1: "độ dời 0..4095, thanh ghi W", cap: "độ dời chia hết 8, -512..504", m16: "", b26: "±128 MiB", bc: "±1 MiB, nhãn cách bội 4", cb: "±1 MiB, nhãn cách bội 4", adr: "±1 MiB",
  sh6: "", tb: "±32 KiB", fcs: "", lit: "nạp 64 bit tại nhãn, ±1 MiB, nhãn cách bội 4", i9: "độ dời -256..255", r2: "" };
const GC2 = e => e.kieu === "o" ? `độ dời chia hết ${e.c}, 0..${4095 * e.c}, thanh ghi ${e.w.toUpperCase()}` :
  e.kieu === "rr" ? `ô nhớ [n + m${e.c === 8 ? "*8" : ""}], thanh ghi ${e.w.toUpperCase()}` :
  e.kieu === "sh6" ? (e.w32 ? (e.ten === "lsl" ? "s 0..31; là ubfm d, n, #(-s mod 32), #(31-s)" : `s 0..31; là ${e.ten === "asr" ? "sbfm" : "ubfm"} d, n, #s, #31`)
    : e.ten === "lsl" ? "là ubfm d, n, #(-s mod 64), #(63-s)" : `là ${e.ten === "asr" ? "sbfm" : "ubfm"} d, n, #s, #63`) :
  e.kieu === "m16" && e.w32 ? "dịch 0 hay 16" : "";
for (const e of a.bang) {
  const note = [e.w32 ? "32 bit, thanh ghi W" : "", e.lop ? `thanh ghi: ${[...e.lop].filter(c => c !== "-").map(c => c.toUpperCase()).join(", ")}` : "", GC2(e) || GC[e.kieu] || "", e.them === "!" ? "ghi lại trước / pre-index" : e.them === "sau" ? "ghi lại sau / post-index" : "", e.sp ? `sp: ${e.sp.split("").join(", ")}` : ""].filter(Boolean).join("; ");
  o.push(`| \`${e.so}\` | ${e.ten} | ${a.toanHang(e).map(t => TH[t]).join(", ") || "-"} | \`${e.goc.toString(16).toUpperCase().padStart(8, "0")}\` | ${note} |`);
}
process.stdout.write(o.join("\n") + "\n");
