# @_x · neutral-assembly

Tầng thấp của ngôn ngữ trung lập @_x. Mỗi `@N` là đúng một byte lệnh WebAssembly, viết bằng số thập phân: `@32` là `local.get`, `@65` là `i32.const`, `@106` là `i32.add`. Lệnh có tiền tố viết `@252:k`, đúng hai byte `FC k`: `@252:10` là `memory.copy`. Bảng phủ WebAssembly 2.0 trừ SIMD. Tệp `.lenh` được ghép thẳng ra `.wasm`, không qua WAT.

Lõi chỉ có số. Tên bằng tiếng nào cũng là một gói tên đặt bên trên, đổi qua lại 1-1 và không đổi một bit nào của tệp `.wasm`.

```
# cộng hai số
@0:1 cong 2
@32 0
@32 1
@106
@11
```

## Chạy thử

Cần Node 18 trở lên, không cần cài thêm gì.

```
node lenh.js ghep vi-du/cong.lenh -o cong.wasm     # ghép và kiểm hợp lệ
node lenh.js chay vi-du/giai-thua.lenh giai_thua 20  # 2432902008176640000
node lenh.js chay vi-du/nhieu-ket-qua.lenh chia_du 17 5  # 3 2
node lenh.js byte vi-du/cong.lenh                   # từng dòng ra byte nào
node lenh.js tach cong.wasm                         # đọc ngược về @
node lenh.js doi vi-du/lon-nhat.lenh --sang goi/vi-mau.json
npm test
```

App demo: mở `demo/index.html`, hoặc bản một tệp `demo/atx-demo.html`, chạy không cần mạng.

## Trong repo

- `src/bang-ma.js`: bảng 201 mã (172 của 1.0, 29 thêm ở 2.0), nguồn duy nhất cho mọi thứ khác
- `src/ghep.js`, `src/tach.js`, `src/leb.js`: ghép và tách
- `src/goi.js`: nạp gói tên, đổi qua lại
- `goi/`: gói tham chiếu (tên trong đặc tả) và gói tiếng Việt mẫu
- `vi-du/`: 14 bài mẫu, từ cộng hai số đến bảng nhảy, gọi gián tiếp, hàm nhập từ ngoài, bộ nhớ khối, bảng tham chiếu, nhiều kết quả
- `docs/CU-PHAP.md`: cú pháp, vì sao khai báo là `@0:k` chứ không phải `@96`, vì sao `@252:k` không lẫn với `@0:k`
- `docs/BANG-MA.md`: bảng mã đầy đủ (sinh tự động)
- `docs/THEM-NGON-NGU.md`: cách thêm một ngôn ngữ, nạp 13 gói cũ
- `docs/NGHIEN-CUU-CHIP.md`: hạ xuống ARM64/x86-64, bộ nhớ, i64/f64, cổng syscall, chạy trên vi điều khiển
- `docs/RUI-RO.md`: nhật ký rủi ro từng bước và những gì còn chưa kiểm được

## Kiểm độ chính xác thế nào

- Bảng mã được so tự động với tệp nguồn của đặc tả WebAssembly 2.0: 201/201 khớp byte và tên (phần 1.0 vẫn khớp 172/172 với đặc tả 1.0).
- Mỗi mã được đặt vào một mô-đun và kiểm bằng `WebAssembly.validate`, rồi tách và ghép lại phải ra đúng byte cũ.
- 136 lệnh số được chạy thật và so với cách tính viết riêng: 7944 phép so cho 1.0, 257 phép so cho 13 lệnh mở rộng dấu và đổi kiểu bão hòa của 2.0.
- Bộ nhớ khối, bảng, tham chiếu, nhiều kết quả và cả 8 dạng đoạn phần tử, 3 dạng đoạn dữ liệu được chạy thật với kết quả tính tay, kể cả các ca phải bẫy.
- 14 bài mẫu chạy ra đúng kết quả. `vi-du/cong.lenh` ra đúng 44 byte giống bản viết tay của repo cũ.
- Một phần bản hạ tay sang x86-64 đã chạy thật. Bản ARM64 mới dịch được.

Chi tiết và các điểm còn mở ở `docs/RUI-RO.md`.

## English

@_x is a neutral low-level notation: each `@N` is exactly one WebAssembly opcode byte in decimal (prefixed ops as `@252:k` = bytes `FC k`; WebAssembly 2.0 without SIMD, 201 opcodes), and `.lenh` files assemble straight to `.wasm`. Human-language names live in separate name packs that map 1-1 to the numbers and never change the output bytes. The opcode table is checked mechanically against the spec source, every opcode is validated and round-tripped, and numeric ops are tested against an independent reference.

## Ghi công

Bảng mã dựa trên đặc tả WebAssembly của nhóm cộng đồng W3C. Phần nghiên cứu chip tham khảo WABT, WAMR, wasm3, wasm2c và Wasmtime. Ý tưởng `@` số và các gói tên cũ đến từ repo neutral-language.

## Giấy phép

Apache 2.0, xem `LICENSE` và `NOTICE`. Copyright 2026 Lê Nguyễn Tuệ Nhi.
