# luong-tu: mô phỏng mạch lượng tử nhỏ bằng @_x / small quantum circuit simulator in @_x

Dự án phụ, tách khỏi lõi (lõi không đổi). Viết bằng @_x thuần trong `luong-tu.lenh`, ghép ra .wasm và chạy trên Node.
A side project, separate from the core (the core is unchanged). Plain @_x in `luong-tu.lenh`, assembled to .wasm and run on Node.

**Đây là mô phỏng bằng phép tính số thực trên máy thường, không phải chạy lượng tử thật.**
**This is a simulation with ordinary floating-point arithmetic on a normal machine, not real quantum hardware.**

## Cách làm / How it works

- Vectơ trạng thái n qubit: 2^n biên độ phức, mỗi biên độ hai số f64 (thực, ảo) ở byte 16k. Qubit q là bit q của chỉ số.
  State vector: 2^n complex amplitudes, two f64 each at byte 16k. Qubit q is bit q of the index.
- Giới hạn 1..20 qubit (20 qubit = 16 MiB). `q_init` trả -1 khi n ngoài khoảng; gọi cổng sai (qubit >= n, CNOT cùng qubit, chưa khởi tạo) hay góc NaN, |θ| > 1e6 thì bẫy.
  Limit 1..20 qubits. `q_init` returns -1 out of range; bad gate calls or bad angles trap.
- Hàm xuất / exports: `q_init(n)`, `num_qubits()`, `h x y z s t (q)`, `rz(q, θ)`, `cnot(c, t)`, `gate1(q, a, b, c, d)` (ma trận 2x2 phức bất kỳ / any 2x2 complex matrix), `prob(k)`, `prob1(q)`, `total_prob()`, `q_sin(x)`, `q_cos(x)`, `memory`.
- SIMD: CNOT đổi chỗ biên độ bằng v128; `prob`, `total_prob` dùng f64x2. Cổng một qubit làm từng số cho dễ kiểm.
  SIMD: CNOT swaps amplitudes as v128; `prob`, `total_prob` use f64x2. One-qubit gates are scalar, to keep them easy to check.
- WebAssembly không có sin, cos nên tự viết: rút gọn bằng π/2 hai phần (hằng của fdlibm), đa thức Taylor trên |r| <= π/4.
  WebAssembly has no sin or cos, so they are written here: two-part π/2 reduction (fdlibm constants), Taylor polynomials.
- Chỉ tính xác suất, không có đo ngẫu nhiên làm sụp trạng thái. / Probabilities only, no random measurement collapse.

```
node lenh.js chay luong-tu/luong-tu.lenh q_init 2     # thử nhanh / quick try
node --test tests/luong-tu.test.js                   # bài thử / tests
```

## Kiểm / Checks (`tests/luong-tu.test.js`, cũng chạy trong `npm test` và `npm run kiem-het`)

- Tổng xác suất = 1 trong sai số 1e-12, cả lúc 20 qubit qua H. / Total probability 1 within 1e-12, also at 20 qubits.
- Bell ra 0.5 / 0.5, GHZ 3 qubit ra 0.5 / 0.5, hai trạng thái còn lại đúng bằng 0. / Bell and 3-qubit GHZ.
- Đẳng thức cổng: H·H = I, S·S = Z, T·T = S, X·X = Y·Y = CNOT·CNOT = I, Rz(2π) = -I, H·T·H|0> so với công thức tính tay.
- sin, cos so với `Math` trên 20 000 góc: lệch tối đa 2.3e-16 (đo được: không quá 1 ulp). / Within 2.3e-16 of `Math`.
- 60 mạch ngẫu nhiên (1..10 qubit, 120 cổng) so với mô hình tham chiếu viết độc lập bằng JS (`tham-chieu.js`), sai số 1e-12.
  60 random circuits against an independent JS reference model, tolerance 1e-12.
- Bài cố ý hỏng: 4 mô hình tham chiếu sai và 4 bản @_x sửa sai (CNOT đảo nhầm qubit, H sai dấu, Rz sai chiều, cos lệch góc phần tư...) đều bị bắt 10/10 mạch.
  Deliberately broken models and broken @_x sources are each caught on 10/10 circuits.

## Đo thêm ngày 22/12/2026 / Extra measurements, 22 Dec 2026

Chạy tay, không nằm trong bài thử. / Run by hand, not part of the tests.

- 30 mạch ngẫu nhiên (1..8 qubit, 80 cổng): kết quả trên Node, x86-64 (`chay-x64`) và ARM64 (`chay-arm64`, bộ giả lập của repo) khớp từng chữ số.
  30 random circuits give digit-for-digit identical results on Node, x86-64 and ARM64 (the repo's emulator).
- Bẫy đúng trên cả ba: qubit sai, CNOT cùng qubit, góc |θ| > 1e6; `q_init(21)` trả -1. 20 qubit chạy được trên x86-64.
  Traps behave the same on all three; 20 qubits run on x86-64.
- Sai số làm tròn cộng dồn (Node, f64) / accumulated rounding error:

| Mạch / circuit | Lệch tổng xác suất / total probability error | Lệch mô hình JS / vs JS model |
|---|---|---|
| 10 qubit, 20 000 cổng | 5.2e-13 | 1.2e-14 |
| 16 qubit, 100 000 cổng | 2.6e-12 | không so / not compared |
| 10 qubit, 1 000 000 cổng | 2.6e-11 | không so / not compared |

  Không phải lỗi mà là giới hạn của f64: mạch trên khoảng 100 000 cổng vượt sai số 1e-12 mà bài thử dùng.
  Not a bug but the limit of f64: circuits beyond about 100 000 gates exceed the 1e-12 tolerance used by the tests.

## Chưa kiểm / Not checked yet

- ARM64 trên qemu hay chip thật; runtime khác ngoài Node. / ARM64 on qemu or real chips; runtimes other than Node.
