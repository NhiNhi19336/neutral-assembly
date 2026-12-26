# Dịch @_x thẳng ra RISC-V / Translating @_x to RISC-V

`src/riscv64.js` dịch một mô-đun ra hợp ngữ RISC-V 64 bit, LLVM ghép thành ELF tĩnh cho Linux. Đây là chip thứ ba, sau [ARM64](ARM64.md) và [x86-64](X64.md), cùng cách dịch, cùng mã bẫy, cùng giao thức gọi.
`src/riscv64.js` translates a module to 64-bit RISC-V assembly; LLVM links a static Linux ELF. Third chip after ARM64 and x86-64, with the same translation scheme, trap codes and call protocol.

```
node tools/riscv64.js dich vi-du/fibonacci.lenh -o fib.s --elf fib   # hợp ngữ và ELF / assembly and ELF
node tools/riscv64.js chay vi-du/giai-thua.lenh giai_thua 20         # chạy một hàm / run one function
node tools/riscv64.js wasi vi-du/doi-so-wasi.lenh mot hai            # chương trình WASI / a WASI program
node --test tests/riscv64.test.js                                    # bài thử, khoảng 3 phút / tests, about 3 minutes
```

Cần `clang`, `ld.lld`; chạy thì cần thêm `qemu-riscv64` (gói `qemu-user` của Ubuntu) hoặc máy RISC-V. Cần gói tên hay thư viện thì ghép ra `.wasm` bằng `lenh.js ghep` trước rồi đưa tệp đó vào.
Needs `clang` and `ld.lld`; running also needs `qemu-riscv64` or a RISC-V machine. For name packs or libraries, build a `.wasm` with `lenh.js ghep` first.

## Phạm vi / Scope

- Có / done: mọi lệnh WebAssembly 1.0 và 2.0 trừ SIMD (201 trên 437 mã), 11 hàm WASI: `args_*`, `environ_*`, `clock_*`, `fd_read`, `fd_write`, `random_get`, `sched_yield`, `proc_exit`.
- Chưa có, báo lỗi rõ khi dịch / not yet, refused with an error: 236 lệnh SIMD (nên `lib/vec`, `lib/audio` chưa dịch được), 35 hàm WASI còn lại (tệp, thư mục, ổ cắm), RISC-V 32 bit.
- Chỉ dùng lệnh RV64G, không lệnh nén, không nhóm B, không vectơ / RV64G only: no compressed, bit-manipulation or vector instructions.

## Chỗ RISC-V khác WebAssembly / Where RISC-V differs

| Phép / Operation | RISC-V tự làm / RISC-V does | WebAssembly cần / needs | Cách làm / Solution |
|---|---|---|---|
| chia cho 0, `INT_MIN / -1` | không bẫy, ra -1 hay `INT_MIN` | bẫy / trap | kiểm trước khi chia / check first |
| lệnh 32 bit | nới dấu lên 64 bit | ô i32 giữ 32 bit cao bằng 0 | ghi `sw` + `sw zero` |
| cắt số thực ra số nguyên | kẹp, NaN ra số lớn nhất | bẫy; bản bão hoà thì NaN ra 0 | so NaN và hai cận trước; bản bão hoà lấy `feq` làm mặt nạ |
| min, max | bỏ qua NaN | NaN lan / propagates | có NaN thì cộng hai số để ra NaN |
| ceil, floor, trunc, nearest | không có lệnh | | qua số nguyên 64 bit khi \|x\| < 2^23 (2^52), trả lại dấu cho -0 |
| clz, ctz, popcnt, xoay | không có trong RV64G | | đếm bit theo nhóm, hai lần dịch |
| nạp ghi lệch hàng / misaligned access | tuỳ chip, có thể lỗi | luôn chạy | lệch thì chép từng byte |
| số tức thời, nhảy có điều kiện | tới 2047, tới 4 KiB | | tính qua `t6`; nhảy ngược qua một lệnh `j` hay `tail` |

## Đã kiểm / Checked

Trên `qemu-riscv64` 8.2.2, so từng kết quả và từng bẫy với Node. / On `qemu-riscv64` 8.2.2, every result and trap compared with Node.

- Bài thử cũ của x86-64 và thư viện chạy lại nguyên văn với bộ dịch RISC-V thế chỗ (`tools/riscv64-qemu.js`): 19 bài lõi và WASI (23 469 lệnh gọi số nguyên, 70 829 lệnh gọi số thực), 6 tệp thư viện `math`, `mem`, `str`, `alloc`, `io`, `big`.
  The existing x86-64 and library tests, unmodified, with the RISC-V translator in place.
- Riêng RISC-V / RISC-V only: không lệnh nào nạp ghi địa chỉ lệch hàng, khung và nhánh vượt tầm số tức thời, danh sách lệnh trong tệp đã ghép.
- 200 chương trình ngẫu nhiên có hạt giống cố định, 80 000 lệnh gọi, 0 lệch. Chạy lại: `ATX_SO_HAT=200 node --test --test-name-pattern="ngẫu nhiên" tests/riscv64.test.js` (mặc định 40 chương trình; `ATX_HAT` đổi hạt đầu).
  200 seeded random programs, 80,000 calls, no mismatch.
- [Bộ thử chính thức của WebAssembly](RISCV64-DAC-TA.md), bản 2.0 cuối cùng (commit `821a208`, 26/6/2025; `if.wast`, `comments.wast` lấy ở `c2a67a5` vì WABT 1.0.34 không đọc được bản mới): 26 479 ca đúng, 0 sai. **Bỏ 27 497 ca**, trong đó 24 684 là SIMD; tệp kia ghi đủ lý do và số ca từng tệp. Cần thêm `wast2json` (gói `wabt`): `node tools/riscv64-dac-ta.js <thư mục bộ thử> [thư mục bản cũ]`.
  The official WebAssembly 2.0 testsuite: 26,479 passed, 0 failed, **27,497 skipped** (24,684 of them SIMD), each with its reason.
- 31 bản cố ý hỏng đều bị bắt. / All 31 planted faults are caught.
- Tất cả chạy trong `.github/workflows/riscv64.yml`. / All of the above run in CI.

## Chưa kiểm / Not checked

- Chip RISC-V thật (VisionFive, Milk-V...). / Real RISC-V hardware.
- Một thân hàm dịch ra hơn 1 MiB mã máy: lệnh `j` không tới, LLVM báo lỗi khi ghép. / A single function over 1 MiB of machine code fails to assemble.
