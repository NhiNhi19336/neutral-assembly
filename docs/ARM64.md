# Dịch @_x thẳng ra ARM64

`src/arm64.js` dịch một mô-đun (bản `.wasm` do `.lenh` ghép ra) thành hợp ngữ AArch64 dạng chữ. LLVM (`clang --target=aarch64-linux-gnu`, `ld.lld`) ghép thành tệp ELF tĩnh chạy trên Linux ARM64. Đây là bước đầu: chỉ số nguyên.

```
node lenh.js arm64 vi-du/fibonacci.lenh -o fib.s --elf fib     # ra hợp ngữ, và ELF nếu có clang + ld.lld
node lenh.js chay-arm64 vi-du/giai-thua.lenh giai_thua 20       # dịch, ghép, chạy trong bộ giả lập
```

## Phạm vi

109 mã của WebAssembly 1.0:

- điều khiển: `@0` `@1` `@2` `@3` `@4` `@5` `@11` `@12` `@13` `@14` `@15` `@16` (chưa có `@17` call_indirect)
- ngăn xếp, biến: `@26` `@27` `@28` `@32`–`@36`
- bộ nhớ: 12 lệnh nạp `@40` `@41` `@44`–`@53`, 7 lệnh ghi `@54` `@55` `@58`–`@62`, `@63` `@64`
- hằng: `@65` `@66`
- số nguyên: so sánh `@69`–`@90`, `@103`–`@138` (cộng trừ nhân chia, dư, bit, dịch, xoay, đếm bit)
- đổi kiểu: `@167` `@172` `@173`, mở rộng dấu của 2.0 `@192`–`@196`

Mô-đun có số thực, v128, bảng, hàm nhập (kể cả WASI), đoạn bị động hay lệnh có tiền tố 252/253 thì bộ dịch báo lỗi rõ, không sinh mã.

## Cách dịch

Dịch một lượt theo khuôn, giống hướng của V8 Liftoff và wasm3: mỗi lệnh @ sinh một đoạn lệnh ARM64 cố định.

- Mỗi biến cục bộ và mỗi ô ngăn xếp WebAssembly là một ô 8 byte trong khung hàm, độ lệch biết trước lúc dịch: biến i ở `[sp, #8*i]`, ô ngăn xếp k ở `[sp, #8*(số biến + k)]`.
- Giá trị i32 luôn cất ở dạng nới không dấu (32 bit cao bằng 0). Lệnh ARM64 ghi vào thanh ghi `w` tự xoá 32 bit cao nên giữ được điều này.
- Thanh ghi cố định: `x28` gốc bộ nhớ, `x27` cỡ bộ nhớ (byte), `x26` gốc biến toàn cục, `x25` giới hạn ngăn xếp.
- Gọi hàm: `x0` trỏ tới ô tham số đầu trong khung bên gọi; bên được gọi chép tham số vào biến, khi về ghi kết quả đè lên chính chỗ đó. Nhờ vậy nhiều kết quả không cần cách riêng.
- Kiểm biên bộ nhớ: địa chỉ i32 (nới không dấu) cộng độ lệch tính bằng 64 bit nên không quay vòng; bẫy khi `địa chỉ + độ lệch + cỡ > cỡ bộ nhớ`.
- `memory.grow` thành công tới trần đã khai (`@0:5 tối-thiểu tối-đa`), không khai thì trần 256 trang (16 MiB); quá trần trả -1.

## Những chỗ ARM64 khác WebAssembly, phải chèn kiểm tra

| Phép | ARM64 tự làm | WebAssembly cần | Cách làm |
|---|---|---|---|
| chia, lấy dư cho 0 | `sdiv`/`udiv` ra 0 | bẫy | `cbz` số chia rồi nhảy tới bẫy |
| `INT_MIN / -1` | `sdiv` ra `INT_MIN` | bẫy tràn | so hai giá trị trước khi chia |
| `INT_MIN % -1` | `msub` ra 0 | ra 0 | không cần kiểm thêm |
| dịch, xoay | lấy số bước theo mô-đun độ rộng | giống | dùng thẳng `lsl` `asr` `lsr` `ror` |
| rotl | không có | xoay trái | `ror` với số bước đổi dấu |
| ctz, popcnt | không có lệnh số nguyên | | `rbit` + `clz`; popcnt cộng bit theo nhóm (không dùng NEON) |

## Bẫy và giao thức chạy

