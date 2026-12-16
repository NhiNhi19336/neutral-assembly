// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// kernel32 giả để chạy bản Windows của bộ dịch x86-64 trên Linux (chỉ cho bài thử, không phải Windows thật).
// Đủ 5 hàm bộ dịch gọi, theo cách gọi Win64, và cố ý khắt khe hơn Windows để lộ lỗi gọi sai:
//   - lúc vào hàm, ngăn xếp phải canh 16 byte (rsp + 8 chia hết cho 16), sai thì thoát 90;
//   - ghi rác vào 32 byte trống (shadow space) của bên gọi, và xoá rác mọi thanh ghi Win64 cho phép hỏng
//     (rax, rcx, rdx, r8 - r11, xmm0 - xmm5) trước khi về, nên bên gọi giữ gì ở đó là lộ ngay;
//   - ReadFile và WriteFile mỗi lần chỉ đọc/ghi tối đa 5 byte, để thử vòng đọc/ghi dở dang;
//     hết dữ liệu thì ReadFile trả FALSE (như ống bị đóng trên Windows);
//   - VirtualAlloc: giữ chỗ (MEM_RESERVE) bằng mmap không quyền, xin dùng (MEM_COMMIT) bằng mprotect, nên chạm
//     trang chưa xin là chết tín hiệu SIGSEGV. Tham số lạ thì thoát 93.
// Tay cầm (handle) stdin/stdout/stderr là 0x1000 + số fd Linux.
    .intel_syntax noprefix
    .text
.macro VAO
    lea rax, [rsp + 8]
    test al, 15
    jnz k32_lech
.endm
.macro VE
    movabs rcx, 0x5a5a5a5a5a5a5a5a
    mov qword ptr [rsp + 8], rcx
    mov qword ptr [rsp + 16], rcx
    mov qword ptr [rsp + 24], rcx
    mov qword ptr [rsp + 32], rcx
    mov rdx, rcx
    mov r8, rcx
    mov r9, rcx
    mov r10, rcx
    mov r11, rcx
    movq xmm0, rcx
    movq xmm1, rcx
    movq xmm2, rcx
    movq xmm3, rcx
    movq xmm4, rcx
    movq xmm5, rcx
    ret
.endm
k32_lech:
    mov edi, 90
    mov eax, 231
    syscall
k32_la:
    mov edi, 93
    mov eax, 231
    syscall

k32_GetStdHandle:
    VAO
    mov eax, -10
    sub eax, ecx                  // -10 -> 0, -11 -> 1, -12 -> 2
    cmp eax, 2
    ja k32_la
    add eax, 0x1000
    VE
k32_ReadFile:
    VAO
    cmp qword ptr [rsp + 40], 0   // lpOverlapped phải NULL
    jne k32_la
    test r9, r9
    jz k32_la
    mov dword ptr [r9], 0
    push r9
    lea rdi, [rcx - 0x1000]       // fd
    mov rsi, rdx
    mov edx, r8d
    cmp edx, 5
    jbe 1f
    mov edx, 5
1:  xor eax, eax                  // read
    syscall
    pop r9
    test rax, rax
    jle 2f
    mov dword ptr [r9], eax
    mov eax, 1
    jmp 3f
2:  xor eax, eax                  // hết dữ liệu hoặc lỗi: FALSE
3:  VE
k32_WriteFile:
    VAO
    cmp qword ptr [rsp + 40], 0
    jne k32_la
    test r9, r9
    jz k32_la
    mov dword ptr [r9], 0
    push r9
    lea rdi, [rcx - 0x1000]
    mov rsi, rdx
    mov edx, r8d
    cmp edx, 5
    jbe 1f
    mov edx, 5
1:  mov eax, 1                    // write
    syscall
    pop r9
    test rax, rax
    js 2f
    mov dword ptr [r9], eax
    mov eax, 1
    jmp 3f
2:  xor eax, eax
3:  VE
k32_ExitProcess:
    VAO
    mov edi, ecx
    mov eax, 231
    syscall
k32_VirtualAlloc:
    VAO
    cmp r8d, 0x2000               // MEM_RESERVE, địa chỉ 0, PAGE_NOACCESS
    jne 1f
    test rcx, rcx
    jnz k32_la
    cmp r9d, 1
    jne k32_la
    xor edi, edi                  // mmap(0, size, PROT_NONE, MAP_PRIVATE | MAP_ANONYMOUS | MAP_NORESERVE, -1, 0)
    mov rsi, rdx
    xor edx, edx
    mov r10d, 0x4022
    mov r8, -1
    xor r9d, r9d
    mov eax, 9
    syscall
    cmp rax, -4096
    jbe 4f
    xor eax, eax
    jmp 4f
1:  cmp r8d, 0x1000               // MEM_COMMIT, PAGE_READWRITE
    jne k32_la
    cmp r9d, 4
    jne k32_la
    mov rdi, rcx                  // mprotect(addr, size làm tròn lên trang, PROT_READ | PROT_WRITE)
    lea rsi, [rdx + 4095]
    and rsi, -4096
    mov edx, 3
    push rdi
    mov eax, 10
    syscall
    pop rdi
    test rax, rax
    mov rax, rdi
    jz 4f
    xor eax, eax
4:  VE

    .data
    .p2align 3
    .globl __imp_GetStdHandle, __imp_ReadFile, __imp_WriteFile, __imp_ExitProcess, __imp_VirtualAlloc
__imp_GetStdHandle: .quad k32_GetStdHandle
__imp_ReadFile:     .quad k32_ReadFile
__imp_WriteFile:    .quad k32_WriteFile
__imp_ExitProcess:  .quad k32_ExitProcess
__imp_VirtualAlloc: .quad k32_VirtualAlloc
