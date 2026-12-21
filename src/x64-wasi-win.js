// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// WASI preview1 cho x86-64 trên Windows, bước 2: 37 hàm dùng bảng fd (9 hàm còn lại ở src/x64-wasi.js). Gọi kernel32.
// Windows không có thư mục mở sẵn ở bản này, nên bảng fd chỉ có 3 ô (stdio). Thứ tự kiểm lỗi chép đúng bản Linux
// (src/x64-wasi-linux.js) để cùng một lời gọi sai thì trả cùng mã; chỗ Windows không có tương đương thì trả mã chuẩn:
//   - path_*, fd_readdir: không có thư mục nào nên sau các bước kiểm như Linux là 54 (notdir), như Linux với stdio.
//   - fd_fdstat_set_flags: cờ 0 thì 0, cờ khác 52 (nosys); fd_fdstat_get: cờ luôn 0; fd_advise: kiểm xong trả 0.
//   - sock_*: không dùng ws2_32; tay cầm là ống hay thiết bị ký tự thì 57 (notsock), ổ cắm thật thì 52.
//   - proc_raise: SIGINT, SIGQUIT, SIGKILL, SIGTERM kết thúc tiến trình với mã 1 (như uv_kill của libuv), còn lại 52.
//   - poll_oneoff: không có hàm chờ chung cho mọi loại tay cầm, nên hỏi từng tay cầm rồi ngủ 1 ms (Sleep) và hỏi lại.
//     Ghi luôn sẵn sàng; đọc: tệp và thiết bị ký tự không phải cửa sổ lệnh luôn sẵn sàng, ống dùng PeekNamedPipe,
//     cửa sổ lệnh dùng GetNumberOfConsoleInputEvents (đếm cả sự kiện chuột, cỡ cửa sổ: chỉ gần đúng). Tay cầm loại ống mà
//     không phải ống (ổ cắm thật, PeekNamedPipe báo lỗi 1): sự kiện đọc mang lỗi 58 (notsup). Đầu ống chỉ ghi
//     (PeekNamedPipe báo lỗi 5, như stderr là ống do Node tạo): đọc không bao giờ sẵn sàng, không ghi sự kiện (như poll
//     POLLIN trên đầu ghi của ống ở Linux), trước đây báo lỗi 63.
// Mã lỗi Windows -> errno WASI theo bảng uv_translate_sys_error của libuv rồi sang WASI (__wmap).
//
// Bảng fd (__fdt, 3 ô 32 byte) cùng chỗ với Linux ở các trường dùng chung: +4 đang dùng, +5 loại tệp WASI,
// +7 là cửa sổ lệnh, +8 quyền gốc, +16 quyền kế thừa, +24 tay cầm Windows (qword).
// Cách gọi: hàm nhập cất rbx, rbp, r12, r13, rsi, rdi; rbp = ô tham số; r13 thường là ô fd. winCall phá rbx nên giá trị
// lâu dài để ở r12, r13, rsi, rdi (Win64 giữ các thanh ghi này). Lỗi ở mọi độ sâu nhảy __wfail (eax = errno WASI).
"use strict";
const { RIGHTS, RB } = require("./arm64-wasi.js");
const LX = require("./x64-wasi-linux.js");

const NFD = 3, NPOLL = 4096, EPOCH = "116444736000000000";
const R = (...names) => names.reduce((a, n) => { if (!(n in RB)) throw new Error("quyền lạ " + n); return a + 2 ** RB[n]; }, 0);
const r32 = r => ({ rax: "eax", rcx: "ecx", rdx: "edx", rsi: "esi", rdi: "edi", rbx: "ebx", r8: "r8d", r9: "r9d", r12: "r12d", r13: "r13d" })[r];
// các hàm kernel32 mà bước 2 cần thêm
const K32_WIN = ["CloseHandle", "FlushFileBuffers", "GetFileType", "GetConsoleMode", "GetFileInformationByHandle", "GetFileInformationByHandleEx",
  "SetFileInformationByHandle", "SetFilePointerEx", "GetFileSizeEx", "PeekNamedPipe", "GetNamedPipeInfo", "GetNumberOfConsoleInputEvents", "Sleep"];
// lỗi Windows -> errno WASI: INVALID_FUNCTION -> EISDIR, ACCESS_DENIED -> EPERM, INVALID_HANDLE -> EBADF, NOT_SUPPORTED -> ENOTSUP,
// INVALID_PARAMETER -> EINVAL, BROKEN_PIPE, NO_DATA, PIPE_NOT_CONNECTED -> EPIPE, DISK_FULL -> ENOSPC, NEGATIVE_SEEK -> EINVAL
// (như _lseeki64 của C runtime); mã khác -> EIO
const WMAP = [[1, 31], [5, 63], [6, 8], [50, 58], [87, 28], [109, 64], [112, 51], [131, 28], [232, 64], [233, 64]];

// gọi một hàm Windows: canh 16 byte, chừa 32 byte trống + tối đa 4 đối số trên ngăn xếp (rbx giữ rsp cũ)
const winCall = (P, fn, setup) => { P("mov rbx, rsp"); P("and rsp, -16"); P("sub rsp, 64"); if (setup) setup(); P(`call qword ptr [rip + __imp_${fn}]`); P("mov rsp, rbx"); };

