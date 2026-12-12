# Bảng mã @

Sinh tự động từ `src/bang-ma.js` bằng `npm run bang-ma`. Đừng sửa tay tệp này.

Có 201 mã lệnh: tập lệnh của WebAssembly 2.0 trừ SIMD (172 lệnh của 1.0 và 29 lệnh thêm ở 2.0). Mỗi `@N` là byte opcode N viết ở hệ thập phân.
Lệnh có tiền tố viết `@252:k`: byte 252 (0xFC) rồi số k mã hóa LEB128 không dấu. Với k từ 0 tới 17, đó là đúng hai byte `FC k`.
Cột *tên tham chiếu* là tên trong đặc tả WebAssembly, để đối chiếu; nó cũng chỉ là một gói hiển thị như mọi gói khác.

Kiểu viết bằng số: `127` i32, `126` i64, `125` f32, `124` f64, `112` funcref, `111` externref, `64` khối rỗng.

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

## Byte không thuộc bảng

Các byte 6–10, 18–25, 29–31, 39, 197–207, 211–251, 253–255 không phải lệnh trong bảng này. Trình ghép báo lỗi nếu gặp; `@252` đứng một mình cũng là lỗi.
Byte 253 (0xFD) là tiền tố của SIMD, sẽ thêm ở bước sau. Các byte khác được những đề xuất mới hơn 2.0 dùng (ví dụ 6–10 cho ngoại lệ, 20–21 cho gọi qua tham chiếu); khi thêm, bảng sẽ ghi rõ nguồn.
