# verilog/: lõi phần cứng chạy byte WebAssembly (tập i32, i64)

Dự án phụ, tách khỏi lõi `@_x` (lõi không đổi). Một lõi máy ngăn xếp viết bằng Verilog đọc thẳng các byte lệnh WebAssembly mà bộ ghép `@_x` sinh ra, mỗi nhịp một byte.
A side project, separate from the `@_x` core (the core is unchanged). A stack-machine core in Verilog that runs the WebAssembly instruction bytes produced by the `@_x` assembler, one byte per clock.

```
tệp .lenh ──(src/ghep.js)──> .wasm ──(verilog/nap.js)──> ROM + bảng hàm + bộ nhớ đầu ──> verilog/loi.v
```

## Tệp / Files

| Tệp | Việc / Role |
|---|---|
| `chia.v` | Bộ chia khôi phục tự viết (không dùng `/`, `%` của Verilog), dùng chung cho 4 phép chia / restoring divider, shared by the 4 divisions |
| `alu.v` | Bộ tính i32 tổ hợp / combinational i32 unit |
| `alu64.v` | Bộ tính i64 tổ hợp, cả so sánh i64 và đổi kiểu i32 <-> i64 / combinational i64 unit, comparisons and conversions |
| `loi.v` | Lõi: ngăn xếp giá trị, ngăn xếp khối, ngăn xếp lời gọi, bộ nhớ byte / the core |
| `nap.js` | Đọc .wasm, kiểm nằm trong tập, ghi tệp hex; ngoài tập thì báo lý do / loader, refuses anything outside the subset |
| `tb.v` | Bàn thử Icarus Verilog / testbench |
| `chay.js` | Chạy cùng bộ bài trên lõi và trên Node, so từng lời gọi / runs everything on the core and on Node |
| `bai/*.lenh` | Bài rẽ nhánh, gọi hàm, bộ nhớ; dòng `# goi:` là lời gọi thử / tests, `# goi:` lines are the calls |
| `ca-dac-ta.json`, `tao-ca-dac-ta.js` | 374 ca lấy từ `i32.wast` của bộ thử chính thức WebAssembly (commit ghim) / cases from the official testsuite |
| `ca-wast.json`, `tao-ca-wast.js` | Ca từ `br_table.wast`, `call_indirect.wast`, `i64.wast` (cùng commit), dựng bằng `wast2json` của WABT 1.0.34 / cases from three more testsuite files, built with WABT's `wast2json` |
| `hinh-thuc/chia.v` | Chứng bộ chia theo quy nạp / inductive proof of the divider |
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
- 6 lỗi cài cố ý (`-D LOI_CAI_...` trong `alu.v`, `loi.v`) đều bị bắt bằng so kết quả, đúng hàm bị ảnh hưởng: quên bẫy `INT_MIN/-1`, dấu số dư sai, quên mở rộng dấu `load16_s`, `br` làm rơi giá trị, quét quên `if` lồng, không trả ngăn xếp khối khi về.
- i64: 374/374 ca `i64.wast` khớp kết quả ghi trong đặc tả; 14 855 lời gọi bộ tính i64 (mọi phép với 23 số biên mỗi vế và số ngẫu nhiên) và 31 lời gọi `bai/so64.lenh` (hằng LEB 10 byte, nạp và ghi 8/16/32/64 bit có dấu, không dấu, ngoài bộ nhớ ở byte cuối, đổi kiểu, khối và `if` trả i64, đệ quy) khớp Node. Có i64 nên thêm 8 ca `br_table.wast` và 25 ca `call_indirect.wast` chạy được (tổng 134/142 và 62/65). Lỗi cài `LOI_CAI_I64_DICH` (dời lấy mod 32), `LOI_CAI_I64_TRAN` (quên bẫy MIN/-1), `LOI_CAI_I64_MO_RONG` (mở rộng không dấu thành có dấu), `LOI_CAI_I64_LOAD32S` (quên mở rộng dấu) đều bị bắt. Yosys `sat`: 19 tính chất bộ tính i64 đúng với mọi a, b 64 bit (`hinh-thuc/tinh-chat64.v`, như bản 32 bit, thêm đổi kiểu); 14 giải bằng SAT, 5 Yosys rút gọn thành hằng đúng.
- Yosys 0.33 `sat`: 17 tính chất của bộ tính i32 đúng với mọi a, b 32 bit (15 giải bằng SAT, 2 Yosys rút gọn thành hằng đúng): chỉ 4 phép chia bẫy và đúng điều kiện; `INT_MIN rem_s -1 = 0`; số dư `rem_s` cùng dấu số bị chia; các phép so sánh khớp nhau như quan hệ thứ tự, thứ tự có dấu = không dấu sau khi lật bit dấu; `(a-b)+b = a`; dời lấy mod 32; xoay trái rồi phải trả lại; `popcnt(x)+popcnt(~x) = 32`; `clz`, `ctz` chỉ đúng bit 1 đầu, cuối; mở rộng dấu. Lỗi cài `LOI_CAI_DIV_TRAN`, `LOI_CAI_REM_S` làm phép chứng hỏng.
- Đẳng thức chia, chứng theo quy nạp (`hinh-thuc/chia.v`, Yosys 0.33 `sat`, mỗi phần dưới 12 giây): (1) một bước của bộ chia đúng với mọi đầu vào ở 32 và 64 bit: nếu `A = P + R`, `R < b` thì sau bước vẫn vậy; (2) quy nạp bằng máy (`sat -tempinduct`) trên vòng lặp đúng module bước đó, ở 32 và 64 bit, cả có dấu: khi xong `A = a`, `R < |b|`, `a = ±P + r` theo mô-đun 2^W, số dư cùng dấu số bị chia, với `P = Σ q_k·b·2^k` (định nghĩa `q·b` theo các bit của `q`); (3) bộ chia tổ hợp cho đúng thương, số dư như vòng lặp: kiểm bằng BMC ở 8 bit; (4) kiểm chéo với phép `*` của Yosys ở 8 bit. Lỗi cài `LOI_CAI_CHIA_BUOC` (so sánh lệch một), `LOI_CAI_CHIA_DAU` (số dư theo dấu số chia) làm phép chứng hỏng và lệch Node.
  Division identity, proven by induction: one step for all inputs at 32 and 64 bits; machine induction over the loop of that same step, signed too; the combinational divider equals the loop (BMC at 8 bits); cross-check against Yosys's `*` at 8 bits.
