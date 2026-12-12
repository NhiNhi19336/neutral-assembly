# Nhật ký rủi ro

Mỗi bước, trước khi coi là xong, ghi ít nhất ba cách nó có thể sai, cách đã kiểm và kết quả. Mục "Còn mở" là những gì chưa kiểm được, ghi thẳng ra để khỏi tưởng là đã chắc.

## 1. Bảng mã (`src/bang-ma.js`)

| Rủi ro | Cách kiểm | Kết quả |
|---|---|---|
| Gõ nhầm một byte hay một tên khi chép bảng | `tools/doi-chieu-dac-ta.js` đọc thẳng `instructions.rst` của đặc tả WebAssembly 1.0 (nhánh wg-1.0) và so từng dòng; bản trích lưu ở `tests/dac-ta-mvp.txt` để bài thử chạy lại không cần mạng | 172/172 khớp cả byte lẫn tên |
| Bỏ sót hoặc thừa mã | Đếm 172 và so tập byte với đặc tả, kể cả các khoảng trống 0x06–0x0A, 0x12–0x19, 0x1C–0x1F, 0x25–0x27, 0xC0 trở lên | Không thiếu, không thừa |
| Chữ ký ngăn xếp hay căn lề tự nhiên suy ra sai | Mỗi mã được đặt vào một mô-đun nhỏ rồi cho `WebAssembly.validate` của V8 kiểm; sai chữ ký thì mô-đun không hợp lệ | 172/172 hợp lệ |
| Nghĩa của lệnh không như tên gọi | `tests/nghia.test.js` chạy 123 lệnh số trong V8 và so với cách tính viết riêng bằng JS, gồm các ca biên (0, -0, NaN, tràn, chia cho 0, cắt cụt) | 7944 phép so khớp |
| `@96` bị hiểu là "hàm" như app demo cũ | Ghi rõ trong `docs/CU-PHAP.md`: `@96` là `f32.ge`; khai báo dùng `@0:k` | Bài thử khẳng định `@96` = f32.ge |

## 2. Ghép `.lenh` ra `.wasm` (`src/ghep.js`, `src/leb.js`)

| Rủi ro | Cách kiểm | Kết quả |
|---|---|---|
| LEB128 sai ở biên (số âm, 2^31, 2^63) | Bài thử riêng cho LEB và cho hằng i32/i64 ở biên; LEB dùng BigInt | Qua |
| Byte sinh ra khác với cách viết tay đã chạy được | `vi-du/cong.lenh` ra đúng 44 byte giống hệt `tang4.js` viết tay của repo cũ | Giống từng byte |
| Mô-đun hợp lệ nhưng chạy sai | 10 bài mẫu đều được chạy thật và so kết quả (12, 20!, fib 10 = 55, độ dài chuỗi 13, br_table, call_indirect, hàm nhập từ ngoài...) | Đúng cả 10 |
| Nhận đầu vào sai mà không báo | 15 ca lỗi (khối không đóng, align quá lớn, tên trùng, số ngoài khoảng, nhập sau hàm...) đều phải báo lỗi có số dòng | Qua |
| Số thực mất bit (NaN, -0, vô cực) | Cho phép viết dạng bit `0x...`; bài thử so từng bit | Qua |

## 3. Tách `.wasm` ra `.lenh` (`src/tach.js`)

| Rủi ro | Cách kiểm | Kết quả |
|---|---|---|
| Tách rồi ghép lại không ra đúng byte cũ | Mọi mã lệnh và cả 10 bài mẫu đều đi vòng ghép → tách → ghép | Giống từng byte |
| In số thực dạng thập phân làm lệch bit | Chỉ in thập phân khi đọc lại ra đúng bit, không thì in `0x` | Qua |
| Gặp tệp ngoài MVP mà vẫn tách bừa | Gặp mã ngoài MVP thì báo lỗi, không đoán | Qua |

## 4. Gói tên (`src/goi.js`)

| Rủi ro | Cách kiểm | Kết quả |
|---|---|---|
| Hai mã cùng một từ, đổi ngược không còn 1-1 | Trình tải từ chối từ trùng, từ có dấu cách, `#`, `"`, hay bắt đầu bằng `@`, `-`, chữ số | Gói sai bị từ chối |
| Đổi qua gói làm đổi tệp `.wasm` | Đổi sang gói rồi ghép, so với ghép từ dạng `@` | Giống từng byte, cả với gói tiếng Việt mẫu |
| Chữ Việt gõ kiểu tổ hợp (NFD) khác dựng sẵn (NFC) | Chuẩn hóa NFC khi đọc; bài thử ghép cả hai kiểu | Cùng byte |
| Gói cũ 13 tiếng không nạp được | Đổi cả 13 bằng `fromOldPack` | Nạp được cả 13, chỉ bỏ từ tầng câu `khi` |

