// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// WASI preview1 cho bộ dịch RISC-V (src/riscv64.js): 11 hàm cơ bản, gọi thẳng nhân Linux riscv64. Theo đúng cách đã kiểm ở ARM64
// (thứ tự kiểm lỗi của node:wasi). Hàm khác trong 46 hàm thì báo lỗi rõ khi dịch.
// WASI preview1 for the RISC-V translator: 11 basic functions as direct Linux system calls, with the same error order as
// node:wasi. The other WASI functions are refused at translation time.
//
//   - Hàm nhập f{i} gọi như hàm thường: a0 trỏ ô tham số, kết quả (errno WASI) ghi đè ô đầu, đủ 8 byte. Dùng t*, a*, s2..s7;
//     mã dịch từ @_x không dùng s2..s7. / Called like any function; uses t*, a*, s2..s7, which translated code never touches.
//   - Biên như Node: địa chỉ < cỡ bộ nhớ và địa chỉ + độ dài <= cỡ, kể cả độ dài 0; sai thì 61 (overflow), kiểm hết trước khi
//     gọi hệ thống. / Bounds like Node, all checked before the first system call.
//   - Con trỏ WASI có thể lệch hàng nên số 32 bit trong bộ nhớ đọc ghi từng byte. / WASI pointers may be misaligned: byte-wise access.
//   - fd: chỉ 0, 1, 2 (đang mở lúc khởi động); số khác trả 8 (badf). / only stdio descriptors that were open at start.
"use strict";
const WASI = require("./wasi.js");
const { ERRMAP } = require("./arm64-wasi.js");

const DONE = ["args_get", "args_sizes_get", "environ_get", "environ_sizes_get", "clock_res_get", "clock_time_get", "fd_read", "fd_write",
  "random_get", "sched_yield", "proc_exit"];
// số lời gọi hệ thống chung của Linux (asm-generic), riscv64 dùng đúng bảng này / the generic Linux system call numbers
const SYS = { readv: 65, writev: 66, fstat: 80, exit_group: 94, clock_gettime: 113, clock_getres: 114, sched_yield: 124, rt_sigaction: 134, getrandom: 278 };

function checkImports(m, Err) {
  for (const im of m.imports) {
    if (im.module !== WASI.MODULE || !DONE.includes(im.name)) throw new Err(`hàm nhập ${im.module}.${im.name} chưa hỗ trợ (RISC-V mới có 11 hàm WASI preview1: ${DONE.join(", ")})`);
    const t = m.types[im.type], want = WASI.FUNCS[im.name];
    if (t.params.join() !== want[0].join() || t.results.join() !== want[1].join()) throw new Err(`hàm nhập ${im.name} sai chữ ký WASI`);
  }
}

