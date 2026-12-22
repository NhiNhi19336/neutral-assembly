# verilog/: lõi phần cứng chạy byte WebAssembly (tập i32, i64)

Dự án phụ, tách khỏi lõi `@_x` (lõi không đổi). Một lõi máy ngăn xếp viết bằng Verilog đọc thẳng các byte lệnh WebAssembly mà bộ ghép `@_x` sinh ra, mỗi nhịp một byte.
A side project, separate from the `@_x` core (the core is unchanged). A stack-machine core in Verilog that runs the WebAssembly instruction bytes produced by the `@_x` assembler, one byte per clock.

```
tệp .lenh ──(src/ghep.js)──> .wasm ──(verilog/nap.js)──> ROM + bảng hàm + bộ nhớ đầu ──> verilog/loi.v
```

## Tệp / Files

| Tệp | Việc / Role |
|---|---|
| `chia.v` | Bộ chia khôi phục và bộ nhân dời-cộng, chạy nhiều nhịp (một bước mỗi nhịp), rộng 64 bit, dùng chung cho i32 và i64 / multi-cycle restoring divider and shift-add multiplier, shared by i32 and i64 |
| `alu.v` | Bộ tính i32 tổ hợp / combinational i32 unit |
| `alu64.v` | Bộ tính i64 tổ hợp, cả so sánh i64 và đổi kiểu i32 <-> i64 / combinational i64 unit, comparisons and conversions |
| `loi.v` | Lõi: ngăn xếp giá trị, ngăn xếp khối, ngăn xếp lời gọi, bộ nhớ byte / the core |
| `nap.js` | Đọc .wasm, kiểm nằm trong tập, ghi tệp hex; ngoài tập thì báo lý do / loader, refuses anything outside the subset |
| `tb.v` | Bàn thử Icarus Verilog / testbench |
| `chay.js` | Chạy cùng bộ bài trên lõi và trên Node, so từng lời gọi / runs everything on the core and on Node |
| `bai/*.lenh` | Bài rẽ nhánh, gọi hàm, bộ nhớ; dòng `# goi:` là lời gọi thử / tests, `# goi:` lines are the calls |
| `ca-dac-ta.json`, `tao-ca-dac-ta.js` | 374 ca lấy từ `i32.wast` của bộ thử chính thức WebAssembly (commit ghim) / cases from the official testsuite |
| `ca-wast.json`, `tao-ca-wast.js` | Ca từ `br_table.wast`, `call_indirect.wast`, `i64.wast` (cùng commit), dựng bằng `wast2json` của WABT 1.0.34 / cases from three more testsuite files, built with WABT's `wast2json` |
| `hinh-thuc/chia.v` | Chứng bộ chia theo quy nạp ngay trên module lõi dùng, kiểm chéo bộ chia, bộ nhân ở W nhỏ / inductive proof on the core's own divider module |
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
node verilog/mach.js chia                # chứng bộ chia / prove the divider
```

## Đã kiểm / Checked

- `br_table`, `call_indirect`: 48 lời gọi trong `bai/bang.lenh` khớp Node (nhãn mặc định, chỉ số âm hay quá lớn, mang giá trị, nhắm vòng, bị `if` sai quét qua, 130 nhãn với số nhãn LEB 2 byte, gọi đúng kiểu, sai kiểu, ô rỗng, ngoài bảng, đệ quy qua bảng). Bộ thử chính thức: 126/142 ca `br_table.wast` và 37/65 ca nhóm đầu `call_indirect.wast` khớp kết quả ghi trong đặc tả; số còn lại bỏ có lý do in ra (giá trị i64, f32, f64; nhóm thứ hai của `call_indirect.wast` dùng nhiều bảng). 7 trường cuối của mô-đun `br_table.wast` viết bằng kiểu tham chiếu có kiểu `(ref ...)` mà WABT 1.0.34 chưa đọc: bỏ các trường đó cùng 12 ca gọi chúng, ghi trong `ca-wast.json`. Lỗi cài `LOI_CAI_BR_TABLE` (chỉ số lệch một), `LOI_CAI_KIEU_GOI` (không kiểm kiểu) bị bắt.
- Icarus Verilog 12.0: 9 886 lời gọi (8 mô-đun) khớp Node từng kết quả và từng loại bẫy; 374/374 ca `i32.wast` khớp kết quả ghi trong bộ thử chính thức. Gồm mọi phép i32 với 18 số biên mỗi vế và số ngẫu nhiên, 3 tệp `bai/`, 4 ví dụ trong `vi-du/` nằm trong tập (4 ví dụ khác ngoài tập, bỏ qua có lý do).
- Lỗi cài cố ý (`-D LOI_CAI_...` trong `alu.v`, `loi.v`) đều bị bắt bằng so kết quả, đúng hàm bị ảnh hưởng: quên bẫy `INT_MIN/-1`, quên mở rộng dấu `load16_s`, `br` làm rơi giá trị, quét quên `if` lồng, không trả ngăn xếp khối khi về.
- i64: 374/374 ca `i64.wast` khớp kết quả ghi trong đặc tả; 14 855 lời gọi bộ tính i64 (mọi phép với 23 số biên mỗi vế và số ngẫu nhiên) và 31 lời gọi `bai/so64.lenh` (hằng LEB 10 byte, nạp và ghi 8/16/32/64 bit có dấu, không dấu, ngoài bộ nhớ ở byte cuối, đổi kiểu, khối và `if` trả i64, đệ quy) khớp Node. Có i64 nên thêm 8 ca `br_table.wast` và 25 ca `call_indirect.wast` chạy được (tổng 134/142 và 62/65). Lỗi cài `LOI_CAI_I64_DICH` (dời lấy mod 32), `LOI_CAI_I64_TRAN` (quên bẫy MIN/-1), `LOI_CAI_I64_MO_RONG` (mở rộng không dấu thành có dấu), `LOI_CAI_I64_LOAD32S` (quên mở rộng dấu) đều bị bắt. Yosys `sat`: 17 tính chất bộ tính i64 đúng với mọi a, b 64 bit (`hinh-thuc/tinh-chat64.v`, như bản 32 bit, thêm đổi kiểu); 12 giải bằng SAT, 5 Yosys rút gọn thành hằng đúng.
- Yosys 0.33 `sat`: 15 tính chất của bộ tính i32 đúng với mọi a, b 32 bit (13 giải bằng SAT, 2 Yosys rút gọn thành hằng đúng): chỉ 4 phép chia bẫy và đúng điều kiện; các phép so sánh khớp nhau như quan hệ thứ tự, thứ tự có dấu = không dấu sau khi lật bit dấu; `(a-b)+b = a`; dời lấy mod 32; xoay trái rồi phải trả lại; `popcnt(x)+popcnt(~x) = 32`; `clz`, `ctz` chỉ đúng bit 1 đầu, cuối; mở rộng dấu. Lỗi cài `LOI_CAI_DIV_TRAN` làm phép chứng hỏng.
- Nhân, chia, dư (cả i32 lẫn i64) chạy trên một bộ chia và một bộ nhân nhiều nhịp rộng 64 bit: bộ chia 64 nhịp, mỗi nhịp đúng một bước `atx_chia_buoc`; bộ nhân dời-cộng, dừng sớm khi phần còn lại của số nhân bằng 0. Lõi đứng chờ ở trạng thái `S_CHO`. Bẫy (chia 0, `MIN/-1`) vẫn do bộ tính quyết trước khi chạy.
- Đẳng thức chia, chứng theo quy nạp (`hinh-thuc/chia.v`, Yosys 0.33 `sat`, mỗi phần dưới 10 giây): (1) một bước của bộ chia đúng với mọi đầu vào ở 64 bit: nếu `A = P + R`, `R < b` thì sau bước vẫn vậy; (2) quy nạp bằng máy (`sat -tempinduct`) ngay trên module `atx_chia_nhip` mà lõi dùng, 64 bit, mọi a, b, có dấu và không dấu, bắt đầu lúc nào cũng được: mỗi nhịp `A = P + R`, `R < |b|`; khi xong `A = |a|`, `a = ±P + r` theo mô-đun 2^64, số dư cùng dấu số bị chia, với `P = Σ q_k·|b|·2^k` (định nghĩa `q·b` theo các bit của `q`); (3) kiểm chéo bộ chia với phép `*` của Yosys ở 8 bit (BMC); (4) bộ nhân bằng phép `*` của Yosys ở 8 bit (BMC). Lỗi cài `LOI_CAI_CHIA_BUOC` (so sánh lệch một), `LOI_CAI_CHIA_DAU` (số dư theo dấu số chia), `LOI_CAI_NHAN` (bỏ bit 1 cao nhất của số nhân) làm phép chứng hỏng và lệch Node.
  Division identity, proven by induction: one step for all inputs at 32 and 64 bits; machine induction over the loop of that same step, signed too; the combinational divider equals the loop (BMC at 8 bits); cross-check against Yosys's `*` at 8 bits.
- Yosys `synth`: lõi cỡ nhỏ (ROM 256 byte, bộ nhớ 64 byte, ngăn xếp 16, bảng 4 ô) tổng hợp ra 31 056 ô cổng chung, không chốt (trước khi dời ngăn xếp, bộ nhớ sang RAM khối: 40 465; bản bộ chia, bộ nhân một nhịp: 114 831).

## FPGA (đo, chưa chạy bo thật) / FPGA (measured, never run on a board)

`fpga/vo.v` bọc lõi cỡ nhỏ (ROM 256 byte, bộ nhớ 64 byte, ngăn xếp 16, bảng 4 ô) với 7 chân: nạp qua thanh ghi dịch nối tiếp, đọc kết quả ra nối tiếp, để Yosys không bỏ bớt mạch. `node verilog/mach.js fpga [--dat]`. Công cụ: Yosys 0.33, nextpnr 0.6 (gói Ubuntu 24.04 `nextpnr-ecp5`, `nextpnr-ice40` 0.6-3build5). Không sinh bitstream, không nạp bo.
`fpga/vo.v` wraps the small core with 7 pins (serial load, serial result). No bitstream, no board.

- Ngăn xếp giá trị và bộ nhớ trong nằm ở RAM khối: mỗi thứ một cổng đọc đồng bộ, một cổng ghi. Lõi đọc ba ô đỉnh vào `t0`, `t1`, `t2` ở trạng thái `S_NAP` (chỉ đọc số ô lệnh cần), ghi một ô mỗi nhịp, nạp và ghi bộ nhớ một byte mỗi nhịp (`S_MEM`), `local.get` qua `S_LGET`. Cái giá: chậm hơn, `fib(20)` từ 875 637 lên 1 280 613 nhịp.
  Value stack and memory now sit in block RAM (one synchronous read port, one write port); the top three slots are loaded in `S_NAP`. Cost: `fib(20)` went from 875 637 to 1 280 613 cycles.
- Bản chỉ i32 (`-D ATX_CHI_I32`, tham số `I64 = 0`): bỏ bộ tính i64, ngăn xếp 32 bit, bộ chia, bộ nhân 32 bit; lệnh i64 bẫy 6, bộ nạp coi hàm dùng i64 là ngoài tập. Khớp Node 10 097/10 097 lời gọi, 374/374 ca `i32.wast`; lỗi cài `LOI_CAI_LOAD16S` vẫn bị bắt.
  i32-only build: no i64 unit, 32-bit stack, divider and multiplier; i64 ops trap 6. Matches Node on 10 097/10 097 calls and 374/374 `i32.wast` cases.
- iCE40 bản chỉ i32: `synth_ice40` 5 001 LUT4, 1 103 bộ cộng nhớ, 4 RAM khối. nextpnr-ice40 `--hx8k` (CT256): đặt và đi dây xong, 7 074/7 680 ô logic (92%), tần số tối đa sau đi dây 36,9 MHz (mục tiêu 10 MHz: đạt). Thử thêm bộ nhớ 4 KB, ngăn xếp 256 ô (chưa thành mặc định): 7 487 ô (97%), 11 RAM khối, 35,6 MHz.
  iCE40 i32-only: HX8K placed and routed, 7 074/7 680 logic cells (92%), 36.9 MHz. With 4 KB memory and a 256-slot stack: 97%, 35.6 MHz.
- iCE40 bản đủ i64: 7 780 LUT4 nhưng cần 9 993/7 680 ô logic (130%, tính cả flip-flop và bộ cộng nhớ): vẫn không vừa. Còn chiếm chỗ: bộ tính i64 (~2 100 LUT), bộ chia 64 bit (~1 070), bộ tính i32 (~970), các bảng nhỏ trong thanh ghi (bảng hàm, bảng 0, kiểu).
  iCE40 full i64: needs 9 993/7 680 logic cells (130%), still does not fit.
- ECP5 bản đủ i64: `synth_ecp5` 8 855 LUT4, 803 CCU2C, 1 560 flip-flop, 4 DP16KD. nextpnr-ecp5 `--45k` (CABGA381): 11 137/43 848 ô logic (25%), 38,6 MHz. `--25k` (CABGA256): giờ vừa, 11 137/24 288 (45%), 37,3 MHz.
  ECP5 full i64: 45F 25% at 38.6 MHz; now also fits 25F (45%, 37.3 MHz).
- Trước khi dùng RAM khối: iCE40 17 364 LUT4, ECP5 22 360 LUT4, ECP5-45F 56% ở 24,8 MHz, 25F không vừa. Trước nữa (bộ chia, bộ nhân một nhịp): iCE40 41 665, ECP5 57 509.
  Before block RAM: 17 364 LUT4 on iCE40, 22 360 on ECP5 (45F 56% at 24.8 MHz). Before that, with the single-cycle divider: 41 665 and 57 509.
- Nhân và chia mất tới 64 nhịp mỗi lệnh (32 ở bản chỉ i32; nhân dừng sớm khi được).

## Máy chủ UART / UART host

`fpga/vo_uart.v` bọc lõi với UART 8N1 (2 chân rx, tx, mặc định 115200 baud ở 12 MHz): lệnh `L` ghi một ô qua cổng nạp, `Z` xóa bộ nhớ, `R` chạy một hàm và trả 11 byte (bẫy, có kết quả, kết quả 64 bit), `P` hỏi thăm. `fpga/may-chu.js` là chương trình máy chủ: ghép tệp `.lenh` (hoặc đọc `.wasm`), kiểm vừa vỏ, gửi qua cổng nối tiếp (chỉ Node và `stty`, không thư viện ngoài), in kết quả từ bo cạnh kết quả Node. Kiểm bằng mô phỏng (`fpga/tb_uart.v` gửi từng bit): 13 lời gọi (bộ tính i32, bẫy chia, đệ quy, bộ nhớ, ngoài bộ nhớ) khớp Node; lỗi cài `LOI_CAI_DIV_TRAN` bị bắt qua đường UART. Tổng hợp có UART: iCE40-HX8K bản chỉ i32 7 241/7 680 ô (94%), 35,4 MHz; ECP5-25F bản đủ 34,0 MHz.
`fpga/vo_uart.v` wraps the core with an 8N1 UART; `fpga/may-chu.js` is the host (Node and `stty` only). Checked in simulation: 13 calls over UART match Node, a planted fault is caught. HX8K i32-only with UART: 94% of cells, 35.4 MHz.

Giới hạn: cổng nạp 32 bit nên đối số tối đa 32 bit; vỏ mặc định bộ nhớ 64 byte nên chương trình có bộ nhớ (64 KB) cần dựng lại với `MEM_AW = 16` (iCE40-HX8K không đủ RAM khối cho 64 KB; ECP5-25F đủ). Chưa thử trên bo thật, chưa thử cổng nối tiếp trên Windows.
Limits: 32-bit arguments; programs with a memory need `MEM_AW = 16` (too big for HX8K block RAM). Not tried on a real board or on Windows.

## Chưa làm, chưa kiểm / Not done, not checked

- Chưa nạp FPGA thật: chưa sinh bitstream, chưa chạy trên bo (xem mục FPGA). Tần số là số nextpnr ước, chưa đo trên bo. ROM và các bảng nhỏ vẫn đọc không đồng bộ, nằm trong thanh ghi.
  No real FPGA: no bitstream, never run on a board; frequencies are nextpnr estimates. The ROM and small tables still use asynchronous reads.
- Phần làm bằng tay, không do máy: luật dấu `(-x)·y = -(x·y)` để từ `±(|q|·|b|)` ra `q·b`. Bộ nhân 64 bit chỉ được chứng ở 8 bit, ở 64 bit kiểm bằng mô phỏng (Node, `i32.wast`, `i64.wast`). Chứng thẳng `a = q*b + r` bằng phép `*` của Yosys không chạy nổi quá khoảng 12 bit (16 bit quá 8 phút).
  Done by hand: the sign rule of multiplication. The 64-bit multiplier is proven only at 8 bits, checked by simulation at 64.
- Chưa kiểm hình thức lõi (chỉ bộ tính). Không có SymbiYosys trong gói Ubuntu 24.04 nên chưa dùng.
- Ngoài tập: f32, f64, SIMD, WASI và hàm nhập, hơn một bảng, lệnh bảng (`table.get/set/grow`, `0xFC`), biến toàn cục, `memory.size/grow`, khối nhận hay trả nhiều giá trị, nhiều kết quả, hơn 1 trang bộ nhớ, hàm khởi động.
- Ca thử của bộ thử chính thức mới lấy `i32.wast`, `br_table.wast`, `call_indirect.wast`, `i64.wast`; `block.wast`, `br.wast`, `loop.wast`, `if.wast`, `call.wast` chưa lấy.
- Giới hạn ngăn xếp của lõi (4 096 giá trị, 256 khối, 256 lời gọi) khác Node, nên đệ quy rất sâu bẫy ở chỗ khác Node; bài thử không chạm giới hạn này.
