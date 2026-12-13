# Cú pháp tệp `.lenh` (tầng thấp @_x)

Tệp `.lenh` là văn bản UTF-8. Chỉ có số và vài dấu, không có từ khóa của tiếng nào.

## Ba loại dòng

| Dạng | Ví dụ | Nghĩa |
|---|---|---|
| `@N` | `@106` | Đúng một byte lệnh N của WebAssembly (N thập phân). Toán hạng viết sau, cách nhau dấu cách |
| `@252:k` | `@252:10` | Lệnh có tiền tố: byte 252 (0xFC) rồi số k (LEB128 không dấu) |
| `@253:k` | `@253:174` | Lệnh SIMD: byte 253 (0xFD) rồi số k (LEB128 không dấu, k từ 128 chiếm hai byte) |
| `@0:k` | `@0:1 cong 2` | Chỉ thị khai báo (hàm, bộ nhớ, dữ liệu…). Không sinh lệnh máy |
| `#` | `# ghi chú` | Chú thích tới hết dòng |

Một dòng có thể chứa nhiều lệnh: `@32 0 @32 1 @106`. Chỉ thị `@0:k` phải đứng một mình đầu dòng.

Viết dính `@N.a.b` bằng `@N a b`. Repo cũ dùng `@4.127`; dạng này vẫn hợp lệ.

## Vì sao khai báo là `@0:k` mà không phải `@96`

Ở tầng 1-1, mỗi `@N` phải luôn đúng một byte lệnh. Byte 96 (0x60) đã là lệnh `f32.ge`. Nếu dùng `@96` để khai báo hàm thì một kí hiệu mang hai nghĩa, mất tính 1-1. Vì vậy:

- `@N` (không có dấu hai chấm) luôn là lệnh máy.
- `@0:k` luôn là khai báo. Byte `0x60` ở phần kiểu của tệp `.wasm` do trình ghép tự viết khi gặp `@0:1`.
- `@1:…` để dành, `@2:…` để dành cho tầng câu lệnh phía trên (repo cũ dùng `@2:1` cho vòng "khi"). Tầng thấp báo lỗi nếu gặp.

## Lệnh có tiền tố `@252:k` (WebAssembly 2.0)

WebAssembly 2.0 hết chỗ một byte nên dùng byte 252 (0xFC) làm tiền tố, theo sau là số thứ tự k. Ví dụ `memory.copy` là hai byte `FC 0A`, viết `@252:10`.

- `@252:k` viết đúng các byte của máy, theo thứ tự: 252 rồi k. Với k từ 0 tới 17 (mọi lệnh 252 hiện có), k chiếm một byte.
- `@252` đứng một mình là lỗi, vì 252 không phải lệnh mà là nửa lệnh.
- Dấu hai chấm đi sau số 0 thì là khai báo, đi sau 252 hoặc 253 thì là lệnh có tiền tố. Hai thứ không lẫn được: 0 là `unreachable`, không bao giờ là tiền tố; 252, 253 không bao giờ là khai báo. Mọi số khác đứng trước dấu hai chấm (trừ 1, 2 để dành) đều bị báo lỗi, nên `@106:1` không lặng lẽ thành gì cả.
- Viết dính vẫn được: `@252:8.0` giống `@252:8 0`.
- Byte 253 (0xFD) là tiền tố thứ hai, dành cho SIMD (mục dưới).

## SIMD 128-bit `@253:k` (WebAssembly 2.0)

SIMD làm cùng một phép trên nhiều số cùng lúc. Giá trị kiểu `123` (v128) là 16 byte, chia thành làn: 16 làn 8-bit, 8 làn 16-bit, 4 làn 32-bit hoặc 2 làn 64-bit (số nguyên hoặc số thực). Tên như `i32x4` nghĩa là 4 làn i32.