function emitOne(im, i, out) {
  const P = s => out.push("    " + s), Lb = s => out.push(s + ":"), l = s => `.Lw${i}_${s}`;
  const wc = (fn, setup) => winCall(P, fn, setup);
  const a32 = (r, k) => P(`mov ${r32(r)}, dword ptr [rbp + ${8 * k}]`);
  const a64 = (r, k) => P(`mov ${r}, qword ptr [rbp + ${8 * k}]`);
  const ok = () => { P("xor eax, eax"); P("jmp __wret"); };
  const chk = (a, len) => { P(`mov rdi, ${a}`); P(`mov rsi, ${len}`); P("call __wchk"); };
  const chkArg = (k, len) => { a32("rdi", k); P(`mov esi, ${len}`); P("call __wchk"); };
  const fdget = (k, base, inh, dst) => { a32("rdi", k); P(`mov esi, ${base}`); P(`mov edx, ${inh || 0}`); P("call __wfd"); P(`mov ${dst}, rax`); };
  const put32 = (k, src) => { a32("rcx", k); P(`mov dword ptr [r15 + rcx], ${src}`); };
  const bit = (reg, b, set, n) => { P(`test ${reg}, ${b}`); P(`jz ${l("b" + n)}`); set(); Lb(l("b" + n)); };
  const must = () => { P("test eax, eax"); P("jz __wwerr"); };                  // hàm Windows trả FALSE: lỗi
  const H = "mov rcx, qword ptr [r13 + 24]";
  // đường (tham số kp, kl): chuẩn hoá và kiểm như Linux (rỗng, tuyệt đối, byte 0, vượt ra ngoài); không có thư mục
  // nào nên đường hợp lệ thì sau đó là 54, như Linux với fd không phải thư mục (openat, fstatat... trả ENOTDIR)
  const path = (kp, kl) => { a32("rdi", kp); a32("rsi", kl); P("call __wprep"); };

  out.push(`f${i}:`, `    // nhập ${im.module}.${im.name} (Windows)`);
  ["rbx", "rbp", "r12", "r13", "rsi", "rdi"].forEach(r => P(`push ${r}`));
  P("mov rbp, rdi"); P("call __wenter");
  switch (im.name) {
    case "fd_read": case "fd_write": case "fd_pread": case "fd_pwrite": {
      // Kiểm như Linux. Mỗi iovec một lần ReadFile/WriteFile (bỏ iovec rỗng), làm ít hơn đã xin thì dừng.
      // pread/pwrite: OVERLAPPED mang offset; Windows dời vị trí tệp sau lần đọc ghi đó nên cất vị trí rồi trả lại (như libuv).
      // rsi = tổng byte, rdi = iovec kế tiếp; [__wloc] vị trí cũ, [__wloc + 8] có trả lại, [__wloc + 16] offset hiện tại.
      const pos = im.name === "fd_pread" || im.name === "fd_pwrite", wr = im.name.endsWith("write"), nk = pos ? 4 : 3;
      a32("rbx", 1); a32("r12", 2);
      P("mov rdi, rbx"); P("lea rsi, [r12*8]"); P("call __wchk");
      chkArg(nk, 4);
      P("mov rdi, rbx"); P("mov rsi, r12"); P("call __wchkbufs");
      if (pos) { a64("rax", 3); P("test rax, rax"); P("js __wf28"); }
      fdget(0, (wr ? R("write") : R("read")) + (pos ? R("seek") : 0), 0, "r13");
      if (pos) {
        P("mov qword ptr [rip + __wloc + 8], 0");
        wc("SetFilePointerEx", () => { P(H); P("xor edx, edx"); P("lea r8, [rip + __wloc]"); P("mov r9d, 1"); });
        P("test eax, eax"); P(`jz ${l("np")}`); P("mov qword ptr [rip + __wloc + 8], 1");
        Lb(l("np")); a64("rax", 3); P("mov qword ptr [rip + __wloc + 16], rax");
      }
      P("xor esi, esi"); P("xor edi, edi");
      Lb(l("next")); P("mov eax, dword ptr [rbp + 16]"); P("cmp rdi, rax"); P(`jae ${l("done")}`);
      if (pos) { P("lea r8, [rip + __wov]"); P("mov rcx, qword ptr [rip + __wloc + 16]"); P("xor eax, eax");
        P("mov qword ptr [r8], rax"); P("mov qword ptr [r8 + 8], rax"); P("mov qword ptr [r8 + 16], rcx"); P("mov qword ptr [r8 + 24], rax"); }
      P("mov ecx, dword ptr [rbp + 8]"); P("add rcx, r15"); P("mov edx, dword ptr [rcx + rdi*8]"); P("mov eax, dword ptr [rcx + rdi*8 + 4]");
      P("inc rdi"); P("test eax, eax"); P(`jz ${l("next")}`); P("mov dword ptr [rip + __wlen], eax");
      wc(wr ? "WriteFile" : "ReadFile", () => { P("add rdx, r15"); P("mov r8d, eax"); P(H); P("lea r9, [rip + __wn]"); P("mov dword ptr [r9], 0");
        if (pos) { P("lea rax, [rip + __wov]"); P("mov qword ptr [rsp + 32], rax"); } else P("mov qword ptr [rsp + 32], 0"); });
      P("test eax, eax"); P(`jz ${l("fail")}`);
      P("mov eax, dword ptr [rip + __wn]"); P("add rsi, rax"); if (pos) P("add qword ptr [rip + __wloc + 16], rax");
      P("cmp eax, dword ptr [rip + __wlen]"); P(`jb ${l("done")}`); P(`jmp ${l("next")}`);
      // Đọc: ống bị đóng (109) hoặc hết tệp (38) là hết dữ liệu. Đã chuyển được một phần thì báo phần đó.
      // Tay cầm không mở để đọc/ghi (5) trả 8 như Linux (EBADF).
      Lb(l("fail")); wc("GetLastError");
      if (!wr) { P("cmp eax, 109"); P(`je ${l("done")}`); P("cmp eax, 38"); P(`je ${l("done")}`); }
      P("test rsi, rsi"); P(`jnz ${l("done")}`);
      P("mov r12d, 8"); P("cmp eax, 5"); P(`je ${l("err")}`); P("call __wmap"); P("mov r12d, eax");
      Lb(l("err"));
      if (pos) { P("cmp qword ptr [rip + __wloc + 8], 0"); P(`je ${l("e2")}`);
        wc("SetFilePointerEx", () => { P(H); P("mov rdx, qword ptr [rip + __wloc]"); P("xor r8d, r8d"); P("xor r9d, r9d"); }); Lb(l("e2")); }
      P("mov eax, r12d"); P("jmp __wret");
      Lb(l("done"));
      if (pos) { P("cmp qword ptr [rip + __wloc + 8], 0"); P(`je ${l("nr")}`);
        wc("SetFilePointerEx", () => { P(H); P("mov rdx, qword ptr [rip + __wloc]"); P("xor r8d, r8d"); P("xor r9d, r9d"); }); Lb(l("nr")); }
      put32(nk, "esi"); ok();
      break;
    }
    case "fd_close":                                                      // lỗi đóng: giữ ô, trả lỗi (như Linux)
      fdget(0, 0, 0, "r13"); wc("CloseHandle", () => P(H)); must(); P("mov byte ptr [r13 + 4], 0"); ok();
      break;
    case "fd_datasync": case "fd_sync":
      fdget(0, R(im.name === "fd_sync" ? "sync" : "datasync"), 0, "r13"); wc("FlushFileBuffers", () => P(H)); must(); ok();
      break;
    case "fd_fdstat_get":
      chkArg(1, 24); fdget(0, 0, 0, "r13");
      a32("rdx", 1); P("add rdx, r15");
      P("movzx eax, byte ptr [r13 + 5]"); P("mov byte ptr [rdx], al"); P("mov word ptr [rdx + 2], 0");
      P("mov rax, qword ptr [r13 + 8]"); P("mov qword ptr [rdx + 8], rax"); P("mov rax, qword ptr [r13 + 16]"); P("mov qword ptr [rdx + 16], rax"); ok();
      break;
    case "fd_fdstat_set_flags":                                         // không đổi được cờ của tay cầm đang mở: cờ 0 (như lúc mở) thì xong, còn lại 52
      fdget(0, R("fdstat_set_flags"), 0, "r13"); a32("rax", 1); P("test eax, 31"); P("jnz __wf52"); ok();
      break;
    case "fd_fdstat_set_rights":
      fdget(0, 0, 0, "r13");
      a64("rax", 1); P("mov rcx, rax"); P("and rcx, qword ptr [r13 + 8]"); P("cmp rcx, rax"); P("jne __wf76");
      a64("rdx", 2); P("mov rcx, rdx"); P("and rcx, qword ptr [r13 + 16]"); P("cmp rcx, rdx"); P("jne __wf76");
      P("mov qword ptr [r13 + 8], rax"); P("mov qword ptr [r13 + 16], rdx"); ok();
      break;
    case "fd_filestat_get":
      // tệp: số ổ đĩa, số tệp, số liên kết, cỡ (GetFileInformationByHandle); mốc truy cập, sửa, đổi (FileBasicInfo).
      // Ống, thiết bị ký tự: chỉ loại và nlink 1, còn lại 0. Byte 17..23 không đụng (như Linux).
      chkArg(1, 64); fdget(0, R("fd_filestat_get"), 0, "r13");
      a32("r12", 1); P("add r12, r15");
      P("movzx eax, byte ptr [r13 + 5]"); P("mov byte ptr [r12 + 16], al"); P("cmp eax, 4"); P(`jne ${l("sp")}`);
      wc("GetFileInformationByHandle", () => { P(H); P("lea rdx, [rip + __wbuf]"); }); must();
      P("mov eax, dword ptr [rip + __wbuf + 28]"); P("mov qword ptr [r12], rax");
      for (const [hi, lo, d] of [[44, 48, 8], [32, 36, 32]]) { P(`mov eax, dword ptr [rip + __wbuf + ${hi}]`); P("shl rax, 32"); P(`mov ecx, dword ptr [rip + __wbuf + ${lo}]`); P("or rax, rcx"); P(`mov qword ptr [r12 + ${d}], rax`); }
      P("mov eax, dword ptr [rip + __wbuf + 40]"); P("mov qword ptr [r12 + 24], rax");
      wc("GetFileInformationByHandleEx", () => { P(H); P("xor edx, edx"); P("lea r8, [rip + __wbuf]"); P("mov r9d, 40"); }); must();
      P(`movabs rcx, ${EPOCH}`);
      for (const [s, d] of [[8, 40], [16, 48], [24, 56]]) { P(`mov rax, qword ptr [rip + __wbuf + ${s}]`); P("sub rax, rcx"); P("imul rax, rax, 100"); P(`mov qword ptr [r12 + ${d}], rax`); }
      ok();
      Lb(l("sp")); P("xor eax, eax");
      for (const d of [0, 8, 32, 40, 48, 56]) P(`mov qword ptr [r12 + ${d}], rax`);
      P("mov qword ptr [r12 + 24], 1"); ok();
      break;
    case "fd_filestat_set_size":
      fdget(0, R("fd_filestat_set_size"), 0, "r13");
      a64("rax", 1); P("test rax, rax"); P("js __wf28"); P("mov qword ptr [rip + __wpos], rax");
      wc("SetFileInformationByHandle", () => { P(H); P("mov edx, 6"); P("lea r8, [rip + __wpos]"); P("mov r9d, 8"); }); must(); ok();   // FileEndOfFileInfo
      break;
    case "fd_filestat_set_times":
      // FILE_BASIC_INFO: mốc 0 là không đổi; NOW lấy giờ hệ thống; mốc đặt = ns / 100 + mốc 1601
      a32("rdx", 3); P("call __wfstf");
      fdget(0, R("fd_filestat_set_times"), 0, "r13");
      a32("r12", 3); P("lea rdi, [rip + __wbuf]"); P("xor eax, eax"); P("mov ecx, 5"); P("rep stosq");
      for (const [k, set, now, off] of [[1, 0, 1, 8], [2, 2, 3, 16]]) {
        P(`test r12d, ${1 << now}`); P(`jz ${l("s" + k)}`); wc("GetSystemTimeAsFileTime", () => P(`lea rcx, [rip + __wbuf + ${off}]`)); P(`jmp ${l("d" + k)}`);
        Lb(l("s" + k)); P(`test r12d, ${1 << set}`); P(`jz ${l("d" + k)}`);
        a64("rax", k); P("xor edx, edx"); P("mov ecx, 100"); P("div rcx"); P(`movabs rcx, ${EPOCH}`); P("add rax, rcx"); P(`mov qword ptr [rip + __wbuf + ${off}], rax`);
        Lb(l("d" + k));
      }
      wc("SetFileInformationByHandle", () => { P(H); P("xor edx, edx"); P("lea r8, [rip + __wbuf]"); P("mov r9d, 40"); }); must(); ok();   // FileBasicInfo
      break;
    case "fd_prestat_get": chkArg(1, 8); fdget(0, 0, 0, "r13"); P("jmp __wf28"); break;              // không có thư mục mở sẵn
    case "fd_prestat_dir_name": a32("rbx", 1); a32("r12", 2); chk("rbx", "r12"); fdget(0, 0, 0, "r13"); P("jmp __wf8"); break;
    case "fd_seek": case "fd_tell": {
      const sk = im.name === "fd_seek", ko = sk ? 3 : 1;
      chkArg(ko, 8); fdget(0, R(sk ? "seek" : "tell"), 0, "r13");
      if (sk) { a32("rdx", 2); P("movzx edx, dl"); P("cmp edx, 2"); P("ja __wf28"); P("mov r12d, edx"); }   // whence: cùng số với FILE_BEGIN/CURRENT/END
      wc("SetFilePointerEx", () => { P(H); if (sk) { a64("rdx", 1); P("mov r9d, r12d"); } else { P("xor edx, edx"); P("mov r9d, 1"); } P("lea r8, [rip + __wpos]"); });
      must(); a32("rcx", ko); P("mov rax, qword ptr [rip + __wpos]"); P("mov qword ptr [r15 + rcx], rax"); ok();
      break;
    }
    case "fd_advise":
      a32("rax", 3); P("movzx eax, al"); P("cmp eax, 5"); P("ja __wf28"); fdget(0, R("advise"), 0, "r13"); ok();
      break;
    case "fd_allocate":
      // như Linux: cỡ hiện tại (tệp: GetFileSizeEx; loại khác 0), nhỏ hơn offset + len (cộng không dấu, tràn thì quay vòng) thì kéo dài
      fdget(0, R("allocate"), 0, "r13");
      P("xor eax, eax"); P("cmp byte ptr [r13 + 5], 4"); P(`jne ${l("sz")}`);
      wc("GetFileSizeEx", () => { P(H); P("lea rdx, [rip + __wpos]"); }); must(); P("mov rax, qword ptr [rip + __wpos]");
      Lb(l("sz")); P("mov r12, rax"); a64("rcx", 1); a64("rax", 2); P("add rcx, rax"); P("cmp r12, rcx"); P(`jae ${l("ok")}`);
      P("mov qword ptr [rip + __wpos], rcx");
      wc("SetFileInformationByHandle", () => { P(H); P("mov edx, 6"); P("lea r8, [rip + __wpos]"); P("mov r9d, 8"); }); must();
      Lb(l("ok")); ok();
      break;
    case "fd_renumber":
      a32("rax", 0); a32("rcx", 1); P("cmp eax, ecx"); P(`jne ${l("go")}`); ok();
      Lb(l("go"));
      fdget(0, 0, 0, "r12"); fdget(1, 0, 0, "r13");
      wc("CloseHandle", () => P(H)); must();
      for (const o of [0, 8, 16, 24]) { P(`mov rax, qword ptr [r12 + ${o}]`); P(`mov qword ptr [r13 + ${o}], rax`); }
      P("mov byte ptr [r12 + 4], 0"); ok();
      break;
    case "fd_readdir":
      a32("rbx", 1); a32("r12", 2); chk("rbx", "r12"); chkArg(4, 4); fdget(0, R("readdir"), 0, "r13"); P("jmp __wf54");
      break;
    case "path_create_directory": case "path_remove_directory": case "path_unlink_file": {
      a32("rbx", 1); a32("r12", 2); chk("rbx", "r12");
      const right = { path_create_directory: "path_create_directory", path_remove_directory: "remove_directory", path_unlink_file: "unlink_file" }[im.name];
      fdget(0, R(right), 0, "r13"); path(1, 2); P("jmp __wf54");
      break;
    }
    case "path_filestat_get":
      a32("rbx", 2); a32("r12", 3); chk("rbx", "r12"); chkArg(4, 64);
      fdget(0, R("path_filestat_get"), 0, "r13"); path(2, 3); P("jmp __wf54");
      break;
    case "path_filestat_set_times":
      a32("rbx", 2); a32("r12", 3); chk("rbx", "r12");
      fdget(0, R("path_filestat_set_times"), 0, "r13"); a32("rdx", 6); P("call __wfstf"); path(2, 3); P("jmp __wf54");
      break;
    case "path_link": case "path_rename": {
      const lk = im.name === "path_link", o = lk ? 1 : 0;
      a32("rbx", 1 + o); a32("r12", 2 + o); chk("rbx", "r12");
      a32("rbx", 4 + o); a32("r12", 5 + o); chk("rbx", "r12");
      const src = R(lk ? "link_source" : "rename_source"), dst = R(lk ? "link_target" : "rename_target");
      a32("rax", 0); a32("rcx", 3 + o); P("cmp eax, ecx"); P(`jne ${l("two")}`);
      fdget(0, src | dst, 0, "r13"); P(`jmp ${l("got")}`);
      Lb(l("two")); fdget(0, src, 0, "r13"); fdget(3 + o, dst, 0, "r12");
      // đường cũ: Linux hỏi nhân ngay ở đoạn giữa (hay đoạn cuối khi theo liên kết) và trả 54 trước khi xét đường mới
      Lb(l("got")); a32("rdi", 1 + o); a32("rsi", 2 + o); if (lk) { a32("rdx", 1); P("and edx, 1"); P("or edx, 2"); } else P("xor edx, edx"); P("call __wnodir");
      path(4 + o, 5 + o); P("jmp __wf54");
      break;
    }
    case "path_readlink":
      a32("rbx", 1); a32("r12", 2); chk("rbx", "r12");
      a32("rbx", 3); a32("r12", 4); chk("rbx", "r12"); chkArg(5, 4);
      fdget(0, R("readlink"), 0, "r13"); path(1, 2); P("jmp __wf54");
      break;
    case "path_symlink":
      a32("rbx", 0); a32("r12", 1); chk("rbx", "r12");
      a32("rbx", 3); a32("r12", 4); chk("rbx", "r12");
      fdget(2, R("symlink"), 0, "r13");
      a32("rbx", 0); a32("r12", 1);
      P("test r12, r12"); P(`jz ${l("lex")}`); P("cmp byte ptr [r15 + rbx], 47"); P("je __wf63");
      Lb(l("lex")); P("mov rdi, rbx"); P("mov rsi, r12"); P("call __wprep");
      path(3, 4); P("jmp __wf54");
      break;
    case "path_open": {
      // quyền cần ở fd thư mục tính như Linux (cờ tạo, cắt, đồng bộ, nối), rồi đi đường như Linux; không có thư mục: 54
      a32("rbx", 2); a32("r12", 3); chk("rbx", "r12"); chkArg(8, 4);
      a64("rbx", 5); a64("r12", 6); a32("r8", 4); P("movzx r8d, r8w"); a32("r9", 7); P("movzx r9d, r9w");
      P("xor r11d, r11d"); P(`test rbx, ${R("datasync", "write", "allocate", "fd_filestat_set_size")}`); P("setne r11b");
      P("xor eax, eax"); P(`mov ecx, ${R("path_open")}`); P("mov rdx, rbx"); P("or rdx, r12");
      const flag = (reg, b, nb, ni, n) => bit(reg, b, () => { if (nb) P(`or ecx, ${nb}`); if (ni) P(`or edx, ${ni}`); if (b === 8 && reg === "r8d" || b === 1 && reg === "r9d") P(`or eax, 1`); }, n);
      flag("r8d", 1, R("path_create_file"), 0, 0); flag("r8d", 8, R("path_filestat_set_size"), 0, 3);
      flag("r9d", 1, 0, 0, 4); flag("r9d", 2, 0, R("datasync"), 5); flag("r9d", 8, 0, R("sync"), 7); flag("r9d", 16, 0, R("sync"), 8);
      P("test r11, r11"); P(`jz ${l("s")}`); P("test eax, eax"); P(`jnz ${l("s")}`); P(`or edx, ${R("seek")}`);   // ghi mà không nối, không cắt: cần seek
      Lb(l("s")); a32("rdi", 0); P("mov rsi, rcx"); P("call __wfd"); P("mov r13, rax");
      path(2, 3); P("jmp __wf54");
      break;
    }
    case "poll_oneoff": emitPoll(P, Lb, l, a32, chkArg, put32, ok, wc); break;
    case "proc_raise":
      a32("rax", 0); P("movzx eax, al");
      for (const s of [2, 3, 9, 15]) { P(`cmp eax, ${s}`); P(`je ${l("k")}`); }
      P("jmp __wf52");
      Lb(l("k")); P("mov edi, 1"); P("jmp __exit");
      break;
    case "sock_accept":
      a32("rax", 1); P("movzx eax, ax"); P("test eax, 0xfffb"); P("jnz __wf58");
      fdget(0, RIGHTS.SOCKET_BASE, 0, "r13"); chkArg(2, 4); P("jmp __wsock");
      break;
    case "sock_recv": case "sock_send": {
      const rv = im.name === "sock_recv";
      a32("rbx", 1); a32("r12", 2);
      P("mov rdi, rbx"); P("lea rsi, [r12*8]"); P("call __wchk");
      chkArg(4, 4); if (rv) chkArg(5, 4);
      P("mov rdi, rbx"); P("mov rsi, r12"); P("call __wchkbufs");
      P("test r12, r12"); P("jz __wf28");
      a32("rax", 3); P("movzx eax, ax"); P("test eax, eax"); P(`jnz ${rv ? "__wf58" : "__wf28"}`);
      fdget(0, RIGHTS.SOCKET_BASE, 0, "r13"); P("jmp __wsock");
      break;
    }
    case "sock_shutdown":
      a32("rax", 1); P("movzx eax, al"); P("test eax, 0xfd"); P("jnz __wf58");
      fdget(0, RIGHTS.SOCKET_BASE, 0, "r13");
      a32("rax", 1); P("test eax, 2"); P(`jz ${l("ok")}`); P("jmp __wsock");
      Lb(l("ok")); ok();
      break;
    default: throw new Error(`hàm nhập ${im.name} chưa hỗ trợ trên Windows`);
  }
}

