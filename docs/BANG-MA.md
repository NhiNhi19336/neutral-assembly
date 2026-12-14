# Bảng mã @

Sinh tự động bằng `npm run bang-ma` từ `src/bang-ma.js` (số và chữ ký) và `giai-thich/vi.json` (cột Nghĩa). Đừng sửa tay tệp này.

Có 437 mã lệnh: trọn tập lệnh của WebAssembly 2.0 (172 lệnh của 1.0, 29 lệnh thêm ở 2.0, 236 lệnh SIMD). Mỗi `@N` là byte opcode N viết ở hệ thập phân.
Lệnh có tiền tố viết `@252:k` hoặc `@253:k`: byte tiền tố (0xFC hoặc 0xFD) rồi số k mã hóa LEB128 không dấu. Với k dưới 128 đó là một byte; từ 128 trở lên là hai byte, ví dụ `@253:128` là `FD 80 01`. Cột Hex ghi đúng các byte thật.
Cột *tên tham chiếu* là tên trong đặc tả WebAssembly, để đối chiếu; nó cũng chỉ là một gói hiển thị như mọi gói khác.

Kiểu viết bằng số: `127` i32, `126` i64, `125` f32, `124` f64, `123` v128, `112` funcref, `111` externref, `64` khối rỗng.

## Chỉ thị khai báo `@0:k` (không sinh ra lệnh máy)

| Chỉ thị | Viết | Ý nghĩa |
|---|---|---|
| `@0:1` | `@0:1 tên tham-số… : kết-quả…` | Khai báo hàm. Tên có `-` đứng đầu thì không xuất ra ngoài. Dạng cũ `@0:1 tên n` = n tham số i32, trả 1 i32 |
| `@0:2` | `@0:2 kiểu…` | Biến cục bộ, ngay sau `@0:1`. Dạng cũ `@0:2 n` = n biến i32 |
| `@0:3` | `@0:3 tên mô-đun trường tham-số… : kết-quả…` | Nhập hàm từ môi trường (cổng gọi ra ngoài) |
| `@0:4` | `@0:4 tối-thiểu [tối-đa\|-] [kiểu]` | Bảng; kiểu 112 (mặc định) hoặc 111; khai nhiều lần = nhiều bảng |
| `@0:5` | `@0:5 tối-thiểu [tối-đa]` | Bộ nhớ tuyến tính, đơn vị trang 64 KiB |
| `@0:6` | `@0:6 kiểu đổi-được giá-trị-đầu [tên]` | Biến toàn cục |
| `@0:7` | `@0:7 loại chỉ-số-hoặc-tên [tên-xuất]` | Xuất thêm: loại 0 hàm, 1 bảng, 2 bộ nhớ, 3 biến toàn cục |
| `@0:8` | `@0:8 hàm` | Hàm tự chạy khi nạp mô-đun |
| `@0:9` | `@0:9 độ-lệch hàm…` | Đoạn phần tử dạng 0: đặt hàm vào bảng 0 khi nạp |
| `@0:9:1` | `@0:9:1 hàm…` | Đoạn phần tử bị động (dùng với `@252:12`) |
| `@0:9:2` | `@0:9:2 bảng độ-lệch hàm…` | Đặt hàm vào bảng chỉ định |
| `@0:9:3` | `@0:9:3 hàm…` | Khai báo hàm cho `@210` (ref.func), không đặt vào bảng |
| `@0:9:4` | `@0:9:4 độ-lệch biểu-thức…` | Như dạng 0, mỗi phần tử là `@210.hàm` hoặc `@208.112` |
| `@0:9:5` | `@0:9:5 kiểu biểu-thức…` | Bị động, phần tử là biểu thức |
| `@0:9:6` | `@0:9:6 bảng độ-lệch kiểu biểu-thức…` | Bảng chỉ định, phần tử là biểu thức |
| `@0:9:7` | `@0:9:7 kiểu biểu-thức…` | Khai báo, phần tử là biểu thức |
| `@0:11` | `@0:11 độ-lệch byte-hoặc-"chuỗi"…` | Đoạn dữ liệu dạng 0: ghi vào bộ nhớ khi nạp |
| `@0:11:1` | `@0:11:1 byte-hoặc-"chuỗi"…` | Đoạn dữ liệu bị động (dùng với `@252:8`) |
| `@0:11:2` | `@0:11:2 bộ-nhớ độ-lệch byte…` | Ghi vào bộ nhớ chỉ định (hiện chỉ có bộ nhớ 0) |
| `@0:12` | `@0:12` | Buộc ghi phần đếm dữ liệu (tự thêm khi dùng `@252:8` hoặc `@252:9`) |

Số sau dấu hai chấm thứ hai của `@0:9:f` và `@0:11:f` chính là cờ dạng đoạn trong mã nhị phân.

## Điều khiển

| @ | Hex | Tên tham chiếu | Toán hạng | Ngăn xếp | Nghĩa |
|---|---|---|---|---|---|
| `@0` | 0x00 | `unreachable` |  |  | dừng ngay, báo lỗi (bẫy) |
| `@1` | 0x01 | `nop` |  |  | không làm gì |
| `@2` | 0x02 | `block` | kiểu khối: một số (64, 127, 126, 125, 124, 112, 111) hoặc chữ ký tham số… : kết quả… |  | mở khối; nhảy tới nhãn của khối = ra khỏi khối |
| `@3` | 0x03 | `loop` | kiểu khối: một số (64, 127, 126, 125, 124, 112, 111) hoặc chữ ký tham số… : kết quả… |  | mở vòng lặp; nhảy tới nhãn của vòng = quay lại đầu vòng |
| `@4` | 0x04 | `if` | kiểu khối: một số (64, 127, 126, 125, 124, 112, 111) hoặc chữ ký tham số… : kết quả… |  | lấy số trên đỉnh: khác 0 thì chạy nhánh đầu |
| `@5` | 0x05 | `else` |  |  | bắt đầu nhánh còn lại của @4 |
| `@11` | 0x0B | `end` |  |  | đóng khối, vòng, nhánh hoặc thân hàm |
| `@12` | 0x0C | `br` | nhãn |  | nhảy tới nhãn thứ n tính từ khối trong cùng |
| `@13` | 0x0D | `br_if` | nhãn |  | lấy số trên đỉnh: khác 0 thì nhảy tới nhãn n |
| `@14` | 0x0E | `br_table` | nhãn… nhãn-mặc-định |  | nhảy theo bảng: chỉ số trên đỉnh chọn nhãn, ngoài bảng thì dùng nhãn mặc định |
| `@15` | 0x0F | `return` |  |  | trả về từ hàm |
| `@16` | 0x10 | `call` | hàm (số hoặc tên) |  | gọi hàm theo chỉ số |
| `@17` | 0x11 | `call_indirect` | chữ ký: tham số… : kết quả… [: bảng] |  | gọi hàm qua bảng, kiểm tra chữ ký lúc chạy |

## Tham số

| @ | Hex | Tên tham chiếu | Toán hạng | Ngăn xếp | Nghĩa |
|---|---|---|---|---|---|
| `@26` | 0x1A | `drop` |  |  | bỏ giá trị trên đỉnh |
| `@27` | 0x1B | `select` |  |  | lấy điều kiện trên đỉnh: khác 0 chọn giá trị thứ nhất, bằng 0 chọn giá trị thứ hai |
| `@28` | 0x1C | `select` | kiểu (đúng một) |  | lấy điều kiện trên đỉnh: khác 0 chọn giá trị thứ nhất, bằng 0 chọn giá trị thứ hai (ghi rõ kiểu, bắt buộc với kiểu tham chiếu) |

## Biến

| @ | Hex | Tên tham chiếu | Toán hạng | Ngăn xếp | Nghĩa |
|---|---|---|---|---|---|
| `@32` | 0x20 | `local.get` | biến cục bộ |  | đọc biến cục bộ (tham số là các biến đầu tiên) |
| `@33` | 0x21 | `local.set` | biến cục bộ |  | ghi đỉnh vào biến cục bộ |
| `@34` | 0x22 | `local.tee` | biến cục bộ |  | ghi đỉnh vào biến cục bộ và giữ lại trên ngăn xếp |
| `@35` | 0x23 | `global.get` | biến toàn cục (số hoặc tên) |  | đọc biến toàn cục |
| `@36` | 0x24 | `global.set` | biến toàn cục (số hoặc tên) |  | ghi đỉnh vào biến toàn cục (biến phải cho phép đổi) |

## Bảng

| @ | Hex | Tên tham chiếu | Toán hạng | Ngăn xếp | Nghĩa |
|---|---|---|---|---|---|
| `@37` | 0x25 | `table.get` | bảng |  | đọc ô của bảng |
| `@38` | 0x26 | `table.set` | bảng |  | ghi tham chiếu vào ô của bảng |

## Bộ nhớ

