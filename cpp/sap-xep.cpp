// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Mẫu, lambda, vector, chuỗi, sắp xếp / templates, lambdas, vector, string, sorting
#include <algorithm>
#include <cstdint>
#include <cstdio>
#include <numeric>
#include <string>
#include <vector>
template <class T, class F> void show(const char* name, const std::vector<T>& v, F f) {
  std::printf("%s:", name);
  for (const auto& x : v) std::printf(" %s", f(x).c_str());
  std::puts("");
}
int main() {
  std::vector<std::int32_t> a(40);
  std::uint32_t x = 2712;
  for (auto& v : a) { x ^= x << 13; x ^= x >> 17; x ^= x << 5; v = static_cast<std::int32_t>(x) % 1000; }
  auto num = [](auto v) { return std::to_string(v); };
  std::sort(a.begin(), a.end());
  show("tăng dần", a, num);
  std::stable_sort(a.begin(), a.end(), [](int p, int q) { return std::abs(p) % 10 < std::abs(q) % 10; });
  show("chữ số cuối", a, num);
  std::vector<std::int64_t> s(a.size());
  std::partial_sum(a.begin(), a.end(), s.begin(), [](std::int64_t p, std::int64_t q) { return p * 3 + q; });
  show("dồn", s, num);
  std::vector<std::string> w{"wasm", "Go", "C++", "Verilog", "@_x", "Rust", "hợp ngữ"};
  std::sort(w.begin(), w.end(), [](const auto& p, const auto& q) { return p.size() != q.size() ? p.size() < q.size() : p < q; });
  show("chuỗi", w, [](const std::string& t) { return t; });
  return static_cast<int>(std::count_if(a.begin(), a.end(), [](int v) { return v < 0; }));
}