- `@253:k` là byte 253 (0xFD) rồi k mã hóa LEB128 không dấu, đúng như máy. Khác `@252:k`: nhiều k của SIMD lớn hơn 127 nên chiếm hai byte. `@253:127` là `FD 7F`, `@253:128` là `FD 80 01`. Trong `@_x` vẫn viết một số k; trình ghép tự mã hóa, trình tách đọc lại đúng số đó. LEB của một số chỉ có một dạng ngắn nhất, nên vẫn 1-1. Tệp lạ viết dài hơn cần thì trình tách báo lỗi.
- Dãy k có chỗ trống (154, 162, 165, 166, 175, 176, 178–180, 187, 194, 197, 198, 207, 208, 210–212, 226, 238). Viết vào chỗ trống là lỗi, không lặng lẽ thành lệnh khác.
- `@253:12` (v128.const) có đúng 16 số theo sau, mỗi số một byte, byte thấp trước như trong bộ nhớ. Nhận -128..255; số âm viết như byte có dấu (-1 là 255). Trình tách luôn in 16 số không dấu. Thiếu hay thừa số là lỗi.
- `@253:13` (i8x16.shuffle) có 16 chỉ số làn 0..31: 0–15 lấy từ vectơ thứ nhất, 16–31 từ vectơ thứ hai.
- Lệnh đọc, thay một làn (`@253:21`…`@253:34`) có một số là chỉ số làn, phải nhỏ hơn số làn: `@253:21 15` hợp lệ, `@253:21 16` là lỗi.
- Nạp hoặc ghi một làn (`@253:84`…`@253:91`) viết `[căn-lề [độ-lệch]] làn`: số cuối luôn là làn. Một số là làn; hai số là căn lề, làn; ba số là căn lề, độ lệch, làn. Trình tách in đủ ba số. Thứ tự này đúng thứ tự byte trong máy (căn lề, độ lệch, làn).
- Các lệnh nạp, ghi khác của SIMD viết như nạp, ghi thường: căn lề rồi độ lệch, có thể bỏ. Căn lề tự nhiên của `v128.load` là 4 (16 byte); căn lề lớn hơn mức tự nhiên là lỗi.
- Giá trị đầu của biến toàn cục kiểu v128 viết dính thành một chữ: `@0:6 123 0 @253:12.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.1`.

```
@0:1 cong4 : 127
@253:12 1 0 0 0  2 0 0 0  3 0 0 0  4 0 0 0      # vectơ i32x4 [1, 2, 3, 4]
@65 10 @253:17                                  # i32x4.splat 10 -> [10, 10, 10, 10]
@253:174                                        # i32x4.add -> [11, 12, 13, 14]
@253:27 3                                       # i32x4.extract_lane, làn 3 -> 14
@11
```

Vectơ v128 không đi qua được ranh giới với JavaScript (đặc tả không cho), nên hàm xuất ra ngoài dùng tham số, kết quả là số thường; vectơ đọc ghi qua bộ nhớ. Xem `vi-du/tong-vecto.lenh`.

## Kiểu viết bằng số

Dùng đúng mã kiểu của WebAssembly: `127` i32, `126` i64, `125` f32, `124` f64, `123` v128, `112` funcref (tham chiếu hàm), `111` externref (tham chiếu tới giá trị bên ngoài). Kiểu khối rỗng là `64`.

## Hàm

```
@0:1 ten tham-số… : kết-quả…
@0:2 kiểu…                  # biến cục bộ (tuỳ chọn), đứng trước lệnh đầu tiên
…thân hàm…
@11                         # @11 đóng thân hàm khi mọi khối bên trong đã đóng
```

- Tham số là các biến cục bộ đầu tiên: `@32 0` đọc tham số thứ nhất. Biến khai bằng `@0:2` nối tiếp sau.
- `@0:1 ten …` tự xuất hàm ra ngoài với tên đó. Tên có `-` đứng đầu (`-ten`) thì không xuất nhưng vẫn gọi được bằng tên. Chỉ một dấu `-` là hàm không tên.
- Dạng cũ của repo neutral-language vẫn dùng được: `@0:1 cong 2` = 2 tham số i32, trả 1 i32; `@0:2 3` = 3 biến i32. Quy tắc: đúng một số nhỏ hơn 64 và không có `:` là dạng cũ.
- Chỉ số hàm: hàm nhập (`@0:3`) chiếm các số đầu, rồi tới các hàm theo thứ tự trong tệp.

## Toán hạng của lệnh

