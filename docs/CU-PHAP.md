# Cú pháp tệp `.lenh` (tầng thấp @_x)

Tệp `.lenh` là văn bản UTF-8. Chỉ có số và vài dấu, không có từ khóa của tiếng nào.

## Ba loại dòng

| Dạng | Ví dụ | Nghĩa |
|---|---|---|
| `@N` | `@106` | Đúng một byte lệnh N của WebAssembly (N thập phân). Toán hạng viết sau, cách nhau dấu cách |
| `@0:k` | `@0:1 cong 2` | Chỉ thị khai báo (hàm, bộ nhớ, dữ liệu…). Không sinh lệnh máy |
| `#` | `# ghi chú` | Chú thích tới hết dòng |

Một dòng có thể chứa nhiều lệnh: `@32 0 @32 1 @106`. Chỉ thị `@0:k` phải đứng một mình đầu dòng.

Viết dính `@N.a.b` bằng `@N a b`. Repo cũ dùng `@4.127`; dạng này vẫn hợp lệ.

## Vì sao khai báo là `@0:k` mà không phải `@96`

Ở tầng 1-1, mỗi `@N` phải luôn đúng một byte lệnh. Byte 96 (0x60) đã là lệnh `f32.ge`. Nếu dùng `@96` để khai báo hàm thì một kí hiệu mang hai nghĩa, mất tính 1-1. Vì vậy:

- `@N` (không có dấu hai chấm) luôn là lệnh máy.
- `@0:k` luôn là khai báo. Byte `0x60` ở phần kiểu của tệp `.wasm` do trình ghép tự viết khi gặp `@0:1`.
- `@1:…` để dành, `@2:…` để dành cho tầng câu lệnh phía trên (repo cũ dùng `@2:1` cho vòng "khi"). Tầng thấp báo lỗi nếu gặp.

## Kiểu viết bằng số

Dùng đúng mã kiểu của WebAssembly: `127` i32, `126` i64, `125` f32, `124` f64. Kiểu khối rỗng là `64`.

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
| `@2` `@3` `@4` | kiểu khối, bỏ trống = 64 | `@4 127` hoặc `@4.127` |
| `@12` `@13` | chỉ số nhãn, 0 là khối trong cùng | `@13 1` |
| `@14` | các nhãn, số cuối là nhãn mặc định | `@14 0 1 2 3` |
| `@16` | chỉ số hoặc tên hàm | `@16 in` |
| `@17` | chữ ký, giống `@0:1` nhưng không tên | `@17 127 : 127` |
| `@32` `@33` `@34` | chỉ số biến cục bộ | `@33 1` |
| `@35` `@36` | chỉ số hoặc tên biến toàn cục | `@35 dem` |
| `@40` … `@62` | căn lề rồi độ lệch; bỏ trống = căn lề tự nhiên, độ lệch 0 | `@40 2 8` |
| `@63` `@64` | không có (byte 0 tự thêm) | `@64` |
| `@65` `@66` | số nguyên, thập phân hoặc `0x…`; viết dạng có dấu hay không dấu đều được | `@65 -1`, `@66 0xFFFFFFFFFFFFFFFF` |
| `@67` `@68` | số thực thập phân, hoặc `0x…` là mẫu bit thô (để viết NaN, vô cực, -0 chính xác) | `@68 2.5`, `@67 0x7FC00000` |

Mọi lệnh khác không có toán hạng.

## Chỉ thị khác

| Chỉ thị | Viết | Ghi chú |
|---|---|---|
| `@0:3` | `@0:3 tên mô-đun trường tham-số… : kết-quả…` | Nhập hàm. Phải đứng trước mọi `@0:1` |
| `@0:4` | `@0:4 tối-thiểu [tối-đa]` | Bảng hàm (một bảng) |
| `@0:5` | `@0:5 tối-thiểu [tối-đa]` | Bộ nhớ, đơn vị trang 64 KiB (một bộ nhớ) |
| `@0:6` | `@0:6 kiểu đổi-được giá-trị-đầu [tên]` | Biến toàn cục; đổi-được là 0 hoặc 1 |
| `@0:7` | `@0:7 loại chỉ-số-hoặc-tên [tên-xuất]` | Xuất thêm: 0 hàm, 1 bảng, 2 bộ nhớ, 3 biến toàn cục |
| `@0:8` | `@0:8 hàm` | Hàm khởi động |
| `@0:9` | `@0:9 độ-lệch hàm…` | Đặt hàm vào bảng từ ô độ-lệch |
| `@0:11` | `@0:11 độ-lệch byte-hoặc-"chuỗi"…` | Dữ liệu ban đầu; chuỗi ghi bằng UTF-8, có `\n \t \0 \\ \" \xHH` |

Số `k` của chỉ thị trùng số phần (section) tương ứng trong `.wasm` khi có thể (4 bảng, 5 bộ nhớ, 6 biến toàn cục, 8 khởi động, 9 phần tử, 11 dữ liệu). Riêng `@0:1`, `@0:2` giữ theo repo cũ.

## Trình ghép kiểm tra gì

- Mã lệnh có trong bảng, đúng số toán hạng, số trong khoảng cho phép, kiểu hợp lệ.
- Khối mở và đóng cân nhau, mỗi hàm đóng đủ `@11`.
- Tên không trùng, tên được gọi phải tồn tại.
- Lệnh `node lenh.js ghep` còn hỏi WebAssembly của máy xem tệp có hợp lệ không (đúng kiểu trên ngăn xếp).
