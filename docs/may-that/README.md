# Kết quả trên máy thật / Results on real machines

Mỗi dòng là một lần chạy trên máy của một người, không phải máy GitHub. Tệp gốc để nguyên, không sửa; lệch cũng ghi.
Each row is one run on someone's own machine, not a GitHub runner. Raw files are kept unedited; failures are listed too.

| Ngày / Date | Máy / Machine | Phần thử / What ran | Bản / Commit | Kết quả / Result | Tệp gốc / Raw file |
|---|---|---|---|---|---|
| 2026-12-26 | Điện thoại Android, MediaTek MT6769V/CT (ARM64), SmartIDE | `thu-chip-that.js --nhanh` | sửa tay `-pie` / hand-edited `-pie` | 6 đạt, 1 lệch do cách Android mở chương trình¹ / 6 pass, 1 differs because of how Android launches programs¹ | chưa có / none |
| 2026-12-27 | Laptop Intel Core i5-3230M, Windows, Node v26.15.1 | Gói thử x86-64 / x86-64 test pack | `66b30ca` | 20/20 bài khớp, 342 223 lệnh gọi / 20/20 match, 342,223 calls | [`i5-3230m-windows-2026-12-27.txt`](i5-3230m-windows-2026-12-27.txt) |
| 2026-12-28 | Laptop Intel Core i7, Windows, Node v26.15.1 | Gói thử x86-64 / x86-64 test pack | `66b30ca` | 342 223 lệnh gọi khớp, theo người chạy báo / 342,223 calls match, as reported by the person who ran it | chưa có / none |
| 2026-12-28 | Nvidia RTX 3050 Laptop (`nvidia · ampere`), Windows, Chrome 159 | `gpu/cong-mang.html` | `9c819a6` | i32, f32 khớp CPU từng bit, 8 388 608 ô² / bit-exact, 8,388,608 elements² | [`rtx3050-windows-2026-12-28.txt`](rtx3050-windows-2026-12-28.txt) |

¹ Bài `doi-so-wasi` in danh sách đối số. Android mở chương trình qua `linker64`, nên chương trình nhận thêm một đối số mà Node không có. Không phải tính sai; bộ dịch chưa xử lý riêng cho Android.
¹ `doi-so-wasi` prints its arguments. Android starts the program through `linker64`, which adds one argument Node does not have. The computation is not wrong; the translator does not handle this Android case yet.

² Giờ chạy ở 8 388 608 ô, ba lần đo, mỗi lần là trung vị 5 lượt (ms). Lần 1 và 2 chép từ ảnh chụp màn hình và ghi chép của người chạy, lần 3 là tệp gốc.
² Times at 8,388,608 elements, three measurements, each a median of 5 (ms). Runs 1 and 2 come from a screenshot and the runner's notes, run 3 is the raw file.

| Lần / Run | Kiểu / Type | CPU | GPU cả chép / with copy | GPU không chép / without copy |
|---|---|---|---|---|
| 1 | i32 | 9,2 | 103,6 | 8,8 |
| 1 | f32 | 10,0 | 83,8 | 8,0 |
| 2 | i32 | 8,4 | 54,7 | 4,1 |
| 2 | f32 | 8,3 | 60,2 | 4,6 |
| 3 | i32 | 8,9 | 50,6 | 3,6 |
| 3 | f32 | 7,6 | 46,7 | 3,4 |

Tên card do người chạy cung cấp; trang chỉ báo `nvidia · ampere`. / The card name comes from the runner; the page only reports `nvidia · ampere`.

Tên chip do người chạy cung cấp; tệp gốc chỉ ghi `win32 x64`. Ba bài `wasi-46-*` có 102 chỗ khác Node đã biết trước và 1 chỗ Windows cố ý khác, ghi ngay trong tệp gốc.
The chip name comes from the person who ran it; the raw file only says `win32 x64`. The three `wasi-46-*` tests list 102 known differences from Node and 1 deliberate Windows difference.

Thêm máy mới: đặt tệp gốc cạnh đây, tên `<chip>-<hệ điều hành>-<ngày>.txt`, rồi thêm một dòng vào bảng.
To add a machine: put the raw file here as `<chip>-<os>-<date>.txt` and add one row.
