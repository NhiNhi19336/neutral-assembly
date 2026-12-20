<!-- @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi · SPDX-License-Identifier: Apache-2.0 -->
# chip/: dự án phụ viết thẳng lệnh chip / side project: writing chip instructions directly

Lõi @_x (`src/`, `goi/`, `docs/CU-PHAP.md`) không đổi: mỗi `@N` vẫn là một byte WebAssembly. Thư mục này là một tầng khác,
tách hẳn: viết thẳng lệnh của từng chip bằng số, không qua WebAssembly. Không tệp nào của lõi dùng tới `chip/`.
The @_x core is unchanged. This folder is a separate layer: chip instructions written as numbers, without WebAssembly.

## Đổi lại được gì, mất gì / Trade-offs

- **Mỗi chip một bảng:** chương trình viết cho x86-64 không chạy trên ARM64, phải viết lại. Lõi @_x thì viết một lần, dịch ra cả hai.
- **Không có bước kiểm trước khi chạy:** WebAssembly kiểm kiểu và ô nhớ trước khi chạy; ở đây chương trình sai thì sập hoặc ghi hỏng
  bộ nhớ và tệp của chính nó. Hệ điều hành vẫn chặn nó đụng tới chương trình khác.
- **Được:** biết chính xác từng byte máy chạy, không có tầng nào ở giữa.

## Cách đánh số / Numbering

- **x86-64:** số lấy thẳng từ byte máy. `@137` = byte 0x89 (`mov r/m64, r64`). `@15:132` = hai byte `0F 84` (`je`).
  `@129:5` = byte 0x81 với số 5 ở ô reg của ModRM (dạng `/5` trong sách Intel, `sub r/m64, imm32`).
- **ARM64:** lệnh là từ 32 bit, không có byte lệnh, nên số là thứ tự hàng trong bảng (`@1` add … `@42` adr), cố định, chỉ thêm vào cuối.
- `@0:1 tên` đặt nhãn, `@0:2 b b …` chèn byte dữ liệu (0..255). `#` là chú thích. Giống lõi: `@0:k` là khai báo, không sinh lệnh.
- Mỗi số là đúng một cách mã hóa. x86-64 luôn dùng dạng 64 bit (REX.W) và ô nhớ luôn `[r+disp32]`; dạng ngắn là số khác
  (ví dụ `@131:k` là 0x83 với imm8, `@129:k` là 0x81 với imm32).

Bảng đầy đủ: [`BANG-MA.md`](BANG-MA.md) (sinh bằng `npm run chip-bang`). Toán hạng: thanh ghi là số (x86-64: 0 rax … 15 r15;
ARM64: 0..30 = X0..X30, 31 = SP hoặc XZR tùy chỗ), ô nhớ `[r]`, `[r+d]`, `[r-d]`, nhãn là tên.

```
# x86-64: thoát với mã 55 (chip/vi-du/fib.x86-64.lenh có bản đầy đủ)
@199:0 7 55     # mov rdi, 55
@199:0 0 60     # mov rax, 60 (exit)
@15:5           # syscall
```

```
node chip/ghep.js x86-64 chip/vi-du/fib.x86-64.lenh fib.elf && ./fib.elf; echo $?     # 55, trên Linux x86-64
node chip/ghep.js arm64 chip/vi-du/fib.arm64.lenh fib.elf                             # chạy trên Linux ARM64 hoặc qemu-aarch64
node chip/ghep.js arm64 vào.lenh ra.bin --tho                                         # chỉ mã máy thô
```

## Đợt đầu có gì / First batch

- x86-64, 56 dạng: add/or/and/sub/xor/cmp/test/mov/lea/imul, phép với imm32 và imm8, mov imm32, movabs imm64, shl/shr/sar,
  not/neg/div/idiv/cqo, push/pop, call/jmp/16 nhảy có điều kiện (rel32), ret, syscall, nop.
- ARM64, 42 dạng: add/sub/adds/subs/and/orr/eor (thanh ghi và imm12), movz/movk/movn, madd/msub, sdiv/udiv, lslv/lsrv/asrv,
  ldr/str (64 bit), ldrb/strb, stp/ldp (thường, ghi lại trước, ghi lại sau), b/bl/b.cond/cbz/cbnz, ret/br/blr, svc, csel/csinc, nop, adr.
- Chưa có: số thực, SIMD, lệnh hệ thống, ô nhớ có chỉ số (`[r+r*k]`), địa chỉ theo RIP. Thêm thì thêm dạng mới vào cuối bảng.

## Kiểm / Checks

`npm run chip-kiem` (và `tests/chip.test.js` trong `npm test`):

1. **So từng byte:** mọi dạng, với thanh ghi và số biên (x86-64 4 630 lệnh, ARM64 1 017 lệnh), ghép bằng `chip/ghep.js` và bằng trình
   hợp ngữ chuẩn rồi so. 19/12/2026: x86-64 khớp GNU as 2.42; ARM64 khớp GNU as 2.42 (aarch64) và llvm-mc. x86-64 chỉ so với GNU as.
2. **Cài lỗi cố ý:** đổi một bit trong bảng hoặc làm hỏng byte cuối của một dạng (8 ca); bài so phải báo đúng dạng đó.
3. **Chạy thật:** 3 ví dụ (in chữ, fib, cộng mảng trong bộ nhớ) chạy thẳng trên Linux x86-64; bản ARM64 chạy trong
   `tools/gia-lap-arm64.js` và qemu-aarch64. Workflow ARM64 của repo chạy chúng thẳng trên chip ARM64 thật.
4. **Từ chối mã sai:** số lạ, thiếu toán hạng, thanh ghi ngoài khoảng, nhãn thiếu hay trùng, ldp hai đích trùng, lệnh ARM64 lệch hàng.

Ngoài bài so: trình hợp ngữ chuẩn tự chọn dạng ngắn hơn ở vài chỗ (cùng nghĩa, khác byte), nên bài so bỏ đúng các ca đó:
`@129:k` với thanh ghi rax (GNU as dùng dạng tích lũy 05/0D/…), dịch đúng 1 bit (GNU as dùng D1). Bộ ghép của ta vẫn ghép đúng dạng bạn viết.

Chưa kiểm: chạy thật trên Windows (chỉ có vỏ ELF Linux), macOS, Termux. Chưa so x86-64 với trình hợp ngữ thứ hai.