Bẫy ghi `wasm trap: <lý do>` ra stderr và thoát với mã 100 + loại: 101 unreachable, 102 chia cho 0, 103 tràn, 104 vượt bộ nhớ, 105 tràn ngăn xếp (mặc định 1 MiB).

Chương trình đọc lệnh gọi từ stdin, số 64 bit byte thấp trước: số hàm, rồi các tham số. Gọi xong ghi ra stdout số kết quả, rồi từng kết quả (8 byte mỗi cái). Hết stdin thì thoát 0; số hàm sai thoát 99; stdin bị cắt giữa chừng thoát 98.

## Chạy và kiểm

Máy dựng là x86-64, không có máy ARM64. Mã ARM64 chạy bằng hai đường độc lập:

- `qemu-aarch64` 8.2.2 (gói `qemu-user-static` của Ubuntu): máy ảo ARM64 dùng rộng rãi, chạy tệp ELF Linux ARM64 trên máy x86-64.
- `tools/gia-lap-arm64.js`: bộ giả lập AArch64 tự viết theo mã giả trong sách kiến trúc Arm, chỉ số nguyên, nạp ghi, rẽ nhánh, 4 lời gọi hệ thống (read, write, exit, exit_group). Gặp lệnh chưa có thì dừng và báo mã lệnh. Dùng được khi máy không có qemu.

Khi máy có qemu, bài thử chạy mỗi tệp ELF trên cả hai và đòi stdout, stderr, mã thoát giống hệt nhau (1275 lần chạy, kể cả các bản cố ý làm hỏng).

Bộ giả lập tự viết thì có thể sai cùng kiểu với bộ dịch, nên nó còn được kiểm riêng (`tests/arm64.test.js`):

1. Chương trình C `tests/arm64/doi-chieu.c` (phép số nguyên, dịch, chia, đếm bit, so sánh, nhân 128 bit trên 29 giá trị biên) dịch bằng clang cho ARM64 ở -O0 và -O2, chạy trong bộ giả lập và trên qemu, phải in giống hệt bản dịch cho x86-64 chạy thật: 40 368 dòng. Đã thử thêm -O1 và -Os, cũng khớp trên cả hai.
2. 18 tính chất ghi trong sách Arm: chia cho 0 ra 0, `INT_MIN / -1`, số bước dịch lấy theo mô-đun, ghi thanh ghi `w` xoá 32 bit cao, cờ tràn, nhân lấy nửa cao.

Sau đó bộ dịch được so với Node: cùng mô-đun chạy bằng WebAssembly trên Node và bằng ARM64 (qemu và bộ giả lập), so từng kết quả và từng bẫy:

- 66 lệnh số nguyên với giá trị biên: 23 469 lệnh gọi
- 19 lệnh nạp ghi ở giữa, sát mép, lệch 1 byte, địa chỉ 0xffffffff: 460 lệnh gọi; độ lệch 4 294 967 295 không quay vòng; memory.grow trong và quá trần
- rẽ nhánh, br_table (cả chỉ số vượt bảng), if/else, vòng lặp, đệ quy sâu, nhiều kết quả, biến toàn cục, unreachable, tràn ngăn xếp
- 8 bài mẫu trong `vi-du/`
- Cố ý làm hỏng mã sinh ra 7 kiểu (dịch phải có dấu thành không dấu, so sánh có dấu thành không dấu, bỏ kiểm tràn, bỏ kiểm chia 0, mở rộng dấu sai, rotl thành rotr, kiểm biên lệch 1 byte): lần nào bài so cũng báo lệch.

Bài thử cần `clang` và `ld.lld`; thiếu thì bỏ qua và ghi lý do. Không có qemu thì chỉ chạy trên bộ giả lập.

## Chưa có

- Chạy trên chip ARM64 thật (điện thoại, Raspberry Pi, máy chủ ARM). qemu và bộ giả lập đều là phần mềm mô phỏng chạy trên x86-64.
- Số thực (f32, f64), call_indirect và bảng, hàm nhập và WASI, lệnh 2.0 có tiền tố 252 (bộ nhớ khối, cắt số thực bão hòa), SIMD sang NEON.
- Tối ưu: mỗi giá trị đi qua bộ nhớ khung, chưa giữ trong thanh ghi.
- Ngắt vòng lặp vô tận: chương trình không tự dừng, chỉ bộ giả lập có giới hạn số bước.