// poll_oneoff(in, out, n, nơi ghi nevents). Lượt 1 kiểm như Linux (n = 0 -> 28, loại lạ -> 28, đồng hồ id > 3 -> 28,
// thiếu quyền -> 76, quá NPOLL fd -> 48) và tìm khoảng chờ nhỏ nhất. Rồi lặp: hỏi từng fd, có sự kiện thì ghi theo thứ tự
// đăng ký (fd sai: lỗi 8; ống bị đóng: cờ hangup); không có thì hết hạn đồng hồ ghi sự kiện đồng hồ, chưa hết thì ngủ.
// r12 = địa chỉ mảng đăng ký, r13 = chỉ số, rbx = ô đăng ký (nạp lại sau mỗi lời gọi Windows).
// [__wpl]: +8 có đồng hồ, +16 khoảng chờ nhỏ nhất, +24 userdata của nó, +32 hạn (đồng hồ đơn điệu), +40 số sự kiện, +48 số fd.
function emitPoll(P, Lb, l, a32, chkArg, put32, ok, wc) {
  const sub = () => { P("imul rbx, r13, 48"); P("add rbx, r12"); };
  a32("rbx", 0); a32("r12", 1); a32("r13", 2);
  P("mov rdi, rbx"); P("imul rsi, r13, 48"); P("call __wchk");
  P("mov rdi, r12"); P("mov rsi, r13"); P("shl rsi, 5"); P("call __wchk");
  chkArg(3, 4);
  P("test r13, r13"); P("jz __wf28");
  P("lea r12, [r15 + rbx]"); P("xor r13d, r13d");
  for (const o of [8, 16, 24, 32, 40, 48]) P(`mov qword ptr [rip + __wpl + ${o}], 0`);
  Lb(l("p1")); P("mov eax, dword ptr [rbp + 16]"); P("cmp r13, rax"); P(`jae ${l("p1d")}`);
  sub(); P("movzx eax, byte ptr [rbx + 8]");
  P("test eax, eax"); P(`jz ${l("clk")}`); P("cmp eax, 2"); P("ja __wf28");
  P(`mov esi, ${2 ** RB.poll + 2 ** RB.read}`); P("cmp eax, 1"); P(`je ${l("q")}`); P(`mov esi, ${2 ** RB.poll + 2 ** RB.write}`);
  Lb(l("q")); P(`cmp qword ptr [rip + __wpl + 48], ${NPOLL}`); P("jae __wf48"); P("inc qword ptr [rip + __wpl + 48]");
  P("mov edi, dword ptr [rbx + 16]"); P("xor edx, edx"); P("call __wfdsoft");
  P("test rax, rax"); P(`jnz ${l("p1n")}`); P("cmp ecx, 8"); P(`je ${l("p1n")}`); P("mov eax, ecx"); P("jmp __wfail");   // thiếu quyền: trả luôn
  Lb(l("clk")); P("mov edi, dword ptr [rbx + 16]"); P("cmp edi, 3"); P("ja __wf28");
  P("mov rdx, qword ptr [rbx + 24]"); P("test byte ptr [rbx + 40], 1"); P(`jz ${l("rel")}`);
  P("call __wnow"); P("test edx, edx"); P(`jz ${l("now")}`); P("mov eax, edx"); P("jmp __wfail");
  Lb(l("now")); sub(); P("mov rdx, qword ptr [rbx + 24]"); P("sub rdx, rax"); P(`jae ${l("rel")}`); P("xor edx, edx");   // hạn đã qua: chờ 0
  Lb(l("rel")); P("cmp qword ptr [rip + __wpl + 8], 0"); P(`je ${l("take")}`); P("cmp rdx, qword ptr [rip + __wpl + 16]"); P(`jae ${l("p1n")}`);
  Lb(l("take")); P("mov qword ptr [rip + __wpl + 8], 1"); P("mov qword ptr [rip + __wpl + 16], rdx"); P("mov rax, qword ptr [rbx]"); P("mov qword ptr [rip + __wpl + 24], rax");
  Lb(l("p1n")); P("inc r13"); P(`jmp ${l("p1")}`);
  Lb(l("p1d")); P("cmp qword ptr [rip + __wpl + 8], 0"); P(`je ${l("scan")}`);
  P("mov edi, 1"); P("call __wnow"); P("add rax, qword ptr [rip + __wpl + 16]"); P(`jae ${l("dl")}`); P("mov rax, -1");   // tràn: chờ mãi
  Lb(l("dl")); P("mov qword ptr [rip + __wpl + 32], rax");
  // lượt hỏi: esi = error, edi = cờ của sự kiện sắp ghi
  Lb(l("scan")); P("mov qword ptr [rip + __wpl + 40], 0"); P("xor r13d, r13d");
  Lb(l("s")); P("mov eax, dword ptr [rbp + 16]"); P("cmp r13, rax"); P(`jae ${l("sd")}`);
  sub(); P("cmp byte ptr [rbx + 8], 0"); P(`je ${l("sn")}`);
  P("mov edi, dword ptr [rbx + 16]"); P("xor esi, esi"); P("xor edx, edx"); P("call __wfdsoft");
  P("xor esi, esi"); P("xor edi, edi");
  P("test rax, rax"); P(`jnz ${l("have")}`); P("mov esi, 8"); P(`jmp ${l("emit")}`);
  Lb(l("have")); P("cmp byte ptr [rbx + 8], 2"); P(`je ${l("emit")}`);                     // ghi: luôn sẵn sàng
  P("mov rcx, qword ptr [rax + 24]"); P("mov dword ptr [rip + __wpos], 0");
  P("cmp byte ptr [rax + 5], 6"); P(`je ${l("pipe")}`); P("cmp byte ptr [rax + 7], 0"); P(`je ${l("emit")}`);   // tệp, NUL: sẵn sàng
  wc("GetNumberOfConsoleInputEvents", () => P("lea rdx, [rip + __wpos]")); P(`jmp ${l("chk")}`);
  Lb(l("pipe")); wc("PeekNamedPipe", () => { P("xor edx, edx"); P("xor r8d, r8d"); P("xor r9d, r9d"); P("lea rax, [rip + __wpos]"); P("mov qword ptr [rsp + 32], rax"); P("mov qword ptr [rsp + 40], 0"); });
  Lb(l("chk")); sub(); P("test eax, eax"); P(`jz ${l("perr")}`); P("cmp dword ptr [rip + __wpos], 0"); P(`je ${l("sn")}`); P(`jmp ${l("emit")}`);
  Lb(l("perr")); wc("GetLastError"); sub(); P("mov edi, 1"); P("cmp eax, 109"); P(`je ${l("emit")}`); P("cmp eax, 5"); P(`je ${l("sn")}`); P("xor edi, edi"); P("mov esi, 58"); P("cmp eax, 1"); P(`je ${l("emit")}`); P("call __wmap"); P("mov esi, eax");
  Lb(l("emit"));
  P("mov rcx, qword ptr [rip + __wpl + 40]"); P("shl rcx, 5"); a32("rdx", 1); P("add rcx, rdx"); P("add rcx, r15");
  P("mov rax, qword ptr [rbx]"); P("mov qword ptr [rcx], rax"); P("mov word ptr [rcx + 8], si"); P("movzx eax, byte ptr [rbx + 8]"); P("mov byte ptr [rcx + 10], al");
  P("mov qword ptr [rcx + 16], 0"); P("mov word ptr [rcx + 24], di"); P("inc qword ptr [rip + __wpl + 40]");
  Lb(l("sn")); P("inc r13"); P(`jmp ${l("s")}`);
  Lb(l("sd")); P("cmp qword ptr [rip + __wpl + 40], 0"); P(`jne ${l("fin")}`);
  // chưa có sự kiện: có fd thì ngủ 1 ms; chỉ có đồng hồ thì ngủ phần còn lại (tối đa 1 giây một lần)
  P("mov r12d, 1"); P("cmp qword ptr [rip + __wpl + 8], 0"); P(`je ${l("zz")}`);
  P("mov edi, 1"); P("call __wnow"); P("mov rcx, qword ptr [rip + __wpl + 32]"); P("cmp rax, rcx"); P(`jae ${l("cev")}`);
  P("cmp qword ptr [rip + __wpl + 48], 0"); P(`jne ${l("zz")}`);
  P("sub rcx, rax"); P("mov rax, rcx"); P("xor edx, edx"); P("mov ecx, 1000000"); P("div rcx"); P("mov r12d, 1000"); P("cmp rax, r12"); P(`jae ${l("zz")}`); P("mov r12d, eax");
  Lb(l("zz")); wc("Sleep", () => P("mov ecx, r12d"));
  a32("r12", 0); P("add r12, r15"); P(`jmp ${l("scan")}`);
  Lb(l("cev")); a32("rcx", 1); P("add rcx, r15"); P("mov rdx, qword ptr [rip + __wpl + 24]"); P("mov qword ptr [rcx], rdx"); P("mov word ptr [rcx + 8], 0"); P("mov byte ptr [rcx + 10], 0");
  P("mov qword ptr [rip + __wpl + 40], 1");
  Lb(l("fin")); P("mov r8, qword ptr [rip + __wpl + 40]"); a32("r9", 1); P("add r9, r15");
  Lb(l("z")); P("mov eax, dword ptr [rbp + 16]"); P("cmp r8, rax"); P(`jae ${l("zd")}`);
  P("mov rcx, r8"); P("shl rcx, 5"); P("add rcx, r9"); P("mov qword ptr [rcx], 0"); P("mov word ptr [rcx + 8], 0"); P("mov byte ptr [rcx + 10], 0");
  P("inc r8"); P(`jmp ${l("z")}`);
  Lb(l("zd")); P("mov rax, qword ptr [rip + __wpl + 40]"); put32(3, "eax"); ok();
}

