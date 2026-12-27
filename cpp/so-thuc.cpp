// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Số thực, in đủ bit bằng %a; chỉ + - * / sqrt nên mọi máy theo IEEE 754 phải ra y nhau.
// Floating point printed bit-exact with %a; only + - * / sqrt, so every IEEE 754 machine must agree.
#include <array>
#include <cmath>
#include <cstdio>
#include <utility>
constexpr int N = 6;
int main() {
  std::array<std::array<double, N + 1>, N> m{};
  for (int i = 0; i < N; i++)
    for (int j = 0; j <= N; j++) m[i][j] = j == N ? i + 1 : 1.0 / (i + j + 1);      // ma trận Hilbert / Hilbert matrix
  for (int c = 0; c < N; c++) {                                                      // khử Gauss, chọn trụ / Gaussian elimination, pivoting
    int p = c;
    for (int i = c + 1; i < N; i++) if (std::fabs(m[i][c]) > std::fabs(m[p][c])) p = i;
    std::swap(m[c], m[p]);
    for (int i = 0; i < N; i++) if (i != c) { double k = m[i][c] / m[c][c]; for (int j = c; j <= N; j++) m[i][j] -= k * m[c][j]; }
  }
  for (int i = 0; i < N; i++) { double v = m[i][N] / m[i][i]; std::printf("x%d = %a = %.6g\n", i, v, v); }
  float f = 1;
  double s = 0;
  for (int i = 1; i <= 1000; i++) { f = f * 0.99f + 1.0f / static_cast<float>(i); s += std::sqrt(static_cast<double>(i)) / (i * i); }
  std::printf("%a %a\n", static_cast<double>(f), s);
  std::printf("%g %g %d\n", 1 / 0.0, -0.0, static_cast<int>(std::nearbyint(2.5) + std::trunc(-7.9)));
}