| @ | Hex | Tên tham chiếu | Toán hạng | Ngăn xếp | Nghĩa |
|---|---|---|---|---|---|
| `@40` | 0x28 | `i32.load` | căn lề, độ lệch (có thể bỏ) | [i32] → [i32] | đọc 4 byte từ bộ nhớ thành i32 (căn lề tự nhiên 2) |
| `@41` | 0x29 | `i64.load` | căn lề, độ lệch (có thể bỏ) | [i32] → [i64] | đọc 8 byte từ bộ nhớ thành i64 (căn lề tự nhiên 3) |
| `@42` | 0x2A | `f32.load` | căn lề, độ lệch (có thể bỏ) | [i32] → [f32] | đọc 4 byte từ bộ nhớ thành f32 (căn lề tự nhiên 2) |
| `@43` | 0x2B | `f64.load` | căn lề, độ lệch (có thể bỏ) | [i32] → [f64] | đọc 8 byte từ bộ nhớ thành f64 (căn lề tự nhiên 3) |
| `@44` | 0x2C | `i32.load8_s` | căn lề, độ lệch (có thể bỏ) | [i32] → [i32] | đọc 1 byte từ bộ nhớ thành i32 (giữ dấu) (căn lề tự nhiên 0) |
| `@45` | 0x2D | `i32.load8_u` | căn lề, độ lệch (có thể bỏ) | [i32] → [i32] | đọc 1 byte từ bộ nhớ thành i32 (điền 0) (căn lề tự nhiên 0) |
| `@46` | 0x2E | `i32.load16_s` | căn lề, độ lệch (có thể bỏ) | [i32] → [i32] | đọc 2 byte từ bộ nhớ thành i32 (giữ dấu) (căn lề tự nhiên 1) |
| `@47` | 0x2F | `i32.load16_u` | căn lề, độ lệch (có thể bỏ) | [i32] → [i32] | đọc 2 byte từ bộ nhớ thành i32 (điền 0) (căn lề tự nhiên 1) |
| `@48` | 0x30 | `i64.load8_s` | căn lề, độ lệch (có thể bỏ) | [i32] → [i64] | đọc 1 byte từ bộ nhớ thành i64 (giữ dấu) (căn lề tự nhiên 0) |
| `@49` | 0x31 | `i64.load8_u` | căn lề, độ lệch (có thể bỏ) | [i32] → [i64] | đọc 1 byte từ bộ nhớ thành i64 (điền 0) (căn lề tự nhiên 0) |
| `@50` | 0x32 | `i64.load16_s` | căn lề, độ lệch (có thể bỏ) | [i32] → [i64] | đọc 2 byte từ bộ nhớ thành i64 (giữ dấu) (căn lề tự nhiên 1) |
| `@51` | 0x33 | `i64.load16_u` | căn lề, độ lệch (có thể bỏ) | [i32] → [i64] | đọc 2 byte từ bộ nhớ thành i64 (điền 0) (căn lề tự nhiên 1) |
| `@52` | 0x34 | `i64.load32_s` | căn lề, độ lệch (có thể bỏ) | [i32] → [i64] | đọc 4 byte từ bộ nhớ thành i64 (giữ dấu) (căn lề tự nhiên 2) |
| `@53` | 0x35 | `i64.load32_u` | căn lề, độ lệch (có thể bỏ) | [i32] → [i64] | đọc 4 byte từ bộ nhớ thành i64 (điền 0) (căn lề tự nhiên 2) |
| `@54` | 0x36 | `i32.store` | căn lề, độ lệch (có thể bỏ) | [i32 i32] → [] | ghi 4 byte thấp của i32 vào bộ nhớ (căn lề tự nhiên 2) |
| `@55` | 0x37 | `i64.store` | căn lề, độ lệch (có thể bỏ) | [i32 i64] → [] | ghi 8 byte thấp của i64 vào bộ nhớ (căn lề tự nhiên 3) |
| `@56` | 0x38 | `f32.store` | căn lề, độ lệch (có thể bỏ) | [i32 f32] → [] | ghi 4 byte thấp của f32 vào bộ nhớ (căn lề tự nhiên 2) |
| `@57` | 0x39 | `f64.store` | căn lề, độ lệch (có thể bỏ) | [i32 f64] → [] | ghi 8 byte thấp của f64 vào bộ nhớ (căn lề tự nhiên 3) |
| `@58` | 0x3A | `i32.store8` | căn lề, độ lệch (có thể bỏ) | [i32 i32] → [] | ghi 1 byte thấp của i32 vào bộ nhớ (căn lề tự nhiên 0) |
| `@59` | 0x3B | `i32.store16` | căn lề, độ lệch (có thể bỏ) | [i32 i32] → [] | ghi 2 byte thấp của i32 vào bộ nhớ (căn lề tự nhiên 1) |
| `@60` | 0x3C | `i64.store8` | căn lề, độ lệch (có thể bỏ) | [i32 i64] → [] | ghi 1 byte thấp của i64 vào bộ nhớ (căn lề tự nhiên 0) |
| `@61` | 0x3D | `i64.store16` | căn lề, độ lệch (có thể bỏ) | [i32 i64] → [] | ghi 2 byte thấp của i64 vào bộ nhớ (căn lề tự nhiên 1) |
| `@62` | 0x3E | `i64.store32` | căn lề, độ lệch (có thể bỏ) | [i32 i64] → [] | ghi 4 byte thấp của i64 vào bộ nhớ (căn lề tự nhiên 2) |
| `@63` | 0x3F | `memory.size` | (byte 0 tự thêm) | [] → [i32] | số trang bộ nhớ hiện có (1 trang = 65536 byte) |
| `@64` | 0x40 | `memory.grow` | (byte 0 tự thêm) | [i32] → [i32] | nới bộ nhớ thêm n trang, trả số trang cũ hoặc -1 |

## Hằng số

| @ | Hex | Tên tham chiếu | Toán hạng | Ngăn xếp | Nghĩa |
|---|---|---|---|---|---|
| `@65` | 0x41 | `i32.const` | số nguyên 32-bit | [] → [i32] | nạp hằng số i32 |
| `@66` | 0x42 | `i64.const` | số nguyên 64-bit | [] → [i64] | nạp hằng số i64 |
| `@67` | 0x43 | `f32.const` | số thực hoặc 0x mẫu bit | [] → [f32] | nạp hằng số f32 |
| `@68` | 0x44 | `f64.const` | số thực hoặc 0x mẫu bit | [] → [f64] | nạp hằng số f64 |

## So sánh

| @ | Hex | Tên tham chiếu | Toán hạng | Ngăn xếp | Nghĩa |
|---|---|---|---|---|---|
| `@69` | 0x45 | `i32.eqz` |  | [i32] → [i32] | bằng 0 thì ra 1, khác thì ra 0 |
| `@70` | 0x46 | `i32.eq` |  | [i32 i32] → [i32] | so sánh bằng nhau: đúng ra 1, sai ra 0 |
| `@71` | 0x47 | `i32.ne` |  | [i32 i32] → [i32] | so sánh khác nhau: đúng ra 1, sai ra 0 |
| `@72` | 0x48 | `i32.lt_s` |  | [i32 i32] → [i32] | so sánh nhỏ hơn (có dấu): đúng ra 1, sai ra 0 |
| `@73` | 0x49 | `i32.lt_u` |  | [i32 i32] → [i32] | so sánh nhỏ hơn (không dấu): đúng ra 1, sai ra 0 |
| `@74` | 0x4A | `i32.gt_s` |  | [i32 i32] → [i32] | so sánh lớn hơn (có dấu): đúng ra 1, sai ra 0 |
| `@75` | 0x4B | `i32.gt_u` |  | [i32 i32] → [i32] | so sánh lớn hơn (không dấu): đúng ra 1, sai ra 0 |
| `@76` | 0x4C | `i32.le_s` |  | [i32 i32] → [i32] | so sánh nhỏ hơn hoặc bằng (có dấu): đúng ra 1, sai ra 0 |
| `@77` | 0x4D | `i32.le_u` |  | [i32 i32] → [i32] | so sánh nhỏ hơn hoặc bằng (không dấu): đúng ra 1, sai ra 0 |
| `@78` | 0x4E | `i32.ge_s` |  | [i32 i32] → [i32] | so sánh lớn hơn hoặc bằng (có dấu): đúng ra 1, sai ra 0 |
| `@79` | 0x4F | `i32.ge_u` |  | [i32 i32] → [i32] | so sánh lớn hơn hoặc bằng (không dấu): đúng ra 1, sai ra 0 |
| `@80` | 0x50 | `i64.eqz` |  | [i64] → [i32] | bằng 0 thì ra 1, khác thì ra 0 |
| `@81` | 0x51 | `i64.eq` |  | [i64 i64] → [i32] | so sánh bằng nhau: đúng ra 1, sai ra 0 |
| `@82` | 0x52 | `i64.ne` |  | [i64 i64] → [i32] | so sánh khác nhau: đúng ra 1, sai ra 0 |
| `@83` | 0x53 | `i64.lt_s` |  | [i64 i64] → [i32] | so sánh nhỏ hơn (có dấu): đúng ra 1, sai ra 0 |
| `@84` | 0x54 | `i64.lt_u` |  | [i64 i64] → [i32] | so sánh nhỏ hơn (không dấu): đúng ra 1, sai ra 0 |
| `@85` | 0x55 | `i64.gt_s` |  | [i64 i64] → [i32] | so sánh lớn hơn (có dấu): đúng ra 1, sai ra 0 |
| `@86` | 0x56 | `i64.gt_u` |  | [i64 i64] → [i32] | so sánh lớn hơn (không dấu): đúng ra 1, sai ra 0 |
| `@87` | 0x57 | `i64.le_s` |  | [i64 i64] → [i32] | so sánh nhỏ hơn hoặc bằng (có dấu): đúng ra 1, sai ra 0 |
| `@88` | 0x58 | `i64.le_u` |  | [i64 i64] → [i32] | so sánh nhỏ hơn hoặc bằng (không dấu): đúng ra 1, sai ra 0 |
| `@89` | 0x59 | `i64.ge_s` |  | [i64 i64] → [i32] | so sánh lớn hơn hoặc bằng (có dấu): đúng ra 1, sai ra 0 |
| `@90` | 0x5A | `i64.ge_u` |  | [i64 i64] → [i32] | so sánh lớn hơn hoặc bằng (không dấu): đúng ra 1, sai ra 0 |
| `@91` | 0x5B | `f32.eq` |  | [f32 f32] → [i32] | so sánh bằng nhau: đúng ra 1, sai ra 0 |
| `@92` | 0x5C | `f32.ne` |  | [f32 f32] → [i32] | so sánh khác nhau: đúng ra 1, sai ra 0 |
| `@93` | 0x5D | `f32.lt` |  | [f32 f32] → [i32] | so sánh nhỏ hơn: đúng ra 1, sai ra 0 |
| `@94` | 0x5E | `f32.gt` |  | [f32 f32] → [i32] | so sánh lớn hơn: đúng ra 1, sai ra 0 |
| `@95` | 0x5F | `f32.le` |  | [f32 f32] → [i32] | so sánh nhỏ hơn hoặc bằng: đúng ra 1, sai ra 0 |
| `@96` | 0x60 | `f32.ge` |  | [f32 f32] → [i32] | so sánh lớn hơn hoặc bằng: đúng ra 1, sai ra 0 |
| `@97` | 0x61 | `f64.eq` |  | [f64 f64] → [i32] | so sánh bằng nhau: đúng ra 1, sai ra 0 |
| `@98` | 0x62 | `f64.ne` |  | [f64 f64] → [i32] | so sánh khác nhau: đúng ra 1, sai ra 0 |
| `@99` | 0x63 | `f64.lt` |  | [f64 f64] → [i32] | so sánh nhỏ hơn: đúng ra 1, sai ra 0 |
| `@100` | 0x64 | `f64.gt` |  | [f64 f64] → [i32] | so sánh lớn hơn: đúng ra 1, sai ra 0 |
| `@101` | 0x65 | `f64.le` |  | [f64 f64] → [i32] | so sánh nhỏ hơn hoặc bằng: đúng ra 1, sai ra 0 |
| `@102` | 0x66 | `f64.ge` |  | [f64 f64] → [i32] | so sánh lớn hơn hoặc bằng: đúng ra 1, sai ra 0 |

## Số học số nguyên

