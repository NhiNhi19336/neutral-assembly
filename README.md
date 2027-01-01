# ![@_x](https://img.shields.io/badge/@__x-4B3B5A?style=flat-square) · neutral-assembly

**Chạy trên máy thật / real machines**

[![ARM64 trên chip thật](https://github.com/NhiNhi19336/neutral-assembly/actions/workflows/arm64-chip.yml/badge.svg)](https://github.com/NhiNhi19336/neutral-assembly/actions/workflows/arm64-chip.yml)
[![x86-64 trên Linux và Windows](https://github.com/NhiNhi19336/neutral-assembly/actions/workflows/x86-64.yml/badge.svg)](https://github.com/NhiNhi19336/neutral-assembly/actions/workflows/x86-64.yml)
[![Bộ thử chính thức WebAssembly 2.0 trên chip](https://github.com/NhiNhi19336/neutral-assembly/actions/workflows/dac-ta-chip.yml/badge.svg)](https://github.com/NhiNhi19336/neutral-assembly/actions/workflows/dac-ta-chip.yml)
[![Trình duyệt thật](https://github.com/NhiNhi19336/neutral-assembly/actions/workflows/trinh-duyet.yml/badge.svg)](https://github.com/NhiNhi19336/neutral-assembly/actions/workflows/trinh-duyet.yml)
[![GPU Apple qua WebGPU](https://github.com/NhiNhi19336/neutral-assembly/actions/workflows/gpu.yml/badge.svg)](https://github.com/NhiNhi19336/neutral-assembly/actions/workflows/gpu.yml)
[![macOS](https://github.com/NhiNhi19336/neutral-assembly/actions/workflows/macos.yml/badge.svg)](https://github.com/NhiNhi19336/neutral-assembly/actions/workflows/macos.yml)
[![Windows ARM64 và macOS Intel, tầng WebAssembly](https://github.com/NhiNhi19336/neutral-assembly/actions/workflows/may-khac.yml/badge.svg)](https://github.com/NhiNhi19336/neutral-assembly/actions/workflows/may-khac.yml)
[![Chạy ở đâu](https://github.com/NhiNhi19336/neutral-assembly/actions/workflows/chay-o-dau.yml/badge.svg)](https://github.com/NhiNhi19336/neutral-assembly/actions/workflows/chay-o-dau.yml)
[![Lượng tử, giải mã, hiển thị](https://github.com/NhiNhi19336/neutral-assembly/actions/workflows/du-an-phu.yml/badge.svg)](https://github.com/NhiNhi19336/neutral-assembly/actions/workflows/du-an-phu.yml)
[![Soi tệp lạ](https://github.com/NhiNhi19336/neutral-assembly/actions/workflows/soi-tep.yml/badge.svg)](https://github.com/NhiNhi19336/neutral-assembly/actions/workflows/soi-tep.yml)

**Giả lập, mô phỏng / emulated, simulated**

[![RISC-V trên qemu, chưa có SIMD](https://github.com/NhiNhi19336/neutral-assembly/actions/workflows/riscv64.yml/badge.svg)](https://github.com/NhiNhi19336/neutral-assembly/actions/workflows/riscv64.yml)
[![WebGPU trên GPU giả lập SwiftShader](https://github.com/NhiNhi19336/neutral-assembly/actions/workflows/gpu-gia-lap.yml/badge.svg)](https://github.com/NhiNhi19336/neutral-assembly/actions/workflows/gpu-gia-lap.yml)
[![Verilog, mô phỏng](https://github.com/NhiNhi19336/neutral-assembly/actions/workflows/verilog.yml/badge.svg)](https://github.com/NhiNhi19336/neutral-assembly/actions/workflows/verilog.yml)
[![Mạch riêng, mô phỏng](https://github.com/NhiNhi19336/neutral-assembly/actions/workflows/mach-rieng.yml/badge.svg)](https://github.com/NhiNhi19336/neutral-assembly/actions/workflows/mach-rieng.yml)
[![Bản vẽ vi mạch 130 nm, chưa đúc](https://github.com/NhiNhi19336/neutral-assembly/actions/workflows/vi-mach.yml/badge.svg)](https://github.com/NhiNhi19336/neutral-assembly/actions/workflows/vi-mach.yml)
[![Tệp nạp FPGA và SystemVerilog, chưa nạp bo](https://github.com/NhiNhi19336/neutral-assembly/actions/workflows/mach-bo.yml/badge.svg)](https://github.com/NhiNhi19336/neutral-assembly/actions/workflows/mach-bo.yml)

[![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.25633229.svg)](https://doi.org/10.5281/zenodo.25633229)

<div align="justify">

**An experimental, language-neutral assembly for WebAssembly. Each instruction is written as a number (`@106` = `i32.add`), so that any human language could, we hope, put its own words on top.**

Một thử nghiệm nhỏ: viết lệnh bằng số, gắn tên bằng tiếng nào cũng được, ghép ra `.wasm`. Bản dịch xuống chip ARM64 đã chạy trên giả lập và trên một loại chip ARM thật (máy chủ của GitHub).

Hy vọng sau này nó có thể giúp người học hiểu máy chạy thế nào bằng tiếng mẹ đẻ, làm tầng đáy cho những ngôn ngữ khác, và cho model AI viết code mà máy kiểm được. @_x (at-x): WebAssembly without names. Every opcode is a number, so no language owns the syntax. Assembler, ARM64/x86-64 compilers and a Verilog core, cross-checked against real hardware with Z3 proofs and mutation testing.

> **Trạng thái: đang phát triển, chưa xong.** Đây là dự án thử nghiệm, vẫn đang được làm tiếp và chưa được kiểm đủ. Không nên coi là đúng tuyệt đối hay dùng cho việc quan trọng.
>
> - Đã kiểm trên máy: bảng mã so với đặc tả WebAssembly 2.0, mọi mã ghép ra `.wasm` hợp lệ, bài thử chạy trên Node và Bun.
> - Bộ dịch ARM64 còn là thử nghiệm: đã chạy trên qemu-aarch64, bộ giả lập tự viết và một loại chip ARM64 thật (Arm Neoverse N2, máy chủ của GitHub, ngày 15/12/2026, không bài nào hỏng); chưa thử trên điện thoại Android hay Raspberry Pi. Ai có máy ARM64 (Raspberry Pi, máy chủ ARM, điện thoại Android qua Termux) tự thử được bằng `node tools/thu-chip-that.js`, xem mục "Thử trên chip ARM64 thật" trong `docs/ARM64.md`. SIMD trên ARM64 có đủ 236 lệnh (NEON). WASI trên ARM64 có đủ 46 hàm, mới so với `node:wasi`; ổ cắm chưa chạy trên ổ cắm thật.
> - Bộ dịch x86-64 (mới, thử nghiệm): mọi lệnh, kể cả 236 lệnh SIMD (dịch sang SSE tới 4.2), WASI đủ 46 hàm (Windows chỉ có fd 0..2, chưa có thư mục mở sẵn); ra tệp chạy được cho Linux và Windows, chỉ dùng lệnh của chip từ đời Intel Ivy Bridge (2012). Đã so với Node trên máy Linux x86-64; mỗi lần đẩy, 20 bài `.exe` chạy trên máy Windows của GitHub và so với Node trên chính máy đó; chưa thử trên máy Windows cá nhân. Xem `docs/X64.md`.
> - Bộ thử chính thức của WebAssembly 2.0, dịch ra mã máy và chạy thẳng trên chip x86-64 và ARM64 của GitHub: 51 163 ca đúng, 0 sai, 2 813 ca bỏ có ghi lý do. Xem `docs/DAC-TA-CHIP.md`.
> - Trang demo `atx-demo.html` chạy trên trình duyệt thật của máy GitHub: đủ 17 bài mẫu, cộng 115 556 lệnh gọi khớp Node. Xem `docs/CHAY-O-DAU.md`.
> - macOS (máy chip Apple của GitHub): chỉ chạy tầng WebAssembly trên Node và bộ giả lập ARM64; chưa có bản dịch ra tệp chạy thẳng cho macOS.
> - Dự án phụ, tách khỏi lõi (lõi không đổi): `chip/` (viết thẳng lệnh x86-64, ARM64 bằng số), `verilog/` (lõi mạch chạy byte WebAssembly, mới mô phỏng và đi dây cho ECP5 và iCE40-HX8K, chưa có bo thật), `luong-tu/` (mô phỏng mạch lượng tử nhỏ), `giai-ma/` (giải mã sửa lỗi lượng tử bằng phép tính bit), `hien-thi/` (chương trình tự vẽ vào khung hình trong bộ nhớ, vỏ JS 851 byte; hoặc vẽ trên terminal qua WASI, không JS), `soi-tep/` (soi tệp `.wasm` lạ mà không chạy nó: đòi quyền gì, chỗ nào đáng xem, kèm lệnh `@` và vị trí byte). Mỗi thư mục có README ghi đã kiểm gì, chưa kiểm gì.
> - `tay-robot/` là món đồ chơi riêng của tác giả, mong mọi người thông cảm. Bản vẽ, tải trọng và sức bền đều tính nghiêm túc, nhưng chỉ là tính trên máy: chưa ai in, chưa ai ráp, chưa có chứng nhận an toàn. Bản vẽ có giấy phép riêng (CC BY-NC 4.0).
>   `tay-robot/` is the author's personal toy, please bear with it. Its drawings, loads and strength are worked out seriously, but only computed: nobody has printed or built it, and it has no safety certification. The drawings have their own licence (CC BY-NC 4.0).
> - Còn thiếu và chưa kiểm: xem mục "Còn mở" trong `docs/RUI-RO.md`.

@_x là một cách viết khác của WebAssembly, không phải tập lệnh mới. Cùng một hàm cộng a + b:

```
WebAssembly (WAT)                    @_x (số)       @_x + gói tiếng Việt
(func (export "cong")                @0:1 cong 2    hàm cong 2
      (param i32 i32) (result i32)
  local.get 0                        @32 0          lấy 0
  local.get 1                        @32 1          lấy 1
  i32.add)                           @106           cộng
                                     @11            hết
```

Giống nhau: cùng lệnh, cùng thứ tự, ghép ra cùng byte máy. Khác nhau: WAT dùng chữ tiếng Anh cố định, @_x dùng số để gói tiếng nào cũng gắn tên lên được. Cột thứ hai và thứ ba ghép ra cùng một tệp `.wasm` 42 byte (gói tiếng Việt mẫu là `goi/vi-mau.json`).

@_x is another way of writing WebAssembly, not a new instruction set: same instructions, same order, same bytes; only the names are numbers, so any language can put its own words on top.

Tầng thấp của ngôn ngữ trung lập @_x. Mỗi `@N` là đúng một byte lệnh WebAssembly, viết bằng số thập phân: `@32` là `local.get`, `@65` là `i32.const`, `@106` là `i32.add`. Lệnh có tiền tố viết `@252:k` hoặc `@253:k`: byte tiền tố rồi k mã hóa LEB128, ví dụ `@252:10` là `memory.copy` (`FC 0A`), `@253:174` là `i32x4.add` (`FD AE 01`). Bảng phủ trọn WebAssembly 2.0, cả SIMD 128-bit. Tệp `.lenh` được ghép thẳng ra `.wasm`, không qua WAT.

Lõi chỉ có số. Tên bằng tiếng nào cũng là một gói tên đặt bên trên, đổi qua lại 1-1 và không đổi một bit nào của tệp `.wasm`.

```
# cộng hai số
@0:1 cong 2
@32 0
@32 1
@106
@11
```
Or EX R : @0:1 - 2
@32 0 @32 1 @106 @11

Một điều nhỏ mà mình thấy vui: trước khi chạy, máy đọc hết chương trình @_x
và kiểm kiểu của từng lệnh. Sai một chỗ là nó nhất quyết không chạy.
Công này là của bộ kiểm WebAssembly, @_x chỉ được thừa hưởng.

A small thing we enjoy: before anything runs, the whole @_x program is read
and every instruction is type-checked. One mistake and it simply refuses to run.
The credit goes to WebAssembly's validator; @_x just inherits it.

## Viết tay / By hand

EX:

```
@0:1 fib 127 : 127
@0:2 127 127 127
@65 0 @33 1
@65 1 @33 2
@2 64
  @3 64
    @32 0 @69 @13 1
    @32 1 @32 2 @106 @33 3
    @32 2 @33 1
    @32 3 @33 2
    @32 0 @65 1 @107 @33 0
    @12 0
  @11
@11
@32 1
@11
```

```
$ node lenh.js chay vi-du/fibonacci.lenh fib 10
55
```

```
@32 1 @32 2 @106 @33 3
```

```
ldr x9, [sp, #8]
str x9, [sp, #32]
ldr x9, [sp, #16]
str x9, [sp, #40]
ldr w9, [sp, #32]
ldr w10, [sp, #40]
add w9, w9, w10
str x9, [sp, #32]
ldr x9, [sp, #32]
str x9, [sp, #24]
```

```
local.get 1   20 01   00100000 00000001   @32 1
local.get 2   20 02   00100000 00000010   @32 2
i32.add       6A      01101010            @106
local.set 3   21 03   00100001 00000011   @33 3
```

## Ký hiệu gọn / Compact symbols

```
@f - 2      @0:1 - 2
@l.g 0      @32 0
@l.g 1      @32 1
@n32.+      @106
@n32.c 2    @65 2
@n32.*      @108
@end        @11
```

[437 lệnh / instructions](goi-gon/BANG.md)

## Chạy thử

Cần Node 18 trở lên, không cần cài thêm gì. Lệnh `wasi` và bài thử WASI đã chạy trên Node 22.

```
node lenh.js ghep vi-du/cong.lenh -o cong.wasm     # ghép và kiểm hợp lệ
node lenh.js chay vi-du/giai-thua.lenh giai_thua 20  # 2432902008176640000
node lenh.js chay vi-du/nhieu-ket-qua.lenh chia_du 17 5  # 3 2
node lenh.js byte vi-du/cong.lenh                   # từng dòng ra byte nào
node lenh.js tach cong.wasm                         # đọc ngược về @
node lenh.js doi vi-du/lon-nhat.lenh --sang goi/vi-mau.json
node lenh.js wasi vi-du/xin-chao-wasi.lenh            # chạy như chương trình WASI: Xin chào, @_x!
node lenh.js arm64 vi-du/fibonacci.lenh -o fib.s     # dịch thẳng ra hợp ngữ ARM64 (số nguyên và số thực)
node lenh.js chay-arm64 vi-du/giai-thua.lenh giai_thua 20  # cần clang, ld.lld; chạy trong bộ giả lập
qemu-aarch64-static fib < /dev/null                 # tệp ELF ở trên chạy được trên qemu hoặc máy Linux ARM64
node lenh.js arm64 vi-du/doi-so-wasi.lenh --elf ds  # chương trình WASI dịch ra ARM64, gọi thẳng syscall Linux
qemu-aarch64-static ds mot hai                      # in từng đối số, mã thoát = số đối số
node lenh.js arm64 tep.lenh --elf t --dir ./du-lieu:/dl  # cấp thư mục ./du-lieu cho chương trình, bên trong gọi là /dl
npm test
npm run kiem-het                                  # kiểm hết bằng một lệnh, xem dưới
node tools/thu-chip-that.js                       # trên máy Linux ARM64: chạy thẳng trên chip, so với Node
node lenh.js chay-x64 vi-du/giai-thua.lenh giai_thua 20   # dịch ra x86-64, chạy thẳng (máy Linux x86-64)
node lenh.js x64 vi-du/fibonacci.lenh --exe fib.exe --os windows   # tệp .exe cho Windows
```

`npm run kiem-het` (`tools/kiem-het.js`) chạy theo thứ tự, dừng ở chỗ hỏng đầu tiên và in một dòng tóm tắt: (1) chạy lại mọi script sinh mã, tệp đã commit phải khớp y; (2) `npm test`; (3) quét secret cả lịch sử git, tệp nhị phân, phụ thuộc ngoài, demo tải từ ngoài. Lệnh chỉ đọc, không sửa, không đẩy. Thêm `--khong-thu` để bỏ bước 2 (CI dùng cách này vì đã chạy bài thử riêng).

`npm run kiem-het` runs, in order, stopping at the first failure with a one-line summary: regenerate and compare every generated file, `npm test`, then a safety scan (secrets in git history, binaries, outside dependencies, outside loads in the demo). Read-only.

App demo: mở `demo/index.html`, hoặc bản một tệp `demo/atx-demo.html`, chạy không cần mạng.

## Trong repo

- `src/bang-ma.js`: bảng 437 mã (172 của 1.0, 29 thêm ở 2.0, 236 lệnh SIMD), nguồn duy nhất cho mọi thứ khác; chỉ có số và chữ ký, không có chữ của tiếng nào
- `giai-thich/vi.json`: lời giải thích nghĩa từng mã bằng tiếng Việt, dùng để sinh `docs/BANG-MA.md`
- `src/ghep.js`, `src/tach.js`, `src/leb.js`: ghép và tách
- `src/goi.js`: nạp gói tên, đổi qua lại
- `src/arm64.js`: dịch 437 mã (mọi lệnh 2.0: số nguyên, số thực, bảng funcref và externref, bộ nhớ khối, SIMD sang NEON) thẳng ra hợp ngữ ARM64
- `src/arm64-wasi.js`: đủ 46 hàm WASI preview1 cho ARM64, mỗi hàm dịch thành lời gọi hệ thống Linux (tệp, thư mục, liên kết, poll, tín hiệu, ổ cắm), có bảng fd và chặn đi ra ngoài thư mục được cấp
- `tools/gia-lap-arm64.js`: bộ giả lập AArch64 nhỏ để chạy tệp ELF đó trên máy không phải ARM
- `src/x64.js`: dịch 437 mã (mọi lệnh 2.0) ra hợp ngữ x86-64, ghép thành ELF cho Linux hoặc `.exe` cho Windows (chỉ gọi kernel32); `src/x64-simd.js`: bảng 236 lệnh SIMD sang SSE tới 4.2, in ra `docs/X64-SIMD.md` bằng `tools/tao-simd-x64.js`; `src/x64-wasi.js`, `src/x64-wasi-linux.js`, `src/x64-wasi-win.js`: WASI, Linux và Windows đủ 46 hàm (Windows chỉ stdio)
- `tools/kiem-x64.js`, `tools/goi-thu-windows.js`: so tệp chạy được với Node; đóng gói bài thử để chạy trên Windows chỉ cần Node
- `src/wasi.js`: bảng 46 hàm WASI preview1 để bộ ghép kiểm chữ ký, và một WASI nhỏ cho trang demo
- `goi/`: gói tham chiếu (tên trong đặc tả) và gói tiếng Việt mẫu
- `lib/`: thư viện chuẩn viết bằng `.lenh` (toán, bộ nhớ, chữ, cấp phát, vào ra WASI, mảng f32, âm thanh, số nguyên lớn 128/160/256 bit); nạp bằng `--lib`, xem `docs/LIB.md`. `lib/big.lenh` sinh bằng `tools/tao-so-lon.js`; `tools/hop-dong.js` (hợp đồng hàm) và `tools/kiem-tinh.js` (kiểm tĩnh) giữ thư viện khó tính
- `vi-du/`: 17 bài mẫu, từ cộng hai số đến bảng nhảy, gọi gián tiếp, hàm nhập từ ngoài, bộ nhớ khối, bảng tham chiếu, nhiều kết quả, cộng mảng bằng SIMD, in chữ và đọc đối số qua WASI
- `docs/CU-PHAP.md`: cú pháp, vì sao khai báo là `@0:k` chứ không phải `@96`, vì sao `@252:k`, `@253:k` không lẫn với `@0:k`, cách viết hằng 16 byte và chỉ số làn
- `docs/BANG-MA.md`: bảng mã đầy đủ (sinh tự động)
- `docs/ARM64.md`: cách dịch ra ARM64, bẫy, giao thức chạy, đã kiểm gì và còn thiếu gì
- `docs/X64-SIMD.md`: bảng lệnh SIMD x86-64, mỗi mã @253 với đúng các lệnh máy sinh ra (sinh tự động)
- `docs/X64.md`: cách dịch ra x86-64, vì sao chọn tệp PE gọi kernel32 cho Windows, đã kiểm gì và còn thiếu gì
- `docs/WASI.md`: cách gọi WASI, bảng 46 hàm, cấu trúc trong bộ nhớ, mã lỗi, những gì đã chạy thật
- `docs/THEM-NGON-NGU.md`: cách thêm một ngôn ngữ, nạp 13 gói cũ
- `docs/NGHIEN-CUU-CHIP.md`: hạ xuống ARM64/x86-64, bộ nhớ, i64/f64, cổng syscall, chạy trên vi điều khiển
- `docs/LIB.md`: thư viện chuẩn, danh sách hàm, đã kiểm gì, chưa kiểm gì
- `docs/TIEP-THEO.md`: đã xong gì, còn gì, lệnh nào để kiểm (cho lần quay lại)
- `docs/RUI-RO.md`: nhật ký rủi ro từng bước và những gì còn chưa kiểm được
- `chip/`: dự án phụ, tách khỏi lõi: viết thẳng lệnh x86-64 (391 dạng, cả 16, 32, 128 bit, số thực, ô nhớ có chỉ số) và ARM64 (146 dạng) bằng số, mỗi chip một bảng (hợp ngữ riêng từng CPU, không phải lõi trung lập), chương trình không mang qua chip khác được; so từng byte với GNU as và llvm-mc, gần mọi dạng chạy thật so với cách tính riêng. Xem `chip/README.md`
- `verilog/`: dự án phụ, lõi máy ngăn xếp bằng Verilog chạy thẳng byte WebAssembly (tập i32, i64), so với Node trong mô phỏng; đi dây xong cho ECP5-45F ở 47,7 MHz và iCE40-HX8K ở 34,8 MHz, chưa nạp lên bo thật. Xem `verilog/README.md`
- `luong-tu/`, `giai-ma/`: dự án phụ viết bằng @_x thuần: mô phỏng mạch lượng tử 1 tới 20 qubit, và giải mã sửa lỗi lượng tử (mã lặp, mã nhỏ). Chỉ là phép tính trên máy thường, không nối với máy lượng tử nào
- `docs/CHAY-O-DAU.md`: @_x đã chạy thật ở đâu (Node, Deno, Bun, Wasmtime, wasm3), đúng hay sai
- `.github/workflows/`: CI chạy mỗi lần đẩy trên máy của GitHub: Linux x86-64, Windows, ARM64 thật, macOS chip Apple, mô phỏng Verilog, nhiều máy WebAssembly; action nào dùng cũng ghim theo mã commit, không đọc secret

## Kiểm độ chính xác thế nào

- Bảng mã được so tự động với tệp nguồn của đặc tả WebAssembly 2.0: 437/437 khớp byte và tên (phần 1.0 vẫn khớp 172/172 với đặc tả 1.0). Tên lệnh SIMD đọc qua bảng macro của đặc tả, không gõ tay.
- Mỗi mã được đặt vào một mô-đun và kiểm bằng `WebAssembly.validate`, rồi tách và ghép lại phải ra đúng byte cũ.
- 136 lệnh số được chạy thật và so với cách tính viết riêng: 7944 phép so cho 1.0, 257 phép so cho 13 lệnh mở rộng dấu và đổi kiểu bão hòa của 2.0.
- Cả 236 lệnh SIMD được chạy thật và so từng làn với cách tính viết riêng: mọi chỉ số làn, nhiều bộ chỉ số xáo trộn, NaN có đuôi khác nhau, 0 và -0, biên tràn và bão hòa, nạp ghi ở địa chỉ lệch và ca vượt cuối bộ nhớ.
- Bộ nhớ khối, bảng, tham chiếu, nhiều kết quả và cả 8 dạng đoạn phần tử, 3 dạng đoạn dữ liệu được chạy thật với kết quả tính tay, kể cả các ca phải bẫy.
- Bảng 46 hàm WASI preview1 sinh từ tệp witx của đặc tả, khớp thêm wasi-libc và Node. 41 hàm được chạy thật trên `node:wasi` và so với tệp, giờ, đối số của máy chủ; bài mẫu WASI cho kết quả giống nhau trên Node và Bun.
- Các bài thử cũ cũng qua trên Bun (JavaScriptCore), máy ảo khác V8.
- 17 bài mẫu chạy ra đúng kết quả. `vi-du/cong.lenh` ra đúng 44 byte giống bản viết tay của repo cũ.
- Một phần bản hạ tay sang x86-64 đã chạy thật.
- Bộ dịch ARM64 được so với Node qua hơn 480 000 lệnh gọi (trong đó hơn 380 000 cho 236 lệnh SIMD dịch ra NEON), kể cả bẫy chia 0, tràn, vượt bộ nhớ, NaN khi cắt số thực, vượt bảng, ô bảng rỗng, sai chữ ký khi gọi gián tiếp; NaN so theo đặc tả, còn lại khớp từng bit. Mã chạy trên qemu-aarch64 và trên bộ giả lập tự viết, hai bên ra giống hệt nhau. Trọn bộ thử cũng qua trên qemu đặt lõi Cortex-A53 (ARMv8.0), nên mã không cần lệnh của chip mới. Ngày 15/12/2026 chạy trên chip ARM64 thật lần đầu, máy chủ ARM64 của GitHub (lõi Arm Neoverse N2, Linux aarch64, trang 4 KiB): 7/7 bài nhanh, bộ thử ARM64 42 bài qua, 0 hỏng, 1 bài bỏ qua vì cần máy x86-64 để đối chiếu; 11 942 lần chạy tệp ELF thẳng trên chip, ra giống hệt bộ giả lập và khớp Node ([lần chạy](https://github.com/NhiNhi19336/neutral-assembly/actions/runs/49595833594)). Mới một loại chip; điện thoại Android (Termux), Raspberry Pi, nhân trang 16 KiB hay 64 KiB chưa thử.
- Chương trình WASI dịch ra ARM64 (đủ 46 hàm) chạy thẳng trên qemu. 11 hàm cơ bản: 2 805 lệnh gọi và 15 lần chạy cả chương trình so với `node:wasi`. 35 hàm tệp, thư mục, poll, tín hiệu, ổ cắm: 4 662 lệnh gọi trên ba hộp cát giống hệt (Node, qemu, bộ giả lập), kể cả quét biên mọi con trỏ, rồi so cây thư mục sau khi chạy; qemu và bộ giả lập giống hệt, Node giống trừ các chỗ đã ghi. Những chỗ khác Node phần lớn là lỗi của Node (liên kết mềm ra được ngoài hộp cát, vài ca làm Node treo hoặc sập), ghi trong `docs/WASI.md` và `docs/ARM64.md`. Không hàm nào phải bỏ.

Chi tiết và các điểm còn mở ở `docs/RUI-RO.md`.

## Thử dạy model / Teaching a small model

Mình đã thử cho một model nhỏ học viết @_x, và nó viết được thật, dù còn sai:

- Model: Qwen2.5-Coder-0.5B + LoRA, train trên Colab T4.
- Dữ liệu: 3 000 bài @_x có mô tả tiếng Việt; bài nào cũng được ghép, chạy và khớp đáp số trước khi đưa vào.
- Xuất GGUF q8_0 (khoảng 506 MB), chạy trên điện thoại Android qua Termux + llama.cpp.
- Thử 5 bài đặt tên mới: đúng 4, sai 1. Điểm trên bộ bài chưa thấy chưa có.

Mới là chạy thử đường đi, chưa phải model hoàn chỉnh. Model không nằm trong repo. Dữ liệu dạy, khi có trong repo, chỉ ở dạng bản nén trong thư mục `du-lieu/` (mỗi bài đã có máy chấm).

We tried teaching a small model to write @_x: Qwen2.5-Coder-0.5B with LoRA, trained on a Colab T4 with 3,000 @_x tasks (Vietnamese descriptions, each one assembled, run and checked before use). Exported to GGUF q8_0 (about 506 MB), it runs on an Android phone via Termux + llama.cpp. On 5 tasks with new names it got 4 right and 1 wrong; no score on the held-out set yet. This is a first end-to-end run, not a finished model, and the model is not in this repo. Training data, when included, is only a zip in `du-lieu/` (every task checked by a grader).

## English

@_x is a neutral low-level notation: each `@N` is exactly one WebAssembly opcode byte in decimal (prefixed ops as `@252:k` / `@253:k` = prefix byte then LEB128 k; full WebAssembly 2.0 including 128-bit SIMD, 437 opcodes), and `.lenh` files assemble straight to `.wasm`. Programs can call WASI preview1 (46 imports checked against the witx spec). Status: work in progress, experimental, not fully verified. All 437 opcodes (WebAssembly 2.0 including SIMD, which goes to NEON) also compile straight to AArch64 assembly, and all 46 WASI preview1 imports are translated to Linux syscalls (files, directories, symlinks with sandbox checks, poll, signals, sockets); it is differentially tested against Node on qemu-aarch64 and on a small AArch64 emulator (both agree), and on one physical ARM64 chip so far (GitHub's ARM64 runner, Arm Neoverse N2, 15 Dec 2026: no failures, 11,942 native ELF runs identical to the emulator and matching Node; Android phones and Raspberry Pi not tried yet). The whole suite also passes on qemu set to a Cortex-A53, ARMv8.0 only. All opcodes, SIMD included (lowered to SSE up to SSE4.2 from a generated table), also compile to x86-64 (Linux ELF, or a Windows .exe that imports only kernel32, plus bcrypt for random_get; Ivy Bridge-era instructions only; all 46 WASI imports on Linux and Windows, Windows limited to stdio for now), tested against Node on Linux; the Windows .exe build runs on GitHub's Windows runner on every push (20 tests, compared with Node on that machine), and the same 20 tests matched on two personal Windows laptops (`docs/may-that/`). To try it on a real ARM64 Linux machine, Raspberry Pi or Android/Termux: `pkg install git nodejs clang lld` (or apt), clone, then `node tools/thu-chip-that.js`; it writes `bao-cao-chip-arm64.txt` to send back. Human-language names live in separate name packs that map 1-1 to the numbers and never change the output bytes. The opcode table is checked mechanically against the spec source, every opcode is validated and round-tripped, and numeric ops are tested against an independent reference. macOS (GitHub's Apple silicon runner) runs only the WebAssembly layer. Side projects, separate from the core: `chip/` (x86-64 and ARM64 instructions as numbers, byte-checked against GNU as and llvm-mc, run-time checked against an independent model), `verilog/` (a Verilog core running WebAssembly bytes, simulated and routed for ECP5 and iCE40-HX8K, no real board yet), `luong-tu/` and `giai-ma/` (small quantum circuit simulation and error-correction decoding, plain arithmetic on a normal machine), `hien-thi/` (programs draw into an in-memory frame buffer shown by an 851-byte JS shell, or draw on a terminal through WASI with no JS), `soi-tep/` (inspects an unknown `.wasm` without running it: permissions, places worth a look, `@` instruction and byte offset).

### Máy thật của tác giả / The author's own machines

Không phải máy GitHub, nên không có huy hiệu. Bảng đầy đủ, tệp gốc và cả chỗ lệch: [`docs/may-that/`](docs/may-that/README.md).
Not GitHub runners, so no badge. Full table, raw files and mismatches: [`docs/may-that/`](docs/may-that/README.md).

- **CPU x64, Windows:** laptop Intel Core i5 và Core i7, mỗi máy 342 223 lệnh gọi khớp Node v26.15.1. / Two Intel laptops, 342,223 calls each, matching Node.
- **GPU Nvidia RTX 3050 Laptop:** cộng mảng i32 và f32 khớp CPU từng bit ở 1 048 576 và 8 388 608 ô. Tính cả chép thì GPU chậm hơn CPU; không tính chép, ở 8 388 608 ô GPU nhanh từ 1,0 tới 2,5 lần tùy lần chạy. / Bit-exact against the CPU. Slower than the CPU once copying is counted; without copying, 1.0 to 2.5 times faster at 8,388,608 elements, varying by run.

<a href="https://github.com/NhiNhi19336/neutral-assembly-rs/blob/main/anh/tranh-trai-cay-goc.jpg"><img src="https://raw.githubusercontent.com/NhiNhi19336/neutral-assembly-rs/main/anh/tranh-trai-cay-hihi.webp" align="right" width="150" alt="Tranh trái cây, © Tuệ Nhi, để cho đẹp hihi"></a>
Một chuyện khác khi chưa ngủ ...
Mọi người ạ, lúc có thời gian mình đã cho @_x đi thử nghiệm về soi mã vài nơi, mình mạnh dạn hơn và trong số đó tôi đã không thể tin, tất nhiên tôi ko hy vọng nó tìm ra bug thật, nhưng ít nhất nó đang có ích, hãy nhìn này: https://gcc.gnu.org/bugzilla/show_bug.cgi?id=130102
Mình bắt đầu cảm nhận @_x cũng có thể đi soi mã ở khoản này, thêm một công cụ tự soi cả chính nó khi kết hợp ngôn ngữ khác, cũng không chắc trong tương lai nó có ích gì cho mọi người hay không. Quá trình kiểm thử và chạy differential fuzzing `@_x` đối chiếu với các trình biên dịch mã máy, runtime và công cụ tổng hợp phần cứng rất có ý nghĩa với mình.

### Lõi Verilog / FPGA (Đang thử nghiệm)

> Dự án đang trong giai đoạn **thử nghiệm (R&D / học tập)**, phần mạch riêng và lõi Verilog mới dừng ở mức mô phỏng / ước lượng (`nextpnr`), **chưa nạp chạy trên bo mạch thật**.

- **Đã kiểm trong mô phỏng:**
  - `iCE40-HX8K` (chỉ `i32`): dùng `92%` ô, ước `36,9 MHz`; khớp Node `10.097/10.097` lần gọi và `374` ca `i32.wast` (gặp lệnh `i64` thì dừng có báo lỗi).
  - `ECP5` (đủ `i64`): giảm từ `22.360` xuống `8.855 LUT`, ước `38,6 MHz` trên `45F` (trước `24,8 MHz`), vừa cả bo `25F`.
- **Giới hạn / chưa kiểm xong:**
  - Bản `i64` chưa vừa `iCE40-HX8K` (`130%` ô).
  - Chia sẻ mạch để giảm ô cổng làm tăng số nhịp chạy (`fib(20)` tăng từ `875.637` lên `1.280.613` nhịp).
  - Tệp nạp Colorlight, dây/chân cắm và cổng COM thật **chưa thử**; một số lỗi đã sửa bên RISC-V vẫn cần đồng bộ lại cho ARM64 và x86-64.

## Tác giả / Author

NhiNhi19336 tạo và thiết kế @_x: ý tưởng lệnh bằng số, cách đặt lõi, hướng đi, các thao tác kiểm trên máy cá nhân và các quyết định. Claude (Anthropic) hỗ trợ viết mã, bài thử và tài liệu theo yêu cầu.
NhiNhi19336 created and designed @_x; Claude (Anthropic) helped write the code, tests and docs.

## Ghi công

Bảng mã dựa trên đặc tả WebAssembly của nhóm cộng đồng W3C. Phần nghiên cứu chip tham khảo WABT, WAMR, wasm3, wasm2c và Wasmtime. Ý tưởng `@` số và các gói tên cũ đến từ repo neutral-language.

## Giấy phép

Apache 2.0, xem `LICENSE` và `NOTICE`. Copyright 2026 Tuệ Nhi.

</div>
