// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Hàm ảo, unique_ptr, std::function, variant: nhiều lệnh gọi gián tiếp / virtual calls, unique_ptr, std::function, variant: many indirect calls
#include <cstdint>
#include <cstdio>
#include <functional>
#include <map>
#include <memory>
#include <string>
#include <variant>
#include <vector>
using i64 = std::int64_t;
struct Node { virtual ~Node() = default; virtual i64 eval(i64 x) const = 0; virtual std::string text() const = 0; };
using P = std::unique_ptr<Node>;
struct Num : Node { i64 v; explicit Num(i64 v) : v(v) {} i64 eval(i64) const override { return v; } std::string text() const override { return std::to_string(v); } };
struct Var : Node { i64 eval(i64 x) const override { return x; } std::string text() const override { return "x"; } };
struct Bin : Node {
  char op; P a, b;
  static inline const std::map<char, std::function<i64(i64, i64)>> F{{'+', std::plus<i64>()}, {'-', std::minus<i64>()}, {'*', std::multiplies<i64>()},
    {'/', [](i64 p, i64 q) { return q ? p / q : 0; }}};
  Bin(char op, P a, P b) : op(op), a(std::move(a)), b(std::move(b)) {}
  i64 eval(i64 x) const override { return F.at(op)(a->eval(x), b->eval(x)); }
  std::string text() const override { return "(" + a->text() + op + b->text() + ")"; }
};
P tree(unsigned& s, int d) {
  s = s * 1103515245u + 12345u;
  unsigned k = s >> 16;
  if (d == 0) return k % 2 ? P(new Var) : P(new Num(k % 20));
  P a = tree(s, d - 1), b = tree(s, d - 1);
  return std::make_unique<Bin>("+-*/"[k % 4], std::move(a), std::move(b));
}
int main() {
  unsigned s = 7;
  int zero = 0;
  for (int i = 0; i < 5; i++) {
    P t = tree(s, 3);
    std::printf("%s =", t->text().c_str());
    for (int x = -2; x <= 2; x++) { i64 v = t->eval(x); zero += v == 0; std::printf(" %lld", static_cast<long long>(v)); }
    std::puts("");
  }
  using V = std::variant<int, double, std::string>;
  for (const V& v : std::vector<V>{42, 0.5, "chữ"})
    std::visit([](auto&& x) { if constexpr (std::is_same_v<std::decay_t<decltype(x)>, std::string>) std::puts(x.c_str()); else std::printf("%g\n", double(x)); }, v);
  return zero;
}
