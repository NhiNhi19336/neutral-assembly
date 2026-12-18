// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// WASI preview1 cho x86-64 trên Linux, bước 2: các hàm dùng bảng fd (tệp, thư mục, liên kết, poll, tín hiệu, ổ cắm),
// kể cả fd_read và fd_write. Chép đúng cách làm và thứ tự kiểm lỗi của bản ARM64 đã so với Node (src/arm64-wasi.js);
// chỗ khác nhau chỉ là lệnh máy, số hiệu lời gọi hệ thống, cờ open và struct stat của Linux x86-64.
//
// Bảng fd (__fdt, NFD ô 32 byte) y như ARM64: +0 fd Linux (dword), +4 đang dùng, +5 loại tệp WASI, +6 mở sẵn,
// +8 quyền gốc, +16 quyền kế thừa, +24 vị trí tên trong __wpren, +28 độ dài tên.
//
// Cách gọi trong đoạn hợp ngữ: hàm nhập cất rbx, rbp, r12, r13, rsi, rdi; rbp = ô tham số (kết quả ghi đè ô đầu).
// rbx, r12, r13 dùng giữ giá trị lâu (r13 thường là ô fd). Lời gọi hệ thống chỉ phá rax, rcx, r11. Các hàm phụ __w*
// được phá rax, rcx, rdx, rsi, rdi, r8..r11 (trừ khi ghi khác) và giữ rbx, rbp, r12..r15. Không có lời gọi WASI lồng
// nhau nên biến tạm để ở vùng tĩnh: __wfp (rsp của khung), __wtf (3 fd tạm, -1 là trống), __wloc (5 ô).
// Lỗi ở bất kỳ độ sâu nào nhảy __wfail (eax = errno WASI): lấy lại rsp, đóng fd tạm còn treo, ghi errno, trở về.
"use strict";
const { RIGHTS, RB, SIGMAP, NFD, NPOLL, ERRMAP } = require("./arm64-wasi.js");

const R = (...names) => names.reduce((a, n) => { if (!(n in RB)) throw new Error("quyền lạ " + n); return a + 2 ** RB[n]; }, 0);
// cờ open của Linux x86-64 (khác aarch64 ở O_DIRECTORY, O_NOFOLLOW)
const O = { CREAT: 0x40, EXCL: 0x80, TRUNC: 0x200, APPEND: 0x400, NONBLOCK: 0x800, DSYNC: 0x1000, DIRECTORY: 0x10000, NOFOLLOW: 0x20000,
  CLOEXEC: 0x80000, SYNC: 0x101000 };
const SYS = { read: 0, write: 1, close: 3, fstat: 5, lseek: 8, ioctl: 16, readv: 19, writev: 20, getpid: 39, sendmsg: 46, recvmsg: 47,
  shutdown: 48, getsockname: 51, getsockopt: 55, kill: 62, fcntl: 72, fsync: 74, fdatasync: 75, ftruncate: 77, rt_sigaction: 13,
  getdents64: 217, fadvise64: 221, clock_gettime: 228, openat: 257, mkdirat: 258, fstatat: 262, unlinkat: 263, linkat: 265,
  symlinkat: 266, readlinkat: 267, ppoll: 271, utimensat: 280, accept4: 288, preadv: 295, pwritev: 296, renameat2: 316 };
// struct stat của x86-64: mode ở +24 (4 byte), nlink ở +16 (8 byte); cỡ và các mốc giờ trùng chỗ với aarch64
const ST_MODE = 24, ST_NLINK = 16;
const LEGACY = ["args_get", "args_sizes_get", "environ_get", "environ_sizes_get", "clock_res_get", "clock_time_get", "random_get",
  "sched_yield", "proc_exit"];
const r32 = r => ({ rax: "eax", rcx: "ecx", rdx: "edx", rsi: "esi", rdi: "edi", rbx: "ebx", r8: "r8d", r9: "r9d", r10: "r10d", r11: "r11d", r12: "r12d", r13: "r13d" })[r];