| @ | Hex | Tên tham chiếu | Toán hạng | Ngăn xếp | Nghĩa |
|---|---|---|---|---|---|
| `@103` | 0x67 | `i32.clz` |  | [i32] → [i32] | đếm số bit 0 đầu |
| `@104` | 0x68 | `i32.ctz` |  | [i32] → [i32] | đếm số bit 0 cuối |
| `@105` | 0x69 | `i32.popcnt` |  | [i32] → [i32] | đếm số bit 1 |
| `@106` | 0x6A | `i32.add` |  | [i32 i32] → [i32] | cộng |
| `@107` | 0x6B | `i32.sub` |  | [i32 i32] → [i32] | trừ |
| `@108` | 0x6C | `i32.mul` |  | [i32 i32] → [i32] | nhân |
| `@109` | 0x6D | `i32.div_s` |  | [i32 i32] → [i32] | chia (có dấu) |
| `@110` | 0x6E | `i32.div_u` |  | [i32 i32] → [i32] | chia (không dấu) |
| `@111` | 0x6F | `i32.rem_s` |  | [i32 i32] → [i32] | lấy dư (có dấu) |
| `@112` | 0x70 | `i32.rem_u` |  | [i32 i32] → [i32] | lấy dư (không dấu) |
| `@113` | 0x71 | `i32.and` |  | [i32 i32] → [i32] | VÀ từng bit |
| `@114` | 0x72 | `i32.or` |  | [i32 i32] → [i32] | HOẶC từng bit |
| `@115` | 0x73 | `i32.xor` |  | [i32 i32] → [i32] | HOẶC LOẠI TRỪ từng bit |
| `@116` | 0x74 | `i32.shl` |  | [i32 i32] → [i32] | dịch bit sang trái |
| `@117` | 0x75 | `i32.shr_s` |  | [i32 i32] → [i32] | dịch bit sang phải (giữ dấu) |
| `@118` | 0x76 | `i32.shr_u` |  | [i32 i32] → [i32] | dịch bit sang phải (điền 0) |
| `@119` | 0x77 | `i32.rotl` |  | [i32 i32] → [i32] | xoay bit sang trái |
| `@120` | 0x78 | `i32.rotr` |  | [i32 i32] → [i32] | xoay bit sang phải |
| `@121` | 0x79 | `i64.clz` |  | [i64] → [i64] | đếm số bit 0 đầu |
| `@122` | 0x7A | `i64.ctz` |  | [i64] → [i64] | đếm số bit 0 cuối |
| `@123` | 0x7B | `i64.popcnt` |  | [i64] → [i64] | đếm số bit 1 |
| `@124` | 0x7C | `i64.add` |  | [i64 i64] → [i64] | cộng |
| `@125` | 0x7D | `i64.sub` |  | [i64 i64] → [i64] | trừ |
| `@126` | 0x7E | `i64.mul` |  | [i64 i64] → [i64] | nhân |
| `@127` | 0x7F | `i64.div_s` |  | [i64 i64] → [i64] | chia (có dấu) |
| `@128` | 0x80 | `i64.div_u` |  | [i64 i64] → [i64] | chia (không dấu) |
| `@129` | 0x81 | `i64.rem_s` |  | [i64 i64] → [i64] | lấy dư (có dấu) |
| `@130` | 0x82 | `i64.rem_u` |  | [i64 i64] → [i64] | lấy dư (không dấu) |
| `@131` | 0x83 | `i64.and` |  | [i64 i64] → [i64] | VÀ từng bit |
| `@132` | 0x84 | `i64.or` |  | [i64 i64] → [i64] | HOẶC từng bit |
| `@133` | 0x85 | `i64.xor` |  | [i64 i64] → [i64] | HOẶC LOẠI TRỪ từng bit |
| `@134` | 0x86 | `i64.shl` |  | [i64 i64] → [i64] | dịch bit sang trái |
| `@135` | 0x87 | `i64.shr_s` |  | [i64 i64] → [i64] | dịch bit sang phải (giữ dấu) |
| `@136` | 0x88 | `i64.shr_u` |  | [i64 i64] → [i64] | dịch bit sang phải (điền 0) |
| `@137` | 0x89 | `i64.rotl` |  | [i64 i64] → [i64] | xoay bit sang trái |
| `@138` | 0x8A | `i64.rotr` |  | [i64 i64] → [i64] | xoay bit sang phải |

## Số học số thực

| @ | Hex | Tên tham chiếu | Toán hạng | Ngăn xếp | Nghĩa |
|---|---|---|---|---|---|
| `@139` | 0x8B | `f32.abs` |  | [f32] → [f32] | giá trị tuyệt đối |
| `@140` | 0x8C | `f32.neg` |  | [f32] → [f32] | đổi dấu |
| `@141` | 0x8D | `f32.ceil` |  | [f32] → [f32] | làm tròn lên |
| `@142` | 0x8E | `f32.floor` |  | [f32] → [f32] | làm tròn xuống |
| `@143` | 0x8F | `f32.trunc` |  | [f32] → [f32] | bỏ phần thập phân |
| `@144` | 0x90 | `f32.nearest` |  | [f32] → [f32] | làm tròn tới số nguyên gần nhất (hòa về chẵn) |
| `@145` | 0x91 | `f32.sqrt` |  | [f32] → [f32] | căn bậc hai |
| `@146` | 0x92 | `f32.add` |  | [f32 f32] → [f32] | cộng |
| `@147` | 0x93 | `f32.sub` |  | [f32 f32] → [f32] | trừ |
| `@148` | 0x94 | `f32.mul` |  | [f32 f32] → [f32] | nhân |
| `@149` | 0x95 | `f32.div` |  | [f32 f32] → [f32] | chia |
| `@150` | 0x96 | `f32.min` |  | [f32 f32] → [f32] | số nhỏ hơn |
| `@151` | 0x97 | `f32.max` |  | [f32 f32] → [f32] | số lớn hơn |
| `@152` | 0x98 | `f32.copysign` |  | [f32 f32] → [f32] | lấy độ lớn của số thứ nhất, dấu của số thứ hai |
| `@153` | 0x99 | `f64.abs` |  | [f64] → [f64] | giá trị tuyệt đối |
| `@154` | 0x9A | `f64.neg` |  | [f64] → [f64] | đổi dấu |
| `@155` | 0x9B | `f64.ceil` |  | [f64] → [f64] | làm tròn lên |
| `@156` | 0x9C | `f64.floor` |  | [f64] → [f64] | làm tròn xuống |
| `@157` | 0x9D | `f64.trunc` |  | [f64] → [f64] | bỏ phần thập phân |
| `@158` | 0x9E | `f64.nearest` |  | [f64] → [f64] | làm tròn tới số nguyên gần nhất (hòa về chẵn) |
| `@159` | 0x9F | `f64.sqrt` |  | [f64] → [f64] | căn bậc hai |
| `@160` | 0xA0 | `f64.add` |  | [f64 f64] → [f64] | cộng |
| `@161` | 0xA1 | `f64.sub` |  | [f64 f64] → [f64] | trừ |
| `@162` | 0xA2 | `f64.mul` |  | [f64 f64] → [f64] | nhân |
| `@163` | 0xA3 | `f64.div` |  | [f64 f64] → [f64] | chia |
| `@164` | 0xA4 | `f64.min` |  | [f64 f64] → [f64] | số nhỏ hơn |
| `@165` | 0xA5 | `f64.max` |  | [f64 f64] → [f64] | số lớn hơn |
| `@166` | 0xA6 | `f64.copysign` |  | [f64 f64] → [f64] | lấy độ lớn của số thứ nhất, dấu của số thứ hai |

## Chuyển kiểu

| @ | Hex | Tên tham chiếu | Toán hạng | Ngăn xếp | Nghĩa |
|---|---|---|---|---|---|
| `@167` | 0xA7 | `i32.wrap_i64` |  | [i64] → [i32] | cắt số 64-bit lấy 32 bit thấp |
| `@168` | 0xA8 | `i32.trunc_f32_s` |  | [f32] → [i32] | cắt phần thập phân của f32 thành i32 (có dấu) |
| `@169` | 0xA9 | `i32.trunc_f32_u` |  | [f32] → [i32] | cắt phần thập phân của f32 thành i32 (không dấu) |
| `@170` | 0xAA | `i32.trunc_f64_s` |  | [f64] → [i32] | cắt phần thập phân của f64 thành i32 (có dấu) |
| `@171` | 0xAB | `i32.trunc_f64_u` |  | [f64] → [i32] | cắt phần thập phân của f64 thành i32 (không dấu) |
| `@172` | 0xAC | `i64.extend_i32_s` |  | [i32] → [i64] | nới số 32-bit thành 64-bit (giữ dấu) |
| `@173` | 0xAD | `i64.extend_i32_u` |  | [i32] → [i64] | nới số 32-bit thành 64-bit (điền 0) |
| `@174` | 0xAE | `i64.trunc_f32_s` |  | [f32] → [i64] | cắt phần thập phân của f32 thành i64 (có dấu) |
| `@175` | 0xAF | `i64.trunc_f32_u` |  | [f32] → [i64] | cắt phần thập phân của f32 thành i64 (không dấu) |
| `@176` | 0xB0 | `i64.trunc_f64_s` |  | [f64] → [i64] | cắt phần thập phân của f64 thành i64 (có dấu) |
| `@177` | 0xB1 | `i64.trunc_f64_u` |  | [f64] → [i64] | cắt phần thập phân của f64 thành i64 (không dấu) |
| `@178` | 0xB2 | `f32.convert_i32_s` |  | [i32] → [f32] | đổi i32 (có dấu) thành số thực f32 |
| `@179` | 0xB3 | `f32.convert_i32_u` |  | [i32] → [f32] | đổi i32 (không dấu) thành số thực f32 |
| `@180` | 0xB4 | `f32.convert_i64_s` |  | [i64] → [f32] | đổi i64 (có dấu) thành số thực f32 |
| `@181` | 0xB5 | `f32.convert_i64_u` |  | [i64] → [f32] | đổi i64 (không dấu) thành số thực f32 |
| `@182` | 0xB6 | `f32.demote_f64` |  | [f64] → [f32] | hạ số thực 64-bit xuống 32-bit |
| `@183` | 0xB7 | `f64.convert_i32_s` |  | [i32] → [f64] | đổi i32 (có dấu) thành số thực f64 |
| `@184` | 0xB8 | `f64.convert_i32_u` |  | [i32] → [f64] | đổi i32 (không dấu) thành số thực f64 |
| `@185` | 0xB9 | `f64.convert_i64_s` |  | [i64] → [f64] | đổi i64 (có dấu) thành số thực f64 |
| `@186` | 0xBA | `f64.convert_i64_u` |  | [i64] → [f64] | đổi i64 (không dấu) thành số thực f64 |
| `@187` | 0xBB | `f64.promote_f32` |  | [f32] → [f64] | nâng số thực 32-bit lên 64-bit |
| `@188` | 0xBC | `i32.reinterpret_f32` |  | [f32] → [i32] | giữ nguyên 32/64 bit, đọc lại f32 như i32 |
| `@189` | 0xBD | `i64.reinterpret_f64` |  | [f64] → [i64] | giữ nguyên 32/64 bit, đọc lại f64 như i64 |
| `@190` | 0xBE | `f32.reinterpret_i32` |  | [i32] → [f32] | giữ nguyên 32/64 bit, đọc lại i32 như f32 |
| `@191` | 0xBF | `f64.reinterpret_i64` |  | [i64] → [f64] | giữ nguyên 32/64 bit, đọc lại i64 như f64 |

