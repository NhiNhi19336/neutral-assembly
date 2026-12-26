# verilog/rieng/: mạch riêng cho từng bài

Hai cách đưa một bài `@_x` xuống phần cứng gọn hơn lõi chung ở `verilog/`. Thử nghiệm nhỏ, **không phải bộ tổng hợp mức cao (HLS) đa dụng**; mã `@` và cú pháp không đổi.
Two ways to take an `@_x` program to hardware more tightly than the general core in `verilog/`. A small experiment, **not a general high-level synthesis tool**; the `@` codes and the syntax are unchanged.

```
node verilog/rieng/cat.js  tệp.lenh [hàm] > loi-rieng.v     # nấc 1 / level 1
node verilog/rieng/dich.js tệp.lenh hàm   > mach.v          # nấc 2 / level 2
node verilog/rieng/chay.js [số bài]                         # so với Node / compare with Node
node verilog/rieng/chay.js hinh-thuc                        # Yosys chứng biểu thức / prove the expressions
node verilog/rieng/chay.js do                               # đo, cần nextpnr-ice40 / measure
```

| Nấc / level | Việc / what it does | Tập / subset |
|---|---|---|
| 1 `cat.js` | Đọc bài, bỏ khỏi lõi mạch của lệnh bài không dùng, chọn cỡ ROM và ngăn xếp vừa đủ. Vẫn là `atx_core` cùng cổng, nạp ROM như cũ / drops the circuits of unused ops and picks ROM and stack sizes; still `atx_core` with the same ports | Như lõi / same as the core |
| 2 `dich.js` | Biến một hàm thành máy trạng thái: không lõi, không ROM / turns one function into a state machine: no core, no ROM | i32, i64; khối, vòng, `if`, `br`, `br_if`, `br_table`, `return`, `select`, gọi trực tiếp không đệ quy (chép vào chỗ gọi) / plus direct non-recursive calls, copied in place |

Nấc 2 từ chối, có lý do: bộ nhớ, đệ quy, `call_indirect`, biến toàn cục, f32, f64, SIMD, hàm nhập, nhiều kết quả.
Level 2 refuses, with a reason: memory, recursion, `call_indirect`, globals, floats, SIMD, imports, multiple results.

## Cách làm / How

- **Nấc 1:** lõi không viết lại. Trong chữ của `chia.v`, `alu.v`, `loi.v`, mã không dùng `8'hXX` đổi thành `9'h1XX`, số mà `op` 8 bit không bao giờ bằng, nên Yosys tự bỏ mạch sau nó. Lõi gốc đổi chỗ nào `cat.js` cần thì nó báo lỗi, không đoán. Nạp nhầm bài dùng lệnh đã bỏ thì bẫy 6.
  The core is not rewritten: unused opcodes in its text become 9-bit constants the 8-bit `op` never equals. Loading a program that needs a dropped op traps 6.
- **Nấc 2:** đầu vòng và chỗ gộp nhánh là trạng thái; trong một trạng thái mọi phép là dây tổ hợp. Nhân, chia, đếm bit dùng chung một `atx_nhieu_nhip` của lõi; nhân với hằng có tối đa 3 bit 1 và chia không dấu cho lũy thừa của 2 thì một nhịp.
  Loop heads and joins are states; everything inside a state is combinational. Multiply, divide and bit counts share the core's multi-cycle unit; easy constants take one clock.

## Đã kiểm / Checked

Công cụ: Icarus Verilog 12.0, Yosys 0.33, Node 22. Bài thử: `tests/mach-rieng.test.js`.

- So với Node cả kết quả lẫn loại bẫy: mọi bài `verilog/bai/`, `vi-du/` trong tập, mọi phép i32, i64 với số biên, nhân chia với hằng, và hàm ngẫu nhiên (khối, vòng, `br_table`, gọi hàm, mã chết). Lượt dài (`chay.js 1500`): 73 838 lời gọi, 0 lệch. Trong bài thử: 27 758.
  Results and trap kinds against Node on every program in the subset, every integer op with edge values, constant multiply and divide, and random functions.
- Nấc 1 còn đúng **từng nhịp** như lõi chung (trừ lời gọi dài trên 200 000 nhịp, chỉ so với Node). / Level 1 also matches the general core clock for clock (calls over 200 000 clocks are compared with Node only).
- Yosys `sat`: 50 biểu thức một nhịp của nấc 2 bằng bộ tính `atx_alu` của lõi với **mọi** a, b. Phần trạng thái, rẽ nhánh và nhân, chia với hằng chỉ kiểm bằng mô phỏng, chưa chứng.
  The 50 single-clock expressions of level 2 equal the core's `atx_alu` for **all** a, b. Control flow and constant multiply/divide are simulated, not proven.
