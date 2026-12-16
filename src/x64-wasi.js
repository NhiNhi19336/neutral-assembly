// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// WASI preview1 cho bộ dịch x86-64 (src/x64.js), bước 1: 11 hàm cơ bản. Linux gọi thẳng nhân; Windows gọi kernel32.dll
// (và bcrypt.dll cho random_get). Theo đúng cách đã kiểm ở ARM64 bản 0.8.0 (src/arm64-wasi.js):
//   - Mỗi hàm nhập f{i} gọi như hàm thường: rdi trỏ ô tham số, kết quả (errno WASI, i32) ghi đè ô đầu, đủ 8 byte.
//   - Giữ rbx, rbp, rsi, rdi, r12 (tự cất) và r13..r15 (syscall và Win64 đều để yên).
//   - Kiểm biên như Node: vùng [địa chỉ, địa chỉ + độ dài) cần địa chỉ < cỡ bộ nhớ và hết vùng <= cỡ bộ nhớ, kể cả độ
//     dài 0; sai thì 61 (overflow). Kiểm hết mọi vùng trước, rồi mới đọc ghi hay gọi hệ thống.
//   - Chỉ fd 0, 1, 2 (chưa có thư mục mở sẵn); fd khác trả 8 (badf). Đồng hồ 0..3, số khác trả 28.
//   - Đọc/ghi đã chuyển được một phần rồi mới gặp lỗi thì báo phần đã chuyển (như libuv), chưa chuyển gì thì báo lỗi.
//   - Đối số và biến môi trường: hai hệ điều hành dùng chung một đoạn mã, đọc khối kiểu Linux [argc][argv..][0][envp..][0]
//     do __argp trỏ tới. Linux: chính đỉnh ngăn xếp lúc khởi động. Windows: __wargs dựng khối này lúc khởi động từ
//     GetCommandLineW và GetEnvironmentStringsW (đổi UTF-16 sang UTF-8, tách đối số theo luật của C runtime Microsoft).
"use strict";
const WASI = require("./wasi.js");
const { ERRMAP } = require("./arm64-wasi.js");

const BASIC = ["args_get", "args_sizes_get", "environ_get", "environ_sizes_get", "clock_res_get", "clock_time_get",
  "fd_read", "fd_write", "proc_exit", "random_get", "sched_yield"];
const FUNCS = Object.fromEntries(BASIC.map(n => [n, WASI.FUNCS[n]]));
const SYS = { readv: 19, writev: 20, sched_yield: 24, clock_gettime: 228, clock_getres: 229, exit_group: 231, getrandom: 318, rt_sigaction: 13 };
// các hàm Windows mà WASI cần thêm (ngoài 5 hàm của phần chạy)
const K32_WASI = ["GetCommandLineW", "GetEnvironmentStringsW", "WideCharToMultiByte", "GetLastError", "GetSystemTimeAsFileTime",
  "QueryPerformanceCounter", "QueryPerformanceFrequency", "GetCurrentProcess", "GetCurrentThread", "GetProcessTimes", "GetThreadTimes", "SwitchToThread"];
const BCRYPT = ["BCryptGenRandom"];

// kiểm hàm nhập lúc dịch: chỉ 11 hàm trên, đúng chữ ký
function checkImports(m, Err) {
  for (const im of m.imports) {
    if (im.module !== WASI.MODULE || !FUNCS[im.name]) throw new Err(`hàm nhập ${im.module}.${im.name} chưa hỗ trợ (x86-64 mới có WASI: ${BASIC.join(", ")})`);
    const t = m.types[im.type], want = FUNCS[im.name];
    if (t.params.join() !== want[0].join() || t.results.join() !== want[1].join()) throw new Err(`hàm nhập ${im.name} sai chữ ký WASI`);
  }
}

// gọi một hàm Windows từ trong hàm nhập (rbx đã cất ở đầu hàm): canh 16 byte, chừa 32 byte trống + 4 đối số trên ngăn xếp
const winCall = (P, fn, setup) => { P("mov rbx, rsp"); P("and rsp, -16"); P("sub rsp, 64"); if (setup) setup(); P(`call qword ptr [rip + __imp_${fn}]`); P("mov rsp, rbx"); };