| Lệnh | Toán hạng | Ví dụ |
|---|---|---|
| `@2` `@3` `@4` | kiểu khối, bỏ trống = 64; hoặc chữ ký khi khối nhận hay trả nhiều giá trị | `@4 127`, `@4.127`, `@2 127 127 : 127 127` |
| `@12` `@13` | chỉ số nhãn, 0 là khối trong cùng | `@13 1` |
| `@14` | các nhãn, số cuối là nhãn mặc định | `@14 0 1 2 3` |
| `@16` | chỉ số hoặc tên hàm | `@16 in` |
| `@17` | chữ ký, giống `@0:1` nhưng không tên; thêm `: bảng` nếu không phải bảng 0 | `@17 127 : 127`, `@17 127 : 127 : 1` |
| `@28` | đúng một kiểu (select có kiểu; bắt buộc khi chọn giữa tham chiếu) | `@28 111` |
| `@32` `@33` `@34` | chỉ số biến cục bộ | `@33 1` |
| `@35` `@36` | chỉ số hoặc tên biến toàn cục | `@35 dem` |
| `@37` `@38` | chỉ số bảng | `@38 0` |
| `@40` … `@62` | căn lề rồi độ lệch; bỏ trống = căn lề tự nhiên, độ lệch 0 | `@40 2 8` |
| `@63` `@64` | không có (byte 0 tự thêm) | `@64` |
| `@65` `@66` | số nguyên, thập phân hoặc `0x…`; viết dạng có dấu hay không dấu đều được | `@65 -1`, `@66 0xFFFFFFFFFFFFFFFF` |
| `@67` `@68` | số thực thập phân, hoặc `0x…` là mẫu bit thô (để viết NaN, vô cực, -0 chính xác) | `@68 2.5`, `@67 0x7FC00000` |

| `@208` | kiểu tham chiếu (112 hoặc 111) | `@208 111` |
| `@210` | chỉ số hoặc tên hàm; hàm phải được khai báo (xem dưới) | `@210 nhan_doi` |
| `@252:8` | đoạn dữ liệu (byte 0 tự thêm) | `@252:8 0` |
| `@252:9` | đoạn dữ liệu | `@252:9 0` |
| `@252:10` `@252:11` | không có (byte 0 tự thêm) | `@252:10` |
| `@252:12` | đoạn phần tử, rồi bảng (đúng thứ tự byte) | `@252:12 0 1` |
| `@252:13` | đoạn phần tử | `@252:13 0` |
| `@252:14` | bảng đích, rồi bảng nguồn | `@252:14 1 0` |
| `@252:15` `@252:16` `@252:17` | bảng | `@252:16 0` |

Mọi lệnh khác không có toán hạng.

Khi `@2` `@3` `@4` có dấu `:`, trình ghép thêm chữ ký vào phần kiểu và ghi chỉ số kiểu (số có dấu, LEB128) vào sau byte khối. Một số đơn lẻ vẫn là kiểu một byte như cũ.

`@210` (ref.func) chỉ dùng được với hàm đã được nhắc tới ngoài thân hàm: hàm có tên tự xuất, hàm trong một đoạn phần tử, trong `@0:7`, hay trong giá trị đầu của biến toàn cục. Với hàm `-ten` không xuất, thêm dòng `@0:9:3 ten`. Đây là quy định của WebAssembly; trình ghép báo lỗi sớm thay vì để máy từ chối.

## Chỉ thị khác

