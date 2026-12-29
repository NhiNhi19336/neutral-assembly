# verilog/: lõi phần cứng chạy byte WebAssembly (tập i32, i64)

Dự án phụ, tách khỏi lõi `@_x` (lõi không đổi). Một lõi máy ngăn xếp viết bằng Verilog đọc thẳng các byte lệnh WebAssembly mà bộ ghép `@_x` sinh ra, mỗi nhịp một byte.
A side project, separate from the `@_x` core (the core is unchanged). A stack-machine core in Verilog that runs the WebAssembly instruction bytes produced by the `@_x` assembler, one byte per clock.

```
tệp .lenh ──(src/ghep.js)──> .wasm ──(verilog/nap.js)──> ROM + bảng hàm + bộ nhớ đầu ──> verilog/loi.v
```

## Tệp / Files

| Tệp | Việc / Role |
|---|---|
| `chia.v` | Nhân, chia, dư, `clz`, `ctz`, `popcnt`: nhiều nhịp, một bit mỗi nhịp, dùng chung một bộ cộng và hai thanh ghi cho cả i32 lẫn i64 / multiply, divide, remainder, bit counts: one bit per clock, all sharing one adder and two registers |
| `alu.v` | Mọi phép còn lại, tổ hợp, một bộ cho cả i32 và i64: một bộ cộng, một hàng logic, một bộ xoay kèm mặt nạ / every other op, combinational, one unit for both i32 and i64: one adder, one logic row, one rotator with a mask |
| `loi.v` | Lõi: trạng thái, địa chỉ của sáu bộ nhớ (ROM, bộ nhớ, bảng, ba ngăn xếp), đều đọc đồng bộ / the core: states and the addresses of six memories, all read synchronously |
| `nap.js` | Đọc .wasm, kiểm nằm trong tập, ghi tệp hex; ngoài tập thì báo lý do / loader, refuses anything outside the subset |
| `tb.v` | Bàn thử Icarus Verilog / testbench |
| `chay.js` | Chạy cùng bộ bài trên lõi và trên Node, so từng lời gọi / runs everything on the core and on Node |
| `bai/*.lenh` | Bài rẽ nhánh, gọi hàm, bộ nhớ, đo nhịp; dòng `# goi:` là lời gọi thử / tests, `# goi:` lines are the calls |
| `ca-dac-ta.json`, `tao-ca-dac-ta.js` | 374 ca lấy từ `i32.wast` của bộ thử chính thức WebAssembly (commit ghim) / cases from the official testsuite |
| `ca-wast.json`, `tao-ca-wast.js` | Ca từ `br_table.wast`, `call_indirect.wast`, `i64.wast` (cùng commit), dựng bằng `wast2json` của WABT 1.0.34 / cases from three more testsuite files, built with WABT's `wast2json` |
| `hinh-thuc/chia.v` | Chứng nhân, chia, dư, `clz`, `ctz` 64 bit theo quy nạp ngay trên module lõi dùng, kiểm chéo ở W nhỏ / 64-bit inductive proof on the core's own module |
| `hinh-thuc/dung-lenh.sv`, `dung-lenh.js` | Đặc tả WebAssembly từng lệnh bằng SystemVerilog, chứng lõi làm đúng / instruction-level WebAssembly semantics, the core proven against it |
| `hinh-thuc/tu-kiem.sv`, `tu-kiem.js` | Luật an toàn của lõi: không tràn, không ra ngoài bộ nhớ / safety rules of the core |
| `hinh-thuc/tinh-chat64.v` | Tính chất bộ tính i64 / i64 unit properties |
| `hinh-thuc/tinh-chat.v`, `mach.js` | Kiểm hình thức và tổng hợp thử bằng Yosys / formal check and test synthesis with Yosys |

## Tập lệnh / Subset

`unreachable nop block loop if else end br br_if br_table return call call_indirect drop select local.get/set/tee i32.const i64.const`, mọi phép i32 và i64 số nguyên (cả so sánh i64, `i32.wrap_i64`, `i64.extend_i32_s/u`, `i64.extend8/16/32_s`) (so sánh, `clz ctz popcnt`, cộng trừ nhân, chia và dư có dấu, không dấu, phép bit, dời, xoay, `extend8_s extend16_s`), `i32.load load8_s/u load16_s/u store store8 store16`, `i64.load load8/16/32_s/u store store8/16/32` trên một bộ nhớ tới 1 trang (64 KiB), dữ liệu đầu dạng 0. Kiểu khối rỗng, một i32 hoặc một i64. Ngăn xếp giá trị rộng 64 bit; giá trị i32 nằm ở 32 bit thấp, 32 bit cao luôn là 0 (bài thử so cả 64 bit nên 32 bit cao lạc cũng bị bắt). Một bảng funcref (bảng 0, tới 256 ô), đoạn phần tử chủ động vào bảng 0 (dạng 0, 2, 4, 6); `call_indirect` so kiểu theo cấu trúc (kiểu trùng chữ ký gộp làm một, như đặc tả).

