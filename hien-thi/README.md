# hien-thi: cho chương trình @_x tự hiển thị / letting @_x programs display themselves

Dự án phụ, tách khỏi lõi, chip/ và verilog/ (không đổi dòng nào ở đó). Viết bằng @_x thuần, ghép ra .wasm.
A side project, separate from the core, chip/ and verilog/ (no line there changes). Plain @_x, assembled to .wasm.

**Nói thật trước / first, honestly:** WebAssembly không có màn hình. Nó chỉ tính trong bộ nhớ, luôn cần "chủ nhà" đưa ra
ngoài. Ở đây chủ nhà được thu lại thật nhỏ và cố định: mọi logic vẽ nằm trong .wasm.
WebAssembly has no screen; it only computes in memory and always needs a host to show the result. Here the host is
made small and fixed: all drawing logic lives in the .wasm.

## Đường 1: khung hình trong bộ nhớ / path 1: frame buffer in memory

Chương trình tự tô từng điểm ảnh RGBA vào bộ nhớ. `vo.js` (vỏ cố định, 17 dòng, 851 byte khi bỏ chú thích, không thư viện,
không nhập gì vào .wasm) chép vùng đó lên `<canvas>` mỗi khung hình và chuyển phím, chuột vào. Một vỏ dùng cho mọi chương trình.
The program paints RGBA pixels into memory. `vo.js` (fixed shell: 17 lines, 851 bytes without comments, no library, no imports
given to the .wasm) copies that area to a `<canvas>` every frame and forwards keys and pointer. One shell for every program.

Quy ước xuất / export contract:

| Xuất / export | Bắt buộc | Nghĩa / meaning |
|---|---|---|
| `memory` | có | bộ nhớ chứa khung / memory holding the frame |
| `hx_w()`, `hx_h()` | có | rộng, cao (điểm ảnh), đọc một lần lúc nạp / width, height, read once at load |
| `hx_fb()` | có | địa chỉ khung: w*h*4 byte, RGBA, hàng trên trước, byte thấp là R / frame address, top row first |
| `hx_frame(t)` | không | gọi trước mỗi lần chép, t = mili giây (i32) / called before each copy, t in ms |
| `hx_key(mã, nhấn)` | không | mã = keyCode (Space 32, A..Z 65..90), nhấn 1 / nhả 0 / keyCode, 1 down / 0 up |
| `hx_ptr(x, y, nút)` | không | tọa độ đã đổi sang điểm ảnh khung (có thể ngoài khung), nút = buttons (1 = trái) / frame pixels, may be outside |

Ví dụ / example: `life-khung.lenh` (Game of Life 128x96, Space chạy/dừng, N một bước, R gieo lại, C xóa, bấm/kéo vẽ ô).
`life.html` do `tao-trang.js` sinh: vỏ + .wasm base64, mở thẳng, không mạng.

## Đường 2: terminal / path 2: terminal

Chương trình in mã màu ANSI và ký tự khối qua WASI `fd_write`, ngủ giữa các khung bằng `poll_oneoff`. Không có JS riêng nào;
chạy bằng bất kỳ máy WASI nào (Node trên Termux được).
The program prints ANSI colour codes and block characters through WASI `fd_write` and sleeps between frames with `poll_oneoff`.
No page-specific JS; any WASI runtime works (Node on Termux included).

```
node lenh.js wasi hien-thi/life-tty.lenh --lib hien-thi/life-loi.lenh            # 100 thế hệ, 100 ms mỗi bước, hạt 1
node lenh.js wasi hien-thi/life-tty.lenh --lib hien-thi/life-loi.lenh 500 60 7   # [số thế hệ] [ms] [hạt]
```

Lưới 40x24, mỗi ký tự là hai ô chồng nhau (▀ ▄ █ hay dấu cách): 40 cột x 12 dòng. Đối số sai thì in hướng dẫn ra luồng lỗi, thoát 2.
40x24 grid, two stacked cells per character: 40 columns x 12 rows. Bad arguments print usage to stderr and exit 2.

