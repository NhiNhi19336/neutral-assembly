# Tiếp theo / Next steps

Ghi lại để lần quay lại biết ngay đang ở đâu. Cập nhật 26/12/2026, bản 0.17.0 cộng thư viện, ba lớp kiểm khó tính và các dự án phụ.
A note for picking the work up again. Updated 26 Dec 2026, version 0.17.0 plus the library, three strict check layers and the side projects.

## Kiểm trước khi làm gì / Check first

```
npm run kiem-het          # sinh lại + bài thử + quét an toàn, dừng ở chỗ hỏng đầu / regenerate + tests + safety scan
node tools/kiem-het.js --khong-thu   # nhanh, bỏ bài thử / quick, no tests
node tools/hop-dong.js    # mọi hàm có kết quả đều có hợp đồng / every function with results has a contract
node tools/kiem-tinh.js   # kiểm tĩnh thư viện / static check of the library
ATX_HAT=1000 ATX_SO_HAT=100 node --test --test-name-pattern="thử ngẫu nhiên" tests/lib.test.js   # thử ngẫu nhiên sâu / deep random run
npm test                  # chỉ bài thử (lib.test.js chạy bộ giả lập ARM64, mất khoảng 25 phút) / tests only, about 25 minutes
```

Cần Node 18+; bài ARM64 và x86-64 cần thêm `clang` và `ld.lld`. / Node 18+; the ARM64 and x86-64 tests also need `clang` and `ld.lld`.

## Đã xong / Done

- Lõi @_x khóa cứng: mỗi `@N` một byte WebAssembly, đủ 437 mã của WebAssembly 2.0 kể cả SIMD (`docs/CU-PHAP.md`, `docs/BANG-MA.md`). Không thêm mã, không đổi cú pháp.
  Locked core: each `@N` is one WebAssembly byte, all 437 opcodes of WebAssembly 2.0 including SIMD.
- WASI preview1 đủ 46 hàm (`docs/WASI.md`).
- Dịch ra ARM64 (`docs/ARM64.md`), đã chạy trên chip ARM64 thật của GitHub qua workflow.
- Dịch ra x86-64 cho Linux và Windows (`docs/X64.md`), SIMD sang SSE tới 4.2.
- Thư viện chuẩn `lib/` (`docs/LIB.md`): math, mem, str, alloc, io, vec, audio (112 hàm) và big: số nguyên 128, 160, 256 bit (93 hàm, sinh bằng `tools/tao-so-lon.js`).
- Cả 8 tệp thư viện đã so với Node trên ARM64 (bộ giả lập, qemu, chip thật qua CI) và x86-64 Linux.
- Ba lớp khó tính: hợp đồng hàm, thử ngẫu nhiên hàng loạt, kiểm tĩnh (`docs/LIB.md`, mục Strict checks).
- `npm run kiem-het`: một lệnh kiểm hết, cũng chạy trong CI (bỏ bước bài thử vì CI chạy riêng).

- Dự án phụ `chip/` (`chip/README.md`): viết thẳng lệnh x86-64 (360 dạng, cả 16, 32, 128 bit) và ARM64 (146 dạng), có số thực, tách khỏi lõi, so từng byte với GNU as và llvm-mc, 9 ví dụ chạy thật, gần mọi dạng chạy thật so với cách tính riêng (`chip/nghia.js`).
  Side project `chip/`: direct x86-64 and ARM64 instructions, separate from the core, checked byte for byte against GNU as and llvm-mc.
- Dự án phụ `luong-tu/` (`luong-tu/README.md`): mô phỏng mạch lượng tử nhỏ viết bằng @_x (tối đa 20 qubit), kiểm bằng toán và so mô hình JS độc lập. Mô phỏng trên máy thường, không phải lượng tử thật.
  Side project `luong-tu/`: a small quantum circuit simulator written in @_x, checked with math and an independent JS model.
- Dự án phụ `verilog/` (`verilog/README.md`): lõi Verilog chạy byte WASM tập i32, i64, có `br_table`, `call_indirect`; mô phỏng Icarus khớp Node và bộ thử chính thức (`i32.wast`, `i64.wast`, phần lớn `br_table.wast`, `call_indirect.wast`), lỗi cài đều bị bắt; đẳng thức chia chứng theo quy nạp bằng Yosys; tổng hợp thử được.
  Side project `verilog/`: a Verilog core running WASM bytes (i32, i64, br_table, call_indirect), matches Node and the official testsuite.
- `verilog/rieng/` (`verilog/rieng/README.md`): cắt lõi Verilog còn đúng các lệnh một bài dùng, và biến một hàm i32, i64 không bộ nhớ thành mạch riêng không cần lõi. Khớp Node trong mô phỏng, chưa chạy bo thật.
  `verilog/rieng/`: trims the Verilog core to the ops a program uses, and turns an i32/i64 function without memory into its own circuit. Matches Node in simulation, never run on a board.

- 26/12: `luong-tu/` có đo làm sụp trạng thái, nhiễu đo, nhiễu hai qubit, rơi đúng chiều 1 → 0; `luong-tu/`, `giai-ma/`, `hien-thi/` khớp Node khi dịch ra x86-64 và ARM64; `giai-ma/` chạy trên lõi Verilog mô phỏng; 437 mã khớp WABT; `alloc` ở mép 4 GiB và `io` đọc lỗi, ghi thiếu đã có bài. Workflow riêng: `du-an-phu.yml`.
  26 Dec: measurement and the missing noise in `luong-tu/`; the side projects match Node as machine code; all 437 opcodes agree with WABT; library edge cases tested. Separate workflow `du-an-phu.yml`.
