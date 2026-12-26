# Đặc tả cách đánh số @ / Numbering rules

Tệp này nói số `@` lấy từ đâu và nối thêm thế nào. Danh sách mã nằm ở `docs/BANG-MA.md` và `chip/BANG-MA.md`, cú pháp ở `docs/CU-PHAP.md`.
Where the `@` numbers come from and how new ones are added. The code lists are in the two BANG-MA files.

## Tám luật / Eight rules

1. **Số đã phát hành thì khóa.** Không đổi nghĩa, không xóa, không dùng lại cho việc khác.
   Released numbers are frozen: never changed, removed or reused.
2. **Mỗi tệp thuộc đúng một bảng.** Tệp lõi đọc theo `docs/BANG-MA.md`; tệp chip đọc theo tên chip đưa cho `chip/ghep.js`.
   Each file belongs to exactly one table.
3. **Lõi chỉ nhận số mà chuẩn WebAssembly đã cấp.** Chép nguyên số, ghi nguồn. Không tự lấy chỗ trống.
   The core only takes numbers assigned by the WebAssembly standard, copied as they are, with the source.
4. **x86-64 lấy số từ byte máy.** Số đầu là 15, 102, 242 hoặc 243 thì phần sau dấu hai chấm là byte tiếp theo.
   Số đầu khác thì phần sau là 0 tới 7, nằm ở ô reg của byte ModRM. Sau `@256:` là một số viết theo đúng luật này.
   x86-64 numbers are machine bytes; after any other first byte, the second part is the ModRM reg field (0 to 7).
5. **Dấu tự đặt của x86-64 phải từ 256 trở lên.** Một byte chỉ tới 255 nên không bao giờ trùng byte thật.
   Invented x86-64 markers start at 256, so they never collide with a real byte.
6. **ARM64 nối tiếp từ `@147`.** Mỗi hàng ghi kèm từ máy 32 bit thật.
   ARM64 numbers are row numbers and continue at `@147`, each with its real 32-bit word.
7. **`@1:` và `@2:` để dành cho tầng trên.** Trình ghép lõi báo lỗi khi gặp.
   `@1:` and `@2:` are reserved for an upper layer; the core assembler refuses them.
8. **Mã mới phải qua kiểm:** khớp trình ghép chuẩn, có bài thử, và bài cũ vẫn ra đúng byte cũ.
   New codes must match a standard assembler, have tests, and leave old programs byte-identical.

## Số nào theo chuẩn, số nào tự đặt / Standard or invented

| Bảng | Số lượng | Theo chuẩn | Tự đặt |
|---|---|---|---|
| Lõi, lệnh | 437: 183 `@N`, 18 `@252:k`, 236 `@253:k` | Tất cả, đúng byte của WebAssembly 2.0 | Không |
| Lõi, khai báo `@0:k` | 20 dạng | k = 4 tới 9, 11, 12 trùng số phần trong tệp `.wasm` | Cách viết `@0:`, và k = 1, 2, 3 |
| x86-64 | 360 | 279 lấy thẳng từ byte máy, gồm 79 mã 16 bit `@102:` và 36 mã SSE2 128 bit | Dấu `@256:` của 81 mã 32 bit |
| ARM64 | 146 | Từ máy ghi ở cột "Từ gốc" | Cả 146 số |
| Nhãn, dữ liệu của `chip/` | `@0:1`, `@0:2` | Không | Cả hai |

## Cùng cách viết, khác nghĩa / Same spelling, different meaning

129 số ARM64 và 30 số x86-64 viết giống số của lõi, 27 số có ở cả ba bảng. Vì vậy có luật 2.

| Viết | Lõi | x86-64 | ARM64 |
|---|---|---|---|
| `@106` | `i32.add` | `push` imm8 | `asr` |
| `@33` | `local.set` | `and` | `cbz` |
| `@137` | `i64.rotl` | `mov` | `fcmp` |
| `@0:1` | khai báo hàm | nhãn | nhãn |
| `@0:2` | biến cục bộ | byte thô | byte thô |

## Chỗ trống của lõi / Free space in the core

71 byte đơn chưa dùng: 6–10, 18–25, 29–31, 39, 197–207, 211–251, 254, 255. Số k sau `@252:` và `@253:` là số không dấu 32 bit,
nên mỗi tiền tố còn chỗ cho hơn 4 tỉ mã. Theo luật 3, chỉ chuẩn WebAssembly được cấp các số này. Chuẩn đã hứa không cấp 255 (0xFF).
The free numbers belong to the WebAssembly standard, not to us; it has promised never to assign 0xFF.

Nguồn / sources, đọc 26/12/2026: [lịch sử thay đổi](https://webassembly.github.io/spec/core/appendix/changes.html),
[mã nhị phân](https://webassembly.github.io/spec/core/binary/instructions.html) của đặc tả WebAssembly.