Bẫy như đặc tả: chia cho 0, `INT_MIN / -1`, ngoài bộ nhớ, `unreachable`, `call_indirect` ngoài bảng (mã 8), ô rỗng hoặc sai kiểu (mã 10; Node gộp hai lỗi này làm một thông báo nên lõi cũng gộp). `INT_MIN rem_s -1 = 0`, không bẫy. Lõi còn tự kiểm ngăn xếp không tụt dưới đáy khối (quy tắc kiểm hợp lệ của WASM); mã hợp lệ không bao giờ chạm.
Traps follow the spec. The core also checks the stack never goes below the current block base (the WASM validation rule).

Nhảy tới cuối khối (`br`, `br_table`, `if` sai, `else`) thì lõi quét tiếp tới byte `end` đúng tầng, không cần bảng phụ: ROM giữ đúng byte trong tệp .wasm. `br_table` đọc lần lượt các nhãn LEB trong ROM, giữ nhãn được chọn, đọc hết rồi mới nhảy; khi quét qua thì đọc số nhãn rồi bỏ từng ấy + 1 LEB.

Bộ nạp có chế độ "lỏng tay" cho ca `.wast`: hàm ngoài tập thì đánh dấu, thân thay bằng byte `0xFF` (lõi bẫy 6), ca gọi tới hàm đó bỏ qua và đếm theo lý do; gọi qua bảng tới hàm ngoài tập chỉ biết lúc chạy, cũng đếm là bỏ qua. Ca `.wast` chạy đúng thứ tự trong tệp trên một bản chạy, bộ nhớ giữ giữa các lời gọi, cả Node lẫn lõi.

## Chạy / Run

```
sudo apt-get install iverilog yosys      # Ubuntu 24.04: iverilog 12.0, yosys 0.33
npm run verilog                          # so với Node và i32.wast / compare with Node and i32.wast
npm run verilog-hinh-thuc                # Yosys sat, bộ tính i32
node verilog/mach.js hinh-thuc64         # Yosys sat, bộ tính i64
npm run verilog-tong-hop                 # Yosys synth
node verilog/mach.js chia                # chứng bộ nhân, chia, đếm bit / prove the multi-cycle unit
node verilog/hinh-thuc/dung-lenh.js chung   # chứng cả lõi theo từng lệnh, khoảng nửa giờ / prove the whole core per instruction, about half an hour
node verilog/chay.js --nhip              # số nhịp vài chương trình / clock counts of a few programs
```

## Đã kiểm / Checked

