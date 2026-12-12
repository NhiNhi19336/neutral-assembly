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

## Còn mở

- Giao diện trang demo chưa được bấm thử trong trình duyệt thật: máy dựng không có Chromium, và việc cài thêm trình duyệt được để lại.
- Bản ARM64 mới dịch được, chưa chạy trên máy ARM.
- Chưa đối chiếu chéo với WABT (`wat2wasm`, `wasm-validate`): việc cài WABT trên máy dựng bị chặn. Đối chiếu hiện dựa vào đặc tả và bộ kiểm của V8.
- Tệp `.wasm` lạ (không do `ghep.js` sinh) khi tách rồi ghép lại có thể gộp biến cục bộ khác nhóm: đúng nghĩa nhưng không chắc giống từng byte.
- Phép so `f32.convert_i64` tránh ca làm tròn hai lần trong cách tính tham chiếu; ca đó chưa có phép so riêng.
- Các mở rộng sau MVP (0xC0–0xC4, tiền tố 0xFC, SIMD) chưa có trong bảng; gặp thì báo lỗi.