## Số đo / sizes (đo thật / measured)

| Thứ / item | Byte |
|---|---|
| `vo.js` bỏ chú thích (phần JS duy nhất của đường 1) / without comments | 851 |
| `life-khung` .wasm (luật Life + vẽ + phím, chuột) | 858 |
| `life.html` cả trang (HTML + vỏ + .wasm base64) / whole page | 2 490 |
| `life-tty` .wasm (đường 2, gồm luật Life) | 1 664 |

Để so / for comparison: trang mẫu `game.html` (game-tieng-viet, không thuộc repo này) là 48 687 byte; phần lớn là trình biên dịch
và 13 gói tiếng nhúng vào để biên dịch lúc mở (khoảng 38 KB), phần vẽ giao diện khoảng 9,8 KB (HTML 3,1 KB, CSS 2,1 KB, JS 4,6 KB).
The sample page `game.html` (not in this repo) is 48 687 bytes; most of it is the embedded compiler and 13 language packs
(about 38 KB), the UI part about 9.8 KB.

## Mã / files

    life-loi.lenh    luật Life B3/S23 cuộn tròn, xorshift32; nạp bằng --lib, dùng chung hai đường / shared Life rules
    life-khung.lenh  đường 1 / path 1
    life-tty.lenh    đường 2 / path 2
    vo.js            vỏ cố định đường 1 / fixed shell for path 1
    tao-trang.js     sinh life.html / generates life.html  (npm run hien-thi-trang)

## Kiểm / checks (`tests/hien-thi.test.js`, trong `npm test` và `npm run kiem-het`)

- Luật Life so với mô hình viết lại độc lập bằng JS (cả cách gieo xorshift), nhiều bước, cả hai đường. Tàu lượn đi qua mép
  sau 4 thế hệ, đèn nháy chu kỳ 2. / Life against an independent JS model, both paths; glider across the edge, blinker period 2.
- Đường 1: từng điểm ảnh của khung khớp màu ô (128x96x4 byte). Phím, chuột (cả ngoài khung, không bấm), nhịp 100 ms, dừng/chạy.
  Every frame byte matches the cell colour; input, timing, pause/run.
- `vo.js` chạy trong Node với canvas giả: kích thước, dữ liệu chép đúng từng byte, chuột chia tỉ lệ đúng, phím tới nơi.
  `vo.js` run in Node on a fake canvas.
- Đường 2: đầu ra terminal giải ngược ra lưới từng khung rồi so mô hình; mặc định 101 khung; đối số sai thoát 2; ngủ thật đo được.
  Terminal output decoded back to grids and compared; defaults; bad args; real sleep measured.
- `life.html` khớp đầu ra `tao-trang.js`, base64 đúng byte .wasm, không tải gì từ ngoài. Kiểm tĩnh `tools/kiem-tinh.js` sạch.
- Bản cố ý hỏng đều bị bắt: 7 lỗi luật (bắt ở cả hai đường), 5 lỗi đường 1, 4 lỗi đường 2, 3 lỗi vỏ.
  Deliberately broken versions are all caught: 7 rule bugs (on both paths), 5 path-1, 4 path-2, 3 shell bugs.

## Chưa kiểm / not checked yet

- Chưa mở `life.html` trên trình duyệt thật; vỏ chỉ mới chạy với canvas giả trong Node. / Not yet opened in a real browser.
- Chưa chạy đường 2 trên Termux thật, chưa chạy trên runtime khác ngoài Node. Dịch ra x86-64 và ARM64 thì chữ in ra giống Node từng byte (`tests/du-an-phu-may.test.js`). / Compiled to x86-64 and ARM64, path 2 prints the same bytes as Node.
- `keyCode` đã cũ nhưng trình duyệt vẫn hỗ trợ; vỏ chép cả khung mỗi lần, chưa bỏ qua khung không đổi.
  `keyCode` is deprecated but still supported; the shell copies the whole frame every time.