- `br_table`, `call_indirect`: 48 lời gọi trong `bai/bang.lenh` khớp Node (nhãn mặc định, chỉ số âm hay quá lớn, mang giá trị, nhắm vòng, bị `if` sai quét qua, 130 nhãn với số nhãn LEB 2 byte, gọi đúng kiểu, sai kiểu, ô rỗng, ngoài bảng, đệ quy qua bảng). Bộ thử chính thức: 126/142 ca `br_table.wast` và 37/65 ca nhóm đầu `call_indirect.wast` khớp kết quả ghi trong đặc tả; số còn lại bỏ có lý do in ra (giá trị i64, f32, f64; nhóm thứ hai của `call_indirect.wast` dùng nhiều bảng). 7 trường cuối của mô-đun `br_table.wast` viết bằng kiểu tham chiếu có kiểu `(ref ...)` mà WABT 1.0.34 chưa đọc: bỏ các trường đó cùng 12 ca gọi chúng, ghi trong `ca-wast.json`. Lỗi cài `LOI_CAI_BR_TABLE` (chỉ số lệch một), `LOI_CAI_KIEU_GOI` (không kiểm kiểu) bị bắt.
- Icarus Verilog 12.0: mọi lời gọi của mọi mô-đun khớp Node từng kết quả và từng loại bẫy (số lời gọi in khi chạy); 374/374 ca `i32.wast` khớp kết quả ghi trong bộ thử chính thức. Gồm mọi phép i32, i64 với số biên mỗi vế và số ngẫu nhiên, `bai/`, các ví dụ trong `vi-du/` nằm trong tập.
- Lỗi cài cố ý (`-D LOI_CAI_...` trong `alu.v`, `loi.v`) đều bị bắt bằng so kết quả, đúng hàm bị ảnh hưởng: quên bẫy `INT_MIN/-1`, quên mở rộng dấu `load16_s`, `br` làm rơi giá trị, quét quên `if` lồng, không trả ngăn xếp khối khi về, bỏ byte 0 ở giữa khi nhân chia, nạp trước lệnh sau cả khi `br_if` nhảy.
- i64: 374/374 ca `i64.wast` khớp kết quả ghi trong đặc tả; 14 855 lời gọi bộ tính i64 (mọi phép với 23 số biên mỗi vế và số ngẫu nhiên) và 31 lời gọi `bai/so64.lenh` (hằng LEB 10 byte, nạp và ghi 8/16/32/64 bit có dấu, không dấu, ngoài bộ nhớ ở byte cuối, đổi kiểu, khối và `if` trả i64, đệ quy) khớp Node. Có i64 nên thêm 8 ca `br_table.wast` và 25 ca `call_indirect.wast` chạy được (tổng 134/142 và 62/65). Lỗi cài `LOI_CAI_I64_DICH` (dời lấy mod 32), `LOI_CAI_I64_TRAN` (quên bẫy MIN/-1), `LOI_CAI_I64_MO_RONG` (mở rộng không dấu thành có dấu), `LOI_CAI_I64_LOAD32S` (quên mở rộng dấu) đều bị bắt.
- Ô ngăn xếp vừa ghi mà đọc ngay nhịp đó thì mô phỏng trả `x`; mọi bài vẫn đúng, tức lõi không bao giờ dựa vào chỗ RAM khối không hứa. / A stack slot read in the very clock it is written gives `x` in simulation; every test still passes, so the core never relies on what block RAM does not promise.
- Bộ tính (`hinh-thuc/tinh-chat.v`, `tinh-chat64.v`, Yosys 0.33 `sat`, mọi a, b): so sánh khớp nhau như quan hệ thứ tự, thứ tự có dấu = không dấu sau khi lật bit dấu, `(a-b)+b = a`, dời lấy mod độ rộng, xoay trái rồi phải trả lại, mở rộng dấu, đổi kiểu; bộ 64 bit và bộ 32 bit cho cùng kết quả ở mọi mã i32. Khi gộp hai bộ tính cũ làm một (26/12/2026) còn chứng một lần bằng `sat`: bộ mới bằng bộ cũ với mọi mã lệnh, mọi a, b.
  The units (all a, b): the listed properties hold, and the 64-bit and 32-bit units agree on every i32 opcode. When the two old units were merged, `sat` also showed once that the new unit equals the old ones for every opcode and all a, b.
- Nhân, chia, dư, `clz`, `ctz` (`hinh-thuc/chia.v`): quy nạp một bước (`sat -tempinduct`) ngay trên module của lõi, 64 bit, cả phép i32 lẫn i64, mọi a, b, bắt đầu lúc nào cũng được. Chia: mỗi nhịp `A = P + R`, `R < |b|`; khi xong `A = |a|`, `a = ±P + r` với `P = Σ q_k·|b|·2^k` (định nghĩa `q·b` theo các bit của `q`), số dư cùng dấu số bị chia; bẫy chia 0 và `MIN/-1` đúng khi và chỉ khi đặc tả đòi. Nhân: `kq = Σ a_k·b·2^k`. Kiểm chéo với phép `*` của Yosys và định nghĩa `clz`, `ctz`, `popcnt` ở 8 bit (BMC). Lỗi cài `LOI_CAI_CHIA_BUOC`, `LOI_CAI_CHIA_DAU`, `LOI_CAI_NHAN` làm phép chứng hỏng và lệch Node.
  Multiply, divide, remainder, `clz`, `ctz`: one-step machine induction on the core's own module at 64 bits, i32 and i64 ops, all a, b, including the exact trap conditions; cross-checked at 8 bits against Yosys's `*`.
