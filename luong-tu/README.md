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
- Hàm xuất / exports: `q_init(n)`, `num_qubits()`, `h x y z s t (q)`, `rz(q, θ)`, `cnot(c, t)`, `gate1(q, a, b, c, d)` (ma trận 2x2 phức bất kỳ / any 2x2 complex matrix), `prob(k)`, `prob1(q)`, `total_prob()`, `q_sin(x)`, `q_cos(x)`, `memory`; nhiễu / noise: xem mục Nhiễu.
- SIMD: CNOT đổi chỗ biên độ bằng v128; `prob`, `total_prob` dùng f64x2. Cổng một qubit làm từng số cho dễ kiểm.
  SIMD: CNOT swaps amplitudes as v128; `prob`, `total_prob` use f64x2. One-qubit gates are scalar, to keep them easy to check.
- WebAssembly không có sin, cos nên tự viết: rút gọn bằng π/2 hai phần (hằng của fdlibm), đa thức Taylor trên |r| <= π/4.
  WebAssembly has no sin or cos, so they are written here: two-part π/2 reduction (fdlibm constants), Taylor polynomials.
- `prob`, `prob1` chỉ đọc xác suất, không đổi trạng thái. Muốn đo thật (ngẫu nhiên, trạng thái sụp) thì dùng `measure`. / `prob`, `prob1` only read; `measure` is random and collapses the state.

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

## Nhiễu / Noise

Mô hình nhiễu đơn giản để học, không phải nhiễu của một chip thật nào. / A simple noise model for learning, not any real chip's noise.

- `noise_seed(s)`, `rand()`: bộ số ngẫu nhiên giả splitmix64 viết bằng @_x, hạt giống cố định nên chạy lại ra y hệt; khớp số ra đầu tiên chuẩn của splitmix64 (hạt 0) và bản BigInt viết riêng.
  splitmix64 in @_x with a fixed seed; matches the known first output for seed 0 and an independent BigInt version.
- `noise(q, px, pz)`: tung hai lần, lật bit (X) với xác suất px, lật pha (Z) với xác suất pz. Trả mặt nạ 1 = X, 2 = Z.
- `noise_pauli(q, px, py, pz)`: tung một lần, áp X, Y hay Z. Trả 1 = X, 3 = Y, 2 = Z, 0 = không.
- `idle_px(t, T1, T2)`, `idle_pz(...)`, `noise_idle(q, t, T1, T2)`: qubit để yên thời gian t. T1 là thời gian rơi 1 → 0, T2 là thời gian mất pha, cần 0 < T2 ≤ 2·T1.
  px = py = (1 − e^(−t/T1)) / 4, pz = (1 − e^(−t/T2)) / 2 − px. Mình tự suy từ phép "xoắn Pauli" (Pauli twirling) kênh tắt dần biên độ và mất pha, không trích nguồn; bài thử kiểm hệ quả ⟨X⟩ = e^(−t/T2).
  Giới hạn thật: bản xấp xỉ này đúng tốc độ mất pha nhưng **không đúng chiều rơi 1 → 0** (nó lật đều hai chiều). Muốn đúng chiều thì dùng `noise_t1t2` (mục dưới).
  Pauli-twirled T1/T2 idle noise, derived here (no source quoted); correct dephasing rate, NOT the 1 → 0 direction; use `noise_t1t2` for that.
- `thermal_p1(f, T)`: tỉ lệ qubit hai mức tần số f bị nhiệt đẩy lên mức 1 ở nhiệt độ T: 1 / (1 + e^(hf/kT)) (phân bố Boltzmann, h và k là giá trị đúng của SI 2019).
  Vì sao phải lạnh / why it must be cold, ví dụ f = 5 GHz (cỡ thường gặp ở qubit siêu dẫn; chỉ là ví dụ, không phải chip cụ thể):

| T | hf/kT | thermal_p1 |
|---|---|---|
| 300 K (phòng / room) | 0.0008 | 0.4998 (gần như ngẫu nhiên / almost random) |
| 4 K (heli lỏng / liquid helium) | 0.06 | 0.485 |
| 0.1 K | 2.4 | 0.083 |
| 0.02 K (20 mK) | 12 | 0.0000062 |

  Mấu chốt: năng lượng một lượng tử hf của qubit vài GHz rất nhỏ, nên chỉ khi kT nhỏ hơn hf nhiều lần (cỡ mK) nhiệt mới hết làm qubit lật.
  The key: hf of a few-GHz qubit is tiny, so only when kT is far below hf (millikelvin) does heat stop flipping the qubit.
