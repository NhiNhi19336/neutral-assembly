# Bảng mã chip / Chip opcode tables

Tệp này sinh bằng `node chip/tools/tao-bang.js`, đừng sửa tay. / Generated, do not edit by hand.

Mỗi chip một bảng riêng. Chương trình viết bằng bảng x86-64 không chạy trên ARM64 và ngược lại.
Each chip has its own table. A program written with one table does not run on the other chip.

## x86-64 (130 dạng / forms)

`r/m` là thanh ghi (0..15) hoặc ô nhớ `[r+d]`, mã hóa luôn bằng disp32. `W` = tiền tố REX.W (0x48, cộng bit R/B khi dùng r8..r15).
`r/m` is a register (0..15) or memory `[r+d]`, always encoded with disp32. `W` = REX.W prefix.
`R` = tiền tố REX chỉ khi cần (r8..r15, hoặc thanh ghi byte 4..7 = spl, bpl, sil, dil). Thanh ghi byte: 0 al, 1 cl, 2 dl, 3 bl, 4 spl, 5 bpl, 6 sil, 7 dil, 8..15 r8b..r15b.
`R` = REX prefix only when needed. Byte registers never mean ah/ch/dh/bh.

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
| `@3` | add | r, r/m | `W 03 /r` |
| `@11` | or | r, r/m | `W 0B /r` |
| `@19` | adc | r, r/m | `W 13 /r` |
| `@27` | sbb | r, r/m | `W 1B /r` |
| `@35` | and | r, r/m | `W 23 /r` |
| `@43` | sub | r, r/m | `W 2B /r` |
| `@51` | xor | r, r/m | `W 33 /r` |
| `@59` | cmp | r, r/m | `W 3B /r` |
| `@17` | adc | r/m, r | `W 11 /r` |
| `@25` | sbb | r/m, r | `W 19 /r` |
| `@129:2` | adc | r/m, imm32 | `W 81 /2 id` |
| `@129:3` | sbb | r/m, imm32 | `W 81 /3 id` |
| `@131:2` | adc | r/m, imm8 | `W 83 /2 ib` |
| `@131:3` | sbb | r/m, imm8 | `W 83 /3 ib` |
| `@136` | mov | r/m8, r8 | `R 88 /r` |
| `@56` | cmp | r/m8, r8 | `R 38 /r` |
| `@198:0` | mov | [r±d] byte, imm8 | `R C6 /0 ib` |
| `@128:7` | cmp | r/m8, imm8 | `R 80 /7 ib` |
| `@15:182` | movzx | r, r/m8 | `W 0F B6 /r` |
| `@15:183` | movzx | r, r/m16 | `W 0F B7 /r` |
| `@15:190` | movsx | r, r/m8 | `W 0F BE /r` |
| `@15:191` | movsx | r, r/m16 | `W 0F BF /r` |
| `@99` | movsxd | r, r/m32 | `W 63 /r` |
| `@15:144` | seto | r/m8 | `R 0F 90 /0` |
| `@15:145` | setno | r/m8 | `R 0F 91 /0` |
| `@15:146` | setb | r/m8 | `R 0F 92 /0` |
| `@15:147` | setae | r/m8 | `R 0F 93 /0` |
| `@15:148` | sete | r/m8 | `R 0F 94 /0` |
| `@15:149` | setne | r/m8 | `R 0F 95 /0` |
| `@15:150` | setbe | r/m8 | `R 0F 96 /0` |
| `@15:151` | seta | r/m8 | `R 0F 97 /0` |
| `@15:152` | sets | r/m8 | `R 0F 98 /0` |
| `@15:153` | setns | r/m8 | `R 0F 99 /0` |
| `@15:154` | setp | r/m8 | `R 0F 9A /0` |
| `@15:155` | setnp | r/m8 | `R 0F 9B /0` |
| `@15:156` | setl | r/m8 | `R 0F 9C /0` |
| `@15:157` | setge | r/m8 | `R 0F 9D /0` |
| `@15:158` | setle | r/m8 | `R 0F 9E /0` |
| `@15:159` | setg | r/m8 | `R 0F 9F /0` |
| `@15:64` | cmovo | r, r/m | `W 0F 40 /r` |
| `@15:65` | cmovno | r, r/m | `W 0F 41 /r` |
| `@15:66` | cmovb | r, r/m | `W 0F 42 /r` |
| `@15:67` | cmovae | r, r/m | `W 0F 43 /r` |
| `@15:68` | cmove | r, r/m | `W 0F 44 /r` |
| `@15:69` | cmovne | r, r/m | `W 0F 45 /r` |
| `@15:70` | cmovbe | r, r/m | `W 0F 46 /r` |
| `@15:71` | cmova | r, r/m | `W 0F 47 /r` |
| `@15:72` | cmovs | r, r/m | `W 0F 48 /r` |
| `@15:73` | cmovns | r, r/m | `W 0F 49 /r` |
| `@15:74` | cmovp | r, r/m | `W 0F 4A /r` |
| `@15:75` | cmovnp | r, r/m | `W 0F 4B /r` |
| `@15:76` | cmovl | r, r/m | `W 0F 4C /r` |
| `@15:77` | cmovge | r, r/m | `W 0F 4D /r` |
| `@15:78` | cmovle | r, r/m | `W 0F 4E /r` |
| `@15:79` | cmovg | r, r/m | `W 0F 4F /r` |
| `@193:0` | rol | r/m, 0..63 | `W C1 /0 ib` |
| `@193:1` | ror | r/m, 0..63 | `W C1 /1 ib` |
| `@211:0` | rol | r/m, cl | `W D3 /0` |
| `@211:1` | ror | r/m, cl | `W D3 /1` |
| `@211:4` | shl | r/m, cl | `W D3 /4` |
| `@211:5` | shr | r/m, cl | `W D3 /5` |
| `@211:7` | sar | r/m, cl | `W D3 /7` |
| `@255:0` | inc | r/m | `W FF /0` |
| `@255:1` | dec | r/m | `W FF /1` |
| `@247:4` | mul | r/m | `W F7 /4` |
| `@247:5` | imul | r/m | `W F7 /5` |
| `@255:2` | call | r/m | `FF /2 (41 khi r ≥ 8)` |
| `@255:4` | jmp | r/m | `FF /4 (41 khi r ≥ 8)` |
| `@105` | imul | r, r/m, imm32 | `W 69 /r id` |
| `@107` | imul | r, r/m, imm8 | `W 6B /r ib` |
| `@247:0` | test | r/m, imm32 | `W F7 /0 id` |
| `@104` | push | imm32 | `68 id` |
| `@106` | push | imm8 | `6A ib` |
| `@201` | leave | - | `C9` |

