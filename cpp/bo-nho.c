// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// C thuần: con trỏ, malloc, union, trường bit, mảng cuối co giãn / plain C: pointers, malloc, unions, bit-fields, flexible arrays
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
struct node { struct node *next; uint32_t key; size_t len; char text[]; };
union word { uint32_t u; float f; uint8_t b[4]; };
struct packed { unsigned a : 3, b : 7, c : 12; signed d : 5; };
static struct node *push(struct node *head, uint32_t key, const char *s) {
  size_t n = strlen(s) + 1;
  struct node *x = malloc(sizeof *x + n);
  if (!x) abort();
  *x = (struct node){.next = head, .key = key, .len = n - 1};
  memcpy(x->text, s, n);
  return x;
}
static void sort_list(struct node **p) {                       // chèn bằng con trỏ kép / insertion sort through a double pointer
  struct node *out = NULL;
  while (*p) {
    struct node *x = *p, **q = &out;
    *p = x->next;
    while (*q && (*q)->key < x->key) q = &(*q)->next;
    x->next = *q; *q = x;
  }
  *p = out;
}
int main(int argc, char **argv) {
  struct node *head = NULL;
  uint32_t k = 2712;
  for (int i = 0; i < 12; i++) { k = k * 1664525u + 1013904223u; head = push(head, k >> 20, argv[1 + i % (argc - 1)]); }
  sort_list(&head);
  size_t total = 0;
  for (struct node *x = head, *t; x; x = t) { t = x->next; printf("%u:%s ", x->key, x->text); total += x->len; free(x); }
  union word w = {.f = -0.15625f};
  printf("\n%zu %08x %u %u\n", total, w.u, w.b[0], w.b[3]);
  struct packed p = {5, 100, 4000, -9};
  p.b += 60; p.c ^= 0xabc; p.d *= 2;                           // tràn trường bit có định nghĩa / wraps inside the field
  printf("%u %u %u %d %zu\n", p.a, p.b, p.c, p.d, sizeof p);
  size_t cap = 1, n = 0;
  int *a = NULL;
  for (int i = 0; i < 5000; i++) { if (n == cap || !a) { a = realloc(a, (cap *= 2) * sizeof *a); if (!a) abort(); } a[n++] = i * i; }
  memmove(a + 7, a, 100 * sizeof *a);
  long long s = 0;
  for (const int *q = a; q != a + n; q++) s += *q;
  printf("%lld %d %td\n", s, a[106], &a[n] - a);
  free(a);
  return (int)(total & 127);
}
