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
| Bản ARM64 sai cú pháp hoặc sai nghĩa | Dịch bằng clang; từ bước 10 chạy cùng các ca với bản x86-64 trong bộ giả lập và trên qemu (`docs/asm/thu-arm64.s`); đổi `gt` thành `lt` thì báo sai | Đúng cả 5 hàm trong giả lập và trên qemu-aarch64, **chưa chạy trên chip ARM thật** |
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
| `@252:k` lẫn với khai báo `@0:k` | Quy tắc: số trước dấu hai chấm chỉ được là 0 (khai báo) hoặc 252 (tiền tố); 1, 2 để dành; số khác báo lỗi. Byte 0 là `unreachable`, không bao giờ là tiền tố; tự kiểm trong `bang-ma.js` báo lỗi nếu một byte tiền tố cũng là lệnh. Bài thử lỗi: `@252` một mình, `@253:0` (lúc đó chưa có SIMD; nay thay bằng `@254:0`), `@106:1`, `@252:18` | Qua |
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

## 8. SIMD 128-bit (236 lệnh, tiền tố 253, kiểu v128)

| Rủi ro | Cách kiểm | Kết quả |
|---|---|---|
| Chép sai byte, mã con hay tên của 236 lệnh SIMD. Trong tệp đặc tả, tên SIMD là macro (`\VADD`, `\LOAD\K{8x8}`), không phải chữ | Bộ đối chiếu đọc thêm `document/core/util/macros.def` của nhánh wg-2.0 và thay macro trong một lượt (lượt đầu thay `\K` trước đã ra sai `LOAD8`, đã sửa). Đếm độc lập: 236 dòng `\hex{FD}` trong tệp đặc tả; không tên trùng; mọi tên có dạng `kiểu.phép` | 437/437 khớp; phần 1.0 vẫn 172/172 |
| k từ 128 chiếm hai byte LEB nên `@253:k` không còn "một số là một byte" | Trong `@_x`, k vẫn là một số; trình ghép mã hóa LEB, trình tách giải mã và từ chối dạng dài hơn cần. Cột Hex trong bảng in byte thật (`@253:128` = `FD 80 01`); bài thử kiểm 127, 128, 255. LEB ngắn nhất là duy nhất nên vẫn 1-1 | Qua |
| Viết vào chỗ trống của dãy k (154, 162, 175…) hay k quá 255 mà không bị chặn | Trình ghép tra bảng theo khóa `253:k`; khóa không có là lỗi. Bài thử: `@253:154`, `@253:256`, `@253` một mình, `@254:0` | Qua |
| Hằng 16 byte, 16 chỉ số xáo trộn, chỉ số làn: thiếu, thừa, ngoài khoảng | `@253:12` cần đúng 16 số -128..255; `@253:13` cần 16 số 0..31; chỉ số làn phải nhỏ hơn số làn của kiểu. Trình tách cũng kiểm làn và chỉ số xáo trộn. Bài thử lỗi cho 15 số, 256, -129, 32, làn 16 của i8x16, làn 2 của i64x2 | Qua |
| Nạp hoặc ghi một làn có ba toán hạng, dễ đảo thứ tự | Quy tắc: số cuối luôn là làn, trước đó là căn lề, độ lệch (đúng thứ tự byte của máy). Trình tách in đủ ba số. Chạy thật với độ lệch 9 ở làn lẻ: đảo thứ tự là ra sai byte | Qua |
| Căn lề tự nhiên của các lệnh nạp SIMD khác nhau (v128.load 4, load8x8 3, load8_lane 0…) | Căn lề lấy theo số byte thật lệnh đọc; trình ghép từ chối căn lề lớn hơn; mỗi lệnh được ghép với đúng căn lề tự nhiên và Node xác nhận hợp lệ (máy cũng từ chối căn lề quá lớn) | Qua |
| Chữ ký ngăn xếp suy từ tên lệnh có thể sai (vd lệnh dịch nhận thêm i32, bitselect nhận ba vectơ) | Mỗi lệnh được đặt vào mô-đun theo chữ ký đó và Node xác nhận hợp lệ: sai chữ ký là mô-đun bị từ chối | 437/437 hợp lệ |
| Nghĩa từng lệnh sai ở biên: tràn, bão hòa, dấu, dịch quá độ rộng, làm tròn hòa, -0, NaN | `tests/simd.test.js` chạy thật cả 236 lệnh (394 hàm thử: mọi chỉ số làn, 8 bộ xáo trộn, 4 hằng) và so từng làn với cách tính viết riêng theo đặc tả, BigInt cho số nguyên. Đầu vào: biên của từng kiểu, NaN có đuôi khác nhau, làn của vectơ thứ hai bằng hoặc chỉ khác bit dấu so với vectơ thứ nhất | 37 060 lần so khớp |
| Cách tính tham chiếu sai mà vẫn qua (bài thử không đủ mạnh) | Cố ý làm sai cách tính ở 9 chỗ (làm tròn hòa, min với -0, q15mulr không làm tròn, swizzle không về 0, dịch không lấy dư, pmin dùng `<=`, pmin chọn sai khi NaN, extend high như low, le_s như lt_s): lần nào bài thử cũng hỏng. Lần đầu, "pmin dùng `<=`" lọt qua vì hiếm gặp cặp 0 và -0; đã thêm đầu vào chỉ khác bit dấu | Cả 9 đều bị bắt |
| NaN: máy được phép trả NaN tùy ý ở phép tính số thực, nhưng abs, neg, pmin, pmax phải giữ đúng từng bit | Phép số thực: làn tham chiếu là NaN thì chỉ đòi làn thật là NaN. abs, neg, pmin, pmax: so từng bit, kể cả NaN có đuôi | Qua |
| Nạp, ghi ở địa chỉ lẻ, có độ lệch, sát cuối bộ nhớ | Chạy thật mọi lệnh nạp, ghi ở địa chỉ ngẫu nhiên có độ lệch 0 và 7 (lệnh một làn: 0 và 9); ghi chỉ được đổi đúng số byte của lệnh. Thiếu 1 byte ở cuối trang thì bẫy, vừa đủ thì không | Qua |
| Vectơ v128 không qua được ranh giới JS: hàm xuất có tham số v128 sẽ không gọi được từ trang demo | Ghi rõ trong `docs/CU-PHAP.md`; bài mẫu `tong-vecto` và bài thử đọc ghi vectơ qua bộ nhớ | Ghi chú, chưa có cách khác |

## 9. WASI preview1 (46 hàm nhập, mô-đun `wasi_snapshot_preview1`)

