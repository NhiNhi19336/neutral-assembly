// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Số nguyên và bit: SHA-256 của stdin, __int128, <bit> / integers and bits: SHA-256 of stdin, __int128, <bit>
#include <array>
#include <bit>
#include <cstdint>
#include <cstdio>
#include <vector>
using u8 = std::uint8_t; using u32 = std::uint32_t; using u64 = std::uint64_t; using u128 = unsigned __int128;
u64 mulmod(u64 a, u64 b, u64 m) { return static_cast<u64>(static_cast<u128>(a) * b % m); }
u64 powmod(u64 a, u64 e, u64 m) { u64 r = 1; for (; e; e >>= 1, a = mulmod(a, a, m)) if (e & 1) r = mulmod(r, a, m); return r; }
// Hằng số SHA-256: 32 bit đầu phần lẻ của căn bậc hai, bậc ba các số nguyên tố, tính bằng số nguyên.
// SHA-256 constants: first 32 fraction bits of square and cube roots of the primes, computed with integers.
u32 root(u64 p, int k) {
  u64 lo = 0, hi = u64{1} << 37;                               // r lớn nhất với r^k <= p * 2^(32k) / the largest such r
  while (hi - lo > 1) {
    u64 mid = (lo + hi) / 2;
    u128 v = mid;
    for (int i = 1; i < k; i++) v *= mid;                      // tối đa 2^108 / at most 2^108
    (v <= static_cast<u128>(p) << (32 * k) ? lo : hi) = mid;
  }
  return static_cast<u32>(lo);
}
int main() {
  std::vector<u8> d;
  for (int c; (c = std::getchar()) != EOF;) d.push_back(static_cast<u8>(c));
  const u64 bits = d.size() * 8;
  std::vector<u32> prime;
  for (u32 n = 2; prime.size() < 64; n++) { bool ok = true; for (u32 p : prime) ok &= n % p != 0; if (ok) prime.push_back(n); }
  std::array<u32, 64> k{}; std::array<u32, 8> h{};
  for (int i = 0; i < 64; i++) k[i] = root(prime[i], 3);
  for (int i = 0; i < 8; i++) h[i] = root(prime[i], 2);
  d.push_back(0x80); while (d.size() % 64 != 56) d.push_back(0);
  for (int i = 7; i >= 0; i--) d.push_back(static_cast<u8>(bits >> (8 * i)));
  for (std::size_t o = 0; o < d.size(); o += 64) {
    std::array<u32, 64> w{};
    for (int i = 0; i < 16; i++) for (int j = 0; j < 4; j++) w[i] = w[i] << 8 | d[o + 4 * i + j];
    for (int i = 16; i < 64; i++) w[i] = w[i - 16] + w[i - 7] + (std::rotr(w[i - 15], 7) ^ std::rotr(w[i - 15], 18) ^ w[i - 15] >> 3) + (std::rotr(w[i - 2], 17) ^ std::rotr(w[i - 2], 19) ^ w[i - 2] >> 10);
    auto s = h;
    for (int i = 0; i < 64; i++) {
      u32 t = s[7] + (std::rotr(s[4], 6) ^ std::rotr(s[4], 11) ^ std::rotr(s[4], 25)) + ((s[4] & s[5]) ^ (~s[4] & s[6])) + k[i] + w[i];
      u32 v = t + (std::rotr(s[0], 2) ^ std::rotr(s[0], 13) ^ std::rotr(s[0], 22)) + ((s[0] & s[1]) ^ (s[0] & s[2]) ^ (s[1] & s[2]));
      s = {v, s[0], s[1], s[2], s[3] + t, s[4], s[5], s[6]};
    }
    for (int i = 0; i < 8; i++) h[i] += s[i];
  }
  for (u32 v : h) std::printf("%08x", v);
  const u64 M = (u64{1} << 61) - 1;
  std::printf("\n%llu %d %d\n", static_cast<unsigned long long>(powmod(3, M - 2, M)), std::popcount(h[0]), std::countl_zero(h[1]));
  return static_cast<int>(h[0] & 63);
}