// một hàm nhập dùng bảng fd (tên không thuộc LEGACY)
function emitOne(im, i, out) {
  const P = s => out.push("    " + s), Lb = s => out.push(s + ":");
  const l = s => `.Lw${i}_${s}`;
  const a32 = (r, k) => P(`mov ${r32(r)}, dword ptr [rbp + ${8 * k}]`);
  const a64 = (r, k) => P(`mov ${r}, qword ptr [rbp + ${8 * k}]`);
  const sysk = n => { P(`mov eax, ${n}`); P("syscall"); P("cmp rax, -4095"); P("jae __werr"); };   // -4095..-1 là lỗi
  const ok = () => { P("xor eax, eax"); P("jmp __wret"); };
  const chk = (a, len) => { P(`mov rdi, ${a}`); P(`mov rsi, ${len}`); P("call __wchk"); };
  const chkArg = (k, len) => { a32("rdi", k); P(`mov esi, ${len}`); P("call __wchk"); };
  // lấy ô fd (tham số thứ k) có đủ quyền; kết quả vào dst
  const fdget = (k, base, inh, dst) => { a32("rdi", k); P(`mov esi, ${base}`); P(`mov edx, ${inh || 0}`); P("call __wfd"); P(`mov ${dst}, rax`); };
  // đi đường dẫn (tham số kp, kl); flags: bit 0 theo liên kết ở đoạn cuối, bit 1 đoạn cuối có "/" thì theo
  const lkf = () => { a32("rdx", 1); P("and edx, 1"); P("or edx, 2"); };
  const walk = (kp, kl, flags, outSym, slot) => {
    a32("rdi", kp); a32("rsi", kl); if (typeof flags === "number") P(`mov edx, ${flags}`); else flags();
    P(`lea rcx, [rip + ${outSym}]`); P(`mov r8d, dword ptr [${slot}]`); P("call __wwalk");
  };
  const put32 = (k, src) => { a32("rcx", k); P(`mov dword ptr [r15 + rcx], ${src}`); };
  const bit = (reg, b, set, n) => { P(`test ${reg}, ${b}`); P(`jz ${l("b" + n)}`); set(); Lb(l("b" + n)); };
  const lin = (fd, base, inh) => { P(`mov dword ptr [rdx], ${fd}`); P("mov byte ptr [rdx + 4], 1"); P("mov byte ptr [rdx + 6], 0"); };

  out.push(`f${i}:`, `    // nhập ${im.module}.${im.name}`);
  ["rbx", "rbp", "r12", "r13", "rsi", "rdi"].forEach(r => P(`push ${r}`));
  P("mov rbp, rdi"); P("call __wenter");
  switch (im.name) {
    case "fd_read": case "fd_write": case "fd_pread": case "fd_pwrite": {
      // (fd, iovs, số iovec, [offset,] nơi ghi số byte). Như Node: kiểm mảng iovec, ô kết quả, rồi từng vùng đệm.
      const pos = im.name === "fd_pread" || im.name === "fd_pwrite", wr = im.name.endsWith("write"), nk = pos ? 4 : 3;
      a32("rbx", 1); a32("r12", 2);
      P("mov rdi, rbx"); P("lea rsi, [r12*8]"); P("call __wchk");
      chkArg(nk, 4);
      P("mov rdi, rbx"); P("mov rsi, r12"); P("call __wchkbufs");
      if (pos) { a64("rax", 3); P("test rax, rax"); P("js __wf28"); }   // offset > INT64_MAX: 28 trước khi tra fd
      fdget(0, (wr ? R("write") : R("read")) + (pos ? R("seek") : 0), 0, "r13");
      P("mov edi, dword ptr [r13]"); P("mov rsi, rbx"); P("mov rdx, r12");
      P(`mov ecx, ${pos ? (wr ? SYS.pwritev : SYS.preadv) : (wr ? SYS.writev : SYS.readv)}`);
      if (pos) a64("r8", 3); else P("xor r8d, r8d");
      P("call __wrw"); put32(nk, "eax"); ok();
      break;
    }
    case "fd_close":
      fdget(0, 0, 0, "r13");
      P("mov edi, dword ptr [r13]"); sysk(SYS.close);                    // lỗi đóng: giữ ô, trả lỗi (như uvwasi)
      P("mov byte ptr [r13 + 4], 0"); ok();
      break;
    case "fd_datasync": case "fd_sync":
      fdget(0, R(im.name === "fd_sync" ? "sync" : "datasync"), 0, "r13");
      P("mov edi, dword ptr [r13]"); sysk(im.name === "fd_sync" ? SYS.fsync : SYS.fdatasync); ok();
      break;
    case "fd_fdstat_get":
      chkArg(1, 24);
      fdget(0, 0, 0, "r13");
      P("mov edi, dword ptr [r13]"); P("mov esi, 3"); sysk(SYS.fcntl);   // F_GETFL
      // cờ Linux -> cờ WASI: APPEND -> 1, DSYNC -> 2, NONBLOCK -> 4, __O_SYNC 0x100000 -> SYNC|RSYNC (16|8)
      P("xor ecx, ecx");
      [[0x400, 1], [0x1000, 2], [0x800, 4], [0x100000, 24]].forEach(([m, w], n) => bit("eax", m, () => P(`or ecx, ${w}`), n));
      a32("rdx", 1); P("add rdx, r15");
      P("movzx eax, byte ptr [r13 + 5]"); P("mov byte ptr [rdx], al"); P("mov word ptr [rdx + 2], cx");
      P("mov rax, qword ptr [r13 + 8]"); P("mov qword ptr [rdx + 8], rax"); P("mov rax, qword ptr [r13 + 16]"); P("mov qword ptr [rdx + 16], rax"); ok();
      break;
    case "fd_fdstat_set_flags":
      fdget(0, R("fdstat_set_flags"), 0, "r13");
      a32("rcx", 1); P("xor edx, edx");                                  // cờ WASI u16; bit lạ bỏ qua như uvwasi
      [[1, O.APPEND], [2, O.DSYNC], [4, O.NONBLOCK], [24, O.SYNC]].forEach(([w, f], n) => bit("ecx", w, () => P(`or edx, ${f}`), n));
      P("mov edi, dword ptr [r13]"); P("mov esi, 4"); sysk(SYS.fcntl); ok();   // F_SETFL
      break;
    case "fd_fdstat_set_rights":
      // quyền mới phải là tập con của quyền đang có: mới & cũ == mới
      fdget(0, 0, 0, "r13");
      a64("rax", 1); P("mov rcx, rax"); P("and rcx, qword ptr [r13 + 8]"); P("cmp rcx, rax"); P("jne __wf76");
      a64("rdx", 2); P("mov rcx, rdx"); P("and rcx, qword ptr [r13 + 16]"); P("cmp rcx, rdx"); P("jne __wf76");
      P("mov qword ptr [r13 + 8], rax"); P("mov qword ptr [r13 + 16], rdx"); ok();
      break;
    case "fd_filestat_get":
      chkArg(1, 64);
      fdget(0, R("fd_filestat_get"), 0, "r13");
      P("mov edi, dword ptr [r13]"); P("lea rsi, [rip + __wst]"); sysk(SYS.fstat);
      a32("rdi", 1); P("call __wfst"); ok();
      break;
    case "fd_filestat_set_size":
      fdget(0, R("fd_filestat_set_size"), 0, "r13");
      P("mov edi, dword ptr [r13]"); a64("rsi", 1); sysk(SYS.ftruncate); ok();
      break;
    case "fd_filestat_set_times":
      a32("rdx", 3); P("call __wfstf");                                  // cờ sai: 28 trước khi tra fd
      fdget(0, R("fd_filestat_set_times"), 0, "r13");
      a64("rdi", 1); a64("rsi", 2); a32("rdx", 3); P("call __wtimes");
      P("mov rdx, rax"); P("mov edi, dword ptr [r13]"); P("xor esi, esi"); P("xor r10d, r10d"); sysk(SYS.utimensat); ok();
      break;
    case "fd_prestat_get":
      chkArg(1, 8);
      fdget(0, 0, 0, "r13");
      P("cmp byte ptr [r13 + 6], 0"); P("je __wf28");
      a32("rdx", 1); P("add rdx, r15"); P("mov byte ptr [rdx], 0"); P("mov eax, dword ptr [r13 + 28]"); P("mov dword ptr [rdx + 4], eax"); ok();
      break;
    case "fd_prestat_dir_name":
      a32("rbx", 1); a32("r12", 2); chk("rbx", "r12");
      fdget(0, 0, 0, "r13");
      P("cmp byte ptr [r13 + 6], 0"); P("je __wf8");
      P("mov ecx, dword ptr [r13 + 28]"); P("cmp rcx, r12"); P("ja __wf42");
      P("mov eax, dword ptr [r13 + 24]"); P("lea rsi, [rip + __wpren]"); P("add rsi, rax"); P("lea rdi, [r15 + rbx]"); P("rep movsb"); ok();
      break;
    case "fd_seek":
      chkArg(3, 8);
      fdget(0, R("seek"), 0, "r13");
      a32("rdx", 2); P("movzx edx, dl"); P("cmp edx, 2"); P("ja __wf28");    // whence là u8 bên uvwasi
      P("mov edi, dword ptr [r13]"); a64("rsi", 1); sysk(SYS.lseek);
      a32("rcx", 3); P("mov qword ptr [r15 + rcx], rax"); ok();
      break;
    case "fd_tell":
      chkArg(1, 8);
      fdget(0, R("tell"), 0, "r13");
      P("mov edi, dword ptr [r13]"); P("xor esi, esi"); P("mov edx, 1"); sysk(SYS.lseek);
      a32("rcx", 1); P("mov qword ptr [r15 + rcx], rax"); ok();
      break;
    case "fd_advise":
      a32("rax", 3); P("movzx eax, al"); P("cmp eax, 5"); P("ja __wf28");   // advice là u8
      fdget(0, R("advise"), 0, "r13");
      P("mov edi, dword ptr [r13]"); P("lea rsi, [rip + __wst]"); sysk(SYS.fstat);
      P(`mov eax, dword ptr [rip + __wst + ${ST_MODE}]`); P("and eax, 0xf000"); P("cmp eax, 0x4000"); P("je __wf8");   // thư mục: badf như uvwasi
      a32("r10", 3); P("movzx r10d, r10b");
      P("cmp r10d, 1"); P(`jne ${l("a1")}`); P("mov r10d, 2"); P(`jmp ${l("a2")}`);   // WASI 1 sequential -> POSIX 2
      Lb(l("a1")); P("cmp r10d, 2"); P(`jne ${l("a2")}`); P("mov r10d, 1");           // WASI 2 random -> POSIX 1
      Lb(l("a2")); P("mov edi, dword ptr [r13]"); a64("rsi", 1); a64("rdx", 2); sysk(SYS.fadvise64); ok();
      break;
    case "fd_allocate":
      // Như Node: fstat, nếu cỡ < offset + len (cộng 64 bit không dấu, tràn thì quay vòng) thì ftruncate tới đó
      fdget(0, R("allocate"), 0, "r13");
      P("mov edi, dword ptr [r13]"); P("lea rsi, [rip + __wst]"); sysk(SYS.fstat);
      a64("rsi", 1); a64("rax", 2); P("add rsi, rax"); P("cmp qword ptr [rip + __wst + 48], rsi"); P(`jae ${l("ok")}`);
      P("mov edi, dword ptr [r13]"); sysk(SYS.ftruncate);
      Lb(l("ok")); ok();
      break;
    case "fd_renumber":
      a32("rax", 0); a32("rcx", 1); P("cmp eax, ecx"); P(`jne ${l("go")}`); ok();   // cùng số: 0 kể cả fd không có
      Lb(l("go"));
      fdget(0, 0, 0, "rbx"); fdget(1, 0, 0, "r13");
      P("mov edi, dword ptr [r13]"); sysk(SYS.close);
      for (const o of [0, 8, 16, 24]) { P(`mov rax, qword ptr [rbx + ${o}]`); P(`mov qword ptr [r13 + ${o}], rax`); }
      P("mov byte ptr [rbx + 4], 0"); ok();
      break;
    case "fd_readdir": {
      // (fd, buf, buf_len, cookie, nơi ghi bufused). Đọc lại từ đầu thư mục mỗi lần (như uvwasi), bỏ "." và "..",
      // bỏ cookie mục đầu; mỗi mục: tiêu đề 24 byte (d_next, d_ino, d_namlen, d_type) rồi tên, cắt khi hết chỗ.
      // [__wloc] = bufused, [__wloc + 8] = số thứ tự mục; r8 = số byte getdents trả, r9 = vị trí trong đó
      a32("rbx", 1); a32("r12", 2); chk("rbx", "r12"); chkArg(4, 4);
      fdget(0, R("readdir"), 0, "r13");
      P("mov edi, dword ptr [r13]"); P("xor esi, esi"); P("xor edx, edx"); sysk(SYS.lseek);
      P("mov qword ptr [rip + __wloc], 0"); P("mov qword ptr [rip + __wloc + 8], 0");
      Lb(l("batch"));
      P("mov edi, dword ptr [r13]"); P("lea rsi, [rip + __wdents]"); P("mov edx, 8192"); sysk(SYS.getdents64);
      P("test rax, rax"); P(`jz ${l("end")}`); P("mov r8, rax"); P("xor r9d, r9d");
      Lb(l("ent"));
      P("cmp r9, r8"); P(`jae ${l("batch")}`);
      P("lea rsi, [rip + __wdents]"); P("add rsi, r9"); P("movzx eax, word ptr [rsi + 16]"); P("add r9, rax");
      P("cmp byte ptr [rsi + 19], 46"); P(`jne ${l("real")}`);
      P("movzx eax, byte ptr [rsi + 20]"); P("test eax, eax"); P(`jz ${l("ent")}`); P("cmp eax, 46"); P(`jne ${l("real")}`);
      P("cmp byte ptr [rsi + 21], 0"); P(`je ${l("ent")}`);
      Lb(l("real"));
      P("mov rax, qword ptr [rip + __wloc + 8]"); P("inc rax"); P("mov qword ptr [rip + __wloc + 8], rax");
      a64("rcx", 3); P("cmp rax, rcx"); P(`jbe ${l("ent")}`);            // mục thứ <= cookie: bỏ
      P("mov rdx, qword ptr [rip + __wloc]"); P("lea r10, [rdx + 24]"); P("cmp r10, r12"); P(`ja ${l("full")}`);
      P("lea rdi, [r15 + rbx]"); P("add rdi, rdx");                     // nơi ghi tiêu đề
      P("mov qword ptr [rdi], rax"); P("mov rcx, qword ptr [rsi]"); P("mov qword ptr [rdi + 8], rcx");
      P("movzx ecx, byte ptr [rsi + 18]"); P("and ecx, 15"); P("lea r11, [rip + __wdtt]"); P("movzx ecx, byte ptr [r11 + rcx]"); P("mov byte ptr [rdi + 20], cl");
      P("lea r11, [rsi + 19]"); P("xor ecx, ecx");
      Lb(l("len")); P("cmp byte ptr [r11 + rcx], 0"); P(`je ${l("lend")}`); P("inc rcx"); P(`jmp ${l("len")}`);
      Lb(l("lend")); P("mov dword ptr [rdi + 16], ecx");
      P("mov rax, r12"); P("sub rax, r10"); P("cmp rcx, rax"); P(`jb ${l("fit")}`); P("mov rcx, rax");   // phần tên vừa chỗ còn lại
      Lb(l("fit")); P("add rdi, 24"); P("lea rdx, [r10 + rcx]"); P("mov rsi, r11"); P("rep movsb");
      P("mov qword ptr [rip + __wloc], rdx"); P("cmp rdx, r12"); P(`jae ${l("end")}`); P(`jmp ${l("ent")}`);
      Lb(l("full")); P("mov qword ptr [rip + __wloc], r12");
      Lb(l("end")); P("mov rax, qword ptr [rip + __wloc]"); put32(4, "eax"); ok();
      break;
    }
    case "path_create_directory": case "path_remove_directory": case "path_unlink_file": {
      a32("rbx", 1); a32("r12", 2); chk("rbx", "r12");
      const right = { path_create_directory: "path_create_directory", path_remove_directory: "remove_directory", path_unlink_file: "unlink_file" }[im.name];
      fdget(0, R(right), 0, "r13");
      walk(1, 2, 0, "__wn0", "r13");
      P("mov edi, dword ptr [r13]"); P("lea rsi, [rip + __wn0]");
      if (im.name === "path_create_directory") { P("mov edx, 511"); sysk(SYS.mkdirat); }          // 0777
      else { P(`mov edx, ${im.name === "path_remove_directory" ? 0x200 : 0}`); sysk(SYS.unlinkat); }   // AT_REMOVEDIR
      ok();
      break;
    }
    case "path_filestat_get":
      a32("rbx", 2); a32("r12", 3); chk("rbx", "r12"); chkArg(4, 64);
      fdget(0, R("path_filestat_get"), 0, "r13");
      walk(2, 3, lkf, "__wn0", "r13");
      P("mov edi, dword ptr [r13]"); P("lea rsi, [rip + __wn0]"); P("lea rdx, [rip + __wst]"); P("mov r10d, 0x100"); sysk(SYS.fstatat);
      a32("rdi", 4); P("call __wfst"); ok();
      break;
    case "path_filestat_set_times":
      a32("rbx", 2); a32("r12", 3); chk("rbx", "r12");
      fdget(0, R("path_filestat_set_times"), 0, "r13");
      a32("rdx", 6); P("call __wfstf");                                  // uvwasi: tra fd trước, rồi mới kiểm cờ
      walk(2, 3, lkf, "__wn0", "r13");
      // Linux bỏ qua tra đường khi cả hai mốc là OMIT, uvwasi thì stat trước: stat để báo lỗi đường giống Node.
      P("mov edi, dword ptr [r13]"); P("lea rsi, [rip + __wn0]"); P("lea rdx, [rip + __wst]"); P("mov r10d, 0x100"); sysk(SYS.fstatat);
      a64("rdi", 4); a64("rsi", 5); a32("rdx", 6); P("call __wtimes");
      P("mov rdx, rax"); P("mov edi, dword ptr [r13]"); P("lea rsi, [rip + __wn0]"); P("mov r10d, 0x100"); sysk(SYS.utimensat); ok();
      break;
    case "path_link": case "path_rename": {
      // link: (fd cũ, cờ, đường cũ, độ dài, fd mới, đường mới, độ dài); rename: (fd cũ, đường cũ, độ dài, fd mới, đường mới, độ dài)
      const lk = im.name === "path_link", o = lk ? 1 : 0;
      a32("rbx", 1 + o); a32("r12", 2 + o); chk("rbx", "r12");
      a32("rbx", 4 + o); a32("r12", 5 + o); chk("rbx", "r12");
      const src = R(lk ? "link_source" : "rename_source"), dst = R(lk ? "link_target" : "rename_target");
      a32("rax", 0); a32("rcx", 3 + o); P("cmp eax, ecx"); P(`jne ${l("two")}`);
      fdget(0, src | dst, 0, "r13"); P("mov rbx, r13"); P(`jmp ${l("got")}`);
      Lb(l("two")); fdget(0, src, 0, "r13"); fdget(3 + o, dst, 0, "rbx");
      Lb(l("got"));
      walk(1 + o, 2 + o, lk ? lkf : 0, "__wn0", "r13");
      walk(4 + o, 5 + o, 0, "__wn1", "rbx");
      P("mov edi, dword ptr [r13]"); P("lea rsi, [rip + __wn0]"); P("mov edx, dword ptr [rbx]"); P("lea r10, [rip + __wn1]"); P("xor r8d, r8d");
      sysk(lk ? SYS.linkat : SYS.renameat2); ok();
      break;
    }
    case "path_readlink":
      // (fd, đường, độ dài, buf, buf_len, nơi ghi bufused). Như uvwasi: đích dài >= buf_len thì 42; chép rồi đặt byte 0 sau.
      a32("rbx", 1); a32("r12", 2); chk("rbx", "r12");
      a32("rbx", 3); a32("r12", 4); chk("rbx", "r12"); chkArg(5, 4);
      fdget(0, R("readlink"), 0, "r13");
      walk(1, 2, 2, "__wn0", "r13");
      P("mov edi, dword ptr [r13]"); P("lea rsi, [rip + __wn0]"); P("lea rdx, [rip + __wl]"); P("mov r10d, 4096"); sysk(SYS.readlinkat);
      a32("r12", 4); P("cmp rax, r12"); P("jae __wf42");
      a32("rdi", 3); P("add rdi, r15"); P("lea rsi, [rip + __wl]"); P("mov rcx, rax"); P("rep movsb"); P("mov byte ptr [rdi], 0");
      put32(5, "eax"); ok();
      break;
    case "path_symlink":
      // (đích, độ dài đích, fd, đường mới, độ dài). Đích bắt đầu "/" thì 63 (perm); đích chuẩn hoá vượt ra ngoài thì 76.
      a32("rbx", 0); a32("r12", 1); chk("rbx", "r12");
      a32("rbx", 3); a32("r12", 4); chk("rbx", "r12");
      fdget(2, R("symlink"), 0, "r13");
      a32("rbx", 0); a32("r12", 1);
      P("test r12, r12"); P(`jz ${l("lex")}`); P("cmp byte ptr [r15 + rbx], 47"); P("je __wf63");
      Lb(l("lex")); P("mov rdi, rbx"); P("mov rsi, r12"); P("call __wprep");
      P("lea rdi, [rip + __wn0]"); P("lea rsi, [r15 + rbx]"); P("xor ecx, ecx");   // chép văn bản đích tới byte 0 đầu tiên
      Lb(l("cp")); P("cmp rcx, r12"); P(`jae ${l("cpd")}`); P("movzx eax, byte ptr [rsi + rcx]"); P("test eax, eax"); P(`jz ${l("cpd")}`);
      P("mov byte ptr [rdi + rcx], al"); P("inc rcx"); P(`jmp ${l("cp")}`);
      Lb(l("cpd")); P("mov byte ptr [rdi + rcx], 0");
      walk(3, 4, 0, "__wn1", "r13");
      P("lea rdi, [rip + __wn0]"); P("mov esi, dword ptr [r13]"); P("lea rdx, [rip + __wn1]"); sysk(SYS.symlinkat); ok();
      break;
    case "path_open": {
      // (fd thư mục, cờ tra, đường, độ dài, oflags, quyền gốc, quyền kế thừa, fdflags, nơi ghi fd). Theo uvwasi_path_open.
      // [__wloc] = cờ open, [__wloc + 8] = fd mới, [__wloc + 16] = loại tệp
      a32("rbx", 2); a32("r12", 3); chk("rbx", "r12"); chkArg(8, 4);
      a64("rbx", 5); a64("r12", 6); a32("r8", 4); P("movzx r8d, r8w"); a32("r9", 7); P("movzx r9d, r9w");
      P("xor r10d, r10d"); P(`test rbx, ${R("read", "readdir")}`); P("setne r10b");                              // r10 = đọc
      P("xor r11d, r11d"); P(`test rbx, ${R("datasync", "write", "allocate", "fd_filestat_set_size")}`); P("setne r11b");   // r11 = ghi
      P("xor eax, eax"); P("test r11, r11"); P(`jz ${l("m")}`); P("mov eax, 1"); P("test r10, r10"); P(`jz ${l("m")}`); P("mov eax, 2");
      Lb(l("m")); P(`mov ecx, ${R("path_open")}`); P("mov rdx, rbx"); P("or rdx, r12");   // rcx cần ở gốc, rdx cần ở kế thừa
      const flag = (reg, b, oflag, nb, ni, n) => bit(reg, b, () => { P(`or eax, ${oflag}`); if (nb) P(`or ecx, ${nb}`); if (ni) P(`or edx, ${ni}`); }, n);
      flag("r8d", 1, O.CREAT, R("path_create_file"), 0, 0); flag("r8d", 2, O.DIRECTORY, 0, 0, 1); flag("r8d", 4, O.EXCL, 0, 0, 2);
      flag("r8d", 8, O.TRUNC, R("path_filestat_set_size"), 0, 3);
      flag("r9d", 1, O.APPEND, 0, 0, 4); flag("r9d", 2, O.DSYNC, 0, R("datasync"), 5); flag("r9d", 4, O.NONBLOCK, 0, 0, 6);
      flag("r9d", 8, O.SYNC, 0, R("sync"), 7); flag("r9d", 16, O.SYNC, 0, R("sync"), 8);
      P("test r11, r11"); P(`jz ${l("s")}`); P(`test eax, ${O.APPEND | O.TRUNC}`); P(`jnz ${l("s")}`); P(`or edx, ${R("seek")}`);
      Lb(l("s")); P("mov qword ptr [rip + __wloc], rax");
      a32("rdi", 0); P("mov rsi, rcx"); P("call __wfd"); P("mov r13, rax");
      walk(2, 3, lkf, "__wn0", "r13");
      P("mov edi, dword ptr [r13]"); P("lea rsi, [rip + __wn0]"); P("mov rdx, qword ptr [rip + __wloc]"); P(`or edx, ${O.NOFOLLOW | O.CLOEXEC}`); P("mov r10d, 438");   // 0666
      sysk(SYS.openat); P("mov qword ptr [rip + __wtf], rax"); P("mov qword ptr [rip + __wloc + 8], rax");   // fd mới nằm ở ô tự đóng tới khi vào bảng
      P("mov edi, eax"); P("call __wftype"); P("mov qword ptr [rip + __wloc + 16], rax");
      P("cmp eax, 3"); P(`je ${l("isdir")}`);
      a32("rcx", 4); P("test ecx, 2"); P("jnz __wf54");                   // O_DIRECTORY mà không phải thư mục
      P("lea rdi, [rip + __wn0]"); P("xor ecx, ecx");
      Lb(l("sl")); P("cmp byte ptr [rdi + rcx], 0"); P(`je ${l("sle")}`); P("inc rcx"); P(`jmp ${l("sl")}`);
      Lb(l("sle")); P("cmp byte ptr [rdi + rcx - 1], 47"); P("je __wf54");
      Lb(l("isdir"));
      P("mov edi, dword ptr [rip + __wloc + 16]"); P("mov esi, dword ptr [rip + __wloc + 8]"); P("mov edx, dword ptr [rip + __wloc]"); P("and edx, 3"); P("call __wrights");
      P("test ecx, ecx"); P("jnz __wf28");
      a64("rcx", 5); P("and rax, rcx"); P("mov rbx, rax"); a64("rcx", 6); P("and rdx, rcx"); P("mov r12, rdx");
      P("call __wfdnew");                                                // eax = số fd, rdx = ô
      P("mov ecx, dword ptr [rip + __wloc + 8]"); lin("ecx"); P("mov ecx, dword ptr [rip + __wloc + 16]"); P("mov byte ptr [rdx + 5], cl");
      P("mov qword ptr [rdx + 8], rbx"); P("mov qword ptr [rdx + 16], r12"); P("mov qword ptr [rdx + 24], 0");
      P("mov qword ptr [rip + __wtf], -1");                              // fd đã thuộc bảng: thôi tự đóng
      put32(8, "eax"); ok();
      break;
    }
    case "poll_oneoff":
      emitPoll(P, Lb, l, a32, chkArg, put32, sysk, ok);
      break;
    case "proc_raise":
      a32("rax", 0); P("movzx eax, al");                                 // signal là u8 bên uvwasi
      P("cmp eax, 30"); P("ja __wf52");
      P("lea rcx, [rip + __wsig]"); P("movzx ebx, byte ptr [rcx + rax]"); P("test ebx, ebx"); P("jz __wf52");
      sysk(SYS.getpid); P("mov rdi, rax"); P("mov esi, ebx"); sysk(SYS.kill); ok();
      break;
    case "sock_accept":
      a32("rax", 1); P("movzx eax, ax"); P("test eax, 0xfffb"); P("jnz __wf58");
      fdget(0, RIGHTS.SOCKET_BASE, 0, "r13");
      chkArg(2, 4);                                                      // sau cờ và fd như thứ tự Node, trước accept4
      P("mov edi, dword ptr [r13]"); P("xor esi, esi"); P("xor edx, edx"); P("mov r10d, 0x80000");   // SOCK_CLOEXEC
      a32("rax", 1); bit("eax", 4, () => P("or r10d, 0x800"), 0);       // FDFLAGS_NONBLOCK -> SOCK_NONBLOCK
      sysk(SYS.accept4); P("mov qword ptr [rip + __wtf], rax"); P("mov qword ptr [rip + __wloc + 8], rax");
      P("mov edi, eax"); P("call __wftype"); P("mov qword ptr [rip + __wloc + 16], rax");
      P("call __wfdnew");
      P("mov ecx, dword ptr [rip + __wloc + 8]"); lin("ecx"); P("mov ecx, dword ptr [rip + __wloc + 16]"); P("mov byte ptr [rdx + 5], cl");
      P(`mov qword ptr [rdx + 8], ${RIGHTS.SOCKET_BASE}`); P(`mov qword ptr [rdx + 16], ${RIGHTS.ALL}`); P("mov qword ptr [rdx + 24], 0");
      P("mov qword ptr [rip + __wtf], -1");
      put32(2, "eax"); ok();
      break;
    case "sock_recv": case "sock_send": {
      // recv: (fd, iovs, số, ri_flags, nơi ghi số byte, nơi ghi ro_flags); send: (fd, iovs, số, si_flags, nơi ghi số byte)
      const rv = im.name === "sock_recv";
      a32("rbx", 1); a32("r12", 2);
      P("mov rdi, rbx"); P("lea rsi, [r12*8]"); P("call __wchk");
      chkArg(4, 4); if (rv) chkArg(5, 4);
      P("mov rdi, rbx"); P("mov rsi, r12"); P("call __wchkbufs");
      P("test r12, r12"); P("jz __wf28");                                // 0 iovec: con trỏ rỗng bên uvwasi -> 28
      a32("rax", 3); P("movzx eax, ax"); P("test eax, eax"); P(`jnz ${rv ? "__wf58" : "__wf28"}`);
      fdget(0, RIGHTS.SOCKET_BASE, 0, "r13");
      // msghdr ở __wmsg: name 0, namelen 0, iov, iovlen (tối đa 1024), control 0, controllen 0, flags 0
      P("lea rdi, [rip + __iov]"); P("xor ecx, ecx"); P("cmp r12, 1024"); P(`jb ${l("n")}`); P("mov r12d, 1024");
      Lb(l("n"));
      Lb(l("fill")); P("cmp rcx, r12"); P(`jae ${l("go")}`);
      P("lea rax, [r15 + rbx]"); P("mov edx, dword ptr [rax + rcx*8]"); P("mov esi, dword ptr [rax + rcx*8 + 4]"); P("add rdx, r15");
      P("mov r8, rcx"); P("shl r8, 4"); P("mov qword ptr [rdi + r8], rdx"); P("mov qword ptr [rdi + r8 + 8], rsi"); P("inc rcx"); P(`jmp ${l("fill")}`);
      Lb(l("go")); P("lea rsi, [rip + __wmsg]");
      P("mov qword ptr [rsi], 0"); P("mov qword ptr [rsi + 8], 0"); P("mov qword ptr [rsi + 16], rdi"); P("mov qword ptr [rsi + 24], r12");
      P("mov qword ptr [rsi + 32], 0"); P("mov qword ptr [rsi + 40], 0"); P("mov qword ptr [rsi + 48], 0");
      P("mov edi, dword ptr [r13]"); P(`mov edx, ${rv ? 0 : 0x4000}`); sysk(rv ? SYS.recvmsg : SYS.sendmsg);   // MSG_NOSIGNAL khi gửi
      put32(4, "eax");
      if (rv) { P("mov eax, dword ptr [rip + __wmsg + 48]"); P("shr eax, 5"); P("and eax, 1"); a32("rcx", 5); P("mov word ptr [r15 + rcx], ax"); }   // MSG_TRUNC -> 1
      ok();
      break;
    }
    case "sock_shutdown":
      a32("rax", 1); P("movzx eax, al"); P("test eax, 0xfd"); P("jnz __wf58");   // chỉ SHUT_WR (2); 1 (RD) như Node: 58
      fdget(0, RIGHTS.SOCKET_BASE, 0, "r13");
      a32("rax", 1); P("test eax, 2"); P(`jz ${l("ok")}`);
      P("mov edi, dword ptr [r13]"); P("mov esi, 1"); sysk(SYS.shutdown);
      Lb(l("ok")); ok();
      break;
    default: throw new Error(`hàm nhập ${im.name} chưa hỗ trợ`);
  }
}

