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
  Dạng 32 bit: `@256:` + số dạng 64 bit (`@256:1` = `add r/m32, r32`; 256 không phải một byte nên không trùng số nào).
  Dạng 16 bit: `@102:` + số dạng 64 bit, đúng byte tiền tố 66 (`@102:1` = `66 01`, `add r/m16, r16`; `@102:129:5` = `66 81 /5 iw`).
  Số thực SSE: số gồm cả tiền tố, `@242:15:88` = `F2 0F 58` (addsd).
- **ARM64:** lệnh là từ 32 bit, không có byte lệnh, nên số là thứ tự hàng trong bảng (`@1` add … `@146` str s), cố định, chỉ thêm vào cuối.
- `@0:1 tên` đặt nhãn, `@0:2 b b …` chèn byte dữ liệu (0..255). `#` là chú thích. Giống lõi: `@0:k` là khai báo, không sinh lệnh.
- Mỗi số là đúng một cách mã hóa. Dạng x86-64 số thường luôn dùng REX.W (64 bit), dạng `@256:` không có REX.W (32 bit).
  Ô nhớ luôn có disp32: `[r+d]`, hoặc `[r+i*s+d]` (s = 1, 2, 4, 8; chỉ số i khác 4) mã hóa thêm byte SIB; dạng ngắn là số khác
  (ví dụ `@131:k` là 0x83 với imm8, `@129:k` là 0x81 với imm32). Lệnh byte (`@136`, `@56`, `@198:0`, `@128:7`, setcc) chỉ thêm
  tiền tố REX khi cần (r8..r15, hoặc thanh ghi byte 4..7 = spl, bpl, sil, dil), giống GNU as; số 4..7 không bao giờ là ah/ch/dh/bh.

Bảng đầy đủ: [`BANG-MA.md`](BANG-MA.md) (sinh bằng `npm run chip-bang`). Toán hạng: thanh ghi là số (x86-64: 0 rax … 15 r15;
ARM64: 0..30 = X0..X30 (dạng 32 bit là W), 31 = SP hoặc XZR tùy chỗ; số thực x86-64: 0..15 = xmm0..xmm15, ARM64: 0..31 = D hay S),
ô nhớ `[r]`, `[r+d]`, `[r-d]`, x86-64 thêm `[r+i*s]`, `[r+i*s+d]`, nhãn là tên.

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

## Đợt 3 (22/12/2026) / Third batch

- x86-64 (tổng 245 dạng): ô nhớ có chỉ số `[r+i*s+d]` cho cả 102 dạng có ô nhớ (không thêm số mới, chỉ thêm cách viết ô nhớ).
  81 dạng 32 bit `@256:…` (mọi phép số nguyên có REX.W ở trên, movzx/movsx từ 8 và 16 bit, `mov r32, imm32`, cdq).
  34 dạng số thực SSE/SSE2: movsd/movss nạp và lưu, add/sub/mul/div/sqrt/min/max (sd, ss), đổi sd↔ss, cvtsi2sd/ss, cvttsd2si,
  cvtsd2si, cvttss2si, ucomisd/comisd/ucomiss/comiss, xorpd/andpd/xorps, movq giữa xmm và r64.
- ARM64 (tổng 146 dạng, `@74`..`@146`): 38 dạng 32 bit (thanh ghi W) cho các phép số nguyên, cbz/cbnz, csel…, clz/rbit/rev;
  35 dạng số thực: fmov, fadd/fsub/fmul/fdiv/fsqrt/fabs/fneg/fmin/fmax/fcmp (D, phần lớn cả S), scvtf/ucvtf/fcvtzs/fcvtzu,
  fcvt D↔S, fcsel, ldr/str D và S.
- Chưa có: vector 256 và 512 bit (AVX), vector ARM64 (NEON), lệnh hệ thống, nhảy ngắn rel8, x87. Thêm thì thêm dạng mới vào cuối bảng.

## Đợt 4 (26/12/2026) / Fourth batch

