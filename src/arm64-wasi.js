// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// 46 hàm WASI preview1 cho bộ dịch ARM64 (src/arm64.js): mỗi hàm nhập thành một đoạn hợp ngữ gọi thẳng Linux aarch64.
// Đối chiếu từng bước với node:wasi (uvwasi): kiểm biên bộ nhớ, thứ tự kiểm lỗi, quyền (rights), bảng fd.
// Chỗ cố ý khác Node ghi trong docs/WASI.md và docs/ARM64.md.
//
// Bảng fd riêng (__fdt, NFD ô 32 byte): fd WASI -> fd Linux, như uvwasi. 0, 1, 2 là stdio; thư mục mở sẵn (opts.dirs)
// là 3, 4, ...; fd mới lấy ô trống nhỏ nhất. Ô: +0 fd Linux (w), +4 đang dùng (b), +5 loại tệp WASI (b),
// +6 mở sẵn (b), +8 quyền gốc, +16 quyền kế thừa, +24 vị trí tên trong __wpren (w), +28 độ dài tên (w).
//
// Đường dẫn: chuẩn hoá theo đúng cách uvwasi (bỏ "." và đoạn rỗng, ".." xoá đoạn trước), ".." vượt khỏi thư mục gốc
// của fd thì 76 (notcapable). Rồi đi từng đoạn: đoạn nào là liên kết mềm thì đọc đích (readlinkat), đích tuyệt đối
// hoặc vượt ra ngoài thì 76, còn lại ghép vào và đi lại từ đầu. Nhờ vậy liên kết mềm không đưa ra ngoài được
// (Node để nhân hệ điều hành tự đi các đoạn giữa nên có lúc ra ngoài). Phần cuối giao cho lời gọi *at với
// AT_SYMLINK_NOFOLLOW hoặc O_NOFOLLOW.
//
// Cách gọi trong đoạn hợp ngữ: hàm nhập kiểu mới mở khung 128 byte, lưu x19..x24, x19 = ô tham số. Lỗi ở bất kỳ
// độ sâu nào nhảy __wfail (w0 = errno WASI): lấy lại sp của khung (__wfp), đóng các fd tạm còn treo
// (ô [sp+64], [sp+72], [sp+80]), ghi errno vào ô kết quả, trả về.
"use strict";
const WASI = require("./wasi.js");

// errno Linux 1..133 (asm-generic/errno-base.h và errno.h) -> errno WASI theo tên; "" = số bỏ trống.
// opnotsupp -> notsup; tên không có bên WASI -> 29 (io). Bài thử so lại với tệp tiêu đề của máy.
const LINUX_ERRNO = ["", "perm", "noent", "srch", "intr", "io", "nxio", "2big", "noexec", "badf", "child", "again", "nomem", "acces", "fault",
  "notblk", "busy", "exist", "xdev", "nodev", "notdir", "isdir", "inval", "nfile", "mfile", "notty", "txtbsy", "fbig", "nospc", "spipe",
  "rofs", "mlink", "pipe", "dom", "range", "deadlk", "nametoolong", "nolck", "nosys", "notempty", "loop", "", "nomsg", "idrm", "chrng",
  "l2nsync", "l3hlt", "l3rst", "lnrng", "unatch", "nocsi", "l2hlt", "bade", "badr", "xfull", "noano", "badrqc", "badslt", "", "bfont",
  "nostr", "nodata", "time", "nosr", "nonet", "nopkg", "remote", "nolink", "adv", "srmnt", "comm", "proto", "multihop", "dotdot", "badmsg",
  "overflow", "notuniq", "badfd", "remchg", "libacc", "libbad", "libscn", "libmax", "libexec", "ilseq", "restart", "strpipe", "users",
  "notsock", "destaddrreq", "msgsize", "prototype", "noprotoopt", "protonosupport", "socktnosupport", "opnotsupp", "pfnosupport",
  "afnosupport", "addrinuse", "addrnotavail", "netdown", "netunreach", "netreset", "connaborted", "connreset", "nobufs", "isconn",
  "notconn", "shutdown", "toomanyrefs", "timedout", "connrefused", "hostdown", "hostunreach", "already", "inprogress", "stale", "uclean",
  "notnam", "navail", "isnam", "remoteio", "dquot", "nomedium", "mediumtype", "canceled", "nokey", "keyexpired", "keyrevoked",
  "keyrejected", "ownerdead", "notrecoverable", "rfkill", "hwpoison"];
const ERRMAP = LINUX_ERRNO.map((n, i) => { if (i === 0) return 0; const k = WASI.ERRNO.indexOf(n === "opnotsupp" ? "notsup" : n); return k < 0 ? 29 : k; });

// Quyền WASI (bit) và các tập quyền theo loại tệp, chép đúng wasi_rights.h của uvwasi.
const RB = { datasync: 0, read: 1, seek: 2, fdstat_set_flags: 3, sync: 4, tell: 5, write: 6, advise: 7, allocate: 8,
  path_create_directory: 9, path_create_file: 10, link_source: 11, link_target: 12, path_open: 13, readdir: 14, readlink: 15,
  rename_source: 16, rename_target: 17, path_filestat_get: 18, path_filestat_set_size: 19, path_filestat_set_times: 20,
  fd_filestat_get: 21, fd_filestat_set_size: 22, fd_filestat_set_times: 23, symlink: 24, remove_directory: 25, unlink_file: 26,
  poll: 27, sock_shutdown: 28, sock_accept: 29 };
const R = (...names) => names.reduce((a, n) => { if (!(n in RB)) throw new Error("quyền lạ " + n); return a + 2 ** RB[n]; }, 0);
const RIGHTS = {};
RIGHTS.ALL = 2 ** 30 - 1;
RIGHTS.FILE_BASE = R("datasync", "read", "seek", "fdstat_set_flags", "sync", "tell", "write", "advise", "allocate", "fd_filestat_get",
  "fd_filestat_set_size", "fd_filestat_set_times", "poll");
RIGHTS.DIR_BASE = R("fdstat_set_flags", "sync", "advise", "path_create_directory", "path_create_file", "link_source", "link_target",
  "path_open", "readdir", "readlink", "rename_source", "rename_target", "path_filestat_get", "path_filestat_set_size",
  "path_filestat_set_times", "fd_filestat_get", "fd_filestat_set_times", "symlink", "unlink_file", "remove_directory", "poll");
RIGHTS.DIR_INH = RIGHTS.DIR_BASE | RIGHTS.FILE_BASE;
RIGHTS.SOCKET_BASE = R("read", "fdstat_set_flags", "write", "fd_filestat_get", "poll", "sock_shutdown", "sock_accept");
RIGHTS.TTY_BASE = R("read", "fdstat_set_flags", "write", "fd_filestat_get", "poll");

// Tín hiệu WASI -> Linux (uv_mapping.c): 1..15 trùng số, 16..25 cộng 1, 30 (sys) = 31; prof, winch, poll, pwr không có -> 52.
const SIGMAP = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 0, 0, 0, 0, 31];

const NFD = 1024, NPOLL = 4096;
// cờ open của Linux aarch64 (khác x86 ở O_DIRECTORY, O_NOFOLLOW)
const O = { CREAT: 0x40, EXCL: 0x80, TRUNC: 0x200, APPEND: 0x400, NONBLOCK: 0x800, DSYNC: 0x1000, DIRECTORY: 0x4000, NOFOLLOW: 0x8000,
  CLOEXEC: 0x80000, SYNC: 0x101000 };
const SYS = { ioctl: 29, fcntl: 25, mkdirat: 34, unlinkat: 35, symlinkat: 36, linkat: 37, ftruncate: 46, openat: 56,
  close: 57, getdents64: 61, lseek: 62, read: 63, write: 64, readv: 65, writev: 66, preadv: 69, pwritev: 70, ppoll: 73, readlinkat: 78,
  fstatat: 79, fstat: 80, fsync: 82, fdatasync: 83, exit: 93, exit_group: 94, utimensat: 88, kill: 129, rt_sigaction: 134, getpid: 172,
  getsockname: 204, getsockopt: 209, shutdown: 210, sendmsg: 211, recvmsg: 212, fadvise64: 223, accept4: 242, renameat2: 276 };

// opts.dirs: [{ host, guest }] thư mục mở sẵn (như preopens của Node: { guest: host }).
function checkDirs(dirs, Err) {
  return (dirs || []).map(d => {
    if (typeof d.host !== "string" || !d.host || d.host.includes("\0")) throw new Err("thư mục mở sẵn: đường dẫn máy không hợp lệ");
    if (typeof d.guest !== "string" || d.guest.includes("\0")) throw new Err("thư mục mở sẵn: tên bên WASI không hợp lệ");
    return { host: Buffer.from(d.host), guest: Buffer.from(d.guest) };
  });
}

