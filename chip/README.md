<!-- @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi · SPDX-License-Identifier: Apache-2.0 -->
# chip/: dự án phụ viết thẳng lệnh chip / side project: writing chip instructions directly

Lõi @_x (`src/`, `goi/`, `docs/CU-PHAP.md`) không đổi: mỗi `@N` vẫn là một byte WebAssembly. Thư mục này là một tầng khác,
tách hẳn: viết thẳng lệnh của từng chip bằng số, không qua WebAssembly. Không tệp nào của lõi dùng tới `chip/`.
The @_x core is unchanged. This folder is a separate layer: chip instructions written as numbers, without WebAssembly.

**Đây là hợp ngữ riêng của từng CPU, viết bằng số, không phải lõi trung lập.** Lõi @_x ngang hàng hợp ngữ của máy ảo
WebAssembly; `chip/` ngang hàng hợp ngữ CPU thật (x86-64, ARM64), đổi lại mỗi chip một bảng và chương trình không mang qua chip khác.
**These are per-CPU assembly tables written as numbers, not the neutral core.**

## Đổi lại được gì, mất gì / Trade-offs

- **Mỗi chip một bảng:** chương trình viết cho x86-64 không chạy trên ARM64, phải viết lại. Lõi @_x thì viết một lần, dịch ra cả hai.
- **Không có bước kiểm trước khi chạy:** WebAssembly kiểm kiểu và ô nhớ trước khi chạy; ở đây chương trình sai thì sập hoặc ghi hỏng
  bộ nhớ và tệp của chính nó. Hệ điều hành vẫn chặn nó đụng tới chương trình khác.
- **Được:** biết chính xác từng byte máy chạy, không có tầng nào ở giữa.

## Cách đánh số / Numbering

- **x86-64:** số lấy thẳng từ byte máy. `@137` = byte 0x89 (`mov r/m64, r64`). `@15:132` = hai byte `0F 84` (`je`).
  `@129:5` = byte 0x81 với số 5 ở ô reg của ModRM (dạng `/5` trong sách Intel, `sub r/m64, imm32`).
- **ARM64:** lệnh là từ 32 bit, không có byte lệnh, nên số là thứ tự hàng trong bảng (`@1` add … `@73` rev), cố định, chỉ thêm vào cuối.
- `@0:1 tên` đặt nhãn, `@0:2 b b …` chèn byte dữ liệu (0..255). `#` là chú thích. Giống lõi: `@0:k` là khai báo, không sinh lệnh.
- Mỗi số là đúng một cách mã hóa. x86-64 luôn dùng dạng 64 bit (REX.W) và ô nhớ luôn `[r+disp32]`; dạng ngắn là số khác
  (ví dụ `@131:k` là 0x83 với imm8, `@129:k` là 0x81 với imm32). Lệnh byte (`@136`, `@56`, `@198:0`, `@128:7`, setcc) chỉ thêm
  tiền tố REX khi cần (r8..r15, hoặc thanh ghi byte 4..7 = spl, bpl, sil, dil), giống GNU as; số 4..7 không bao giờ là ah/ch/dh/bh.

Bảng đầy đủ: [`BANG-MA.md`](BANG-MA.md) (sinh bằng `npm run chip-bang`). Toán hạng: thanh ghi là số (x86-64: 0 rax … 15 r15;
ARM64: 0..30 = X0..X30, 31 = SP hoặc XZR tùy chỗ), ô nhớ `[r]`, `[r+d]`, `[r-d]`, nhãn là tên.

```
# x86-64: thoát với mã 55 (chip/vi-du/fib.x86-64.lenh có bản đầy đủ)
@199:0 7 55     # mov rdi, 55
@199:0 0 60     # mov rax, 60 (exit)
@15:5           # syscall
```

```
node chip/ghep.js x86-64 chip/vi-du/de-quy.x86-64.lenh a.elf && ./a.elf               # in 6765, trên Linux x86-64
node chip/ghep.js x86-64 chip/vi-du/fib.x86-64.lenh fib.elf && ./fib.elf; echo $?     # 55, trên Linux x86-64
node chip/ghep.js arm64 chip/vi-du/fib.arm64.lenh fib.elf                             # chạy trên Linux ARM64 hoặc qemu-aarch64
node chip/ghep.js arm64 vào.lenh ra.bin --tho                                         # chỉ mã máy thô
```

## Đợt đầu có gì / First batch

- x86-64, 56 dạng: add/or/and/sub/xor/cmp/test/mov/lea/imul, phép với imm32 và imm8, mov imm32, movabs imm64, shl/shr/sar,
  not/neg/div/idiv/cqo, push/pop, call/jmp/16 nhảy có điều kiện (rel32), ret, syscall, nop.
- ARM64, 42 dạng: add/sub/adds/subs/and/orr/eor (thanh ghi và imm12), movz/movk/movn, madd/msub, sdiv/udiv, lslv/lsrv/asrv,
  ldr/str (64 bit), ldrb/strb, stp/ldp (thường, ghi lại trước, ghi lại sau), b/bl/b.cond/cbz/cbnz, ret/br/blr, svc, csel/csinc, nop, adr.

## Đợt 2 (21/12/2026) / Second batch

