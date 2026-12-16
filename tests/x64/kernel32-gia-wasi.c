// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Phần WASI của kernel32 giả (chỉ cho bài thử, không phải Windows thật). Gọi qua vỏ BOC ở kernel32-gia.s.
// Không dùng thư viện C nào: gọi thẳng nhân Linux. Tham số lạ thì thoát 93 như phần hợp ngữ.
//   - GetCommandLineW: dòng lệnh Windows lấy từ đối số 1 của tiến trình Linux (bài thử truyền nguyên một chuỗi),
//     không có thì "p.exe". GetEnvironmentStringsW: khối biến của tiến trình Linux, đổi sang UTF-16.
//   - WideCharToMultiByte: chỉ CP_UTF8, cờ 0, độ dài cho sẵn; nửa cặp UTF-16 lẻ thành U+FFFD như Windows Vista trở đi.
//   - Đồng hồ: FILETIME từ CLOCK_REALTIME; bộ đếm hiệu năng 10 MHz từ CLOCK_MONOTONIC; thời gian CPU từ đồng hồ CPU
//     của tiến trình, của luồng (tính hết vào phần người dùng).
//   - GetCurrentProcess/GetCurrentThread trả tay cầm giả -1/-2; GetProcessTimes/GetThreadTimes chỉ nhận đúng tay cầm đó.
typedef unsigned long long u64; typedef long long i64; typedef unsigned short u16; typedef unsigned char u8;
#define MS __attribute__((ms_abi))
extern unsigned k32_loi;

static i64 sc(i64 n, i64 a, i64 b, i64 c) {
  i64 r; __asm__ volatile("syscall" : "=a"(r) : "a"(n), "D"(a), "S"(b), "d"(c) : "rcx", "r11", "memory"); return r;
}
static void la(void) { sc(231, 93, 0, 0); for (;;) {} }
static i64 doc(const char *ten, u8 *buf, i64 cap) {            // đọc hết một tệp /proc nhỏ
  i64 fd = sc(2, (i64)ten, 0, 0), n = 0, r;
  if (fd < 0) la();
  while (n < cap && (r = sc(0, fd, (i64)(buf + n), cap - n)) > 0) n += r;
  sc(3, fd, 0, 0);
  if (n >= cap) la();
  return n;
}
// UTF-8 (hợp lệ, do bài thử tạo) -> UTF-16; trả số đơn vị
static i64 u16of(const u8 *s, i64 n, u16 *d) {
  i64 k = 0;
  for (i64 i = 0; i < n;) {
    unsigned c = s[i], len = c < 0x80 ? 1 : c < 0xe0 ? 2 : c < 0xf0 ? 3 : 4;
    c = len == 1 ? c : len == 2 ? c & 31 : len == 3 ? c & 15 : c & 7;
    for (unsigned j = 1; j < len; j++) c = (c << 6) | (s[i + j] & 63);
    i += len;
    if (c >= 0x10000) { c -= 0x10000; d[k++] = 0xd800 | (c >> 10); d[k++] = 0xdc00 | (c & 1023); }
    else d[k++] = c;
  }
  return k;
}
static u8 tho[1 << 20];
static u16 dong[1 << 18], khoi[1 << 20];

MS u16 *c_GetCommandLineW(void) {
  i64 n = doc("/proc/self/cmdline", tho, sizeof tho), i = 0;
  while (i < n && tho[i]) i++;                                   // bỏ đối số 0 (tên tệp ELF)
  i++;
  if (i >= n) { static const u8 mac[] = "p.exe"; dong[u16of(mac, 5, dong)] = 0; return dong; }
  i64 e = i; while (e < n && tho[e]) e++;
  dong[u16of(tho + i, e - i, dong)] = 0;
  return dong;
}
MS u16 *c_GetEnvironmentStringsW(void) {
  i64 n = doc("/proc/self/environ", tho, sizeof tho), k = u16of(tho, n, khoi);   // mỗi biến đã có 0 cuối
  khoi[k] = 0; if (k == 0) khoi[1] = 0;
  return khoi;
}
MS int c_WideCharToMultiByte(unsigned cp, unsigned co, const u16 *s, int n, u8 *d, int cap, const char *macdinh, int *dadung) {
  if (cp != 65001 || co != 0 || n <= 0 || macdinh || dadung || cap < 0) la();
  i64 k = 0;
  for (int i = 0; i < n; i++) {
    unsigned c = s[i];
    if (c >= 0xd800 && c < 0xdc00 && i + 1 < n && s[i + 1] >= 0xdc00 && s[i + 1] < 0xe000) c = 0x10000 + ((c - 0xd800) << 10) + (s[++i] - 0xdc00);
    else if (c >= 0xd800 && c < 0xe000) c = 0xfffd;
    u8 b[4]; int len;
    if (c < 0x80) { b[0] = c; len = 1; }
    else if (c < 0x800) { b[0] = 0xc0 | c >> 6; b[1] = 0x80 | (c & 63); len = 2; }
    else if (c < 0x10000) { b[0] = 0xe0 | c >> 12; b[1] = 0x80 | (c >> 6 & 63); b[2] = 0x80 | (c & 63); len = 3; }
    else { b[0] = 0xf0 | c >> 18; b[1] = 0x80 | (c >> 12 & 63); b[2] = 0x80 | (c >> 6 & 63); b[3] = 0x80 | (c & 63); len = 4; }
    if (cap) { if (k + len > cap) { k32_loi = 122; return 0; } for (int j = 0; j < len; j++) d[k + j] = b[j]; }
    k += len;
  }
  return (int)k;
}
MS unsigned c_GetLastError(void) { return k32_loi; }
static void gio(int id, i64 *t) { if (sc(228, id, (i64)t, 0)) la(); }
MS void c_GetSystemTimeAsFileTime(u64 *ft) { i64 t[2]; gio(0, t); *ft = t[0] * 10000000ULL + t[1] / 100 + 116444736000000000ULL; }
MS int c_QueryPerformanceCounter(i64 *p) { i64 t[2]; gio(1, t); *p = t[0] * 10000000 + t[1] / 100; return 1; }
MS int c_QueryPerformanceFrequency(i64 *p) { *p = 10000000; return 1; }
MS i64 c_GetCurrentProcess(void) { return -1; }
MS i64 c_GetCurrentThread(void) { return -2; }
static int cpu(int id, u64 *tao, u64 *thoat, u64 *nhan, u64 *nguoi) {
  i64 t[2]; gio(id, t); *tao = *thoat = *nhan = 0; *nguoi = t[0] * 10000000 + t[1] / 100; return 1;
}
MS int c_GetProcessTimes(i64 h, u64 *a, u64 *b, u64 *c, u64 *d) { if (h != -1) la(); return cpu(2, a, b, c, d); }
MS int c_GetThreadTimes(i64 h, u64 *a, u64 *b, u64 *c, u64 *d) { if (h != -2) la(); return cpu(3, a, b, c, d); }
MS int c_SwitchToThread(void) { sc(24, 0, 0, 0); return 1; }
MS int c_BCryptGenRandom(void *alg, u8 *buf, unsigned n, unsigned co) {
  if (alg || co != 2) la();
  while (n) { i64 r = sc(318, (i64)buf, n, 0); if (r == -4) continue; if (r < 0) return (int)0xc0000001; buf += r; n -= r; }
  return 0;
}