// poll_oneoff(in, out, n, nơi ghi nevents). Như ARM64: ppoll; n = 0 -> 28, loại lạ -> 28, fd sai -> sự kiện lỗi 8,
// thiếu quyền -> trả 76; đồng hồ id > 3 -> 28, ABSTIME đổi ra khoảng chờ theo chính đồng hồ đó; ghi đủ n ô sự kiện.
// rbx = in, r12 = out, r13 = n. Lượt 1: r8 = số fd, r9 = ô đăng ký, r10 = địa chỉ ô; [__wloc] = có đồng hồ,
// [__wloc + 8] = khoảng chờ nhỏ nhất (ns), [__wloc + 16] = userdata của nó, [__wloc + 24] = có fd sai, [__wloc + 32] = số fd sẵn sàng.
function emitPoll(P, Lb, l, a32, chkArg, put32, sysk, ok) {
  a32("rbx", 0); a32("r12", 1); a32("r13", 2);
  P("mov rdi, rbx"); P("imul rsi, r13, 48"); P("call __wchk");
  P("mov rdi, r12"); P("mov rsi, r13"); P("shl rsi, 5"); P("call __wchk");
  chkArg(3, 4);
  P("test r13, r13"); P("jz __wf28");
  for (const o of [0, 8, 16, 24]) P(`mov qword ptr [rip + __wloc + ${o}], 0`);
  P("xor r8d, r8d"); P("xor r9d, r9d");
  Lb(l("p1")); P("cmp r9, r13"); P(`jae ${l("p1d")}`);
  P("imul r10, r9, 48"); P("add r10, rbx"); P("add r10, r15");     // r10 = ô đăng ký
  P("movzx eax, byte ptr [r10 + 8]");
  P("test eax, eax"); P(`jz ${l("clk")}`); P("cmp eax, 2"); P("ja __wf28");
  // fd: quyền POLL_FD_READWRITE + READ (loại 1) hoặc WRITE (loại 2)
  P(`mov esi, ${2 ** RB.poll + 2 ** RB.read}`); P("cmp eax, 1"); P(`je ${l("q")}`); P(`mov esi, ${2 ** RB.poll + 2 ** RB.write}`);
  Lb(l("q")); P(`cmp r8, ${NPOLL}`); P("jae __wf48");
  P("mov edi, dword ptr [r10 + 16]"); P("xor edx, edx"); P("call __wfdsoft");
  P("lea r11, [rip + __wpfd]"); P("lea r11, [r11 + r8*8]");
  P("test rax, rax"); P(`jnz ${l("fdok")}`);
  P("mov eax, ecx"); P("cmp eax, 8"); P("jne __wfail");              // thiếu quyền (76): trả luôn
  P("mov dword ptr [r11], -1"); P("mov dword ptr [r11 + 4], 0"); P("mov qword ptr [rip + __wloc + 24], 1"); P(`jmp ${l("fdn")}`);
  Lb(l("fdok")); P("mov eax, dword ptr [rax]"); P("mov dword ptr [r11], eax");
  P("mov ecx, 1"); P("cmp byte ptr [r10 + 8], 1"); P(`je ${l("in")}`); P("mov ecx, 4");   // POLLIN / POLLOUT
  Lb(l("in")); P("mov dword ptr [r11 + 4], ecx");
  Lb(l("fdn")); P("inc r8"); P(`jmp ${l("p1n")}`);
  Lb(l("clk"));
  P("mov edi, dword ptr [r10 + 16]"); P("cmp edi, 3"); P("ja __wf28");
  P("mov rdx, qword ptr [r10 + 24]"); P("test byte ptr [r10 + 40], 1"); P(`jz ${l("rel")}`);
  P("lea rsi, [rip + __ts]"); sysk(SYS.clock_gettime);
  P("imul rax, qword ptr [rip + __ts], 1000000000"); P("add rax, qword ptr [rip + __ts + 8]");
  P("sub rdx, rax"); P(`jae ${l("rel")}`); P("xor edx, edx");          // hạn đã qua: chờ 0
  Lb(l("rel"));
  P("cmp qword ptr [rip + __wloc], 0"); P(`je ${l("take")}`); P("cmp rdx, qword ptr [rip + __wloc + 8]"); P(`jae ${l("p1n")}`);
  Lb(l("take")); P("mov qword ptr [rip + __wloc], 1"); P("mov qword ptr [rip + __wloc + 8], rdx"); P("mov rax, qword ptr [r10]"); P("mov qword ptr [rip + __wloc + 16], rax");
  Lb(l("p1n")); P("inc r9"); P(`jmp ${l("p1")}`);
  Lb(l("p1d"));
  // chờ: có fd sai -> 0; có đồng hồ -> khoảng nhỏ nhất; không có -> chờ mãi
  P("mov qword ptr [rip + __wts], 0"); P("mov qword ptr [rip + __wts + 8], 0");
  P("lea rdx, [rip + __wts]"); P("cmp qword ptr [rip + __wloc + 24], 0"); P(`jne ${l("wait")}`);
  P("cmp qword ptr [rip + __wloc], 0"); P(`je ${l("inf")}`);
  P("mov rax, qword ptr [rip + __wloc + 8]"); P("mov ecx, 1000000000"); P("xor edx, edx"); P("div rcx");
  P("mov qword ptr [rip + __wts], rax"); P("mov qword ptr [rip + __wts + 8], rdx"); P("lea rdx, [rip + __wts]"); P(`jmp ${l("wait")}`);
  Lb(l("inf")); P("xor edx, edx");
  Lb(l("wait")); P("lea rdi, [rip + __wpfd]"); P("mov rsi, r8"); P("xor r10d, r10d"); P("mov r8d, 8"); sysk(SYS.ppoll);
  P("mov qword ptr [rip + __wloc + 32], rax");                         // số fd sẵn sàng
  // lượt 2: ghi sự kiện fd theo thứ tự đăng ký. r8 = ô đăng ký, r10 = ô pollfd, r11 = số sự kiện, eax = error, r9d = cờ
  P("xor r8d, r8d"); P("xor r10d, r10d"); P("xor r11d, r11d");
  Lb(l("p2")); P("cmp r8, r13"); P(`jae ${l("p2d")}`);
  P("imul rsi, r8, 48"); P("add rsi, rbx"); P("add rsi, r15"); P("movzx edi, byte ptr [rsi + 8]"); P("test edi, edi"); P(`jz ${l("p2n")}`);
  P("lea rax, [rip + __wpfd]"); P("lea rax, [rax + r10*8]"); P("inc r10");
  P("movzx ecx, word ptr [rax + 4]"); P("movzx edx, word ptr [rax + 6]"); P("xor eax, eax"); P("xor r9d, r9d");
  P("test ecx, ecx"); P(`jnz ${l("valid")}`); P("mov eax, 8"); P(`jmp ${l("emit")}`);
  Lb(l("valid")); P("test edx, 32"); P(`jz ${l("nv")}`); P("mov eax, 8"); P(`jmp ${l("emit")}`);      // POLLNVAL
  Lb(l("nv")); P("test edx, 8"); P(`jz ${l("ne")}`); P("mov eax, 29"); P(`jmp ${l("emit")}`);         // POLLERR
  Lb(l("ne")); P("test edx, 16"); P(`jz ${l("nh")}`); P("mov r9d, 1"); P(`jmp ${l("emit")}`);         // POLLHUP -> FD_READWRITE_HANGUP
  Lb(l("nh")); P("test edx, 1"); P(`jnz ${l("emit")}`); P("test edx, 4"); P(`jz ${l("p2n")}`);       // POLLIN | POLLOUT
  Lb(l("emit"));
  P("mov rcx, r11"); P("shl rcx, 5"); P("add rcx, r12"); P("add rcx, r15");
  P("mov rdx, qword ptr [rsi]"); P("mov qword ptr [rcx], rdx"); P("mov word ptr [rcx + 8], ax"); P("mov byte ptr [rcx + 10], dil");
  P("mov qword ptr [rcx + 16], 0"); P("mov word ptr [rcx + 24], r9w");
  P("inc r11");
  Lb(l("p2n")); P("inc r8"); P(`jmp ${l("p2")}`);
  Lb(l("p2d"));
  P("test r11, r11"); P(`jnz ${l("fill")}`); P("cmp qword ptr [rip + __wloc + 32], 0"); P(`jne ${l("fill")}`);
  P("cmp qword ptr [rip + __wloc], 0"); P(`je ${l("fill")}`);
  P("lea rcx, [r15 + r12]"); P("mov rdx, qword ptr [rip + __wloc + 16]"); P("mov qword ptr [rcx], rdx"); P("mov word ptr [rcx + 8], 0"); P("mov byte ptr [rcx + 10], 0");
  P("mov r11d, 1");
  Lb(l("fill")); P("mov r8, r11");
  Lb(l("z")); P("cmp r8, r13"); P(`jae ${l("zd")}`);
  P("mov rcx, r8"); P("shl rcx, 5"); P("add rcx, r12"); P("add rcx, r15"); P("mov qword ptr [rcx], 0"); P("mov word ptr [rcx + 8], 0"); P("mov byte ptr [rcx + 10], 0");
  P("inc r8"); P(`jmp ${l("z")}`);
  Lb(l("zd")); put32(3, "r11d"); ok();
}

