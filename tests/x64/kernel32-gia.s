// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// kernel32 giả để chạy bản Windows của bộ dịch x86-64 trên Linux (chỉ cho bài thử, không phải Windows thật).
// Đủ các hàm bộ dịch gọi (5 hàm viết ở đây, phần WASI viết bằng C trong kernel32-gia-wasi.c), theo cách gọi Win64, và cố ý khắt khe hơn Windows để lộ lỗi gọi sai:
//   - lúc vào hàm, ngăn xếp phải canh 16 byte (rsp + 8 chia hết cho 16), sai thì thoát 90;
//   - ghi rác vào 32 byte trống (shadow space) của bên gọi, và xoá rác mọi thanh ghi Win64 cho phép hỏng
//     (rax, rcx, rdx, r8 - r11, xmm0 - xmm5) trước khi về, nên bên gọi giữ gì ở đó là lộ ngay;
//   - ReadFile trên ống, thiết bị ký tự mỗi lần chỉ đọc tối đa 5 byte (tệp thường thì đọc đủ; có OVERLAPPED thì sang phần C), để thử vòng đọc dở dang; hết dữ liệu thì trả FALSE (như ống bị đóng
//     trên Windows). WriteFile ghi hết rồi mới về, như Windows với ống và cửa sổ lệnh chặn;
//   - VirtualAlloc: giữ chỗ (MEM_RESERVE) bằng mmap không quyền, xin dùng (MEM_COMMIT) bằng mprotect, nên chạm
//     trang chưa xin là chết tín hiệu SIGSEGV; giữ chỗ và xin dùng một lần (MEM_COMMIT | MEM_RESERVE) bằng mmap
//     đọc ghi. Tham số lạ thì thoát 93.
//   - ReadFile/WriteFile hỏng thì đặt mã lỗi cho GetLastError như Windows: hết dữ liệu 109 (ERROR_BROKEN_PIPE),
//     EBADF 6, EPIPE 232, còn lại 31. Bỏ qua SIGPIPE ngay từ GetStdHandle (Windows không có tín hiệu này).
// Tay cầm (handle) stdin/stdout/stderr là 0x1000 + số fd Linux. Các hàm cho WASI viết bằng C ở kernel32-gia-wasi.c,
// gọi qua vỏ BOC bên dưới (vẫn kiểm canh ngăn xếp lúc vào và xoá rác thanh ghi lúc về).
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
    push rsi                      // rsi, rdi: Win64 bắt bên được gọi giữ nguyên
    push rdi
    push rcx
    mov edi, 13                   // rt_sigaction(SIGPIPE, SIG_IGN)
    lea rsi, [rip + k32_sigign]
    xor edx, edx
    mov r10d, 8
    mov eax, 13
    syscall
    pop rcx
    pop rdi
    pop rsi
    mov eax, -10
    sub eax, ecx                  // -10 -> 0, -11 -> 1, -12 -> 2
    cmp eax, 2
    ja k32_la
    add eax, 0x1000
    VE
k32_ReadFile:
    VAO
    cmp qword ptr [rsp + 40], 0   // có lpOverlapped: phần C (kernel32-gia-wasi.c)
    jne k32_ReadFileOv
    test r9, r9
    jz k32_la
    mov dword ptr [r9], 0
    push rsi
    push rdi
    push r9
    lea rdi, [rcx - 0x1000]       // fd
    push rdx
    lea rsi, [rip + k32_st]       // fstat: tệp thường thì đọc đủ (như đĩa trên Windows), loại khác tối đa 5 byte
    mov eax, 5
    syscall
    pop rsi
    mov edx, r8d
    test rax, rax
    jnz 4f
    mov eax, dword ptr [rip + k32_st + 24]
    and eax, 0xf000
    cmp eax, 0x8000
    je 1f
4:  cmp edx, 5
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
2:  call k32_datloi               // hết dữ liệu hoặc lỗi: FALSE
3:  pop rdi
    pop rsi
    VE
k32_WriteFile:
    VAO
    cmp qword ptr [rsp + 40], 0
    jne k32_WriteFileOv
    test r9, r9
    jz k32_la
    mov dword ptr [r9], 0
    push rsi
    push rdi
    push r9
    lea rdi, [rcx - 0x1000]
    mov rsi, rdx
    mov edx, r8d                  // rdx = số byte còn phải ghi
1:  test rdx, rdx
    jz 2f
    mov eax, 1                    // write (syscall giữ rdi, rsi, rdx)
    syscall
    test rax, rax
    js 4f
    add rsi, rax
    sub rdx, rax
    mov r9, qword ptr [rsp]
    add dword ptr [r9], eax
    jmp 1b
2:  pop r9
    mov eax, 1
    jmp 3f
4:  pop r9
    call k32_datloi
3:  pop rdi
    pop rsi
    VE
// rax = kết quả read/write (0 hoặc -errno) -> k32_loi theo mã Windows; trả rax = 0 (FALSE)
k32_datloi:
    mov ecx, 109
    test rax, rax
    jz 1f
    mov ecx, 6
    cmp rax, -9
    je 1f
    mov ecx, 232
    cmp rax, -32
    je 1f
    mov ecx, 31
1:  mov dword ptr [rip + k32_loi], ecx
    xor eax, eax
    ret
k32_ExitProcess:
    VAO
    mov edi, ecx
    mov eax, 231
    syscall
k32_VirtualAlloc:
    VAO
    push rsi
    push rdi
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
1:  cmp r8d, 0x3000               // MEM_COMMIT | MEM_RESERVE, địa chỉ 0, PAGE_READWRITE
    jne 5f
    test rcx, rcx
    jnz k32_la
    cmp r9d, 4
    jne k32_la
    xor edi, edi
    mov rsi, rdx
    mov edx, 3
    mov r10d, 0x22
    mov r8, -1
    xor r9d, r9d
    mov eax, 9
    syscall
    cmp rax, -4096
    jbe 4f
    xor eax, eax
    jmp 4f
