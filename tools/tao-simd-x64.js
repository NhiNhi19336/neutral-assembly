// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
// Sinh docs/X64-SIMD.md từ bảng src/x64-simd.js (một nguồn duy nhất). Chạy: npm run simd-x64
// Kiểm trước khi in: bảng có đủ 236 mã @253 và mọi lệnh máy trong bảng nằm trong LENH_DUOC_DUNG (tập Ivy Bridge).
"use strict";
const XS = require("../src/x64-simd.js");
const { LENH_DUOC_DUNG } = require("../src/x64.js");
const subs = Object.keys(XS.SIMD_NAME).map(Number);
if (subs.length !== 236) throw new Error(`bảng mã có ${subs.length} lệnh @253, cần 236`);
for (const k of subs) if (!XS.T[k]) throw new Error(`src/x64-simd.js thiếu @253:${k} (${XS.SIMD_NAME[k]})`);
for (const k of Object.keys(XS.T)) if (!XS.SIMD_NAME[k]) throw new Error(`src/x64-simd.js có mã lạ @253:${k}`);
const allowed = new Map();
for (const [isa, list] of Object.entries(LENH_DUOC_DUNG)) for (const m of list.split(" ")) allowed.set(m, isa.replace(/ \(SIMD\)$/, ""));
const isaOf = new Set();
for (const k of subs) for (const line of XS.T[k][2].split("; ")) {
  const m = line.trim().split(/\s+/)[0];
  if (!allowed.has(m)) throw new Error(`@253:${k}: lệnh ${m} không có trong LENH_DUOC_DUNG`);
  isaOf.add(allowed.get(m));
}
const KIND = { v: "v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0)", s: "v128 → i32 (vào xmm0, ra eax)", sh: "dịch bit (số bước ở ecx đã lấy theo mô-đun độ rộng làn)",
  splat: "số → v128", ext: "đọc làn ra số", rep: "thay làn bằng số", ld: "nạp từ bộ nhớ (rax = địa chỉ đã kiểm biên)", st: "ghi ra bộ nhớ",
  ldl: "nạp một làn", stl: "ghi một làn", const: "hằng 16 byte", shuffle: "xáo trộn 32 byte của a, b" };
const out = ["# SIMD x86-64: bảng lệnh @253 ↔ lệnh máy", "",
  "Sinh tự động bằng `npm run simd-x64` từ `src/x64-simd.js`. Đừng sửa tay tệp này.", "",
  "Mỗi dòng là đúng các lệnh máy bộ dịch sinh cho một mã, chỉ dùng SSE tới SSE4.2 (có trên Ivy Bridge, không cần AVX).",
  `Tập lệnh dùng ở bảng: ${[...isaOf].sort().join(", ")}. Bộ dịch nạp toán hạng v128 từ ô ngăn xếp vào xmm bằng movups và ghi kết quả lại bằng movups;`,
  "hai lệnh đó không in ở từng dòng.", "",
  "Chỗ giữ: `K(tên)` = hằng 16 byte trong vùng dữ liệu; `{m}` = ô nhớ tuyến tính `[r15 + rax]`; `{s}` = ô vô hướng trên ngăn xếp; `{l}` = byte đầu của làn trong ô v128.", "",
  "| Mã | Tên | Kiểu | Lệnh máy |", "|---|---|---|---|"];
for (const k of subs) {
  const [kind, , tpl] = XS.T[k];
  out.push(`| @253:${k} | ${XS.SIMD_NAME[k]} | ${KIND[kind]} | \`${tpl.replace(/\|/g, "\\|").split("; ").join("`<br>`")}\` |`);
}
out.push("", "Hằng dùng chung (2 số 64 bit, byte thấp trước):", "");
for (const [nm, [lo, hi]] of Object.entries(XS.KONST)) out.push(`- \`${nm}\`: 0x${lo.toString(16).padStart(16, "0")}, 0x${hi.toString(16).padStart(16, "0")}`);
process.stdout.write(out.join("\n") + "\n");