| Rủi ro | Cách kiểm | Kết quả |
|---|---|---|
| Lấy nhầm bản đặc tả: WASI có preview1, preview2 và nhiều nhánh cũ; đường dẫn witx cũ trả 404 | Lấy witx từ nhánh `wasi-0.1` (commit fae981b), thư mục `preview1/witx`, đúng tên mô-đun `wasi_snapshot_preview1` mà Node, Wasmtime, wasi-libc dùng; bộ đối chiếu kiểm tên mô-đun trong tệp | Đúng bản preview1 |
| Hạ chữ ký sai khi chép tay (chuỗi thành hai số, kết quả thành con trỏ ra, cờ quyền 64 bit) | Không chép tay: `tools/doi-chieu-wasi.js` đọc witx và tự hạ, so với `src/wasi.js`. Nguồn độc lập thứ hai: khai báo C trong wasi-libc; thứ ba: danh sách hàm `node:wasi` cung cấp | 46/46 khớp witx; 45/45 khớp wasi-libc; 46/46 tên khớp Node |
| Một nguồn thiếu hàm làm tưởng bảng thừa: wasi-libc không khai báo `proc_raise` | Ghi rõ trong bộ đối chiếu là chỗ khác đã biết; witx và Node đều có `proc_raise` | Giữ 46 hàm |
| Máy ảo JS nhận hàm nhập sai chữ ký mà không báo; lỗi chỉ lộ lúc chạy, có khi thành đọc ghi sai bộ nhớ | Bộ ghép kiểm tên và chữ ký mọi dòng nhập từ `wasi_snapshot_preview1`. Cố ý làm sai 3 chữ ký trong bảng (`fd_seek`, `clock_time_get`, `path_open`): lần nào bài thử cũng hỏng | Cả 3 đều bị bắt |
| Quên xuất bộ nhớ `memory`: chương trình ghép được nhưng không chạy | Thử trên Node và Bun: cả hai từ chối. Bộ ghép báo lỗi ngay ở dòng nhập WASI đầu tiên | Qua |
| Sai độ lệch trường trong cấu trúc (iovec, filestat, subscription, dirent) thì đọc ghi sai mà không báo | Độ lệch tính từ witx; bài thử đọc kết quả thật theo độ lệch đó: cỡ tệp ở filestat@32, loại tệp ở @16, poll_oneoff chờ đủ 1 ms (timeout đọc sai sẽ là 0), userdata trả về đúng 8 byte, tên trong dirent đúng | Qua |
| Chỉ gọi hàm mà không kiểm kết quả thì hàm sai vẫn qua | 41 hàm được kiểm với máy chủ: tệp tạo ra, nội dung, cỡ, giờ sửa, liên kết, thư mục, đối số, biến môi trường, giờ thực so với `Date.now`, đồng hồ đơn điệu không giảm, số ngẫu nhiên không ghi tràn | 41 hàm qua |
| Thoát khỏi thư mục cát (`../`) | Bài thử mở `../tron.txt`: máy trả lỗi, tệp không xuất hiện | Qua |
| Máy ảo có lỗi riêng làm kết quả lệch | Thử thấy `fd_fdstat_get` của Node 22 trả cờ mở tệp của Linux thay cờ WASI; bài thử kiểm cờ append bằng hành vi. Bài mẫu so giữa Node, Bun và WASI nhỏ tự viết | Ghi lại; ba nơi giống nhau |
| Chỉ một máy ảo thì không biết lỗi do mình hay do máy | Chạy bài mẫu trên Bun (JavaScriptCore). Cài Wasmtime bị chặn nên dùng Bun làm máy thứ hai. Chạy luôn 45 bài thử cũ trên Bun: qua hết, kể cả 37 060 phép so SIMD, sau khi nới mẫu so câu báo bẫy (mỗi máy viết một kiểu) | Qua trên hai máy |
| `node:wasi` còn ghi là thử nghiệm; tuỳ chọn khác nhau giữa Node và Bun (Bun bỏ qua `stdout`, `returnOnExit`) | Bài thử đầy đủ chạy trên Node; so chéo chạy mỗi bài trong tiến trình con và đọc stdout, mã thoát thật nên dùng được cho cả hai | Ghi chú |

## 10. Dịch thẳng ra ARM64 (`src/arm64.js`, `tools/gia-lap-arm64.js`, `docs/ARM64.md`)

Tập con số nguyên: 109 mã của 1.0 (i32, i64, khối, nhánh, gọi hàm, bộ nhớ có kiểm biên). Lần đầu cài `qemu-user-static` bị chặn nên viết bộ giả lập riêng; sau khi bạn cho cài, mọi tệp ELF chạy thêm trên qemu-aarch64 8.2.2.

| Rủi ro | Cách kiểm | Kết quả |
|---|---|---|
| Bộ giả lập tự viết sai cùng kiểu với bộ dịch, làm bài so qua mà cả hai cùng sai | Kiểm bộ giả lập độc lập với bộ dịch: chương trình C do clang dịch cho ARM64 (-O0, -O1, -O2, -Os) chạy trong giả lập phải in giống hệt bản x86-64 chạy thật, 40 368 dòng; thêm 18 tính chất lấy từ sách Arm. Viết sai kỳ vọng `rbit`+`clz` của 1 (ghi 31, đúng là 0): bài thử hỏng, sửa kỳ vọng chứ không sửa giả lập | Khớp cả 4 mức tối ưu; 18/18 |
| Bộ giả lập gặp lệnh chưa viết mà đoán bừa | Lệnh lạ thì dừng và báo mã lệnh; bản -O0 đầu tiên dừng ở `fmov` (số thực) nên dịch C với `-mgeneral-regs-only` | Qua |
| ARM64 không bẫy khi chia cho 0 hay `INT_MIN / -1`; WebAssembly phải bẫy | Chèn `cbz` và so trước khi chia. Bỏ một trong hai kiểm tra thì bài so với Node báo lệch | Qua; phép dư `INT_MIN % -1` ra 0 đúng cả hai |
| i32 để lại rác ở 32 bit cao làm phép i64 hay so sánh sau đó sai | Chỉ dùng thanh ghi `w` cho i32 (ghi `w` xoá 32 bit cao, có trong 18 tính chất); bài thử kiểm mọi kết quả i32 đều ≤ 0xffffffff | Qua |
| Kiểm biên bộ nhớ lệch 1 byte hoặc địa chỉ + độ lệch quay vòng 32 bit | Cộng bằng 64 bit; thử từng lệnh nạp ghi ở `cỡ - n` (vừa đủ) và `cỡ - n + 1` (vượt), địa chỉ 0xffffffff, độ lệch 4 294 967 295. Đổi `b.hi` thành `b.hs` thì bài so báo lệch | 460 lệnh gọi khớp Node |
| Nhánh mang giá trị sai chỗ, mã sau `br` vẫn dịch làm lệch chiều cao ngăn xếp | Theo dõi mã không tới được; thử br_table cả chỉ số vượt bảng, if/else có kết quả, vòng lặp, nhiều kết quả, 8 bài mẫu | Khớp Node |
| Đệ quy sâu làm hỏng bộ nhớ thay vì bẫy | Mỗi hàm so `sp` với giới hạn 1 MiB; hai hàm gọi nhau vô tận thì bẫy tràn ngăn xếp như Node | Qua |
| Giao thức gọi không biết lệnh nào đã xong khi bẫy giữa chừng (hàm không trả gì) | Lần đầu bài so đếm lệch ở hàm ghi bộ nhớ. Sửa: mỗi lệnh gọi xong ghi số kết quả trước, bài so kiểm ô này | Qua |
| Bài so qua vì không đủ sắc | Cố ý làm hỏng mã sinh ra 7 kiểu (dịch có dấu, so có dấu, bỏ kiểm tràn, bỏ kiểm chia 0, mở rộng dấu, rotl, biên lệch 1 byte) | Cả 7 đều bị bắt |
| Câu báo bẫy của V8 khác nhau theo phép (`remainder by zero`, `divide result unrepresentable`) | Phân loại bẫy theo 5 loại trước khi so; lần đầu xếp `remainder by zero` vào loại lạ nên bài so hỏng, đã nới mẫu | Qua |
| Bộ giả lập và qemu cùng sai thì không biết | Hai bên viết độc lập (qemu của dự án QEMU, giả lập theo sách Arm); thêm bản x86-64 chạy thật làm mốc thứ ba cho chương trình C | 1275 lần chạy, qemu và giả lập giống hệt; C khớp x86-64 trên cả hai |
| Trần bộ nhớ khác Node khi không khai tối đa (Node cho tới 65 536 trang) | Ghi rõ: không khai thì trần 256 trang; bài thử dùng bộ nhớ có khai tối đa | Ghi chú |

## 11. Số thực f32/f64 cho ARM64

Thêm 76 mã: nạp ghi số thực, hằng, so sánh, phép tính, đổi kiểu có bẫy và bão hòa, reinterpret. Bộ giả lập thêm thanh ghi `s`/`d` và các lệnh số thực vô hướng.

