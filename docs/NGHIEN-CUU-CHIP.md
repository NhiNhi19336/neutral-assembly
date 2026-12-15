# Nghiên cứu: từ lớp @ xuống máy ảo và chip thật

Tài liệu này ghi lại lớp @ đứng ở đâu, chạy trên phần cứng bằng những cách nào, và nên mở rộng thế nào mà vẫn giữ tính 1-1. Những đoạn hợp ngữ ở đây có bản đầy đủ trong `docs/asm/`, kiểm bằng `sh tools/kiem-asm.sh` (bản x86-64 chạy thật; bản ARM64 dịch bằng clang, chạy trong bộ giả lập `tools/gia-lap-arm64.js` và trên qemu-aarch64, chưa chạy trên chip ARM thật).

## 1. Lớp @ nằm ở đâu

```
tầng câu (nhiều tiếng, sau này)
        │  biên dịch
        ▼
tầng @  (.lenh, chỉ có số)   ← repo này
        │  ghép 1-1, không đổi nghĩa
        ▼
WebAssembly nhị phân (.wasm)
        │  một trong ba đường
        ├─ máy ảo thông dịch (wasm3, WAMR chế độ thông dịch)
        ├─ dịch tức thời / dịch trước (V8, Wasmtime, WAMR + wamrc)
        └─ wasm2c → mã C → trình dịch C của chip
        ▼
mã máy ARM64, x86-64, Xtensa (ESP32), Cortex-M (STM32)…
```

Lớp @ là cách viết khác của chính các byte WebAssembly, nên mọi công cụ chạy được WebAssembly đều chạy được tệp ghép từ `.lenh`. Không cần viết lại máy ảo.

## 2. Máy ngăn xếp và máy thanh ghi

WebAssembly mô tả một máy ngăn xếp: `@32 0 @32 1 @106` nghĩa là đẩy hai số rồi cộng. Chip thật là máy thanh ghi. Trình dịch (V8, Cranelift, wamrc) theo dõi ngăn xếp lúc dịch và gán mỗi ô ngăn xếp vào một thanh ghi, nên chuỗi ba lệnh trên thành một lệnh máy:

| Lớp @ | x86-64 | ARM64 |
|---|---|---|
| `@32 0 @32 1 @106` | `lea eax, [rdi + rsi]` | `add w0, w0, w1` |
| `@32 0 @32 1 @74 @4.127 @32 0 @5 @32 1 @11` | `cmp edi, esi` + `cmovg` | `cmp w0, w1` + `csel …, gt` |
| `@32 0 @80 @13 1` | `test rdi, rdi` + `jz` | `cbz x1, …` |
| `@32 1 @32 0 @126 @33 1` | `imul rax, rdi` | `mul x0, x0, x1` |
| `@32 0 @40 2 8` | `mov eax, [rdi + rsi + 8]` | `add x0, x0, w1, uxtw` + `ldr w0, [x0, #8]` |

Quy ước gọi hàm: x86-64 Linux dùng System V (tham số rdi, rsi…, kết quả rax); ARM64 dùng AAPCS64 (x0–x7, kết quả x0).

## 3. Chạy trên chip thật ngay bây giờ

| Đường | Cách làm | Hợp với |
|---|---|---|
| wasm3 | Máy ảo thông dịch nhỏ, viết bằng C | Vi điều khiển (theo tài liệu của dự án: ESP32, nhiều dòng STM32 và Arduino) |
| WAMR | Thông dịch, hoặc dịch trước bằng `wamrc` | Thiết bị nhúng có ESP-IDF, Zephyr; cả Linux, Android |
| wasm2c (thuộc bộ WABT) | Đổi `.wasm` thành C, rồi dùng GCC/Clang/ESP-IDF | Mọi chip có trình dịch C |
| Wasmtime, V8 | Dịch ra mã máy lúc chạy | Máy tính, điện thoại, máy chủ |

Hai giới hạn cần nhớ trên vi điều khiển:

- Một trang bộ nhớ WebAssembly là 64 KiB. Chip chỉ có vài chục tới vài trăm KiB RAM, nên khai báo `@0:5 1` (một trang) hoặc dùng bản WAMR/wasm3 cấu hình cho bộ nhớ nhỏ.
- Tệp `.wasm` không tự điều khiển chân GPIO, cảm biến hay tệp tin. Mọi việc đó đi qua hàm nhập `@0:3` do phần mềm trên chip cung cấp (mục 4.3).

## 4. Ba nhóm mở rộng

### 4.1 Đọc, ghi bộ nhớ (con trỏ, mảng, chuỗi)

Đã có đủ trong bảng: 14 lệnh đọc (`@40`–`@53`), 9 lệnh ghi (`@54`–`@62`), `@63` hỏi số trang, `@64` nới bộ nhớ. Bài `vi-du/do-dai-chuoi.lenh` và `vi-du/tong-mang.lenh` dùng chúng.

Khi hạ xuống chip, địa chỉ WebAssembly là số 32-bit không dấu tính từ gốc vùng nhớ. Lệnh máy là "gốc + địa chỉ + độ lệch". Có hai cách chặn truy cập ra ngoài vùng:

- Trang canh (guard page): trên máy 64-bit có bộ quản lý bộ nhớ, giữ trước một vùng ảo lớn hơn 4 GiB; đọc ra ngoài thì hệ điều hành báo lỗi, không tốn lệnh kiểm tra. Wasmtime và V8 làm vậy.
- Kiểm tra tường minh: so địa chỉ với kích thước rồi nhảy tới bẫy. Cần trên vi điều khiển không có bộ quản lý bộ nhớ.