// các hàm phụ thuần (không gọi hệ thống), dùng chung cho Linux và Windows (src/x64-wasi-win.js); nfd = số ô bảng fd.
// Mỗi bên tự có __wfail (eax = errno WASI) và vùng __fdt, __wb, __wdotsl.
function emitShared(P, Lb, L, nfd) {
  for (const e of [8, 28, 32, 37, 42, 44, 48, 52, 54, 57, 58, 63, 76]) { Lb(`__wf${e}`); P(`mov eax, ${e}`); P("jmp __wfail"); }
  Lb("__woob"); P("mov eax, 61"); P("jmp __wfail");
  // __wchk(rdi địa chỉ, rsi độ dài): như uvwasi_serdes_check_bounds: địa chỉ < cỡ và độ dài <= cỡ - địa chỉ
  Lb("__wchk"); P("cmp rdi, r14"); P("jae __woob"); P("mov rax, r14"); P("sub rax, rdi"); P("cmp rsi, rax"); P("ja __woob"); P("ret");
  // __wchkbufs(rdi mảng iovec, rsi số): từng vùng đệm
  { const lp = L(), dn = L();
    Lb("__wchkbufs"); P("xor ecx, ecx");
    Lb(lp); P("cmp rcx, rsi"); P(`jae ${dn}`); P("lea rax, [r15 + rdi]"); P("mov r8d, dword ptr [rax + rcx*8]"); P("mov r9d, dword ptr [rax + rcx*8 + 4]");
    P("cmp r8, r14"); P("jae __woob"); P("mov rax, r14"); P("sub rax, r8"); P("cmp r9, rax"); P("ja __woob"); P("inc rcx"); P(`jmp ${lp}`);
    Lb(dn); P("ret"); }
  // __wfd(edi fd, rsi quyền gốc cần, rdx quyền kế thừa cần) -> rax = ô; __wfdsoft: rax = 0 và ecx = errno khi lỗi.
  // Chỉ phá rax, rcx, rdi.
  for (const soft of [false, true]) {
    Lb(soft ? "__wfdsoft" : "__wfd");
    const s8 = L(), s76 = L(), e8 = soft ? s8 : "__wf8", e76 = soft ? s76 : "__wf76";
    P(`cmp rdi, ${nfd}`); P(`jae ${e8}`); P("lea rax, [rip + __fdt]"); P("shl rdi, 5"); P("add rax, rdi"); P("cmp byte ptr [rax + 4], 0"); P(`je ${e8}`);
    P("mov rcx, rsi"); P("and rcx, qword ptr [rax + 8]"); P("cmp rcx, rsi"); P(`jne ${e76}`);
    P("mov rcx, rdx"); P("and rcx, qword ptr [rax + 16]"); P("cmp rcx, rdx"); P(`jne ${e76}`); P("ret");
    if (soft) { Lb(s8); P("xor eax, eax"); P("mov ecx, 8"); P("ret"); Lb(s76); P("xor eax, eax"); P("mov ecx, 76"); P("ret"); }
  }
  // __wfstf(edx cờ fst): như VALIDATE_FSTFLAGS_OR_RETURN của uvwasi (cờ là u16)
  Lb("__wfstf");
  P("movzx edx, dx"); P("test edx, 0xfff0"); P("jnz __wf28");
  P("mov eax, edx"); P("and eax, 3"); P("cmp eax, 3"); P("je __wf28"); P("mov eax, edx"); P("and eax, 12"); P("cmp eax, 12"); P("je __wf28"); P("ret");
  // __wnorm(rdi nguồn, rsi độ dài, rdx đích) -> rax = độ dài: chuẩn hoá đường tương đối đúng cách uvwasi__normalize_path.
  // r8 = độ dài đích, r9 = vị trí đọc, r10 = có "/" cuối, r11 = đầu đoạn, rcx = độ dài đoạn, rbx, r12 tạm.
  { const [s1, s2, s3, s4, s5, s6, s7, s8, s9, s10, s11, s12, s13, s14, s20, s21, s22] = Array.from({ length: 17 }, L);
    Lb("__wnorm"); P("push rbx"); P("push r12");
    P("xor r8d, r8d"); P("xor r9d, r9d"); P("xor r10d, r10d");
    P("test rsi, rsi"); P(`jz ${s1}`); P("cmp byte ptr [rdi + rsi - 1], 47"); P("sete r10b");
    Lb(s1); P("cmp r9, rsi"); P(`jae ${s20}`);
    P("cmp byte ptr [rdi + r9], 47"); P(`jne ${s2}`); P("inc r9"); P(`jmp ${s1}`);
    Lb(s2); P("mov r11, r9");
    Lb(s3); P("cmp r9, rsi"); P(`jae ${s4}`); P("cmp byte ptr [rdi + r9], 47"); P(`je ${s4}`); P("inc r9"); P(`jmp ${s3}`);
    Lb(s4); P("mov rcx, r9"); P("sub rcx, r11"); P("movzx eax, byte ptr [rdi + r11]");
    P("cmp rcx, 1"); P(`jne ${s5}`); P("cmp eax, 46"); P(`je ${s1}`);                     // "."
    Lb(s5); P("cmp rcx, 2"); P(`jne ${s10}`); P("cmp eax, 46"); P(`jne ${s10}`); P("cmp byte ptr [rdi + r11 + 1], 46"); P(`jne ${s10}`);
    P("test r8, r8"); P(`jz ${s8}`);                                                  // "..": đích rỗng -> thêm ".."
    P("mov rbx, r8");
    Lb(s6); P("test rbx, rbx"); P(`jz ${s7}`); P("dec rbx"); P("cmp byte ptr [rdx + rbx], 47"); P(`jne ${s6}`); P("lea r12, [rbx + 1]"); P(`jmp ${s11}`);
    Lb(s7); P("xor r12d, r12d");
    Lb(s11); P("mov rax, r8"); P("sub rax, r12"); P("cmp rax, 2"); P(`jne ${s12}`);           // đoạn cuối là ".." -> thêm "/.."
    P("cmp byte ptr [rdx + r12], 46"); P(`jne ${s12}`); P("cmp byte ptr [rdx + r12 + 1], 46"); P(`je ${s8}`);
    Lb(s12); P("mov r8, rbx"); P(`jmp ${s1}`);                                         // còn lại: cắt tới "/" cuối
    Lb(s8); P("test r8, r8"); P(`jz ${s9}`); P("mov byte ptr [rdx + r8], 47"); P("inc r8");
    Lb(s9); P("mov byte ptr [rdx + r8], 46"); P("inc r8"); P("mov byte ptr [rdx + r8], 46"); P("inc r8"); P(`jmp ${s1}`);
    Lb(s10); P("test r8, r8"); P(`jz ${s13}`); P("mov byte ptr [rdx + r8], 47"); P("inc r8");
    Lb(s13); P("xor ebx, ebx");
    Lb(s14); P("cmp rbx, rcx"); P(`jae ${s1}`); P("lea rax, [r11 + rbx]"); P("movzx eax, byte ptr [rdi + rax]"); P("mov byte ptr [rdx + r8], al"); P("inc r8"); P("inc rbx"); P(`jmp ${s14}`);
    Lb(s20); P("test r8, r8"); P(`jnz ${s21}`); P("mov byte ptr [rdx], 46"); P("mov r8d, 1");
    Lb(s21); P("test r10, r10"); P(`jz ${s22}`); P("cmp byte ptr [rdx + r8 - 1], 47"); P(`je ${s22}`); P("mov byte ptr [rdx + r8], 47"); P("inc r8");
    Lb(s22); P("mov rax, r8"); P("pop r12"); P("pop rbx"); P("ret"); }
  // __wdd(rax độ dài đường ở __wb): bắt đầu bằng đoạn ".." (vượt khỏi thư mục gốc) thì 76
  { const s = L();
    Lb("__wdd"); P("cmp rax, 2"); P(`jb ${s}`); P("cmp word ptr [rip + __wb], 0x2e2e"); P(`jne ${s}`);
    P("cmp rax, 2"); P("je __wf76"); P("cmp byte ptr [rip + __wb + 2], 47"); P("je __wf76");
    Lb(s); P("ret"); }
  // __wprep(rdi địa chỉ đường trong bộ nhớ, rsi độ dài) -> rax = độ dài đường đã chuẩn hoá ở __wb.
  // Như uvwasi__resolve_path: rỗng 28, tuyệt đối 76, byte 0 trước byte cuối 28 (byte 0 ở cuối thì bỏ), vượt ra ngoài 76.
  { const lp = L(), e = L(), g = L();
    Lb("__wprep");
    P("test rsi, rsi"); P("jz __wf28"); P("lea rdi, [r15 + rdi]"); P("cmp byte ptr [rdi], 47"); P("je __wf76");
    P("lea rcx, [rsi - 1]"); P("xor edx, edx");
    Lb(lp); P("cmp rdx, rcx"); P(`jae ${e}`); P("cmp byte ptr [rdi + rdx], 0"); P("je __wf28"); P("inc rdx"); P(`jmp ${lp}`);
    Lb(e); P("cmp byte ptr [rdi + rcx], 0"); P(`jne ${g}`); P("mov rsi, rcx"); P("test rsi, rsi"); P(`jnz ${g}`);
    P("lea rdi, [rip + __wdotsl]"); P("mov esi, 2");                  // "\0" = thư mục đó, có "/"
    Lb(g); P("cmp rsi, 4095"); P("ja __wf37");
    P("lea rdx, [rip + __wb]"); P("call __wnorm"); P("call __wdd"); P("ret"); }
}