- Cả lõi, từng lệnh (`hinh-thuc/dung-lenh.sv`, `node verilog/hinh-thuc/dung-lenh.js chung`): đặc tả WebAssembly viết lại độc lập thành từng bước, so với lõi sau mỗi bước ở `pc`, ba ngăn xếp, bộ nhớ, mã bẫy. Chứng từ mọi trạng thái thỏa bất biến nên đúng với mọi độ dài, ở cỡ nhỏ: ROM 32 byte, bộ nhớ 16 byte, 8 ô giá trị, 4 khối, 4 lời gọi, 2 hàm, cả bản i64 lẫn bản chỉ i32. Cỡ đầy đủ thì so ở từng lệnh khi chạy bài thử (`chay`, Verilator). 26 lỗi cài đều bị bắt (`cai`). Giả thiết: mã đã qua bước kiểm hợp lệ của WebAssembly; nhân, chia, đếm bit dựa vào phép chứng ở trên.
  The whole core, per instruction: the WebAssembly semantics written independently as steps and compared with the core after each one. Proven from every state that meets the invariants, so for any length, at a small size (32-byte ROM, 16-byte memory, 8 value slots, 4 blocks, 4 calls, 2 functions), for both the i64 and the i32-only builds; at full size it is checked while the tests run. It assumes validated code and relies on the multi-cycle proof above.
- Lỗi thật đã sửa 26/12/2026: nhánh không chạy (`if` sai, hay phần sau `br`) có từ 512 khối lồng nhau thì bản trước đếm độ sâu quay vòng và trả sai kết quả mà không báo. Nay đếm đủ rộng cho cả ROM; bài thử quét qua 5 000 khối.
  A real bug fixed on 26 Dec 2026: with 512 or more nested blocks in a skipped branch the previous core's depth counter wrapped and it silently returned a wrong result. The counter now covers the whole ROM; a test scans over 5,000 blocks.
- Ngăn xếp khối và lời gọi đầy đúng 256 ô vẫn khớp Node; ô thứ 257 thì bẫy 5, không sai lặng lẽ.
  Block and call stacks exactly full at 256 entries still match Node; entry 257 traps 5.
- Yosys `synth`: lõi cỡ nhỏ (ROM 256 byte, bộ nhớ 64 byte, ngăn xếp 16, bảng 4 ô) tổng hợp ra 16 949 ô cổng chung, không chốt.

## Thu nhỏ mạch / Making it smaller

Cùng cỡ nhỏ, cùng công cụ, cùng cờ, `--seed 1`. Số nhịp đo bằng `chay.js --nhip`.
Same small size, tools, flags and `--seed 1`. Clock counts from `chay.js --nhip`.

| | Chia một nhịp | Nhân, chia nhiều nhịp | Ngăn xếp, bộ nhớ vào RAM khối | Bản này |
|---|---|---|---|---|
| Ô cổng chung / generic cells | 114 831 | 40 465 | 31 056 | **16 949** |
| iCE40-HX8K đủ i64, ô logic / full i64 logic cells (7 680) | không vừa | không vừa | 9 993, không vừa | **3 417**, 34,8 MHz |
| iCE40-HX8K chỉ i32 / i32 only | - | - | 7 074, 36,9 MHz | **2 471**, 40,2 MHz |
| ECP5-45F đủ i64, ô logic / full i64 logic cells | - | 24 630, 24,8 MHz | 11 137, 38,6 MHz | **4 274**, 47,7 MHz |
| `fib(20)`, nhịp / clocks | - | 875 637 | 1 280 613 | **1 017 928** |
| `sap_xep(50)`, nặng bộ nhớ / memory heavy | - | - | 310 841 | **220 886** |
| `mu_du(...)`, nặng nhân, dư i64 / i64 multiply, remainder | - | - | 4 985 | **4 471** |
| `ucln(...)`, nặng dư i32 / i32 remainder | - | - | 5 107 | **2 655** |
| `bam(200)`, nặng dời, xoay i64 / i64 shifts, rotates | - | - | 23 291 | **14 883** |

Cỡ nhỏ ở trên chỉ có 8 khung lời gọi nên không chạy nổi `fib(20)`. Đo lại ở cỡ chạy được (ROM 1 KB, bộ nhớ 4 KB, ngăn xếp 256 ô, 64 khối, 64 lời gọi) trên ECP5-45F, trung vị của `--seed 1` tới `5`: bản trước 12 870 ô, 36,8 MHz (35,5 tới 37,5), `fib(20)` 34,8 ms; bản này 4 695 ô, 45,0 MHz (41,5 tới 45,4), 22,6 ms. Trên iCE40-HX8K (`--seed 1`): 3 692 ô, 35,4 MHz, 28,7 ms. Thời gian = số nhịp chia tần số nextpnr ước, chưa đo trên bo. Tần số đổi vài phần trăm theo `--seed`, nên chênh nhỏ không nói lên gì.
The small size above has only 8 call frames and cannot run `fib(20)`. At a size that can, on ECP5-45F, median of seeds 1 to 5: previous core 12,870 cells, 36.8 MHz (35.5 to 37.5), 34.8 ms; this one 4,695 cells, 45.0 MHz (41.5 to 45.4), 22.6 ms. Times are clocks over nextpnr's estimated frequency, not measured on a board. Frequencies move a few percent with the seed.

