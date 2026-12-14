// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
// Sinh docs/BANG-MA.md từ src/bang-ma.js (một nguồn duy nhất) và lời giải thích ở giai-thich/vi.json. Chạy: npm run bang-ma
"use strict";
const BM = require("../src/bang-ma.js");
const VI = require("../giai-thich/vi.json")["nghĩa"];     // lời giải thích tiếng Việt nằm ngoài lõi
for (const o of BM.OPS) if (!VI[o.key]) throw new Error(`giai-thich/vi.json thiếu nghĩa cho ${o.at} (${o.ref})`);
for (const k of Object.keys(VI)) if (!BM.BY_KEY.has(k)) throw new Error(`giai-thich/vi.json có khóa lạ ${k}`);
const IMM = { bt: "kiểu khối: một số (64, 127, 126, 125, 124, 112, 111) hoặc chữ ký tham số… : kết quả…", lbl: "nhãn", brt: "nhãn… nhãn-mặc-định", fn: "hàm (số hoặc tên)",
  ci: "chữ ký: tham số… : kết quả… [: bảng]", loc: "biến cục bộ", glb: "biến toàn cục (số hoặc tên)", mem: "căn lề, độ lệch (có thể bỏ)",
  z: "(byte 0 tự thêm)", i32: "số nguyên 32-bit", i64: "số nguyên 64-bit", f32: "số thực hoặc 0x mẫu bit", f64: "số thực hoặc 0x mẫu bit",
  rt: "kiểu tham chiếu (112, 111)", vt: "kiểu (đúng một)", tbl: "bảng", tt: "bảng đích, bảng nguồn", dat: "đoạn dữ liệu",
  dz: "đoạn dữ liệu (byte 0 tự thêm)", elm: "đoạn phần tử", et: "đoạn phần tử, bảng", zz: "(hai byte 0 tự thêm)",
  v16: "đúng 16 byte (-128..255)", shf: "16 chỉ số làn (0..31)", ln: "chỉ số làn", ml: "[căn lề [độ lệch]] làn" };
// [tiêu đề, byte đầu, byte cuối, sub đầu, sub cuối] — sub chỉ dùng cho lệnh có tiền tố 252, 253
const GROUPS = [["Điều khiển", 0x00, 0x11], ["Tham số", 0x1A, 0x1C], ["Biến", 0x20, 0x24], ["Bảng", 0x25, 0x26], ["Bộ nhớ", 0x28, 0x40], ["Hằng số", 0x41, 0x44],
  ["So sánh", 0x45, 0x66], ["Số học số nguyên", 0x67, 0x8A], ["Số học số thực", 0x8B, 0xA6], ["Chuyển kiểu", 0xA7, 0xBF],
  ["Mở rộng dấu (2.0)", 0xC0, 0xC4], ["Tham chiếu (2.0)", 0xD0, 0xD2],
  ["Tiền tố 252: đổi kiểu bão hòa (2.0)", 0xFC, 0xFC, 0, 7], ["Tiền tố 252: bộ nhớ khối (2.0)", 0xFC, 0xFC, 8, 11],
  ["Tiền tố 252: bảng (2.0)", 0xFC, 0xFC, 12, 17],
  ["Tiền tố 253: SIMD, nạp và ghi v128", 0xFD, 0xFD, 0, 11], ["Tiền tố 253: SIMD, hằng 16 byte và xáo trộn", 0xFD, 0xFD, 12, 13],
  ["Tiền tố 253: SIMD, trộn byte và nhân bản", 0xFD, 0xFD, 14, 20], ["Tiền tố 253: SIMD, đọc và thay một làn", 0xFD, 0xFD, 21, 34],
  ["Tiền tố 253: SIMD, so sánh từng làn", 0xFD, 0xFD, 35, 76], ["Tiền tố 253: SIMD, phép bit trên cả 128 bit", 0xFD, 0xFD, 77, 83],
  ["Tiền tố 253: SIMD, nạp hoặc ghi một làn, nạp kèm số 0", 0xFD, 0xFD, 84, 93], ["Tiền tố 253: SIMD, đổi độ chính xác số thực", 0xFD, 0xFD, 94, 95],
  ["Tiền tố 253: SIMD, số học làn 8 và 16 bit (xen vài phép làm tròn số thực)", 0xFD, 0xFD, 96, 159],
  ["Tiền tố 253: SIMD, số học làn 32 và 64 bit", 0xFD, 0xFD, 160, 223], ["Tiền tố 253: SIMD, số học số thực và chuyển kiểu", 0xFD, 0xFD, 224, 255]];
