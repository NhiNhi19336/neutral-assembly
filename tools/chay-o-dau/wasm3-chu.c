// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Chương trình chủ nhỏ nhúng wasm3: gọi nhiều hàm liên tiếp trên cùng một bản chạy (giữ bộ nhớ, bảng, biến toàn cục)
// và tự đưa hàm nhập moi.in_so như Node làm trong chay-js.mjs. Không thư viện ngoài, chỉ mã nguồn wasm3 (ghim commit).
// Small host embedding wasm3: calls several functions on one instance and provides the import moi.in_so, like
// chay-js.mjs does on Node. Only wasm3's own source (pinned commit), nothing else.
//
//   wasm3-chu <tệp.wasm> [--nhap] <hàm> [đối...] [/ <hàm> [đối...]]...
// In ra một dòng: kết quả các lần gọi có trả giá trị, cách nhau một dấu cách; với --nhap thêm in_so=... và dem=...
// Đối externref viết ref:<tên> hay null; kết quả externref in lại ref:<tên> hay null.
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdint.h>
#include "wasm3.h"

#define TOI_DA 64
static const char *ten_ref[TOI_DA];   // mã ref = chỉ số + 1, 0 là null
static int so_ref = 0;
static int32_t goi_ngoai[TOI_DA];
static int so_goi_ngoai = 0;
typedef union { uint64_t u; int32_t i32; int64_t i64; float f32; double f64; uintptr_t ref; } O;   // một ô giá trị
static char dong[8192];
static size_t dai = 0;

static void them(const char *s) {
  size_t n = strlen(s);
  if (dai + n + 2 >= sizeof dong) { fprintf(stderr, "LỖI: kết quả quá dài\n"); exit(1); }
  if (dai) dong[dai++] = ' ';
  memcpy(dong + dai, s, n); dai += n; dong[dai] = 0;
}
static void hong(const char *viec, M3Result r) { fprintf(stderr, "LỖI: %s: %s\n", viec, r); exit(1); }

static uintptr_t ma_ref(const char *s) {
  if (!strcmp(s, "null")) return 0;
  if (strncmp(s, "ref:", 4)) { fprintf(stderr, "LỖI: đối externref phải là ref:<tên> hay null: %s\n", s); exit(1); }
  for (int i = 0; i < so_ref; i++) if (!strcmp(ten_ref[i], s + 4)) return (uintptr_t)(i + 1);
  if (so_ref == TOI_DA) { fprintf(stderr, "LỖI: quá nhiều ref\n"); exit(1); }
  ten_ref[so_ref++] = s + 4;
  return (uintptr_t)so_ref;
}

m3ApiRawFunction(in_so) {
  m3ApiGetArg(int32_t, x);
  if (so_goi_ngoai < TOI_DA) goi_ngoai[so_goi_ngoai++] = x;
  m3ApiSuccess();
}

static unsigned char *doc_tep(const char *ten, size_t *n) {
  FILE *f = fopen(ten, "rb");
  if (!f) { fprintf(stderr, "LỖI: không mở được %s\n", ten); exit(1); }
  fseek(f, 0, SEEK_END); long d = ftell(f); fseek(f, 0, SEEK_SET);
  unsigned char *b = malloc(d > 0 ? (size_t)d : 1);
  if (!b || fread(b, 1, (size_t)d, f) != (size_t)d) { fprintf(stderr, "LỖI: đọc %s hỏng\n", ten); exit(1); }
  fclose(f); *n = (size_t)d; return b;
}