## 5. Hạ xuống chip thật (`docs/asm`, `docs/NGHIEN-CUU-CHIP.md`)

| Rủi ro | Cách kiểm | Kết quả |
|---|---|---|
| Bản hạ tay sang x86-64 sai quy ước gọi hàm | `tools/kiem-asm.sh` dịch và chạy 5 hàm, gồm một lời gọi `write` thật | Đúng cả 5 |
| Bản ARM64 sai cú pháp | Dịch bằng clang ra tệp `.o` | Dịch được, **chưa chạy** |
| Số hiệu syscall nhầm giữa hai kiến trúc | Ghi nguồn trong tài liệu: x86-64 write=1 exit=60, ARM64 write=64 exit=93 | Khớp nguồn; x86-64 đã chạy thật |

## 6. App demo (`demo/`)

| Rủi ro | Cách kiểm | Kết quả |
|---|---|---|
| Trang dùng mã khác với lõi | Trang nạp thẳng `src/*.js`; bản một tệp `atx-demo.html` gộp đúng các tệp đó | Cùng một mã |
| Dữ liệu mẫu trong trang cũ hơn bài mẫu | Bài thử báo lỗi nếu `demo/du-lieu.js` không khớp với `vi-du/` và `goi/` | Qua |
| Lõi chạy khác khi ở trình duyệt | Bài thử nạp `src/*.js` trong môi trường giả trình duyệt (biến toàn cục, không `require`) | Qua |

## 7. WebAssembly 2.0 trừ SIMD (29 lệnh mới, tiền tố 252, dạng đoạn)

| Rủi ro | Cách kiểm | Kết quả |
|---|---|---|
| Chép sai byte, mã con hay tên của 29 lệnh mới | `tools/doi-chieu-dac-ta.js` đọc `instructions.rst` nhánh wg-2.0, hiểu cả dòng `\hex{FC}~~N{:}\Bu32`; bản trích lưu ở `tests/dac-ta-2.0.txt`. Đếm độc lập số dòng mã trong tệp đặc tả (202 dòng ngoài SIMD, trừ 1 dòng kiểu khối rỗng, 6 lệnh viết trên nhiều dòng) | 201/201 khớp; phần 1.0 vẫn 172/172 với đặc tả 1.0 |
| Bộ đối chiếu đếm nhầm dòng ngữ pháp kiểu khối `\hex{40} => \epsilon` thành lệnh 64 (trùng `memory.grow`) | Bộ đối chiếu tự báo khóa trùng; đã gặp lỗi này thật và sửa bằng cách bỏ dòng ε | Không còn khóa trùng |
| `@252:k` lẫn với khai báo `@0:k` | Quy tắc: số trước dấu hai chấm chỉ được là 0 (khai báo) hoặc 252 (tiền tố); 1, 2 để dành; số khác báo lỗi. Byte 0 là `unreachable`, không bao giờ là tiền tố; tự kiểm trong `bang-ma.js` báo lỗi nếu một byte tiền tố cũng là lệnh. Bài thử lỗi: `@252` một mình, `@253:0`, `@106:1`, `@252:18` | Qua |
| Dạng đoạn viết dính `@0:9.1` bị hiểu thành `@0:9 1` (dạng 0, độ lệch 1) | Dạng đoạn dùng dấu hai chấm thứ hai `@0:9:f`, f đúng bằng cờ trong `.wasm`; viết dính sau `@0:` bị báo lỗi kèm cách viết đúng. Đổi qua gói tên rồi đổi về, ghép ra đúng byte | Qua |
| Hai lệnh cùng tên `select` (0x1B và 0x1C) làm gói tham chiếu có từ trùng | Gói tham chiếu đặt 0x1C là `select_t`; bộ nạp gói từ chối từ trùng | 221 từ, không trùng |
| Phần đếm dữ liệu (id 12) có hay không làm tách rồi ghép khác byte | Trình ghép tự thêm khi dùng `@252:8`/`@252:9`; trình tách in `@0:12` mỗi khi có phần này, kể cả khi không cần; thứ tự phần đặt 12 giữa 9 và 10 | Tách rồi ghép giống từng byte |
| Thứ tự toán hạng: `table.init` là đoạn rồi bảng, `table.copy` là đích rồi nguồn, `call_indirect` là kiểu rồi bảng | Viết đúng thứ tự byte trong đặc tả; chạy thật trên hai bảng khác nhau nên đảo thứ tự là ra sai kết quả | Qua |
| `@210` (ref.func) dùng hàm chưa khai báo: máy từ chối với lỗi khó hiểu | Trình ghép kiểm trước và gợi ý `@0:9:3 tên`; hàm có tên tự xuất, `@0:7`, đoạn phần tử, giá trị đầu của toàn cục đều tính là khai báo (đã chạy thật với hàm không xuất chỉ nằm trong giá trị đầu toàn cục) | Qua |
| Nghĩa của 13 lệnh số mới (mở rộng dấu, đổi kiểu bão hòa) sai ở biên | So với cách tính viết riêng trên các biên 2^31, 2^32, 2^63, 2^64, NaN, ±vô cực, -0, cả bản f32 | 257 phép so khớp |
| Bộ nhớ khối và bảng chạy khác đặc tả: chép chồng lấn, ghi dở khi bẫy, nạp lại sau khi bỏ đoạn | `tests/chay-2.test.js` chạy thật: chép chồng lấn hai chiều ra như memmove; vượt cuối thì bẫy và không ghi byte nào; nạp sau `@252:9` bẫy; bỏ hai lần hợp lệ; độ dài 0 sau khi bỏ đoạn hợp lệ | Qua |
| 8 dạng đoạn phần tử, 3 dạng đoạn dữ liệu ghép hoặc tách sai | Một mô-đun có đủ 11 dạng: hợp lệ, tách rồi ghép giống từng byte, chạy ra đúng giá trị ở từng ô bảng và từng byte bộ nhớ | Qua |
| Tệp lạ viết mã con LEB dài hơn cần (vd `FC 80 00`): máy vẫn nhận, tách ra `@252:0` rồi ghép lại ngắn hơn một byte | Trình tách báo lỗi thay vì lặng lẽ đổi byte; có bài thử | Qua |
| Kiểu khối dạng chỉ số (nhiều giá trị) lẫn với kiểu một byte | Một số đơn lẻ luôn là byte kiểu; có dấu `:` mới là chữ ký và được ghi thành chỉ số kiểu s33. Trình tách đọc byte đầu: 64 hoặc mã kiểu thì là một byte, còn lại đọc s33 rồi in chữ ký. Chạy thật khối, vòng lặp và rẽ nhánh nhận và trả hai giá trị | Qua |