| Rủi ro | Cách kiểm | Kết quả |
|---|---|---|
| NaN mất tải hay mất bit dấu khi đi qua bộ nhớ, biến, `select`, `reinterpret` | Những lệnh này chỉ chép bit qua thanh ghi số nguyên hoặc `ldr`/`str`. Bài thử đưa NaN báo hiệu có tải (`0x7f812345`, `0x7ff4000000000abc`…) qua hằng, nạp ghi, select, khối, biến toàn cục và cục bộ | Giữ nguyên từng bit, khớp Node |
| abs, neg, copysign trên NaN: đặc tả đòi chỉ đổi bit dấu | Làm bằng phép bit số nguyên; so từng bit với Node trên mọi mẫu kể cả NaN. Đột biến lật thêm một bit: bị bắt | Qua |
| NaN ra của phép tính: ARM64 và x86 ra khác nhau (dấu, tải) | Đặc tả cho phép khác. Bài so đòi: Node ra NaN thì ARM64 cũng NaN; NaN vào đều chuẩn (hoặc không có NaN vào) thì NaN ra chuẩn; còn lại có bit yên | 7 126 kết quả NaN đạt |
| So sánh sai khi có NaN: ARM64 `lt`, `le` đúng khi không thứ tự | Dùng `mi`, `ls`. Đổi sang `lt` thì bài so báo lệch | Qua |
| Cắt số thực sang số nguyên: `fcvtz*` của ARM64 bão hòa và đổi NaN thành 0, không bẫy | Kiểm NaN (`b.vs`) rồi so hai cận lấy từ mẫu bit. Mẫu thử có đúng các biên: -2^31-1 và số sát trên nó (f64), -2^31, 2^31, 2^32, 2^63, 2^64 và số liền dưới. Bỏ kiểm NaN hay đổi `b.ge` thành `b.gt` thì bị bắt | 48 bẫy NaN, 136 bẫy ngoài khoảng, khớp Node |
| V8 báo cùng một câu `float unrepresentable in integer range` cho cả NaN lẫn ngoài khoảng, còn ARM64 tách hai loại | Bài so đòi bẫy 106 khi đầu vào là NaN, 103 khi ngoài khoảng | Qua |
| Làm tròn hai lần khi đổi i64 sang f32 (qua f64 rồi mới về f32) | ARM64 `scvtf s, x` làm tròn một lần. Bộ giả lập tự làm tròn 24 bit hòa về chẵn từ số nguyên, không qua f64. Mẫu thử có các số làm lộ lỗi này (`0x8000008000000001`, 2^62+2^38+1…) so với qemu và với V8 | Khớp |
| nearest, ceil, trunc làm mất dấu của -0 (`nearest(-0.5)` phải ra -0) | `frintn`/`frintp`/`frintz` giữ dấu; bộ giả lập giữ dấu riêng (bỏ đi thì khác qemu). Đổi `frintn` thành `frinta`: bị bắt | Qua |
| min, max với ±0 và NaN | Dùng `fmin`/`fmax` (NaN lan, -0 < +0), không dùng `fminnm`. Đột biến sang `fminnm`: bị bắt | Qua |
| f32 để rác ở 32 bit cao của ô khung | Ghi thanh ghi `s` xoá phần trên của thanh ghi vectơ, nên `str d` vẫn ghi 0. Bài quét làm bẩn `d0` rồi `ldr s0`: qemu ra 0 ở 32 bit cao, bộ giả lập phải giống (đột biến giữ rác thì lệch) | Qua |
| Bộ giả lập sai số thực cùng kiểu với bộ dịch | Quét mọi lệnh số thực trên các mẫu bit khó, so với qemu từng bit, cả cờ NZCV. Thử 9 đột biến trong bộ giả lập (thứ tự lan NaN, làm tròn, dấu NaN mặc định, làm tròn hai lần, FCVT NaN, cờ không thứ tự, NaN khi cắt, dấu -0, bão hòa): bị bắt 8; cái còn lại hóa ra là mã thừa (`Math.max` đã coi -0 < +0) nên bỏ | 53 509 ô khớp qemu |
| Không biết dấu của phép f32 tính bằng số f64 của JavaScript rồi làm tròn | Với cộng, trừ, nhân, chia, căn, làm tròn từ f64 về f32 cho đúng kết quả (53 ≥ 2·24 + 2). Vẫn so với qemu để chắc | Khớp |

## 12. Bảng hàm, gọi gián tiếp, bộ nhớ khối cho ARM64; tách lời giải thích khỏi lõi

Thêm 16 mã cho ARM64 (`@17`, `@37`, `@38`, `@208`–`@210`, `@252:8`–`@252:17`): bộ dịch giờ có mọi lệnh của WebAssembly 2.0 trừ SIMD, kiểu tham chiếu chỉ funcref.

| Rủi ro | Cách kiểm | Kết quả |
|---|---|---|
| Gọi gián tiếp sai chữ ký mà không bẫy, nhảy vào hàm đọc sai tham số | So chữ ký của hàm trong ô với chữ ký cần gọi trước `blr`. Bài riêng: hàm i64 gọi bằng chữ ký i32, hàm một tham số gọi bằng chữ ký không tham số. Bỏ kiểm này thì bài so báo lệch | Bẫy 109, khớp Node |
| Chỉ số ngoài bảng, kể cả 0xffffffff, 0x80000000 và đúng bằng cỡ bảng | Chỉ số i32 nới không dấu so với cỡ hiện tại bằng `b.hs`. Đột biến `b.hi` (lệch một): bị bắt | 1 285 bẫy vượt bảng khớp Node |
| Ô rỗng (đoạn dạng 4 đặt `@208`, `table.fill` rỗng, `ref.null` ghi vào) | `cbz` trước khi đọc chữ ký. Bỏ đi thì chương trình nhảy tới địa chỉ 0 và dừng; bài thử tính là bắt được | Bẫy 108 |
| V8 gộp ô rỗng và sai chữ ký thành một câu | Khi so với Node, chấp nhận 108 hoặc 109; bài riêng kiểm đúng từng loại | Qua |
| Hai kiểu cùng chữ ký nhưng khác chỉ số: đặc tả coi là bằng nhau | Đổi mỗi kiểu về chỉ số đầu tiên cùng cấu trúc lúc dịch. Bộ ghép tự gộp kiểu trùng nên phải viết tay mô-đun có hai kiểu trùng; `WebAssembly.validate` xác nhận mô-đun hợp lệ | Gọi được, khớp Node |
| Chép bảng hay bộ nhớ chồng lấn chép đè dữ liệu nguồn | Chép ngược khi đích ở sau nguồn. Bài thử chép chồng lấn hai chiều rồi đọc lại; đột biến luôn chép xuôi: bị bắt ở cả bảng lẫn bộ nhớ | Qua |
| Bẫy giữa chừng để lại bảng hay bộ nhớ ghi dở | Kiểm hết biên trước, rồi mới chép | Qua |
| n = 0 ở đúng mép, quá mép 1 | Đặc tả: hợp lệ khi `đầu + n ≤ cỡ`. Bài thử có địa chỉ 65536 với n = 0 và 65537 với n = 0 | Khớp Node |
| Đoạn chủ động và đoạn khai báo phải coi như đã bỏ sau khi nạp | Sau khởi động đặt độ dài về 0. `memory.init`, `table.init` với n = 0 thì được, n = 1 thì bẫy | Khớp Node |
| `memory.init` đọc quá đoạn dữ liệu | So `nguồn + n` với độ dài đoạn. Đột biến bỏ kiểm: bị bắt | Qua |
| `table.grow` quá sức chứa | Sức chứa = tối đa đã khai, không khai thì 65536 ô. Nới tới đúng 65536 rồi thêm 1 ra -1, khớp Node. Bảng không khai tối đa: V8 cho lớn tới 10 triệu ô, bản này dừng ở 65536 (đặc tả cho phép nới thất bại). Bài so tránh vùng này | Ghi rõ là chỗ khác |
| Mô-đun không hợp lệ làm bộ dịch sinh mã đọc ô ngoài khung | Bộ dịch gọi `WebAssembly.validate` trước khi dịch; mô-đun `i32.add` trên ngăn rỗng bị từ chối | Qua |
| Lời giải thích tiếng Việt nằm trong lõi (`src/bang-ma.js`) | Chuyển sang `giai-thich/vi.json`. Bài thử đòi bảng mã chỉ còn ký tự ASCII, tệp giải thích có đủ đúng 437 khóa, `docs/BANG-MA.md` sinh lại giống hệt tệp đã lưu; bảng mã trước và sau (bỏ phần nghĩa) giống hệt | Qua |

Sửa một chỗ ghi sai ở bước 11: tài liệu ARM64 ghi "177 mã của WebAssembly 1.0"; đúng là 171 mã của 1.0 (thiếu `@17`) và 6 mã của 2.0 (`select` có kiểu, 5 lệnh mở rộng dấu). Tổng 185 vẫn đúng.

## 13. WASI cho ARM64 (11 hàm, lời gọi hệ thống Linux aarch64)

Chương trình WASI dịch ra ARM64 chạy thẳng trên Linux, không qua máy ảo hay thư viện C. Mốc so là `node:wasi`.