| Chỉ thị | Viết | Ghi chú |
|---|---|---|
| `@0:3` | `@0:3 tên mô-đun trường tham-số… : kết-quả…` | Nhập hàm. Phải đứng trước mọi `@0:1`. Mô-đun `wasi_snapshot_preview1` được kiểm tên và chữ ký theo đặc tả WASI, xem `docs/WASI.md` |
| `@0:4` | `@0:4 tối-thiểu [tối-đa\|-] [kiểu]` | Bảng; kiểu 112 (mặc định) hoặc 111; `-` = không giới hạn tối đa. Khai nhiều lần thì có nhiều bảng, chỉ số theo thứ tự |
| `@0:5` | `@0:5 tối-thiểu [tối-đa]` | Bộ nhớ, đơn vị trang 64 KiB (một bộ nhớ) |
| `@0:6` | `@0:6 kiểu đổi-được giá-trị-đầu [tên]` | Biến toàn cục; đổi-được là 0 hoặc 1. Giá trị đầu là số, `@208.kiểu` (rỗng) hoặc `@210.hàm` |
| `@0:7` | `@0:7 loại chỉ-số-hoặc-tên [tên-xuất]` | Xuất thêm: 0 hàm, 1 bảng, 2 bộ nhớ, 3 biến toàn cục |
| `@0:8` | `@0:8 hàm` | Hàm khởi động |
| `@0:9` | `@0:9 độ-lệch hàm…` | Đặt hàm vào bảng 0 từ ô độ-lệch |
| `@0:9:f` | xem bảng dưới | Đoạn phần tử dạng f (0 tới 7) |
| `@0:11` | `@0:11 độ-lệch byte-hoặc-"chuỗi"…` | Dữ liệu ban đầu; chuỗi ghi bằng UTF-8, có `\n \t \0 \\ \" \xHH` |
| `@0:11:1` | `@0:11:1 byte…` | Đoạn dữ liệu bị động: chỉ vào bộ nhớ khi chạy `@252:8` |
| `@0:11:2` | `@0:11:2 bộ-nhớ độ-lệch byte…` | Ghi rõ bộ nhớ (hiện chỉ có bộ nhớ 0) |
| `@0:12` | `@0:12` | Buộc ghi phần đếm dữ liệu. Trình ghép tự thêm khi dùng `@252:8` hoặc `@252:9`, nên thường không cần viết |

Số `k` của chỉ thị trùng số phần (section) tương ứng trong `.wasm` khi có thể (4 bảng, 5 bộ nhớ, 6 biến toàn cục, 8 khởi động, 9 phần tử, 11 dữ liệu, 12 đếm dữ liệu). Riêng `@0:1`, `@0:2` giữ theo repo cũ.

### Dạng đoạn `@0:9:f` và `@0:11:f`

Số f chính là cờ dạng đoạn mà `.wasm` ghi ở đầu mỗi đoạn, nên mỗi dạng chỉ có một cách viết và tách ngược ra đúng dạng đó.

| Viết | Nghĩa |
|---|---|
| `@0:9 độ-lệch hàm…` | dạng 0: vào bảng 0 khi nạp |
| `@0:9:1 hàm…` | bị động: chỉ vào bảng khi chạy `@252:12` |
| `@0:9:2 bảng độ-lệch hàm…` | vào bảng chỉ định khi nạp |
| `@0:9:3 hàm…` | khai báo: chỉ để `@210` dùng được, không vào bảng nào |
| `@0:9:4 độ-lệch biểu-thức…` | như dạng 0, mỗi phần tử là biểu thức |
| `@0:9:5 kiểu biểu-thức…` | như dạng 1, phần tử là biểu thức |
| `@0:9:6 bảng độ-lệch kiểu biểu-thức…` | như dạng 2, phần tử là biểu thức |
| `@0:9:7 kiểu biểu-thức…` | như dạng 3, phần tử là biểu thức |

Biểu thức là `@210.hàm` hoặc `@208.112` (ô rỗng). Byte loại phần tử (0x00) của dạng 1 tới 3 do trình ghép tự viết.

Dạng đoạn dùng dấu hai chấm thứ hai chứ không viết dính `@0:9.1`. Lý do: viết dính `@N.a` luôn có nghĩa là `@N a`, nên `@0:9.1` mà được chấp nhận thì phải hiểu là `@0:9 1` (dạng 0, độ lệch 1), khác hẳn dạng 1. Để khỏi lẫn, chỉ thị không được viết dính: trình ghép báo lỗi `@0:9.1` và chỉ cách viết đúng. Gói tên cũng giữ dấu hai chấm nguyên vẹn khi đổi qua lại.

## Trình ghép kiểm tra gì

- Mã lệnh có trong bảng, đúng số toán hạng, số trong khoảng cho phép, kiểu hợp lệ.
- Khối mở và đóng cân nhau, mỗi hàm đóng đủ `@11`.
- Tên không trùng, tên được gọi phải tồn tại.
- Chỉ số đoạn phần tử, đoạn dữ liệu, bảng nằm trong khoảng đã khai; hàm dùng với `@210` đã được khai báo; kiểu tham chiếu đúng chỗ (ví dụ biến toàn cục kiểu 111 không nhận số).
- Lệnh `node lenh.js ghep` còn hỏi WebAssembly của máy xem tệp có hợp lệ không (đúng kiểu trên ngăn xếp).