5:  cmp r8d, 0x1000               // MEM_COMMIT, PAGE_READWRITE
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
4:  pop rdi
    pop rsi
    VE

// vỏ cho hàm C (ms_abi): cất địa chỉ về ra chỗ riêng để hàm C thấy đúng khung ngăn xếp của bên gọi (đối số thứ 5 trở đi)
.macro BOC ten
k32_\ten:
    VAO
    pop qword ptr [rip + k32_ve]
    call c_\ten
    push qword ptr [rip + k32_ve]
    VE
.endm
    BOC GetCommandLineW
    BOC GetEnvironmentStringsW
    BOC WideCharToMultiByte
    BOC GetLastError
    BOC GetSystemTimeAsFileTime
    BOC QueryPerformanceCounter
    BOC QueryPerformanceFrequency
    BOC GetCurrentProcess
    BOC GetCurrentThread
    BOC GetProcessTimes
    BOC GetThreadTimes
    BOC SwitchToThread
    BOC BCryptGenRandom
    BOC CloseHandle
    BOC FlushFileBuffers
    BOC GetFileType
    BOC GetConsoleMode
    BOC GetFileInformationByHandle
    BOC GetFileInformationByHandleEx
    BOC SetFileInformationByHandle
    BOC SetFilePointerEx
    BOC GetFileSizeEx
    BOC PeekNamedPipe
    BOC GetNamedPipeInfo
    BOC GetNumberOfConsoleInputEvents
    BOC Sleep
    BOC ReadFileOv
    BOC WriteFileOv

    .data
    .p2align 3
k32_ve: .quad 0
    .p2align 4
k32_st: .zero 144
k32_sigign: .quad 1, 0, 0, 0
    .globl k32_loi
k32_loi: .long 0
    .p2align 3
    .globl __imp_GetStdHandle, __imp_ReadFile, __imp_WriteFile, __imp_ExitProcess, __imp_VirtualAlloc
__imp_GetStdHandle: .quad k32_GetStdHandle
__imp_ReadFile:     .quad k32_ReadFile
__imp_WriteFile:    .quad k32_WriteFile
__imp_ExitProcess:  .quad k32_ExitProcess
__imp_VirtualAlloc: .quad k32_VirtualAlloc
    .globl __imp_GetCommandLineW
__imp_GetCommandLineW: .quad k32_GetCommandLineW
    .globl __imp_GetEnvironmentStringsW
__imp_GetEnvironmentStringsW: .quad k32_GetEnvironmentStringsW
    .globl __imp_WideCharToMultiByte
__imp_WideCharToMultiByte: .quad k32_WideCharToMultiByte
    .globl __imp_GetLastError
__imp_GetLastError: .quad k32_GetLastError
    .globl __imp_GetSystemTimeAsFileTime
__imp_GetSystemTimeAsFileTime: .quad k32_GetSystemTimeAsFileTime
    .globl __imp_QueryPerformanceCounter
__imp_QueryPerformanceCounter: .quad k32_QueryPerformanceCounter
    .globl __imp_QueryPerformanceFrequency
__imp_QueryPerformanceFrequency: .quad k32_QueryPerformanceFrequency
    .globl __imp_GetCurrentProcess
__imp_GetCurrentProcess: .quad k32_GetCurrentProcess
    .globl __imp_GetCurrentThread
__imp_GetCurrentThread: .quad k32_GetCurrentThread
    .globl __imp_GetProcessTimes
__imp_GetProcessTimes: .quad k32_GetProcessTimes
    .globl __imp_GetThreadTimes
__imp_GetThreadTimes: .quad k32_GetThreadTimes
    .globl __imp_SwitchToThread
__imp_SwitchToThread: .quad k32_SwitchToThread
    .globl __imp_BCryptGenRandom
__imp_BCryptGenRandom: .quad k32_BCryptGenRandom
    .globl __imp_CloseHandle
__imp_CloseHandle: .quad k32_CloseHandle
    .globl __imp_FlushFileBuffers
__imp_FlushFileBuffers: .quad k32_FlushFileBuffers
    .globl __imp_GetFileType
__imp_GetFileType: .quad k32_GetFileType
    .globl __imp_GetConsoleMode
__imp_GetConsoleMode: .quad k32_GetConsoleMode
    .globl __imp_GetFileInformationByHandle
__imp_GetFileInformationByHandle: .quad k32_GetFileInformationByHandle
    .globl __imp_GetFileInformationByHandleEx
__imp_GetFileInformationByHandleEx: .quad k32_GetFileInformationByHandleEx
    .globl __imp_SetFileInformationByHandle
__imp_SetFileInformationByHandle: .quad k32_SetFileInformationByHandle
    .globl __imp_SetFilePointerEx
__imp_SetFilePointerEx: .quad k32_SetFilePointerEx
    .globl __imp_GetFileSizeEx
__imp_GetFileSizeEx: .quad k32_GetFileSizeEx
    .globl __imp_PeekNamedPipe
__imp_PeekNamedPipe: .quad k32_PeekNamedPipe
    .globl __imp_GetNamedPipeInfo
__imp_GetNamedPipeInfo: .quad k32_GetNamedPipeInfo
    .globl __imp_GetNumberOfConsoleInputEvents
__imp_GetNumberOfConsoleInputEvents: .quad k32_GetNumberOfConsoleInputEvents
    .globl __imp_Sleep
__imp_Sleep: .quad k32_Sleep