| Rủi ro | Cách kiểm | Kết quả |
|---|---|---|
| Con trỏ sát mép: địa chỉ đúng bằng cỡ bộ nhớ khi độ dài 0, địa chỉ + độ dài quay vòng 32 bit | Dò Node trước: Node trả 61 cho vùng độ dài 0 ở đúng mép. Kiểm `địa chỉ < cỡ` rồi `địa chỉ + độ dài ≤ cỡ`, tính 64 bit. 2 805 lệnh gọi so với Node. Đột biến `b.hs` thành `b.hi`: bị bắt | Khớp Node |
| Ghi dở rồi mới báo lỗi biên | Kiểm hết mọi con trỏ và mọi iovec trước lời gọi hệ thống đầu tiên. Bài so đọc lại ô kết quả sau lệnh lỗi và ghi vùng nhớ ra stderr để so | Khớp Node |
| Hơn 1024 iovec: Linux trả EINVAL (IOV_MAX), Node thì chạy được | Chia mỗi lần 1024 cái; bộ giả lập trả -22 như Linux khi quá 1024. Bài có 1025 và 1500 iovec. Đột biến gộp 2048: bị bắt | Khớp Node |
| Mã lỗi Linux đổi sai sang errno WASI | Bảng sinh từ tên lỗi, so với tệp `asm-generic/errno-base.h` của máy (34 mã; từ bước 14 thêm `errno.h`). Đọc stdin đã đóng thật trên qemu phải ra 8. Đột biến EBADF thành io: bị bắt (từ bước 14 fd 0 đóng thì ô trống, nên đột biến này đổi thành ENOENT thành io) | Qua |
| Ghi vào ống đã đóng làm tiến trình chết vì SIGPIPE, trong khi Node trả lỗi | Bỏ qua SIGPIPE lúc khởi động. Bài thử đóng stdout của tiến trình con rồi cho ghi | Cả hai trả 64 |
| Đồng hồ: số hiệu Linux khác WASI, hay đồng hồ lạ đi tới nhân | Đồng hồ 0–3 cùng số; > 3 trả 28 trước khi gọi Linux. Đồng hồ thật so với `Date.now` của máy, đồng hồ đơn điệu không lùi. Đột biến bỏ chặn: bị bắt | Qua; đồng hồ 3 trả độ phân giải khác Node (ghi ở `docs/ARM64.md`) |
| Đối số, biến môi trường đọc lệch ô trên ngăn xếp ban đầu | Bộ giả lập dựng ngăn xếp như Linux; qemu dùng ngăn xếp thật. So với Node: không đối số, tiếng Việt và chữ Nhật, chuỗi rỗng, 60 đối số, một đối số 5 000 ký tự, 40 biến. Đột biến argv lệch một ô: bị bắt | Khớp Node |
| Tiến trình con của Node nối stdio bằng socketpair hai chiều: đọc fd 1 chờ mãi, ghi fd 0 thành công | Tìm ra khi qemu và bộ giả lập khác nhau. Bài so chỉ đọc fd 0 với iovec độ dài 0, chỉ ghi fd 2; fd 0 đóng thật thì thử riêng | Ghi lại, bài thử tránh |
| Byte ngẫu nhiên lọt ra stderr làm hai lần chạy khác nhau | Xoá vùng nhận số ngẫu nhiên ngay sau mỗi lần lấy. Tìm ra khi bài so báo lệch ở 16 byte | Qua |
| Bài làm hỏng cố ý "bắt được" chỉ vì bài so tự hỏng | Mỗi kiểu chạy cả bản chưa làm hỏng, đòi bản đó không bị báo | Qua |

Khác Node, không sửa: `args_get`, `environ_get` với danh sách rỗng Node trả 28 (thấy khi chạy thử, chưa rõ nguyên do), ARM64 trả 0; 70 ca trong bài so được đếm riêng.

## 14. WASI cho ARM64: đủ 46 hàm (`src/arm64-wasi.js`)

Mốc so vẫn là `node:wasi` (uvwasi 0.0.23); mã nguồn uvwasi chỉ đọc để đối chiếu, không đưa vào repo.

| Rủi ro | Cách kiểm | Kết quả |
|---|---|---|
| Liên kết mềm đưa chương trình ra ngoài thư mục được cấp | Đi từng đoạn, đọc đích từng liên kết; đích tuyệt đối hoặc vượt gốc thì 76. Hộp cát có liên kết trỏ ra ngoài, tuyệt đối, vòng, treo, trỏ thư mục, và một tệp ngoài hộp cát; sau khi chạy so cây thư mục. Đột biến bỏ chặn liên kết tuyệt đối, bỏ chặn `..`: cả hai bị bắt | ARM64 không ra ngoài. Tìm ra Node ra ngoài được (đọc `../out.txt`, tạo tệp qua liên kết treo khi không có cờ follow); ghi ở `docs/ARM64.md` |
| Thứ tự kiểm lỗi khác Node (biên, fd, quyền, cờ) làm mã trả khác | Làm theo thứ tự của uvwasi, dò Node bằng lệnh gọi thử. Quét biên mọi con trỏ của 35 hàm mới (vừa khít, lố 1 byte, đúng mép, 0xffffffff, quay vòng) với fd sai và fd đúng: 254 lệnh trả 61, 101 lệnh trả 8, khớp Node. Quét này tìm ra `sock_accept` kiểm biên trước fd, khác Node; đã đổi lại | Khớp Node |
| Ghi dở rồi mới báo lỗi, hoặc giữ fd tạm khi lỗi giữa chừng | Kiểm hết biên trước lời gọi hệ thống đầu tiên; lỗi ở mọi độ sâu nhảy về một chỗ đóng các fd tạm còn treo. Bài so đọc lại ô kết quả sau lệnh lỗi | Khớp Node |
| Bộ giả lập tự viết sai cùng kiểu với bộ dịch | Mọi lần chạy đều so qemu với bộ giả lập từng ô và cây thư mục sau khi chạy. Tìm ra ba chỗ bộ giả lập sai (đường tương đối từ `AT_FDCWD`, `utimensat` khi cả hai mốc là OMIT, đọc atim đổi theo relatime) và đã sửa | qemu và bộ giả lập giống hệt |
| Linux và uvwasi khác nhau ở ca biên (`utimensat` hai OMIT không tra đường; `posix_fallocate` hay `ftruncate`) | Đọc mã nhân (`fs/utimes.c`) và uvwasi, làm theo cách cho kết quả giống Node: stat trước khi đặt giờ, `fd_allocate` bằng `fstat` + `ftruncate`. Đột biến bỏ bước stat, `fd_allocate` không nới: bị bắt | Khớp Node |
| Bài so treo hoặc sập vì lỗi của Node | Tìm từng lệnh gọi làm treo bằng cách ghi nhật ký từng lệnh và giết sau hạn giờ. Bốn ca (mốc tuyệt đối đã qua, fd sai cùng fd khác, cờ giờ mâu thuẫn, `sock_accept` trên stdio) tách ra bài riêng chỉ kiểm ARM64 theo đặc tả | Ghi lại; ARM64 trả đúng |
| Tín hiệu làm chết tiến trình mà bài so tưởng là lỗi dịch | `proc_raise` 1, 2, 6, 9, 15, 30: Node, qemu, bộ giả lập phải chết cùng tín hiệu. Tín hiệu dừng (18..21) và 28 (SIGIO) không đưa vào bài so | Khớp |
| Bảng errno thiếu số | Bảng 134 ô sinh từ tên lỗi; bài thử đọc `asm-generic/errno-base.h` và `asm-generic/errno.h` của máy, đòi đủ 131 số và mọi ô trong 1..76. Đột biến ENOENT thành io (qua chương trình mở tệp không có): bị bắt | Qua |
| Bài so "qua" vì không chạy tới phần cần so | Đếm số hàm được gọi (37), số lệnh gọi (4 662); mỗi đột biến được kiểm là bị bắt bởi chỗ lệch thật, không phải bởi lỗi chạy; bản chưa làm hỏng không bị báo | Qua |

Còn chưa kiểm ở bước này: ổ cắm thật (WASI preview1 không có cách mở; Node cũng không), `sock_accept` kiểm biên ô nhận fd trên ổ cắm thật, đổi tệp giữa lúc kiểm liên kết và lúc mở (TOCTOU) khi có tiến trình khác cùng sửa.