## Mở rộng dấu (2.0)

| @ | Hex | Tên tham chiếu | Toán hạng | Ngăn xếp | Nghĩa |
|---|---|---|---|---|---|
| `@192` | 0xC0 | `i32.extend8_s` |  | [i32] → [i32] | lấy 8 bit thấp, nới dấu ra đủ 32 bit |
| `@193` | 0xC1 | `i32.extend16_s` |  | [i32] → [i32] | lấy 16 bit thấp, nới dấu ra đủ 32 bit |
| `@194` | 0xC2 | `i64.extend8_s` |  | [i64] → [i64] | lấy 8 bit thấp, nới dấu ra đủ 64 bit |
| `@195` | 0xC3 | `i64.extend16_s` |  | [i64] → [i64] | lấy 16 bit thấp, nới dấu ra đủ 64 bit |
| `@196` | 0xC4 | `i64.extend32_s` |  | [i64] → [i64] | lấy 32 bit thấp, nới dấu ra đủ 64 bit |

## Tham chiếu (2.0)

| @ | Hex | Tên tham chiếu | Toán hạng | Ngăn xếp | Nghĩa |
|---|---|---|---|---|---|
| `@208` | 0xD0 | `ref.null` | kiểu tham chiếu (112, 111) |  | nạp tham chiếu rỗng của kiểu đã cho |
| `@209` | 0xD1 | `ref.is_null` |  |  | tham chiếu rỗng thì ra 1, không thì ra 0 |
| `@210` | 0xD2 | `ref.func` | hàm (số hoặc tên) | [] → [funcref] | nạp tham chiếu tới hàm (hàm phải được khai báo ngoài thân hàm, ví dụ trong @0:9 hay được xuất) |

## Tiền tố 252: đổi kiểu bão hòa (2.0)

| @ | Hex | Tên tham chiếu | Toán hạng | Ngăn xếp | Nghĩa |
|---|---|---|---|---|---|
| `@252:0` | 0xFC 00 | `i32.trunc_sat_f32_s` |  | [f32] → [i32] | cắt phần thập phân của f32 thành i32 (có dấu); vượt khoảng thì lấy giá trị biên, NaN ra 0, không bẫy |
| `@252:1` | 0xFC 01 | `i32.trunc_sat_f32_u` |  | [f32] → [i32] | cắt phần thập phân của f32 thành i32 (không dấu); vượt khoảng thì lấy giá trị biên, NaN ra 0, không bẫy |
| `@252:2` | 0xFC 02 | `i32.trunc_sat_f64_s` |  | [f64] → [i32] | cắt phần thập phân của f64 thành i32 (có dấu); vượt khoảng thì lấy giá trị biên, NaN ra 0, không bẫy |
| `@252:3` | 0xFC 03 | `i32.trunc_sat_f64_u` |  | [f64] → [i32] | cắt phần thập phân của f64 thành i32 (không dấu); vượt khoảng thì lấy giá trị biên, NaN ra 0, không bẫy |
| `@252:4` | 0xFC 04 | `i64.trunc_sat_f32_s` |  | [f32] → [i64] | cắt phần thập phân của f32 thành i64 (có dấu); vượt khoảng thì lấy giá trị biên, NaN ra 0, không bẫy |
| `@252:5` | 0xFC 05 | `i64.trunc_sat_f32_u` |  | [f32] → [i64] | cắt phần thập phân của f32 thành i64 (không dấu); vượt khoảng thì lấy giá trị biên, NaN ra 0, không bẫy |
| `@252:6` | 0xFC 06 | `i64.trunc_sat_f64_s` |  | [f64] → [i64] | cắt phần thập phân của f64 thành i64 (có dấu); vượt khoảng thì lấy giá trị biên, NaN ra 0, không bẫy |
| `@252:7` | 0xFC 07 | `i64.trunc_sat_f64_u` |  | [f64] → [i64] | cắt phần thập phân của f64 thành i64 (không dấu); vượt khoảng thì lấy giá trị biên, NaN ra 0, không bẫy |

## Tiền tố 252: bộ nhớ khối (2.0)

| @ | Hex | Tên tham chiếu | Toán hạng | Ngăn xếp | Nghĩa |
|---|---|---|---|---|---|
| `@252:8` | 0xFC 08 | `memory.init` | đoạn dữ liệu (byte 0 tự thêm) | [i32 i32 i32] → [] | chép n byte từ một đoạn dữ liệu vào bộ nhớ |
| `@252:9` | 0xFC 09 | `data.drop` | đoạn dữ liệu | [] → [] | bỏ một đoạn dữ liệu, không dùng được nữa |
| `@252:10` | 0xFC 0A | `memory.copy` | (hai byte 0 tự thêm) | [i32 i32 i32] → [] | chép n byte trong bộ nhớ (cho phép chồng lấn) |
| `@252:11` | 0xFC 0B | `memory.fill` | (byte 0 tự thêm) | [i32 i32 i32] → [] | điền một byte vào n byte liên tiếp của bộ nhớ |

## Tiền tố 252: bảng (2.0)

| @ | Hex | Tên tham chiếu | Toán hạng | Ngăn xếp | Nghĩa |
|---|---|---|---|---|---|
| `@252:12` | 0xFC 0C | `table.init` | đoạn phần tử, bảng | [i32 i32 i32] → [] | chép n tham chiếu từ một đoạn phần tử vào bảng |
| `@252:13` | 0xFC 0D | `elem.drop` | đoạn phần tử | [] → [] | bỏ một đoạn phần tử, không dùng được nữa |
| `@252:14` | 0xFC 0E | `table.copy` | bảng đích, bảng nguồn | [i32 i32 i32] → [] | chép n ô từ bảng nguồn sang bảng đích (cho phép chồng lấn) |
| `@252:15` | 0xFC 0F | `table.grow` | bảng |  | nới bảng thêm n ô điền sẵn một tham chiếu, trả số ô cũ hoặc -1 |
| `@252:16` | 0xFC 10 | `table.size` | bảng | [] → [i32] | số ô hiện có của bảng |
| `@252:17` | 0xFC 11 | `table.fill` | bảng |  | điền một tham chiếu vào n ô liên tiếp của bảng |

## Tiền tố 253: SIMD, nạp và ghi v128

| @ | Hex | Tên tham chiếu | Toán hạng | Ngăn xếp | Nghĩa |
|---|---|---|---|---|---|
| `@253:0` | 0xFD 00 | `v128.load` | căn lề, độ lệch (có thể bỏ) | [i32] → [v128] | đọc 16 byte thành một vectơ (căn lề tự nhiên 4) |
| `@253:1` | 0xFD 01 | `v128.load8x8_s` | căn lề, độ lệch (có thể bỏ) | [i32] → [v128] | đọc 8 số 8-bit, nới giữ dấu thành 8 làn 16-bit (căn lề tự nhiên 3) |
| `@253:2` | 0xFD 02 | `v128.load8x8_u` | căn lề, độ lệch (có thể bỏ) | [i32] → [v128] | đọc 8 số 8-bit, nới điền 0 thành 8 làn 16-bit (căn lề tự nhiên 3) |
| `@253:3` | 0xFD 03 | `v128.load16x4_s` | căn lề, độ lệch (có thể bỏ) | [i32] → [v128] | đọc 4 số 16-bit, nới giữ dấu thành 4 làn 32-bit (căn lề tự nhiên 3) |
| `@253:4` | 0xFD 04 | `v128.load16x4_u` | căn lề, độ lệch (có thể bỏ) | [i32] → [v128] | đọc 4 số 16-bit, nới điền 0 thành 4 làn 32-bit (căn lề tự nhiên 3) |
| `@253:5` | 0xFD 05 | `v128.load32x2_s` | căn lề, độ lệch (có thể bỏ) | [i32] → [v128] | đọc 2 số 32-bit, nới giữ dấu thành 2 làn 64-bit (căn lề tự nhiên 3) |
| `@253:6` | 0xFD 06 | `v128.load32x2_u` | căn lề, độ lệch (có thể bỏ) | [i32] → [v128] | đọc 2 số 32-bit, nới điền 0 thành 2 làn 64-bit (căn lề tự nhiên 3) |
| `@253:7` | 0xFD 07 | `v128.load8_splat` | căn lề, độ lệch (có thể bỏ) | [i32] → [v128] | đọc 1 byte, chép ra mọi làn 8-bit (căn lề tự nhiên 0) |
| `@253:8` | 0xFD 08 | `v128.load16_splat` | căn lề, độ lệch (có thể bỏ) | [i32] → [v128] | đọc 2 byte, chép ra mọi làn 16-bit (căn lề tự nhiên 1) |
| `@253:9` | 0xFD 09 | `v128.load32_splat` | căn lề, độ lệch (có thể bỏ) | [i32] → [v128] | đọc 4 byte, chép ra mọi làn 32-bit (căn lề tự nhiên 2) |
| `@253:10` | 0xFD 0A | `v128.load64_splat` | căn lề, độ lệch (có thể bỏ) | [i32] → [v128] | đọc 8 byte, chép ra mọi làn 64-bit (căn lề tự nhiên 3) |
| `@253:11` | 0xFD 0B | `v128.store` | căn lề, độ lệch (có thể bỏ) | [i32 v128] → [] | ghi 16 byte của vectơ vào bộ nhớ (căn lề tự nhiên 4) |

## Tiền tố 253: SIMD, hằng 16 byte và xáo trộn

| @ | Hex | Tên tham chiếu | Toán hạng | Ngăn xếp | Nghĩa |
|---|---|---|---|---|---|
| `@253:12` | 0xFD 0C | `v128.const` | đúng 16 byte (-128..255) | [] → [v128] | nạp hằng vectơ: 16 byte, byte thấp trước |
| `@253:13` | 0xFD 0D | `i8x16.shuffle` | 16 chỉ số làn (0..31) | [v128 v128] → [v128] | chọn 16 byte từ hai vectơ theo 16 chỉ số cố định (0–31) |

## Tiền tố 253: SIMD, trộn byte và nhân bản

