// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Chạy thử các hàm ARM64 hạ tay (arm64.s), cùng các ca với thu-x86.c. Đếm chỗ sai ở x19, in kết quả, thoát.
// Ghép: clang --target=aarch64-linux-gnu -c; ld.lld -static -e _start. Chạy: node tools/gia-lap-arm64.js
    .text
    .globl _start
_start:
    mov  x19, #0
    mov  w0, #2;  mov w1, #3;  bl cong;      cmp w0, #5;  cinc x19, x19, ne
    mov  w0, #7;  mov w1, #12; bl lon_nhat;  cmp w0, #12; cinc x19, x19, ne
    mov  w0, #-1; mov w1, #-9; bl lon_nhat;  cmn w0, #1;  cinc x19, x19, ne
    mov  x0, #20; bl giai_thua
    ldr  x1, =2432902008176640000;           cmp x0, x1;  cinc x19, x19, ne
    mov  x0, #0;  bl giai_thua;              cmp x0, #1;  cinc x19, x19, ne
    adrp x0, mem; add x0, x0, :lo12:mem
    mov  w1, #42; str w1, [x0, #24]
    mov  w1, #16; bl doc_i32;                cmp w0, #42; cinc x19, x19, ne
    adrp x0, msg; add x0, x0, :lo12:msg
    mov  x1, #(msg_end - msg); bl ghi_ra;    cmp x0, #(msg_end - msg); cinc x19, x19, ne
    cbnz x19, 1f
    adrp x0, dung; add x0, x0, :lo12:dung; mov x1, #(dung_end - dung); bl ghi_ra; b 2f
1:  adrp x0, sai; add x0, x0, :lo12:sai; mov x1, #(sai_end - sai); bl ghi_ra
2:  mov  x0, x19
    mov  x8, #93
    svc  #0
    .data
msg: .ascii "ghi_ra qua syscall: ok\n"
msg_end:
dung: .ascii "ARM64: đúng cả 5 hàm\n"
dung_end:
sai: .ascii "ARM64: có chỗ sai\n"
sai_end:
    .bss
mem: .zero 64