Các cách đã dùng / what was done:

1. **Một bộ tính cho cả i32 và i64** (hai bộ cũ 3 071 LUT, nay khoảng 1 100): giá trị i32 có 32 bit cao bằng 0 nên cộng, so sánh dùng chung ngay; dời, xoay, mở rộng dấu, gói đều là "xoay phải rồi che".
   One unit for i32 and i64: shifts, rotates, extensions and wrap are all "rotate right, then mask".
2. **Nhân, chia, dư, đếm bit chung hai thanh ghi và một bộ cộng** (1 223 LUT cộng phần đếm bit, nay khoảng 650). i32 chỉ chạy 32 nhịp, byte 0 đầu của số bị chia bỏ trong một nhịp.
   Multiply, divide and bit counts share two registers and one adder; i32 takes 32 steps, leading zero bytes are skipped.
3. **ROM, các bảng, ngăn xếp khối, ngăn xếp lời gọi vào RAM khối.** Địa chỉ ROM là `pc` của nhịp sau nên không mất nhịp nào.
   ROM, tables, block and call stacks in block RAM; the ROM address is the next clock's `pc`, so no clock is lost.
4. **Bỏ thanh ghi giữ hộ**: ô thứ hai của ngăn xếp dùng thẳng từ cổng đọc, kết quả ghi thẳng, `select` chỉ ghi khi cần đổi.
   Fewer holding registers: the second stack slot is used straight from the read port, results are written straight back.
5. **Hằng LEB ghi thẳng vào nhóm 7 bit của nó**, điền dấu lên trên, không cần bộ dời 64 bit; byte nạp từ bộ nhớ đi chung đường này.
   LEB bytes are written straight into their 7-bit group with the sign filled above, no 64-bit shifter; loaded bytes share the path.
6. **Tăng tốc rẻ**: lệnh không rẽ thì đọc luôn mã lệnh sau (thêm 24 LUT, bớt 4 đến 18% nhịp tùy bài).
   Cheap speed: an op that falls through fetches the next opcode too (24 more LUTs, 4 to 18% fewer clocks).

Cái giá: `clz`, `ctz`, `popcnt` từ một nhịp thành tới 64 nhịp (32 với i32); nhân không dừng sớm theo số nhân nữa, chỉ bỏ byte 0 đầu; bẫy `MIN/-1` và chia 0 báo sau khi bộ chia chạy xong; mô phỏng bằng Icarus chậm hơn khoảng 2,5 lần.
Costs: `clz`, `ctz`, `popcnt` now take up to 64 clocks; multiplication no longer stops early, it only skips leading zero bytes; division traps are reported after the divider finishes; simulation in Icarus is about 2.5 times slower.

## FPGA (đo, chưa chạy bo thật) / FPGA (measured, never run on a board)

`fpga/vo.v` bọc lõi cỡ nhỏ (ROM 256 byte, bộ nhớ 64 byte, ngăn xếp 16, bảng 4 ô) với 7 chân: nạp qua thanh ghi dịch nối tiếp, đọc kết quả ra nối tiếp, để Yosys không bỏ bớt mạch. `node verilog/mach.js fpga [--dat]`. Công cụ: Yosys 0.33, nextpnr 0.6 (gói Ubuntu 24.04 `nextpnr-ecp5`, `nextpnr-ice40` 0.6-3build5). Không sinh bitstream, không nạp bo.
`fpga/vo.v` wraps the small core with 7 pins (serial load, serial result). No bitstream, no board.

- Bản chỉ i32 (`-D ATX_CHI_I32`, tham số `I64 = 0`): dữ liệu 32 bit; lệnh i64 bẫy 6, bộ nạp coi hàm dùng i64 là ngoài tập. Khớp Node và 374/374 ca `i32.wast`; lỗi cài `LOI_CAI_LOAD16S` vẫn bị bắt.
  i32-only build: 32-bit data; i64 ops trap 6. Matches Node and 374/374 `i32.wast` cases.
