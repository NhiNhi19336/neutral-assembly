# @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
# SPDX-License-Identifier: Apache-2.0
#
# Hạ tay vài hàm từ lớp @ xuống x86-64 (Linux, quy ước gọi System V: tham số rdi, rsi; kết quả rax).
# Mỗi dòng ghi chú là các lệnh @ mà đoạn máy đó thay thế. Kiểm tra: sh tools/kiem-asm.sh
    .intel_syntax noprefix
    .text

    .globl cong                 # @0:1 cộng 2
cong:
    lea  eax, [rdi + rsi]       # @32 0  @32 1  @106
    ret                         # @11

    .globl lon_nhat             # @0:1 lon_nhat 2
lon_nhat:
    mov  eax, esi               # nhánh @5: @32 1
    cmp  edi, esi               # @32 0  @32 1  @74 (i32.gt_s)
    cmovg eax, edi              # @4.127 ... @32 0 : chọn không cần nhảy
    ret                         # @11 @11

    .globl giai_thua            # @0:1 giai_thua 126 : 126
giai_thua:
    mov  rax, 1                 # @66 1  @33 1      (biến 1 nằm ở rax)
.Lvong:                         # @2 64  @3 64
    test rdi, rdi               # @32 0  @80 (i64.eqz)
    jz   .Lthoat                # @13 1
    imul rax, rdi               # @32 1  @32 0  @126  @33 1
    dec  rdi                    # @32 0  @66 1  @125  @33 0
    jmp  .Lvong                 # @12 0
.Lthoat:                        # @11 @11
    ret                         # @32 1  @11

    # Đọc bộ nhớ tuyến tính: i32.load với độ lệch 8.
    # rdi = địa chỉ gốc của vùng nhớ (máy ảo giữ), esi = địa chỉ trong WebAssembly (i32 không dấu).
    .globl doc_i32
doc_i32:
    mov  esi, esi               # nới 32 -> 64 bit không dấu (địa chỉ WebAssembly luôn là số không dấu)
    mov  eax, [rdi + rsi + 8]   # @32 0  @40 2 8  (i32.load căn lề 2, độ lệch 8)
    ret

    # Cổng gọi hệ điều hành: write(1, chuỗi, độ dài) rồi trả số byte đã ghi.
    # Số hiệu syscall Linux x86-64: write = 1, exit = 60.
    .globl ghi_ra
ghi_ra:                         # rdi = địa chỉ chuỗi, rsi = độ dài
    mov  rdx, rsi
    mov  rsi, rdi
    mov  edi, 1                 # 1 = đầu ra chuẩn
    mov  eax, 1                 # 1 = write
    syscall
    ret
    .section .note.GNU-stack,"",@progbits