## Còn mở

- Giao diện trang demo chưa được bấm thử trong trình duyệt thật: máy dựng không có Chromium, và việc cài thêm trình duyệt được để lại.
- Bản ARM64 mới dịch được, chưa chạy trên máy ARM.
- Chưa đối chiếu chéo với WABT (`wat2wasm`, `wasm-validate`): việc cài WABT trên máy dựng bị chặn. Đối chiếu hiện dựa vào đặc tả và bộ kiểm của V8.
- Tệp `.wasm` lạ (không do `ghep.js` sinh) khi tách rồi ghép lại có thể gộp biến cục bộ khác nhóm: đúng nghĩa nhưng không chắc giống từng byte.
- Phép so `f32.convert_i64` tránh ca làm tròn hai lần trong cách tính tham chiếu; ca đó chưa có phép so riêng.
- SIMD (tiền tố 0xFD) chưa có trong bảng; gặp thì báo lỗi. Các đề xuất mới hơn 2.0 (ngoại lệ, gọi đuôi, GC, nhiều bộ nhớ) cũng chưa có.
- Độ lệch của đoạn chỉ nhận hằng `i32.const`; độ lệch bằng `global.get` (hợp lệ trong đặc tả) chưa viết được.
- Chưa nhập được bảng, bộ nhớ, biến toàn cục từ môi trường; chỉ nhập hàm.
- Dạng LEB dài hơn cần mới được chặn ở mã con sau 252; với toán hạng (chỉ số biến, hằng số…) trong tệp lạ, tách rồi ghép có thể ngắn lại. Đúng nghĩa nhưng không giống từng byte.
- Trang demo chưa truyền được giá trị externref từ ô nhập; các bài dùng externref chạy được qua `npm test` hoặc mã JS.
- Mức hỗ trợ lệnh 2.0 của các máy ảo cho vi điều khiển (WAMR, wasm3…) khác nhau theo bản và cờ dịch; chưa kiểm trên máy nào ngoài V8 của Node.