- Lỗi cài: bỏ từng mã bài cần khỏi nấc 1 (62) và bỏ từng lệnh ghi thanh ghi ở nấc 2 (23) đều bị bắt; bốn kiểu biểu thức sai đều làm phép chứng hỏng.
  Planted faults: dropping any needed opcode from level 1 (62) or any register write from level 2 (23) is caught; four kinds of wrong expression break the proof.

## Đo / Measured

iCE40-HX8K, Yosys 0.33, nextpnr 0.6, cùng cờ cho cả ba, tần số là trung vị 3 hạt giống. **Chưa chạy trên bo thật: MHz và µs là số ước.** Lõi chung ở đây dùng cùng cỡ ROM, ngăn xếp và cùng bản i32 hay i64 với nấc 1, nên chênh lệch là do bỏ mạch. Cả ba đều tính vỏ nối tiếp ít chân.
Same tools and flags for all three, median of 3 seeds. **Never run on a board: MHz and µs are estimates.** The general core uses the same sizes and the same i32 or i64 build as level 1. All three include a low-pin serial wrapper.

| Bài / program | Mạch / circuit | Ô logic / LC | RAM khối | Nhịp / clocks | MHz (ước) | µs |
|---|---|---|---|---|---|---|
| `fib(40)` | lõi chung cùng cỡ / general core, same sizes | 2300 | 8 | 1988 | 40.1 | 49.53 |
|  | nấc 1 / level 1 | 1028 | 5 | 1988 | 52.7 | 37.72 |
|  | nấc 2 / level 2 | 250 | 0 | 42 | 111.5 | 0.38 |
| `ucln(1836311903, 1134903170)` | lõi chung cùng cỡ / general core, same sizes | 2311 | 8 | 2655 | 38.7 | 68.57 |
|  | nấc 1 / level 1 | 1278 | 5 | 2655 | 47.3 | 56.08 |
|  | nấc 2 / level 2 | 507 | 0 | 1117 | 92.0 | 12.14 |
| `giai_thua(20)` | lõi chung cùng cỡ / general core, same sizes | 3213 | 9 | 1693 | 34.2 | 49.47 |
|  | nấc 1 / level 1 | 1658 | 7 | 1693 | 47.4 | 35.70 |
|  | nấc 2 / level 2 | 893 | 0 | 942 | 82.8 | 11.37 |
| `bam(200)` | lõi chung cùng cỡ / general core, same sizes | 3283 | 10 | 14883 | 34.0 | 438.38 |
|  | nấc 1 / level 1 | 1973 | 7 | 14883 | 47.1 | 316.26 |
|  | nấc 2 / level 2 | 371 | 0 | 202 | 118.7 | 1.70 |
| `mu_du(123456, 1000003, 2147483647)` | lõi chung cùng cỡ / general core, same sizes | 3312 | 10 | 4471 | 35.4 | 126.48 |
|  | nấc 1 / level 1 | 2358 | 7 | 4471 | 50.1 | 89.29 |
|  | nấc 2 / level 2 | 1257 | 0 | 2997 | 53.7 | 55.83 |

## Giới hạn và ý không ăn / Limits and ideas that failed

- Nấc 2 dồn nhiều phép vào một nhịp, nên thân vòng dài thì MHz giảm; chưa có chỗ tự chia nhịp. Các phép không dùng chung mạch (trừ nhân, chia, đếm bit) nên hàm dài có thể to hơn cả lõi: 24 lần dời, xoay i64 với số bước là biến tốn 10 826 LUT4, cả lõi đủ i64 là 3 417 ô logic (`verilog/README.md`).
  Level 2 packs many ops into one clock, so long loop bodies lower the MHz. Ops do not share circuits (except multiply, divide, bit counts), so a long function can be larger than the core: 24 variable i64 shifts and rotates take 10 826 LUT4, the whole i64 core 3 417 logic cells.
- Nấc 1 không giảm số nhịp, chỉ giảm diện tích và tăng MHz. / Level 1 saves area and raises MHz, never clocks.
- Bài có đệ quy hay `call_indirect` thì nấc 1 giữ cỡ ngăn xếp mặc định, vì không tính trước được độ sâu. / With recursion or indirect calls level 1 keeps the default stack sizes.
- Ép cờ "phép i32" về 0 cho bài toàn i64: không bớt được ô nào, đã bỏ. / Forcing the "i32 op" flag to 0 for i64-only programs saved nothing; dropped.
- Tính biến còn sống ở nấc 2: các bài viết tay không bớt ô nào, hàm ngẫu nhiên nhiều biến bớt tới 25%, nên giữ. / Liveness analysis saved nothing on the hand-written programs, up to 25% on random ones; kept.