- x86-64 thêm 115 dạng (tổng 360), mọi số đều là byte máy thật, 245 số cũ không đổi:
  - 79 dạng 16 bit `@102:…`: các phép số nguyên như dạng 64 bit, `mov r16, imm16`, cwd. 48 bit cao của thanh ghi đích giữ nguyên
    (khác dạng 32 bit, dạng đó xóa 32 bit cao). Số viết liền là 16 bit, viết -32768..65535.
  - 36 dạng SSE2 128 bit: movdqu/movdqa nạp và lưu; cộng, trừ, so sánh từng làn 8/16/32/64 bit; pmullw, pmuludq; pand/pandn/por/pxor;
    ghép nửa thấp, nửa cao; addpd/ps, subpd/ps, mulpd/ps, divpd/ps, sqrtpd/ps. Ô nhớ phải căn 16 byte, trừ movdqu.
  115 new x86-64 forms, all real machine bytes: 16-bit integer forms and packed SSE2.

## Đợt 5 (31/12/2026) / Fifth batch

- x86-64 thêm 31 dạng (tổng 391), chỉ nối vào cuối, 360 số cũ ghép ra y như trước:
  - số nguyên: and/or/test từng byte, xchg, bsf, bsr, popcnt, btc; chép và lấp cả vùng nhớ (`rep movsb/movsq/stosb/stosq`), cld, std, ud2;
  - số thực: movaps, andps, orps, orpd, làm tròn roundss/roundsd (imm8: 8 gần nhất, 9 xuống, 10 lên, 11 cắt),
    đổi giữa số thực và thanh ghi 32 bit, movd.
- Ô nhớ tại nhãn `[nhãn]`, `[nhãn+d]` ở mọi dạng x86-64 có ô nhớ (địa chỉ theo RIP), không thêm số mới.
- `tu-x64.js`: chương trình @_x viết một lần, dịch nhanh ra tệp toàn số của `chip/`, rồi `chip/ghep.js` ghép thành ELF chạy thẳng,
  không cần clang hay ld. Chưa có vector (v128).
  31 new x86-64 forms, label-relative memory, and a bridge from @_x programs to all-numbers chip/ files.

```
node chip/tu-x64.js vi-du/xin-chao-wasi.lenh chao.chip.lenh chao.elf && ./chao.elf    # Xin chào, @_x!
```

## Kiểm / Checks

`npm run chip-kiem` (và `tests/chip.test.js` trong `npm test`):

1. **So từng byte:** mọi dạng, với thanh ghi và số biên, ghép bằng `chip/ghep.js` và bằng trình hợp ngữ chuẩn rồi so.
   31/12/2026: x86-64 60 462 lệnh, 391/391 dạng khớp GNU as 2.42 (dạng có ô nhớ đều so cả ô nhớ có chỉ số);
   ARM64 4 185 lệnh, 146/146 dạng khớp GNU as 2.42 (aarch64). Bài thử báo hỏng nếu có dạng nào không vào được bài so.
2. **So chéo với trình hợp ngữ thứ hai:** cùng bài, ghép bằng llvm-mc (LLVM 18.1.3): x86-64 59 469 lệnh, 391/391 dạng khớp
   (bỏ các dòng `{load}`/`{store}` và xchg thanh ghi với thanh ghi: LLVM không có tiền tố này và đổi chỗ hai ô của xchg; mỗi dạng đó vẫn so qua dòng có ô nhớ);
   ARM64 4 185 lệnh khớp.
3. **Cài lỗi cố ý:** đổi một bit trong bảng, làm hỏng byte cuối của một dạng, hoặc đổi hệ số chỉ số trong SIB (27 ca); bài so phải báo đúng dạng đó.
4. **Chạy thật:** 9 ví dụ chạy thẳng trên Linux x86-64; bản ARM64 chạy trong `tools/gia-lap-arm64.js` và qemu-aarch64 8.2.2.
   Workflow ARM64 của repo chạy chúng thẳng trên chip ARM64 thật. Kết quả mong đợi tính độc lập (fib(20) = 6765, mảng đã xếp,
   chuỗi chữ hoa, FNV-1a tính bằng BigInt trong bài thử).
   - `chao`, `fib`, `tong`: in chữ, vòng lặp, cộng mảng.
   - `de-quy`: fib(20) đệ quy, gọi gián tiếp (`@255:2` / `blr`), push/pop hoặc str/ldr ghi lại, chia lấy dư để in số thập phân.
   - `sap-xep`: sắp 8 số có dấu, đổi chỗ bằng cmovg / csel, in số âm (sets, movzx, cmovs / asr, tbz), ô nhớ có chỉ số ở ARM64.
   - `chu-hoa`: đọc ghi từng byte tới byte 0, so không dấu (ja / b.hi), thoát với mã = số byte.
   - `bam`: băm FNV-1a 64 bit (imul / madd, xor, rol / lsr, lsl), hằng 64 bit nạp từ nhãn ở ARM64, in hệ 16.
   - `bam32`: băm FNV-1a 32 bit bằng lệnh 32 bit, x86-64 đọc byte qua ô nhớ có chỉ số `[rsi+rcx*1]`, `[rcx+rdx*1]`.
   - `so-thuc`: tổng 1/k² với k = 1..1000, căn(6s), in phần nguyên ×1e9 với số thực 64 bit và qua số thực 32 bit
     (`3140638056 3140638113`, tính lại bằng JavaScript trong bài thử); có lưu và nạp số thực qua bộ nhớ.
