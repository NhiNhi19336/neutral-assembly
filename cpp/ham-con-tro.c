// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// C thuần: con trỏ hàm, qsort, bsearch, đối số thay đổi, Duff, goto / plain C: function pointers, qsort, varargs, Duff's device, goto
#include <stdarg.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
typedef int32_t (*op)(int32_t, int32_t);
static int32_t add(int32_t a, int32_t b) { return (int32_t)((uint32_t)a + (uint32_t)b); }
static int32_t mul(int32_t a, int32_t b) { return (int32_t)((uint32_t)a * (uint32_t)b); }
static int32_t shr(int32_t a, int32_t b) { return a >> (b & 31); }
static int32_t mod(int32_t a, int32_t b) { return b > 0 ? a % b : 0; }
struct entry { const char *name; op f; };
static const struct entry OPS[] = {{"add", add}, {"mod", mod}, {"mul", mul}, {"shr", shr}};
static int by_name(const void *k, const void *e) { return strcmp(k, ((const struct entry *)e)->name); }
static int by_len(const void *a, const void *b) {
  const char *p = *(char *const *)a, *q = *(char *const *)b;
  size_t m = strlen(p), n = strlen(q);
  return m != n ? (m > n) - (m < n) : strcmp(p, q);
}
static int32_t fold(const char *name, int n, ...) {
  const struct entry *e = bsearch(name, OPS, sizeof OPS / sizeof *OPS, sizeof *OPS, by_name);
  if (!e) return -1;
  va_list v;
  va_start(v, n);
  int32_t r = va_arg(v, int32_t);
  while (--n) r = e->f(r, va_arg(v, int32_t));
  va_end(v);
  return r;
}
static void duff(char *to, const char *from, int n) {
  int k = (n + 7) / 8;
  switch (n % 8) {
    case 0: do { *to++ = *from++; /* fallthrough */
    case 7: *to++ = *from++; /* fallthrough */
    case 6: *to++ = *from++; /* fallthrough */
    case 5: *to++ = *from++; /* fallthrough */
    case 4: *to++ = *from++; /* fallthrough */
    case 3: *to++ = *from++; /* fallthrough */
    case 2: *to++ = *from++; /* fallthrough */
    case 1: *to++ = *from++;
    } while (--k > 0);
  }
}
int main(void) {
  printf("%d %d %d %d %d\n", fold("add", 4, 1, 2, 3, INT32_MAX), fold("mul", 3, -70000, 70000, 3), fold("shr", 2, -1000, 3), fold("mod", 3, -1000, 77, 5), fold("x", 1, 1));
  char *w[] = {"vi mạch", "C", "asm", "Verilog", "Go", "hàm", "@_x", "con trỏ"};
  const size_t n = sizeof w / sizeof *w;
  qsort(w, n, sizeof *w, by_len);
  for (size_t i = 0; i < n; i++) printf("%s%s", w[i], i + 1 < n ? ", " : "\n");
  char out[64];
  for (int len = 1; len < 40; len += 9) { memset(out, 0, sizeof out); duff(out, "abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJ", len); puts(out); }
  int i, j, found = 0;
  for (i = 2; i < 100; i++) for (j = 2; j < i; j++) if (i * j == 1517) { found = i * 100 + j; goto done; }
done:
  printf("%d\n", found);
  return found % 101;
}