WebAssembly luôn dùng thứ tự byte nhỏ trước (little-endian), trùng với ARM64 và x86-64 trong thực tế, nên đọc ghi không cần đảo byte.

### 4.2 Số 64-bit (i64, f64)

Đã có: kiểu `126` (i64) và `124` (f64), hằng `@66` `@68`, số học i64 `@121`–`@138`, số thực f64 `@153`–`@166`, chuyển kiểu `@167`–`@191`. Bài `vi-du/giai-thua.lenh` tính 20! bằng i64.

i64 nằm gọn trong một thanh ghi `x` (ARM64) hoặc `r` (x86-64); f64 nằm trong `d` (ARM64) hoặc `xmm` (x86-64). Có một chỗ phải cẩn thận: lệnh cắt số thực thành số nguyên (`@168`–`@171`, `@174`–`@177`) phải bẫy khi số ngoài khoảng, trong khi x86-64 trả một giá trị đặc biệt còn ARM64 trả giá trị bão hòa. Trình dịch phải chèn lệnh kiểm tra trước; `src/arm64.js` làm vậy (kiểm NaN rồi so hai cận, xem `docs/ARM64.md`).

### 4.3 Cổng gọi hệ điều hành và phần cứng

Đề xuất: **không** thêm lệnh syscall vào bảng @. Lý do:

- Số hiệu syscall khác nhau theo chip: trên Linux, `write` là 1 ở x86-64 nhưng là 64 ở ARM64; `exit` là 60 và 93. Một lệnh @ gắn số syscall sẽ mất tính trung lập giữa các chip.
- Lõi WebAssembly kín (sandbox) là điểm mạnh: mô-đun chỉ làm được những gì môi trường cho phép.

Thay vào đó, cổng là hàm nhập `@0:3`. Mô-đun khai báo nó cần gì; môi trường quyết định cấp gì:

```
@0:3 in moi in_so 127      # cần hàm in_so từ mô-đun "moi"
…
@35 dem @16 in             # gọi như hàm thường
```

Trên trình duyệt hay Node, hàm đó là JavaScript. Trên Linux hay Android chạy bằng WAMR hoặc mã sinh từ wasm2c, hàm đó là một đoạn C hoặc hợp ngữ gọi thẳng nhân hệ điều hành; `docs/asm/` có `ghi_ra` dùng `syscall` (x86-64) và `svc #0` với số ở `x8` (ARM64). Trên vi điều khiển, nó gọi thư viện điều khiển chân của chip.

Để dùng chung với hệ sinh thái sẵn có, đặt tên nhập theo WASI (giao diện hệ thống chuẩn cho WebAssembly, mô-đun `wasi_snapshot_preview1`, hàm `fd_write`…); Wasmtime và WAMR có sẵn WASI. Đã làm, xem `docs/WASI.md`.

## 5. Lộ trình đề xuất

1. Giữ bảng @ đúng bằng WebAssembly 1.0 (đã xong, 172 mã, đối chiếu với đặc tả).
2. Thêm các bản mở rộng của WebAssembly 2.0 trừ SIMD: nới dấu (192–196), tiền tố 252 (cắt bão hòa, bộ nhớ khối, bảng), tham chiếu, nhiều giá trị trả về (đã xong, 201 mã, đối chiếu với đặc tả 2.0). Lệnh có tiền tố viết `@252:k`; không viết `@252.k` vì dấu chấm đã có nghĩa là toán hạng.
   SIMD 128-bit, tiền tố 253 (đã xong, 236 mã, tổng 437, đối chiếu với đặc tả 2.0, chạy thật từng làn). Trên chip, mỗi lệnh v128 ứng với lệnh vectơ của máy: NEON trên ARM64, SSE trên x86-64; vi điều khiển không có khối vectơ thì máy ảo tự chia ra từng làn.
3. Nối WASI preview1 làm cổng hệ điều hành (đã xong: 46 hàm đối chiếu với witx, 41 hàm chạy thật trên `node:wasi`, bài mẫu chạy giống nhau trên Node và Bun).
4. Bộ hạ một lượt theo khuôn ra hợp ngữ ARM64 (385 mã: mọi lệnh 2.0 trừ 52 lệnh SIMD làn số thực; SIMD số nguyên ra NEON; xem `docs/ARM64.md`). Kết quả so với bản `.wasm` trên Node qua hơn 200 000 lệnh gọi, chạy trên qemu-aarch64 và bộ giả lập; đủ 46 hàm WASI preview1 (đối số, đồng hồ, tệp, thư mục, liên kết, poll, tín hiệu, ổ cắm) dịch thành lời gọi hệ thống Linux, so với `node:wasi`. Còn phải chạy trên chip ARM64 thật.

## Nguồn tham khảo

Repo này học từ công sức của nhiều người đi trước, không nhằm thay thế dự án nào.

- Đặc tả WebAssembly, nhóm cộng đồng W3C: https://webassembly.github.io/spec/ (bảng mã đối chiếu với `document/core/binary/instructions.rst`, nhánh `wg-1.0` cho 1.0 và `wg-2.0` cho 2.0)
- WABT (wasm2c, wat2wasm): https://github.com/WebAssembly/wabt
- WAMR: https://github.com/bytecodealliance/wasm-micro-runtime
- wasm3: https://github.com/wasm3/wasm3
- Wasmtime và Cranelift: https://github.com/bytecodealliance/wasmtime
- Quy ước gọi hàm System V AMD64 và AAPCS64 của Arm; bảng syscall Linux theo từng kiến trúc