- Yosys `synth`: lõi cỡ nhỏ (ROM 256 byte, bộ nhớ 64 byte, ngăn xếp 16, bảng 4 ô) tổng hợp ra 114 831 ô cổng chung, không chốt. Phần lớn là bộ chia 64 bit tổ hợp (64 tầng) và bộ nhân 64 bit; trước khi có i64: 39 731.

## FPGA (đo, chưa chạy bo thật) / FPGA (measured, never run on a board)

`fpga/vo.v` bọc lõi cỡ nhỏ (ROM 256 byte, bộ nhớ 64 byte, ngăn xếp 16, bảng 4 ô) với 7 chân: nạp qua thanh ghi dịch nối tiếp, đọc kết quả ra nối tiếp, để Yosys không bỏ bớt mạch. `node verilog/mach.js fpga [--dat]`. Công cụ: Yosys 0.33, nextpnr 0.6 (gói Ubuntu 24.04 `nextpnr-ecp5`, `nextpnr-ice40` 0.6-3build5). Không sinh bitstream, không nạp bo.
`fpga/vo.v` wraps the small core with 7 pins (serial load, serial result). No bitstream, no board.

- iCE40 (`synth_ice40`): 41 665 LUT4, 11 558 bộ cộng nhớ, 3 328 flip-flop. Không vừa chip iCE40 nào: lớn nhất là HX8K, 7 680 LUT.
  Does not fit any iCE40 (41 665 LUT4; the largest, HX8K, has 7 680).
- ECP5 (`synth_ecp5`): 57 509 LUT4, 5 916 CCU2C, 2 256 flip-flop, 10 bộ nhân 18x18. nextpnr-ecp5 `--85k` (LFE5U-85F, CABGA381): đặt được, dùng 70 789/83 640 ô logic (84%); tần số ước tính sau khi đặt 1,2 MHz. Đi dây chạy 50 phút chưa xong (còn khoảng 23 000 kết nối) thì dừng, nên chưa có tần số sau đi dây. Chip ECP5 nhỏ hơn (25F, 45F) không đủ ô.
  ECP5-85F: placed at 84% of the logic cells, 1.2 MHz estimated after placement; routing did not finish in 50 minutes.
- Lý do chính: bộ chia 64 bit và 32 bit đều là mạch tổ hợp một nhịp (64 và 32 tầng nối liền), cộng bộ nhân 64 bit. Đổi sang bộ chia nhiều nhịp (mỗi nhịp một tầng, đúng mạch đã chứng quy nạp trong `hinh-thuc/chia.v`) và dùng chung bộ chia, bộ nhân cho i32 và i64 thì mạch nhỏ đi nhiều; chưa làm.
  The single-cycle 64- and 32-bit dividers and the 64-bit multiplier dominate; a multi-cycle divider (one proven step per clock) is not done yet.

## Chưa làm, chưa kiểm / Not done, not checked

- Chưa nạp FPGA thật, chưa có tần số sau đi dây (xem mục FPGA). Bộ nhớ, ngăn xếp viết dạng đọc không đồng bộ, hợp mô phỏng; nạp FPGA thật cần đổi sang RAM khối đọc đồng bộ.
  No real FPGA, no timing, no vendor synthesis; memories use asynchronous reads (fine for simulation, a real FPGA needs block RAM).
- Phần chứng chia làm bằng tay, không do máy: luật dấu `(-x)·y = -(x·y)` để từ `±(|q|·|b|)` ra `q·b`; và bộ chia tổ hợp 32, 64 bit bằng vòng lặp chỉ dựa vào cách dựng (W bản của cùng module bước, `generate`): BMC chạy quá 8 phút ở 16 bit nên chỉ kiểm ở 8 bit. Chứng thẳng `a = q*b + r` bằng phép `*` của Yosys: 12 bit mất 21 giây, 16 bit quá 8 phút, không dùng được ở 32 bit.
  Done by hand: the sign rule of multiplication, and that the 32/64-bit combinational divider equals the loop (true by construction; BMC only at 8 bits, over 8 minutes at 16). A direct proof with Yosys's `*` does not scale past ~12 bits.
- Chưa kiểm hình thức lõi (chỉ bộ tính). Không có SymbiYosys trong gói Ubuntu 24.04 nên chưa dùng.
- Ngoài tập: f32, f64, SIMD, WASI và hàm nhập, hơn một bảng, lệnh bảng (`table.get/set/grow`, `0xFC`), biến toàn cục, `memory.size/grow`, khối nhận hay trả nhiều giá trị, nhiều kết quả, hơn 1 trang bộ nhớ, hàm khởi động.
- Ca thử của bộ thử chính thức mới lấy `i32.wast`, `br_table.wast`, `call_indirect.wast`, `i64.wast`; `block.wast`, `br.wast`, `loop.wast`, `if.wast`, `call.wast` chưa lấy.
- Giới hạn ngăn xếp của lõi (4 096 giá trị, 256 khối, 256 lời gọi) khác Node, nên đệ quy rất sâu bẫy ở chỗ khác Node; bài thử không chạm giới hạn này.