const stack = o => o.pop ? `[${o.pop.join(" ")}] → [${o.push.join(" ")}]` : "";
const out = [];
out.push("# Bảng mã @", "",
  "Sinh tự động bằng `npm run bang-ma` từ `src/bang-ma.js` (số và chữ ký) và `giai-thich/vi.json` (cột Nghĩa). Đừng sửa tay tệp này.", "",
  `Có ${BM.OPS.length} mã lệnh: trọn tập lệnh của WebAssembly 2.0 (172 lệnh của 1.0, 29 lệnh thêm ở 2.0, 236 lệnh SIMD). Mỗi \`@N\` là byte opcode N viết ở hệ thập phân.`,
  "Lệnh có tiền tố viết `@252:k` hoặc `@253:k`: byte tiền tố (0xFC hoặc 0xFD) rồi số k mã hóa LEB128 không dấu. Với k dưới 128 đó là một byte; từ 128 trở lên là hai byte, ví dụ `@253:128` là `FD 80 01`. Cột Hex ghi đúng các byte thật.",
  "Cột *tên tham chiếu* là tên trong đặc tả WebAssembly, để đối chiếu; nó cũng chỉ là một gói hiển thị như mọi gói khác.", "",
  "Kiểu viết bằng số: `127` i32, `126` i64, `125` f32, `124` f64, `123` v128, `112` funcref, `111` externref, `64` khối rỗng.", "",
  "## Chỉ thị khai báo `@0:k` (không sinh ra lệnh máy)", "",
  "| Chỉ thị | Viết | Ý nghĩa |", "|---|---|---|",
  "| `@0:1` | `@0:1 tên tham-số… : kết-quả…` | Khai báo hàm. Tên có `-` đứng đầu thì không xuất ra ngoài. Dạng cũ `@0:1 tên n` = n tham số i32, trả 1 i32 |",
  "| `@0:2` | `@0:2 kiểu…` | Biến cục bộ, ngay sau `@0:1`. Dạng cũ `@0:2 n` = n biến i32 |",
  "| `@0:3` | `@0:3 tên mô-đun trường tham-số… : kết-quả…` | Nhập hàm từ môi trường (cổng gọi ra ngoài) |",
  "| `@0:4` | `@0:4 tối-thiểu [tối-đa\\|-] [kiểu]` | Bảng; kiểu 112 (mặc định) hoặc 111; khai nhiều lần = nhiều bảng |",
  "| `@0:5` | `@0:5 tối-thiểu [tối-đa]` | Bộ nhớ tuyến tính, đơn vị trang 64 KiB |",
  "| `@0:6` | `@0:6 kiểu đổi-được giá-trị-đầu [tên]` | Biến toàn cục |",
  "| `@0:7` | `@0:7 loại chỉ-số-hoặc-tên [tên-xuất]` | Xuất thêm: loại 0 hàm, 1 bảng, 2 bộ nhớ, 3 biến toàn cục |",
  "| `@0:8` | `@0:8 hàm` | Hàm tự chạy khi nạp mô-đun |",
  "| `@0:9` | `@0:9 độ-lệch hàm…` | Đoạn phần tử dạng 0: đặt hàm vào bảng 0 khi nạp |",
  "| `@0:9:1` | `@0:9:1 hàm…` | Đoạn phần tử bị động (dùng với `@252:12`) |",
  "| `@0:9:2` | `@0:9:2 bảng độ-lệch hàm…` | Đặt hàm vào bảng chỉ định |",
  "| `@0:9:3` | `@0:9:3 hàm…` | Khai báo hàm cho `@210` (ref.func), không đặt vào bảng |",
  "| `@0:9:4` | `@0:9:4 độ-lệch biểu-thức…` | Như dạng 0, mỗi phần tử là `@210.hàm` hoặc `@208.112` |",
  "| `@0:9:5` | `@0:9:5 kiểu biểu-thức…` | Bị động, phần tử là biểu thức |",
  "| `@0:9:6` | `@0:9:6 bảng độ-lệch kiểu biểu-thức…` | Bảng chỉ định, phần tử là biểu thức |",
  "| `@0:9:7` | `@0:9:7 kiểu biểu-thức…` | Khai báo, phần tử là biểu thức |",
  "| `@0:11` | `@0:11 độ-lệch byte-hoặc-\"chuỗi\"…` | Đoạn dữ liệu dạng 0: ghi vào bộ nhớ khi nạp |",
  "| `@0:11:1` | `@0:11:1 byte-hoặc-\"chuỗi\"…` | Đoạn dữ liệu bị động (dùng với `@252:8`) |",
  "| `@0:11:2` | `@0:11:2 bộ-nhớ độ-lệch byte…` | Ghi vào bộ nhớ chỉ định (hiện chỉ có bộ nhớ 0) |",
  "| `@0:12` | `@0:12` | Buộc ghi phần đếm dữ liệu (tự thêm khi dùng `@252:8` hoặc `@252:9`) |", "",
  "Số sau dấu hai chấm thứ hai của `@0:9:f` và `@0:11:f` chính là cờ dạng đoạn trong mã nhị phân.", "");