function emitWasi(m, out) {
  const P = s => out.push("    " + s), Lb = l => out.push(l + ":"), win = m.os === "windows";
  const wc = (fn, setup) => winCall(P, fn, setup);
  m.imports.forEach((im, i) => {
    const l = s => `.Lw${i}_${s}`;
    const ret = v => { P(`mov eax, ${v}`); P(`jmp ${l("ret")}`); };
    const inMem = (r, len) => { P(`cmp ${r}, r14`); P(`jae ${l("oob")}`); P(`lea rax, [${r} + ${len}]`); P("cmp rax, r14"); P(`ja ${l("oob")}`); };
    const sys = n => { P(`mov eax, ${n}`); P("syscall"); };
    // r8 = đầu mảng con trỏ (argv hoặc envp), r9 = số chuỗi, r10 = tổng byte kể cả byte 0 cuối mỗi chuỗi
    const strList = env => {
      P("mov r8, qword ptr [rip + __argp]"); P("add r8, 8");
      if (env) { Lb(l("skip")); P("mov rcx, qword ptr [r8]"); P("add r8, 8"); P("test rcx, rcx"); P(`jnz ${l("skip")}`); }
      P("xor r9d, r9d"); P("xor r10d, r10d");
      Lb(l("cnt")); P("mov rcx, qword ptr [r8 + r9*8]"); P("test rcx, rcx"); P(`jz ${l("cntd")}`);
      Lb(l("len")); P("movzx eax, byte ptr [rcx]"); P("inc rcx"); P("inc r10"); P("test eax, eax"); P(`jnz ${l("len")}`);
      P("inc r9"); P(`jmp ${l("cnt")}`);
      Lb(l("cntd"));
    };
    out.push(`f${i}:`, `    // nhập ${im.module}.${im.name}`);
    if (im.name === "proc_exit") { P("mov edi, dword ptr [rdi]"); P("jmp __exit"); return; }   // không trở về
    P("push rbx"); P("push rbp"); P("push rsi"); P("push rdi"); P("push r12"); P("mov rbp, rdi");
    switch (im.name) {
      case "fd_write": case "fd_read": {
        // (fd, iovs, số iovec, nơi ghi số byte): kiểm mảng iovec, nơi ghi, rồi từng vùng đệm, rồi mới tới fd
        const wr = im.name === "fd_write";
        P("mov r8d, dword ptr [rbp + 8]"); P("mov r9d, dword ptr [rbp + 16]"); P("mov r10d, dword ptr [rbp + 24]");
        inMem("r8", "r9*8"); inMem("r10", 4);
        P("xor ebx, ebx");
        Lb(l("chk")); P("cmp rbx, r9"); P(`jae ${l("chkd")}`);
        P("lea rcx, [r15 + r8]"); P("mov esi, dword ptr [rcx + rbx*8]"); P("mov edx, dword ptr [rcx + rbx*8 + 4]");
        inMem("rsi", "rdx"); P("inc rbx"); P(`jmp ${l("chk")}`);
        Lb(l("chkd")); P("cmp dword ptr [rbp], 2"); P(`ja ${l("badf")}`);
        if (!win) {
          // gom iovec 32 bit thành iovec 64 bit của Linux, mỗi lần tối đa 1024 (IOV_MAX), gọi writev/readv;
          // lần nào làm ít hơn đã xin thì dừng
          P("xor r10d, r10d"); P("xor ebx, ebx"); P("lea rsi, [rip + __iov]");     // r10 = tổng byte, rbx = iovec kế tiếp
          Lb(l("chunk")); P("cmp rbx, r9"); P(`jae ${l("done")}`); P("xor edx, edx"); P("xor eax, eax");   // rdx = số iovec, rax = số byte xin
          Lb(l("fill")); P("cmp rbx, r9"); P(`jae ${l("go")}`); P("cmp rdx, 1024"); P(`jae ${l("go")}`);
          P("lea rcx, [r15 + r8]"); P("mov edi, dword ptr [rcx + rbx*8]"); P("mov r11d, dword ptr [rcx + rbx*8 + 4]"); P("add rdi, r15");
          P("mov rcx, rdx"); P("shl rcx, 4"); P("add rcx, rsi"); P("mov qword ptr [rcx], rdi"); P("mov qword ptr [rcx + 8], r11");
          P("add rax, r11"); P("inc rdx"); P("inc rbx"); P(`jmp ${l("fill")}`);
          Lb(l("go")); P("push rax"); P("mov edi, dword ptr [rbp]"); sys(wr ? SYS.writev : SYS.readv); P("pop rcx");
          P("test rax, rax"); P(`js ${l("fail")}`); P("add r10, rax"); P("cmp rax, rcx"); P(`jb ${l("done")}`); P(`jmp ${l("chunk")}`);
          Lb(l("fail")); P("test r10, r10"); P(`jnz ${l("done")}`); P(`jmp ${l("err")}`);
          Lb(l("done")); P("mov ecx, dword ptr [rbp + 24]"); P("mov dword ptr [r15 + rcx], r10d"); ret(0);
        } else {
          // mỗi iovec một lần ReadFile/WriteFile (bỏ qua iovec rỗng); r12 = tay cầm, rsi = tổng byte, rdi = iovec kế tiếp
          P("lea rax, [rip + __h0]"); P("mov ecx, dword ptr [rbp]"); P("mov r12, qword ptr [rax + rcx*8]");
          P("xor esi, esi"); P("xor edi, edi");
          Lb(l("next")); P("mov eax, dword ptr [rbp + 16]"); P("cmp rdi, rax"); P(`jae ${l("done")}`);
          P("mov ecx, dword ptr [rbp + 8]"); P("add rcx, r15"); P("mov edx, dword ptr [rcx + rdi*8]"); P("mov eax, dword ptr [rcx + rdi*8 + 4]");
          P("inc rdi"); P("test eax, eax"); P(`jz ${l("next")}`); P("mov dword ptr [rip + __wlen], eax");
          wc(wr ? "WriteFile" : "ReadFile", () => { P("add rdx, r15"); P("mov r8d, eax"); P("mov rcx, r12"); P("lea r9, [rip + __wn]"); P("mov dword ptr [r9], 0"); P("mov qword ptr [rsp + 32], 0"); });
          P("test eax, eax"); P(`jz ${l("fail")}`);
          P("mov eax, dword ptr [rip + __wn]"); P("add rsi, rax"); P("cmp eax, dword ptr [rip + __wlen]"); P(`jb ${l("done")}`); P(`jmp ${l("next")}`);
          // lỗi Windows -> errno WASI. Đọc: ống bị đóng (109) hoặc hết tệp (38) là hết dữ liệu, không phải lỗi.
          Lb(l("fail")); wc("GetLastError");
          if (!wr) { P("cmp eax, 109"); P(`je ${l("done")}`); P("cmp eax, 38"); P(`je ${l("done")}`); }
          P("test rsi, rsi"); P(`jnz ${l("done")}`);
          if (wr) { P("cmp eax, 109"); P(`je ${l("pipe")}`); P("cmp eax, 232"); P(`je ${l("pipe")}`); }
          P("cmp eax, 6"); P(`je ${l("badf")}`); P("cmp eax, 5"); P(`je ${l("badf")}`);    // tay cầm hỏng; tay cầm không mở để đọc/ghi
          P("cmp eax, 87"); P(`je ${l("inval")}`); ret(29);
          if (wr) { Lb(l("pipe")); ret(64); }
          Lb(l("inval")); ret(28);
          Lb(l("done")); P("mov ecx, dword ptr [rbp + 24]"); P("mov dword ptr [r15 + rcx], esi"); ret(0);
        }
        Lb(l("badf")); ret(8);
        break;
      }
      case "args_sizes_get": case "environ_sizes_get":            // (nơi ghi số chuỗi, nơi ghi tổng byte)
        P("mov esi, dword ptr [rbp]"); P("mov edi, dword ptr [rbp + 8]"); inMem("rsi", 4); inMem("rdi", 4);
        strList(im.name[0] === "e");
        P("mov dword ptr [r15 + rsi], r9d"); P("mov dword ptr [r15 + rdi], r10d"); ret(0);
        break;
      case "args_get": case "environ_get":                        // (mảng con trỏ u32, vùng chuỗi)
        P("mov esi, dword ptr [rbp]"); P("mov edi, dword ptr [rbp + 8]");
        strList(im.name[0] === "e");
        inMem("rsi", "r9*4"); inMem("rdi", "r10");
        P("xor edx, edx");
        Lb(l("cp")); P("mov rcx, qword ptr [r8 + rdx*8]"); P("test rcx, rcx"); P(`jz ${l("ok")}`);
        P("lea rax, [r15 + rsi]"); P("mov dword ptr [rax + rdx*4], edi");
        Lb(l("cpb")); P("movzx eax, byte ptr [rcx]"); P("inc rcx"); P("mov byte ptr [r15 + rdi], al"); P("inc rdi"); P("test eax, eax"); P(`jnz ${l("cpb")}`);
        P("inc rdx"); P(`jmp ${l("cp")}`);
        Lb(l("ok")); ret(0);
        break;
      case "clock_time_get": case "clock_res_get": {              // kết quả u64 nano giây
        const res = im.name === "clock_res_get";
        P("mov edi, dword ptr [rbp]"); P(`mov r8d, dword ptr [rbp + ${res ? 8 : 16}]`); inMem("r8", 8);
        P("cmp rdi, 3"); P(`ja ${l("inval")}`);
        if (!win) {
          P("lea rsi, [rip + __ts]"); sys(res ? SYS.clock_getres : SYS.clock_gettime);
          P("test rax, rax"); P(`js ${l("err")}`);
          P("imul rax, qword ptr [rsi], 1000000000"); P("add rax, qword ptr [rsi + 8]");
        } else if (res) {
          // như uvwasi trên Windows: đồng hồ 0, 1 báo 1 ns; đồng hồ CPU 2, 3 tính theo đơn vị 100 ns nên báo 100
          P("mov eax, 1"); P("cmp edi, 2"); P(`jb ${l("st")}`); P("mov eax, 100");
        } else {
          P("mov r12, r8"); P("cmp edi, 1"); P(`je ${l("mono")}`); P(`ja ${l("cpu")}`);
          // 0: giờ thật, FILETIME (100 ns từ 1601) đổi sang ns từ 1970
          wc("GetSystemTimeAsFileTime", () => P("lea rcx, [rip + __wts]"));
          P("mov rax, qword ptr [rip + __wts]"); P("movabs rcx, 116444736000000000"); P("sub rax, rcx"); P("imul rax, rax, 100"); P(`jmp ${l("st12")}`);
          // 1: đơn điệu, bộ đếm * 1e9 / tần số (nhân ra 128 bit rồi chia, không tràn)
          Lb(l("mono")); wc("QueryPerformanceFrequency", () => P("lea rcx, [rip + __wts + 8]"));
          wc("QueryPerformanceCounter", () => P("lea rcx, [rip + __wts]"));
          P("mov rax, qword ptr [rip + __wts]"); P("mov ecx, 1000000000"); P("mul rcx"); P("div qword ptr [rip + __wts + 8]"); P(`jmp ${l("st12")}`);
          // 2, 3: thời gian CPU của tiến trình, của luồng = nhân + người dùng, đơn vị 100 ns
          Lb(l("cpu")); P("cmp edi, 2"); P(`ja ${l("thr")}`);
          wc("GetCurrentProcess"); P("mov rdi, rax"); P(`jmp ${l("times")}`);
          Lb(l("thr")); wc("GetCurrentThread"); P("mov rdi, rax");
          Lb(l("times")); P("cmp dword ptr [rbp], 2");
          const times = fn => wc(fn, () => { P("mov rcx, rdi"); P("lea rdx, [rip + __wts]"); P("lea r8, [rip + __wts + 8]"); P("lea r9, [rip + __wts + 16]"); P("lea rax, [rip + __wts + 24]"); P("mov qword ptr [rsp + 32], rax"); });
          P(`ja ${l("tt")}`); times("GetProcessTimes"); P(`jmp ${l("tsum")}`);
          Lb(l("tt")); times("GetThreadTimes");
          Lb(l("tsum")); P("test eax, eax"); P(`jz ${l("io")}`);
          P("mov rax, qword ptr [rip + __wts + 16]"); P("add rax, qword ptr [rip + __wts + 24]"); P("imul rax, rax, 100");
          Lb(l("st12")); P("mov r8, r12");
        }
        if (win) Lb(l("st"));
        P("mov qword ptr [r15 + r8], rax"); ret(0);
        Lb(l("inval")); ret(28);
        break;
      }
      case "random_get":                                           // (vùng, độ dài)
        P("mov edi, dword ptr [rbp]"); P("mov esi, dword ptr [rbp + 8]"); inMem("rdi", "rsi");
        P("add rdi, r15");
        if (!win) {                                                // getrandom tới khi đủ, bị ngắt (EINTR) thì gọi lại
          Lb(l("rnd")); P("test rsi, rsi"); P(`jz ${l("ok")}`);
          P("xor edx, edx"); sys(SYS.getrandom);
          P("cmp rax, -4"); P(`je ${l("rnd")}`); P("test rax, rax"); P(`js ${l("err")}`);
          P("add rdi, rax"); P("sub rsi, rax"); P(`jmp ${l("rnd")}`);
        } else {                                                   // BCryptGenRandom(NULL, vùng, độ dài, BCRYPT_USE_SYSTEM_PREFERRED_RNG)
          P("test rsi, rsi"); P(`jz ${l("ok")}`);
          wc("BCryptGenRandom", () => { P("xor ecx, ecx"); P("mov rdx, rdi"); P("mov r8d, esi"); P("mov r9d, 2"); });
          P("test eax, eax"); P(`jnz ${l("io")}`);
        }
        Lb(l("ok")); ret(0);
        break;
      case "sched_yield": if (win) wc("SwitchToThread"); else sys(SYS.sched_yield); ret(0); break;
      default: throw new Error(`hàm nhập ${im.name} chưa hỗ trợ`);
    }
    Lb(l("oob")); ret(61);
    if (!win) {
      Lb(l("err")); P("neg rax"); P(`cmp rax, ${ERRMAP.length - 1}`); P(`ja ${l("io")}`);
      P("lea rcx, [rip + __errmap]"); P("movzx eax, byte ptr [rcx + rax]"); P(`jmp ${l("ret")}`);
    }
    Lb(l("io")); P("mov eax, 29");
    Lb(l("ret")); P("mov qword ptr [rbp], rax"); P("pop r12"); P("pop rdi"); P("pop rsi"); P("pop rbp"); P("pop rbx"); P("ret");
  });
  if (win && m.mode === "wasi") emitWinArgs(P, Lb, wc);
}

