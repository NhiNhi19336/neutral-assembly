// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Coroutine của C++20: hàm dừng giữa chừng rồi chạy tiếp / C++20 coroutines: a function that pauses and resumes
#include <coroutine>
#include <cstdio>
#include <cstdlib>
#include <memory>
#include <utility>
struct Gen {
  struct promise_type {
    int v = 0;
    Gen get_return_object() { return Gen{std::coroutine_handle<promise_type>::from_promise(*this)}; }
    std::suspend_always initial_suspend() noexcept { return {}; }
    std::suspend_always final_suspend() noexcept { return {}; }
    std::suspend_always yield_value(int x) { v = x; return {}; }
    void return_void() {}
    void unhandled_exception() { std::abort(); }
  };
  std::coroutine_handle<promise_type> h;
  explicit Gen(std::coroutine_handle<promise_type> h) : h(h) {}
  Gen(Gen&& o) noexcept : h(std::exchange(o.h, nullptr)) {}
  ~Gen() { if (h) h.destroy(); }
  bool next() { h.resume(); return !h.done(); }
};
Gen numbers() { for (int i = 2;; i++) co_yield i; }
Gen sieve(Gen in, int p) { while (in.next()) if (in.h.promise().v % p) co_yield in.h.promise().v; }
Gen primes(int n) {                                            // mỗi số nguyên tố thêm một tầng lọc / each prime adds one more filter
  Gen g = numbers();
  for (; n; n--) { g.next(); int p = g.h.promise().v; co_yield p; Gen f = sieve(std::move(g), p); std::construct_at(&g, std::move(f)); }
}
int main() {
  int sum = 0;
  for (Gen g = primes(40); g.next(); sum += g.h.promise().v) std::printf("%d ", g.h.promise().v);
  std::printf("\n%d\n", sum);
  return static_cast<int>(sum % 100);
}
