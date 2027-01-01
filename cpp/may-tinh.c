// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// C thuần: máy ngăn xếp nhỏ đọc biểu thức từ stdin, strtod, mảng độ dài động, số phức
// Plain C: a small expression reader over stdin, strtod, variable-length arrays, complex numbers
#include <complex.h>
#include <ctype.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
static const char *at;
static double expr(void);
static double atom(void) {
  while (isspace((unsigned char)*at)) at++;
  if (*at == '(') { at++; double v = expr(); if (*at == ')') at++; return v; }
  if (*at == '-') { at++; return -atom(); }
  char *end;
  double v = strtod(at, &end);
  if (end == at) at += *at != 0; else at = end;
  while (isspace((unsigned char)*at)) at++;
  return v;
}
static double term(void) { double v = atom(); for (;;) { if (*at == '*') at++, v *= atom(); else if (*at == '/') at++, v /= atom(); else return v; } }
static double expr(void) { double v = term(); for (;;) { if (*at == '+') at++, v += term(); else if (*at == '-') at++, v -= term(); else return v; } }
static uint32_t checksum(size_t n, const unsigned char s[static n]) {
  uint32_t t[n + 1];                                           // mảng độ dài động / variable-length array
  t[0] = 2166136261u;
  for (size_t i = 0; i < n; i++) t[i + 1] = (t[i] ^ s[i]) * 16777619u;
  return t[n];
}
int main(void) {
  static const char *const E[] = {"1 + 2 * 3", "(1.5e3 - 2) / 7", "-(4 - 0x1p-3) * 2", "1/3 + 1/7 - 2/21", "0.1 + 0.2", "((((7))))*6"};
  for (size_t i = 0; i < sizeof E / sizeof *E; i++) { at = E[i]; double v = expr(); printf("%s = %.17g (%a)\n", E[i], v, v); }
  char line[256];
  int n = 0;
  while (fgets(line, sizeof line, stdin)) { line[strcspn(line, "\n")] = 0; printf("%d %zu %08x\n", ++n, strlen(line), checksum(strlen(line), (const unsigned char *)line)); }
  double complex z = 0.1 + 0.2 * I, c = -0.12 + 0.74 * I;      // điểm không thoát ra vô cực / a point that stays bounded
  for (int i = 0; i < 20; i++) z = z * z + c;
  printf("%a %a\n", creal(z), cimag(z));
  fprintf(stderr, "%s\n", n > 2 ? "đủ dòng / enough lines" : "thiếu / short");
  return n * 7;
}