function emitWasi(m, out, movImm, opts) {
  if (!m.imports.length) return;
  const P = s => out.push("    " + s);
  const Lb = s => out.push(s + ":");
  const A = (r, sym) => { P(`adrp x${r}, ${sym}`); P(`add x${r}, x${r}, :lo12:${sym}`); };
  const MI = (r, v) => movImm(r, v, 64).forEach(P);
  const sys = n => { P(`mov x8, #${n}`); P("svc #0"); };
  const ok = () => { P("mov w0, #0"); P("b __wret"); };
  const fail = e => { P(`mov w0, #${e}`); P("b __wfail"); };
  const sysk = n => { sys(n); P("cmn x0, #4095"); P("b.hs __werr"); };    // -4095..-1 là lỗi
  const a32 = (r, k) => P(`ldr w${r}, [x19, #${8 * k}]`);
  const a64 = (r, k) => P(`ldr x${r}, [x19, #${8 * k}]`);
  // kiểm vùng [địa chỉ, địa chỉ + độ dài) trong bộ nhớ; len là số hoặc tên thanh ghi x
  const chk = (aReg, len) => { if (aReg !== 0) P(`mov x0, x${aReg}`); if (typeof len === "number") MI(1, len); else P(`mov x1, ${len}`); P("bl __wchk"); };
  const chkArg = (k, len) => { a32(0, k); if (typeof len === "number") MI(1, len); else len(); P("bl __wchk"); };
  // lấy ô fd (tham số thứ k) có đủ quyền; kết quả vào x{dst}
  const fdget = (k, base, inh, dst) => { a32(0, k); MI(1, base); MI(2, inh || 0); P("bl __wfd"); if (dst !== undefined) P(`mov x${dst}, x0`); };
  const prologue = () => {
    P("stp x29, x30, [sp, #-128]!"); P("mov x29, sp");
    P("stp x19, x20, [sp, #16]"); P("stp x21, x22, [sp, #32]"); P("stp x23, x24, [sp, #48]");
    P("mov x19, x0"); P("bl __wenter");
  };
  const dirs = checkDirs(opts.dirs, opts.Err);
  // đi đường dẫn: tham số kp (địa chỉ), kl (độ dài) của hàm; flags: bit 0 theo liên kết ở đoạn cuối,
  // bit 1 đoạn cuối có "/" thì theo (như nhân Linux khi tra cứu). Ô fd ở x{e}; tên ra ở nhãn outSym.
  const walk = (kp, kl, flags, outSym, e) => {
    a32(0, kp); a32(1, kl);
    if (typeof flags === "number") P(`mov x2, #${flags}`); else flags();
    A(3, outSym); P(`ldr w4, [x${e}]`); P("bl __wwalk");
  };
  const bad = i => { throw new opts.Err(`hàm nhập ${m.imports[i].name} chưa hỗ trợ`); };

  m.imports.forEach((im, i) => {
    const l = s => `.Lw${i}_${s}`;
    out.push(`f${i}:`, `    // nhập ${im.module}.${im.name}`);
    const legacy = ["args_get", "args_sizes_get", "environ_get", "environ_sizes_get", "clock_res_get", "clock_time_get", "random_get",
      "sched_yield", "proc_exit"].includes(im.name);
    if (legacy) { emitLegacy(im, i, P, Lb, MI); return; }
    prologue();
    switch (im.name) {
      case "fd_read": case "fd_write": case "fd_pread": case "fd_pwrite": {
        // (fd, iovs, số iovec, [offset,] nơi ghi số byte). Như Node: kiểm mảng iovec, ô kết quả, rồi từng vùng đệm.
        const pos = im.name === "fd_pread" || im.name === "fd_pwrite", wr = im.name.endsWith("write");
        const nk = pos ? 4 : 3;
        a32(20, 1); a32(21, 2);
        P("mov x0, x20"); P("lsl x1, x21, #3"); P("bl __wchk");
        chkArg(nk, 4);
        P("mov x0, x20"); P("mov x1, x21"); P("bl __wchkbufs");
        if (pos) { a64(9, 3); P("tbnz x9, #63, __wf28"); }          // offset > INT64_MAX: 28 trước khi tra fd
        const need = (wr ? R("write") : R("read")) + (pos ? R("seek") : 0);
        fdget(0, need, 0, 22);
        P("ldr w0, [x22]"); P("mov x1, x20"); P("mov x2, x21");
        P(`mov x3, #${pos ? (wr ? SYS.pwritev : SYS.preadv) : (wr ? SYS.writev : SYS.readv)}`);
        if (pos) a64(4, 3); else P("mov x4, #0");
        P("bl __wrw");
        a32(9, nk); P("add x9, x28, x9"); P("str w0, [x9]"); ok();
        break;
      }
      case "fd_close":
        fdget(0, 0, 0, 20);
        P("ldr w0, [x20]"); sysk(SYS.close);                             // lỗi đóng: giữ ô, trả lỗi (như uvwasi)
        P("strb wzr, [x20, #4]"); ok();
        break;
      case "fd_datasync": case "fd_sync":
        fdget(0, R(im.name === "fd_sync" ? "sync" : "datasync"), 0, 20);
        P("ldr w0, [x20]"); sysk(im.name === "fd_sync" ? SYS.fsync : SYS.fdatasync); ok();
        break;
      case "fd_fdstat_get":
        chkArg(1, 24);
        fdget(0, 0, 0, 20);
        P("ldr w0, [x20]"); P("mov x1, #3"); sysk(SYS.fcntl);            // F_GETFL
        // cờ Linux -> cờ WASI: APPEND 0x400 -> 1, DSYNC 0x1000 -> 2, NONBLOCK 0x800 -> 4, __O_SYNC 0x100000 -> SYNC|RSYNC (16|8)
        P("mov w9, #0");
        P("tst w0, #0x400"); P("orr w10, w9, #1"); P("csel w9, w10, w9, ne");
        P("tst w0, #0x1000"); P("orr w10, w9, #2"); P("csel w9, w10, w9, ne");
        P("tst w0, #0x800"); P("orr w10, w9, #4"); P("csel w9, w10, w9, ne");
        P("tst w0, #0x100000"); P("orr w10, w9, #24"); P("csel w9, w10, w9, ne");
        a32(10, 1); P("add x10, x28, x10");
        P("ldrb w11, [x20, #5]"); P("strb w11, [x10]"); P("strh w9, [x10, #2]");
        P("ldr x11, [x20, #8]"); P("str x11, [x10, #8]"); P("ldr x11, [x20, #16]"); P("str x11, [x10, #16]"); ok();
        break;
      case "fd_fdstat_set_flags":
        fdget(0, R("fdstat_set_flags"), 0, 20);
        a32(9, 1); P("mov w1, #0");                                     // cờ WASI u16; bit lạ bỏ qua như uvwasi
        P("tst w9, #1"); MI(10, O.APPEND); P("orr w10, w1, w10"); P("csel w1, w10, w1, ne");
        P("tst w9, #2"); MI(10, O.DSYNC); P("orr w10, w1, w10"); P("csel w1, w10, w1, ne");
        P("tst w9, #4"); MI(10, O.NONBLOCK); P("orr w10, w1, w10"); P("csel w1, w10, w1, ne");
        P("tst w9, #24"); MI(10, O.SYNC); P("orr w10, w1, w10"); P("csel w1, w10, w1, ne");
        P("mov w2, w1"); P("ldr w0, [x20]"); P("mov x1, #4"); sysk(SYS.fcntl); ok();    // F_SETFL
        break;
      case "fd_fdstat_set_rights":
        fdget(0, 0, 0, 20);
        a64(9, 1); P("ldr x10, [x20, #8]"); P("bics xzr, x9, x10"); P("b.ne __wf76");
        a64(11, 2); P("ldr x12, [x20, #16]"); P("bics xzr, x11, x12"); P("b.ne __wf76");
        P("str x9, [x20, #8]"); P("str x11, [x20, #16]"); ok();
        break;
      case "fd_filestat_get":
        chkArg(1, 64);
        fdget(0, R("fd_filestat_get"), 0, 20);
        P("ldr w0, [x20]"); A(1, "__wst"); sysk(SYS.fstat);
        a32(0, 1); P("bl __wfst"); ok();
        break;
      case "fd_filestat_set_size":
        fdget(0, R("fd_filestat_set_size"), 0, 20);
        P("ldr w0, [x20]"); a64(1, 1); sysk(SYS.ftruncate); ok();
        break;
      case "fd_filestat_set_times":
        a32(2, 3); P("bl __wfstf");                                     // cờ sai: 28 trước khi tra fd
        fdget(0, R("fd_filestat_set_times"), 0, 20);
        a64(0, 1); a64(1, 2); a32(2, 3); P("bl __wtimes");
        P("mov x2, x0"); P("ldr w0, [x20]"); P("mov x1, #0"); P("mov x3, #0"); sysk(SYS.utimensat); ok();
        break;
      case "fd_prestat_get":
        chkArg(1, 8);
        fdget(0, 0, 0, 20);
        P("ldrb w9, [x20, #6]"); P("cbz w9, __wf28");
        a32(10, 1); P("add x10, x28, x10"); P("strb wzr, [x10]"); P("ldr w11, [x20, #28]"); P("str w11, [x10, #4]"); ok();
        break;
      case "fd_prestat_dir_name":
        a32(20, 1); a32(21, 2); chk(20, "x21");
        fdget(0, 0, 0, 22);
        P("ldrb w9, [x22, #6]"); P("cbz w9, __wf8");
        P("ldr w11, [x22, #28]"); P("cmp x11, x21"); P("b.hi __wf42");
        P("ldr w12, [x22, #24]"); A(13, "__wpren"); P("add x13, x13, x12"); P("add x14, x28, x20");
        Lb(l("cp")); P(`cbz x11, ${l("ok")}`); P("ldrb w9, [x13], #1"); P("strb w9, [x14], #1"); P("sub x11, x11, #1"); P(`b ${l("cp")}`);
        Lb(l("ok")); ok();
        break;
      case "fd_seek":
        chkArg(3, 8);
        fdget(0, R("seek"), 0, 20);
        a32(2, 2); P("and w2, w2, #0xff"); P("cmp w2, #2"); P("b.hi __wf28");   // whence là u8 bên uvwasi
        P("ldr w0, [x20]"); a64(1, 1); sysk(SYS.lseek);
        a32(9, 3); P("add x9, x28, x9"); P("str x0, [x9]"); ok();
        break;
      case "fd_tell":
        chkArg(1, 8);
        fdget(0, R("tell"), 0, 20);
        P("ldr w0, [x20]"); P("mov x1, #0"); P("mov x2, #1"); sysk(SYS.lseek);
        a32(9, 1); P("add x9, x28, x9"); P("str x0, [x9]"); ok();
        break;
      case "fd_advise":
        a32(9, 3); P("and w9, w9, #0xff"); P("cmp w9, #5"); P("b.hi __wf28");   // advice là u8
        fdget(0, R("advise"), 0, 20);
        P("ldr w0, [x20]"); A(1, "__wst"); sysk(SYS.fstat);
        P("ldr w9, [x1, #16]"); P("and w9, w9, #0xf000"); P("cmp w9, #0x4000"); P("b.eq __wf8");   // thư mục: badf như uvwasi
        a32(3, 3); P("and w3, w3, #0xff");
        P("cmp w3, #1"); P("mov w9, #2"); P("csel w10, w9, w3, eq");      // WASI 1 sequential -> POSIX 2
        P("cmp w3, #2"); P("mov w9, #1"); P("csel w3, w9, w10, eq");      // WASI 2 random -> POSIX 1
        P("ldr w0, [x20]"); a64(1, 1); a64(2, 2); sysk(SYS.fadvise64); ok();
        break;
      case "fd_allocate":
        // Như Node (uvwasi dựng không có __POSIX__ nên không dùng posix_fallocate): fstat, nếu cỡ < offset + len
        // (cộng 64 bit không dấu, tràn thì quay vòng) thì ftruncate tới đó; không cấp phát khối trước.
        fdget(0, R("allocate"), 0, 20);
        P("ldr w0, [x20]"); A(1, "__wst"); sysk(SYS.fstat);
        a64(9, 1); a64(10, 2); P("add x1, x9, x10"); A(11, "__wst"); P("ldr x12, [x11, #48]");
        P("cmp x12, x1"); P(`b.hs ${l("ok")}`);
        P("ldr w0, [x20]"); sysk(SYS.ftruncate);
        Lb(l("ok")); ok();
        break;
      case "fd_renumber":
        a32(9, 0); a32(10, 1); P("cmp w9, w10"); P(`b.ne ${l("go")}`); ok();   // cùng số: 0 kể cả fd không có
        Lb(l("go"));
        fdget(0, 0, 0, 20); fdget(1, 0, 0, 21);
        P("ldr w0, [x21]"); sysk(SYS.close);
        P("ldp x9, x10, [x20]"); P("stp x9, x10, [x21]"); P("ldp x9, x10, [x20, #16]"); P("stp x9, x10, [x21, #16]");
        P("strb wzr, [x20, #4]"); ok();
        break;
      case "fd_readdir": {
        // (fd, buf, buf_len, cookie, nơi ghi bufused). Đọc lại từ đầu thư mục mỗi lần (như uvwasi), bỏ "." và "..",
        // bỏ cookie mục đầu; mỗi mục: tiêu đề 24 byte (d_next, d_ino, d_namlen, d_type) rồi tên, cắt khi hết chỗ.
        a32(20, 1); a32(21, 2); chk(20, "x21"); chkArg(4, 4);
        fdget(0, R("readdir"), 0, 22);
        P("ldr w0, [x22]"); P("mov x1, #0"); P("mov x2, #0"); sysk(SYS.lseek);
        P("str xzr, [sp, #96]"); P("str xzr, [sp, #104]");              // [sp+96] bufused, [sp+104] số thứ tự mục
        Lb(l("batch"));
        P("ldr w0, [x22]"); A(1, "__wdents"); P("mov x2, #8192"); sysk(SYS.getdents64);
        P(`cbz x0, ${l("end")}`); P("mov x23, x0"); P("mov x24, #0");
        Lb(l("ent"));
        P("cmp x24, x23"); P(`b.hs ${l("batch")}`);
        A(9, "__wdents"); P("add x9, x9, x24"); P("ldrh w10, [x9, #16]"); P("add x24, x24, x10");
        P("ldrb w10, [x9, #19]"); P("cmp w10, #46"); P(`b.ne ${l("real")}`);
        P("ldrb w10, [x9, #20]"); P(`cbz w10, ${l("ent")}`); P("cmp w10, #46"); P(`b.ne ${l("real")}`);
        P("ldrb w10, [x9, #21]"); P(`cbz w10, ${l("ent")}`);
        Lb(l("real"));
        P("ldr x10, [sp, #104]"); P("add x10, x10, #1"); P("str x10, [sp, #104]");
        a64(11, 3); P("cmp x10, x11"); P(`b.ls ${l("ent")}`);           // mục thứ <= cookie: bỏ
        P("ldr x12, [sp, #96]"); P("add x13, x12, #24"); P("cmp x13, x21"); P(`b.hi ${l("full")}`);
        P("add x14, x28, x20"); P("add x14, x14, x12");                 // nơi ghi tiêu đề
        P("str x10, [x14]"); P("ldr x15, [x9]"); P("str x15, [x14, #8]");
        P("ldrb w15, [x9, #18]"); P("bl __wdtype"); P("strb w15, [x14, #20]");
        P("add x16, x9, #19"); P("mov x17, #0");
        Lb(l("len")); P("ldrb w15, [x16, x17]"); P(`cbz w15, ${l("lend")}`); P("add x17, x17, #1"); P(`b ${l("len")}`);
        Lb(l("lend")); P("str w17, [x14, #16]");
        P("sub x15, x21, x13"); P("cmp x17, x15"); P("csel x17, x17, x15, lo");   // phần tên vừa chỗ còn lại
        P("add x14, x14, #24"); P("add x12, x13, x17");
        Lb(l("nm")); P(`cbz x17, ${l("nmd")}`); P("ldrb w15, [x16], #1"); P("strb w15, [x14], #1"); P("sub x17, x17, #1"); P(`b ${l("nm")}`);
        Lb(l("nmd")); P("str x12, [sp, #96]"); P("cmp x12, x21"); P(`b.hs ${l("end")}`); P(`b ${l("ent")}`);
        Lb(l("full")); P("str x21, [sp, #96]");
        Lb(l("end")); a32(9, 4); P("add x9, x28, x9"); P("ldr x10, [sp, #96]"); P("str w10, [x9]"); ok();
        break;
      }
      case "path_create_directory": case "path_remove_directory": case "path_unlink_file": {
        a32(20, 1); a32(21, 2); chk(20, "x21");
        const right = { path_create_directory: "path_create_directory", path_remove_directory: "remove_directory", path_unlink_file: "unlink_file" }[im.name];
        fdget(0, R(right), 0, 22);
        walk(1, 2, 0, "__wn0", 22);
        P("ldr w0, [x22]"); A(1, "__wn0");
        if (im.name === "path_create_directory") { P("mov x2, #0777"); sysk(SYS.mkdirat); }
        else { P(`mov x2, #${im.name === "path_remove_directory" ? 0x200 : 0}`); sysk(SYS.unlinkat); }
        ok();
        break;
      }
      case "path_filestat_get":
        a32(20, 2); a32(21, 3); chk(20, "x21"); chkArg(4, 64);
        fdget(0, R("path_filestat_get"), 0, 22);
        walk(2, 3, () => { a32(2, 1); P("and x2, x2, #1"); P("orr x2, x2, #2"); }, "__wn0", 22);
        P("ldr w0, [x22]"); A(1, "__wn0"); A(2, "__wst"); P("mov x3, #0x100"); sysk(SYS.fstatat);
        a32(0, 4); P("bl __wfst"); ok();
        break;
      case "path_filestat_set_times":
        a32(20, 2); a32(21, 3); chk(20, "x21");
        fdget(0, R("path_filestat_set_times"), 0, 22);
        a32(2, 6); P("bl __wfstf");                                     // uvwasi: tra fd trước, rồi mới kiểm cờ
        walk(2, 3, () => { a32(2, 1); P("and x2, x2, #1"); P("orr x2, x2, #2"); }, "__wn0", 22);
        // Linux bỏ qua tra đường khi cả hai mốc là OMIT, uvwasi thì stat trước: stat để báo lỗi đường giống Node.
        P("ldr w0, [x22]"); A(1, "__wn0"); A(2, "__wst"); P("mov x3, #0x100"); sysk(SYS.fstatat);
        a64(0, 4); a64(1, 5); a32(2, 6); P("bl __wtimes");
        P("mov x2, x0"); P("ldr w0, [x22]"); A(1, "__wn0"); P("mov x3, #0x100"); sysk(SYS.utimensat); ok();
        break;
      case "path_link": case "path_rename": {
        // link: (fd cũ, cờ, đường cũ, độ dài, fd mới, đường mới, độ dài); rename: (fd cũ, đường cũ, độ dài, fd mới, đường mới, độ dài)
        const lk = im.name === "path_link", o = lk ? 1 : 0;
        a32(20, 1 + o); a32(21, 2 + o); chk(20, "x21");
        a32(20, 4 + o); a32(21, 5 + o); chk(20, "x21");
        const src = R(lk ? "link_source" : "rename_source"), dst = R(lk ? "link_target" : "rename_target");
        a32(9, 0); a32(10, 3 + o); P("cmp w9, w10"); P(`b.ne ${l("two")}`);
        fdget(0, src | dst, 0, 22); P("mov x23, x22"); P(`b ${l("got")}`);
        Lb(l("two")); fdget(0, src, 0, 22); fdget(3 + o, dst, 0, 23);
        Lb(l("got"));
        walk(1 + o, 2 + o, lk ? () => { a32(2, 1); P("and x2, x2, #1"); P("orr x2, x2, #2"); } : 0, "__wn0", 22);
        walk(4 + o, 5 + o, 0, "__wn1", 23);
        P("ldr w0, [x22]"); A(1, "__wn0"); P("ldr w2, [x23]"); A(3, "__wn1"); P("mov x4, #0");
        sysk(lk ? SYS.linkat : SYS.renameat2); ok();
        break;
      }
      case "path_readlink":
        // (fd, đường, độ dài, buf, buf_len, nơi ghi bufused). Như uvwasi: đích dài >= buf_len thì 42; chép rồi đặt byte 0 sau.
        a32(20, 1); a32(21, 2); chk(20, "x21");
        a32(20, 3); a32(21, 4); chk(20, "x21"); chkArg(5, 4);
        fdget(0, R("readlink"), 0, 22);
        walk(1, 2, 2, "__wn0", 22);
        P("ldr w0, [x22]"); A(1, "__wn0"); A(2, "__wl"); P("mov x3, #4096"); sysk(SYS.readlinkat);
        a32(21, 4); P("cmp x0, x21"); P("b.hs __wf42");
        a32(9, 3); P("add x9, x28, x9"); A(10, "__wl"); P("mov x11, #0");
        Lb(l("cp")); P("cmp x11, x0"); P(`b.hs ${l("cpd")}`); P("ldrb w12, [x10, x11]"); P("strb w12, [x9, x11]"); P("add x11, x11, #1"); P(`b ${l("cp")}`);
        Lb(l("cpd")); P("strb wzr, [x9, x11]");
        a32(9, 5); P("add x9, x28, x9"); P("str w0, [x9]"); ok();
        break;
      case "path_symlink":
        // (đích, độ dài đích, fd, đường mới, độ dài). Đích bắt đầu "/" thì 63 (perm); đích chuẩn hoá vượt ra ngoài thì 76.
        a32(20, 0); a32(21, 1); chk(20, "x21");
        a32(20, 3); a32(21, 4); chk(20, "x21");
        fdget(2, R("symlink"), 0, 22);
        a32(20, 0); a32(21, 1);
        P(`cbz x21, ${l("lex")}`); P("ldrb w9, [x28, x20]"); P("cmp w9, #47"); P("b.eq __wf63");
        Lb(l("lex")); P("mov x0, x20"); P("mov x1, x21"); P("bl __wprep");
        A(9, "__wn0"); P("add x10, x28, x20"); P("mov x11, #0");          // chép văn bản đích tới byte 0 đầu tiên
        Lb(l("cp")); P("cmp x11, x21"); P(`b.hs ${l("cpd")}`); P("ldrb w12, [x10, x11]"); P(`cbz w12, ${l("cpd")}`);
        P("strb w12, [x9, x11]"); P("add x11, x11, #1"); P(`b ${l("cp")}`);
        Lb(l("cpd")); P("strb wzr, [x9, x11]");
        walk(3, 4, 0, "__wn1", 22);
        A(0, "__wn0"); P("ldr w1, [x22]"); A(2, "__wn1"); sysk(SYS.symlinkat); ok();
        break;
      case "path_open": {
        // (fd thư mục, cờ tra, đường, độ dài, oflags, quyền gốc, quyền kế thừa, fdflags, nơi ghi fd). Theo uvwasi_path_open.
        a32(20, 2); a32(21, 3); chk(20, "x21"); chkArg(8, 4);
        a64(20, 5); a64(21, 6); a32(22, 4); P("and w22, w22, #0xffff"); a32(23, 7); P("and w23, w23, #0xffff");
        MI(9, R("read", "readdir")); P("tst x20, x9"); P("cset x10, ne");                 // x10 = đọc
        MI(9, R("datasync", "write", "allocate", "fd_filestat_set_size")); P("tst x20, x9"); P("cset x11, ne");   // x11 = ghi
        P("mov x24, #0"); P("cbz x11, 1f"); P("mov x24, #1"); P("cbz x10, 1f"); P("mov x24, #2"); out.push("1:");
        MI(12, R("path_open")); P("orr x13, x20, x21");                // x12 cần ở gốc, x13 cần ở kế thừa
        const flag = (reg, bit, oflag, nb, ni) => {
          P(`tst w${reg}, #${bit}`); P("b.eq 1f"); MI(9, oflag); P("orr x24, x24, x9");
          if (nb) { MI(9, nb); P("orr x12, x12, x9"); } if (ni) { MI(9, ni); P("orr x13, x13, x9"); } out.push("1:");
        };
        flag(22, 1, O.CREAT, R("path_create_file")); flag(22, 2, O.DIRECTORY); flag(22, 4, O.EXCL);
        flag(22, 8, O.TRUNC, R("path_filestat_set_size"));
        flag(23, 1, O.APPEND); flag(23, 2, O.DSYNC, 0, R("datasync")); flag(23, 4, O.NONBLOCK);
        flag(23, 8, O.SYNC, 0, R("sync")); flag(23, 16, O.SYNC, 0, R("sync"));
        P("cbz x11, 1f"); MI(9, O.APPEND | O.TRUNC); P("tst x24, x9"); P("b.ne 1f"); MI(9, R("seek")); P("orr x13, x13, x9"); out.push("1:");
        P("str x24, [sp, #96]");
        a32(0, 0); P("mov x1, x12"); P("mov x2, x13"); P("bl __wfd"); P("mov x22, x0");
        walk(2, 3, () => { a32(2, 1); P("and x2, x2, #1"); P("orr x2, x2, #2"); }, "__wn0", 22);
        P("ldr w0, [x22]"); A(1, "__wn0"); P("ldr x2, [sp, #96]"); MI(9, O.NOFOLLOW | O.CLOEXEC); P("orr x2, x2, x9"); P("mov x3, #0666");
        sysk(SYS.openat); P("str x0, [sp, #64]"); P("mov x23, x0");     // fd mới nằm ở ô tự đóng tới khi vào bảng
        P("bl __wftype"); P("mov x24, x0");
        P("cmp x24, #3"); P(`b.eq ${l("isdir")}`);
        a32(9, 4); P("tst w9, #2"); P("b.ne __wf54");                   // O_DIRECTORY mà không phải thư mục
        A(9, "__wn0"); P("mov x10, #0");
        Lb(l("sl")); P("ldrb w11, [x9, x10]"); P(`cbz w11, ${l("sle")}`); P("add x10, x10, #1"); P(`b ${l("sl")}`);
        Lb(l("sle")); P("sub x10, x10, #1"); P("ldrb w11, [x9, x10]"); P("cmp w11, #47"); P("b.eq __wf54");
        Lb(l("isdir"));
        P("mov x0, x24"); P("mov x1, x23"); P("ldr x2, [sp, #96]"); P("and x2, x2, #3"); P("bl __wrights");
        P("cbnz x2, __wf28");
        a64(9, 5); P("and x20, x0, x9"); a64(9, 6); P("and x21, x1, x9");
        P("bl __wfdnew");                                               // x0 = số fd, x1 = ô
        P("str w23, [x1]"); P("mov w9, #1"); P("strb w9, [x1, #4]"); P("strb w24, [x1, #5]"); P("strb wzr, [x1, #6]");
        P("stp x20, x21, [x1, #8]"); P("str xzr, [x1, #24]");
        P("mov x9, #-1"); P("str x9, [sp, #64]");                       // fd đã thuộc bảng: thôi tự đóng
        a32(9, 8); P("add x9, x28, x9"); P("str w0, [x9]"); ok();
        break;
      }
      case "poll_oneoff":
        emitPoll(i, P, Lb, A, MI, a32, chk, chkArg, l, sysk, ok);
        break;
      case "proc_raise":
        a32(9, 0); P("and w9, w9, #0xff");                               // signal là u8 bên uvwasi
        P("cmp w9, #30"); P("b.hi __wf52");
        A(10, "__wsig"); P("ldrb w20, [x10, x9]"); P("cbz w20, __wf52");
        sysk(SYS.getpid); P("mov x1, x20"); sysk(SYS.kill); ok();
        break;
      case "sock_accept":
        a32(9, 1); P("and w9, w9, #0xffff"); P("mov w10, #0xfffb"); P("tst w9, w10"); P("b.ne __wf58");
        fdget(0, RIGHTS.SOCKET_BASE, 0, 20);
        chkArg(2, 4);                                                   // Node không kiểm ô này (ghi thẳng); ở đây kiểm sau cờ và fd như thứ tự Node, trước accept4
        P("ldr w0, [x20]"); P("mov x1, #0"); P("mov x2, #0"); MI(3, 0x80000);
        a32(9, 1); P("tst w9, #4"); P("b.eq 1f"); P("orr x3, x3, #0x800"); out.push("1:");
        sysk(SYS.accept4); P("str x0, [sp, #64]"); P("mov x23, x0");
        P("bl __wftype"); P("mov x24, x0");
        P("bl __wfdnew");
        P("str w23, [x1]"); P("mov w9, #1"); P("strb w9, [x1, #4]"); P("strb w24, [x1, #5]"); P("strb wzr, [x1, #6]");
        MI(9, RIGHTS.SOCKET_BASE); MI(10, RIGHTS.ALL); P("stp x9, x10, [x1, #8]"); P("str xzr, [x1, #24]");
        P("mov x9, #-1"); P("str x9, [sp, #64]");
        a32(9, 2); P("add x9, x28, x9"); P("str w0, [x9]"); ok();
        break;
      case "sock_recv": case "sock_send": {
        // recv: (fd, iovs, số, ri_flags, nơi ghi số byte, nơi ghi ro_flags); send: (fd, iovs, số, si_flags, nơi ghi số byte)
        const rv = im.name === "sock_recv";
        a32(20, 1); a32(21, 2);
        P("mov x0, x20"); P("lsl x1, x21, #3"); P("bl __wchk");
        chkArg(4, 4); if (rv) chkArg(5, 4);
        P("mov x0, x20"); P("mov x1, x21"); P("bl __wchkbufs");
        P("cbz x21, __wf28");                                           // 0 iovec: con trỏ rỗng bên uvwasi -> 28
        a32(9, 3); P("and w9, w9, #0xffff"); P(`cbnz w9, ${rv ? "__wf58" : "__wf28"}`);
        fdget(0, RIGHTS.SOCKET_BASE, 0, 22);
        // msghdr ở __wmsg: name 0, namelen 0, iov, iovlen (tối đa 1024), control 0, controllen 0, flags 0
        A(9, "__iov"); P("mov x10, #0"); P("mov x11, #1024"); P("cmp x21, x11"); P("csel x21, x21, x11, lo");
        Lb(l("fill")); P("cmp x10, x21"); P(`b.hs ${l("go")}`);
        P("add x12, x28, x20"); P("add x12, x12, x10, lsl #3"); P("ldp w13, w14, [x12]");
        P("add x13, x28, x13"); P("add x12, x9, x10, lsl #4"); P("stp x13, x14, [x12]"); P("add x10, x10, #1"); P(`b ${l("fill")}`);
        Lb(l("go")); A(1, "__wmsg"); P("stp xzr, xzr, [x1]"); P("stp x9, x21, [x1, #16]"); P("stp xzr, xzr, [x1, #32]"); P("str xzr, [x1, #48]");
        P("ldr w0, [x22]"); P(`mov x2, #${rv ? 0 : 0x4000}`); sysk(rv ? SYS.recvmsg : SYS.sendmsg);
        a32(9, 4); P("add x9, x28, x9"); P("str w0, [x9]");
        if (rv) { A(1, "__wmsg"); P("ldr w10, [x1, #48]"); P("ubfx w10, w10, #5, #1"); a32(9, 5); P("add x9, x28, x9"); P("strh w10, [x9]"); }   // MSG_TRUNC -> 1
        ok();
        break;
      }
      case "sock_shutdown":
        a32(9, 1); P("and w9, w9, #0xff"); P("mov w10, #0xfd"); P("tst w9, w10"); P("b.ne __wf58");   // chỉ SHUT_WR (2); 1 (RD) như Node: 58
        fdget(0, RIGHTS.SOCKET_BASE, 0, 20);
        a32(9, 1); P("tst w9, #2"); P(`b.eq ${l("ok")}`);
        P("ldr w0, [x20]"); P("mov x1, #1"); sysk(SYS.shutdown);
        Lb(l("ok")); ok();
        break;
      default: bad(i);
    }
  });
  emitHelpers(P, Lb, A, MI, sysk, dirs);
}