| @ | Hex | Tên tham chiếu | Toán hạng | Ngăn xếp | Nghĩa |
|---|---|---|---|---|---|
| `@253:14` | 0xFD 0E | `i8x16.swizzle` |  | [v128 v128] → [v128] | chọn byte theo chỉ số ở vectơ thứ hai; chỉ số từ 16 trở lên cho 0 |
| `@253:15` | 0xFD 0F | `i8x16.splat` |  | [i32] → [v128] | chép một số ra mọi làn (16 làn) |
| `@253:16` | 0xFD 10 | `i16x8.splat` |  | [i32] → [v128] | chép một số ra mọi làn (8 làn) |
| `@253:17` | 0xFD 11 | `i32x4.splat` |  | [i32] → [v128] | chép một số ra mọi làn (4 làn) |
| `@253:18` | 0xFD 12 | `i64x2.splat` |  | [i64] → [v128] | chép một số ra mọi làn (2 làn) |
| `@253:19` | 0xFD 13 | `f32x4.splat` |  | [f32] → [v128] | chép một số ra mọi làn (4 làn) |
| `@253:20` | 0xFD 14 | `f64x2.splat` |  | [f64] → [v128] | chép một số ra mọi làn (2 làn) |

## Tiền tố 253: SIMD, đọc và thay một làn

| @ | Hex | Tên tham chiếu | Toán hạng | Ngăn xếp | Nghĩa |
|---|---|---|---|---|---|
| `@253:21` | 0xFD 15 | `i8x16.extract_lane_s` | chỉ số làn | [v128] → [i32] | đọc một làn (giữ dấu) trong 16 làn |
| `@253:22` | 0xFD 16 | `i8x16.extract_lane_u` | chỉ số làn | [v128] → [i32] | đọc một làn (điền 0) trong 16 làn |
| `@253:23` | 0xFD 17 | `i8x16.replace_lane` | chỉ số làn | [v128 i32] → [v128] | thay một làn trong 16 làn |
| `@253:24` | 0xFD 18 | `i16x8.extract_lane_s` | chỉ số làn | [v128] → [i32] | đọc một làn (giữ dấu) trong 8 làn |
| `@253:25` | 0xFD 19 | `i16x8.extract_lane_u` | chỉ số làn | [v128] → [i32] | đọc một làn (điền 0) trong 8 làn |
| `@253:26` | 0xFD 1A | `i16x8.replace_lane` | chỉ số làn | [v128 i32] → [v128] | thay một làn trong 8 làn |
| `@253:27` | 0xFD 1B | `i32x4.extract_lane` | chỉ số làn | [v128] → [i32] | đọc một làn trong 4 làn |
| `@253:28` | 0xFD 1C | `i32x4.replace_lane` | chỉ số làn | [v128 i32] → [v128] | thay một làn trong 4 làn |
| `@253:29` | 0xFD 1D | `i64x2.extract_lane` | chỉ số làn | [v128] → [i64] | đọc một làn trong 2 làn |
| `@253:30` | 0xFD 1E | `i64x2.replace_lane` | chỉ số làn | [v128 i64] → [v128] | thay một làn trong 2 làn |
| `@253:31` | 0xFD 1F | `f32x4.extract_lane` | chỉ số làn | [v128] → [f32] | đọc một làn trong 4 làn |
| `@253:32` | 0xFD 20 | `f32x4.replace_lane` | chỉ số làn | [v128 f32] → [v128] | thay một làn trong 4 làn |
| `@253:33` | 0xFD 21 | `f64x2.extract_lane` | chỉ số làn | [v128] → [f64] | đọc một làn trong 2 làn |
| `@253:34` | 0xFD 22 | `f64x2.replace_lane` | chỉ số làn | [v128 f64] → [v128] | thay một làn trong 2 làn |

## Tiền tố 253: SIMD, so sánh từng làn

| @ | Hex | Tên tham chiếu | Toán hạng | Ngăn xếp | Nghĩa |
|---|---|---|---|---|---|
| `@253:35` | 0xFD 23 | `i8x16.eq` |  | [v128 v128] → [v128] | so sánh từng làn, bằng nhau: đúng thì làn toàn bit 1, sai thì 0 |
| `@253:36` | 0xFD 24 | `i8x16.ne` |  | [v128 v128] → [v128] | so sánh từng làn, khác nhau: đúng thì làn toàn bit 1, sai thì 0 |
| `@253:37` | 0xFD 25 | `i8x16.lt_s` |  | [v128 v128] → [v128] | so sánh từng làn, nhỏ hơn (có dấu): đúng thì làn toàn bit 1, sai thì 0 |
| `@253:38` | 0xFD 26 | `i8x16.lt_u` |  | [v128 v128] → [v128] | so sánh từng làn, nhỏ hơn (không dấu): đúng thì làn toàn bit 1, sai thì 0 |
| `@253:39` | 0xFD 27 | `i8x16.gt_s` |  | [v128 v128] → [v128] | so sánh từng làn, lớn hơn (có dấu): đúng thì làn toàn bit 1, sai thì 0 |
| `@253:40` | 0xFD 28 | `i8x16.gt_u` |  | [v128 v128] → [v128] | so sánh từng làn, lớn hơn (không dấu): đúng thì làn toàn bit 1, sai thì 0 |
| `@253:41` | 0xFD 29 | `i8x16.le_s` |  | [v128 v128] → [v128] | so sánh từng làn, nhỏ hơn hoặc bằng (có dấu): đúng thì làn toàn bit 1, sai thì 0 |
| `@253:42` | 0xFD 2A | `i8x16.le_u` |  | [v128 v128] → [v128] | so sánh từng làn, nhỏ hơn hoặc bằng (không dấu): đúng thì làn toàn bit 1, sai thì 0 |
| `@253:43` | 0xFD 2B | `i8x16.ge_s` |  | [v128 v128] → [v128] | so sánh từng làn, lớn hơn hoặc bằng (có dấu): đúng thì làn toàn bit 1, sai thì 0 |
| `@253:44` | 0xFD 2C | `i8x16.ge_u` |  | [v128 v128] → [v128] | so sánh từng làn, lớn hơn hoặc bằng (không dấu): đúng thì làn toàn bit 1, sai thì 0 |
| `@253:45` | 0xFD 2D | `i16x8.eq` |  | [v128 v128] → [v128] | so sánh từng làn, bằng nhau: đúng thì làn toàn bit 1, sai thì 0 |
| `@253:46` | 0xFD 2E | `i16x8.ne` |  | [v128 v128] → [v128] | so sánh từng làn, khác nhau: đúng thì làn toàn bit 1, sai thì 0 |
| `@253:47` | 0xFD 2F | `i16x8.lt_s` |  | [v128 v128] → [v128] | so sánh từng làn, nhỏ hơn (có dấu): đúng thì làn toàn bit 1, sai thì 0 |
| `@253:48` | 0xFD 30 | `i16x8.lt_u` |  | [v128 v128] → [v128] | so sánh từng làn, nhỏ hơn (không dấu): đúng thì làn toàn bit 1, sai thì 0 |
| `@253:49` | 0xFD 31 | `i16x8.gt_s` |  | [v128 v128] → [v128] | so sánh từng làn, lớn hơn (có dấu): đúng thì làn toàn bit 1, sai thì 0 |
| `@253:50` | 0xFD 32 | `i16x8.gt_u` |  | [v128 v128] → [v128] | so sánh từng làn, lớn hơn (không dấu): đúng thì làn toàn bit 1, sai thì 0 |
| `@253:51` | 0xFD 33 | `i16x8.le_s` |  | [v128 v128] → [v128] | so sánh từng làn, nhỏ hơn hoặc bằng (có dấu): đúng thì làn toàn bit 1, sai thì 0 |
| `@253:52` | 0xFD 34 | `i16x8.le_u` |  | [v128 v128] → [v128] | so sánh từng làn, nhỏ hơn hoặc bằng (không dấu): đúng thì làn toàn bit 1, sai thì 0 |
| `@253:53` | 0xFD 35 | `i16x8.ge_s` |  | [v128 v128] → [v128] | so sánh từng làn, lớn hơn hoặc bằng (có dấu): đúng thì làn toàn bit 1, sai thì 0 |
| `@253:54` | 0xFD 36 | `i16x8.ge_u` |  | [v128 v128] → [v128] | so sánh từng làn, lớn hơn hoặc bằng (không dấu): đúng thì làn toàn bit 1, sai thì 0 |
| `@253:55` | 0xFD 37 | `i32x4.eq` |  | [v128 v128] → [v128] | so sánh từng làn, bằng nhau: đúng thì làn toàn bit 1, sai thì 0 |
| `@253:56` | 0xFD 38 | `i32x4.ne` |  | [v128 v128] → [v128] | so sánh từng làn, khác nhau: đúng thì làn toàn bit 1, sai thì 0 |
| `@253:57` | 0xFD 39 | `i32x4.lt_s` |  | [v128 v128] → [v128] | so sánh từng làn, nhỏ hơn (có dấu): đúng thì làn toàn bit 1, sai thì 0 |
| `@253:58` | 0xFD 3A | `i32x4.lt_u` |  | [v128 v128] → [v128] | so sánh từng làn, nhỏ hơn (không dấu): đúng thì làn toàn bit 1, sai thì 0 |
| `@253:59` | 0xFD 3B | `i32x4.gt_s` |  | [v128 v128] → [v128] | so sánh từng làn, lớn hơn (có dấu): đúng thì làn toàn bit 1, sai thì 0 |
| `@253:60` | 0xFD 3C | `i32x4.gt_u` |  | [v128 v128] → [v128] | so sánh từng làn, lớn hơn (không dấu): đúng thì làn toàn bit 1, sai thì 0 |
| `@253:61` | 0xFD 3D | `i32x4.le_s` |  | [v128 v128] → [v128] | so sánh từng làn, nhỏ hơn hoặc bằng (có dấu): đúng thì làn toàn bit 1, sai thì 0 |
| `@253:62` | 0xFD 3E | `i32x4.le_u` |  | [v128 v128] → [v128] | so sánh từng làn, nhỏ hơn hoặc bằng (không dấu): đúng thì làn toàn bit 1, sai thì 0 |
| `@253:63` | 0xFD 3F | `i32x4.ge_s` |  | [v128 v128] → [v128] | so sánh từng làn, lớn hơn hoặc bằng (có dấu): đúng thì làn toàn bit 1, sai thì 0 |
| `@253:64` | 0xFD 40 | `i32x4.ge_u` |  | [v128 v128] → [v128] | so sánh từng làn, lớn hơn hoặc bằng (không dấu): đúng thì làn toàn bit 1, sai thì 0 |
| `@253:65` | 0xFD 41 | `f32x4.eq` |  | [v128 v128] → [v128] | so sánh từng làn, bằng nhau: đúng thì làn toàn bit 1, sai thì 0 |
| `@253:66` | 0xFD 42 | `f32x4.ne` |  | [v128 v128] → [v128] | so sánh từng làn, khác nhau: đúng thì làn toàn bit 1, sai thì 0 |
| `@253:67` | 0xFD 43 | `f32x4.lt` |  | [v128 v128] → [v128] | so sánh từng làn, nhỏ hơn: đúng thì làn toàn bit 1, sai thì 0 |
| `@253:68` | 0xFD 44 | `f32x4.gt` |  | [v128 v128] → [v128] | so sánh từng làn, lớn hơn: đúng thì làn toàn bit 1, sai thì 0 |
| `@253:69` | 0xFD 45 | `f32x4.le` |  | [v128 v128] → [v128] | so sánh từng làn, nhỏ hơn hoặc bằng: đúng thì làn toàn bit 1, sai thì 0 |
| `@253:70` | 0xFD 46 | `f32x4.ge` |  | [v128 v128] → [v128] | so sánh từng làn, lớn hơn hoặc bằng: đúng thì làn toàn bit 1, sai thì 0 |
| `@253:71` | 0xFD 47 | `f64x2.eq` |  | [v128 v128] → [v128] | so sánh từng làn, bằng nhau: đúng thì làn toàn bit 1, sai thì 0 |
| `@253:72` | 0xFD 48 | `f64x2.ne` |  | [v128 v128] → [v128] | so sánh từng làn, khác nhau: đúng thì làn toàn bit 1, sai thì 0 |
| `@253:73` | 0xFD 49 | `f64x2.lt` |  | [v128 v128] → [v128] | so sánh từng làn, nhỏ hơn: đúng thì làn toàn bit 1, sai thì 0 |
| `@253:74` | 0xFD 4A | `f64x2.gt` |  | [v128 v128] → [v128] | so sánh từng làn, lớn hơn: đúng thì làn toàn bit 1, sai thì 0 |
| `@253:75` | 0xFD 4B | `f64x2.le` |  | [v128 v128] → [v128] | so sánh từng làn, nhỏ hơn hoặc bằng: đúng thì làn toàn bit 1, sai thì 0 |
| `@253:76` | 0xFD 4C | `f64x2.ge` |  | [v128 v128] → [v128] | so sánh từng làn, lớn hơn hoặc bằng: đúng thì làn toàn bit 1, sai thì 0 |

