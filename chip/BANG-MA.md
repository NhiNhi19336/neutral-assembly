# Bảng mã chip / Chip opcode tables

Tệp này sinh bằng `node chip/tools/tao-bang.js`, đừng sửa tay. / Generated, do not edit by hand.

Mỗi chip một bảng riêng. Chương trình viết bằng bảng x86-64 không chạy trên ARM64 và ngược lại.
Each chip has its own table. A program written with one table does not run on the other chip.

## x86-64 (391 dạng / forms)

`r/m` là thanh ghi (0..15) hoặc ô nhớ `[r+d]`, mã hóa luôn bằng disp32. `W` = tiền tố REX.W (0x48, cộng bit R/B khi dùng r8..r15).
`r/m` is a register (0..15) or memory `[r+d]`, always encoded with disp32. `W` = REX.W prefix.
Ô nhớ còn viết được `[r+i*s+d]` (s = 1, 2, 4, 8; i khác 4), mã hóa bằng SIB + disp32, ở mọi dạng có ô nhớ. / Memory may also be `[r+i*s+d]` (SIB + disp32).
Dạng 32 bit có số `@256:…`: mã máy như dạng 64 bit nhưng không có REX.W. Số thực: số gồm cả tiền tố (F2, F3, 66), REX nằm giữa tiền tố và 0F.
Dạng 16 bit có số `@102:…`: thêm tiền tố 66 (102), 48 bit cao của thanh ghi đích giữ nguyên. Dạng SSE2 128 bit cũng mang đúng byte tiền tố. / 16-bit forms add the 66 prefix and keep the upper 48 bits.
Ô nhớ tại nhãn: `[nhãn]`, `[nhãn+d]`, mã hóa theo khoảng cách từ cuối lệnh (RIP). / Memory may also be `[label+d]` (RIP-relative).
32-bit forms are numbered `@256:…`. Scalar float forms include their prefix byte in the number.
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
| `@184` | movabs | r, imm64 \| nhãn | `W B8+r io` |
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
| `@255:2` | call | r/m | `FF /2 (REX khi cần)` |
| `@255:4` | jmp | r/m | `FF /4 (REX khi cần)` |
| `@105` | imul | r, r/m, imm32 | `W 69 /r id` |
| `@107` | imul | r, r/m, imm8 | `W 6B /r ib` |
| `@247:0` | test | r/m, imm32 | `W F7 /0 id` |
| `@104` | push | imm32 | `68 id` |
| `@106` | push | imm8 | `6A ib` |
| `@201` | leave | - | `C9` |
| `@256:1` | add (32 bit) | r/m, r | `R 01 /r` |
| `@256:9` | or (32 bit) | r/m, r | `R 09 /r` |
| `@256:33` | and (32 bit) | r/m, r | `R 21 /r` |
| `@256:41` | sub (32 bit) | r/m, r | `R 29 /r` |
| `@256:49` | xor (32 bit) | r/m, r | `R 31 /r` |
| `@256:57` | cmp (32 bit) | r/m, r | `R 39 /r` |
| `@256:133` | test (32 bit) | r/m, r | `R 85 /r` |
| `@256:137` | mov (32 bit) | r/m, r | `R 89 /r` |
| `@256:139` | mov (32 bit) | r, r/m | `R 8B /r` |
| `@256:141` | lea (32 bit) | r, [r±d] | `R 8D /r` |
| `@256:15:175` | imul (32 bit) | r, r/m | `R 0F AF /r` |
| `@256:129:0` | add (32 bit) | r/m, imm32 | `R 81 /0 id` |
| `@256:129:1` | or (32 bit) | r/m, imm32 | `R 81 /1 id` |
| `@256:129:4` | and (32 bit) | r/m, imm32 | `R 81 /4 id` |
| `@256:129:5` | sub (32 bit) | r/m, imm32 | `R 81 /5 id` |
| `@256:129:6` | xor (32 bit) | r/m, imm32 | `R 81 /6 id` |
| `@256:129:7` | cmp (32 bit) | r/m, imm32 | `R 81 /7 id` |
| `@256:131:0` | add (32 bit) | r/m, imm8 | `R 83 /0 ib` |
| `@256:131:1` | or (32 bit) | r/m, imm8 | `R 83 /1 ib` |
| `@256:131:4` | and (32 bit) | r/m, imm8 | `R 83 /4 ib` |
| `@256:131:5` | sub (32 bit) | r/m, imm8 | `R 83 /5 ib` |
| `@256:131:6` | xor (32 bit) | r/m, imm8 | `R 83 /6 ib` |
| `@256:131:7` | cmp (32 bit) | r/m, imm8 | `R 83 /7 ib` |
| `@256:199:0` | mov (32 bit) | r/m, imm32 | `R C7 /0 id` |
| `@256:193:4` | shl (32 bit) | r/m, 0..63 | `R C1 /4 ib` |
| `@256:193:5` | shr (32 bit) | r/m, 0..63 | `R C1 /5 ib` |
| `@256:193:7` | sar (32 bit) | r/m, 0..63 | `R C1 /7 ib` |
| `@256:247:2` | not (32 bit) | r/m | `R F7 /2` |
| `@256:247:3` | neg (32 bit) | r/m | `R F7 /3` |
| `@256:247:6` | div (32 bit) | r/m | `R F7 /6` |
| `@256:247:7` | idiv (32 bit) | r/m | `R F7 /7` |
| `@256:3` | add (32 bit) | r, r/m | `R 03 /r` |
| `@256:11` | or (32 bit) | r, r/m | `R 0B /r` |
| `@256:19` | adc (32 bit) | r, r/m | `R 13 /r` |
| `@256:27` | sbb (32 bit) | r, r/m | `R 1B /r` |
| `@256:35` | and (32 bit) | r, r/m | `R 23 /r` |
| `@256:43` | sub (32 bit) | r, r/m | `R 2B /r` |
| `@256:51` | xor (32 bit) | r, r/m | `R 33 /r` |
| `@256:59` | cmp (32 bit) | r, r/m | `R 3B /r` |
| `@256:17` | adc (32 bit) | r/m, r | `R 11 /r` |
| `@256:25` | sbb (32 bit) | r/m, r | `R 19 /r` |
| `@256:129:2` | adc (32 bit) | r/m, imm32 | `R 81 /2 id` |
| `@256:129:3` | sbb (32 bit) | r/m, imm32 | `R 81 /3 id` |
| `@256:131:2` | adc (32 bit) | r/m, imm8 | `R 83 /2 ib` |
| `@256:131:3` | sbb (32 bit) | r/m, imm8 | `R 83 /3 ib` |
| `@256:15:182` | movzx (32 bit) | r, r/m8 | `R 0F B6 /r` |
| `@256:15:183` | movzx (32 bit) | r, r/m16 | `R 0F B7 /r` |
| `@256:15:190` | movsx (32 bit) | r, r/m8 | `R 0F BE /r` |
| `@256:15:191` | movsx (32 bit) | r, r/m16 | `R 0F BF /r` |
| `@256:15:64` | cmovo (32 bit) | r, r/m | `R 0F 40 /r` |
| `@256:15:65` | cmovno (32 bit) | r, r/m | `R 0F 41 /r` |
| `@256:15:66` | cmovb (32 bit) | r, r/m | `R 0F 42 /r` |
| `@256:15:67` | cmovae (32 bit) | r, r/m | `R 0F 43 /r` |
| `@256:15:68` | cmove (32 bit) | r, r/m | `R 0F 44 /r` |
| `@256:15:69` | cmovne (32 bit) | r, r/m | `R 0F 45 /r` |
| `@256:15:70` | cmovbe (32 bit) | r, r/m | `R 0F 46 /r` |
| `@256:15:71` | cmova (32 bit) | r, r/m | `R 0F 47 /r` |
| `@256:15:72` | cmovs (32 bit) | r, r/m | `R 0F 48 /r` |
| `@256:15:73` | cmovns (32 bit) | r, r/m | `R 0F 49 /r` |
| `@256:15:74` | cmovp (32 bit) | r, r/m | `R 0F 4A /r` |
| `@256:15:75` | cmovnp (32 bit) | r, r/m | `R 0F 4B /r` |
| `@256:15:76` | cmovl (32 bit) | r, r/m | `R 0F 4C /r` |
| `@256:15:77` | cmovge (32 bit) | r, r/m | `R 0F 4D /r` |
| `@256:15:78` | cmovle (32 bit) | r, r/m | `R 0F 4E /r` |
| `@256:15:79` | cmovg (32 bit) | r, r/m | `R 0F 4F /r` |
| `@256:193:0` | rol (32 bit) | r/m, 0..63 | `R C1 /0 ib` |
| `@256:193:1` | ror (32 bit) | r/m, 0..63 | `R C1 /1 ib` |
| `@256:211:0` | rol (32 bit) | r/m, cl | `R D3 /0` |
| `@256:211:1` | ror (32 bit) | r/m, cl | `R D3 /1` |
| `@256:211:4` | shl (32 bit) | r/m, cl | `R D3 /4` |
| `@256:211:5` | shr (32 bit) | r/m, cl | `R D3 /5` |
| `@256:211:7` | sar (32 bit) | r/m, cl | `R D3 /7` |
| `@256:255:0` | inc (32 bit) | r/m | `R FF /0` |
| `@256:255:1` | dec (32 bit) | r/m | `R FF /1` |
| `@256:247:4` | mul (32 bit) | r/m | `R F7 /4` |
| `@256:247:5` | imul (32 bit) | r/m | `R F7 /5` |
| `@256:105` | imul (32 bit) | r, r/m, imm32 | `R 69 /r id` |
| `@256:107` | imul (32 bit) | r, r/m, imm8 | `R 6B /r ib` |
| `@256:247:0` | test (32 bit) | r/m, imm32 | `R F7 /0 id` |
| `@256:184` | mov (32 bit) | r, imm32 (có hay không dấu) | `B8+r id` |
| `@256:153` | cdq (32 bit) | - | `99` |
| `@242:15:16` | movsd | xmm, xmm \| [r±d] | `F2 R 0F 10 /r` |
| `@242:15:17` | movsd | xmm \| [r±d], xmm | `F2 R 0F 11 /r` |
| `@242:15:88` | addsd | xmm, xmm \| [r±d] | `F2 R 0F 58 /r` |
| `@242:15:89` | mulsd | xmm, xmm \| [r±d] | `F2 R 0F 59 /r` |
| `@242:15:92` | subsd | xmm, xmm \| [r±d] | `F2 R 0F 5C /r` |
| `@242:15:94` | divsd | xmm, xmm \| [r±d] | `F2 R 0F 5E /r` |
| `@242:15:81` | sqrtsd | xmm, xmm \| [r±d] | `F2 R 0F 51 /r` |
| `@242:15:93` | minsd | xmm, xmm \| [r±d] | `F2 R 0F 5D /r` |
| `@242:15:95` | maxsd | xmm, xmm \| [r±d] | `F2 R 0F 5F /r` |
| `@242:15:90` | cvtsd2ss | xmm, xmm \| [r±d] | `F2 R 0F 5A /r` |
| `@242:15:42` | cvtsi2sdq | xmm, r/m | `F2 W 0F 2A /r` |
| `@242:15:44` | cvttsd2si | r, xmm \| [r±d] | `F2 W 0F 2C /r` |
| `@242:15:45` | cvtsd2si | r, xmm \| [r±d] | `F2 W 0F 2D /r` |
| `@243:15:16` | movss | xmm, xmm \| [r±d] | `F3 R 0F 10 /r` |
| `@243:15:17` | movss | xmm \| [r±d], xmm | `F3 R 0F 11 /r` |
| `@243:15:88` | addss | xmm, xmm \| [r±d] | `F3 R 0F 58 /r` |
| `@243:15:89` | mulss | xmm, xmm \| [r±d] | `F3 R 0F 59 /r` |
| `@243:15:92` | subss | xmm, xmm \| [r±d] | `F3 R 0F 5C /r` |
| `@243:15:94` | divss | xmm, xmm \| [r±d] | `F3 R 0F 5E /r` |
| `@243:15:81` | sqrtss | xmm, xmm \| [r±d] | `F3 R 0F 51 /r` |
| `@243:15:93` | minss | xmm, xmm \| [r±d] | `F3 R 0F 5D /r` |
| `@243:15:95` | maxss | xmm, xmm \| [r±d] | `F3 R 0F 5F /r` |
| `@243:15:90` | cvtss2sd | xmm, xmm \| [r±d] | `F3 R 0F 5A /r` |
| `@243:15:42` | cvtsi2ssq | xmm, r/m | `F3 W 0F 2A /r` |
| `@243:15:44` | cvttss2si | r, xmm \| [r±d] | `F3 W 0F 2C /r` |
| `@102:15:46` | ucomisd | xmm, xmm \| [r±d] | `66 R 0F 2E /r` |
| `@102:15:47` | comisd | xmm, xmm \| [r±d] | `66 R 0F 2F /r` |
| `@102:15:87` | xorpd | xmm, xmm \| [r±d] | `66 R 0F 57 /r` |
| `@102:15:84` | andpd | xmm, xmm \| [r±d] | `66 R 0F 54 /r` |
| `@102:15:110` | movq | xmm, r | `66 W 0F 6E /r` |
| `@102:15:126` | movq | r, xmm | `66 W 0F 7E /r` |
| `@15:46` | ucomiss | xmm, xmm \| [r±d] | `R 0F 2E /r` |
| `@15:47` | comiss | xmm, xmm \| [r±d] | `R 0F 2F /r` |
| `@15:87` | xorps | xmm, xmm \| [r±d] | `R 0F 57 /r` |
| `@102:1` | add (16 bit) | r/m, r | `66 R 01 /r` |
| `@102:9` | or (16 bit) | r/m, r | `66 R 09 /r` |
| `@102:33` | and (16 bit) | r/m, r | `66 R 21 /r` |
| `@102:41` | sub (16 bit) | r/m, r | `66 R 29 /r` |
| `@102:49` | xor (16 bit) | r/m, r | `66 R 31 /r` |
| `@102:57` | cmp (16 bit) | r/m, r | `66 R 39 /r` |
| `@102:133` | test (16 bit) | r/m, r | `66 R 85 /r` |
| `@102:137` | mov (16 bit) | r/m, r | `66 R 89 /r` |
| `@102:139` | mov (16 bit) | r, r/m | `66 R 8B /r` |
| `@102:141` | lea (16 bit) | r, [r±d] | `66 R 8D /r` |
| `@102:15:175` | imul (16 bit) | r, r/m | `66 R 0F AF /r` |
| `@102:129:0` | add (16 bit) | r/m, imm16 (có hay không dấu) | `66 R 81 /0 iw` |
| `@102:129:1` | or (16 bit) | r/m, imm16 (có hay không dấu) | `66 R 81 /1 iw` |
| `@102:129:4` | and (16 bit) | r/m, imm16 (có hay không dấu) | `66 R 81 /4 iw` |
| `@102:129:5` | sub (16 bit) | r/m, imm16 (có hay không dấu) | `66 R 81 /5 iw` |
| `@102:129:6` | xor (16 bit) | r/m, imm16 (có hay không dấu) | `66 R 81 /6 iw` |
| `@102:129:7` | cmp (16 bit) | r/m, imm16 (có hay không dấu) | `66 R 81 /7 iw` |
| `@102:131:0` | add (16 bit) | r/m, imm8 | `66 R 83 /0 ib` |
| `@102:131:1` | or (16 bit) | r/m, imm8 | `66 R 83 /1 ib` |
| `@102:131:4` | and (16 bit) | r/m, imm8 | `66 R 83 /4 ib` |
| `@102:131:5` | sub (16 bit) | r/m, imm8 | `66 R 83 /5 ib` |
| `@102:131:6` | xor (16 bit) | r/m, imm8 | `66 R 83 /6 ib` |
| `@102:131:7` | cmp (16 bit) | r/m, imm8 | `66 R 83 /7 ib` |
| `@102:199:0` | mov (16 bit) | r/m, imm16 (có hay không dấu) | `66 R C7 /0 iw` |
| `@102:193:4` | shl (16 bit) | r/m, 0..63 | `66 R C1 /4 ib` |
| `@102:193:5` | shr (16 bit) | r/m, 0..63 | `66 R C1 /5 ib` |
| `@102:193:7` | sar (16 bit) | r/m, 0..63 | `66 R C1 /7 ib` |
| `@102:247:2` | not (16 bit) | r/m | `66 R F7 /2` |
| `@102:247:3` | neg (16 bit) | r/m | `66 R F7 /3` |
| `@102:247:6` | div (16 bit) | r/m | `66 R F7 /6` |
| `@102:247:7` | idiv (16 bit) | r/m | `66 R F7 /7` |
| `@102:3` | add (16 bit) | r, r/m | `66 R 03 /r` |
| `@102:11` | or (16 bit) | r, r/m | `66 R 0B /r` |
| `@102:19` | adc (16 bit) | r, r/m | `66 R 13 /r` |
| `@102:27` | sbb (16 bit) | r, r/m | `66 R 1B /r` |
| `@102:35` | and (16 bit) | r, r/m | `66 R 23 /r` |
| `@102:43` | sub (16 bit) | r, r/m | `66 R 2B /r` |
| `@102:51` | xor (16 bit) | r, r/m | `66 R 33 /r` |
| `@102:59` | cmp (16 bit) | r, r/m | `66 R 3B /r` |
| `@102:17` | adc (16 bit) | r/m, r | `66 R 11 /r` |
| `@102:25` | sbb (16 bit) | r/m, r | `66 R 19 /r` |
| `@102:129:2` | adc (16 bit) | r/m, imm16 (có hay không dấu) | `66 R 81 /2 iw` |
| `@102:129:3` | sbb (16 bit) | r/m, imm16 (có hay không dấu) | `66 R 81 /3 iw` |
| `@102:131:2` | adc (16 bit) | r/m, imm8 | `66 R 83 /2 ib` |
| `@102:131:3` | sbb (16 bit) | r/m, imm8 | `66 R 83 /3 ib` |
| `@102:15:182` | movzx (16 bit) | r, r/m8 | `66 R 0F B6 /r` |
| `@102:15:190` | movsx (16 bit) | r, r/m8 | `66 R 0F BE /r` |
| `@102:15:64` | cmovo (16 bit) | r, r/m | `66 R 0F 40 /r` |
| `@102:15:65` | cmovno (16 bit) | r, r/m | `66 R 0F 41 /r` |
| `@102:15:66` | cmovb (16 bit) | r, r/m | `66 R 0F 42 /r` |
| `@102:15:67` | cmovae (16 bit) | r, r/m | `66 R 0F 43 /r` |
| `@102:15:68` | cmove (16 bit) | r, r/m | `66 R 0F 44 /r` |
| `@102:15:69` | cmovne (16 bit) | r, r/m | `66 R 0F 45 /r` |
| `@102:15:70` | cmovbe (16 bit) | r, r/m | `66 R 0F 46 /r` |
| `@102:15:71` | cmova (16 bit) | r, r/m | `66 R 0F 47 /r` |
| `@102:15:72` | cmovs (16 bit) | r, r/m | `66 R 0F 48 /r` |
| `@102:15:73` | cmovns (16 bit) | r, r/m | `66 R 0F 49 /r` |
| `@102:15:74` | cmovp (16 bit) | r, r/m | `66 R 0F 4A /r` |
| `@102:15:75` | cmovnp (16 bit) | r, r/m | `66 R 0F 4B /r` |
| `@102:15:76` | cmovl (16 bit) | r, r/m | `66 R 0F 4C /r` |
| `@102:15:77` | cmovge (16 bit) | r, r/m | `66 R 0F 4D /r` |
| `@102:15:78` | cmovle (16 bit) | r, r/m | `66 R 0F 4E /r` |
| `@102:15:79` | cmovg (16 bit) | r, r/m | `66 R 0F 4F /r` |
| `@102:193:0` | rol (16 bit) | r/m, 0..63 | `66 R C1 /0 ib` |
| `@102:193:1` | ror (16 bit) | r/m, 0..63 | `66 R C1 /1 ib` |
| `@102:211:0` | rol (16 bit) | r/m, cl | `66 R D3 /0` |
| `@102:211:1` | ror (16 bit) | r/m, cl | `66 R D3 /1` |
| `@102:211:4` | shl (16 bit) | r/m, cl | `66 R D3 /4` |
| `@102:211:5` | shr (16 bit) | r/m, cl | `66 R D3 /5` |
| `@102:211:7` | sar (16 bit) | r/m, cl | `66 R D3 /7` |
| `@102:255:0` | inc (16 bit) | r/m | `66 R FF /0` |
| `@102:255:1` | dec (16 bit) | r/m | `66 R FF /1` |
| `@102:247:4` | mul (16 bit) | r/m | `66 R F7 /4` |
| `@102:247:5` | imul (16 bit) | r/m | `66 R F7 /5` |
| `@102:105` | imul (16 bit) | r, r/m, imm16 (có hay không dấu) | `66 R 69 /r iw` |
| `@102:107` | imul (16 bit) | r, r/m, imm8 | `66 R 6B /r ib` |
| `@102:247:0` | test (16 bit) | r/m, imm16 (có hay không dấu) | `66 R F7 /0 iw` |
| `@102:184` | mov (16 bit) | r, imm16 (có hay không dấu) | `66 B8+r iw` |
| `@102:153` | cwd (16 bit) | - | `66 99` |
| `@243:15:111` | movdqu (128 bit) | xmm, xmm \| [r±d] | `F3 R 0F 6F /r` |
| `@243:15:127` | movdqu (128 bit) | xmm \| [r±d], xmm | `F3 R 0F 7F /r` |
| `@102:15:111` | movdqa (128 bit) | xmm, xmm \| [r±d] | `66 R 0F 6F /r` |
| `@102:15:127` | movdqa (128 bit) | xmm \| [r±d], xmm | `66 R 0F 7F /r` |
| `@102:15:108` | punpcklqdq (128 bit) | xmm, xmm \| [r±d] | `66 R 0F 6C /r` |
| `@102:15:109` | punpckhqdq (128 bit) | xmm, xmm \| [r±d] | `66 R 0F 6D /r` |
| `@102:15:252` | paddb (128 bit) | xmm, xmm \| [r±d] | `66 R 0F FC /r` |
| `@102:15:253` | paddw (128 bit) | xmm, xmm \| [r±d] | `66 R 0F FD /r` |
| `@102:15:254` | paddd (128 bit) | xmm, xmm \| [r±d] | `66 R 0F FE /r` |
| `@102:15:212` | paddq (128 bit) | xmm, xmm \| [r±d] | `66 R 0F D4 /r` |
| `@102:15:248` | psubb (128 bit) | xmm, xmm \| [r±d] | `66 R 0F F8 /r` |
| `@102:15:249` | psubw (128 bit) | xmm, xmm \| [r±d] | `66 R 0F F9 /r` |
| `@102:15:250` | psubd (128 bit) | xmm, xmm \| [r±d] | `66 R 0F FA /r` |
| `@102:15:251` | psubq (128 bit) | xmm, xmm \| [r±d] | `66 R 0F FB /r` |
| `@102:15:213` | pmullw (128 bit) | xmm, xmm \| [r±d] | `66 R 0F D5 /r` |
| `@102:15:244` | pmuludq (128 bit) | xmm, xmm \| [r±d] | `66 R 0F F4 /r` |
| `@102:15:219` | pand (128 bit) | xmm, xmm \| [r±d] | `66 R 0F DB /r` |
| `@102:15:223` | pandn (128 bit) | xmm, xmm \| [r±d] | `66 R 0F DF /r` |
| `@102:15:235` | por (128 bit) | xmm, xmm \| [r±d] | `66 R 0F EB /r` |
| `@102:15:239` | pxor (128 bit) | xmm, xmm \| [r±d] | `66 R 0F EF /r` |
| `@102:15:116` | pcmpeqb (128 bit) | xmm, xmm \| [r±d] | `66 R 0F 74 /r` |
| `@102:15:117` | pcmpeqw (128 bit) | xmm, xmm \| [r±d] | `66 R 0F 75 /r` |
| `@102:15:118` | pcmpeqd (128 bit) | xmm, xmm \| [r±d] | `66 R 0F 76 /r` |
| `@102:15:100` | pcmpgtb (128 bit) | xmm, xmm \| [r±d] | `66 R 0F 64 /r` |
| `@102:15:101` | pcmpgtw (128 bit) | xmm, xmm \| [r±d] | `66 R 0F 65 /r` |
| `@102:15:102` | pcmpgtd (128 bit) | xmm, xmm \| [r±d] | `66 R 0F 66 /r` |
| `@102:15:88` | addpd (128 bit) | xmm, xmm \| [r±d] | `66 R 0F 58 /r` |
| `@102:15:89` | mulpd (128 bit) | xmm, xmm \| [r±d] | `66 R 0F 59 /r` |
| `@102:15:92` | subpd (128 bit) | xmm, xmm \| [r±d] | `66 R 0F 5C /r` |
| `@102:15:94` | divpd (128 bit) | xmm, xmm \| [r±d] | `66 R 0F 5E /r` |
| `@102:15:81` | sqrtpd (128 bit) | xmm, xmm \| [r±d] | `66 R 0F 51 /r` |
| `@15:88` | addps (128 bit) | xmm, xmm \| [r±d] | `R 0F 58 /r` |
| `@15:89` | mulps (128 bit) | xmm, xmm \| [r±d] | `R 0F 59 /r` |
| `@15:92` | subps (128 bit) | xmm, xmm \| [r±d] | `R 0F 5C /r` |
| `@15:94` | divps (128 bit) | xmm, xmm \| [r±d] | `R 0F 5E /r` |
| `@15:81` | sqrtps (128 bit) | xmm, xmm \| [r±d] | `R 0F 51 /r` |
| `@8` | or | r/m8, r8 | `R 08 /r` |
| `@32` | and | r/m8, r8 | `R 20 /r` |
| `@246:0` | test | r/m8, imm8 | `R F6 /0 ib` |
| `@135` | xchg | r/m, r | `W 87 /r` |
| `@256:135` | xchg (32 bit) | r/m, r | `R 87 /r` |
| `@15:188` | bsf | r, r/m | `W 0F BC /r` |
| `@256:15:188` | bsf (32 bit) | r, r/m | `R 0F BC /r` |
| `@15:189` | bsr | r, r/m | `W 0F BD /r` |
| `@256:15:189` | bsr (32 bit) | r, r/m | `R 0F BD /r` |
| `@243:15:184` | popcnt | r, r/m | `F3 W 0F B8 /r` |
| `@256:243:15:184` | popcnt (32 bit) | r, r/m | `F3 R 0F B8 /r` |
| `@15:186:7` | btc | r/m, 0..63 | `W 0F BA /7 ib` |
| `@15:40` | movaps | xmm, xmm \| [r±d] | `R 0F 28 /r` |
| `@15:84` | andps | xmm, xmm \| [r±d] | `R 0F 54 /r` |
| `@15:86` | orps | xmm, xmm \| [r±d] | `R 0F 56 /r` |
| `@102:15:86` | orpd | xmm, xmm \| [r±d] | `66 R 0F 56 /r` |
| `@102:15:58:10` | roundss | xmm, xmm \| [r±d], imm8 | `66 R 0F 3A 0A /r ib` |
| `@102:15:58:11` | roundsd | xmm, xmm \| [r±d], imm8 | `66 R 0F 3A 0B /r ib` |
| `@256:242:15:42` | cvtsi2sdl (32 bit) | xmm, r/m | `F2 R 0F 2A /r` |
| `@256:243:15:42` | cvtsi2ssl (32 bit) | xmm, r/m | `F3 R 0F 2A /r` |
| `@256:242:15:44` | cvttsd2si (32 bit) | r, xmm \| [r±d] | `F2 R 0F 2C /r` |
| `@256:243:15:44` | cvttss2si (32 bit) | r, xmm \| [r±d] | `F3 R 0F 2C /r` |
| `@256:102:15:110` | movd (32 bit) | xmm, r | `66 R 0F 6E /r` |
| `@256:102:15:126` | movd (32 bit) | r, xmm | `66 R 0F 7E /r` |
| `@243:164` | rep movsb | - | `F3 A4` |
| `@243:165` | rep movsq | - | `F3 48 A5` |
| `@243:170` | rep stosb | - | `F3 AA` |
| `@243:171` | rep stosq | - | `F3 48 AB` |
| `@252` | cld | - | `FC` |
| `@253` | std | - | `FD` |
| `@15:11` | ud2 | - | `0F 0B` |