let shown = 0;
for (const [title, lo, hi, slo, shi] of GROUPS) {
  out.push(`## ${title}`, "", "| @ | Hex | Tên tham chiếu | Toán hạng | Ngăn xếp | Nghĩa |", "|---|---|---|---|---|---|");
  const rows = BM.OPS.filter(o => o.code >= lo && o.code <= hi && (slo === undefined ? o.sub === undefined : o.sub >= slo && o.sub <= shi));
  shown += rows.length;
  for (const o of rows)
    out.push(`| \`${o.at}\` | ${o.hex} | \`${o.ref}\` | ${o.imm ? IMM[o.imm] : ""} | ${stack(o)} | ${VI[o.key]}${o.align !== undefined ? ` (căn lề tự nhiên ${o.align})` : ""} |`);
  out.push("");
}
if (shown !== BM.OPS.length) throw new Error(`các nhóm chỉ in ${shown}/${BM.OPS.length} lệnh`);
const free = [];
for (let b = 0; b < 256; b++) if (!BM.BY_CODE.has(b) && !BM.PREFIXES.has(b)) free.push(b);
const ranges = []; for (const b of free) { const r = ranges[ranges.length - 1]; if (r && r[1] === b - 1) r[1] = b; else ranges.push([b, b]); }
out.push("## Byte không thuộc bảng", "",
  `Các byte ${ranges.map(([a, b]) => a === b ? a : a + "–" + b).join(", ")} không phải lệnh trong bảng này. Trình ghép báo lỗi nếu gặp; \`@252\` hay \`@253\` đứng một mình cũng là lỗi, và các số k bỏ trống trong dãy SIMD (154, 162, 165, 166, 175, …) cũng vậy.`,
  "Một số byte trong đó được những đề xuất mới hơn 2.0 dùng (ví dụ 6–10 cho ngoại lệ, 20–21 cho gọi qua tham chiếu); khi thêm, bảng sẽ ghi rõ nguồn.", "");
process.stdout.write(out.join("\n"));