- `q_exp(x)`: e^x tự viết (|x| ≤ 700), lệch không quá 2 ulp so với `Math.exp` trên 300 000 số thử.

Kiểm nhiễu / noise checks: tần suất lật bit, lật pha, X/Y/Z đúng p trong 5 độ lệch chuẩn; mạch có nhiễu khớp bản JS cùng hạt giống; mã lặp 3 qubit (đo hội chứng bằng 2 qubit phụ, giải mã bằng `rep_decode` của `giai-ma/`, hai mô-đun nối qua JS): lỗi logic xảy ra đúng khi lật từ 2 qubit, tỉ lệ khớp 3p² − 2p³; 8 bản cố ý hỏng đều bị bắt. Chạy 20 mạch có nhiễu trên Node, x86-64, ARM64 (giả lập): khớp từng chữ số.

## Đo, nhiễu đo, nhiễu hai qubit, rơi 1 → 0 / Measurement, readout error, two-qubit noise, decay

Cách làm là quỹ đạo lượng tử: mỗi lần chạy tung số để chọn một nhánh, áp toán tử Kraus của nhánh đó rồi chuẩn hóa lại. Một lần chạy là một khả năng; trung bình nhiều lần chạy mới ra ma trận mật độ. Các công thức là kiến thức chung, tự viết lại, không trích nguồn.
Quantum trajectories: each run picks one branch and renormalizes; only the average over many runs gives the density matrix. Textbook formulas, rewritten here, no source quoted.

- `measure(q)`: đo qubit q, trả 0 hay 1, trạng thái sụp theo kết quả. / Collapsing measurement.
- `measure_noisy(q, p01, p10)`: đo rồi máy đọc có thể sai: 0 đọc thành 1 với xác suất p01, 1 đọc thành 0 với p10. Trả số đọc được; trạng thái vẫn theo kết quả thật. / Returns the reading; the state follows the true outcome.
- `noise2(a, b, p)`: nhiễu khử cực hai qubit, với xác suất p áp đều một trong 15 cặp Pauli khác I⊗I. Trả k = 0..15 (2 bit thấp cho a, 2 bit cao cho b; 1 = X, 2 = Z, 3 = Y). p ở đây là xác suất có lỗi, không phải tham số λ = 16p/15 của vài tài liệu. / p is the probability of an error, not the λ = 16p/15 some texts use.
- `damp(q, γ)`: tắt dần biên độ, đúng chiều 1 → 0. Trả 1 nếu lần này rơi. / Amplitude damping, returns 1 on decay.
- `noise_t1t2(q, t, T1, T2)`: để yên thời gian t: rơi với γ = 1 − e^(−t/T1), rồi mất pha thêm để tổng đúng e^(−t/T2). Trả 1 = rơi, 2 = lật pha. Coi nhiệt độ bằng 0, chưa có chiều 0 → 1. / Zero temperature, no 0 → 1 excitation.

Kiểm / checks (`tests/luong-tu-do.test.js`): 120 mạch trộn mọi phép trên, cùng hạt giống, khớp bản JS từng bước trong 1e-12; trung bình 20 000 quỹ đạo khớp ma trận mật độ tính đúng trong 5 độ lệch chuẩn; từ |1⟩, P(1) = e^(−t/T1), còn |0⟩ không bao giờ nhảy lên; 8 bản cố ý hỏng đều bị bắt (đo không chuẩn hóa, đo ngược, đổi p01 với p10, đổi hai qubit, thiếu một cặp Pauli, rơi ngược chiều, nhánh không rơi để nguyên, quên trừ 1/(2·T1)).

Mã máy / machine code (`tests/du-an-phu-may.test.js`): 5 140 lệnh gọi, đủ các hàm nhiễu và đo, ra từng bit như Node trên x86-64 chạy thẳng, ARM64 qua qemu và qua bộ giả lập của repo.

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

- Runtime khác ngoài Node. ARM64 trên chip thật: `du-an-phu.yml` chạy bài này trên máy ARM64 của GitHub, xem kết quả ở tab Actions. / Runtimes other than Node. Real ARM64 chips: see the `du-an-phu.yml` runs.
- Nhiễu có nhiệt độ (chiều 0 → 1), nhiễu tương quan theo thời gian, rò ra mức thứ ba: chưa có. / Thermal excitation, time-correlated noise and leakage: not modelled.