- Số đo ô logic, tần số: bảng ở mục trên. RAM khối cỡ nhỏ: iCE40 10 (bản i32: 8), ECP5 7.
  Cells and frequencies: the table above. Block RAMs at the small size: iCE40 10 (i32 build: 8), ECP5 7.
- Nhân và chia mất tới 65 nhịp mỗi lệnh (33 với i32), bớt 7 nhịp cho mỗi byte 0 đầu của số bị chia (hay số nhân đầu).

## Máy chủ UART / UART host

`fpga/vo_uart.v` bọc lõi với UART 8N1 (2 chân rx, tx, mặc định 115200 baud ở 12 MHz): lệnh `L` ghi một ô qua cổng nạp, `Z` xóa bộ nhớ, `R` chạy một hàm và trả 11 byte (bẫy, có kết quả, kết quả 64 bit), `P` hỏi thăm. `fpga/may-chu.js` là chương trình máy chủ: ghép tệp `.lenh` (hoặc đọc `.wasm`), kiểm vừa vỏ, gửi qua cổng nối tiếp (chỉ Node và `stty`, không thư viện ngoài), in kết quả từ bo cạnh kết quả Node. Kiểm bằng mô phỏng (`fpga/tb_uart.v` gửi từng bit): 13 lời gọi (bộ tính i32, bẫy chia, đệ quy, bộ nhớ, ngoài bộ nhớ) khớp Node; lỗi cài `LOI_CAI_DIV_TRAN` bị bắt qua đường UART. Tổng hợp có UART: iCE40-HX8K bản đủ i64 3 667/7 680 ô (47%), 34,9 MHz, bản chỉ i32 2 685 ô (34%), 37,7 MHz; ECP5-25F bản đủ 46,2 MHz.
`fpga/vo_uart.v` wraps the core with an 8N1 UART; `fpga/may-chu.js` is the host (Node and `stty` only). Checked in simulation: 13 calls over UART match Node, a planted fault is caught. HX8K with UART: full i64 47% of cells, 34.9 MHz; i32-only 34%, 37.7 MHz.

Giới hạn: cổng nạp 32 bit nên đối số tối đa 32 bit; vỏ mặc định bộ nhớ 64 byte nên chương trình có bộ nhớ (64 KB) cần dựng lại với `MEM_AW = 16` (iCE40-HX8K không đủ RAM khối cho 64 KB; ECP5-25F đủ). Chưa thử trên bo thật, chưa thử cổng nối tiếp trên Windows.
Limits: 32-bit arguments; programs with a memory need `MEM_AW = 16` (too big for HX8K block RAM). Not tried on a real board or on Windows.

## Chưa làm, chưa kiểm / Not done, not checked

- Chưa nạp FPGA thật: chưa sinh bitstream, chưa chạy trên bo (xem mục FPGA). Tần số là số nextpnr ước, chưa đo trên bo.
  No real FPGA: no bitstream, never run on a board; frequencies are nextpnr estimates.
- Phần làm bằng tay, không do máy: luật dấu `(-x)·y = -(x·y)` để từ `±(|q|·|b|)` ra `q·b`. `popcnt` 64 bit chỉ kiểm bằng mô phỏng, chứng ở 8 bit.
  Done by hand: the sign rule of multiplication. 64-bit `popcnt` is checked by simulation, proven only at 8 bits.
- Phép chứng từng lệnh mới làm ở cỡ nhỏ; cỡ đầy đủ chỉ kiểm bằng mô phỏng. / The per-instruction proof covers a small size only; full size is checked by simulation.
- Ngoài tập: f32, f64, SIMD, WASI và hàm nhập, hơn một bảng, lệnh bảng (`table.get/set/grow`, `0xFC`), biến toàn cục, `memory.size/grow`, khối nhận hay trả nhiều giá trị, nhiều kết quả, hơn 1 trang bộ nhớ, hàm khởi động.
- Ca thử của bộ thử chính thức mới lấy `i32.wast`, `br_table.wast`, `call_indirect.wast`, `i64.wast`; `block.wast`, `br.wast`, `loop.wast`, `if.wast`, `call.wast` chưa lấy.
- Giới hạn ngăn xếp của lõi (4 096 giá trị, 256 khối đang mở, 256 lời gọi, 65 535 biến cục bộ mỗi hàm) khác Node, nên đệ quy rất sâu bẫy ở chỗ khác Node; bài thử không chạm giới hạn này.
