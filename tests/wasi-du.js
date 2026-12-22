// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Bộ ca WASI đủ 46 hàm dùng chung cho bài ARM64 (tests/arm64.test.js, mục 3e) và x86-64 (tests/x64.test.js): hộp cát,
// dãy lệnh gọi, chương trình Node chạy cùng dãy đó. Hai bộ dịch được thử bằng đúng một bộ ca.
"use strict";
const fs = require("fs");
const path = require("path");
const u64 = (v) => BigInt.asUintN(64, BigInt(v));
const DU_RW = require("../src/arm64-wasi.js").RIGHTS;
function duBox(root) {
  const sb = path.join(root, "sb");
  fs.mkdirSync(path.join(sb, "d1", "d2"), { recursive: true }); fs.mkdirSync(path.join(sb, "e"));
  fs.writeFileSync(path.join(root, "out.txt"), "outside!!\n");
  fs.writeFileSync(path.join(sb, "a.txt"), "hello world\n");
  fs.writeFileSync(path.join(sb, "d1", "d2", "c.txt"), "12345");
  fs.writeFileSync(path.join(sb, "big.bin"), Buffer.alloc(70000, 7));
  for (const [l, t] of [["ln_in", "a.txt"], ["ln_out", "../out.txt"], ["ln_abs", "/khong-co-o-dau"], ["ln_loop", "ln_loop"], ["lnd", "d1"],
    ["d1/ln_up", "../a.txt"], ["ln_dang", "nothing"], ["ln_abs_sb", "/sb/a.txt"], ["lne", "e"]]) fs.symlinkSync(t, path.join(sb, l));
  for (const f of ["a.txt", "d1/d2/c.txt", "big.bin"]) fs.utimesSync(path.join(sb, f), 1000000000.5, 1100000000.25);
  return root;
}
function duTree(dir) {
  const o = [];
  const walk = (d, rel) => {
    for (const n of fs.readdirSync(d).sort()) {
      const p = path.join(d, n), st = fs.lstatSync(p), r = rel + n;
      if (st.isSymbolicLink()) o.push(r + " -> " + fs.readlinkSync(p));
      else if (st.isDirectory()) { o.push(r + "/"); walk(p, r + "/"); }
      else o.push(r + " " + st.size + " " + fs.readFileSync(p).toString("hex").slice(0, 40) + (st.mtimeMs < 1.5e12 ? " m" + st.mtimeMs : ""));
    }
  };
  walk(dir, ""); return o;
}
// Dựng dãy lệnh gọi. Chuỗi đặt từ 4096 trở đi. tag: "bo" = bỏ qua khi so (giờ hiện tại); { arm } = ARM64 cố ý
// khác Node, phải trả đúng giá trị này; { dirent } = byte trong vùng fd_readdir (so sau khi che số inode);
// "fl" = byte thấp của fs_flags: Node ghi nguyên cờ F_GETFL của Linux, có cả 2 bit chế độ mở (O_RDONLY/O_WRONLY/O_RDWR)
// vốn không phải cờ fdflags; ARM64 chỉ ghi cờ theo đặc tả, nên so với giá trị của Node đã bỏ 2 bit đó.
class DuGoi {
  constructor() { this.c = []; this.tag = []; this.off = 4096; this.nd = 0; }
  push(c, t) { this.c.push(c); this.tag.push(t || null); }
  str(s) { const b = Buffer.from(s, "latin1"), a = this.off; b.forEach((x, i) => this.push(["ghi8", [a + i, x]])); this.off += b.length + 16; return [a, b.length]; }
  bytes(a, buf) { buf.forEach((x, i) => this.push(["ghi8", [a + i, x]])); }
  w32(a, v) { this.push(["ghi32", [a, v | 0]]); }
  w64(a, v) { v = u64(v); this.w32(a, Number(v & 0xffffffffn)); this.w32(a + 4, Number(v >> 32n)); }
  zero(a, n) { for (let i = 0; i < n; i += 4) this.w32(a + i, 0); }
  r8(a, t) { this.push(["doc8", [a]], t); } r32(a, t) { this.push(["doc32", [a]], t); } r64(a, t) { this.push(["doc64", [a]], t); }
  rd(a, n) { for (let i = 0; i < n; i++) this.r8(a + i); }
  dirents(a, n) { const g = this.nd++; for (let i = 0; i < n; i++) this.push(["doc8", [a + i]], { dirent: g, k: i }); }
  call(n, ...a) { const W = require("../src/wasi.js"), t = W.FUNCS[n][0]; const last = a.length > t.length ? a.pop() : null;
    this.push(["w_" + n, a.map((v, i) => t[i] === 126 ? String(v) : Number(v))], last); }
}
function duCalls() {
  const b = new DuGoi(), FB = String(DU_RW.FILE_BASE), DB = String(DU_RW.DIR_BASE), DI = String(DU_RW.DIR_INH);
  const P = s => b.str(s), FDP = 200;
  const fst = (a, times) => { b.r8(a + 16); b.r64(a + 24); b.r64(a + 32); if (times) b.r64(a + 48); };   // loại, nlink, cỡ, mtim (atim đổi khi đọc tệp nên không so)
  // --- nhóm fd: mở, đọc, dời, quyền, cỡ, giờ, cờ, đổi số ---
  const [pa, pl] = P("a.txt"), [pn, pnl] = P("new.txt"), [pd, pdl] = P("d1");
  b.call("path_open", 3, 0, pa, pl, 0, DI, DI, 0, FDP); b.r32(FDP);
  b.call("fd_fdstat_get", 4, 300); b.r8(300); b.r8(302, "fl"); b.r64(308); b.r64(316);
  b.w32(400, 1000); b.w32(404, 5); b.w32(408, 1010); b.w32(412, 100);
  b.call("fd_read", 4, 400, 2, 420); b.r32(420); b.rd(1000, 14);
  b.call("fd_tell", 4, 430); b.r64(430);
  b.call("fd_seek", 4, "-3", 2, 430); b.r64(430);
  b.call("fd_seek", 4, "-100", 1, 430); b.r64(430);
  b.call("fd_seek", 4, 0, 3, 430); b.call("fd_seek", 4, 0, 256 + 2, 430); b.r64(430); b.call("fd_seek", 4, 1, 256, 430); b.r64(430);
  b.call("fd_pread", 4, 400, 2, "6", 420); b.r32(420); b.rd(1000, 14);
  b.call("fd_pread", 4, 400, 2, "-1", 420); b.call("fd_pread", 4, 400, 0, "0", 420); b.r32(420);
  b.call("fd_filestat_get", 4, 500); fst(500, true);
  b.call("fd_advise", 4, 0, 10, 1); b.call("fd_advise", 4, 0, 10, 6); b.call("fd_advise", 4, 0, 10, 256 + 6); b.call("fd_advise", 4, "0", "-1", 0);
  b.call("fd_sync", 4); b.call("fd_datasync", 4);
  b.call("fd_fdstat_set_rights", 4, 2, 0); b.call("fd_fdstat_get", 4, 300); b.r64(308);
  b.call("fd_read", 4, 400, 1, 420); b.call("fd_write", 4, 400, 1, 420); b.call("fd_fdstat_set_rights", 4, 6, 0);
  b.call("path_open", 3, 0, pn, pnl, 1 | 4, DI, "0", 0, FDP); b.r32(FDP);
  b.call("path_open", 3, 0, pn, pnl, 1 | 4, DI, "0", 0, FDP);                                     // EXCL: đã có
  b.call("fd_fdstat_get", 5, 300); b.r64(308); b.r64(316);
  b.bytes(1000, Buffer.from("ABCDEFGHIJ"));
  b.call("fd_write", 5, 400, 2, 420); b.r32(420); b.call("fd_pwrite", 5, 400, 1, "20", 420); b.r32(420);
  b.call("fd_tell", 5, 430); b.r64(430); b.call("fd_filestat_get", 5, 500); b.r64(532);
  b.call("fd_allocate", 5, 100, 50); b.call("fd_filestat_get", 5, 500); b.r64(532);
  b.call("fd_allocate", 5, 0, 0); b.call("fd_allocate", 5, "-1", 1); b.call("fd_allocate", 4, 0, 10);
  b.call("fd_filestat_set_size", 5, 7); b.call("fd_filestat_get", 5, 500); b.r64(532); b.call("fd_filestat_set_size", 5, "-1");
  b.call("fd_filestat_set_times", 5, "1200000000000000000", "1300000000000000000", 5); b.call("fd_filestat_get", 5, 500); b.r64(540); b.r64(548);
  b.call("fd_filestat_set_times", 5, 0, 0, 3); b.call("fd_filestat_set_times", 5, 0, 0, 16); b.call("fd_filestat_set_times", 5, 0, 0, 65536 + 4);
  b.call("fd_fdstat_set_flags", 5, 1); b.call("fd_write", 5, 400, 1, 420); b.call("fd_filestat_get", 5, 500); b.r64(532);
  b.call("fd_renumber", 5, 9); b.call("fd_renumber", 5, 4); b.call("fd_renumber", 9, 9); b.call("fd_renumber", 4, 4);
  b.call("fd_tell", 4, 430); b.r64(430); b.call("fd_tell", 5, 430);
  b.call("path_open", 3, 0, pd, pdl, 2, DI, DI, 0, FDP); b.r32(FDP);
  b.call("fd_fdstat_get", 5, 300); b.r8(300); b.r64(308); b.r64(316);
  b.call("fd_advise", 5, 0, 0, 0); b.call("fd_read", 5, 400, 1, 420); b.call("fd_seek", 5, 0, 0, 430);
  b.call("fd_prestat_get", 3, 600); b.r8(600); b.r32(604); b.call("fd_prestat_get", 4, 600); b.call("fd_prestat_get", 99, 600);
  b.call("fd_prestat_dir_name", 3, 700, 3); b.rd(700, 4); b.call("fd_prestat_dir_name", 3, 700, 2); b.call("fd_prestat_dir_name", 4, 700, 3);
  b.call("fd_close", 5); b.call("fd_close", 5); b.call("fd_close", 4);
  b.call("fd_fdstat_get", 0, 131070); b.call("fd_filestat_get", 0, 131070); b.call("fd_tell", 0, 131070); b.call("fd_read", 0, 400, 1, 131070);
  // --- path_filestat_get trên đủ kiểu đường, có và không theo liên kết ---
  for (const p of ["a.txt", "", ".", "..", "d1/..", "d1/../..", "./a.txt", "a.txt/", "d1/", "d1//d2/c.txt", "/a.txt", "/sb/a.txt", "ln_in", "ln_loop",
    "lnd/d2/c.txt", "d1/ln_up", "ln_dang", "lnd/../a.txt", "d1/d2/../../a.txt", "nope", "a.txt/x", "ln_in/", "lnd/", "a\0b"])
    for (const fl of [0, 1]) { const [a, l] = P(p); b.zero(800, 64); b.call("path_filestat_get", 3, fl, a, l, 800); fst(800); }
  // Liên kết tuyệt đối hoặc dẫn ra ngoài /sb: ARM64 luôn từ chối (76). Node cũng từ chối khi liên kết ở cuối đường, nhưng
  // ln_abs_sb ("/sb/a.txt") thì Node đọc như đường trong hộp cát, còn liên kết ra ngoài nằm giữa đường thì Node đi theo
  // ra tận ngoài rồi mới báo lỗi (54: out.txt không phải thư mục).
  for (const [p, fl, arm] of [["ln_out", 1, null], ["ln_abs_sb", 1, 76], ["ln_out/x", 0, 76], ["ln_out/x", 1, 76], ["ln_abs", 1, null]]) {
    const [a, l] = P(p); b.call("path_filestat_get", 3, fl, a, l, 800, arm === null ? null : { arm });
  }
  { const [a, l] = P("ln_out/q"); b.call("path_create_directory", 3, a, l, { arm: 76 }); }
  // rmdir("."): uvwasi đổi "." thành chính thư mục mở sẵn nên Linux báo ENOTEMPTY (55); ARM64 gọi thẳng nên Linux báo EINVAL (28)
  { const [a, l] = P("."); b.call("path_remove_directory", 3, a, l, { arm: 28 }); b.call("path_unlink_file", 3, a, l); }
  // --- nhóm thư mục ---
  for (const p of ["nd", "nd", "nd/", "nd/x/y", "a.txt", "e", "ln_dang", "lnd", "lne/", "..", "", "nd2/", "d1/../nd3"]) { const [a, l] = P(p); b.call("path_create_directory", 3, a, l); }
  for (const p of ["nd", "nd2", "e", "a.txt", "d1", "nope", "lne", "nd3/", "lnd/", "ln_in"]) { const [a, l] = P(p); b.call("path_remove_directory", 3, a, l); }
  for (const p of ["ln_in", "d1", "nope", "a.txt/", "ln_loop", "d1/ln_up", "lne/"]) { const [a, l] = P(p); b.call("path_unlink_file", 3, a, l); }
  for (const [x, y] of [["a.txt", "a2.txt"], ["a2.txt", "d1/a3.txt"], ["nope", "z"], ["d1/a3.txt", "e"], ["d1", "d1/d2/x"], ["ln_dang", "ln_dang2"],
    ["big.bin", "lnd/big.bin"], ["lne", "lne2/"]]) { const [a, l] = P(x), [c, m] = P(y); b.call("path_rename", 3, a, l, 3, c, m); }
  for (const [fl, x, y] of [[0, "d1/a3.txt", "hl"], [0, "hl", "hl"], [0, "ln_dang2", "hl2"], [1, "lne2", "hl3"], [0, "lnd", "hl4"], [1, "lnd", "hl5"],
    [0, "nope", "x"], [0, "d1/d2", "dirlink"]]) { const [a, l] = P(x), [c, m] = P(y); b.call("path_link", 3, fl, a, l, 3, c, m); }
  for (const [t, y] of [["a.txt", "s1"], ["/etc/passwd", "s2"], ["../x", "s3"], ["d1/../a.txt", "s4"], ["x", "s1"], ["", "s5"], ["d1/../../x", "s6"],
    ["ok", "d1/s7"], ["ok", "nope/s8"]]) { const [a, l] = P(t), [c, m] = P(y); b.call("path_symlink", a, l, 3, c, m); }
  for (const [p, n] of [["s1", 100], ["s1", 5], ["s1", 6], ["lnd", 2], ["lnd", 3], ["a2.txt", 100], ["nope", 10], ["s1/", 100], ["lnd/", 100]]) {
    const [a, l] = P(p); b.zero(800, 8); b.call("path_readlink", 3, a, l, 800, n, 900); b.r32(900); b.rd(800, 7);
  }
  for (const [p, of, base, inh, fdf] of [["d1", 2, DB, DI, 0], ["hl", 0, FB, "0", 0], ["lnd", 2, DB, DI, 0], ["d1/", 0, "2", "0", 0], ["hl/", 0, "2", "0", 0],
    ["cr.txt", 1, FB, "0", 0], ["cr.txt", 1 | 4, FB, "0", 0], ["cr2/", 1, FB, "0", 0], ["d1/d2/c.txt", 8, "2", "0", 0], ["d1/d2/c.txt", 8, String(2 + 2 ** 19), "0", 0],
    ["ln_dang2", 1, FB, "0", 0], ["d1", 0, "64", "0", 0], ["hl", 0, "64", "0", 1], ["hl", 0, "64", "0", 16], ["hl", 0, "2", "0", 65536 + 1],
    ["hl", 65536 + 2, DB, "0", 0], ["ln_abs", 0, "2", "0", 0], ["ln_loop2", 0, "2", "0", 0], [".", 2, DB, DI, 0], ["", 0, "2", "0", 0],
    ["d1/big.bin", 0, "0", "0", 0], ["hl", 0, String(2 ** 29), "0", 0], ["hl", 0, "2", String(2 ** 29), 0], ["hl", 0, String(2 ** 30), "0", 0]]) {
    const [a, l] = P(p); b.w32(FDP, 0); b.call("path_open", 3, 1, a, l, of, base, inh, fdf, FDP); b.r32(FDP);
    b.call("fd_fdstat_get", 4, 300); b.r8(300); b.r8(302, "fl"); b.r64(308); b.r64(316); b.call("fd_close", 4);
  }
  { const [a, l] = P("d1"); b.call("path_open", 3, 0, a, l, 2, String(2 ** 13 + 2 ** 18), "2", 0, FDP); b.r32(FDP);     // thư mục chỉ có quyền mở và stat
    const [c, m] = P("d2/c.txt"); b.call("path_open", 4, 0, c, m, 0, "2", "0", 0, FDP); b.r32(FDP); b.call("path_open", 4, 0, c, m, 0, "64", "0", 0, FDP);
    b.call("path_filestat_get", 4, 0, c, m, 800); b.r64(832); b.call("path_create_directory", 4, c, m);
    const [u, v] = P("../hl"); b.call("path_filestat_get", 4, 1, u, v, 800); b.call("fd_close", 5); b.call("fd_close", 4); }
  for (const [fl, p, f] of [[1, "d1/big.bin", 5], [0, "hl", 1], [1, "hl", 4], [1, "nope", 5], [1, "d1/big.bin", 0], [1, "nope", 0]]) {
    const [a, l] = P(p); b.call("path_filestat_set_times", 3, fl, a, l, "1500000000000000000", "1600000000000000000", f);
    b.call("path_filestat_get", 3, 0, a, l, 800); b.r64(840, f & 6 ? "bo" : null); b.r64(848, f & 6 ? "bo" : null);
  }
  { const [a, l] = P("d1"); b.call("path_open", 3, 0, a, l, 2, DB, DI, 0, FDP); b.r32(FDP);
    for (const [n, ck] of [[4096, 0], [4096, 1], [4096, 2], [30, 0], [24, 0], [23, 0], [0, 0], [4096, 99]]) { b.zero(2000, 128); b.call("fd_readdir", 4, 2000, n, String(ck), 900); b.r32(900); b.dirents(2000, 128); }
    b.call("fd_close", 4); }
  // --- liên kết ở cuối đường khi không có cờ theo liên kết ---
  // Node vẫn đi theo liên kết (kể cả ra ngoài /sb, và tạo tệp qua liên kết treo s1); ARM64 trả 32 như O_NOFOLLOW
  for (const p of ["s1", "s4", "ln_out", "ln_abs", "ln_dang2", "lnd", "ln_abs_sb"]) for (const of of [0, 1]) {
    const [a, l] = P(p); b.w32(FDP, 0); b.call("path_open", 3, 0, a, l, of, FB, "0", 0, FDP, { arm: 32 }); b.r32(FDP, { arm: 0 }); b.call("fd_close", 4, { arm: 8 });
  }
  // --- poll_oneoff, proc_raise, ổ cắm ---
  { const [a, l] = P("hl"); b.call("path_open", 3, 0, a, l, 0, FB, "0", 0, FDP); }
  const IN = 8000, EV = 9000, NE = 7996;
  const sub = (k, ud, tag, f) => { const o = IN + 48 * k; b.zero(o, 48); b.w64(o, ud); b.w32(o + 8, tag); f(o); };
  const clock = (id, t, flags) => o => { b.w32(o + 16, id); b.w64(o + 24, t); b.w32(o + 40, flags); };
  const fdrw = fd => o => b.w32(o + 16, fd);
  const run = (n, ns = n) => { b.zero(EV, 32 * Math.max(ns, 1) + 32); b.w32(NE, 777); b.call("poll_oneoff", IN, EV, n, NE); b.r32(NE);
    for (let i = 0; i < ns; i++) { b.r64(EV + 32 * i); b.r32(EV + 32 * i + 8); b.r64(EV + 32 * i + 16); b.r32(EV + 32 * i + 24); } };
  run(0);
  sub(0, 11, 0, clock(1, 0, 0)); run(1);
  sub(0, 14, 0, clock(2, 1000, 0)); run(1);
  sub(0, 15, 0, clock(3, 1000, 0)); run(1);
  sub(0, 17, 0, clock(1, 1000, 2)); run(1);
  sub(0, 23, 2, fdrw(1)); run(1);
  sub(0, 26, 3, fdrw(1)); run(1);
  sub(0, 27, 2 + 256, fdrw(1)); run(1);
  sub(0, 31, 0, clock(1, 5e6, 0)); sub(1, 32, 2, fdrw(1)); run(2);
  sub(0, 35, 0, clock(1, 0, 0)); sub(1, 36, 0, clock(1, 0, 0)); run(2);
  b.call("poll_oneoff", IN, EV, 1, 70000 * 4); b.call("poll_oneoff", 131072 - 20, EV, 1, NE); b.call("poll_oneoff", IN, 131072 - 20, 1, NE);
  for (const s of [0, 13, 16, 17, 22, 27, 99, 256 + 16, 31]) b.call("proc_raise", s);
  for (const [fd, h] of [[0, 0], [0, 4], [9, 2], [3, 2], [4, 2], [1, 256 + 1], [2, 3]]) b.call("sock_shutdown", fd, h);
  for (const [fd, f] of [[9, 0], [3, 0], [4, 0], [4, 65536 + 4]]) b.call("sock_accept", fd, f, 100);
  b.w32(400, 1000); b.w32(404, 4);
  for (const [fd, fl] of [[9, 0], [3, 0], [4, 0]]) b.call("sock_recv", fd, 400, 1, fl, 420, 424);
  for (const [fd, fl] of [[9, 0], [3, 0], [4, 0]]) b.call("sock_send", fd, 400, 1, fl, 420);
  // --- quét biên: mỗi con trỏ của 35 hàm mới đặt ở mép bộ nhớ (2 trang), fd 99 để không làm gì ngoài kiểm biên ---
  const M = 131072, E = s => [M - s, M - s + 1, M, 4294967295, 4294967296 - s];   // vừa khít, lố 1 byte, đúng mép, 0xffffffff, quay vòng
  const [ga, gl] = P("a.txt"), [gs, gsl] = P("s1"), X = 99;
  const sweep = (n, args, k, s) => { for (const v of E(s)) { const a = args.slice(); a[k] = v; b.call(n, ...a); } };
  const pair = (n, args, kp, kl) => { for (const [p, l] of [[M - 3, 3], [M - 2, 3], [M, 0], [M + 5, 0], [4294967295, 1], [4294967294, 2], [10, 4294967295]]) { const a = args.slice(); a[kp] = p; a[kl] = l; b.call(n, ...a); } };
  for (const fd of [X, 3]) { sweep("fd_fdstat_get", [fd, 0], 1, 24); sweep("fd_filestat_get", [fd, 0], 1, 64); sweep("fd_prestat_get", [fd, 0], 1, 8); pair("fd_prestat_dir_name", [fd, 0, 0], 1, 2); }
  sweep("fd_tell", [X, 0], 1, 8); sweep("fd_seek", [X, 0, 0, 0], 3, 8);
  for (const n of ["fd_pread", "fd_pwrite"]) { sweep(n, [X, 0, 1, 0, 420], 1, 8); sweep(n, [X, 400, 1, 0, 0], 4, 4); sweep(n, [X, 400, 3, 0, 420], 1, 24); }
  for (const [p, l] of [[M - 4, 4], [M - 3, 4], [M, 0], [M + 1, 0], [4294967295, 1], [4294967293, 4]]) { b.w32(400, p); b.w32(404, l);
    b.call("fd_pread", X, 400, 1, 0, 420); b.call("fd_pwrite", X, 400, 1, 0, 420); b.call("sock_recv", X, 400, 1, 0, 420, 424); b.call("sock_send", X, 400, 1, 0, 420); }
  b.w32(400, 1000); b.w32(404, 4);
  for (const fd of [X, 3]) { pair("fd_readdir", [fd, 0, 0, 0, 420], 1, 2); sweep("fd_readdir", [fd, 1000, 64, 0, 0], 4, 4); }
  for (const n of ["path_create_directory", "path_remove_directory", "path_unlink_file"]) pair(n, [X, 0, 0], 1, 2);
  pair("path_filestat_get", [X, 0, 0, 0, 500], 2, 3); sweep("path_filestat_get", [X, 0, ga, gl, 0], 4, 64); { const [da, dl] = P("."); sweep("path_filestat_get", [3, 0, da, dl, 0], 4, 64); }   // ".": tới đây a.txt chỉ còn bên Node (Node tạo lại qua liên kết treo s1)
  pair("path_filestat_set_times", [X, 0, 0, 0, 0, 0, 0], 2, 3);
  pair("path_link", [X, 0, 0, 0, X, ga, gl], 2, 3); pair("path_link", [X, 0, ga, gl, X, 0, 0], 5, 6);
  pair("path_open", [X, 0, 0, 0, 0, 0, 0, 0, FDP], 2, 3); sweep("path_open", [X, 0, ga, gl, 0, 0, 0, 0, 0], 8, 4);
  pair("path_readlink", [X, 0, 0, 1000, 10, 420], 1, 2); pair("path_readlink", [X, gs, gsl, 0, 0, 420], 3, 4); sweep("path_readlink", [X, gs, gsl, 1000, 10, 0], 5, 4);
  pair("path_readlink", [3, gs, gsl, 0, 0, 420], 3, 4); sweep("path_readlink", [3, gs, gsl, 1000, 10, 0], 5, 4);
  pair("path_rename", [X, 0, 0, X, ga, gl], 1, 2); pair("path_rename", [X, ga, gl, X, 0, 0], 4, 5);
  pair("path_symlink", [0, 0, X, ga, gl], 0, 1); pair("path_symlink", [ga, gl, X, 0, 0], 3, 4);
  b.zero(M - 64, 64);                                                    // mép vừa bị filestat ghi (inode, giờ khác nhau giữa các hộp): xoá trước khi đọc làm subscription
  sweep("poll_oneoff", [0, EV, 1, NE], 0, 48); sweep("poll_oneoff", [IN, 0, 1, NE], 1, 32); sweep("poll_oneoff", [IN, EV, 1, 0], 3, 4);
  sweep("sock_accept", [X, 0, 0], 2, 4); sweep("sock_send", [X, 400, 1, 0, 0], 4, 4);
  sweep("sock_recv", [X, 400, 1, 0, 0, 424], 4, 4); sweep("sock_recv", [X, 400, 1, 0, 420, 0], 5, 2);
  return b;
}
const DU_CHILD = `
const fs = require("fs"), { WASI } = require("node:wasi");
const [wasmF, cfgF, outF] = process.argv.slice(1);
const cfg = JSON.parse(fs.readFileSync(cfgF, "utf8"));
const w = new WASI({ version: "preview1", args: [], env: {}, preopens: cfg.preopens, returnOnExit: true });
const inst = new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(wasmF)), w.getImportObject());
w.initialize(inst);
const res = cfg.calls.map(([n, a]) => {
  try { const r = inst.exports[n](...a.map(x => typeof x === "string" ? BigInt(x) : x));
    return r === undefined ? "" : typeof r === "bigint" ? String(BigInt.asUintN(64, r)) : String(r >>> 0); }
  catch (e) { return "bẫy " + e.message; }
});
fs.writeFileSync(outF, JSON.stringify(res));`;
// Các ca làm Node treo hoặc sập (không so với Node được): dãy lệnh gọi và giá trị phải trả theo đặc tả, [chỉ số, giá trị]
function duHang() {
  const b = new DuGoi(), want = [];
  const IN = 8000, EV = 9000, NE = 7996;
  const expect = v => want.push([b.c.length - 1, String(v)]);
  const poll = (subs, n) => {
    b.zero(IN, 48 * subs.length); b.zero(EV, 64); b.w32(NE, 777);
    subs.forEach(([ud, tag, id, t, fl], k) => { const o = IN + 48 * k; b.w64(o, ud); b.w32(o + 8, tag); b.w32(o + 16, id); if (tag === 0) { b.w64(o + 24, t); b.w32(o + 40, fl); } });
    b.call("poll_oneoff", IN, EV, n || subs.length, NE); expect(0); b.r32(NE);
  };
  for (const id of [0, 1, 2, 3]) {                                           // mốc tuyệt đối 1 ns: đã qua với mọi đồng hồ
    poll([[50 + id, 0, id, 1, 1]]); expect(1); b.r64(EV); expect(50 + id); b.r32(EV + 8); expect(0);
  }
  poll([[60, 0, 1, 1, 3]]); expect(1); b.r64(EV); expect(60);               // cờ 3: bit ABSTIME vẫn được nhận
  // fd sai rồi fd ghi được: hai sự kiện theo thứ tự đăng ký. Dùng fd 2, không dùng fd 1: stdout của tiến trình con là ổ cắm UNIX
  // (Node tạo bằng socketpair) đang chứa kết quả chưa đọc; ổ cắm UNIX tắt POLLOUT khi phần chưa đọc chiếm quá 1/4 bộ đệm gửi
  // (thử: tắt sau khoảng 70 lần ghi 16 byte), nên khi máy bận fd 1 có thể chưa ghi được và bài thử chập chờn. fd 2 không ai ghi.
  poll([[61, 1, 99], [62, 2, 2]]); expect(2);
  b.r64(EV); expect(61); b.r32(EV + 8); expect(8 + (1 << 16)); b.r64(EV + 32); expect(62); b.r32(EV + 40); expect(2 << 16);
  poll([[63, 1, 99]]); expect(1); b.r64(EV); expect(63); b.r32(EV + 8); expect(8 + (1 << 16));
  const [a, l] = b.str("a.txt");
  for (const f of [3, 12, 15]) { b.call("path_filestat_set_times", 3, 1, a, l, "1", "1", f); expect(28); }
  b.call("path_filestat_get", 3, 1, a, l, 800); expect(0);                  // fd 3 vẫn dùng được
  for (const fd of [0, 1, 2]) { b.call("sock_accept", fd, 0, 100); expect(28); }
  return { b, want };
}

module.exports = { duBox, duTree, DuGoi, duCalls, duHang, DU_CHILD, DU_RW };