// các hàm phụ dùng chung, và __winit (gọi một lần lúc khởi động)
function emitHelpers(out, dirs) {
  const P = s => out.push("    " + s), Lb = s => out.push(s + ":");
  let n = 0; const L = () => `.Lwh${n++}`;
  Lb("__wenter");                                                     // ghi rsp của khung (trước lệnh call) vào __wfp, xoá 3 ô fd tạm
  P("lea rax, [rsp + 8]"); P("mov qword ptr [rip + __wfp], rax"); P("mov rax, -1");
  for (const o of [0, 8, 16]) P(`mov qword ptr [rip + __wtf + ${o}], rax`);
  P("ret");
  Lb("__werr");                                                       // rax = -errno Linux
  { const io = L(); P("neg rax"); P(`cmp rax, ${ERRMAP.length - 1}`); P(`ja ${io}`); P("lea rcx, [rip + __errmap]"); P("movzx eax, byte ptr [rcx + rax]"); P("jmp __wfail");
    Lb(io); P("mov eax, 29"); }
  Lb("__wfail");
  P("mov rsp, qword ptr [rip + __wfp]");
  Lb("__wret");                                                       // eax = errno WASI, rsp = khung hàm nhập
  P("mov ebx, eax");
  for (const o of [0, 8, 16]) { const s = L(); P(`mov rdi, qword ptr [rip + __wtf + ${o}]`); P("test rdi, rdi"); P(`js ${s}`); P("mov eax, 3"); P("syscall"); Lb(s); }
  P("mov qword ptr [rbp], rbx");
  ["rdi", "rsi", "r13", "r12", "rbp", "rbx"].forEach(r => P(`pop ${r}`)); P("ret");
  emitShared(P, Lb, L, NFD);
  // __wfdnew -> eax = ô trống nhỏ nhất, rdx = địa chỉ ô; hết thì 33 (mfile)
  { const lp = L(), full = L(), got = L();
    Lb("__wfdnew"); P("lea rcx, [rip + __fdt]"); P("xor eax, eax");
    Lb(lp); P(`cmp eax, ${NFD}`); P(`jae ${full}`); P("mov rdx, rax"); P("shl rdx, 5"); P("add rdx, rcx"); P("cmp byte ptr [rdx + 4], 0"); P(`je ${got}`); P("inc eax"); P(`jmp ${lp}`);
    Lb(full); P("mov eax, 33"); P("jmp __wfail");
    Lb(got); P("ret"); }
  // __wmode: eax = st_mode -> eax = loại tệp WASI (bảng __wmt theo 4 bit loại); chỉ phá rcx
  Lb("__wmode"); P("shr eax, 12"); P("and eax, 15"); P("lea rcx, [rip + __wmt]"); P("movzx eax, byte ptr [rcx + rax]"); P("ret");
  // __wftype(edi fd Linux) -> eax = loại WASI (như uvwasi__get_filetype_by_fd: ổ cắm UDP là DGRAM 5)
  { const dg = L(), st = L(), dn = L();
    Lb("__wftype"); P("push rbx"); P("mov ebx, edi");
    P("lea rsi, [rip + __wst]"); P(`mov eax, ${SYS.fstat}`); P("syscall"); P("cmp rax, -4095"); P("jae __werr");
    P(`mov eax, dword ptr [rip + __wst + ${ST_MODE}]`); P("mov edx, eax"); P("and edx, 0xf000"); P("call __wmode");
    P("cmp edx, 0xc000"); P(`jne ${dn}`);
    P("lea r10, [rip + __wsk]"); P("mov dword ptr [r10 + 8], 16");    // getsockopt(SOL_SOCKET, SO_TYPE)
    P("mov edi, ebx"); P("mov esi, 1"); P("mov edx, 3"); P("lea r8, [r10 + 8]"); P(`mov eax, ${SYS.getsockopt}`); P("syscall");
    P("test rax, rax"); P(`jnz ${st}`); P("cmp dword ptr [rip + __wsk], 2"); P(`jne ${st}`);
    P("mov dword ptr [rip + __wsk + 8], 128"); P("mov edi, ebx"); P("lea rsi, [rip + __wsk + 16]"); P("lea rdx, [rip + __wsk + 8]"); P(`mov eax, ${SYS.getsockname}`); P("syscall");
    P("test rax, rax"); P(`jnz ${st}`); P("movzx eax, word ptr [rip + __wsk + 16]"); P("cmp eax, 2"); P(`je ${dg}`); P("cmp eax, 10"); P(`jne ${st}`);
    Lb(dg); P("mov eax, 5"); P("pop rbx"); P("ret");
    Lb(st); P("mov eax, 6");
    Lb(dn); P("pop rbx"); P("ret"); }
  // __wrights(edi loại, esi fd Linux, edx chế độ truy cập 0/1/2) -> rax gốc, rdx kế thừa, ecx = 0 hoặc 28 (loại lạ)
  { const [c1, c2, c3, c4, c5, c6, c7, c8, c9, c10] = Array.from({ length: 10 }, L);
    Lb("__wrights"); P("mov r8d, edx"); P("mov r9d, esi"); P("xor ecx, ecx");
    P("cmp edi, 4"); P(`jne ${c1}`); P(`mov eax, ${RIGHTS.FILE_BASE}`); P("xor edx, edx"); P(`jmp ${c8}`);
    Lb(c1); P("cmp edi, 3"); P(`jne ${c2}`); P(`mov eax, ${RIGHTS.DIR_BASE}`); P(`mov edx, ${RIGHTS.DIR_INH}`); P(`jmp ${c8}`);
    Lb(c2); P("cmp edi, 5"); P(`je ${c3}`); P("cmp edi, 6"); P(`jne ${c4}`);
    Lb(c3); P(`mov eax, ${RIGHTS.SOCKET_BASE}`); P(`mov edx, ${RIGHTS.ALL}`); P(`jmp ${c8}`);
    Lb(c4); P("cmp edi, 2"); P(`jne ${c5}`);
    P("mov edi, r9d"); P("mov esi, 0x5401"); P("lea rdx, [rip + __wtio]"); P(`mov eax, ${SYS.ioctl}`); P("syscall"); P("xor ecx, ecx");   // TCGETS: là tty?
    P("test rax, rax"); P(`jnz ${c6}`); P(`mov eax, ${RIGHTS.TTY_BASE}`); P("xor edx, edx"); P(`jmp ${c8}`);
    Lb(c5); P("cmp edi, 1"); P(`je ${c6}`); P("test edi, edi"); P(`jnz ${c7}`); P("mov ecx, 28"); P("ret");
    Lb(c6); P(`mov eax, ${RIGHTS.ALL}`); P(`mov edx, ${RIGHTS.ALL}`); P(`jmp ${c8}`);
    Lb(c7); P("xor eax, eax"); P("xor edx, edx");
    Lb(c8); P("test r8d, r8d"); P(`jnz ${c9}`); P("and rax, -65");         // chỉ đọc: bỏ quyền write (bit 6)
    Lb(c9); P("cmp r8d, 1"); P(`jne ${c10}`); P("and rax, -3");           // chỉ ghi: bỏ quyền read (bit 1)
    Lb(c10); P("ret"); }
  // __wfst(edi địa chỉ đích): struct stat ở __wst -> filestat WASI (64 byte; byte 17..23 không đụng, như Node)
  Lb("__wfst");
  P("lea rdi, [r15 + rdi]"); P("lea rsi, [rip + __wst]");
  P("mov rax, qword ptr [rsi]"); P("mov qword ptr [rdi], rax"); P("mov rax, qword ptr [rsi + 8]"); P("mov qword ptr [rdi + 8], rax");
  P(`mov eax, dword ptr [rsi + ${ST_MODE}]`); P("call __wmode"); P("mov byte ptr [rdi + 16], al");
  P(`mov rax, qword ptr [rsi + ${ST_NLINK}]`); P("mov qword ptr [rdi + 24], rax"); P("mov rax, qword ptr [rsi + 48]"); P("mov qword ptr [rdi + 32], rax");
  for (const [s, d] of [[72, 40], [88, 48], [104, 56]]) { P(`imul rax, qword ptr [rsi + ${s}], 1000000000`); P(`add rax, qword ptr [rsi + ${s + 8}]`); P(`mov qword ptr [rdi + ${d}], rax`); }
  P("ret");
  // __wtimes(rdi atim, rsi mtim, edx cờ) -> rax = __wts (2 timespec cho utimensat): NOW -> UTIME_NOW, không đặt -> UTIME_OMIT
  Lb("__wtimes");
  P("mov r8d, edx"); P("lea r9, [rip + __wts]"); P("mov r10d, 1000000000");
  for (const [v, set, now, off] of [["rdi", 0, 1, 0], ["rsi", 2, 3, 16]]) {
    const ln = L(), ls = L(), lw = L();
    P(`test r8d, ${1 << now}`); P(`jnz ${ln}`); P(`test r8d, ${1 << set}`); P(`jnz ${ls}`);
    P(`mov qword ptr [r9 + ${off}], 0`); P(`mov qword ptr [r9 + ${off + 8}], 0x3ffffffe`); P(`jmp ${lw}`);
    Lb(ln); P(`mov qword ptr [r9 + ${off}], 0`); P(`mov qword ptr [r9 + ${off + 8}], 0x3fffffff`); P(`jmp ${lw}`);
    Lb(ls); P(`mov rax, ${v}`); P("xor edx, edx"); P("div r10"); P(`mov qword ptr [r9 + ${off}], rax`); P(`mov qword ptr [r9 + ${off + 8}], rdx`);
    Lb(lw);
  }
  P("mov rax, r9"); P("ret");
  // __wrw(edi fd, esi mảng iovec, edx số, ecx số lời gọi hệ thống, r8 offset): gom iovec 32 bit thành iovec Linux,
  // mỗi lần tối đa 1024 (IOV_MAX); lần nào làm ít hơn đã xin thì dừng. Lỗi khi đã chuyển được một phần: báo phần đó
  // (như bước 1). Trả rax = tổng byte. r9 = fd, rbx = iovec kế tiếp, r12 = số iovec, r13 = mảng iovec;
  // trên ngăn xếp: [rsp] tổng, [rsp + 8] offset, [rsp + 16] số lời gọi.
  { const ch = L(), fl = L(), go = L(), fa = L(), dn = L();
    Lb("__wrw"); P("push rbx"); P("push r12"); P("push r13"); P("sub rsp, 24");
    P("mov qword ptr [rsp], 0"); P("mov qword ptr [rsp + 8], r8"); P("mov qword ptr [rsp + 16], rcx");
    P("mov r9d, edi"); P("mov r13d, esi"); P("mov r12d, edx"); P("xor ebx, ebx");
    Lb(ch); P("cmp rbx, r12"); P(`jae ${dn}`); P("xor edx, edx"); P("xor eax, eax");   // rdx = số iovec lần này, rax = số byte xin
    Lb(fl); P("cmp rbx, r12"); P(`jae ${go}`); P("cmp rdx, 1024"); P(`jae ${go}`);
    P("lea rcx, [r15 + r13]"); P("mov edi, dword ptr [rcx + rbx*8]"); P("mov esi, dword ptr [rcx + rbx*8 + 4]"); P("add rdi, r15");
    P("mov rcx, rdx"); P("shl rcx, 4"); P("lea r8, [rip + __iov]"); P("add rcx, r8"); P("mov qword ptr [rcx], rdi"); P("mov qword ptr [rcx + 8], rsi");
    P("add rax, rsi"); P("inc rdx"); P("inc rbx"); P(`jmp ${fl}`);
    Lb(go); P("push rax");
    P("mov edi, r9d"); P("lea rsi, [rip + __iov]"); P("mov r10, qword ptr [rsp + 16]"); P("xor r8d, r8d"); P("mov rax, qword ptr [rsp + 24]"); P("syscall");
    P("pop rcx");
    P("cmp rax, -4095"); P(`jae ${fa}`);
    P("add qword ptr [rsp], rax"); P("add qword ptr [rsp + 8], rax"); P("cmp rax, rcx"); P(`jb ${dn}`); P(`jmp ${ch}`);
    Lb(fa); P("cmp qword ptr [rsp], 0"); P(`jne ${dn}`); P("jmp __werr");
    Lb(dn); P("mov rax, qword ptr [rsp]"); P("add rsp, 24"); P("pop r13"); P("pop r12"); P("pop rbx"); P("ret"); }
  // __wwalk(rdi địa chỉ đường, rsi độ dài, edx cờ, rcx nơi ghi tên, r8d fd Linux của thư mục gốc).
  // Đi từng đoạn; đoạn đã kiểm (không phải liên kết) ghép dần vào nơi ghi. Liên kết: đích tuyệt đối 76, ghép đích
  // + phần còn lại, chuẩn hoá lại tính từ gốc, vượt ra 76, đi lại từ đầu; quá 31 lần 32 (loop) như uvwasi.
  // rbx = vị trí trong __wb, r12 = độ dài __wb, r13 = độ dài phần đã nhận; [__wk] cờ, [__wk + 8] nơi ghi,
  // [__wk + 16] fd gốc, [__wk + 24] số lần theo liên kết, [__wk + 32] vị trí ghi. Trong một đoạn: rdi = __wb,
  // rsi = nơi ghi, r11 = đầu đoạn, rcx = độ dài đoạn, r8 = có "/" sau đoạn, r9 = đoạn cuối, rax = vị trí ghi.
  { const [w1, w2, w3, w4, w5, w6, w7, w8, w9, f1, k1, k2, k3, k4, k5, k6, k7] = Array.from({ length: 17 }, L);
    Lb("__wwalk"); P("push rbx"); P("push r12"); P("push r13");
    P("mov qword ptr [rip + __wk], rdx"); P("mov qword ptr [rip + __wk + 8], rcx"); P("mov qword ptr [rip + __wk + 16], r8");
    P("call __wprep"); P("mov r12, rax"); P("xor ebx, ebx"); P("xor r13d, r13d"); P("mov qword ptr [rip + __wk + 24], 0");
    Lb(".Lwk_seg");
    P("lea rdi, [rip + __wb]"); P("mov rsi, qword ptr [rip + __wk + 8]"); P("mov r11, rbx");
    Lb(w1); P("cmp rbx, r12"); P(`jae ${w2}`); P("cmp byte ptr [rdi + rbx], 47"); P(`je ${w2}`); P("inc rbx"); P(`jmp ${w1}`);
    Lb(w2); P("mov rcx, rbx"); P("sub rcx, r11"); P("xor r8d, r8d"); P("cmp rbx, r12"); P(`jae ${w3}`); P("mov r8d, 1"); P("inc rbx");
    Lb(w3); P("xor r9d, r9d"); P("cmp rbx, r12"); P("setae r9b");
    P("mov rax, r13"); P("test r13, r13"); P(`jz ${w4}`); P("mov byte ptr [rsi + rax], 47"); P("inc rax");
    Lb(w4); P("xor edx, edx");
    Lb(w5); P("cmp rdx, rcx"); P(`jae ${w6}`); P("lea r10, [r11 + rdx]"); P("movzx r10d, byte ptr [rdi + r10]"); P("mov byte ptr [rsi + rax], r10b"); P("inc rax"); P("inc rdx"); P(`jmp ${w5}`);
    Lb(w6); P("cmp rcx, 1"); P(`jne ${w7}`); P("cmp byte ptr [rdi + r11], 46"); P("je .Lwk_fin");   // "." (cả đường là ".")
    Lb(w7); P("test r9, r9"); P("jz .Lwk_chk"); P("test byte ptr [rip + __wk], 1"); P("jnz .Lwk_chk");
    P("test r8, r8"); P("jz .Lwk_fin"); P("test byte ptr [rip + __wk], 2"); P("jnz .Lwk_chk"); P("jmp .Lwk_fin");
    Lb(".Lwk_chk");
    P("mov byte ptr [rsi + rax], 0"); P("mov qword ptr [rip + __wk + 32], rax");
    P("mov rdi, qword ptr [rip + __wk + 16]"); P("lea rdx, [rip + __wl]"); P("mov r10d, 4096"); P(`mov eax, ${SYS.readlinkat}`); P("syscall");
    P("cmp rax, -4095"); P("jb .Lwk_link");
    P("cmp rax, -22"); P(`je ${w8}`); P("cmp rax, -2"); P(`je ${w9}`); P("jmp __werr");
    Lb(w8); P("mov rax, qword ptr [rip + __wk + 32]"); P("test r9, r9"); P("jnz .Lwk_fin"); P("mov r13, rax"); P("jmp .Lwk_seg");   // không phải liên kết: nhận đoạn này
    Lb(w9); P("mov rax, qword ptr [rip + __wk + 32]"); P("test r9, r9"); P("jnz .Lwk_fin"); P("jmp __wf44");                     // đoạn giữa không có
    Lb(".Lwk_fin");
    P("test r8, r8"); P(`jz ${f1}`); P("mov byte ptr [rsi + rax], 47"); P("inc rax");
    Lb(f1); P("mov byte ptr [rsi + rax], 0");
    P("pop r13"); P("pop r12"); P("pop rbx"); P("ret");
    Lb(".Lwk_link");                                                   // rax = độ dài đích ở __wl; rsi, r8 còn nguyên sau syscall
    P("inc qword ptr [rip + __wk + 24]"); P("cmp qword ptr [rip + __wk + 24], 32"); P("jae __wf32");
    P("mov r10, rax"); P("lea rdx, [rip + __wl]"); P("cmp byte ptr [rdx], 47"); P("je __wf76");
    P("lea rcx, [rip + __wt]"); P("xor eax, eax"); P("xor r11d, r11d");
    Lb(k1); P("cmp r11, r13"); P(`jae ${k2}`); P("movzx edi, byte ptr [rsi + r11]"); P("mov byte ptr [rcx + rax], dil"); P("inc rax"); P("inc r11"); P(`jmp ${k1}`);
    Lb(k2); P("test r13, r13"); P(`jz ${k3}`); P("mov byte ptr [rcx + rax], 47"); P("inc rax");
    Lb(k3); P("xor r11d, r11d");
    Lb(k4); P("cmp r11, r10"); P(`jae ${k5}`); P("movzx edi, byte ptr [rdx + r11]"); P("mov byte ptr [rcx + rax], dil"); P("inc rax"); P("inc r11"); P(`jmp ${k4}`);
    Lb(k5); P("test r8, r8"); P(`jz ${k7}`); P("mov byte ptr [rcx + rax], 47"); P("inc rax"); P("mov r11, rbx"); P("lea rdx, [rip + __wb]");
    Lb(k6); P("cmp r11, r12"); P(`jae ${k7}`); P("movzx edi, byte ptr [rdx + r11]"); P("mov byte ptr [rcx + rax], dil"); P("inc rax"); P("inc r11"); P(`jmp ${k6}`);
    Lb(k7); P("mov rdi, rcx"); P("mov rsi, rax"); P("lea rdx, [rip + __wb]"); P("call __wnorm");
    P("mov r12, rax"); P("call __wdd"); P("cmp r12, 4095"); P("ja __wf37");
    P("xor ebx, ebx"); P("xor r13d, r13d"); P("jmp .Lwk_seg"); }
  // __winit: bảng fd lúc khởi động. Bỏ qua SIGPIPE (ghi vào ống đã đóng trả 64 như Node); stdio 0..2 (fstat được thì
  // vào bảng với quyền theo loại, chế độ đọc ghi); thư mục mở sẵn 3, 4, ... (mở không được: báo stderr, thoát 71).
  { const lp = L(), nx = L(), dn = L();
    Lb("__winit"); P("push rbx"); P("push r12");
    P("mov edi, 13"); P("lea rsi, [rip + __sigign]"); P("xor edx, edx"); P("mov r10d, 8"); P(`mov eax, ${SYS.rt_sigaction}`); P("syscall");
    P("xor ebx, ebx");
    Lb(lp); P("cmp ebx, 3"); P(`jae ${dn}`);
    P("mov edi, ebx"); P("lea rsi, [rip + __wst]"); P(`mov eax, ${SYS.fstat}`); P("syscall"); P("cmp rax, -4095"); P(`jae ${nx}`);
    P("mov edi, ebx"); P("call __wftype"); P("mov r12d, eax"); P("mov edi, eax"); P("mov esi, ebx"); P("mov edx, 2"); P("call __wrights");
    P("test ecx, ecx"); P(`jnz ${nx}`);
    P("lea rcx, [rip + __fdt]"); P("mov rdi, rbx"); P("shl rdi, 5"); P("add rcx, rdi");
    P("mov dword ptr [rcx], ebx"); P("mov byte ptr [rcx + 4], 1"); P("mov byte ptr [rcx + 5], r12b"); P("mov qword ptr [rcx + 8], rax"); P("mov qword ptr [rcx + 16], rdx");
    Lb(nx); P("inc ebx"); P(`jmp ${lp}`);
    Lb(dn);
    let nameOff = 0;
    dirs.forEach((d, j) => {
      P("mov rdi, -100"); P(`lea rsi, [rip + __wph${j}]`); P(`mov edx, ${O.DIRECTORY | O.CLOEXEC}`); P("xor r10d, r10d"); P(`mov eax, ${SYS.openat}`); P("syscall");
      P("cmp rax, -4095"); P(`jae .Lwi_bad${j}`);
      P(`lea rcx, [rip + __fdt + ${(3 + j) * 32}]`); P("mov dword ptr [rcx], eax"); P("mov byte ptr [rcx + 4], 1"); P("mov byte ptr [rcx + 6], 1");
      P("mov byte ptr [rcx + 5], 3"); P(`mov qword ptr [rcx + 8], ${RIGHTS.DIR_BASE}`); P(`mov qword ptr [rcx + 16], ${RIGHTS.DIR_INH}`);
      P(`mov dword ptr [rcx + 24], ${nameOff}`); P(`mov dword ptr [rcx + 28], ${d.guest.length}`);
      nameOff += d.guest.length;
    });
    P("pop r12"); P("pop rbx"); P("ret");
    dirs.forEach((d, j) => {
      Lb(`.Lwi_bad${j}`);
      P("mov edi, 2"); P(`lea rsi, [rip + __wpm${j}]`); P(`mov edx, ${30 + d.host.length}`); P(`mov eax, ${SYS.write}`); P("syscall");
      P("mov edi, 71"); P("mov eax, 231"); P("syscall");
    });
  }
}