// các hàm phụ của Windows (cùng các hàm phụ thuần dùng chung với Linux) và __winit, __wnow
function emitHelpers(out) {
  const P = s => out.push("    " + s), Lb = s => out.push(s + ":");
  let n = 0; const L = () => `.Lwh${n++}`;
  const wc = (fn, setup) => winCall(P, fn, setup);
  Lb("__wenter"); P("lea rax, [rsp + 8]"); P("mov qword ptr [rip + __wfp], rax"); P("ret");
  Lb("__wwerr"); wc("GetLastError"); P("call __wmap");                  // lỗi Windows của lời gọi vừa rồi
  Lb("__wfail"); P("mov rsp, qword ptr [rip + __wfp]");
  Lb("__wret"); P("mov eax, eax"); P("mov qword ptr [rbp], rax");
  ["rdi", "rsi", "r13", "r12", "rbp", "rbx"].forEach(r => P(`pop ${r}`)); P("ret");
  // __wmap: eax = mã lỗi Windows -> eax = errno WASI; chỉ phá eax
  { const dn = L(); Lb("__wmap");
    for (const [w, e] of WMAP) { const s = L(); P(`cmp eax, ${w}`); P(`jne ${s}`); P(`mov eax, ${e}`); P("ret"); Lb(s); }
    P("mov eax, 29"); Lb(dn); P("ret"); }
  LX.emitShared(P, Lb, L, NFD);
  // __wnodir(rdi địa chỉ đường, rsi độ dài, edx cờ như __wwalk của Linux: 1 theo liên kết ở đoạn cuối, 2 đoạn cuối có "/"
  // cũng hỏi): chuẩn hoá như Linux, rồi nếu Linux sẽ hỏi nhân về một đoạn thì 54 ngay, vì fd gốc không phải thư mục.
  // Đường "." hay "./" thì Linux không hỏi.
  { const lp = L(), last = L(), dn = L();
    Lb("__wnodir"); P("push rdx"); P("call __wprep"); P("pop rdx"); P("lea rdi, [rip + __wb]");
    P("cmp byte ptr [rdi], 46"); P(`jne ${lp}`); P("cmp rax, 1"); P(`je ${dn}`); P("cmp rax, 2"); P(`jne ${lp}`); P("cmp byte ptr [rdi + 1], 47"); P(`je ${dn}`);
    Lb(lp); P("lea rcx, [rax - 1]"); P("xor esi, esi");
    const s1 = L(); Lb(s1); P("cmp rsi, rcx"); P(`jae ${last}`); P("cmp byte ptr [rdi + rsi], 47"); P("je __wf54"); P("inc rsi"); P(`jmp ${s1}`);
    Lb(last); P("test edx, 1"); P("jnz __wf54"); P("cmp byte ptr [rdi + rcx], 47"); P(`jne ${dn}`); P("test edx, 2"); P("jnz __wf54");
    Lb(dn); P("ret"); }
  // __wsock (r13 = ô fd): không có ổ cắm Windows ở bản này: ống, thiết bị ký tự -> 57; tay cầm khác (ổ cắm thật) -> 52
  Lb("__wsock"); P("cmp byte ptr [r13 + 5], 2"); P("je __wf57");
  wc("GetNamedPipeInfo", () => { P("mov rcx, qword ptr [r13 + 24]"); P("xor edx, edx"); P("xor r8d, r8d"); P("xor r9d, r9d"); P("mov qword ptr [rsp + 32], 0"); });
  P("test eax, eax"); P("jnz __wf57"); P("jmp __wf52");
  // __wnow(edi đồng hồ 0..3) -> rax ns, edx = 0 hoặc errno. Giờ thật: FILETIME (100 ns từ 1601) đổi sang ns từ 1970;
  // đơn điệu: bộ đếm * 1e9 / tần số (nhân ra 128 bit rồi chia); CPU tiến trình, luồng: nhân + người dùng (100 ns).
  { const mono = L(), cpu = L(), thr = L(), tsum = L(), okk = L(), bad = L();
    const times = fn => wc(fn, () => { P("mov rcx, rdi"); P("lea rdx, [rip + __wts]"); P("lea r8, [rip + __wts + 8]"); P("lea r9, [rip + __wts + 16]"); P("lea rax, [rip + __wts + 24]"); P("mov qword ptr [rsp + 32], rax"); });
    Lb("__wnow"); P("push rsi"); P("push rdi"); P("mov esi, edi");
    P("cmp esi, 1"); P(`je ${mono}`); P(`ja ${cpu}`);
    wc("GetSystemTimeAsFileTime", () => P("lea rcx, [rip + __wts]"));
    P("mov rax, qword ptr [rip + __wts]"); P(`movabs rcx, ${EPOCH}`); P("sub rax, rcx"); P("imul rax, rax, 100"); P(`jmp ${okk}`);
    Lb(mono); wc("QueryPerformanceFrequency", () => P("lea rcx, [rip + __wts + 8]"));
    wc("QueryPerformanceCounter", () => P("lea rcx, [rip + __wts]"));
    P("mov rax, qword ptr [rip + __wts]"); P("mov ecx, 1000000000"); P("mul rcx"); P("div qword ptr [rip + __wts + 8]"); P(`jmp ${okk}`);
    Lb(cpu); P("cmp esi, 2"); P(`ja ${thr}`); wc("GetCurrentProcess"); P("mov rdi, rax"); times("GetProcessTimes"); P(`jmp ${tsum}`);
    Lb(thr); wc("GetCurrentThread"); P("mov rdi, rax"); times("GetThreadTimes");
    Lb(tsum); P("test eax, eax"); P(`jz ${bad}`); P("mov rax, qword ptr [rip + __wts + 16]"); P("add rax, qword ptr [rip + __wts + 24]"); P("imul rax, rax, 100");
    Lb(okk); P("xor edx, edx"); P("pop rdi"); P("pop rsi"); P("ret");
    Lb(bad); P("xor eax, eax"); P("mov edx, 29"); P("pop rdi"); P("pop rsi"); P("ret"); }
  // __winit: bảng fd từ 3 tay cầm stdio. GetFileType: đĩa -> tệp (4); ký tự -> thiết bị ký tự (2), là cửa sổ lệnh
  // (GetConsoleMode được) thì quyền tty, không thì đủ quyền (như NUL ~ /dev/null); ống -> 6 (như FIFO bên Linux);
  // không rõ (tay cầm rỗng, chương trình không có cửa sổ lệnh) thì không vào bảng: fd đó trả 8.
  { const lp = L(), chr = L(), nul = L(), pipe = L(), set = L(), nx = L(), dn = L();
    Lb("__winit"); P("push rbx"); P("push rsi"); P("push rdi"); P("xor esi, esi");
    Lb(lp); P("cmp esi, 3"); P(`jae ${dn}`);
    P("lea rax, [rip + __h0]"); P("mov rdi, qword ptr [rax + rsi*8]");
    wc("GetFileType", () => P("mov rcx, rdi"));
    P("cmp eax, 2"); P(`je ${chr}`); P("cmp eax, 3"); P(`je ${pipe}`); P("cmp eax, 1"); P(`jne ${nx}`);
    P("mov r8d, 4"); P(`mov r9d, ${RIGHTS.FILE_BASE}`); P("xor r10d, r10d"); P("xor r11d, r11d"); P(`jmp ${set}`);
    Lb(chr); wc("GetConsoleMode", () => { P("mov rcx, rdi"); P("lea rdx, [rip + __wpos]"); });
    P("test eax, eax"); P(`jz ${nul}`); P("mov r8d, 2"); P(`mov r9d, ${RIGHTS.TTY_BASE}`); P("xor r10d, r10d"); P("mov r11d, 1"); P(`jmp ${set}`);
    Lb(nul); P("mov r8d, 2"); P(`mov r9d, ${RIGHTS.ALL}`); P(`mov r10d, ${RIGHTS.ALL}`); P("xor r11d, r11d"); P(`jmp ${set}`);
    Lb(pipe); P("mov r8d, 6"); P(`mov r9d, ${RIGHTS.SOCKET_BASE}`); P(`mov r10d, ${RIGHTS.ALL}`); P("xor r11d, r11d");
    Lb(set); P("lea rcx, [rip + __fdt]"); P("mov rax, rsi"); P("shl rax, 5"); P("add rcx, rax");
    P("mov byte ptr [rcx + 4], 1"); P("mov byte ptr [rcx + 5], r8b"); P("mov byte ptr [rcx + 7], r11b");
    P("mov qword ptr [rcx + 8], r9"); P("mov qword ptr [rcx + 16], r10"); P("mov qword ptr [rcx + 24], rdi");
    Lb(nx); P("inc esi"); P(`jmp ${lp}`);
    Lb(dn); P("pop rdi"); P("pop rsi"); P("pop rbx"); P("ret"); }
}

function wasiBss(out) {
  const z = (name, k, al = 3) => out.push(`    .p2align ${al}`, `${name}:`, `    .zero ${k}`);
  z("__fdt", NFD * 32, 4); z("__wfp", 8); z("__wloc", 24); z("__wpl", 56); z("__wpos", 8); z("__wov", 32); z("__wbuf", 56); z("__wb", 12352);
}

module.exports = { emitOne, emitHelpers, wasiBss, winCall, K32_WIN };