function emitWasi(m, out) {
  if (!m.imports.length) return;
  const P = s => s.split("; ").forEach(x => out.push("    " + x)), Lb = l => out.push(l + ":");
  const sys = n => P(`li a7, ${n}; ecall`);
  m.imports.forEach((im, i) => {
    const l = s => `.Lw${i}_${s}`, ok = () => P("li a0, 0; j __wret");
    // t0 = đầu mảng con trỏ (argv hay envp), t1 = số chuỗi, t2 = tổng byte kể cả byte 0 cuối / pointer array, count, total bytes
    const strList = env => {
      P("la t0, __sp0; ld t0, 0(t0); addi t0, t0, 8");
      if (env) { Lb(l("skip")); P(`ld t3, 0(t0); addi t0, t0, 8; bnez t3, ${l("skip")}`); }
      P("li t1, 0; li t2, 0; mv t4, t0");
      Lb(l("cnt")); P(`ld t3, 0(t4); beqz t3, ${l("cntd")}`);
      Lb(l("len")); P(`lbu t5, 0(t3); addi t3, t3, 1; addi t2, t2, 1; bnez t5, ${l("len")}; addi t1, t1, 1; addi t4, t4, 8; j ${l("cnt")}`);
      Lb(l("cntd"));
    };
    Lb(`f${i}`); P(`# nhập ${im.module}.${im.name}`);
    if (im.name === "proc_exit") { P("lwu a0, 0(a0)"); sys(SYS.exit_group); return; }
    P("mv s2, ra; mv s3, a0");
    switch (im.name) {
      case "args_sizes_get": case "environ_sizes_get":            // (nơi ghi số chuỗi, nơi ghi tổng byte)
        P("lwu a0, 0(s3); li a1, 4; call __wchk; lwu a0, 8(s3); li a1, 4; call __wchk"); strList(im.name[0] === "e");
        P("mv s4, t2; mv a1, t1; lwu a0, 0(s3); call __wst32; mv a1, s4; lwu a0, 8(s3); call __wst32"); ok(); break;
      case "args_get": case "environ_get":                        // (mảng con trỏ u32, vùng chuỗi)
        strList(im.name[0] === "e"); P("mv s4, t0; lwu s5, 0(s3); lwu s6, 8(s3); mv a0, s5; slli a1, t1, 2; call __wchk; mv a0, s6; mv a1, t2; call __wchk");
        Lb(l("cp")); P(`ld s7, 0(s4); beqz s7, ${l("ok")}; mv a0, s5; mv a1, s6; call __wst32`);
        Lb(l("cpb")); P(`lbu t5, 0(s7); addi s7, s7, 1; add t4, s11, s6; sb t5, 0(t4); addi s6, s6, 1; bnez t5, ${l("cpb")}; addi s4, s4, 8; addi s5, s5, 4; j ${l("cp")}`);
        Lb(l("ok")); ok(); break;
      case "clock_time_get": case "clock_res_get": {              // kết quả u64 nano giây / u64 nanoseconds
        const time = im.name === "clock_time_get";
        P(`lwu s4, ${time ? 16 : 8}(s3); mv a0, s4; li a1, 8; call __wchk; lwu a0, 0(s3); li t0, 3; bgtu a0, t0, ${l("inval")}; la a1, __ts`); sys(time ? SYS.clock_gettime : SYS.clock_getres);
        P("bltz a0, __werr; la t0, __ts; ld t1, 0(t0); ld t2, 8(t0); li t3, 1000000000; mul t1, t1, t3; add s5, t1, t2");
        P("mv a0, s4; mv a1, s5; call __wst32; addi a0, s4, 4; srli a1, s5, 32; call __wst32"); ok();
        Lb(l("inval")); P("li a0, 28; j __wret"); break;
      }
      case "random_get":                                          // (vùng, độ dài); bị ngắt (EINTR) thì gọi lại / retry on EINTR
        P("lwu a0, 0(s3); lwu a1, 8(s3); call __wchk; lwu s4, 0(s3); add s4, s11, s4; lwu s5, 8(s3)");
        Lb(l("rnd")); P(`beqz s5, ${l("ok")}; mv a0, s4; mv a1, s5; li a2, 0`); sys(SYS.getrandom);
        P(`li t0, -4; beq a0, t0, ${l("rnd")}; bltz a0, __werr; add s4, s4, a0; sub s5, s5, a0; j ${l("rnd")}`); Lb(l("ok")); ok(); break;
      case "sched_yield": sys(SYS.sched_yield); ok(); break;
      case "fd_read": case "fd_write":                            // (fd, mảng iovec, số iovec, nơi ghi số byte)
        P(`li a4, ${im.name === "fd_read" ? SYS.readv : SYS.writev}; j __wrw`); break;
    }
  });
  // __wret(a0 = errno): ghi kết quả rồi về / store the result and return
  Lb("__wret"); P("sd a0, 0(s3); mv ra, s2; ret");
  Lb("__woob"); P("li a0, 61; j __wret");
  Lb("__wbadf"); P("li a0, 8; j __wret");
  Lb("__werr"); P(`neg a0, a0; li t0, ${ERRMAP.length}; bgeu a0, t0, .Lwio; la t0, __errmap; add t0, t0, a0; lbu a0, 0(t0); j __wret`); Lb(".Lwio"); P("li a0, 29; j __wret");
  // __wchk(a0 địa chỉ, a1 độ dài): chỉ dùng t5 / clobbers t5 only
  Lb("__wchk"); P("bgeu a0, s10, __woob; sub t5, s10, a0; bgtu a1, t5, __woob; ret");
  // __wst32(a0 địa chỉ wasm, a1 số): ghi 4 byte; __wld32(a0) -> a1 nới 0; dùng t3..t5 / 4-byte store and load, any alignment
  Lb("__wst32"); P("add t4, s11, a0; sb a1, 0(t4); srli t5, a1, 8; sb t5, 1(t4); srli t5, a1, 16; sb t5, 2(t4); srli t5, a1, 24; sb t5, 3(t4); ret");
  Lb("__wld32"); P("add t4, s11, a0; lbu a1, 0(t4); lbu t5, 1(t4); slli t5, t5, 8; or a1, a1, t5; lbu t5, 2(t4); slli t5, t5, 16; or a1, a1, t5; lbu t5, 3(t4); slli t5, t5, 24; or a1, a1, t5; ret");
  // __wrw(a4 = số lời gọi): kiểm mảng iovec, ô kết quả, từng vùng đệm, rồi fd (thứ tự của Node); gom iovec 32 bit thành iovec
  // Linux, mỗi lần tối đa 1024 (IOV_MAX), lần nào làm ít hơn đã xin thì dừng. Đã chuyển được một phần rồi mới lỗi thì báo phần đã chuyển, như libuv.
  // checks in Node's order, then converts 32-bit iovecs to Linux iovecs, at most 1024 per call, stopping on a short transfer; an error after a partial transfer reports the partial count
  Lb("__wrw"); P("mv s7, a4; lwu s4, 8(s3); lwu s5, 16(s3); mv a0, s4; slli a1, s5, 3; call __wchk; lwu a0, 24(s3); li a1, 4; call __wchk; li s6, 0");
  Lb(".Lrw_c"); P("bgeu s6, s5, .Lrw_cd; slli a0, s6, 3; add a0, s4, a0; call __wld32; mv a2, a1; addi a0, a0, 4; call __wld32; mv a0, a2; call __wchk; addi s6, s6, 1; j .Lrw_c");
  Lb(".Lrw_cd"); P("lwu t0, 0(s3); li t1, 3; bgeu t0, t1, __wbadf; la t1, __fdok; add t1, t1, t0; lbu t1, 0(t1); beqz t1, __wbadf; li s6, 0; li a6, 0");   // s6 = iovec kế, a6 = tổng byte
  Lb(".Lrw_1"); P("bgeu s6, s5, .Lrw_9; la a3, __iov; li a2, 0; li a5, 0");            // a2 = số iovec lần này, a5 = số byte đã xin
  Lb(".Lrw_2"); P("bgeu s6, s5, .Lrw_3; li t0, 1024; bgeu a2, t0, .Lrw_3; slli a0, s6, 3; add a0, s4, a0; call __wld32; add t0, s11, a1; sd t0, 0(a3); addi a0, a0, 4; call __wld32; sd a1, 8(a3); add a5, a5, a1; addi a3, a3, 16; addi a2, a2, 1; addi s6, s6, 1; j .Lrw_2");
  Lb(".Lrw_3"); P("lwu a0, 0(s3); la a1, __iov; mv a7, s7; ecall; bltz a0, .Lrw_e; add a6, a6, a0; bgeu a0, a5, .Lrw_1");
  Lb(".Lrw_9"); P("mv a1, a6; lwu a0, 24(s3); call __wst32; li a0, 0; j __wret");
  Lb(".Lrw_e"); P("beqz a6, __werr; j .Lrw_9");
  // __winit: bỏ qua SIGPIPE như Node (ghi vào ống đã đóng trả 64), nhớ fd 0..2 nào đang mở / ignore SIGPIPE, remember which stdio are open
  Lb("__winit"); P("li a0, 13; la a1, __sigign; li a2, 0; li a3, 8"); sys(SYS.rt_sigaction); P("li t0, 0");
  Lb(".Lwi"); P("mv a0, t0; la a1, __wst"); sys(SYS.fstat); P("seqz a0, a0; la t1, __fdok; add t1, t1, t0; sb a0, 0(t1); addi t0, t0, 1; li t1, 3; bltu t0, t1, .Lwi; ret");
}
const wasiData = () => ["__sigign:", "    .quad 1, 0, 0, 0", "__errmap:", `    .byte ${ERRMAP.join(", ")}`, "    .p2align 3"];   // SIG_IGN = 1
const wasiBss = () => ["__ts:", "    .zero 16", "__iov:", `    .zero ${16 * 1024}`, "__wst:", "    .zero 128", "__fdok:", "    .zero 8"];

module.exports = { checkImports, emitWasi, wasiData, wasiBss, DONE, SYS };
