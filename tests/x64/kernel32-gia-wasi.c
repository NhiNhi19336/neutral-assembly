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

// ---- bước 2: các hàm cho bảng fd (src/x64-wasi-win.js). Theo cách hiểu tài liệu Microsoft, chưa so với Windows thật.
//   - Tệp thường, thư mục: loại đĩa (1); thiết bị ký tự: loại ký tự (2), là tty thì GetConsoleMode được (cửa sổ lệnh);
//     FIFO và ổ cắm: loại ống (3). FIFO là ống có tên (GetNamedPipeInfo, PeekNamedPipe được); ổ cắm đóng vai ổ cắm
//     Windows thật: hai hàm đó hỏng với mã 1.
//   - ReadFile/WriteFile có OVERLAPPED (tay cầm đồng bộ): đọc ghi ở offset trong OVERLAPPED rồi dời vị trí tệp tới
//     offset + số byte như Windows; đọc từ hết tệp trở đi thì FALSE với mã 38 (ERROR_HANDLE_EOF). Ngoài tệp thường, đọc tối đa 5 byte.
//   - errno Linux -> mã Windows: EBADF 6, EINVAL 87 (lseek: 131), EPIPE 232, ENOSPC 112, EISDIR 1, EACCES/EPERM 5,
//     ESPIPE 1, còn lại 31.
static i64 sc4(i64 n, i64 a, i64 b, i64 c, i64 d) {
  i64 r; register i64 r10 __asm__("r10") = d;
  __asm__ volatile("syscall" : "=a"(r) : "a"(n), "D"(a), "S"(b), "d"(c), "r"(r10) : "rcx", "r11", "memory"); return r;
}
static int loi(i64 e) {                                           // e = -errno; đặt mã Windows, trả FALSE
  unsigned w = 31;
  switch (-e) { case 9: w = 6; break; case 22: w = 87; break; case 32: w = 232; break; case 28: w = 112; break;
    case 21: w = 1; break; case 13: case 1: w = 5; break; case 29: w = 1; break; }
  k32_loi = w; return 0;
}
static i64 fdof(i64 h) { if (h < 0x1000 || h >= 0x1400) return -1; return h - 0x1000; }
struct st { u64 dev, ino, nlink; unsigned mode, uid, gid, pad; u64 rdev; i64 size, blksize, blocks, at, atn, mt, mtn, ct, ctn, x[3]; };
static int stat_(i64 h, struct st *s) { i64 fd = fdof(h); if (fd < 0) { k32_loi = 6; return 0; } i64 r = sc(5, fd, (i64)s, 0); return r < 0 ? loi(r) : 1; }
static u64 ft(i64 s, i64 ns) { return (u64)s * 10000000ULL + ns / 100 + 116444736000000000ULL; }
#define KIEU(s) ((s).mode & 0170000)