## Tiền tố 253: SIMD, phép bit trên cả 128 bit

| @ | Hex | Tên tham chiếu | Toán hạng | Ngăn xếp | Nghĩa |
|---|---|---|---|---|---|
| `@253:77` | 0xFD 4D | `v128.not` |  | [v128] → [v128] | đảo từng bit |
| `@253:78` | 0xFD 4E | `v128.and` |  | [v128 v128] → [v128] | VÀ từng bit |
| `@253:79` | 0xFD 4F | `v128.andnot` |  | [v128 v128] → [v128] | VÀ với phần đảo của vectơ thứ hai |
| `@253:80` | 0xFD 50 | `v128.or` |  | [v128 v128] → [v128] | HOẶC từng bit |
| `@253:81` | 0xFD 51 | `v128.xor` |  | [v128 v128] → [v128] | HOẶC LOẠI TRỪ từng bit |
| `@253:82` | 0xFD 52 | `v128.bitselect` |  | [v128 v128 v128] → [v128] | chọn từng bit: bit của mặt nạ (vectơ thứ ba) là 1 lấy từ vectơ thứ nhất, là 0 lấy từ vectơ thứ hai |
| `@253:83` | 0xFD 53 | `v128.any_true` |  | [v128] → [i32] | có ít nhất một bit khác 0 thì ra 1 |

## Tiền tố 253: SIMD, nạp hoặc ghi một làn, nạp kèm số 0

| @ | Hex | Tên tham chiếu | Toán hạng | Ngăn xếp | Nghĩa |
|---|---|---|---|---|---|
| `@253:84` | 0xFD 54 | `v128.load8_lane` | [căn lề [độ lệch]] làn | [i32 v128] → [v128] | đọc 1 byte vào một làn 8-bit, giữ các làn khác (căn lề tự nhiên 0) |
| `@253:85` | 0xFD 55 | `v128.load16_lane` | [căn lề [độ lệch]] làn | [i32 v128] → [v128] | đọc 2 byte vào một làn 16-bit, giữ các làn khác (căn lề tự nhiên 1) |
| `@253:86` | 0xFD 56 | `v128.load32_lane` | [căn lề [độ lệch]] làn | [i32 v128] → [v128] | đọc 4 byte vào một làn 32-bit, giữ các làn khác (căn lề tự nhiên 2) |
| `@253:87` | 0xFD 57 | `v128.load64_lane` | [căn lề [độ lệch]] làn | [i32 v128] → [v128] | đọc 8 byte vào một làn 64-bit, giữ các làn khác (căn lề tự nhiên 3) |
| `@253:88` | 0xFD 58 | `v128.store8_lane` | [căn lề [độ lệch]] làn | [i32 v128] → [] | ghi một làn 8-bit vào bộ nhớ (căn lề tự nhiên 0) |
| `@253:89` | 0xFD 59 | `v128.store16_lane` | [căn lề [độ lệch]] làn | [i32 v128] → [] | ghi một làn 16-bit vào bộ nhớ (căn lề tự nhiên 1) |
| `@253:90` | 0xFD 5A | `v128.store32_lane` | [căn lề [độ lệch]] làn | [i32 v128] → [] | ghi một làn 32-bit vào bộ nhớ (căn lề tự nhiên 2) |
| `@253:91` | 0xFD 5B | `v128.store64_lane` | [căn lề [độ lệch]] làn | [i32 v128] → [] | ghi một làn 64-bit vào bộ nhớ (căn lề tự nhiên 3) |
| `@253:92` | 0xFD 5C | `v128.load32_zero` | căn lề, độ lệch (có thể bỏ) | [i32] → [v128] | đọc 4 byte vào làn thấp nhất, phần còn lại là 0 (căn lề tự nhiên 2) |
| `@253:93` | 0xFD 5D | `v128.load64_zero` | căn lề, độ lệch (có thể bỏ) | [i32] → [v128] | đọc 8 byte vào làn thấp nhất, phần còn lại là 0 (căn lề tự nhiên 3) |

## Tiền tố 253: SIMD, đổi độ chính xác số thực

| @ | Hex | Tên tham chiếu | Toán hạng | Ngăn xếp | Nghĩa |
|---|---|---|---|---|---|
| `@253:94` | 0xFD 5E | `f32x4.demote_f64x2_zero` |  | [v128] → [v128] | đổi từng làn f64x2 sang f32x4, hai làn cao là 0 |
| `@253:95` | 0xFD 5F | `f64x2.promote_low_f32x4` |  | [v128] → [v128] | đổi từng làn f32x4 sang f64x2 (nửa thấp) |

## Tiền tố 253: SIMD, số học làn 8 và 16 bit (xen vài phép làm tròn số thực)