int main(int argc, char **argv) {
  if (argc < 3) { fprintf(stderr, "dùng: wasm3-chu <tệp.wasm> [--nhap] <hàm> [đối...] [/ <hàm> [đối...]]...\n"); return 2; }
  size_t n; unsigned char *b = doc_tep(argv[1], &n);
  int i = 2, nhap = 0;
  if (!strcmp(argv[i], "--nhap")) { nhap = 1; i++; }

  IM3Environment env = m3_NewEnvironment();
  IM3Runtime rt = env ? m3_NewRuntime(env, 64 * 1024, NULL) : NULL;
  if (!rt) { fprintf(stderr, "LỖI: không tạo được máy wasm3\n"); return 1; }
  IM3Module mod; M3Result r;
  if ((r = m3_ParseModule(env, &mod, b, (uint32_t)n))) hong("đọc mô-đun", r);
  if ((r = m3_LoadModule(rt, mod))) hong("nạp mô-đun", r);
  if (nhap && (r = m3_LinkRawFunction(mod, "moi", "in_so", "v(i)", in_so))) hong("nối hàm nhập moi.in_so", r);

  while (i < argc) {
    const char *ten = argv[i++];
    int dau = i;
    while (i < argc && strcmp(argv[i], "/")) i++;
    int sd = i - dau;
    if (i < argc) i++;   // bỏ dấu /

    IM3Function f;
    if ((r = m3_FindFunction(&f, rt, ten))) hong(ten, r);
    if ((int)m3_GetArgCount(f) != sd) { fprintf(stderr, "LỖI: %s cần %u đối, có %d\n", ten, m3_GetArgCount(f), sd); return 1; }
    O gt[TOI_DA]; const void *con[TOI_DA];
    if (sd > TOI_DA) { fprintf(stderr, "LỖI: quá nhiều đối\n"); return 1; }
    for (int k = 0; k < sd; k++) {
      const char *s = argv[dau + k];
      gt[k].u = 0;
      switch (m3_GetArgType(f, k)) {
        case c_m3Type_i32: gt[k].i32 = (int32_t)strtoll(s, NULL, 10); break;
        case c_m3Type_i64: gt[k].i64 = strtoll(s, NULL, 10); break;
        case c_m3Type_f32: gt[k].f32 = strtof(s, NULL); break;
        case c_m3Type_f64: gt[k].f64 = strtod(s, NULL); break;
        case c_m3Type_externref: gt[k].ref = ma_ref(s); break;
        default: fprintf(stderr, "LỖI: %s: kiểu đối %d chưa hỗ trợ\n", ten, (int)m3_GetArgType(f, k)); return 1;
      }
      con[k] = &gt[k];
    }
    if ((r = m3_Call(f, (uint32_t)sd, con))) hong(ten, r);
    uint32_t sk = m3_GetRetCount(f);
    if (sk > TOI_DA) { fprintf(stderr, "LỖI: quá nhiều kết quả\n"); return 1; }
    O kq[TOI_DA] = {{0}}; const void *ckq[TOI_DA];
    for (uint32_t k = 0; k < sk; k++) ckq[k] = &kq[k];
    if (sk && (r = m3_GetResults(f, sk, ckq))) hong(ten, r);
    for (uint32_t k = 0; k < sk; k++) {
      char s[64];
      switch (m3_GetRetType(f, k)) {
        case c_m3Type_i32: snprintf(s, sizeof s, "%d", kq[k].i32); break;
        case c_m3Type_i64: snprintf(s, sizeof s, "%lld", (long long)kq[k].i64); break;
        case c_m3Type_f32: snprintf(s, sizeof s, "%.9g", (double)kq[k].f32); break;
        case c_m3Type_f64: snprintf(s, sizeof s, "%.17g", kq[k].f64); break;
        case c_m3Type_externref: {
          uintptr_t m = kq[k].ref;
          if (!m) snprintf(s, sizeof s, "null");
          else if (m <= (uintptr_t)so_ref) snprintf(s, sizeof s, "ref:%s", ten_ref[m - 1]);
          else snprintf(s, sizeof s, "ref:?");
          break;
        }
        default: snprintf(s, sizeof s, "?"); break;
      }
      them(s);
    }
  }
  if (nhap) {
    char s[1024]; size_t d = (size_t)snprintf(s, sizeof s, "in_so=");
    for (int k = 0; k < so_goi_ngoai && d < sizeof s - 16; k++) d += (size_t)snprintf(s + d, sizeof s - d, k ? ",%d" : "%d", goi_ngoai[k]);
    them(s);
    IM3Global g = m3_FindGlobal(mod, "dem");
    M3TaggedValue v;
    if (!g || (r = m3_GetGlobal(g, &v))) { fprintf(stderr, "LỖI: không đọc được biến dem\n"); return 1; }
    snprintf(s, sizeof s, "dem=%d", (int32_t)v.value.i32);
    them(s);
  }
  printf("%s\n", dong);
  return 0;
}
