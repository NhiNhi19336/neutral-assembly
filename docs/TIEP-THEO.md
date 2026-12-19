# Tiếp theo / Next steps

Ghi lại để lần quay lại biết ngay đang ở đâu. Cập nhật 19/12/2026, bản 0.17.0 cộng thư viện số nguyên lớn.
A note for picking the work up again. Updated 19 Dec 2026, version 0.17.0 plus the big-integer library.

## Kiểm trước khi làm gì / Check first

```
npm run kiem-het          # sinh lại + bài thử + quét an toàn, dừng ở chỗ hỏng đầu / regenerate + tests + safety scan
node tools/kiem-het.js --khong-thu   # nhanh, bỏ bài thử / quick, no tests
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
- `npm run kiem-het`: một lệnh kiểm hết, cũng chạy trong CI (bỏ bước bài thử vì CI chạy riêng).

## Còn lại / Still open

Theo thứ tự nên làm / roughly in order:

1. Chạy gói thử Windows (`goi-thu-x64-windows-0.17.0.zip`, 20 bài) trên máy Windows thật, gửi lại `ket-qua.txt`. Chưa kiểm kernel32 trên Windows thật.
   Run the Windows test pack on a real Windows machine; kernel32 has not been checked on real Windows.
2. So các thư viện đợt 1 (math, mem, str, alloc, io, vec, audio) trên x86-64; hiện mới so trên ARM64. `big` đã so cả hai.
   Compare the round-1 libraries on x86-64; only `big` has been.
3. Thêm hàm cho `big` nếu cần, sửa trong `tools/tao-so-lon.js` rồi `npm run so-lon`: ví dụ gcd, lũy thừa theo modulo, căn bậc hai nguyên. Mỗi hàm mới cần mô hình BigInt trong `tests/lib.test.js` (hàm `bigModel`).
   More `big` functions if needed (gcd, modular power, integer square root): edit the generator, add a BigInt model in the test.
4. Thử trên máy khác: Termux, Raspberry Pi, trang 16K/64K, wasm3, WAMR, Wasmtime.
5. Những chỗ ghi "chưa kiểm" trong `docs/LIB.md`, `docs/ARM64.md`, `docs/X64.md`, `docs/RUI-RO.md`.

## Quy tắc giữ nguyên / Rules that stay

- Lõi khóa cứng như hợp ngữ: không thêm mã `@`, không đổi cú pháp. / The core stays locked.
- Chú thích song ngữ Việt + Anh, tên hàm tiếng Anh. / Bilingual comments, English function names.
- Không thư viện npm ngoài, không tệp nhị phân. Tệp sinh bằng script thì sửa script, không sửa tay.
  No outside npm packages, no binaries. Edit generators, not generated files.
- Trước khi đẩy: `npm run kiem-het` phải qua. / Before pushing, `npm run kiem-het` must pass.