// __wargs (Windows, chế độ wasi, gọi một lần lúc khởi động): dựng khối [argc][argv..][0][envp..][0] trong một vùng
// VirtualAlloc, rồi trỏ __argp vào. Dòng lệnh và khối biến môi trường đổi sang UTF-8 (WideCharToMultiByte, mỗi đơn vị
// UTF-16 tối đa 3 byte). Đối số tách tại chỗ trên chuỗi UTF-8 (kết quả không dài hơn nguồn) theo luật của C runtime
// Microsoft: đối số 0 chỉ xét ngoặc kép; các đối số sau: 2n gạch chéo + " -> n gạch chéo và bật/tắt ngoặc, 2n+1 gạch
// chéo + " -> n gạch chéo và " thường, gạch chéo không đứng trước " giữ nguyên, "" trong ngoặc -> " thường.
// Biến môi trường bắt đầu bằng = (Windows tự thêm, như =C:=C:\...) bị bỏ, như libuv.
// Thanh ghi: rbp = số đơn vị UTF-16 dòng lệnh (kể cả 0 cuối), r12 = của khối biến, r13 = gốc vùng.
// Vùng = con trỏ (rbp + r12 + 3 ô) + chuỗi dòng lệnh (3 rbp byte) + khối biến (3 r12 byte); số đối số <= rbp, số biến <= r12.
function emitWinArgs(P, Lb, wc) {
  const cbuf = r => { P("lea rax, [rbp + r12 + 3]"); P(`lea ${r}, [r13 + rax*8]`); };
  const utf8 = (src, n, dst) => wc("WideCharToMultiByte", () => {
    P(`mov qword ptr [rsp + 32], ${dst}`); P(`lea rax, [${n} + ${n}*2]`); P("mov qword ptr [rsp + 40], rax");
    P("mov qword ptr [rsp + 48], 0"); P("mov qword ptr [rsp + 56], 0"); P("mov ecx, 65001"); P("xor edx, edx"); P(`mov r8, ${src}`); P(`mov r9, ${n}`); });
  const sp = (r, yes) => { P(`cmp ${r}, 32`); P(`je ${yes}`); P(`cmp ${r}, 9`); P(`je ${yes}`); };
  Lb("__wargs"); ["rbx", "rbp", "rsi", "rdi", "r12", "r13"].forEach(r => P(`push ${r}`));
  wc("GetCommandLineW"); P("mov rsi, rax");
  P("xor ebp, ebp"); Lb(".Lwa_cl"); P("movzx eax, word ptr [rsi + rbp*2]"); P("inc rbp"); P("test eax, eax"); P("jnz .Lwa_cl");
  wc("GetEnvironmentStringsW"); P("mov rdi, rax"); P("test rax, rax"); P("jnz .Lwa_e"); P("lea rdi, [rip + __wenv0]");
  Lb(".Lwa_e"); P("xor r12d, r12d");
  Lb(".Lwa_en"); P("movzx eax, word ptr [rdi + r12*2]"); P("inc r12"); P("test eax, eax"); P("jnz .Lwa_en");
  P("cmp r12, 1"); P("je .Lwa_ed");                                       // khối rỗng: chỉ một số 0
  P("movzx eax, word ptr [rdi + r12*2]"); P("test eax, eax"); P("jnz .Lwa_en"); P("inc r12");   // hai số 0 liền: hết khối
  Lb(".Lwa_ed"); P("lea rax, [rbp + r12]"); P("lea rdx, [rax + rax*4]"); P("lea rdx, [rax + rdx*2]"); P("add rdx, 24");   // 11 (rbp + r12) + 24
  wc("VirtualAlloc", () => { P("xor ecx, ecx"); P("mov r8d, 0x3000"); P("mov r9d, 4"); });   // MEM_COMMIT | MEM_RESERVE, PAGE_READWRITE
  P("test rax, rax"); P("jz __nomem"); P("mov r13, rax");
  cbuf("rax"); utf8("rsi", "rbp", "rax"); P("test eax, eax"); P("jz __nomem");      // không đổi được (không xảy ra khi đủ chỗ)
  cbuf("rax"); P("lea rcx, [rbp + rbp*2]"); P("add rax, rcx"); utf8("rdi", "r12", "rax"); P("test eax, eax"); P("jz __nomem");
  // tách đối số: rsi đọc, rdi ghi, r8 ô con trỏ kế tiếp, ecx = đang trong ngoặc kép
  cbuf("rsi"); P("mov rdi, rsi"); P("lea r8, [r13 + 8]");
  P("mov qword ptr [r8], rdi"); P("add r8, 8"); P("xor ecx, ecx");
  Lb(".Lwa_a0"); P("movzx eax, byte ptr [rsi]"); P("test eax, eax"); P("jz .Lwa_a0e");
  P("cmp eax, 34"); P("jne .Lwa_a0n"); P("xor ecx, 1"); P("inc rsi"); P("jmp .Lwa_a0");
  Lb(".Lwa_a0n"); P("test ecx, ecx"); P("jnz .Lwa_a0c"); sp("eax", ".Lwa_a0s");
  Lb(".Lwa_a0c"); P("mov byte ptr [rdi], al"); P("inc rdi"); P("inc rsi"); P("jmp .Lwa_a0");
  Lb(".Lwa_a0s"); P("inc rsi");
  Lb(".Lwa_a0e"); P("mov byte ptr [rdi], 0"); P("inc rdi");
  Lb(".Lwa_sk"); P("movzx eax, byte ptr [rsi]"); P("cmp eax, 32"); P("je .Lwa_sk1"); P("cmp eax, 9"); P("jne .Lwa_sk2");
  Lb(".Lwa_sk1"); P("inc rsi"); P("jmp .Lwa_sk");
  Lb(".Lwa_sk2"); P("test eax, eax"); P("jz .Lwa_end");
  P("mov qword ptr [r8], rdi"); P("add r8, 8"); P("xor ecx, ecx");
  Lb(".Lwa_c"); P("movzx eax, byte ptr [rsi]"); P("test eax, eax"); P("jz .Lwa_ce");
  P("test ecx, ecx"); P("jnz .Lwa_c1"); sp("eax", ".Lwa_ce");
  Lb(".Lwa_c1"); P("cmp eax, 92"); P("je .Lwa_bs"); P("cmp eax, 34"); P("je .Lwa_q");
  P("mov byte ptr [rdi], al"); P("inc rdi"); P("inc rsi"); P("jmp .Lwa_c");
  Lb(".Lwa_q"); P("test ecx, ecx"); P("jz .Lwa_qt"); P("cmp byte ptr [rsi + 1], 34"); P("jne .Lwa_qt");
  P("mov byte ptr [rdi], 34"); P("inc rdi"); P("add rsi, 2"); P("jmp .Lwa_c");
  Lb(".Lwa_qt"); P("xor ecx, 1"); P("inc rsi"); P("jmp .Lwa_c");
  Lb(".Lwa_bs"); P("xor edx, edx");                                       // rdx = số gạch chéo liền nhau
  Lb(".Lwa_bs1"); P("cmp byte ptr [rsi], 92"); P("jne .Lwa_bs2"); P("inc rsi"); P("inc rdx"); P("jmp .Lwa_bs1");
  Lb(".Lwa_bs2"); P("mov r9, rdx"); P("cmp byte ptr [rsi], 34"); P("jne .Lwa_bs3"); P("shr rdx, 1");
  Lb(".Lwa_bs3"); P("test rdx, rdx"); P("jz .Lwa_bs4"); P("mov byte ptr [rdi], 92"); P("inc rdi"); P("dec rdx"); P("jmp .Lwa_bs3");
  Lb(".Lwa_bs4"); P("cmp byte ptr [rsi], 34"); P("jne .Lwa_c"); P("test r9d, 1"); P("jz .Lwa_c");   // số lẻ: " thường
  P("mov byte ptr [rdi], 34"); P("inc rdi"); P("inc rsi"); P("jmp .Lwa_c");
  Lb(".Lwa_ce"); P("test eax, eax"); P("jz .Lwa_ce0"); P("inc rsi");    // bỏ dấu cách trước khi ghi 0 (chỗ ghi có thể trùng chỗ đọc)
  Lb(".Lwa_ce0"); P("mov byte ptr [rdi], 0"); P("inc rdi"); P("jmp .Lwa_sk");
  Lb(".Lwa_end"); P("mov qword ptr [r8], 0"); P("add r8, 8");
  P("mov rax, r8"); P("sub rax, r13"); P("shr rax, 3"); P("sub rax, 2"); P("mov qword ptr [r13], rax");   // argc
  cbuf("rsi"); P("lea rax, [rbp + rbp*2]"); P("add rsi, rax");          // khối biến UTF-8
  Lb(".Lwa_ev"); P("movzx eax, byte ptr [rsi]"); P("test eax, eax"); P("jz .Lwa_evd");
  P("cmp eax, 61"); P("je .Lwa_ev1"); P("mov qword ptr [r8], rsi"); P("add r8, 8");
  Lb(".Lwa_ev1"); P("movzx eax, byte ptr [rsi]"); P("inc rsi"); P("test eax, eax"); P("jnz .Lwa_ev1"); P("jmp .Lwa_ev");
  Lb(".Lwa_evd"); P("mov qword ptr [r8], 0"); P("mov qword ptr [rip + __argp], r13");
  ["r13", "r12", "rdi", "rsi", "rbp", "rbx"].forEach(r => P(`pop ${r}`)); P("ret");
}

// phần dữ liệu: __argp trỏ chỗ argc (chế độ wasi: khối của hệ điều hành; chế độ gọi: danh sách rỗng như
// WASI({ args: [], env: {} }) bên Node), struct sigaction cho SIG_IGN, bảng errno
function wasiData(m, out) {
  if (!m.imports.length) return;
  out.push("    .p2align 3", "__nostack:", "    .quad 0, 0, 0", "__argp:", "    .quad __nostack");
  if (m.os === "windows") { out.push("__wenv0:", "    .short 0, 0"); return; }
  out.push("__sigign:", "    .quad 1, 0, 0, 0");                // sa_handler = SIG_IGN, còn lại 0
  out.push("__errmap:", `    .byte ${ERRMAP.join(", ")}`);
}
function wasiBss(m, out) {
  if (!m.imports.length) return;
  if (m.os === "windows") out.push("    .p2align 4", "__wts:", "    .zero 32", "__wn:", "    .zero 4", "__wlen:", "    .zero 4");
  else out.push("    .p2align 4", "__iov:", `    .zero ${16 * 1024}`, "__ts:", "    .zero 16");
}

module.exports = { checkImports, emitWasi, wasiData, wasiBss, FUNCS, SYS, K32_WASI, BCRYPT };
