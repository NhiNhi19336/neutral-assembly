# verilog/: lõi phần cứng chạy byte WebAssembly (tập i32)

Dự án phụ, tách khỏi lõi `@_x` (lõi không đổi). Một lõi máy ngăn xếp viết bằng Verilog đọc thẳng các byte lệnh WebAssembly mà bộ ghép `@_x` sinh ra, mỗi nhịp một byte.
A side project, separate from the `@_x` core (the core is unchanged). A stack-machine core in Verilog that runs the WebAssembly instruction bytes produced by the `@_x` assembler, one byte per clock.

```
tệp .lenh ──(src/ghep.js)──> .wasm ──(verilog/nap.js)──> ROM + bảng hàm + bộ nhớ đầu ──> verilog/loi.v
```

## Tệp / Files

| Tệp | Việc / Role |
|---|---|
| `alu.v` | Bộ tính i32 tổ hợp / combinational i32 unit |
| `loi.v` | Lõi: ngăn xếp giá trị, ngăn xếp khối, ngăn xếp lời gọi, bộ nhớ byte / the core |
| `nap.js` | Đọc .wasm, kiểm nằm trong tập, ghi tệp hex; ngoài tập thì báo lý do / loader, refuses anything outside the subset |
| `tb.v` | Bàn thử Icarus Verilog / testbench |
| `chay.js` | Chạy cùng bộ bài trên lõi và trên Node, so từng lời gọi / runs everything on the core and on Node |
| `bai/*.lenh` | Bài rẽ nhánh, gọi hàm, bộ nhớ; dòng `# goi:` là lời gọi thử / tests, `# goi:` lines are the calls |
| `ca-dac-ta.json`, `tao-ca-dac-ta.js` | 374 ca lấy từ `i32.wast` của bộ thử chính thức WebAssembly (commit ghim) / cases from the official testsuite |
| `hinh-thuc/tinh-chat.v`, `mach.js` | Kiểm hình thức và tổng hợp thử bằng Yosys / formal check and test synthesis with Yosys |

## Tập lệnh / Subset

`unreachable nop block loop if else end br br_if return call drop select local.get/set/tee i32.const`, mọi phép i32 số nguyên (so sánh, `clz ctz popcnt`, cộng trừ nhân, chia và dư có dấu, không dấu, phép bit, dời, xoay, `extend8_s extend16_s`), `i32.load load8_s/u load16_s/u store store8 store16` trên một bộ nhớ tới 1 trang (64 KiB), dữ liệu đầu dạng 0. Kiểu khối rỗng hoặc một i32.

Bẫy như đặc tả: chia cho 0, `INT_MIN / -1`, ngoài bộ nhớ, `unreachable`. `INT_MIN rem_s -1 = 0`, không bẫy. Lõi còn tự kiểm ngăn xếp không tụt dưới đáy khối (quy tắc kiểm hợp lệ của WASM); mã hợp lệ không bao giờ chạm.
Traps follow the spec. The core also checks the stack never goes below the current block base (the WASM validation rule).

Nhảy tới cuối khối (`br`, `if` sai, `else`) thì lõi quét tiếp tới byte `end` đúng tầng, không cần bảng phụ: ROM giữ đúng byte trong tệp .wasm.

## Chạy / Run

```
sudo apt-get install iverilog yosys      # Ubuntu 24.04: iverilog 12.0, yosys 0.33
npm run verilog                          # so với Node và i32.wast / compare with Node and i32.wast
npm run verilog-hinh-thuc                # Yosys sat
npm run verilog-tong-hop                 # Yosys synth
```

## Đã kiểm / Checked

- Icarus Verilog 12.0: 9 886 lời gọi (8 mô-đun) khớp Node từng kết quả và từng loại bẫy; 374/374 ca `i32.wast` khớp kết quả ghi trong bộ thử chính thức. Gồm mọi phép i32 với 18 số biên mỗi vế và số ngẫu nhiên, 3 tệp `bai/`, 4 ví dụ trong `vi-du/` nằm trong tập (4 ví dụ khác ngoài tập, bỏ qua có lý do).
- 6 lỗi cài cố ý (`-D LOI_CAI_...` trong `alu.v`, `loi.v`) đều bị bắt bằng so kết quả, đúng hàm bị ảnh hưởng: quên bẫy `INT_MIN/-1`, dấu số dư sai, quên mở rộng dấu `load16_s`, `br` làm rơi giá trị, quét quên `if` lồng, không trả ngăn xếp khối khi về.
- Yosys 0.33 `sat`: 15 tính chất của bộ tính i32 đúng với mọi a, b 32 bit: chỉ 4 phép chia bẫy và đúng điều kiện; `INT_MIN rem_s -1 = 0`; số dư `rem_s` cùng dấu số bị chia; các phép so sánh khớp nhau như quan hệ thứ tự, thứ tự có dấu = không dấu sau khi lật bit dấu; `(a-b)+b = a`; dời lấy mod 32; xoay trái rồi phải trả lại; `popcnt(x)+popcnt(~x) = 32`; `clz`, `ctz` chỉ đúng bit 1 đầu, cuối; mở rộng dấu. Lỗi cài `LOI_CAI_DIV_TRAN`, `LOI_CAI_REM_S` làm phép chứng hỏng.
- Yosys `synth`: lõi cỡ nhỏ (ROM 256 byte, bộ nhớ 64 byte, ngăn xếp 16) tổng hợp ra 41 517 ô cổng chung, không chốt.

## Chưa làm, chưa kiểm / Not done, not checked

- Chưa nạp FPGA thật, chưa đo tần số, chưa tổng hợp cho chip FPGA cụ thể (chỉ cổng chung của Yosys). Bộ nhớ, ngăn xếp viết dạng đọc không đồng bộ, hợp mô phỏng; nạp FPGA thật cần đổi sang RAM khối đọc đồng bộ.
  No real FPGA, no timing, no vendor synthesis; memories use asynchronous reads (fine for simulation, a real FPGA needs block RAM).
- Đẳng thức chia `a = q·b + r` ở 32 bit chưa chứng hình thức: Yosys `sat` chạy quá 10 phút chưa xong. Phần này chỉ kiểm bằng mô phỏng (i32.wast, ca biên, ngẫu nhiên).
  The 32-bit division identity is not formally proven (SAT did not finish in 10 minutes); simulation only.
- Chưa kiểm hình thức lõi (chỉ bộ tính). Không có SymbiYosys trong gói Ubuntu 24.04 nên chưa dùng.
- Ngoài tập: i64, f32, f64, SIMD, WASI và hàm nhập, `br_table`, `call_indirect`, bảng, biến toàn cục, `memory.size/grow`, lệnh `0xFC`, khối nhận hay trả nhiều giá trị, nhiều kết quả, hơn 1 trang bộ nhớ.
- Ca thử của bộ thử chính thức mới lấy `i32.wast`; `block.wast`, `br.wast`, `loop.wast`, `if.wast`, `call.wast` dùng nhiều thứ ngoài tập, chưa lọc.
- Giới hạn ngăn xếp của lõi (4 096 giá trị, 256 khối, 256 lời gọi) khác Node, nên đệ quy rất sâu bẫy ở chỗ khác Node; bài thử không chạm giới hạn này.
