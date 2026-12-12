// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
// Chạy thử các hàm x86-64 hạ tay, so với kết quả của bản .wasm tương ứng.
#include <stdio.h>
#include <stdint.h>
#include <string.h>
int32_t cong(int32_t, int32_t);
int32_t lon_nhat(int32_t, int32_t);
int64_t giai_thua(int64_t);
int32_t doc_i32(uint8_t *base, uint32_t addr);
int64_t ghi_ra(const char *s, int64_t n);
int main(void) {
  int sai = 0;
  sai += cong(2, 3) != 5;
  sai += lon_nhat(7, 12) != 12 || lon_nhat(-1, -9) != -1;
  sai += giai_thua(20) != 2432902008176640000LL || giai_thua(0) != 1;
  uint8_t mem[64] = {0}; int32_t v = 42; memcpy(mem + 16 + 8, &v, 4);
  sai += doc_i32(mem, 16) != 42;
  const char *m = "ghi_ra qua syscall: ok\n";
  sai += ghi_ra(m, (int64_t)strlen(m)) != (int64_t)strlen(m);
  printf(sai ? "x86-64: %d chỗ sai\n" : "x86-64: đúng cả 5 hàm\n", sai);
  return sai != 0;
}