// Các hàm cũ (bản 0.8.0) giữ nguyên cách gọi: x5 = ô tham số, chỉ dùng x0..x17, không gọi bl.
function emitLegacy(im, i, P, Lb, MI) {
  const l = s => `.Lw${i}_${s}`;
  const out = { push: s => P(s) };
  const ret = v => { P(`mov w9, #${v}`); P("str x9, [x5]"); P("ret"); };
  const inMem = (a, lenOp) => { P(`cmp x${a}, x27`); P(`b.hs ${l("oob")}`); P(`add x7, x${a}, ${lenOp}`); P("cmp x7, x27"); P(`b.hi ${l("oob")}`); };
  const strList = env => {
    P("adrp x12, __sp0"); P("ldr x12, [x12, :lo12:__sp0]"); P("add x14, x12, #8");
    if (env) { out.push(l("skip") + ":"); P("ldr x15, [x14], #8"); P(`cbnz x15, ${l("skip")}`); }
    P("mov x13, #0"); P("mov x6, #0");
    out.push(l("cnt") + ":"); P("ldr x15, [x14, x13, lsl #3]"); P(`cbz x15, ${l("cntd")}`);
    out.push(l("len") + ":"); P("ldrb w17, [x15], #1"); P("add x6, x6, #1"); P(`cbnz w17, ${l("len")}`);
    P("add x13, x13, #1"); P(`b ${l("cnt")}`);
    out.push(l("cntd") + ":");
  };
  P("mov x5, x0");
  switch (im.name) {
    case "args_sizes_get": case "environ_sizes_get":
      P("ldr w10, [x5]"); P("ldr w11, [x5, #8]"); inMem(10, "#4"); inMem(11, "#4");
      strList(im.name[0] === "e");
      P("add x7, x28, x10"); P("str w13, [x7]"); P("add x7, x28, x11"); P("str w6, [x7]"); ret(0);
      break;
    case "args_get": case "environ_get":
      P("ldr w10, [x5]"); P("ldr w11, [x5, #8]");
      strList(im.name[0] === "e");
      inMem(10, "x13, lsl #2"); inMem(11, "x6");
      P("mov x13, #0"); P("mov x16, x11");
      out.push(l("cp") + ":"); P("ldr x15, [x14, x13, lsl #3]"); P(`cbz x15, ${l("ok")}`);
      P("add x7, x28, x10"); P("add x7, x7, x13, lsl #2"); P("str w16, [x7]"); P("add x7, x28, x16");
      out.push(l("cpb") + ":"); P("ldrb w17, [x15], #1"); P("strb w17, [x7], #1"); P("add x16, x16, #1"); P(`cbnz w17, ${l("cpb")}`);
      P("add x13, x13, #1"); P(`b ${l("cp")}`);
      out.push(l("ok") + ":"); ret(0);
      break;
    case "clock_time_get": case "clock_res_get": {
      const po = im.name === "clock_time_get" ? 16 : 8;
      P("ldr w9, [x5]"); P(`ldr w12, [x5, #${po}]`); inMem(12, "#8");
      P("cmp x9, #3"); P(`b.hi ${l("inval")}`);
      P("mov x0, x9"); P("adrp x1, __ts"); P("add x1, x1, :lo12:__ts"); P(`mov x8, #${im.name === "clock_time_get" ? 113 : 114}`); P("svc #0");
      P(`tbnz x0, #63, ${l("err")}`);
      P("ldp x9, x10, [x1]"); MI(11, 1000000000); P("madd x9, x9, x11, x10");
      P("add x7, x28, x12"); P("str x9, [x7]"); ret(0);
      out.push(l("inval") + ":"); ret(28);
      break;
    }
    case "random_get":
      P("ldr w10, [x5]"); P("ldr w11, [x5, #8]"); inMem(10, "x11");
      P("add x12, x28, x10");
      out.push(l("rnd") + ":"); P(`cbz x11, ${l("ok")}`);
      P("mov x0, x12"); P("mov x1, x11"); P("mov x2, #0"); P("mov x8, #278"); P("svc #0");
      P("cmn x0, #4"); P(`b.eq ${l("rnd")}`); P(`tbnz x0, #63, ${l("err")}`);
      P("add x12, x12, x0"); P("sub x11, x11, x0"); P(`b ${l("rnd")}`);
      out.push(l("ok") + ":"); ret(0);
      break;
    case "sched_yield": P("mov x8, #124"); P("svc #0"); ret(0); break;
    case "proc_exit": P("ldr w0, [x5]"); P("mov x8, #94"); P("svc #0"); break;
  }
  if (im.name !== "proc_exit" && im.name !== "sched_yield") {
    out.push(l("oob") + ":"); ret(61);
    if (!im.name.startsWith("args") && !im.name.startsWith("environ")) {
      out.push(l("err") + ":");
      P("neg x9, x0"); P(`cmp x9, #${ERRMAP.length - 1}`); P(`b.hi ${l("io")}`);
      P("adrp x10, __errmap"); P("add x10, x10, :lo12:__errmap"); P("ldrb w9, [x10, x9]"); P("str x9, [x5]"); P("ret");
      out.push(l("io") + ":"); ret(29);
    }
  }
}