## ARM64 (146 dạng / forms)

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
| `@74` | add | r, r, r | `0B000000` | 32 bit, thanh ghi W |
| `@75` | sub | r, r, r | `4B000000` | 32 bit, thanh ghi W |
| `@76` | adds | r, r, r | `2B000000` | 32 bit, thanh ghi W |
| `@77` | subs | r, r, r | `6B000000` | 32 bit, thanh ghi W |
| `@78` | and | r, r, r | `0A000000` | 32 bit, thanh ghi W |
| `@79` | orr | r, r, r | `2A000000` | 32 bit, thanh ghi W |
| `@80` | eor | r, r, r | `4A000000` | 32 bit, thanh ghi W |
| `@81` | add | r, r, 0..4095 | `11000000` | 32 bit, thanh ghi W; sp: d, n |
| `@82` | sub | r, r, 0..4095 | `51000000` | 32 bit, thanh ghi W; sp: d, n |
| `@83` | adds | r, r, 0..4095 | `31000000` | 32 bit, thanh ghi W; sp: n |
| `@84` | subs | r, r, 0..4095 | `71000000` | 32 bit, thanh ghi W; sp: n |
| `@85` | movz | r, 0..65535, 0/16/32/48 | `52800000` | 32 bit, thanh ghi W; dịch 0 hay 16 |
| `@86` | movk | r, 0..65535, 0/16/32/48 | `72800000` | 32 bit, thanh ghi W; dịch 0 hay 16 |
| `@87` | movn | r, 0..65535, 0/16/32/48 | `12800000` | 32 bit, thanh ghi W; dịch 0 hay 16 |
| `@88` | madd | r, r, r, r | `1B000000` | 32 bit, thanh ghi W |
| `@89` | msub | r, r, r, r | `1B008000` | 32 bit, thanh ghi W |
| `@90` | sdiv | r, r, r | `1AC00C00` | 32 bit, thanh ghi W |
| `@91` | udiv | r, r, r | `1AC00800` | 32 bit, thanh ghi W |
| `@92` | lslv | r, r, r | `1AC02000` | 32 bit, thanh ghi W |
| `@93` | lsrv | r, r, r | `1AC02400` | 32 bit, thanh ghi W |
| `@94` | asrv | r, r, r | `1AC02800` | 32 bit, thanh ghi W |
| `@95` | cbz | r, nhãn | `34000000` | 32 bit, thanh ghi W; ±1 MiB, nhãn cách bội 4 |
| `@96` | cbnz | r, nhãn | `35000000` | 32 bit, thanh ghi W; ±1 MiB, nhãn cách bội 4 |
| `@97` | csel | r, r, r, đk 0..15 | `1A800000` | 32 bit, thanh ghi W |
| `@98` | csinc | r, r, r, đk 0..15 | `1A800400` | 32 bit, thanh ghi W |
| `@99` | ands | r, r, r | `6A000000` | 32 bit, thanh ghi W |
| `@100` | bic | r, r, r | `0A200000` | 32 bit, thanh ghi W |
| `@101` | orn | r, r, r | `2A200000` | 32 bit, thanh ghi W |
| `@102` | eon | r, r, r | `4A200000` | 32 bit, thanh ghi W |
| `@103` | rorv | r, r, r | `1AC02C00` | 32 bit, thanh ghi W |
| `@104` | lsl | r, r, 0..63 | `53000000` | 32 bit, thanh ghi W; s 0..31; là ubfm d, n, #(-s mod 32), #(31-s) |
| `@105` | lsr | r, r, 0..63 | `53007C00` | 32 bit, thanh ghi W; s 0..31; là ubfm d, n, #s, #31 |
| `@106` | asr | r, r, 0..63 | `13007C00` | 32 bit, thanh ghi W; s 0..31; là sbfm d, n, #s, #31 |
| `@107` | csinv | r, r, r, đk 0..15 | `5A800000` | 32 bit, thanh ghi W |
| `@108` | csneg | r, r, r, đk 0..15 | `5A800400` | 32 bit, thanh ghi W |
| `@109` | clz | r, r | `5AC01000` | 32 bit, thanh ghi W |
| `@110` | rbit | r, r | `5AC00000` | 32 bit, thanh ghi W |
| `@111` | rev | r, r | `5AC00800` | 32 bit, thanh ghi W |
| `@112` | fmov | r, r | `1E604000` | thanh ghi: D, D |
| `@113` | fadd | r, r, r | `1E602800` | thanh ghi: D, D, D |
| `@114` | fsub | r, r, r | `1E603800` | thanh ghi: D, D, D |
| `@115` | fmul | r, r, r | `1E600800` | thanh ghi: D, D, D |
| `@116` | fdiv | r, r, r | `1E601800` | thanh ghi: D, D, D |
| `@117` | fsqrt | r, r | `1E61C000` | thanh ghi: D, D |
| `@118` | fabs | r, r | `1E60C000` | thanh ghi: D, D |
| `@119` | fneg | r, r | `1E614000` | thanh ghi: D, D |
| `@120` | fmin | r, r, r | `1E605800` | thanh ghi: D, D, D |
| `@121` | fmax | r, r, r | `1E604800` | thanh ghi: D, D, D |
| `@122` | fcmp | r, r | `1E602000` | thanh ghi: D, D |
| `@123` | fmov | r, r | `9E670000` | thanh ghi: D, X |
| `@124` | fmov | r, r | `9E660000` | thanh ghi: X, D |
| `@125` | scvtf | r, r | `9E620000` | thanh ghi: D, X |
| `@126` | fcvtzs | r, r | `9E780000` | thanh ghi: X, D |
| `@127` | ucvtf | r, r | `9E630000` | thanh ghi: D, X |
| `@128` | fcvtzu | r, r | `9E790000` | thanh ghi: X, D |
| `@129` | fcvt | r, r | `1E22C000` | thanh ghi: D, S |
| `@130` | fcvt | r, r | `1E624000` | thanh ghi: S, D |
| `@131` | fmov | r, r | `1E204000` | thanh ghi: S, S |
| `@132` | fadd | r, r, r | `1E202800` | thanh ghi: S, S, S |
| `@133` | fsub | r, r, r | `1E203800` | thanh ghi: S, S, S |
| `@134` | fmul | r, r, r | `1E200800` | thanh ghi: S, S, S |
| `@135` | fdiv | r, r, r | `1E201800` | thanh ghi: S, S, S |
| `@136` | fsqrt | r, r | `1E21C000` | thanh ghi: S, S |
| `@137` | fcmp | r, r | `1E202000` | thanh ghi: S, S |
| `@138` | fmov | r, r | `1E270000` | thanh ghi: S, W |
| `@139` | fmov | r, r | `1E260000` | thanh ghi: W, S |
| `@140` | scvtf | r, r | `1E220000` | thanh ghi: S, W |
| `@141` | fcvtzs | r, r | `1E380000` | thanh ghi: W, S |
| `@142` | fcsel | r, r, r, đk 0..15 | `1E600C00` | thanh ghi: D, D, D |
| `@143` | ldr | r, [r±d] | `FD400000` | độ dời chia hết 8, 0..32760, thanh ghi D; sp: n |
| `@144` | str | r, [r±d] | `FD000000` | độ dời chia hết 8, 0..32760, thanh ghi D; sp: n |
| `@145` | ldr | r, [r±d] | `BD400000` | độ dời chia hết 4, 0..16380, thanh ghi S; sp: n |
| `@146` | str | r, [r±d] | `BD000000` | độ dời chia hết 4, 0..16380, thanh ghi S; sp: n |
