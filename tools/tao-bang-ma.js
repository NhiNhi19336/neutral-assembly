// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
// Sinh docs/BANG-MA.md từ src/bang-ma.js (một nguồn duy nhất). Chạy: npm run bang-ma
"use strict";
const BM = require("../src/bang-ma.js");
const IMM = { bt: "kiểu khối (64, 127, 126, 125, 124)", lbl: "nhãn", brt: "nhãn… nhãn-mặc-định", fn: "hàm (số hoặc tên)",
  ci: "chữ ký: tham số… : kết quả…", loc: "biến cục bộ", glb: "biến toàn cục (số hoặc tên)", mem: "căn lề, độ lệch (có thể bỏ)",
  z: "(byte 0 tự thêm)", i32: "số nguyên 32-bit", i64: "số nguyên 64-bit", f32: "số thực hoặc 0x mẫu bit", f64: "số thực hoặc 0x mẫu bit" };
const GROUPS = [["Điều khiển", 0x00, 0x11], ["Tham số", 0x1A, 0x1B], ["Biến", 0x20, 0x24], ["Bộ nhớ", 0x28, 0x40], ["Hằng số", 0x41, 0x44],
  ["So sánh", 0x45, 0x66], ["Số học số nguyên", 0x67, 0x8A], ["Số học số thực", 0x8B, 0xA6], ["Chuyển kiểu", 0xA7, 0xBF]];
const stack = o => o.pop ? `[${o.pop.join(" ")}] → [${o.push.join(" ")}]` : "";
const out = [];
out.push("# Bảng mã @", "",
  "Sinh tự động từ `src/bang-ma.js` bằng `npm run bang-ma`. Đừng sửa tay tệp này.", "",
  `Có ${BM.OPS.length} mã lệnh, đúng bằng tập lệnh của WebAssembly 1.0 (MVP). Mỗi \`@N\` là byte opcode N viết ở hệ thập phân.`,
  "Cột *tên tham chiếu* là tên trong đặc tả WebAssembly, để đối chiếu; nó cũng chỉ là một gói hiển thị như mọi gói khác.", "",
  "Kiểu viết bằng số: `127` i32, `126` i64, `125` f32, `124` f64, `64` khối rỗng.", "",
  "## Chỉ thị khai báo `@0:k` (không sinh ra lệnh máy)", "",
  "| Chỉ thị | Viết | Ý nghĩa |", "|---|---|---|",
  "| `@0:1` | `@0:1 tên tham-số… : kết-quả…` | Khai báo hàm. Tên có `-` đứng đầu thì không xuất ra ngoài. Dạng cũ `@0:1 tên n` = n tham số i32, trả 1 i32 |",
  "| `@0:2` | `@0:2 kiểu…` | Biến cục bộ, ngay sau `@0:1`. Dạng cũ `@0:2 n` = n biến i32 |",
  "| `@0:3` | `@0:3 tên mô-đun trường tham-số… : kết-quả…` | Nhập hàm từ môi trường (cổng gọi ra ngoài) |",
  "| `@0:4` | `@0:4 tối-thiểu [tối-đa]` | Bảng hàm |",
  "| `@0:5` | `@0:5 tối-thiểu [tối-đa]` | Bộ nhớ tuyến tính, đơn vị trang 64 KiB |",
  "| `@0:6` | `@0:6 kiểu đổi-được giá-trị-đầu [tên]` | Biến toàn cục |",
  "| `@0:7` | `@0:7 loại chỉ-số-hoặc-tên [tên-xuất]` | Xuất thêm: loại 0 hàm, 1 bảng, 2 bộ nhớ, 3 biến toàn cục |",
  "| `@0:8` | `@0:8 hàm` | Hàm tự chạy khi nạp mô-đun |",
  "| `@0:9` | `@0:9 độ-lệch hàm…` | Đặt hàm vào bảng |",
  "| `@0:11` | `@0:11 độ-lệch byte-hoặc-\"chuỗi\"…` | Ghi dữ liệu ban đầu vào bộ nhớ |", "");
for (const [title, lo, hi] of GROUPS) {
  out.push(`## ${title}`, "", "| @ | Hex | Tên tham chiếu | Toán hạng | Ngăn xếp | Nghĩa |", "|---|---|---|---|---|---|");
  for (const o of BM.OPS.filter(o => o.code >= lo && o.code <= hi))
    out.push(`| \`${o.at}\` | ${o.hex} | \`${o.ref}\` | ${o.imm ? IMM[o.imm] : ""} | ${stack(o)} | ${o.vi || ""}${o.align !== undefined ? ` (căn lề tự nhiên ${o.align})` : ""} |`);
  out.push("");
}
out.push("## Byte không thuộc bảng", "",
  "Các byte 6 tới 10, 18 tới 25, 28 tới 31, 37 tới 39 và từ 192 trở lên không phải lệnh trong WebAssembly 1.0. Trình ghép báo lỗi nếu gặp.",
  "Một số byte đó đã được các bản mở rộng sau này dùng (ví dụ 192 tới 196 cho lệnh nới dấu, 252 cho tiền tố lệnh mở rộng); khi thêm, bảng sẽ ghi rõ nguồn.", "");
process.stdout.write(out.join("\n"));