## 15. externref cho ARM64

| Rủi ro | Cách kiểm | Kết quả |
|---|---|---|
| Chỗ nào chỉ chép 32 bit thấp của externref | Số thử gồm 2^32, 2^63, 2^64 - 1. Đột biến cho `table.set`, `table.fill`, `global.set`, `select` chỉ chép 32 bit: cả 4 bị bắt | Đủ 64 bit |
| Node và ARM64 hiểu "null" khác nhau | Quy ước 0 là null ở cả hai phía; Node nhận `null` cho 0, đối tượng riêng cho số khác 0, đổi ngược khi nhận kết quả; giá trị lạ thì bài so báo sai. Đột biến `ref.is_null` đảo: bị bắt | Khớp |
| Gọi hàm bậy khi externref lọt vào bảng funcref | Bộ dịch chặn `call_indirect` trên bảng không phải funcref, `table.copy`/`table.init`/đoạn khác kiểu, `ref.func` trong đoạn externref; thêm kiểm số hàm trong ô < số hàm. Mô-đun viết tay cố ý sai kiểu, dịch khi tạm bỏ `WebAssembly`: bẫy 109; bỏ lớp chặn thì qemu sập | Chặn được |
| Bài so qua vì chỉ gặp null | 93 lệnh viết tay có giá trị mong đợi ghi sẵn; thử sửa một giá trị mong đợi thì bài thử báo sai; đột biến `table.grow` không điền giá trị: bị bắt | Qua |
| Bảng không khai trần khác Node khi nới quá 65536 ô | Bài so chỉ nới tới đúng 65536; quá đó ARM64 trả -1, V8 cho tới 10 triệu: đã ghi là chỗ khác | Ghi lại |

Còn chưa kiểm ở bước này: chip ARM thật; nhập bảng hay biến toàn cục externref từ môi trường (chưa hỗ trợ); externref khác null mang số 0 không đưa vào được qua giao thức gọi.

## 16. SIMD sang NEON cho ARM64 (phần số nguyên)

| Rủi ro | Cách kiểm | Kết quả |
|---|---|---|
| Đổi cỡ ô sang 16 byte làm hỏng mô-đun cũ (bản đang được dùng thử) | Mô-đun không có v128 vẫn dùng ô 8 byte. Dịch mọi tệp `.lenh` trong repo bằng bản cũ và bản mới, so hợp ngữ: 22/22 giống hệt từng chữ; cả 97 bài thử cũ qua. Mã @ không đổi | Không đổi |
| Chỗ nào chỉ chép 8 byte của v128 (biến, biến toàn cục, kết quả, tham số, khối) | Bài điều khiển đưa v128 qua mọi đường đó. Đột biến kết quả khi về và `global.get` chỉ chép 8 byte: cả 2 bị bắt | Đủ 16 byte |
| Lệnh NEON chọn sai (có dấu và không dấu, bão hoà, đảo toán hạng ở lt/le) | So từng bit với Node trên 184 lệnh, mọi chỉ số làn, biên từng làn; 7 đột biến lệnh (cmgt/cmhi, sshl/ushl, sqxtn/xtn, uqadd/add, bỏ kiểm biên, shuffle, any_true): cả 7 bị bắt | Khớp |
| Bộ giả lập sai cùng kiểu với bộ dịch | Mọi tệp ELF chạy cả trên qemu-aarch64 và bộ giả lập, phải giống hệt. Phần NEON của bộ giả lập chỉ đối chiếu với qemu (chưa có mốc thứ ba) | Giống nhau |
| Bài so qua vì đầu vào hiếm khi chạm ca khó | Thêm ca nửa vectơ bằng 0 hay toàn bit 1, b = a, b chỉ khác bit dấu; sau khi đột biến any_true lọt ở lần đầu thì thêm ca cố định và bài bắt được | Qua |
| Khung lớn: độ lệch quá tầm lệnh `add`/`ldr` | Khung 1 000 biến v128 chạy đúng; 1 100 biến thì bộ dịch từ chối rõ (quá 16 368 byte) | Qua |
| Hàm WASI nhận sai đối số khi mô-đun dùng ô 16 byte | Đoạn đệm chép tham số về ô 8 byte; chương trình WASI có v128 in đúng như Node trên qemu và bộ giả lập | Qua |

Còn chưa kiểm ở bước này: chip ARM thật; 52 lệnh làn số thực (chưa dịch); gọi thẳng một hàm nhập qua giao thức gọi hay qua `call_indirect` trong mô-đun ô rộng (cùng đoạn đệm với lời gọi thường, chưa có bài riêng).

## 17. SIMD sang NEON cho ARM64 (phần làn số thực)

| Rủi ro | Cách kiểm | Kết quả |
|---|---|---|
| pmin/pmax dịch nhầm thành `fmin`/`fmax` (khác khi có NaN hay ±0) | Dịch bằng `fcmgt` + `bsl` chọn nguyên bit; so từng bit với Node trên mọi cặp mẫu biên; đột biến chọn ngược bị bắt | Khớp |
| min/max dùng `fminnm`/`fmaxnm` (NaN nhường số kia, sai với WebAssembly) | Dùng `fmin`/`fmax`; mọi cặp có NaN đều ra NaN như Node | Khớp |
| Luật NaN: ra NaN không chuẩn khi mọi NaN vào đều chuẩn, hay mất bit yên | Mỗi làn NaN kiểm riêng theo NaN vào ở đúng làn đó (10 467 làn NaN) | Qua |
| Đổi kiểu bão hoà sai (NaN, vô cực, ngoài khoảng, số âm sang không dấu), `_zero` để rác ở nửa cao | `fcvtzs`/`fcvtzu` rồi `sqxtn`/`uqxtn`; so từng bit cả 4 làn; đột biến `sqxtn` thành `xtn` bị bắt | Khớp |
| Làm tròn hai lần ở `convert` hay `demote` | `scvtf`/`ucvtf`, `fcvtn` làm tròn một lần; mẫu i32 sát nửa (2^24 + 1, 0x7fffffc0…) và f64 sát nửa của f32 khớp Node từng bit | Khớp |
| Bộ giả lập sai cùng kiểu với bộ dịch | Chương trình quét chạy mọi lệnh NEON số thực trên mẫu biên, qemu và bộ giả lập giống hệt 170 693 ô; 4 đột biến cố ý trong bộ giả lập đều lệch với qemu. Phần lệnh vô hướng được tách thành hàm dùng chung, các bài cũ vẫn qua | Giống nhau |

Còn chưa kiểm ở bước này: chip ARM thật (FPCR có thể khác, ví dụ bật xả số dưới chuẩn); gọi thẳng một hàm nhập trong mô-đun ô rộng.

## Chuẩn bị chạy trên chip ARM64 thật (15/12/2026)

`tools/thu-chip-that.js` cho người có máy Linux ARM64 tự kiểm; `tests/arm64.test.js` chạy thẳng tệp ELF trên chip khi máy là Linux ARM64 (thay chỗ qemu); `.github/workflows/arm64-chip.yml` chạy trên máy ARM64 của GitHub.

| Rủi ro | Cách kiểm | Kết quả |
|---|---|---|
| Mã dùng lệnh chip cũ không có (qemu mặc định giả lõi đời mới nhất, nên lệnh ARMv8.1 trở lên vẫn chạy) | Trọn 104 bài với `QEMU_CPU=cortex-a53` (ARMv8.0). Đối chứng: lệnh LSE `ldadd` chạy được với mô hình mặc định, bị SIGILL với Cortex-A53 | 104/104 qua: chỉ dùng ARMv8.0 + NEON |
| Nhân trang 16 KiB, 64 KiB không nạp được tệp ELF | Đoạn LOAD canh 64 KiB (`ld.lld` mặc định cho AArch64), bộ nhớ trong `.bss` canh 64 KiB, không `mmap`; tự kiểm đọc cỡ trang qua `/proc/self/auxv` và so | Chạy được trên nhân trang 4 KiB thật (GitHub); chưa chạy trên nhân 16K, 64K |
| Lối chạy thẳng trên chip trong bài thử viết sai (argv0, stdin đóng, ống đóng, thư mục làm việc) | Đăng ký qemu-aarch64 qua `binfmt_misc` (cờ `PF`), chạy `ATX_ARM=chip`: tệp ELF chạy thẳng như trên máy ARM64 | Trọn bài thử qua; thiếu cờ `P` thì bài đối số bắt được argv0 sai. Trên chip thật (GitHub, 15/12/2026) cũng qua |
| Android chặn lời gọi hệ thống (seccomp, chết vì SIGSYS), `/sdcard` không cho chạy, Termux bản Google Play chặn chạy tệp tự dịch | Tự kiểm ghi rõ tín hiệu và mã lỗi, chuyển thư mục tạm khi `noexec`; hướng dẫn ghi cách tránh | Chưa thử trên Android thật |
| FPCR của chip thật khác (xả số dưới chuẩn, NaN mặc định) | Linux để mặc định tắt cả hai; bài so chip với bộ giả lập đòi giống từng bit nên khác là thấy | Neoverse N2 (GitHub, 15/12/2026): giống từng bit; chip khác chưa thử |