## ARM64 (73 dạng / forms)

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
| `@32` | b. | đk 0..15, nhãn | `54000000` | ±1 MiB, nhãn cách bội 4 |
| `@33` | cbz | r, nhãn | `B4000000` | ±1 MiB, nhãn cách bội 4 |
| `@34` | cbnz | r, nhãn | `B5000000` | ±1 MiB, nhãn cách bội 4 |
| `@35` | ret | r | `D65F0000` |  |
| `@36` | br | r | `D61F0000` |  |
| `@37` | blr | r | `D63F0000` |  |
| `@38` | svc | 0..65535 | `D4000001` |  |
| `@39` | csel | r, r, r, đk 0..15 | `9A800000` |  |
| `@40` | csinc | r, r, r, đk 0..15 | `9A800400` |  |
| `@41` | nop | - | `D503201F` |  |
| `@42` | adr | r, nhãn | `10000000` | ±1 MiB |
| `@43` | ands | r, r, r | `EA000000` |  |
| `@44` | bic | r, r, r | `8A200000` |  |
| `@45` | orn | r, r, r | `AA200000` |  |
| `@46` | eon | r, r, r | `CA200000` |  |
| `@47` | umulh | r, r, r | `9BC07C00` |  |
| `@48` | smulh | r, r, r | `9B407C00` |  |
| `@49` | rorv | r, r, r | `9AC02C00` |  |
| `@50` | lsl | r, r, 0..63 | `D3400000` | là ubfm d, n, #(-s mod 64), #(63-s) |
| `@51` | lsr | r, r, 0..63 | `D340FC00` | là ubfm d, n, #s, #63 |
| `@52` | asr | r, r, 0..63 | `9340FC00` | là sbfm d, n, #s, #63 |
| `@53` | csinv | r, r, r, đk 0..15 | `DA800000` |  |
| `@54` | csneg | r, r, r, đk 0..15 | `DA800400` |  |
| `@55` | tbz | r, 0..63, nhãn | `36000000` | ±32 KiB |
| `@56` | tbnz | r, 0..63, nhãn | `37000000` | ±32 KiB |
| `@57` | ldr | r, nhãn | `58000000` | nạp 64 bit tại nhãn, ±1 MiB, nhãn cách bội 4 |
| `@58` | ldr | r, [r±d] | `B9400000` | độ dời chia hết 4, 0..16380, thanh ghi W; sp: n |
| `@59` | str | r, [r±d] | `B9000000` | độ dời chia hết 4, 0..16380, thanh ghi W; sp: n |
| `@60` | ldrsw | r, [r±d] | `B9800000` | độ dời chia hết 4, 0..16380, thanh ghi X; sp: n |
| `@61` | ldrh | r, [r±d] | `79400000` | độ dời chia hết 2, 0..8190, thanh ghi W; sp: n |
| `@62` | strh | r, [r±d] | `79000000` | độ dời chia hết 2, 0..8190, thanh ghi W; sp: n |
| `@63` | ldrsh | r, [r±d] | `79800000` | độ dời chia hết 2, 0..8190, thanh ghi X; sp: n |
| `@64` | ldrsb | r, [r±d] | `39800000` | độ dời chia hết 1, 0..4095, thanh ghi X; sp: n |
| `@65` | ldr | r, r, r | `F8607800` | ô nhớ [n + m*8], thanh ghi X; sp: n |
| `@66` | str | r, r, r | `F8207800` | ô nhớ [n + m*8], thanh ghi X; sp: n |
| `@67` | ldrb | r, r, r | `38606800` | ô nhớ [n + m], thanh ghi W; sp: n |
| `@68` | strb | r, r, r | `38206800` | ô nhớ [n + m], thanh ghi W; sp: n |
| `@69` | str | r, [r±d] | `F8000C00` | độ dời -256..255; ghi lại trước / pre-index; sp: n |
| `@70` | ldr | r, [r±d] | `F8400400` | độ dời -256..255; ghi lại sau / post-index; sp: n |
| `@71` | clz | r, r | `DAC01000` |  |
| `@72` | rbit | r, r | `DAC00000` |  |
| `@73` | rev | r, r | `DAC00C00` |  |