// poll_oneoff(in, out, n, nơi ghi nevents). Theo đặc tả, dùng ppoll; kiểm như Node (n = 0 -> 28, loại lạ -> 28,
// fd sai -> sự kiện lỗi 8, thiếu quyền -> trả 76). Đồng hồ: id > 3 -> 28; ABSTIME đổi ra khoảng chờ theo chính đồng hồ đó.
// Ghi đủ n ô sự kiện như Node (ô thừa: userdata 0, error 0, type 0).
function emitPoll(i, P, Lb, A, MI, a32, chk, chkArg, l, sysk, ok) {
  a32(20, 0); a32(21, 1); a32(22, 2);
  P("mov x0, x20"); P("mov x9, #48"); P("mul x1, x22, x9"); P("bl __wchk");
  P("mov x0, x21"); P("lsl x1, x22, #5"); P("bl __wchk");
  chkArg(3, 4);
  P("cbz x22, __wf28");
  // lượt 1: x23 = số fd, [sp+96] = có đồng hồ, [sp+104] = khoảng chờ nhỏ nhất (ns), [sp+112] = userdata của nó,
  // [sp+120] = có fd sai
  P("mov x23, #0"); P("stp xzr, xzr, [sp, #96]"); P("stp xzr, xzr, [sp, #112]"); P("mov x24, #0");
  Lb(l("p1")); P("cmp x24, x22"); P(`b.hs ${l("p1d")}`);
  P("mov x9, #48"); P("madd x9, x24, x9, x20"); P("add x9, x28, x9");    // x9 = ô đăng ký
  P("ldrb w10, [x9, #8]");
  P(`cbz w10, ${l("clk")}`); P("cmp w10, #2"); P("b.hi __wf28");
  // fd: quyền POLL_FD_READWRITE + READ (loại 1) hoặc WRITE (loại 2)
  MI(11, 2 ** RB.poll + 2 ** RB.read); MI(12, 2 ** RB.poll + 2 ** RB.write); P("cmp w10, #1"); P("csel x1, x11, x12, eq");
  MI(13, NPOLL); P("cmp x23, x13"); P("b.hs __wf48");
  P("ldr w0, [x9, #16]"); P("mov x2, #0"); P("bl __wfdsoft");
  P("mov x9, #48"); P("madd x9, x24, x9, x20"); P("add x9, x28, x9");
  A(11, "__wpfd"); P("add x11, x11, x23, lsl #3");
  P(`cbnz x0, ${l("fdok")}`);
  P("cmp w1, #8"); P("b.ne __wfail1");                                  // thiếu quyền (76): trả luôn
  P("mov w12, #-1"); P("str w12, [x11]"); P("str wzr, [x11, #4]"); P("mov x12, #1"); P("str x12, [sp, #120]"); P(`b ${l("fdn")}`);
  Lb(l("fdok")); P("ldr w12, [x0]"); P("str w12, [x11]");
  P("ldrb w10, [x9, #8]"); P("cmp w10, #1"); P("mov w12, #1"); P("mov w13, #4"); P("csel w12, w12, w13, eq"); P("str w12, [x11, #4]");   // POLLIN / POLLOUT
  Lb(l("fdn")); P("add x23, x23, #1"); P(`b ${l("p1n")}`);
  Lb(l("clk"));
  P("ldr w0, [x9, #16]"); P("cmp w0, #3"); P("b.hi __wf28");
  P("ldr x14, [x9, #24]"); P("ldrh w10, [x9, #40]"); P(`tbz w10, #0, ${l("rel")}`);
  A(1, "__ts"); P("mov x8, #113"); P("svc #0"); P("cmn x0, #4095"); P("b.hs __werr");
  P("ldp x10, x11, [x1]"); MI(12, 1000000000); P("madd x10, x10, x12, x11");
  P("subs x14, x14, x10"); P("csel x14, xzr, x14, lo");                  // hạn đã qua: chờ 0
  Lb(l("rel"));
  P("ldr x10, [sp, #96]"); P(`cbz x10, ${l("take")}`); P("ldr x11, [sp, #104]"); P("cmp x14, x11"); P(`b.hs ${l("p1n")}`);
  Lb(l("take")); P("mov x10, #1"); P("str x10, [sp, #96]"); P("str x14, [sp, #104]"); P("ldr x11, [x9]"); P("str x11, [sp, #112]");
  Lb(l("p1n")); P("add x24, x24, #1"); P(`b ${l("p1")}`);
  Lb(l("p1d"));
  // chờ: có fd sai -> 0; có đồng hồ -> khoảng nhỏ nhất; không có -> chờ mãi
  A(2, "__wts"); P("ldr x10, [sp, #120]"); P(`cbnz x10, ${l("zero")}`);
  P("ldr x10, [sp, #96]"); P(`cbz x10, ${l("inf")}`);
  P("ldr x10, [sp, #104]"); MI(12, 1000000000); P("udiv x11, x10, x12"); P("msub x13, x11, x12, x10"); P("stp x11, x13, [x2]"); P(`b ${l("wait")}`);
  Lb(l("zero")); P("stp xzr, xzr, [x2]"); P(`b ${l("wait")}`);
  Lb(l("inf")); P("mov x2, #0");
  Lb(l("wait")); A(0, "__wpfd"); P("mov x1, x23"); P("mov x3, #0"); P("mov x4, #8"); sysk(73);
  P("mov x24, x0");                                                     // số fd sẵn sàng
  // lượt 2: ghi sự kiện fd theo thứ tự đăng ký
  P("mov x10, #0"); P("mov x11, #0"); P("mov x12, #0");                 // x10 = ô đăng ký, x11 = ô pollfd, x12 = số sự kiện
  Lb(l("p2")); P("cmp x10, x22"); P(`b.hs ${l("p2d")}`);
  P("mov x9, #48"); P("madd x9, x10, x9, x20"); P("add x9, x28, x9"); P("ldrb w13, [x9, #8]"); P(`cbz w13, ${l("p2n")}`);
  A(14, "__wpfd"); P("add x14, x14, x11, lsl #3"); P("add x11, x11, #1");
  P("ldrh w15, [x14, #4]"); P("ldrh w16, [x14, #6]"); P("mov w17, #0"); P("mov w7, #0");   // w17 = error, w7 = cờ
  P(`cbnz w15, ${l("valid")}`); P("mov w17, #8"); P(`b ${l("emit")}`);
  Lb(l("valid"));
  P(`tbz w16, #5, ${l("nv")}`); P("mov w17, #8"); P(`b ${l("emit")}`);              // POLLNVAL
  Lb(l("nv")); P(`tbz w16, #3, ${l("ne")}`); P("mov w17, #29"); P(`b ${l("emit")}`); // POLLERR
  Lb(l("ne")); P(`tbz w16, #4, ${l("nh")}`); P("mov w7, #1"); P(`b ${l("emit")}`);   // POLLHUP -> FD_READWRITE_HANGUP
  Lb(l("nh")); P(`tbnz w16, #0, ${l("emit")}`); P(`tbz w16, #2, ${l("p2n")}`);                              // POLLIN | POLLOUT
  Lb(l("emit"));
  P("add x15, x28, x21"); P("add x15, x15, x12, lsl #5");
  P("ldr x16, [x9]"); P("str x16, [x15]"); P("strh w17, [x15, #8]"); P("strb w13, [x15, #10]"); P("str xzr, [x15, #16]"); P("strh w7, [x15, #24]");
  P("add x12, x12, #1");
  Lb(l("p2n")); P("add x10, x10, #1"); P(`b ${l("p2")}`);
  Lb(l("p2d"));
  P(`cbnz x12, ${l("fill")}`); P(`cbnz x24, ${l("fill")}`); P("ldr x10, [sp, #96]"); P(`cbz x10, ${l("fill")}`);
  P("add x15, x28, x21"); P("ldr x16, [sp, #112]"); P("str x16, [x15]"); P("strh wzr, [x15, #8]"); P("strb wzr, [x15, #10]"); P("mov x12, #1");
  Lb(l("fill")); P("mov x10, x12");
  Lb(l("z")); P("cmp x10, x22"); P(`b.hs ${l("zd")}`);
  P("add x15, x28, x21"); P("add x15, x15, x10, lsl #5"); P("str xzr, [x15]"); P("strh wzr, [x15, #8]"); P("strb wzr, [x15, #10]");
  P("add x10, x10, #1"); P(`b ${l("z")}`);
  Lb(l("zd")); a32(9, 3); P("add x9, x28, x9"); P("str w12, [x9]"); ok();
}

