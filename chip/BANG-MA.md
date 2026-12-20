# Bảng mã chip / Chip opcode tables

Tệp này sinh bằng `node chip/tools/tao-bang.js`, đừng sửa tay. / Generated, do not edit by hand.

Mỗi chip một bảng riêng. Chương trình viết bằng bảng x86-64 không chạy trên ARM64 và ngược lại.
Each chip has its own table. A program written with one table does not run on the other chip.

## x86-64 (56 dạng / forms)

`r/m` là thanh ghi (0..15) hoặc ô nhớ `[r+d]`, mã hóa luôn bằng disp32. `W` = tiền tố REX.W (0x48, cộng bit R/B khi dùng r8..r15).
`r/m` is a register (0..15) or memory `[r+d]`, always encoded with disp32. `W` = REX.W prefix.

| Số | Tên | Toán hạng | Mã máy |
|---|---|---|---|
| `@1` | add | r/m, r | `W 01 /r` |
| `@9` | or | r/m, r | `W 09 /r` |
| `@33` | and | r/m, r | `W 21 /r` |
| `@41` | sub | r/m, r | `W 29 /r` |
| `@49` | xor | r/m, r | `W 31 /r` |
| `@57` | cmp | r/m, r | `W 39 /r` |
| `@133` | test | r/m, r | `W 85 /r` |
| `@137` | mov | r/m, r | `W 89 /r` |
| `@139` | mov | r, r/m | `W 8B /r` |
| `@141` | lea | r, [r±d] | `W 8D /r` |
| `@15:175` | imul | r, r/m | `W 0F AF /r` |
| `@129:0` | add | r/m, imm32 | `W 81 /0 id` |
| `@129:1` | or | r/m, imm32 | `W 81 /1 id` |
| `@129:4` | and | r/m, imm32 | `W 81 /4 id` |
| `@129:5` | sub | r/m, imm32 | `W 81 /5 id` |
| `@129:6` | xor | r/m, imm32 | `W 81 /6 id` |
| `@129:7` | cmp | r/m, imm32 | `W 81 /7 id` |
| `@131:0` | add | r/m, imm8 | `W 83 /0 ib` |
| `@131:1` | or | r/m, imm8 | `W 83 /1 ib` |
| `@131:4` | and | r/m, imm8 | `W 83 /4 ib` |
| `@131:5` | sub | r/m, imm8 | `W 83 /5 ib` |
| `@131:6` | xor | r/m, imm8 | `W 83 /6 ib` |
| `@131:7` | cmp | r/m, imm8 | `W 83 /7 ib` |
| `@199:0` | mov | r/m, imm32 | `W C7 /0 id` |
| `@184` | movabs | r, imm64 | nhãn | `W B8+r io` |
| `@193:4` | shl | r/m, 0..63 | `W C1 /4 ib` |
| `@193:5` | shr | r/m, 0..63 | `W C1 /5 ib` |
| `@193:7` | sar | r/m, 0..63 | `W C1 /7 ib` |
| `@247:2` | not | r/m | `W F7 /2` |
| `@247:3` | neg | r/m | `W F7 /3` |
| `@247:6` | div | r/m | `W F7 /6` |
| `@247:7` | idiv | r/m | `W F7 /7` |
| `@153` | cqo | - | `48 99` |
| `@80` | push | r | `50+r (41 khi r ≥ 8)` |
| `@88` | pop | r | `58+r (41 khi r ≥ 8)` |
| `@232` | call | nhãn | `E8 cd` |
| `@233` | jmp | nhãn | `E9 cd` |
| `@15:128` | jo | nhãn | `0F 80 cd` |
| `@15:129` | jno | nhãn | `0F 81 cd` |
| `@15:130` | jb | nhãn | `0F 82 cd` |
| `@15:131` | jae | nhãn | `0F 83 cd` |
| `@15:132` | je | nhãn | `0F 84 cd` |
| `@15:133` | jne | nhãn | `0F 85 cd` |
| `@15:134` | jbe | nhãn | `0F 86 cd` |
| `@15:135` | ja | nhãn | `0F 87 cd` |
| `@15:136` | js | nhãn | `0F 88 cd` |
| `@15:137` | jns | nhãn | `0F 89 cd` |
| `@15:138` | jp | nhãn | `0F 8A cd` |
| `@15:139` | jnp | nhãn | `0F 8B cd` |
| `@15:140` | jl | nhãn | `0F 8C cd` |
| `@15:141` | jge | nhãn | `0F 8D cd` |
| `@15:142` | jle | nhãn | `0F 8E cd` |
| `@15:143` | jg | nhãn | `0F 8F cd` |
| `@195` | ret | - | `C3` |
| `@15:5` | syscall | - | `0F 05` |
| `@144` | nop | - | `90` |