| @ | Hex | Tên tham chiếu | Toán hạng | Ngăn xếp | Nghĩa |
|---|---|---|---|---|---|
| `@253:96` | 0xFD 60 | `i8x16.abs` |  | [v128] → [v128] | giá trị tuyệt đối từng làn |
| `@253:97` | 0xFD 61 | `i8x16.neg` |  | [v128] → [v128] | đổi dấu từng làn |
| `@253:98` | 0xFD 62 | `i8x16.popcnt` |  | [v128] → [v128] | đếm số bit 1 từng làn |
| `@253:99` | 0xFD 63 | `i8x16.all_true` |  | [v128] → [i32] | mọi làn khác 0 thì ra 1 |
| `@253:100` | 0xFD 64 | `i8x16.bitmask` |  | [v128] → [i32] | gom bit cao nhất của từng làn thành một số i32 |
| `@253:101` | 0xFD 65 | `i8x16.narrow_i16x8_s` |  | [v128 v128] → [v128] | thu hẹp hai vectơ i16x8 thành i8x16, bão hòa có dấu |
| `@253:102` | 0xFD 66 | `i8x16.narrow_i16x8_u` |  | [v128 v128] → [v128] | thu hẹp hai vectơ i16x8 thành i8x16, bão hòa không dấu |
| `@253:103` | 0xFD 67 | `f32x4.ceil` |  | [v128] → [v128] | làm tròn lên từng làn |
| `@253:104` | 0xFD 68 | `f32x4.floor` |  | [v128] → [v128] | làm tròn xuống từng làn |
| `@253:105` | 0xFD 69 | `f32x4.trunc` |  | [v128] → [v128] | bỏ phần thập phân từng làn |
| `@253:106` | 0xFD 6A | `f32x4.nearest` |  | [v128] → [v128] | làm tròn tới số nguyên gần nhất (hòa về chẵn) từng làn |
| `@253:107` | 0xFD 6B | `i8x16.shl` |  | [v128 i32] → [v128] | dịch bit sang trái từng làn, số bước lấy theo modulo 8 |
| `@253:108` | 0xFD 6C | `i8x16.shr_s` |  | [v128 i32] → [v128] | dịch bit sang phải (giữ dấu) từng làn, số bước lấy theo modulo 8 |
| `@253:109` | 0xFD 6D | `i8x16.shr_u` |  | [v128 i32] → [v128] | dịch bit sang phải (điền 0) từng làn, số bước lấy theo modulo 8 |
| `@253:110` | 0xFD 6E | `i8x16.add` |  | [v128 v128] → [v128] | cộng từng làn |
| `@253:111` | 0xFD 6F | `i8x16.add_sat_s` |  | [v128 v128] → [v128] | cộng bão hòa (có dấu) từng làn |
| `@253:112` | 0xFD 70 | `i8x16.add_sat_u` |  | [v128 v128] → [v128] | cộng bão hòa (không dấu) từng làn |
| `@253:113` | 0xFD 71 | `i8x16.sub` |  | [v128 v128] → [v128] | trừ từng làn |
| `@253:114` | 0xFD 72 | `i8x16.sub_sat_s` |  | [v128 v128] → [v128] | trừ bão hòa (có dấu) từng làn |
| `@253:115` | 0xFD 73 | `i8x16.sub_sat_u` |  | [v128 v128] → [v128] | trừ bão hòa (không dấu) từng làn |
| `@253:116` | 0xFD 74 | `f64x2.ceil` |  | [v128] → [v128] | làm tròn lên từng làn |
| `@253:117` | 0xFD 75 | `f64x2.floor` |  | [v128] → [v128] | làm tròn xuống từng làn |
| `@253:118` | 0xFD 76 | `i8x16.min_s` |  | [v128 v128] → [v128] | số nhỏ hơn (có dấu) từng làn |
| `@253:119` | 0xFD 77 | `i8x16.min_u` |  | [v128 v128] → [v128] | số nhỏ hơn (không dấu) từng làn |
| `@253:120` | 0xFD 78 | `i8x16.max_s` |  | [v128 v128] → [v128] | số lớn hơn (có dấu) từng làn |
| `@253:121` | 0xFD 79 | `i8x16.max_u` |  | [v128 v128] → [v128] | số lớn hơn (không dấu) từng làn |
| `@253:122` | 0xFD 7A | `f64x2.trunc` |  | [v128] → [v128] | bỏ phần thập phân từng làn |
| `@253:123` | 0xFD 7B | `i8x16.avgr_u` |  | [v128 v128] → [v128] | trung bình làm tròn lên (không dấu) từng làn |
| `@253:124` | 0xFD 7C | `i16x8.extadd_pairwise_i8x16_s` |  | [v128] → [v128] | đổi từng làn i8x16 sang i16x8 (có dấu), cộng từng cặp kề nhau |
| `@253:125` | 0xFD 7D | `i16x8.extadd_pairwise_i8x16_u` |  | [v128] → [v128] | đổi từng làn i8x16 sang i16x8 (không dấu), cộng từng cặp kề nhau |
| `@253:126` | 0xFD 7E | `i32x4.extadd_pairwise_i16x8_s` |  | [v128] → [v128] | đổi từng làn i16x8 sang i32x4 (có dấu), cộng từng cặp kề nhau |
| `@253:127` | 0xFD 7F | `i32x4.extadd_pairwise_i16x8_u` |  | [v128] → [v128] | đổi từng làn i16x8 sang i32x4 (không dấu), cộng từng cặp kề nhau |
| `@253:128` | 0xFD 80 01 | `i16x8.abs` |  | [v128] → [v128] | giá trị tuyệt đối từng làn |
| `@253:129` | 0xFD 81 01 | `i16x8.neg` |  | [v128] → [v128] | đổi dấu từng làn |
| `@253:130` | 0xFD 82 01 | `i16x8.q15mulr_sat_s` |  | [v128 v128] → [v128] | nhân Q15 làm tròn, bão hòa từng làn |
| `@253:131` | 0xFD 83 01 | `i16x8.all_true` |  | [v128] → [i32] | mọi làn khác 0 thì ra 1 |
| `@253:132` | 0xFD 84 01 | `i16x8.bitmask` |  | [v128] → [i32] | gom bit cao nhất của từng làn thành một số i32 |
| `@253:133` | 0xFD 85 01 | `i16x8.narrow_i32x4_s` |  | [v128 v128] → [v128] | thu hẹp hai vectơ i32x4 thành i16x8, bão hòa có dấu |
| `@253:134` | 0xFD 86 01 | `i16x8.narrow_i32x4_u` |  | [v128 v128] → [v128] | thu hẹp hai vectơ i32x4 thành i16x8, bão hòa không dấu |
| `@253:135` | 0xFD 87 01 | `i16x8.extend_low_i8x16_s` |  | [v128] → [v128] | đổi từng làn i8x16 sang i16x8 (nửa thấp) (có dấu) |
| `@253:136` | 0xFD 88 01 | `i16x8.extend_high_i8x16_s` |  | [v128] → [v128] | đổi từng làn i8x16 sang i16x8 (nửa cao) (có dấu) |
| `@253:137` | 0xFD 89 01 | `i16x8.extend_low_i8x16_u` |  | [v128] → [v128] | đổi từng làn i8x16 sang i16x8 (nửa thấp) (không dấu) |
| `@253:138` | 0xFD 8A 01 | `i16x8.extend_high_i8x16_u` |  | [v128] → [v128] | đổi từng làn i8x16 sang i16x8 (nửa cao) (không dấu) |
| `@253:139` | 0xFD 8B 01 | `i16x8.shl` |  | [v128 i32] → [v128] | dịch bit sang trái từng làn, số bước lấy theo modulo 16 |
| `@253:140` | 0xFD 8C 01 | `i16x8.shr_s` |  | [v128 i32] → [v128] | dịch bit sang phải (giữ dấu) từng làn, số bước lấy theo modulo 16 |
| `@253:141` | 0xFD 8D 01 | `i16x8.shr_u` |  | [v128 i32] → [v128] | dịch bit sang phải (điền 0) từng làn, số bước lấy theo modulo 16 |
| `@253:142` | 0xFD 8E 01 | `i16x8.add` |  | [v128 v128] → [v128] | cộng từng làn |
| `@253:143` | 0xFD 8F 01 | `i16x8.add_sat_s` |  | [v128 v128] → [v128] | cộng bão hòa (có dấu) từng làn |
| `@253:144` | 0xFD 90 01 | `i16x8.add_sat_u` |  | [v128 v128] → [v128] | cộng bão hòa (không dấu) từng làn |
| `@253:145` | 0xFD 91 01 | `i16x8.sub` |  | [v128 v128] → [v128] | trừ từng làn |
| `@253:146` | 0xFD 92 01 | `i16x8.sub_sat_s` |  | [v128 v128] → [v128] | trừ bão hòa (có dấu) từng làn |
| `@253:147` | 0xFD 93 01 | `i16x8.sub_sat_u` |  | [v128 v128] → [v128] | trừ bão hòa (không dấu) từng làn |
| `@253:148` | 0xFD 94 01 | `f64x2.nearest` |  | [v128] → [v128] | làm tròn tới số nguyên gần nhất (hòa về chẵn) từng làn |
| `@253:149` | 0xFD 95 01 | `i16x8.mul` |  | [v128 v128] → [v128] | nhân từng làn |
| `@253:150` | 0xFD 96 01 | `i16x8.min_s` |  | [v128 v128] → [v128] | số nhỏ hơn (có dấu) từng làn |
| `@253:151` | 0xFD 97 01 | `i16x8.min_u` |  | [v128 v128] → [v128] | số nhỏ hơn (không dấu) từng làn |
| `@253:152` | 0xFD 98 01 | `i16x8.max_s` |  | [v128 v128] → [v128] | số lớn hơn (có dấu) từng làn |
| `@253:153` | 0xFD 99 01 | `i16x8.max_u` |  | [v128 v128] → [v128] | số lớn hơn (không dấu) từng làn |
| `@253:155` | 0xFD 9B 01 | `i16x8.avgr_u` |  | [v128 v128] → [v128] | trung bình làm tròn lên (không dấu) từng làn |
| `@253:156` | 0xFD 9C 01 | `i16x8.extmul_low_i8x16_s` |  | [v128 v128] → [v128] | nhân nửa thấp các làn i8x16 (có dấu), kết quả rộng gấp đôi |
| `@253:157` | 0xFD 9D 01 | `i16x8.extmul_high_i8x16_s` |  | [v128 v128] → [v128] | nhân nửa cao các làn i8x16 (có dấu), kết quả rộng gấp đôi |
| `@253:158` | 0xFD 9E 01 | `i16x8.extmul_low_i8x16_u` |  | [v128 v128] → [v128] | nhân nửa thấp các làn i8x16 (không dấu), kết quả rộng gấp đôi |
| `@253:159` | 0xFD 9F 01 | `i16x8.extmul_high_i8x16_u` |  | [v128 v128] → [v128] | nhân nửa cao các làn i8x16 (không dấu), kết quả rộng gấp đôi |

## Tiền tố 253: SIMD, số học làn 32 và 64 bit