function emitHelpers(P, Lb, A, MI, sysk, dirs) {
  // __wenter: ghi sp khung vào __wfp, đặt 3 ô fd tạm = -1, cất x19
  Lb("__wenter");
  P("mov x9, sp"); A(10, "__wfp"); P("str x9, [x10]"); P("mov x9, #-1"); P("stp x9, x9, [sp, #64]"); P("str x9, [sp, #80]"); P("str x19, [sp, #88]"); P("ret");
  Lb("__werr");                                                       // x0 = -errno Linux
  P("neg x9, x0"); P(`cmp x9, #${ERRMAP.length - 1}`); P("b.hi 1f"); A(10, "__errmap"); P("ldrb w0, [x10, x9]"); P("b __wfail");
  P("1:"); P("mov w0, #29");
  Lb("__wfail");
  A(9, "__wfp"); P("ldr x9, [x9]"); P("mov sp, x9");
  Lb("__wret");                                                       // w0 = errno WASI, sp = khung hàm nhập
  P("mov w20, w0");
  for (const o of [64, 72, 80]) { P(`ldr x0, [sp, #${o}]`); P("tbnz x0, #63, 1f"); P("mov x8, #57"); P("svc #0"); P("1:"); }
  P("ldr x19, [sp, #88]"); P("str x20, [x19]");
  P("ldp x19, x20, [sp, #16]"); P("ldp x21, x22, [sp, #32]"); P("ldp x23, x24, [sp, #48]"); P("ldp x29, x30, [sp], #128"); P("ret");
  Lb("__wfail1"); P("mov w0, w1"); P("b __wfail");
  for (const e of [8, 28, 32, 37, 42, 44, 48, 52, 54, 58, 63, 76]) { Lb(`__wf${e}`); P(`mov w0, #${e}`); P("b __wfail"); }
  Lb("__woob"); P("mov w0, #61"); P("b __wfail");
  // __wchk(x0 địa chỉ, x1 độ dài): như uvwasi_serdes_check_bounds: địa chỉ < cỡ và độ dài <= cỡ - địa chỉ
  Lb("__wchk"); P("cmp x0, x27"); P("b.hs __woob"); P("sub x9, x27, x0"); P("cmp x1, x9"); P("b.hi __woob"); P("ret");
  // __wchkbufs(x0 mảng iovec, x1 số): từng vùng đệm
  Lb("__wchkbufs"); P("mov x9, #0");
  P("1:"); P("cmp x9, x1"); P("b.hs 2f"); P("add x10, x28, x0"); P("add x10, x10, x9, lsl #3"); P("ldp w11, w12, [x10]");
  P("cmp x11, x27"); P("b.hs __woob"); P("sub x13, x27, x11"); P("cmp x12, x13"); P("b.hi __woob"); P("add x9, x9, #1"); P("b 1b");
  P("2:"); P("ret");
  // __wfd(x0 fd, x1 quyền gốc cần, x2 quyền kế thừa cần) -> x0 = ô; __wfdsoft: x0 = 0 và w1 = errno khi lỗi
  for (const soft of [false, true]) {
    Lb(soft ? "__wfdsoft" : "__wfd");
    const e8 = soft ? "3f" : "__wf8", e76 = soft ? "4f" : "__wf76";
    P(`cmp x0, #${NFD}`); P(`b.hs ${e8}`); A(9, "__fdt"); P("add x0, x9, x0, lsl #5"); P("ldrb w9, [x0, #4]"); P(`cbz w9, ${e8}`);
    P("ldr x9, [x0, #8]"); P("bics xzr, x1, x9"); P(`b.ne ${e76}`); P("ldr x9, [x0, #16]"); P("bics xzr, x2, x9"); P(`b.ne ${e76}`); P("ret");
    if (soft) { P("3:"); P("mov x0, #0"); P("mov w1, #8"); P("ret"); P("4:"); P("mov x0, #0"); P("mov w1, #76"); P("ret"); }
  }
  // __wfdnew -> x0 = ô trống nhỏ nhất, x1 = địa chỉ ô; hết thì 33 (mfile)
  Lb("__wfdnew"); A(9, "__fdt"); P("mov x0, #0");
  P("1:"); P(`cmp x0, #${NFD}`); P("b.hs 2f"); P("add x1, x9, x0, lsl #5"); P("ldrb w10, [x1, #4]"); P("cbz w10, 3f"); P("add x0, x0, #1"); P("b 1b");
  P("2:"); P("mov w0, #33"); P("b __wfail");
  P("3:"); P("ret");
  // __wmode: w15 = st_mode -> w15 = loại tệp WASI (uvwasi__stat_to_filetype)
  // chỉ dùng x15, x16 (bảng __wmt theo 4 bit loại của st_mode)
  Lb("__wmode");
  P("ubfx w15, w15, #12, #4"); A(16, "__wmt"); P("ldrb w15, [x16, x15]"); P("ret");
  // __wdtype: w15 = d_type Linux -> w15 = loại WASI như libuv/uvwasi (FIFO và lạ -> 0)
  // chỉ dùng x15, x16 (bảng __wdtt, d_type <= 15)
  Lb("__wdtype");
  P("and w15, w15, #15"); A(16, "__wdtt"); P("ldrb w15, [x16, x15]"); P("ret");
  // __wftype(x0 fd Linux) -> x0 = loại WASI (như uvwasi__get_filetype_by_fd: ổ cắm UDP là DGRAM 5)
  Lb("__wftype");
  P("mov x10, x0"); P("mov x17, x30"); A(1, "__wst"); P("mov x8, #80"); P("svc #0"); P("cmn x0, #4095"); P("b.hs __werr");
  P("ldr w15, [x1, #16]"); P("and w11, w15, #0xf000"); P("bl __wmode"); P("mov x30, x17"); P("mov x0, x15");
  P("cmp w11, #0xc000"); P("b.ne 9f");
  A(12, "__wsk"); P("mov w13, #16"); P("str w13, [x12, #8]");          // getsockopt(SOL_SOCKET, SO_TYPE)
  P("mov x0, x10"); P("mov x1, #1"); P("mov x2, #3"); P("mov x3, x12"); P("add x4, x12, #8"); P("mov x8, #209"); P("svc #0");
  P("cbnz x0, 8f"); P("ldr w13, [x12]"); P("cmp w13, #2"); P("b.ne 8f");
  P("mov w13, #128"); P("str w13, [x12, #8]"); P("mov x0, x10"); P("add x1, x12, #16"); P("add x2, x12, #8"); P("mov x8, #204"); P("svc #0");
  P("cbnz x0, 8f"); P("ldrh w13, [x12, #16]"); P("cmp w13, #2"); P("b.eq 7f"); P("cmp w13, #10"); P("b.ne 8f");
  P("7:"); P("mov x0, #5"); P("ret");
  P("8:"); P("mov x0, #6");
  P("9:"); P("ret");
  // __wrights(x0 loại, x1 fd Linux, x2 chế độ truy cập 0/1/2) -> x0 gốc, x1 kế thừa, x2 = 0 hoặc 28 (loại lạ)
  Lb("__wrights");
  P("mov x10, x2"); P("mov x11, x1"); P("mov x2, #0");
  P("cmp x0, #4"); P("b.ne 1f"); MI(0, RIGHTS.FILE_BASE); P("mov x1, #0"); P("b 8f");
  P("1:"); P("cmp x0, #3"); P("b.ne 2f"); MI(0, RIGHTS.DIR_BASE); MI(1, RIGHTS.DIR_INH); P("b 8f");
  P("2:"); P("cmp x0, #5"); P("b.eq 3f"); P("cmp x0, #6"); P("b.ne 4f");
  P("3:"); MI(0, RIGHTS.SOCKET_BASE); MI(1, RIGHTS.ALL); P("b 8f");
  P("4:"); P("cmp x0, #2"); P("b.ne 5f");
  P("mov x0, x11"); MI(1, 0x5401); A(2, "__wtio"); P("mov x8, #29"); P("svc #0"); P("mov x2, #0");   // TCGETS: là tty?
  P("cbnz x0, 6f"); MI(0, RIGHTS.TTY_BASE); P("mov x1, #0"); P("b 8f");
  P("5:"); P("cmp x0, #1"); P("b.eq 6f"); P("cbnz x0, 7f"); P("mov x2, #28"); P("ret");
  P("6:"); MI(0, RIGHTS.ALL); MI(1, RIGHTS.ALL); P("b 8f");
  P("7:"); P("mov x0, #0"); P("mov x1, #0");
  P("8:"); P("cmp x10, #0"); P("b.ne 9f"); P("and x0, x0, #0xffffffffffffffbf");   // chỉ đọc: bỏ quyền write (bit 6)
  P("9:"); P("cmp x10, #1"); P("b.ne 10f"); P("and x0, x0, #0xfffffffffffffffd");   // chỉ ghi: bỏ quyền read (bit 1)
  P("10:"); P("ret");
  // __wfst(x0 địa chỉ đích): struct stat ở __wst -> filestat WASI (64 byte; byte 17..23 không đụng, như Node)
  Lb("__wfst");
  P("mov x17, x30"); P("add x9, x28, x0"); A(10, "__wst");
  P("ldr x11, [x10]"); P("str x11, [x9]"); P("ldr x11, [x10, #8]"); P("str x11, [x9, #8]");
  P("ldr w15, [x10, #16]"); P("bl __wmode"); P("strb w15, [x9, #16]");
  P("ldr w11, [x10, #20]"); P("str x11, [x9, #24]"); P("ldr x11, [x10, #48]"); P("str x11, [x9, #32]");
  MI(13, 1000000000);
  for (const [s, d] of [[72, 40], [88, 48], [104, 56]]) { P(`ldp x11, x12, [x10, #${s}]`); P("madd x11, x11, x13, x12"); P(`str x11, [x9, #${d}]`); }
  P("mov x30, x17"); P("ret");
  // __wfstf(w2 cờ fst): như VALIDATE_FSTFLAGS_OR_RETURN của uvwasi (cờ là u16)
  Lb("__wfstf");
  P("and w2, w2, #0xffff"); P("tst w2, #0xfff0"); P("b.ne __wf28");
  P("and w9, w2, #3"); P("cmp w9, #3"); P("b.eq __wf28"); P("and w9, w2, #12"); P("cmp w9, #12"); P("b.eq __wf28"); P("ret");
  // __wtimes(x0 atim, x1 mtim, w2 cờ) -> x0 = __wts (2 timespec cho utimensat): NOW -> UTIME_NOW, không đặt -> UTIME_OMIT
  Lb("__wtimes");
  A(9, "__wts"); MI(10, 1000000000);
  for (const [v, set, now, off] of [[0, 0, 1, 0], [1, 2, 3, 16]]) {
    P(`tbnz w2, #${now}, 2${off}f`); P(`tbnz w2, #${set}, 3${off}f`);
    P("mov x11, #0"); MI(12, 0x3ffffffe); P(`b 4${off}f`);
    P(`2${off}:`); P("mov x11, #0"); MI(12, 0x3fffffff); P(`b 4${off}f`);
    P(`3${off}:`); P(`udiv x11, x${v}, x10`); P(`msub x12, x11, x10, x${v}`);
    P(`4${off}:`); P(`stp x11, x12, [x9, #${off}]`);
  }
  P("mov x0, x9"); P("ret");
  // __wrw(x0 fd, x1 mảng iovec, x2 số, x3 số lời gọi hệ thống, x4 offset): gom iovec 32 bit thành iovec Linux,
  // mỗi lần tối đa 1024 (IOV_MAX); lần nào làm ít hơn đã xin thì dừng. Trả x0 = tổng byte.
  Lb("__wrw");
  P("mov x9, x0"); P("mov x10, x1"); P("mov x11, x2"); P("mov x12, x3"); P("mov x13, x4"); P("mov x14, #0"); P("mov x15, #0"); A(16, "__iov");
  P("1:"); P("cmp x15, x11"); P("b.hs 9f"); P("mov x5, #0"); P("mov x6, #0");
  P("2:"); P("cmp x15, x11"); P("b.hs 3f"); P("cmp x5, #1024"); P("b.hs 3f");
  P("add x7, x28, x10"); P("add x7, x7, x15, lsl #3"); P("ldp w17, w8, [x7]");
  P("add x7, x16, x5, lsl #4"); P("add x17, x28, x17"); P("stp x17, x8, [x7]");
  P("add x6, x6, x8"); P("add x5, x5, #1"); P("add x15, x15, #1"); P("b 2b");
  P("3:"); P("mov x0, x9"); P("mov x1, x16"); P("mov x2, x5"); P("mov x3, x13"); P("mov x4, #0"); P("mov x8, x12"); P("svc #0");
  P("cmn x0, #4095"); P("b.hs __werr");
  P("add x14, x14, x0"); P("add x13, x13, x0"); P("cmp x0, x6"); P("b.lo 9f"); P("b 1b");
  P("9:"); P("mov x0, x14"); P("ret");
  // __wnorm(x0 nguồn, x1 độ dài, x2 đích) -> x0 = độ dài: chuẩn hoá đường tương đối đúng cách uvwasi__normalize_path
  Lb("__wnorm");
  P("mov x9, x0"); P("mov x10, x1"); P("mov x11, x2"); P("mov x12, #0"); P("mov x13, #0"); P("mov x14, #0");
  P("cbz x10, 1f"); P("sub x15, x10, #1"); P("ldrb w15, [x9, x15]"); P("cmp w15, #47"); P("cset x14, eq");
  P("1:"); P("cmp x13, x10"); P("b.hs 20f");
  P("ldrb w15, [x9, x13]"); P("cmp w15, #47"); P("b.ne 2f"); P("add x13, x13, #1"); P("b 1b");
  P("2:"); P("mov x16, x13");
  P("3:"); P("cmp x13, x10"); P("b.hs 4f"); P("ldrb w15, [x9, x13]"); P("cmp w15, #47"); P("b.eq 4f"); P("add x13, x13, #1"); P("b 3b");
  P("4:"); P("sub x17, x13, x16"); P("ldrb w15, [x9, x16]");
  P("cmp x17, #1"); P("b.ne 5f"); P("cmp w15, #46"); P("b.eq 1b");                      // "."
  P("5:"); P("cmp x17, #2"); P("b.ne 10f"); P("cmp w15, #46"); P("b.ne 10f"); P("add x7, x16, #1"); P("ldrb w7, [x9, x7]"); P("cmp w7, #46"); P("b.ne 10f");
  P("cbz x12, 8f");                                                   // "..": đích rỗng -> thêm ".."
  P("mov x7, x12");
  P("6:"); P("cbz x7, 7f"); P("sub x7, x7, #1"); P("ldrb w6, [x11, x7]"); P("cmp w6, #47"); P("b.ne 6b"); P("add x8, x7, #1"); P("b 11f");
  P("7:"); P("mov x8, #0");
  P("11:"); P("sub x6, x12, x8"); P("cmp x6, #2"); P("b.ne 12f");                // đoạn cuối là ".." -> thêm "/.."
  P("ldrb w6, [x11, x8]"); P("cmp w6, #46"); P("b.ne 12f"); P("add x6, x8, #1"); P("ldrb w6, [x11, x6]"); P("cmp w6, #46"); P("b.eq 8f");
  P("12:"); P("mov x12, x7"); P("b 1b");                                          // còn lại: cắt tới "/" cuối
  P("8:"); P("cbz x12, 9f"); P("mov w6, #47"); P("strb w6, [x11, x12]"); P("add x12, x12, #1");
  P("9:"); P("mov w6, #46"); P("strb w6, [x11, x12]"); P("add x12, x12, #1"); P("strb w6, [x11, x12]"); P("add x12, x12, #1"); P("b 1b");
  P("10:"); P("cbz x12, 13f"); P("mov w6, #47"); P("strb w6, [x11, x12]"); P("add x12, x12, #1");
  P("13:"); P("mov x7, #0");
  P("14:"); P("cmp x7, x17"); P("b.hs 1b"); P("add x6, x16, x7"); P("ldrb w6, [x9, x6]"); P("strb w6, [x11, x12]"); P("add x12, x12, #1"); P("add x7, x7, #1"); P("b 14b");
  P("20:"); P("cbnz x12, 21f"); P("mov w6, #46"); P("strb w6, [x11]"); P("mov x12, #1");
  P("21:"); P("cbz x14, 22f"); P("sub x7, x12, #1"); P("ldrb w6, [x11, x7]"); P("cmp w6, #47"); P("b.eq 22f"); P("mov w6, #47"); P("strb w6, [x11, x12]"); P("add x12, x12, #1");
  P("22:"); P("mov x0, x12"); P("ret");
  // __wdd(x9 gốc __wb, x0 độ dài): bắt đầu bằng đoạn ".." (vượt khỏi thư mục gốc) thì 76
  Lb("__wdd");
  P("cmp x0, #2"); P("b.lo 1f"); P("ldrh w10, [x9]"); P("mov w11, #0x2e2e"); P("cmp w10, w11"); P("b.ne 1f");
  P("cmp x0, #2"); P("b.eq __wf76"); P("ldrb w10, [x9, #2]"); P("cmp w10, #47"); P("b.eq __wf76");
  P("1:"); P("ret");
  // __wprep(x0 địa chỉ đường trong bộ nhớ, x1 độ dài) -> x0 = độ dài đường đã chuẩn hoá ở __wb.
  // Như uvwasi__resolve_path: rỗng 28, tuyệt đối 76, byte 0 trước byte cuối 28 (byte 0 ở cuối thì bỏ), vượt ra ngoài 76.
  Lb("__wprep");
  P("stp x29, x30, [sp, #-16]!"); P("mov x29, sp");
  P("cbz x1, __wf28"); P("add x9, x28, x0"); P("ldrb w10, [x9]"); P("cmp w10, #47"); P("b.eq __wf76");
  P("sub x11, x1, #1"); P("mov x12, #0");
  P("1:"); P("cmp x12, x11"); P("b.hs 2f"); P("ldrb w10, [x9, x12]"); P("cbz w10, __wf28"); P("add x12, x12, #1"); P("b 1b");
  P("2:"); P("ldrb w10, [x9, x11]"); P("cbnz w10, 3f"); P("mov x1, x11"); P("cbnz x1, 3f"); A(9, "__wdotsl"); P("mov x1, #2");   // "\0" = thư mục đó, có "/"
  P("3:"); P("cmp x1, #4095"); P("b.hi __wf37");
  P("mov x0, x9"); A(2, "__wb"); P("bl __wnorm"); A(9, "__wb"); P("bl __wdd");
  P("ldp x29, x30, [sp], #16"); P("ret");
  // __wwalk(x0 địa chỉ đường, x1 độ dài, x2 cờ, x3 nơi ghi tên, x4 fd Linux của thư mục gốc).
  // Đi từng đoạn; đoạn đã kiểm (không phải liên kết) ghép dần vào nơi ghi. Liên kết: đích tuyệt đối 76, ghép đích
  // + phần còn lại, chuẩn hoá lại tính từ gốc, vượt ra 76, đi lại từ đầu; quá 31 lần 32 (loop) như uvwasi.
  Lb("__wwalk");
  P("stp x29, x30, [sp, #-80]!"); P("mov x29, sp"); P("stp x20, x21, [sp, #16]"); P("stp x22, x23, [sp, #32]"); P("str x24, [sp, #48]");
  P("str x3, [sp, #56]"); P("str x4, [sp, #64]"); P("mov x24, x2");
  P("bl __wprep"); P("mov x21, x0"); P("mov x20, #0"); P("mov x22, #0"); P("mov x23, #0");
  Lb(".Lwk_seg");
  A(9, "__wb"); P("ldr x10, [sp, #56]"); P("mov x11, x20");
  P("1:"); P("cmp x20, x21"); P("b.hs 2f"); P("ldrb w16, [x9, x20]"); P("cmp w16, #47"); P("b.eq 2f"); P("add x20, x20, #1"); P("b 1b");
  P("2:"); P("sub x12, x20, x11"); P("mov x13, #0"); P("cmp x20, x21"); P("b.hs 3f"); P("mov x13, #1"); P("add x20, x20, #1");
  P("3:"); P("cmp x20, x21"); P("cset x14, hs");                     // x13 = có "/" sau đoạn, x14 = đoạn cuối
  P("mov x15, x22"); P("cbz x22, 4f"); P("mov w16, #47"); P("strb w16, [x10, x15]"); P("add x15, x15, #1");
  P("4:"); P("mov x16, #0");
  P("5:"); P("cmp x16, x12"); P("b.hs 6f"); P("add x17, x11, x16"); P("ldrb w17, [x9, x17]"); P("strb w17, [x10, x15]"); P("add x15, x15, #1"); P("add x16, x16, #1"); P("b 5b");
  P("6:"); P("cmp x12, #1"); P("b.ne 7f"); P("ldrb w16, [x9, x11]"); P("cmp w16, #46"); P("b.eq .Lwk_fin");   // "." (cả đường là ".")
  P("7:"); P("cbz x14, .Lwk_chk"); P("tbnz x24, #0, .Lwk_chk"); P("cbz x13, .Lwk_fin"); P("tbnz x24, #1, .Lwk_chk"); P("b .Lwk_fin");
  Lb(".Lwk_chk");
  P("strb wzr, [x10, x15]"); P("ldr x0, [sp, #64]"); P("mov x1, x10"); A(2, "__wl"); P("mov x3, #4096"); P("mov x8, #78"); P("svc #0");
  P("cmn x0, #4095"); P("b.lo .Lwk_link");
  P("cmn x0, #22"); P("b.eq 8f"); P("cmn x0, #2"); P("b.eq 9f"); P("b __werr");
  P("8:"); P("cbnz x14, .Lwk_fin"); P("mov x22, x15"); P("b .Lwk_seg");          // không phải liên kết: nhận đoạn này
  P("9:"); P("cbnz x14, .Lwk_fin"); P("b __wf44");                               // đoạn giữa không có
  Lb(".Lwk_fin");
  P("cbz x13, 1f"); P("mov w16, #47"); P("strb w16, [x10, x15]"); P("add x15, x15, #1");
  P("1:"); P("strb wzr, [x10, x15]");
  P("ldp x20, x21, [sp, #16]"); P("ldp x22, x23, [sp, #32]"); P("ldr x24, [sp, #48]"); P("ldp x29, x30, [sp], #80"); P("ret");
  Lb(".Lwk_link");
  P("add x23, x23, #1"); P("cmp x23, #32"); P("b.hs __wf32");
  P("mov x16, x0"); A(2, "__wl"); P("ldrb w17, [x2]"); P("cmp w17, #47"); P("b.eq __wf76");
  A(3, "__wt"); P("mov x4, #0"); P("mov x5, #0");
  P("1:"); P("cmp x5, x22"); P("b.hs 2f"); P("ldrb w17, [x10, x5]"); P("strb w17, [x3, x4]"); P("add x4, x4, #1"); P("add x5, x5, #1"); P("b 1b");
  P("2:"); P("cbz x22, 3f"); P("mov w17, #47"); P("strb w17, [x3, x4]"); P("add x4, x4, #1");
  P("3:"); P("mov x5, #0");
  P("4:"); P("cmp x5, x16"); P("b.hs 5f"); P("ldrb w17, [x2, x5]"); P("strb w17, [x3, x4]"); P("add x4, x4, #1"); P("add x5, x5, #1"); P("b 4b");
  P("5:"); P("cbz x13, 7f"); P("mov w17, #47"); P("strb w17, [x3, x4]"); P("add x4, x4, #1"); P("mov x5, x20");
  P("6:"); P("cmp x5, x21"); P("b.hs 7f"); P("ldrb w17, [x9, x5]"); P("strb w17, [x3, x4]"); P("add x4, x4, #1"); P("add x5, x5, #1"); P("b 6b");
  P("7:"); P("mov x0, x3"); P("mov x1, x4"); A(2, "__wb"); P("bl __wnorm");
  P("mov x21, x0"); A(9, "__wb"); P("bl __wdd"); P("cmp x21, #4095"); P("b.hi __wf37");
  P("mov x20, #0"); P("mov x22, #0"); P("b .Lwk_seg");
  // __winit: bảng fd lúc khởi động. Bỏ qua SIGPIPE (ghi vào ống đã đóng trả 64 như Node); stdio 0..2 (fstat được thì
  // vào bảng với quyền theo loại, chế độ đọc ghi); thư mục mở sẵn 3, 4, ... (mở không được: báo stderr, thoát 71).
  Lb("__winit");
  P("stp x29, x30, [sp, #-32]!"); P("mov x29, sp"); P("stp x19, x20, [sp, #16]");
  P("mov x0, #13"); A(1, "__sigign"); P("mov x2, #0"); P("mov x3, #8"); P("mov x8, #134"); P("svc #0");
  P("mov x19, #0");
  P("1:"); P("cmp x19, #3"); P("b.hs 3f");
  P("mov x0, x19"); A(1, "__wst"); P("mov x8, #80"); P("svc #0"); P("cmn x0, #4095"); P("b.hs 2f");
  P("mov x0, x19"); P("bl __wftype"); P("mov x20, x0"); P("mov x1, x19"); P("mov x2, #2"); P("bl __wrights"); P("cbnz x2, 2f");
  A(9, "__fdt"); P("add x9, x9, x19, lsl #5"); P("str w19, [x9]"); P("mov w10, #1"); P("strb w10, [x9, #4]"); P("strb w20, [x9, #5]");
  P("stp x0, x1, [x9, #8]");
  P("2:"); P("add x19, x19, #1"); P("b 1b");
  P("3:");
  let nameOff = 0;
  dirs.forEach((d, j) => {
    MI(0, -100); A(1, `__wph${j}`); MI(2, O.DIRECTORY | O.CLOEXEC); P("mov x3, #0"); P("mov x8, #56"); P("svc #0");
    P("cmn x0, #4095"); P(`b.hs .Lwi_bad${j}`);
    A(9, "__fdt"); MI(10, (3 + j) * 32); P("add x9, x9, x10"); P("str w0, [x9]"); P("mov w10, #1"); P("strb w10, [x9, #4]"); P("strb w10, [x9, #6]");
    P("mov w10, #3"); P("strb w10, [x9, #5]"); MI(10, RIGHTS.DIR_BASE); MI(11, RIGHTS.DIR_INH); P("stp x10, x11, [x9, #8]");
    MI(10, nameOff); P("str w10, [x9, #24]"); MI(10, d.guest.length); P("str w10, [x9, #28]");
    nameOff += d.guest.length;
  });
  P("ldp x19, x20, [sp, #16]"); P("ldp x29, x30, [sp], #32"); P("ret");
  dirs.forEach((d, j) => {
    Lb(`.Lwi_bad${j}`);
    const msg = Buffer.concat([Buffer.from("wasi: khong mo duoc thu muc "), d.host, Buffer.from("\n")]);
    P("mov x0, #2"); A(1, `__wpm${j}`); MI(2, msg.length); P("mov x8, #64"); P("svc #0");
    P("mov x0, #71"); P("mov x8, #94"); P("svc #0");
  });
}

