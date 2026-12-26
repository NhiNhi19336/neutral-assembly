# giai-ma: giải mã sửa lỗi lượng tử bằng @_x / quantum error-correction decoding in @_x

Dự án phụ, tách khỏi lõi (lõi không đổi). Viết bằng @_x thuần trong `giai-ma.lenh` (438 byte .wasm).
A side project, separate from the core (the core is unchanged). Plain @_x in `giai-ma.lenh` (438-byte .wasm).

**Chỉ là phép tính bit trên máy thường. Không có qubit thật, không có nhiễu thật, không nối với máy lượng tử nào.**
**Plain bit arithmetic on a normal machine. No real qubits, no real noise, not connected to any quantum computer.**

## Máy thường làm gì cho máy lượng tử / What normal computers do for quantum ones

1. Dịch mạch: tách cổng thành tập cổng gốc của máy, xếp qubit theo dây nối thật (định tuyến, ví dụ SABRE).
   Compilation: decompose into the native gate set, route onto the real coupling map (e.g. SABRE). [1]
2. Điều khiển thời gian thực: chương trình có đo giữa mạch, rẽ nhánh theo kết quả đo, chạy trên FPGA cạnh máy (QICK trên RFSoC).
   Real-time control: mid-circuit measurement and branching on results, on FPGAs next to the device. [2] [3]
3. Đọc kết quả: phân loại tín hiệu đọc thành 0 hay 1, rồi gom thống kê.
   Readout: classify the measured signal as 0 or 1, then gather statistics. [3]
4. Giải mã sửa lỗi: từ hội chứng (kết quả các phép kiểm chẵn lẻ) đoán lỗi nào đã xảy ra, đủ nhanh để theo kịp. Google chạy mã bề mặt d=5 với bộ giải mã thời gian thực, độ trễ trung bình 63 µs, chu kỳ 1,1 µs, và mã lặp tới d=29. Thuật toán dùng thật: ghép cặp trọng số nhỏ nhất (sparse blossom), union-find.
   Decoding: guess which error happened from the syndrome, fast enough to keep up. Google ran a d=5 surface code with a real-time decoder at 63 µs average latency and 1.1 µs cycles, plus repetition codes up to d=29. Real decoders: minimum-weight matching, union-find. [4] [5] [6]

Khâu chọn làm: giải mã (4). Lý do: đầu vào và đầu ra đều là bit, nên kiểm đúng sai bằng số được tuyệt đối, không cần ma trận số thực hay phần cứng. Dịch mạch (1) cần atan2 và căn bậc hai tự viết, sai số khó chứng; khâu 2, 3 cần phần cứng thật.
Chosen: decoding (4). Inputs and outputs are bits, so correctness is checkable exactly, with no floats and no hardware.

## Hàm / Functions

- `rep_decode(d, s)`: mã lặp, d lẻ 3..63, s (i64) có d-1 bit, bit i = e_i xor e_(i+1). Trả sửa lỗi trọng số nhỏ nhất; trên đường thẳng cách này đúng bằng ghép cặp trọng số nhỏ nhất. ~0,14 µs mỗi lần với d=63 trên Node (máy làm việc).
- `mw_row(i, hàng)`, `mw_syndrome(m, e)`, `mw_decode(n, m, s)`: mã nhỏ bất kỳ (n <= 20 qubit, m <= 32 phép kiểm), vét cạn tìm lỗi nhẹ nhất khớp hội chứng; hòa lấy e nhỏ nhất; không có thì -1. Vét cạn tăng theo 2^n nên chỉ hợp mã nhỏ, không thay được bộ giải mã thật.
- Gọi sai (d chẵn hay ngoài khoảng, s thừa bit, n, m, i ngoài khoảng) thì bẫy.

```
node --test tests/giai-ma.test.js      # cũng chạy trong npm test và npm run kiem-het
```

## Kiểm / Checks (`tests/giai-ma.test.js`)

- Mã lặp d=3..15: vét cạn mọi hội chứng, so với mô hình JS độc lập (`tham-chieu.js`, mảng bit, không popcnt). Mọi lỗi tới (d-1)/2 bit sửa đúng; lỗi nặng hơn ra đúng phần bù (lỗi logic), d=3..13.
- Mã lặp 4000 hội chứng ngẫu nhiên tới d=63 so với cách dựng lại từ hai giả định bit đầu.
- Mã bề mặt xoay d=3: kiểm mọi cặp phép kiểm giao hoán, X_L với Z_L phản giao hoán; cả 512 lỗi X và 512 lỗi Z: khớp JS, phần dư hết hội chứng, mọi lỗi 1 bit không thành lỗi logic.
- Mã Steane [[7,1,3]] sửa đúng mọi lỗi 1 bit; 40 mã ngẫu nhiên (n tới 12) khớp JS; hai hàm @_x khớp nhau ở mã lặp d=19.
- Bản cố ý hỏng: 3 mô hình JS sai và 6 bản @_x sửa sai (phần bù ngược chiều, lệch một bit, mặt nạ sai, chẵn lẻ sai, hòa lấy e lớn, bỏ sót lỗi nặng bằng n) đều bị bắt.

## Chưa kiểm / Not checked yet

- Chỉ là lỗi bit trên mã, chưa có lỗi đo (nhiều vòng đo, ghép cặp 2D theo thời gian), chưa có nhiễu thật hay dữ liệu thật.
- Chưa có ghép cặp tổng quát (blossom) hay union-find. / No general matching (blossom) or union-find yet.
  Trên x86-64 (chạy thẳng), ARM64 (qemu, bộ giả lập) và lõi Verilog (mô phỏng Icarus): khớp Node, xem `tests/du-an-phu-may.test.js`. Chưa đo tốc độ.
  Matches Node on x86-64, ARM64 (qemu, emulator) and the simulated Verilog core; speed not measured.

## Nguồn / Sources

Đọc tới đâu / How far each was read: [4] đã đọc phần tóm tắt (abstract), các số 63 µs, 1,1 µs, d=5, d=29 lấy từ đó. [1] [2] [3] [5] [6] chỉ đối chiếu tên bài, tác giả, số arXiv qua tìm kiếm, chưa đọc nội dung; câu tả các khâu 1 đến 3 là kiến thức chung, chưa đối chiếu từng chi tiết với bài.
[4]: abstract read, the 63 µs, 1.1 µs, d=5 and d=29 figures come from it. [1] [2] [3] [5] [6]: only title, authors and arXiv number checked by search, contents not read; the descriptions of steps 1 to 3 are general knowledge, not checked line by line against the papers.

1. G. Li, Y. Ding, Y. Xie, "Tackling the Qubit Mapping Problem for NISQ-Era Quantum Devices" (SABRE), ASPLOS 2019, arXiv:1809.02573.
2. A. Cross et al., "OpenQASM 3: A broader and deeper quantum assembly language", ACM TQC 2022, arXiv:2104.14722.
3. L. Stefanazzi et al., "The QICK (Quantum Instrumentation Control Kit): Readout and control for qubits and detectors", arXiv:2110.00557.
4. Google Quantum AI, "Quantum error correction below the surface code threshold", Nature 2025, arXiv:2408.13687.
5. O. Higgott, C. Gidney, "Sparse Blossom: correcting a million errors per core second with minimum-weight matching", arXiv:2303.15933.
6. N. Delfosse, N. Nickerson, "Almost-linear time decoding algorithm for topological codes", Quantum 5, 595 (2021), arXiv:1709.06218.