MS int c_CloseHandle(i64 h) { i64 fd = fdof(h); if (fd < 0) { k32_loi = 6; return 0; } i64 r = sc(3, fd, 0, 0); return r < 0 ? loi(r) : 1; }
MS unsigned c_GetFileType(i64 h) {
  struct st s; if (!stat_(h, &s)) return 0;
  unsigned k = KIEU(s); k32_loi = 0;
  return k == 0100000 || k == 0040000 ? 1 : k == 0020000 ? 2 : k == 0010000 || k == 0140000 ? 3 : 0;
}
static int tty(i64 h) { u8 t[64]; i64 fd = fdof(h); return fd >= 0 && sc(16, fd, 0x5401, (i64)t) == 0; }
MS int c_GetConsoleMode(i64 h, unsigned *m) { if (!m) la(); if (!tty(h)) { k32_loi = 6; return 0; } *m = 3; return 1; }
MS int c_FlushFileBuffers(i64 h) {
  struct st s; if (!stat_(h, &s)) return 0;
  if (tty(h)) { k32_loi = 6; return 0; }                          // cửa sổ lệnh: ERROR_INVALID_HANDLE
  if (KIEU(s) != 0100000) return 1;                              // NUL, ống: xong ngay
  i64 r = sc(74, fdof(h), 0, 0); return r < 0 ? loi(r) : 1;
}
MS int c_GetFileInformationByHandle(i64 h, u8 *b) {
  struct st s; if (!stat_(h, &s)) return 0;
  if (KIEU(s) != 0100000 && KIEU(s) != 0040000) { k32_loi = 1; return 0; }
  unsigned *w = (unsigned *)b; u64 t;
  w[0] = KIEU(s) == 0040000 ? 0x10 : 0x80;
  t = ft(s.ct, s.ctn); w[1] = t; w[2] = t >> 32; t = ft(s.at, s.atn); w[3] = t; w[4] = t >> 32; t = ft(s.mt, s.mtn); w[5] = t; w[6] = t >> 32;
  w[7] = (unsigned)s.dev; w[8] = (u64)s.size >> 32; w[9] = (unsigned)s.size; w[10] = (unsigned)s.nlink; w[11] = s.ino >> 32; w[12] = (unsigned)s.ino;
  return 1;
}
MS int c_GetFileInformationByHandleEx(i64 h, unsigned cls, u8 *b, unsigned n) {
  if (cls != 0 || n != 40) la();
  struct st s; if (!stat_(h, &s)) return 0;
  u64 *q = (u64 *)b; q[0] = ft(s.ct, s.ctn); q[1] = ft(s.at, s.atn); q[2] = ft(s.mt, s.mtn); q[3] = ft(s.ct, s.ctn);
  ((unsigned *)b)[8] = KIEU(s) == 0040000 ? 0x10 : 0x80; ((unsigned *)b)[9] = 0;
  return 1;
}
MS int c_SetFileInformationByHandle(i64 h, unsigned cls, u8 *b, unsigned n) {
  i64 fd = fdof(h); if (fd < 0) { k32_loi = 6; return 0; }
  if (cls == 6 && n == 8) { i64 v = *(i64 *)b; if (v < 0) la(); i64 r = sc(77, fd, v, 0); return r < 0 ? loi(r) : 1; }
  if (cls == 0 && n == 40) {
    u64 *q = (u64 *)b; i64 t[4];
    if (q[0] || q[3] || ((unsigned *)b)[8]) la();                // bộ dịch chỉ đặt mốc truy cập, mốc sửa
    for (int i = 0; i < 2; i++) {
      u64 v = q[1 + i];
      if (!v) { t[2 * i] = 0; t[2 * i + 1] = (1 << 30) - 2; }    // UTIME_OMIT
      else { u64 x = (v - 116444736000000000ULL) * 100; t[2 * i] = x / 1000000000; t[2 * i + 1] = x % 1000000000; }
    }
    i64 r = sc4(280, fd, 0, (i64)t, 0); return r < 0 ? loi(r) : 1;
  }
  la(); return 0;
}
MS int c_SetFilePointerEx(i64 h, i64 d, i64 *p, unsigned how) {
  i64 fd = fdof(h); if (fd < 0) { k32_loi = 6; return 0; }
  if (how > 2) la();
  struct st s; if (d < 0 && stat_(h, &s) && KIEU(s) == 0020000) { k32_loi = 131; return 0; }   // NUL: vị trí luôn 0, lùi là âm
  i64 r = sc(8, fd, d, how);
  if (r == -22) { k32_loi = 131; return 0; }                     // ERROR_NEGATIVE_SEEK
  if (r < 0) return loi(r);
  if (p) *p = r; return 1;
}
MS int c_GetFileSizeEx(i64 h, i64 *p) {
  struct st s; if (!stat_(h, &s)) return 0;
  if (KIEU(s) != 0100000) { k32_loi = 1; return 0; }
  *p = s.size; return 1;
}
static int san(i64 fd, short ev) { struct { int fd; short ev, re; } p = { (int)fd, ev, 0 }; return sc(7, (i64)&p, 1, 0) > 0 ? p.re : 0; }
MS int c_PeekNamedPipe(i64 h, void *buf, unsigned n, unsigned *rd, unsigned *avail, unsigned *left) {
  if (buf || n || rd || left || !avail) la();
  struct st s; if (!stat_(h, &s)) return 0;
  if (KIEU(s) != 0010000) { k32_loi = 1; return 0; }
  if ((sc(72, fdof(h), 3, 0) & 3) == 1) { k32_loi = 5; return 0; }  // F_GETFL O_WRONLY: Windows đòi quyền đọc
  int k = 0; i64 fd = fdof(h), r = sc(16, fd, 0x541b, (i64)&k);   // FIONREAD
  if (r < 0) return loi(r);
  if (k == 0 && (san(fd, 1) & 16)) { k32_loi = 109; return 0; }  // POLLHUP: đầu ghi đã đóng
  *avail = k; return 1;
}
MS int c_GetNamedPipeInfo(i64 h, void *a, void *b, void *c, void *d) {
  if (a || b || c || d) la();
  struct st s; if (!stat_(h, &s)) return 0;
  if (KIEU(s) != 0010000) { k32_loi = 1; return 0; }
  return 1;
}
MS int c_GetNumberOfConsoleInputEvents(i64 h, unsigned *n) {
  if (!tty(h)) { k32_loi = 6; return 0; }
  *n = san(fdof(h), 1) & 1 ? 1 : 0; return 1;
}
MS void c_Sleep(unsigned ms) { i64 t[2] = { ms / 1000, (ms % 1000) * 1000000LL }; sc(35, (i64)t, 0, 0); }
struct ov { u64 in, inhi; unsigned off, offhi; i64 ev; };
MS int c_ReadFileOv(i64 h, u8 *buf, unsigned n, unsigned *got, struct ov *o) {
  i64 fd = fdof(h); if (!got || o->ev) la();
  *got = 0; if (fd < 0) { k32_loi = 6; return 0; }
  struct st s; i64 off = o->off | (i64)o->offhi << 32;
  if (sc(5, fd, (i64)&s, 0) == 0 && KIEU(s) != 0100000 && n > 5) n = 5;   // tệp thường đọc đủ, loại khác tối đa 5 byte
  i64 r = sc4(17, fd, (i64)buf, n, off);
  if (r == 0 && n) { k32_loi = 38; return 0; }
  if (r < 0) return loi(r);
  *got = r; o->inhi = r; sc(8, fd, off + r, 0); return 1;
}
MS int c_WriteFileOv(i64 h, const u8 *buf, unsigned n, unsigned *got, struct ov *o) {
  i64 fd = fdof(h); if (!got || o->ev) la();
  *got = 0; if (fd < 0) { k32_loi = 6; return 0; }
  i64 off = o->off | (i64)o->offhi << 32, k = 0;
  while (k < n) { i64 r = sc4(18, fd, (i64)(buf + k), n - k, off + k); if (r < 0) { if (k) break; return loi(r); } k += r; }
  *got = k; o->inhi = k; sc(8, fd, off + k, 0); return 1;
}