## ARM64 (42 dạng / forms)

Số là thứ tự hàng, cố định, chỉ thêm vào cuối. Thanh ghi 0..30 = X0..X30; 31 = SP ở cột có ghi sp, XZR ở chỗ khác.
Numbers are row numbers, fixed, append only. Register 31 = SP where marked sp, XZR elsewhere.
Điều kiện / conditions: 0 eq, 1 ne, 2 hs, 3 lo, 4 mi, 5 pl, 6 vs, 7 vc, 8 hi, 9 ls, 10 ge, 11 lt, 12 gt, 13 le, 14 al, 15 nv.

| Số | Tên | Toán hạng | Từ gốc (hex) | Ghi chú |
|---|---|---|---|---|
| `@1` | add | r, r, r | `8B000000` |  |
| `@2` | sub | r, r, r | `CB000000` |  |
| `@3` | adds | r, r, r | `AB000000` |  |
| `@4` | subs | r, r, r | `EB000000` |  |
| `@5` | and | r, r, r | `8A000000` |  |
| `@6` | orr | r, r, r | `AA000000` |  |
| `@7` | eor | r, r, r | `CA000000` |  |
| `@8` | add | r, r, 0..4095 | `91000000` | sp: d, n |
| `@9` | sub | r, r, 0..4095 | `D1000000` | sp: d, n |
| `@10` | adds | r, r, 0..4095 | `B1000000` | sp: n |
| `@11` | subs | r, r, 0..4095 | `F1000000` | sp: n |
| `@12` | movz | r, 0..65535, 0/16/32/48 | `D2800000` |  |
| `@13` | movk | r, 0..65535, 0/16/32/48 | `F2800000` |  |
| `@14` | movn | r, 0..65535, 0/16/32/48 | `92800000` |  |
| `@15` | madd | r, r, r, r | `9B000000` |  |
| `@16` | msub | r, r, r, r | `9B008000` |  |
| `@17` | sdiv | r, r, r | `9AC00C00` |  |
| `@18` | udiv | r, r, r | `9AC00800` |  |
| `@19` | lslv | r, r, r | `9AC02000` |  |
| `@20` | lsrv | r, r, r | `9AC02400` |  |
| `@21` | asrv | r, r, r | `9AC02800` |  |
| `@22` | ldr | r, [r±d] | `F9400000` | độ dời chia hết 8, 0..32760; sp: n |
| `@23` | str | r, [r±d] | `F9000000` | độ dời chia hết 8, 0..32760; sp: n |
| `@24` | ldrb | r, [r±d] | `39400000` | độ dời 0..4095, thanh ghi W; sp: n |
| `@25` | strb | r, [r±d] | `39000000` | độ dời 0..4095, thanh ghi W; sp: n |
| `@26` | stp | r, r, [r±d] | `A9000000` | độ dời chia hết 8, -512..504; sp: n |
| `@27` | ldp | r, r, [r±d] | `A9400000` | độ dời chia hết 8, -512..504; sp: n |
| `@28` | stp | r, r, [r±d] | `A9800000` | độ dời chia hết 8, -512..504; ghi lại trước / pre-index; sp: n |
| `@29` | ldp | r, r, [r±d] | `A8C00000` | độ dời chia hết 8, -512..504; ghi lại sau / post-index; sp: n |
| `@30` | b | nhãn | `14000000` | ±128 MiB |
| `@31` | bl | nhãn | `94000000` | ±128 MiB |
| `@32` | b. | đk 0..15, nhãn | `54000000` | ±1 MiB |
| `@33` | cbz | r, nhãn | `B4000000` | ±1 MiB |
| `@34` | cbnz | r, nhãn | `B5000000` | ±1 MiB |
| `@35` | ret | r | `D65F0000` |  |
| `@36` | br | r | `D61F0000` |  |
| `@37` | blr | r | `D63F0000` |  |
| `@38` | svc | 0..65535 | `D4000001` |  |
| `@39` | csel | r, r, r, đk 0..15 | `9A800000` |  |
| `@40` | csinc | r, r, r, đk 0..15 | `9A800400` |  |
| `@41` | nop | - | `D503201F` |  |
| `@42` | adr | r, nhãn | `10000000` | ±1 MiB |