// dữ liệu (thêm vào phần dữ liệu của bước 1: __sigign, __errmap) và vùng trống
function wasiData(out, dirs) {
  const bytes = b => b.length ? [`    .byte ${[...b].join(", ")}`] : [];
  out.push("__wsig:", `    .byte ${SIGMAP.join(", ")}`, "__wdotsl:", "    .byte 46, 47",
    // st_mode >> 12: FIFO 1 -> 6, CHR 2 -> 2, DIR 4 -> 3, BLK 6 -> 1, REG 8 -> 4, LNK 10 -> 7, SOCK 12 -> 6
    "__wmt:", "    .byte 0, 6, 2, 0, 3, 0, 1, 0, 4, 0, 7, 0, 6, 0, 0, 0",
    // d_type: FIFO 1 -> 0, CHR 2 -> 2, DIR 4 -> 3, BLK 6 -> 1, REG 8 -> 4, LNK 10 -> 7, SOCK 12 -> 6
    "__wdtt:", "    .byte 0, 0, 2, 0, 3, 0, 1, 0, 4, 0, 7, 0, 6, 0, 0, 0");
  out.push("__wpren:", ...bytes(Buffer.concat(dirs.map(d => d.guest))), "    .byte 0");
  dirs.forEach((d, j) => {
    out.push(`__wph${j}:`, ...bytes(d.host), "    .byte 0");
    out.push(`__wpm${j}:`, ...bytes(Buffer.concat([Buffer.from("wasi: khong mo duoc thu muc "), d.host, Buffer.from("\n")])));
  });
  out.push("    .p2align 3");
}
function wasiBss(out) {
  const z = (name, n, al = 3) => out.push(`    .p2align ${al}`, `${name}:`, `    .zero ${n}`);
  z("__fdt", NFD * 32, 4); z("__wfp", 8); z("__wtf", 24); z("__wloc", 40); z("__wk", 40); z("__wst", 144, 4); z("__wts", 32);
  z("__wtio", 64); z("__wsk", 160); z("__wmsg", 64); z("__wb", 12352); z("__wt", 12352); z("__wl", 4104); z("__wn0", 4104); z("__wn1", 4104);
  z("__wdents", 8192); z("__wpfd", NPOLL * 8);
}

module.exports = { emitOne, emitHelpers, emitShared, wasiData, wasiBss, LEGACY, SYS, O };