// Dữ liệu và vùng trống cho phần WASI (chỉ khi mô-đun có hàm nhập)
function wasiData(m, opts) {
  const dirs = checkDirs(opts.dirs, opts.Err);
  const o = ["__sigign:", "    .quad 1, 0, 0, 0", "__errmap:", `    .byte ${ERRMAP.join(", ")}`, "__wsig:", `    .byte ${SIGMAP.join(", ")}`,
    "__wdotsl:", "    .byte 46, 47",
    // st_mode >> 12: FIFO 1 -> 6, CHR 2 -> 2, DIR 4 -> 3, BLK 6 -> 1, REG 8 -> 4, LNK 10 -> 7, SOCK 12 -> 6
    "__wmt:", "    .byte 0, 6, 2, 0, 3, 0, 1, 0, 4, 0, 7, 0, 6, 0, 0, 0",
    // d_type: FIFO 1 -> 0, CHR 2 -> 2, DIR 4 -> 3, BLK 6 -> 1, REG 8 -> 4, LNK 10 -> 7, SOCK 12 -> 6
    "__wdtt:", "    .byte 0, 0, 2, 0, 3, 0, 1, 0, 4, 0, 7, 0, 6, 0, 0, 0"];
  const bytes = b => b.length ? [`    .byte ${[...b].join(", ")}`] : [];
  o.push("__wpren:", ...bytes(Buffer.concat(dirs.map(d => d.guest))), "    .byte 0");
  dirs.forEach((d, j) => {
    o.push(`__wph${j}:`, ...bytes(d.host), "    .byte 0");
    o.push(`__wpm${j}:`, ...bytes(Buffer.concat([Buffer.from("wasi: khong mo duoc thu muc "), d.host, Buffer.from("\n")])));
  });
  if (3 + dirs.length > NFD) throw new opts.Err("quá nhiều thư mục mở sẵn");
  o.push("    .p2align 3");
  return o;
}
function wasiBss() {
  const z = (name, n, al = 3) => [`    .p2align ${al}`, `${name}:`, `    .zero ${n}`];
  return [...z("__fdt", NFD * 32, 4), ...z("__wfp", 8), ...z("__wst", 128, 4), ...z("__wts", 32), ...z("__wtio", 64), ...z("__wsk", 160),
    ...z("__wmsg", 64), ...z("__wb", 12352), ...z("__wt", 12352), ...z("__wl", 4104), ...z("__wn0", 4104), ...z("__wn1", 4104),
    ...z("__wdents", 8192), ...z("__wpfd", NPOLL * 8)];
}

module.exports = { emitWasi, checkDirs, wasiData, wasiBss, LINUX_ERRNO, ERRMAP, RIGHTS, RB, SIGMAP, NFD, NPOLL };