5. **Chạy nghĩa** (`node chip/nghia.js x86-64`, `node chip/nghia.js arm64 [qemu]`): mỗi dạng chạy thật với nhiều bộ số
   (số biên, số dấu, ±0, vô cực, NaN), ghi thanh ghi, cờ và thanh ghi số thực ra, so với cách tính riêng viết bằng JavaScript.
   31/12/2026: x86-64 387/391 dạng, 27 874 ca, chạy thẳng trên Linux x86-64; ARM64 143/146 dạng, 7 900 ca, khớp trên qemu-aarch64;
   bộ giả lập khớp 142 dạng, chưa chạy được fcsel. pop/ret/syscall, ud2 và svc/adr/ldr nhãn không có ca riêng nhưng chương trình nào
   cũng dùng. Cờ không so ở dạng dịch bit (x86-64); mul/imul chỉ so CF, OF; chia chỉ dùng số không gây bẫy. Cài lỗi cố ý
   (ghép một dạng thành mã dạng khác cùng kiểu, vd minsd thành maxsd, csinv thành csneg, add 32 bit thành 64 bit) phải bị bắt.
   Run-time semantic check: every form runs on real hardware/qemu and is compared with an independent JavaScript model.
6. **Từ chối mã sai:** số lạ, thiếu toán hạng, thanh ghi ngoài khoảng, nhãn thiếu hay trùng, ldp hai đích trùng, lệnh ARM64 lệch hàng,
   nhãn lệch bội 4, độ dời ngoài khoảng, ghi lại vào chính thanh ghi dữ liệu, mov byte với số mà không phải ô nhớ,
   chỉ số là rsp, hệ số chỉ số khác 1/2/4/8, ô nhớ có chỉ số ở ARM64, dịch 32 bit quá 31, movz W dịch 32.

Ngoài bài so: trình hợp ngữ chuẩn tự chọn dạng ngắn hơn ở vài chỗ (cùng nghĩa, khác byte), nên bài so bỏ đúng các ca đó:
`@129:k` và test `@247:0` với thanh ghi rax (dạng tích lũy 05/0D/…/A9), cmp `@128:7` với al (3C), test `@246:0` với al (A8), xchg với rax (90+r), dịch đúng 1 bit (D1).
Bộ ghép của ta vẫn ghép đúng dạng bạn viết. Trong bài so, push imm32 chỉ dùng số ngoài -128..127 và imul ba toán hạng imm32 cũng vậy,
vì trình hợp ngữ chuẩn tự chọn dạng imm8 (6A, 6B) cho số nhỏ. `@256:199:0` (`mov r/m32, imm32`) chỉ so với ô nhớ vì với thanh ghi
trình hợp ngữ chuẩn chọn `B8+r` (có sẵn là `@256:184`). Dạng dịch 32 bit nhận số 0..63 như bản 64 bit; CPU chỉ lấy 5 bit thấp.

Chưa kiểm: chạy thật trên Windows (chỉ có vỏ ELF Linux), macOS, Termux. Chạy nghĩa trên chip ARM64 thật mới chạy qua workflow
của repo; cách tính riêng là của ta, viết theo tài liệu Intel/Arm, nên hai bên cùng hiểu sai một chỗ thì không bắt được.