- x86-64 thêm 74 dạng (tổng 130): add/or/adc/sbb/and/sub/xor/cmp dạng `r, r/m` (đọc từ bộ nhớ), adc/sbb các dạng còn lại;
  byte: mov/cmp `r/m8, r8`, mov byte ô nhớ với imm8, cmp `r/m8, imm8`; movzx/movsx từ 8 và 16 bit, movsxd từ 32 bit;
  16 setcc, 16 cmovcc; rol/ror với số; rol/ror/shl/shr/sar theo `cl`; inc/dec, mul, imul một toán hạng, imul ba toán hạng (imm32, imm8);
  call/jmp gián tiếp qua thanh ghi hoặc ô nhớ; test với imm32; push imm32/imm8; leave.
- ARM64 thêm 31 dạng (tổng 73, `@43`..`@73`): ands/bic/orn/eon, umulh/smulh, rorv; lsl/lsr/asr với số (ubfm/sbfm);
  csinv/csneg; tbz/tbnz; ldr theo nhãn (nạp hằng 64 bit); ldr/str 32 bit, ldrsw, ldrh/strh/ldrsh, ldrsb;
  ô nhớ có chỉ số `[n + m*8]` (ldr/str) và `[n + m]` (ldrb/strb); str ghi lại trước, ldr ghi lại sau cho một thanh ghi; clz/rbit/rev.
- Siết thêm: ARM64 b.cond, cbz/cbnz, ldr theo nhãn báo lỗi khi nhãn không cách lệnh một bội của 4 byte (trước đây âm thầm cắt bớt).
- Chưa có: số thực, SIMD, lệnh hệ thống, ô nhớ có chỉ số ở x86-64 (`[r+r*k]`), địa chỉ theo RIP, lệnh 32 bit ở x86-64
  (trừ movsxd), lưu 16/32 bit ở x86-64, nhảy ngắn rel8. Thêm thì thêm dạng mới vào cuối bảng.

## Kiểm / Checks

`npm run chip-kiem` (và `tests/chip.test.js` trong `npm test`):

1. **So từng byte:** mọi dạng, với thanh ghi và số biên, ghép bằng `chip/ghep.js` và bằng trình hợp ngữ chuẩn rồi so.
   21/12/2026: x86-64 13 188 lệnh, 130/130 dạng khớp GNU as 2.42; ARM64 2 502 lệnh, 73/73 dạng khớp GNU as 2.42 (aarch64).
   Bài thử báo hỏng nếu có dạng nào không vào được bài so.
2. **So chéo với trình hợp ngữ thứ hai:** cùng bài, ghép bằng llvm-mc (LLVM 18.1.3): x86-64 12 945 lệnh, 130/130 dạng khớp
   (bỏ các dòng `{load}` thanh ghi với thanh ghi vì LLVM không có tiền tố này; mỗi dạng đó vẫn so qua dòng có ô nhớ); ARM64 2 502 lệnh khớp.
3. **Cài lỗi cố ý:** đổi một bit trong bảng hoặc làm hỏng byte cuối của một dạng (16 ca); bài so phải báo đúng dạng đó.
4. **Chạy thật:** 7 ví dụ chạy thẳng trên Linux x86-64; bản ARM64 chạy trong `tools/gia-lap-arm64.js` và qemu-aarch64 8.2.2.
   Workflow ARM64 của repo chạy chúng thẳng trên chip ARM64 thật. Kết quả mong đợi tính độc lập (fib(20) = 6765, mảng đã xếp,
   chuỗi chữ hoa, FNV-1a tính bằng BigInt trong bài thử).
   - `chao`, `fib`, `tong`: in chữ, vòng lặp, cộng mảng.
   - `de-quy`: fib(20) đệ quy, gọi gián tiếp (`@255:2` / `blr`), push/pop hoặc str/ldr ghi lại, chia lấy dư để in số thập phân.
   - `sap-xep`: sắp 8 số có dấu, đổi chỗ bằng cmovg / csel, in số âm (sets, movzx, cmovs / asr, tbz), ô nhớ có chỉ số ở ARM64.
   - `chu-hoa`: đọc ghi từng byte tới byte 0, so không dấu (ja / b.hi), thoát với mã = số byte.
   - `bam`: băm FNV-1a 64 bit (imul / madd, xor, rol / lsr, lsl), hằng 64 bit nạp từ nhãn ở ARM64, in hệ 16.
5. **Từ chối mã sai:** số lạ, thiếu toán hạng, thanh ghi ngoài khoảng, nhãn thiếu hay trùng, ldp hai đích trùng, lệnh ARM64 lệch hàng,
   nhãn lệch bội 4, độ dời ngoài khoảng, ghi lại vào chính thanh ghi dữ liệu, mov byte với số mà không phải ô nhớ.

Ngoài bài so: trình hợp ngữ chuẩn tự chọn dạng ngắn hơn ở vài chỗ (cùng nghĩa, khác byte), nên bài so bỏ đúng các ca đó:
`@129:k` và test `@247:0` với thanh ghi rax (dạng tích lũy 05/0D/…/A9), cmp `@128:7` với al (3C), dịch đúng 1 bit (D1).
Bộ ghép của ta vẫn ghép đúng dạng bạn viết. Trong bài so, push imm32 chỉ dùng số ngoài -128..127 và imul ba toán hạng imm32 cũng vậy,
vì trình hợp ngữ chuẩn tự chọn dạng imm8 (6A, 6B) cho số nhỏ.

Chưa kiểm: chạy thật trên Windows (chỉ có vỏ ELF Linux), macOS, Termux. Ví dụ chạy thật chỉ dùng một phần các dạng mới;
các dạng còn lại (vd adc/sbb, mul, rorv, csneg, clz) mới được kiểm ở mức byte máy, chưa có chương trình chạy dùng tới.
