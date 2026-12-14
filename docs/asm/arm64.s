// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Cùng các hàm đó, hạ xuống ARM64 (AArch64, quy ước AAPCS64: tham số w0/x0, w1/x1; kết quả w0/x0).
// Chip điện thoại Android dùng kiến trúc này. Kiểm tra: sh tools/kiem-asm.sh (dịch bằng clang, chạy trong bộ giả lập và trên qemu-aarch64, chưa chạy trên chip ARM thật)
    .text

    .globl cong                 // @0:1 cộng 2
cong:
    add  w0, w0, w1             // @32 0  @32 1  @106
    ret                         // @11

    .globl lon_nhat             // @0:1 lon_nhat 2
lon_nhat:
    cmp  w0, w1                 // @32 0  @32 1  @74 (i32.gt_s)
    csel w0, w0, w1, gt         // @4.127 @32 0 @5 @32 1 @11
    ret                         // @11

    .globl giai_thua            // @0:1 giai_thua 126 : 126
giai_thua:
    mov  x1, x0                 // tham số 0 chuyển sang x1
    mov  x0, #1                 // @66 1  @33 1
1:  cbz  x1, 2f                 // @32 0  @80  @13 1   (so với 0 và nhảy trong một lệnh)
    mul  x0, x0, x1             // @32 1  @32 0  @126  @33 1
    sub  x1, x1, #1             // @32 0  @66 1  @125  @33 0
    b    1b                     // @12 0
2:  ret                         // @32 1  @11

    // i32.load độ lệch 8: x0 = địa chỉ gốc vùng nhớ, w1 = địa chỉ WebAssembly (không dấu)
    .globl doc_i32
doc_i32:
    add  x0, x0, w1, uxtw       // nới w1 thành 64 bit không dấu rồi cộng vào gốc
    ldr  w0, [x0, #8]           // @40 2 8
    ret

    // Cổng gọi hệ điều hành trên Linux/Android ARM64: số hiệu đặt ở x8, gọi bằng svc #0.
    // write = 64, exit = 93 (bảng syscall chung của Linux cho ARM64).
    .globl ghi_ra
ghi_ra:                         // x0 = địa chỉ chuỗi, x1 = độ dài
    mov  x2, x1
    mov  x1, x0
    mov  x0, #1                 // đầu ra chuẩn
    mov  x8, #64                // write
    svc  #0
    ret