- 26/12: bản thử `gpu/` (`gpu/README.md`): dịch một hàm @_x chạy thẳng (24 mã, i32 và f32) ra WGSL, trang `gpu/cong-mang.html` cộng hai mảng trên GPU và so với CPU. Mới chạy trên GPU giả lập, chưa có card thật.
  26 Dec: the `gpu/` trial translates one straight-line @_x function to WGSL; only run on software GPUs so far.

- 26/12: dự án phụ `soi-tep/` (`soi-tep/README.md`): soi tệp `.wasm` lạ mà không chạy, 8 dấu hiệu có nguồn và tỉ lệ báo trên 133 gói npm. Còn: mã băm viết gọn trong vòng lặp, component, GC; firmware và `.exe` ngoài phạm vi.
  26 Dec: side project `soi-tep/`: inspects an unknown `.wasm` without running it; 8 sourced findings with measured rates on harmless files.
- 29/12: `soi-tep/` thêm theo dấu dữ liệu, so hai bản, đọc ngược gần mã người viết; so với WABT, wasm2js, ghi rõ chỗ thua. Đo trên bộ mã độc WasmMal: 99,2% tệp có dấu hiệu, nhưng gần như toàn máy đào CryptoNight. Còn: loại mã độc khác, lệnh bắt ngoại lệ, tệp lớn chưa theo hết dữ liệu.
  29 Dec: `soi-tep/` gains data flow, two-version compare and a decompiler, measured against WABT and wasm2js, and on a malware set that is nearly all CryptoNight miners.

- 27/12: bộ thử chính thức WebAssembly 2.0 chạy thẳng trên chip x86-64 và ARM64 (`docs/DAC-TA-CHIP.md`), nhờ đó sửa lỗi `@27` trên v128 của ARM64; trình duyệt thật, GPU Apple, Windows ARM64, macOS Intel, `soi-tep/` có workflow riêng (`docs/CHAY-O-DAU.md`, `gpu/README.md`).
  27 Dec: the official WebAssembly 2.0 testsuite runs natively on x86-64 and ARM64 and led to a fix for untyped select on v128; real browsers, an Apple GPU, Windows on ARM64 and macOS on Intel have their own workflows.
- 27/12: `wazero/` chạy vi-du, thư viện và ba dự án phụ trên máy WebAssembly viết bằng Go, khớp Node; `cpp/` cho C++ đi qua mã `@` rồi về, cùng lệnh và cùng kết quả. Nhờ C++ mà thấy trình ghép tràn ngăn xếp khi phần mã dài hơn khoảng 120 KB, đã sửa.
  27 Dec: `wazero/` runs the examples, library and side projects on a Go runtime; `cpp/` sends C++ through `@` codes and back. It exposed a stack overflow on code sections over about 120 KB, now fixed.

## Còn lại / Still open

Theo thứ tự nên làm / roughly in order:

1. Xong 28/12: gói thử Windows đã khớp trên hai laptop cá nhân (`docs/may-that/`).
   Done 28 Dec: the Windows test pack matched on two personal laptops.
2. Thêm hàm cho `big` nếu cần, sửa trong `tools/tao-so-lon.js` rồi `npm run so-lon`: ví dụ gcd, lũy thừa theo modulo, căn bậc hai nguyên. Mỗi hàm mới cần mô hình BigInt trong `tests/lib.test.js` (hàm `bigModel`).
   More `big` functions if needed (gcd, modular power, integer square root): edit the generator, add a BigInt model in the test.
3. Thử trên máy khác: Termux, Raspberry Pi, trang 16K/64K, wasm3, WAMR, Wasmtime.
4. `chip/`: SIMD/vector, địa chỉ theo RIP, vỏ PE cho Windows, fcsel trong bộ giả lập.
5. `luong-tu/`: còn nhiễu có nhiệt độ (chiều 0 → 1); ARM64 trên chip thật xem kết quả `du-an-phu.yml`; `giai-ma/` còn lỗi đo nhiều vòng, ghép cặp tổng quát; nếu cần thêm cổng (Rx, Ry, SWAP, Toffoli) thì thêm cả vào `tham-chieu.js`.
6. `verilog/`: biến toàn cục, `memory.size/grow`; lọc thêm ca từ `br.wast`, `block.wast`; sinh bitstream, nạp bo thật (iCE40-HX8K hoặc ECP5, đều vừa bản đủ i64). Mạch đã thu nhỏ 26/12, số đo trong `verilog/README.md`.
   `verilog/`: globals, memory.size/grow, more testsuite files; a bitstream and a real board (the full i64 core now fits both iCE40-HX8K and ECP5).
   `verilog/rieng/` nấc 2: bộ nhớ, tự chia khối dài ra nhiều nhịp, dùng chung bộ dời; chạy trên bo thật. / Level 2: memory, splitting long blocks over clocks, sharing shifters; a real board.
7. Những chỗ ghi "chưa kiểm" trong `docs/LIB.md`, `docs/ARM64.md`, `docs/X64.md`, `docs/RUI-RO.md`.

## Quy tắc giữ nguyên / Rules that stay

- Lõi khóa cứng như hợp ngữ: không thêm mã `@`, không đổi cú pháp. / The core stays locked.
- Chú thích song ngữ Việt + Anh, tên hàm tiếng Anh. / Bilingual comments, English function names.
- Không thư viện npm ngoài, không tệp nhị phân. Tệp sinh bằng script thì sửa script, không sửa tay.
  No outside npm packages, no binaries. Edit generators, not generated files.
- Trước khi đẩy: `npm run kiem-het` phải qua. / Before pushing, `npm run kiem-het` must pass.
