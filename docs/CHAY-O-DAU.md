# @_x chạy ở đâu / Where @_x runs

@_x ghép ra tệp `.wasm` chuẩn. Tài liệu này ghi **đã chạy thật** ở đâu, đúng hay sai, không ghi theo lý thuyết.
@_x builds standard `.wasm`. This page records where it has **actually** run, right or wrong.

## Cách thử / How it is tested

- Bộ bài: `tools/chay-o-dau/bai.json`, 19 bài lấy từ `vi-du/` (17 tệp .wasm). Mỗi bài ghi tính năng nó thử.
- Mẫu so: kết quả của Node trên cùng máy, cùng tệp .wasm.
- Máy JavaScript (Node, Deno, Bun) chạy `tools/chay-o-dau/chay-js.mjs`, chỉ dùng `node:fs`, `node:process`, `node:wasi`.
- Máy dòng lệnh (Wasmtime, wasm3; Wasmer, WasmEdge đã viết sẵn cách gọi nhưng đang tắt) gọi từng hàm một lần (`--invoke`, `--reactor`, `--func`) và chạy chương trình WASI.
- wasm3-chu: chương trình C nhỏ (`tools/chay-o-dau/wasm3-chu.c`) nhúng mã nguồn wasm3, gọi nhiều hàm liên tiếp trên cùng một bản chạy và tự đưa hàm nhập `moi.in_so`, nên chạy được các bài máy dòng lệnh không làm được.
- Bài cố ý hỏng: với mỗi máy không phải JS, chạy fib(11) rồi so với fib(10) của Node. Bài này phải ra SAI; nếu bộ so tính là đúng thì CI hỏng.
- CI: `.github/workflows/chay-o-dau.yml`, mỗi máy một job. Tự chạy: `node tools/chay-o-dau/kiem.js dung ra` rồi `node tools/chay-o-dau/kiem.js <máy> ra`.

Ý nghĩa kết quả / Meaning:
- **ĐÚNG**: giống Node. **SAI**: chạy được nhưng khác Node (CI báo hỏng).
- **KHÔNG CHẠY**: máy báo lỗi hoặc không có tính năng đó (không coi là hỏng, nhưng ghi rõ).
- **KHÔNG ÁP DỤNG**: bài cần gọi nhiều hàm trên một bản chạy, hoặc cần hàm nhập do chương trình chủ đưa vào; máy dòng lệnh không làm được kiểu này.

## Kết quả / Results

| Máy | Phiên bản | Ở đâu | Đúng | Sai | Không chạy | Không áp dụng |
|---|---|---|---|---|---|---|
| Node | 22.24.0 | máy thử của Claude, 21/12/2026 | 19 | 0 | 0 | 0 |
| Bun | 1.4.5 | máy thử của Claude, 21/12/2026 | 19 | 0 | 0 | 0 |
| wasm3 | v0.9.0 (dựng từ mã nguồn) | máy thử của Claude, 21/12/2026 | 13 | 0 | 1 | 5 |
| wasm3-chu (C nhúng wasm3) | v0.9.0 | máy thử của Claude, 21/12/2026 | 15 | 0 | 2 | 2 |
| Node, Deno 2.9.9, Bun 1.5.0, Wasmtime 52.0.0, wasm3 v0.9.0, wasm3-chu | | CI GitHub (ubuntu-24.04) | chờ CI | | | |

Ghi chú / Notes:
- wasm3: bài SIMD báo `Error: incorrect type on stack`. wasm3 không hỗ trợ SIMD 128 bit; các bài khác (số 64 bit, nhiều kết quả, externref, bộ nhớ khối, WASI) đều đúng.
- wasm3-chu: 4 bài máy dòng lệnh không làm được (ghi rồi đọc bộ nhớ, bảng hàm, giữ externref, hàm nhập) đều đúng. 2 bài SIMD không chạy (wasm3 không có SIMD). 2 bài WASI không áp dụng vì chương trình chủ không nối WASI; WASI đã đúng ở wasm3 dòng lệnh.
- Bun: WASI qua `node:wasi` chạy được, nhưng Bun không có `getImportObject()`, nên bộ chạy dùng `wasi.wasiImport` (cách chuẩn của Node).

## Chưa làm / Not done yet

- Trình duyệt (Chrome, Firefox, Safari) trong CI: cần thêm thư viện như Playwright. Đã chạy tay demo `atx-demo.html` trên trình duyệt Windows thật (bài xin-chao-wasi).
- Cloudflare Workers: cần tài khoản của chủ repo.
- Bản dịch thẳng ra mã máy macOS, RISC-V: chưa có bộ dịch.
- Wasmer, WasmEdge: tắt trong CI vì chưa có tổng kiểm sha256 chính thức để ghim tệp tải về; bật lại khi ghim được. `kiem.js` vẫn gọi được hai máy này nếu chạy tay.
- WAMR, wazero, vi điều khiển (ESP32): chưa thử.

## Nguồn cài / Install sources

Deno, Bun, Wasmtime: action chính thức, ghim theo commit. wasm3 và wasm3-chu: dựng từ mã nguồn, ghim commit `0cd38327` (thẻ v0.9.0). Không tải tệp chạy nào chưa ghim.

`tools/kiem-het.js` có một ngoại lệ hẹp cho riêng workflow này: chỉ ba action trên, ghim mã commit 40 ký tự; git chỉ lấy repo này và wasm3; không có ngoại lệ cho curl. Mọi workflow khác vẫn theo luật cũ.