## 18. Dịch thẳng ra x86-64 (16/12/2026)

`src/x64.js`: mọi lệnh 2.0 trừ SIMD ra hợp ngữ x86-64; ELF cho Linux, `.exe` cho Windows chỉ gọi `kernel32`.

| Rủi ro | Cách kiểm | Kết quả |
|---|---|---|
| Lỡ dùng lệnh chip mới hơn máy cũ (i5-3230M, Ivy Bridge: không AVX2, BMI, LZCNT, TZCNT), chạy trên máy dựng vẫn được nhưng máy cũ chết vì lệnh lạ | Đọc ngược mọi tệp đã ghép bằng `llvm-objdump`, đòi mọi lệnh nằm trong danh sách được phép; đối chứng tệp có `lzcnt` bị bắt. clz, ctz dùng `bsr`/`bsf` + `cmovz` | Qua; chưa chạy trên chip Ivy Bridge thật |
| Chỗ x86-64 khác WebAssembly (`idiv` lỗi phần cứng khi chia 0 và `INT_MIN / -1`, `cvtt*2si` ra 0x80…0 thay vì bẫy, `minss` không theo IEEE, `ucomis*` với NaN) | So với Node trên giá trị biên: 23 469 lệnh gọi số nguyên, 70 829 lệnh gọi số thực; 27 đột biến cố ý đều bị bắt | Khớp |
| Phần Windows sai (cách gọi Win64, ngăn xếp lệch, thanh ghi bị bên được gọi làm hỏng, đọc ghi dở dang, quên xin trang khi `memory.grow`) mà máy dựng không chạy được Windows | Ghép cùng hợp ngữ đích Windows với `kernel32` giả khó tính trên Linux: 94 749 lệnh gọi khớp Node; 3 lỗi cố ý đều bị bắt. Kiểm cấu trúc PE và danh sách hàm nhập | Qua; chưa chạy trên Windows thật, đã làm gói thử chỉ cần Node |
| Bộ kiểm dùng cho Windows (`tools/kiem-x64.js`) báo khớp sai | Bài thử Linux dùng chính các hàm so trong tệp đó; dựng gói ở dạng ELF, chạy, rồi cố ý làm sai 3 chỗ (đổi tệp, sửa kết quả ghi tay, sửa lệnh gọi): cả 3 bị báo | Qua |

Còn chưa kiểm ở bước này: Windows thật (bộ nạp PE, `kernel32` thật, Defender với tệp chưa ký); SIMD và WASI cho x86-64 chưa làm.

Sửa lỗi ARM64 tìm thấy khi làm bước này: mã không tới được (sau `unreachable`, `br`, `return`, `br_table`) có lệnh mang số đi kèm (hằng, chỉ số biến, nạp/ghi…) làm bộ dịch ARM64 dừng với lỗi JavaScript, dù mô-đun hợp lệ. Hàm đọc qua phần số đứng ngoài phạm vi biến vị trí; nay nhận và trả vị trí. Bài thử mới `tests/arm64/ma-chet.lenh` (đủ loại số đi kèm, cả bảng, bộ nhớ khối, khối lồng) và `ma-chet-simd.lenh` (v128) chạy khớp Node trên ARM64 và x86-64; bản cũ chạy bài này thì hỏng.

Ba bài WASI của ARM64 hỏng khi máy không có qemu (chỉ có bộ giả lập): bài 46 hàm luôn dựng bản sao hộp cát thứ ba cho qemu, không có qemu thì bản sao đó còn nguyên nên bị báo khác; bài lỗi cố ý ENOENT gọi qemu không có đường lui; bộ giả lập tự từ chối đồng hồ 4, che mất lỗi cố ý "không chặn số đồng hồ > 3" mà chỉ Linux thật mới lộ. Đã sửa: bản sao thứ ba chỉ khi có qemu, ENOENT chạy bằng bộ giả lập (và qemu nếu có), bộ giả lập nhận đồng hồ 0..7 và 11 như Linux. Không có qemu thì cả bộ thử qua (122 qua, 6 bỏ vì cần qemu hoặc chip thật).

## Còn mở