| @ | Hex | Tên tham chiếu | Toán hạng | Ngăn xếp | Nghĩa |
|---|---|---|---|---|---|
| `@253:160` | 0xFD A0 01 | `i32x4.abs` |  | [v128] → [v128] | giá trị tuyệt đối từng làn |
| `@253:161` | 0xFD A1 01 | `i32x4.neg` |  | [v128] → [v128] | đổi dấu từng làn |
| `@253:163` | 0xFD A3 01 | `i32x4.all_true` |  | [v128] → [i32] | mọi làn khác 0 thì ra 1 |
| `@253:164` | 0xFD A4 01 | `i32x4.bitmask` |  | [v128] → [i32] | gom bit cao nhất của từng làn thành một số i32 |
| `@253:167` | 0xFD A7 01 | `i32x4.extend_low_i16x8_s` |  | [v128] → [v128] | đổi từng làn i16x8 sang i32x4 (nửa thấp) (có dấu) |
| `@253:168` | 0xFD A8 01 | `i32x4.extend_high_i16x8_s` |  | [v128] → [v128] | đổi từng làn i16x8 sang i32x4 (nửa cao) (có dấu) |
| `@253:169` | 0xFD A9 01 | `i32x4.extend_low_i16x8_u` |  | [v128] → [v128] | đổi từng làn i16x8 sang i32x4 (nửa thấp) (không dấu) |
| `@253:170` | 0xFD AA 01 | `i32x4.extend_high_i16x8_u` |  | [v128] → [v128] | đổi từng làn i16x8 sang i32x4 (nửa cao) (không dấu) |
| `@253:171` | 0xFD AB 01 | `i32x4.shl` |  | [v128 i32] → [v128] | dịch bit sang trái từng làn, số bước lấy theo modulo 32 |
| `@253:172` | 0xFD AC 01 | `i32x4.shr_s` |  | [v128 i32] → [v128] | dịch bit sang phải (giữ dấu) từng làn, số bước lấy theo modulo 32 |
| `@253:173` | 0xFD AD 01 | `i32x4.shr_u` |  | [v128 i32] → [v128] | dịch bit sang phải (điền 0) từng làn, số bước lấy theo modulo 32 |
| `@253:174` | 0xFD AE 01 | `i32x4.add` |  | [v128 v128] → [v128] | cộng từng làn |
| `@253:177` | 0xFD B1 01 | `i32x4.sub` |  | [v128 v128] → [v128] | trừ từng làn |
| `@253:181` | 0xFD B5 01 | `i32x4.mul` |  | [v128 v128] → [v128] | nhân từng làn |
| `@253:182` | 0xFD B6 01 | `i32x4.min_s` |  | [v128 v128] → [v128] | số nhỏ hơn (có dấu) từng làn |
| `@253:183` | 0xFD B7 01 | `i32x4.min_u` |  | [v128 v128] → [v128] | số nhỏ hơn (không dấu) từng làn |
| `@253:184` | 0xFD B8 01 | `i32x4.max_s` |  | [v128 v128] → [v128] | số lớn hơn (có dấu) từng làn |
| `@253:185` | 0xFD B9 01 | `i32x4.max_u` |  | [v128 v128] → [v128] | số lớn hơn (không dấu) từng làn |
| `@253:186` | 0xFD BA 01 | `i32x4.dot_i16x8_s` |  | [v128 v128] → [v128] | nhân từng cặp i16 rồi cộng đôi một thành i32 |
| `@253:188` | 0xFD BC 01 | `i32x4.extmul_low_i16x8_s` |  | [v128 v128] → [v128] | nhân nửa thấp các làn i16x8 (có dấu), kết quả rộng gấp đôi |
| `@253:189` | 0xFD BD 01 | `i32x4.extmul_high_i16x8_s` |  | [v128 v128] → [v128] | nhân nửa cao các làn i16x8 (có dấu), kết quả rộng gấp đôi |
| `@253:190` | 0xFD BE 01 | `i32x4.extmul_low_i16x8_u` |  | [v128 v128] → [v128] | nhân nửa thấp các làn i16x8 (không dấu), kết quả rộng gấp đôi |
| `@253:191` | 0xFD BF 01 | `i32x4.extmul_high_i16x8_u` |  | [v128 v128] → [v128] | nhân nửa cao các làn i16x8 (không dấu), kết quả rộng gấp đôi |
| `@253:192` | 0xFD C0 01 | `i64x2.abs` |  | [v128] → [v128] | giá trị tuyệt đối từng làn |
| `@253:193` | 0xFD C1 01 | `i64x2.neg` |  | [v128] → [v128] | đổi dấu từng làn |
| `@253:195` | 0xFD C3 01 | `i64x2.all_true` |  | [v128] → [i32] | mọi làn khác 0 thì ra 1 |
| `@253:196` | 0xFD C4 01 | `i64x2.bitmask` |  | [v128] → [i32] | gom bit cao nhất của từng làn thành một số i32 |
| `@253:199` | 0xFD C7 01 | `i64x2.extend_low_i32x4_s` |  | [v128] → [v128] | đổi từng làn i32x4 sang i64x2 (nửa thấp) (có dấu) |
| `@253:200` | 0xFD C8 01 | `i64x2.extend_high_i32x4_s` |  | [v128] → [v128] | đổi từng làn i32x4 sang i64x2 (nửa cao) (có dấu) |
| `@253:201` | 0xFD C9 01 | `i64x2.extend_low_i32x4_u` |  | [v128] → [v128] | đổi từng làn i32x4 sang i64x2 (nửa thấp) (không dấu) |
| `@253:202` | 0xFD CA 01 | `i64x2.extend_high_i32x4_u` |  | [v128] → [v128] | đổi từng làn i32x4 sang i64x2 (nửa cao) (không dấu) |
| `@253:203` | 0xFD CB 01 | `i64x2.shl` |  | [v128 i32] → [v128] | dịch bit sang trái từng làn, số bước lấy theo modulo 64 |
| `@253:204` | 0xFD CC 01 | `i64x2.shr_s` |  | [v128 i32] → [v128] | dịch bit sang phải (giữ dấu) từng làn, số bước lấy theo modulo 64 |
| `@253:205` | 0xFD CD 01 | `i64x2.shr_u` |  | [v128 i32] → [v128] | dịch bit sang phải (điền 0) từng làn, số bước lấy theo modulo 64 |
| `@253:206` | 0xFD CE 01 | `i64x2.add` |  | [v128 v128] → [v128] | cộng từng làn |
| `@253:209` | 0xFD D1 01 | `i64x2.sub` |  | [v128 v128] → [v128] | trừ từng làn |
| `@253:213` | 0xFD D5 01 | `i64x2.mul` |  | [v128 v128] → [v128] | nhân từng làn |
| `@253:214` | 0xFD D6 01 | `i64x2.eq` |  | [v128 v128] → [v128] | so sánh từng làn, bằng nhau: đúng thì làn toàn bit 1, sai thì 0 |
| `@253:215` | 0xFD D7 01 | `i64x2.ne` |  | [v128 v128] → [v128] | so sánh từng làn, khác nhau: đúng thì làn toàn bit 1, sai thì 0 |
| `@253:216` | 0xFD D8 01 | `i64x2.lt_s` |  | [v128 v128] → [v128] | so sánh từng làn, nhỏ hơn (có dấu): đúng thì làn toàn bit 1, sai thì 0 |
| `@253:217` | 0xFD D9 01 | `i64x2.gt_s` |  | [v128 v128] → [v128] | so sánh từng làn, lớn hơn (có dấu): đúng thì làn toàn bit 1, sai thì 0 |
| `@253:218` | 0xFD DA 01 | `i64x2.le_s` |  | [v128 v128] → [v128] | so sánh từng làn, nhỏ hơn hoặc bằng (có dấu): đúng thì làn toàn bit 1, sai thì 0 |
| `@253:219` | 0xFD DB 01 | `i64x2.ge_s` |  | [v128 v128] → [v128] | so sánh từng làn, lớn hơn hoặc bằng (có dấu): đúng thì làn toàn bit 1, sai thì 0 |
| `@253:220` | 0xFD DC 01 | `i64x2.extmul_low_i32x4_s` |  | [v128 v128] → [v128] | nhân nửa thấp các làn i32x4 (có dấu), kết quả rộng gấp đôi |
| `@253:221` | 0xFD DD 01 | `i64x2.extmul_high_i32x4_s` |  | [v128 v128] → [v128] | nhân nửa cao các làn i32x4 (có dấu), kết quả rộng gấp đôi |
| `@253:222` | 0xFD DE 01 | `i64x2.extmul_low_i32x4_u` |  | [v128 v128] → [v128] | nhân nửa thấp các làn i32x4 (không dấu), kết quả rộng gấp đôi |
| `@253:223` | 0xFD DF 01 | `i64x2.extmul_high_i32x4_u` |  | [v128 v128] → [v128] | nhân nửa cao các làn i32x4 (không dấu), kết quả rộng gấp đôi |

## Tiền tố 253: SIMD, số học số thực và chuyển kiểu

| @ | Hex | Tên tham chiếu | Toán hạng | Ngăn xếp | Nghĩa |
|---|---|---|---|---|---|
| `@253:224` | 0xFD E0 01 | `f32x4.abs` |  | [v128] → [v128] | giá trị tuyệt đối từng làn |
| `@253:225` | 0xFD E1 01 | `f32x4.neg` |  | [v128] → [v128] | đổi dấu từng làn |
| `@253:227` | 0xFD E3 01 | `f32x4.sqrt` |  | [v128] → [v128] | căn bậc hai từng làn |
| `@253:228` | 0xFD E4 01 | `f32x4.add` |  | [v128 v128] → [v128] | cộng từng làn |
| `@253:229` | 0xFD E5 01 | `f32x4.sub` |  | [v128 v128] → [v128] | trừ từng làn |
| `@253:230` | 0xFD E6 01 | `f32x4.mul` |  | [v128 v128] → [v128] | nhân từng làn |
| `@253:231` | 0xFD E7 01 | `f32x4.div` |  | [v128 v128] → [v128] | chia từng làn |
| `@253:232` | 0xFD E8 01 | `f32x4.min` |  | [v128 v128] → [v128] | số nhỏ hơn từng làn |
| `@253:233` | 0xFD E9 01 | `f32x4.max` |  | [v128 v128] → [v128] | số lớn hơn từng làn |
| `@253:234` | 0xFD EA 01 | `f32x4.pmin` |  | [v128 v128] → [v128] | nhỏ hơn kiểu b < a ? b : a từng làn |
| `@253:235` | 0xFD EB 01 | `f32x4.pmax` |  | [v128 v128] → [v128] | lớn hơn kiểu a < b ? b : a từng làn |
| `@253:236` | 0xFD EC 01 | `f64x2.abs` |  | [v128] → [v128] | giá trị tuyệt đối từng làn |
| `@253:237` | 0xFD ED 01 | `f64x2.neg` |  | [v128] → [v128] | đổi dấu từng làn |
| `@253:239` | 0xFD EF 01 | `f64x2.sqrt` |  | [v128] → [v128] | căn bậc hai từng làn |
| `@253:240` | 0xFD F0 01 | `f64x2.add` |  | [v128 v128] → [v128] | cộng từng làn |
| `@253:241` | 0xFD F1 01 | `f64x2.sub` |  | [v128 v128] → [v128] | trừ từng làn |
| `@253:242` | 0xFD F2 01 | `f64x2.mul` |  | [v128 v128] → [v128] | nhân từng làn |
| `@253:243` | 0xFD F3 01 | `f64x2.div` |  | [v128 v128] → [v128] | chia từng làn |
| `@253:244` | 0xFD F4 01 | `f64x2.min` |  | [v128 v128] → [v128] | số nhỏ hơn từng làn |
| `@253:245` | 0xFD F5 01 | `f64x2.max` |  | [v128 v128] → [v128] | số lớn hơn từng làn |
| `@253:246` | 0xFD F6 01 | `f64x2.pmin` |  | [v128 v128] → [v128] | nhỏ hơn kiểu b < a ? b : a từng làn |
| `@253:247` | 0xFD F7 01 | `f64x2.pmax` |  | [v128 v128] → [v128] | lớn hơn kiểu a < b ? b : a từng làn |
| `@253:248` | 0xFD F8 01 | `i32x4.trunc_sat_f32x4_s` |  | [v128] → [v128] | đổi từng làn f32x4 sang i32x4 (có dấu), bão hòa, NaN ra 0 |
| `@253:249` | 0xFD F9 01 | `i32x4.trunc_sat_f32x4_u` |  | [v128] → [v128] | đổi từng làn f32x4 sang i32x4 (không dấu), bão hòa, NaN ra 0 |
| `@253:250` | 0xFD FA 01 | `f32x4.convert_i32x4_s` |  | [v128] → [v128] | đổi từng làn i32x4 sang f32x4 (có dấu) |
| `@253:251` | 0xFD FB 01 | `f32x4.convert_i32x4_u` |  | [v128] → [v128] | đổi từng làn i32x4 sang f32x4 (không dấu) |
| `@253:252` | 0xFD FC 01 | `i32x4.trunc_sat_f64x2_s_zero` |  | [v128] → [v128] | đổi từng làn f64x2 sang i32x4 (có dấu), bão hòa, NaN ra 0, hai làn cao là 0 |
| `@253:253` | 0xFD FD 01 | `i32x4.trunc_sat_f64x2_u_zero` |  | [v128] → [v128] | đổi từng làn f64x2 sang i32x4 (không dấu), bão hòa, NaN ra 0, hai làn cao là 0 |
| `@253:254` | 0xFD FE 01 | `f64x2.convert_low_i32x4_s` |  | [v128] → [v128] | đổi từng làn i32x4 sang f64x2 (nửa thấp) (có dấu) |
| `@253:255` | 0xFD FF 01 | `f64x2.convert_low_i32x4_u` |  | [v128] → [v128] | đổi từng làn i32x4 sang f64x2 (nửa thấp) (không dấu) |

## Byte không thuộc bảng

Các byte 6–10, 18–25, 29–31, 39, 197–207, 211–251, 254–255 không phải lệnh trong bảng này. Trình ghép báo lỗi nếu gặp; `@252` hay `@253` đứng một mình cũng là lỗi, và các số k bỏ trống trong dãy SIMD (154, 162, 165, 166, 175, …) cũng vậy.
Một số byte trong đó được những đề xuất mới hơn 2.0 dùng (ví dụ 6–10 cho ngoại lệ, 20–21 cho gọi qua tham chiếu); khi thêm, bảng sẽ ghi rõ nguồn.