- Bản x86-64 (mọi lệnh trừ SIMD, chưa WASI) mới chạy trên một máy Linux x86-64 và trên `kernel32` giả; tệp `.exe` chưa chạy trên Windows thật, chưa chạy trên chip Ivy Bridge thật (mới kiểm bằng danh sách lệnh).
- Trang demo `atx-demo.html` đã chạy trên trình duyệt thật trên Windows (ảnh chụp ngày 15/12/2026): mã và bảng byte hiện đúng, bài `xin-chao-wasi.lenh` bấm chạy in "Xin chào, @_x!" và báo `_start` kết thúc, mã thoát 0. Các bài khác trên trình duyệt thật chưa xác nhận. Máy dựng không có trình duyệt nên không tự kiểm được.
- Bản ARM64 (số nguyên, số thực, bảng hàm, bộ nhớ khối, 46 hàm WASI) đã chạy trên qemu-aarch64 (cả mô hình Cortex-A53), bộ giả lập tự viết và một loại chip ARM64 thật: máy chủ ARM64 của GitHub, lõi Arm Neoverse N2, ngày 15/12/2026, 0 hỏng, 11 942 lần chạy tệp ELF khớp ([lần chạy](https://github.com/NhiNhi19336/neutral-assembly/actions/runs/49595833594)). Workflow `.github/workflows/arm64-chip.yml` chạy lại mỗi lần đẩy. Android thật (seccomp, Termux), Raspberry Pi, nhân trang 16K, 64K chưa thử. SIMD sang NEON có đủ 236 lệnh. WASI trên ARM64 mới so với Node; ổ cắm chưa chạy trên ổ cắm thật.
- Bộ giả lập ARM64 có số nguyên, số thực vô hướng, NEON số nguyên và số thực, và 41 lời gọi hệ thống; phần NEON chỉ đối chiếu với qemu; phần số nguyên đối chiếu với x86-64 thật, phần số thực chỉ đối chiếu với qemu (chưa có mốc thứ ba).
- Đã đối chiếu chéo với WABT 1.0.34 (26/12/2026, mục 24): 437 mã đọc ra đúng tên. WABT ghi đoạn phần tử dạng 6, 7 thành dạng ngắn hơn 2, 3 (cùng nghĩa), nên chỉ so phần mã từng byte.
- Tệp `.wasm` lạ (không do `ghep.js` sinh) khi tách rồi ghép lại có thể gộp biến cục bộ khác nhóm: đúng nghĩa nhưng không chắc giống từng byte.
- Phép so `f32.convert_i64` tránh ca làm tròn hai lần trong cách tính tham chiếu; ca đó chưa có phép so riêng.
- Các đề xuất mới hơn 2.0 (SIMD nới lỏng, ngoại lệ, gọi đuôi, GC, nhiều bộ nhớ) chưa có.
- SIMD mới chạy thật trên V8 của Node và JavaScriptCore của Bun (x86-64). Trên ARM64 (NEON) mới chạy phần số nguyên trên qemu và bộ giả lập; trên máy ảo cho vi điều khiển chưa chạy thử; WAMR, wasm3 hỗ trợ SIMD khác nhau theo bản.
- Phép so SIMD dùng đầu vào ngẫu nhiên có hạt giống cố định cộng biên; không phải thử hết mọi giá trị.
- Độ lệch của đoạn chỉ nhận hằng `i32.const`; độ lệch bằng `global.get` (hợp lệ trong đặc tả) chưa viết được.
- Chưa nhập được bảng, bộ nhớ, biến toàn cục từ môi trường; chỉ nhập hàm.
- Dạng LEB dài hơn cần mới được chặn ở mã con sau 252; với toán hạng (chỉ số biến, hằng số…) trong tệp lạ, tách rồi ghép có thể ngắn lại. Đúng nghĩa nhưng không giống từng byte.
- Trang demo chưa truyền được giá trị externref từ ô nhập; các bài dùng externref chạy được qua `npm test` hoặc mã JS.
- Mức hỗ trợ lệnh 2.0 của các máy ảo cho vi điều khiển (WAMR, wasm3…) khác nhau theo bản và cờ dịch; mới kiểm trên V8 (Node) và JavaScriptCore (Bun).
- Bài WASI `poll_oneoff` đo thời gian thật: với hẹn 1 ms, Node có lúc trả về sớm hơn 0,9 ms (gặp cả khi máy không bận, khoảng 1 trong 6 lần). Có lẽ do hẹn giờ của libuv tính theo ms; chưa đọc mã để chắc. Từ bản 0.9.0 bài thử hẹn 5 ms và đòi ít nhất 4 ms. Đây là chuyện đo giờ của Node, không phải lỗi dịch.
- WASI mới chạy trên `node:wasi` và Bun; chưa thử Wasmtime (cài bị chặn), WAMR, wasm3. Bốn hàm ổ cắm và `proc_raise` chưa chạy thật. WASI preview2 chưa có.

## 19. WASI cho x86-64, bước 1 (16/12/2026)

`src/x64-wasi.js`: 11 hàm WASI cho Linux (gọi nhân) và Windows (gọi `kernel32`, `bcrypt`).

| Rủi ro | Cách kiểm | Kết quả |
|---|---|---|
| Kiểm biên con trỏ sai (lệch 1 byte, độ dài 0 đúng mép) | Cùng bộ ca với ARM64 trên cả hai hệ: 2 805 lệnh gọi mỗi hệ khớp Node; đổi `jae` thành `ja` thì bị bắt | Khớp |
| Tách dòng lệnh Windows sai luật | Bản tham chiếu JS kiểm với 6 ví dụ trong tài liệu Microsoft; bản hợp ngữ so với Node trên 14 dòng lệnh; bỏ luật `""` trong ngoặc thì bị bắt | Khớp; chưa chạy trên Windows thật |
| Đồng hồ sai mốc hoặc tràn số | Giờ thật lệch Date.now 0 ms trên cả hai hệ; đơn điệu nhân 128 bit rồi chia; quên trừ mốc 1601 thì bị bắt | Khớp |
| Lỗi đọc/ghi đổi sai errno (ống đóng, stdin đóng) | Ống đóng trả 64, stdin đóng trả 8 trên cả hai hệ; coi lỗi 109 khi đọc là lỗi thì bị bắt; đổi EBADF thành io trong bảng Linux thì bị bắt | Khớp |
| Bản `kernel32` giả lỏng hơn Windows nên che lỗi | Sửa bản giả giữ `rsi`/`rdi` như Win64 (phát hiện khi viết bước này), đổi lỗi cố ý cũ sang vòng đọc để vẫn bắt được | Qua; vẫn chỉ là bản giả |

## 20. WASI cho x86-64, bước 2: đủ 46 hàm trên Linux (17/12/2026)

`src/x64-wasi-linux.js`: 35 hàm dùng bảng fd, chép theo bản ARM64 0.9.0. Windows vẫn 11 hàm.

| Rủi ro | Cách kiểm | Kết quả |
|---|---|---|
| Chép từ ARM64 sai khi đổi kiến trúc (số lời gọi hệ thống, cờ `open`, chỗ các trường trong `struct stat`) | Cùng 4 662 lệnh gọi với ARM64 trên hai hộp cát giống hệt, so với Node từng giá trị và cả cây tệp; đọc `st_mode` ở chỗ của aarch64, hoặc dùng số `O_NOFOLLOW` của aarch64, thì bị bắt | Khớp |
| Thoát khỏi hộp cát qua liên kết mềm hoặc `..` | Cùng các ca như ARM64 (liên kết tuyệt đối, ra ngoài, giữa đường, vòng); bỏ chặn liên kết tuyệt đối hoặc bỏ chặn `..` thì bị bắt | Khớp, x86-64 từ chối như ARM64 (Node 22 để lọt vài ca, ghi ở `docs/WASI.md`) |
| Thanh ghi bị lời gọi hệ thống hoặc hàm phụ làm hỏng, lỗi giữa chừng để rò fd | Hàm phụ giữ rbx, rbp, r12, r13; fd mới mở nằm ở ô tự đóng tới khi vào bảng; 7 lỗi cố ý chung với ARM64 (errno, poll, `fd_allocate`, cookie `fd_readdir`, bỏ bước stat) đều bị bắt | Khớp |
| Lệnh máy ngoài đời Ivy Bridge | Đọc ngược tệp đã ghép, mọi lệnh trong danh sách | Qua |

Đổi nhỏ khi làm bước này: bộ ca WASI đủ 46 hàm tách khỏi bài ARM64 sang `tests/wasi-du.js` để hai bộ dịch dùng chung đúng một bộ ca; bài ARM64 không đổi nội dung.

Chưa kiểm: chip Ivy Bridge thật; WASI đủ hàm trên Windows chưa làm. Ổ cắm thật: xem mục 22.


## 21. SIMD cho x86-64 (17/12/2026)

236 lệnh `@253` dịch sang SSE tới SSE4.2 theo bảng ở `src/x64-simd.js` (in ra `docs/X64-SIMD.md`). Ô ngăn xếp rộng 16 byte khi mô-đun có v128, như ARM64.

| Rủi ro | Cách kiểm | Kết quả |
|---|---|---|
| Lệnh SSE khác luật WebAssembly ở NaN, -0, tràn (min/max, làm tròn, đổi kiểu, cắt bão hoà) | 52 lệnh số thực: quét mẫu biên 224 172 lệnh gọi và 56 160 lệnh gọi ngẫu nhiên, 10 467 làn ra NaN, so theo đặc tả như ARM64, còn lại khớp từng bit; 5 lỗi cố ý (min chỉ tính một chiều, pmin chọn ngược, so sánh đảo nguồn, nearest thành floor, cắt bão hoà không dấu bỏ phần trên 2^31) đều bị bắt | Khớp |
| Lệnh SSE thiếu (so không dấu, dịch phải có dấu i64x2, dịch i8x16, nhân i64, popcnt từng byte) làm bằng nhiều lệnh nên dễ sai | 184 lệnh số nguyên: 95 256 lệnh gọi thường và 1 408 lệnh gọi sát mép bộ nhớ, mọi chỉ số làn; 12 lỗi cố ý (so không dấu làm bằng min có dấu, dịch có dấu thành không dấu, dịch byte quên che, i64x2.mul bỏ nhân chéo, bỏ kiểm biên khi nạp, …) đều bị bắt | Khớp |
| `q15mulr_sat_s`: `pmulhrsw` ra 0x8000 khi cả hai làn là 0x8000, WebAssembly đòi 0x7fff | Ban đầu lỗi cố ý bỏ bước sửa này lọt; thêm ca cố định mọi làn bằng số nhỏ nhất vào bộ ca chung (ARM64 dùng luôn), nay bị bắt | Khớp, bộ ca chung mạnh hơn |
| Ô 16 byte: v128 qua tham số, kết quả, biến, `select`, khối, rẽ nhánh, gọi gián tiếp, khung lớn; giá trị vô hướng để rác ở 8 byte cao | 7 600 lệnh gọi bài điều khiển khớp Node, bộ chạy đòi 8 byte cao của kết quả vô hướng bằng 0; 3 lỗi cố ý ở đường ô rộng đều bị bắt | Khớp |
| Mô-đun không khai v128 nhưng thân hàm dùng SIMD, hay mô-đun không có SIMD bị đổi sang ô rộng | Bài thử riêng: lần đầu gặp SIMD thì dịch lại với ô 16 byte; mô-đun không có SIMD vẫn ô 8 byte | Qua |
| Hàm WASI đọc tham số 8 byte trong mô-đun ô rộng | Cầu `fw<i>` dồn rồi giãn; mô-đun WASI có v128 in đúng chữ như Node trên Linux và qua `kernel32` giả | Khớp |
| Hằng 16 byte không canh 16 byte làm lệnh SSE đọc bộ nhớ sập | Mọi hằng `.p2align 4`; mọi bài SIMD chạy thẳng trên chip | Qua |
| Lệnh máy ngoài đời Ivy Bridge (vô tình dùng AVX, AVX2) | Bảng chỉ cho lệnh trong `LENH_DUOC_DUNG`; bài thử đọc ngược mọi tệp ELF và PE đã ghép bằng `llvm-objdump` | Qua |
| Bản Windows khác bản Linux ở SIMD | 247 330 lệnh gọi SIMD (số nguyên, số thực, điều khiển, WASI có v128) qua `kernel32` giả khớp Node | Khớp; chưa chạy trên Windows thật |

Đổi nhỏ khi làm bước này: bộ ca SIMD tách khỏi bài ARM64 sang `tests/simd-du.js` để hai bộ dịch dùng chung; bài ARM64 vẫn qua, có thêm ca mọi làn bằng số nhỏ nhất.

Chưa kiểm: chip Ivy Bridge thật (máy thử là Intel Xeon máy chủ; mới kiểm bằng danh sách lệnh); tốc độ.

## 22. Ổ cắm TCP thật (17/12/2026)

`tests/o-cam.lenh` chạy với một ổ cắm TCP đang nghe trên 127.0.0.1 làm fd 0, bên kia mở hai kết nối. Cùng chương trình cho x86-64 và ARM64.

| Rủi ro | Cách kiểm | Kết quả |
|---|---|---|
| Không có ổ cắm thật để thử (WASI preview1 không mở được ổ cắm) | Bài thử mở ổ cắm nghe, đưa vào chương trình làm fd 0, đóng bản của mình ngay trong lượt đó để không bao giờ tự nhận kết nối | Chạy được |
| Không có bên đối chiếu: Node 22 sập (SIGSEGV) ở `sock_accept`, `sock_recv`, `sock_send` trên ổ cắm đưa vào kiểu này | So 30 kết quả với giá trị đúng theo đặc tả WASI và Linux, so byte bên kia nhận, so giữa x86-64 và ARM64 (qemu-aarch64) | x86-64 và ARM64 ra giống hệt nhau, đúng giá trị kỳ vọng, bên kia nhận đúng "OK:xin chao\n" rồi thấy đóng |
| Hiểu sai cờ nonblock của `sock_accept` | Lần viết bài thử đầu tưởng cờ làm lệnh nhận khỏi chờ, chương trình treo; đọc lại: cờ đặt cho kết nối mới (như `accept4` của Linux và uvwasi). Bài thử nay kiểm cả hai: kết nối mới có cờ 4 và đọc khi chưa có dữ liệu trả `again`; ổ đang nghe đặt nonblock rồi nhận trả `again` | Bộ dịch đúng, bài thử sai, đã sửa bài thử |
| Đóng chiều gửi sai chiều, đọc sai số iovec, quên cờ nonblock | 3 lỗi cố ý ở bản x86-64 đều bị bắt (treo rồi bị giết, hoặc kết quả khác) | Qua |

Chưa kiểm: UDP (cờ cắt cụt `ro_flags`), IPv6, mạng ngoài máy, Windows (bản Windows không dùng `ws2_32`, xem mục 23).

## 23. WASI cho x86-64 trên Windows: đủ 46 hàm (18/12/2026)

`src/x64-wasi-win.js`: 35 hàm bảng fd gọi `kernel32`; phần kiểm con trỏ, quyền, đường dẫn dùng chung với Linux. Chỉ có fd 0..2.

| Rủi ro | Cách kiểm | Kết quả |
|---|---|---|
| Không có Windows thật, Node trên Linux không cho ngữ nghĩa Windows | So bản Windows (chạy với `kernel32` giả) với bản Linux x86-64 đã khớp Node, trên 4 loại fd 2: `/dev/null`, tệp thường, FIFO, ổ cắm | 876 lời gọi khớp; 6 chỗ khác đều là chỗ cố ý, ghi trong bài thử |
| Bản `kernel32` giả hiểu sai Windows (15 hàm mới) | Viết theo tài liệu Microsoft, bảng lỗi theo libuv; giả đọc đủ tệp thường như ổ đĩa thật, đọc dở 5 byte với ống | Chưa kiểm trên Windows thật: đây là rủi ro lớn nhất còn lại |
| `fd_pread`/`fd_pwrite` làm lệch vị trí tệp, giờ sai mốc 1601, ống nhầm loại, poll coi ống rỗng là sẵn sàng, bỏ kiểm tham số | 6 lỗi cố ý | Cả 6 bị bắt; lần đầu lỗi poll không bị bắt (ống trong bài luôn còn dữ liệu), đã thêm ca ống rỗng |
| Gói thử Windows báo khớp sai, hoặc báo KHÁC cả những chỗ đã biết | Gói 20 bài (thêm SIMD, 2 chương trình WASI, 3 bài 46 hàm so với `node:wasi` của chính máy Windows) chạy ở dạng ELF trên máy dựng: khớp; 3 chỗ cố ý làm sai trong gói đều bị báo. Chỗ khác Node chỉ được bỏ qua khi `.exe` ra đúng giá trị bản Linux mang theo gói | Qua; chờ chạy trên laptop Windows |
| Không có tương đương trên Windows (chế độ chặn, tín hiệu, ổ cắm không có `ws2_32`) | Trả errno chuẩn: 52, 57, 58; `proc_raise` 2, 3, 9, 15 thoát mã 1 | Ghi rõ ở `docs/X64.md` |

Chưa kiểm: Windows thật (lỗi thật của `ReadFile`/`WriteFile` trên ống, cửa sổ lệnh, `GetFileType` với tay cầm chuyển hướng); thư mục mở sẵn và ổ cắm thật trên Windows chưa làm.

## 24. Đo và nhiễu cho luong-tu/, dự án phụ ra mã máy, đối chiếu WABT, chỗ biên của lib/ (26/12/2026)

| Rủi ro | Cách kiểm | Kết quả |
|---|---|---|
| Bản @_x và bản JS cùng hiểu sai vật lý nên vẫn khớp nhau | Lớp thứ hai không dùng quỹ đạo: ma trận mật độ tính đúng, so với trung bình 20 000 lần chạy; thêm hai mốc tính tay e^(-t/T1), e^(-t/T2) | Khớp trong 5 độ lệch chuẩn |
| Lỗi kinh điển của quỹ đạo lượng tử: lần không rơi thì để nguyên trạng thái | Cố ý làm sai đúng chỗ đó | Cả hai lớp đều bắt được |
| Chuẩn hóa chia cho 0 khi nhánh có xác suất 0 (đo trạng thái chắc chắn, γ = 1) | So `u·(m0 + m1) < m1` với tổng tính riêng từng nửa, nên nhánh khối lượng 0 không bao giờ được chọn; thử 200 lần ở biên | Không ra NaN, đúng trạng thái |
| Hàm mới làm đổi kết quả hàm cũ của luong-tu/ | Chỉ thêm ở cuối tệp, không sửa dòng mã cũ; 19 bài cũ chạy lại | Qua |
| Dịch ra mã máy làm lệch số thực | 5 140 lệnh gọi so từng bit trên x86-64, qemu, bộ giả lập | Khớp; bản cố ý hỏng bị báo |
| Bảng mã sai mà vẫn tự khớp vì cùng một nguồn | WABT (viết độc lập) đọc từng mã ra tên và dịch ngược lại phần mã | 437/437 tên khớp; phần mã của 34 chương trình khớp từng byte |
| Máy chủ WASI ghi thiếu hay đọc lỗi, Node không bao giờ gây ra | Máy chủ giả bằng JS: nhận 1, 7, 4 999 byte mỗi lần, lỗi giữa chừng, nhận 0 byte | Đúng; 3 bản hỏng bị bắt |

Còn chưa kiểm ở bước này: chip ARM64 thật (chờ `du-an-phu.yml` chạy trên GitHub); chỗ biên của lib/ trên mã máy ARM64, x86-64; nhiễu có nhiệt độ.
