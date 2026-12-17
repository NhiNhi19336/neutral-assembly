# SIMD x86-64: bảng lệnh @253 ↔ lệnh máy

Sinh tự động bằng `npm run simd-x64` từ `src/x64-simd.js`. Đừng sửa tay tệp này.

Mỗi dòng là đúng các lệnh máy bộ dịch sinh cho một mã, chỉ dùng SSE tới SSE4.2 (có trên Ivy Bridge, không cần AVX).
Tập lệnh dùng ở bảng: SSE, SSE2, SSE4.1, SSE4.2, SSSE3, x86-64. Bộ dịch nạp toán hạng v128 từ ô ngăn xếp vào xmm bằng movups và ghi kết quả lại bằng movups;
hai lệnh đó không in ở từng dòng.

Chỗ giữ: `K(tên)` = hằng 16 byte trong vùng dữ liệu; `{m}` = ô nhớ tuyến tính `[r15 + rax]`; `{s}` = ô vô hướng trên ngăn xếp; `{l}` = byte đầu của làn trong ô v128.

| Mã | Tên | Kiểu | Lệnh máy |
|---|---|---|---|
| @253:0 | v128.load | nạp từ bộ nhớ (rax = địa chỉ đã kiểm biên) | `movups xmm0, xmmword ptr {m}` |
| @253:1 | v128.load8x8_s | nạp từ bộ nhớ (rax = địa chỉ đã kiểm biên) | `pmovsxbw xmm0, qword ptr {m}` |
| @253:2 | v128.load8x8_u | nạp từ bộ nhớ (rax = địa chỉ đã kiểm biên) | `pmovzxbw xmm0, qword ptr {m}` |
| @253:3 | v128.load16x4_s | nạp từ bộ nhớ (rax = địa chỉ đã kiểm biên) | `pmovsxwd xmm0, qword ptr {m}` |
| @253:4 | v128.load16x4_u | nạp từ bộ nhớ (rax = địa chỉ đã kiểm biên) | `pmovzxwd xmm0, qword ptr {m}` |
| @253:5 | v128.load32x2_s | nạp từ bộ nhớ (rax = địa chỉ đã kiểm biên) | `pmovsxdq xmm0, qword ptr {m}` |
| @253:6 | v128.load32x2_u | nạp từ bộ nhớ (rax = địa chỉ đã kiểm biên) | `pmovzxdq xmm0, qword ptr {m}` |
| @253:7 | v128.load8_splat | nạp từ bộ nhớ (rax = địa chỉ đã kiểm biên) | `movzx ecx, byte ptr {m}`<br>`movd xmm0, ecx`<br>`pxor xmm1, xmm1`<br>`pshufb xmm0, xmm1` |
| @253:8 | v128.load16_splat | nạp từ bộ nhớ (rax = địa chỉ đã kiểm biên) | `movzx ecx, word ptr {m}`<br>`movd xmm0, ecx`<br>`pshuflw xmm0, xmm0, 0`<br>`pshufd xmm0, xmm0, 0` |
| @253:9 | v128.load32_splat | nạp từ bộ nhớ (rax = địa chỉ đã kiểm biên) | `movd xmm0, dword ptr {m}`<br>`pshufd xmm0, xmm0, 0` |
| @253:10 | v128.load64_splat | nạp từ bộ nhớ (rax = địa chỉ đã kiểm biên) | `movq xmm0, qword ptr {m}`<br>`punpcklqdq xmm0, xmm0` |
| @253:11 | v128.store | ghi ra bộ nhớ | `movups xmm0, xmmword ptr {s}`<br>`movups xmmword ptr {m}, xmm0` |
| @253:12 | v128.const | hằng 16 byte | `mov rax, (8 byte thấp)`<br>`mov qword ptr {s}, rax`<br>`mov rax, (8 byte cao)`<br>`mov qword ptr {s}+8, rax` |
| @253:13 | i8x16.shuffle | xáo trộn 32 byte của a, b | `pshufb xmm0, K(chọn từ a)`<br>`pshufb xmm1, K(chọn từ b)`<br>`por xmm0, xmm1` |
| @253:14 | i8x16.swizzle | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `paddusb xmm1, K(b70)`<br>`pshufb xmm0, xmm1` |
| @253:15 | i8x16.splat | số → v128 | `movd xmm0, dword ptr {s}`<br>`pxor xmm1, xmm1`<br>`pshufb xmm0, xmm1` |
| @253:16 | i16x8.splat | số → v128 | `movd xmm0, dword ptr {s}`<br>`pshuflw xmm0, xmm0, 0`<br>`pshufd xmm0, xmm0, 0` |
| @253:17 | i32x4.splat | số → v128 | `movd xmm0, dword ptr {s}`<br>`pshufd xmm0, xmm0, 0` |
| @253:18 | i64x2.splat | số → v128 | `movq xmm0, qword ptr {s}`<br>`punpcklqdq xmm0, xmm0` |
| @253:19 | f32x4.splat | số → v128 | `movd xmm0, dword ptr {s}`<br>`pshufd xmm0, xmm0, 0` |
| @253:20 | f64x2.splat | số → v128 | `movq xmm0, qword ptr {s}`<br>`punpcklqdq xmm0, xmm0` |
| @253:21 | i8x16.extract_lane_s | đọc làn ra số | `movsx eax, byte ptr {l}` |
| @253:22 | i8x16.extract_lane_u | đọc làn ra số | `movzx eax, byte ptr {l}` |
| @253:23 | i8x16.replace_lane | thay làn bằng số | `mov eax, dword ptr {s}`<br>`mov byte ptr {l}, al` |
| @253:24 | i16x8.extract_lane_s | đọc làn ra số | `movsx eax, word ptr {l}` |
| @253:25 | i16x8.extract_lane_u | đọc làn ra số | `movzx eax, word ptr {l}` |
| @253:26 | i16x8.replace_lane | thay làn bằng số | `mov eax, dword ptr {s}`<br>`mov word ptr {l}, ax` |
| @253:27 | i32x4.extract_lane | đọc làn ra số | `mov eax, dword ptr {l}` |
| @253:28 | i32x4.replace_lane | thay làn bằng số | `mov eax, dword ptr {s}`<br>`mov dword ptr {l}, eax` |
| @253:29 | i64x2.extract_lane | đọc làn ra số | `mov rax, qword ptr {l}` |
| @253:30 | i64x2.replace_lane | thay làn bằng số | `mov rax, qword ptr {s}`<br>`mov qword ptr {l}, rax` |
| @253:31 | f32x4.extract_lane | đọc làn ra số | `mov eax, dword ptr {l}` |
| @253:32 | f32x4.replace_lane | thay làn bằng số | `mov eax, dword ptr {s}`<br>`mov dword ptr {l}, eax` |
| @253:33 | f64x2.extract_lane | đọc làn ra số | `mov rax, qword ptr {l}` |
| @253:34 | f64x2.replace_lane | thay làn bằng số | `mov rax, qword ptr {s}`<br>`mov qword ptr {l}, rax` |
| @253:35 | i8x16.eq | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pcmpeqb xmm0, xmm1` |
| @253:36 | i8x16.ne | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pcmpeqb xmm0, xmm1`<br>`pcmpeqd xmm1, xmm1`<br>`pxor xmm0, xmm1` |
| @253:37 | i8x16.lt_s | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pcmpgtb xmm1, xmm0`<br>`movaps xmm0, xmm1` |
| @253:38 | i8x16.lt_u | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `movaps xmm2, xmm0`<br>`pmaxub xmm2, xmm1`<br>`pcmpeqb xmm0, xmm2`<br>`pcmpeqd xmm1, xmm1`<br>`pxor xmm0, xmm1` |
| @253:39 | i8x16.gt_s | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pcmpgtb xmm0, xmm1` |
| @253:40 | i8x16.gt_u | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `movaps xmm2, xmm0`<br>`pminub xmm2, xmm1`<br>`pcmpeqb xmm0, xmm2`<br>`pcmpeqd xmm1, xmm1`<br>`pxor xmm0, xmm1` |
| @253:41 | i8x16.le_s | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pcmpgtb xmm0, xmm1`<br>`pcmpeqd xmm1, xmm1`<br>`pxor xmm0, xmm1` |
| @253:42 | i8x16.le_u | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `movaps xmm2, xmm0`<br>`pminub xmm2, xmm1`<br>`pcmpeqb xmm0, xmm2` |
| @253:43 | i8x16.ge_s | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pcmpgtb xmm1, xmm0`<br>`pcmpeqd xmm0, xmm0`<br>`pxor xmm0, xmm1` |
| @253:44 | i8x16.ge_u | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `movaps xmm2, xmm0`<br>`pmaxub xmm2, xmm1`<br>`pcmpeqb xmm0, xmm2` |
| @253:45 | i16x8.eq | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pcmpeqw xmm0, xmm1` |
| @253:46 | i16x8.ne | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pcmpeqw xmm0, xmm1`<br>`pcmpeqd xmm1, xmm1`<br>`pxor xmm0, xmm1` |
| @253:47 | i16x8.lt_s | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pcmpgtw xmm1, xmm0`<br>`movaps xmm0, xmm1` |
| @253:48 | i16x8.lt_u | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `movaps xmm2, xmm0`<br>`pmaxuw xmm2, xmm1`<br>`pcmpeqw xmm0, xmm2`<br>`pcmpeqd xmm1, xmm1`<br>`pxor xmm0, xmm1` |
| @253:49 | i16x8.gt_s | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pcmpgtw xmm0, xmm1` |
| @253:50 | i16x8.gt_u | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `movaps xmm2, xmm0`<br>`pminuw xmm2, xmm1`<br>`pcmpeqw xmm0, xmm2`<br>`pcmpeqd xmm1, xmm1`<br>`pxor xmm0, xmm1` |
| @253:51 | i16x8.le_s | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pcmpgtw xmm0, xmm1`<br>`pcmpeqd xmm1, xmm1`<br>`pxor xmm0, xmm1` |
| @253:52 | i16x8.le_u | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `movaps xmm2, xmm0`<br>`pminuw xmm2, xmm1`<br>`pcmpeqw xmm0, xmm2` |
| @253:53 | i16x8.ge_s | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pcmpgtw xmm1, xmm0`<br>`pcmpeqd xmm0, xmm0`<br>`pxor xmm0, xmm1` |
| @253:54 | i16x8.ge_u | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `movaps xmm2, xmm0`<br>`pmaxuw xmm2, xmm1`<br>`pcmpeqw xmm0, xmm2` |
| @253:55 | i32x4.eq | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pcmpeqd xmm0, xmm1` |
| @253:56 | i32x4.ne | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pcmpeqd xmm0, xmm1`<br>`pcmpeqd xmm1, xmm1`<br>`pxor xmm0, xmm1` |
| @253:57 | i32x4.lt_s | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pcmpgtd xmm1, xmm0`<br>`movaps xmm0, xmm1` |
| @253:58 | i32x4.lt_u | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `movaps xmm2, xmm0`<br>`pmaxud xmm2, xmm1`<br>`pcmpeqd xmm0, xmm2`<br>`pcmpeqd xmm1, xmm1`<br>`pxor xmm0, xmm1` |
| @253:59 | i32x4.gt_s | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pcmpgtd xmm0, xmm1` |
| @253:60 | i32x4.gt_u | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `movaps xmm2, xmm0`<br>`pminud xmm2, xmm1`<br>`pcmpeqd xmm0, xmm2`<br>`pcmpeqd xmm1, xmm1`<br>`pxor xmm0, xmm1` |
| @253:61 | i32x4.le_s | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pcmpgtd xmm0, xmm1`<br>`pcmpeqd xmm1, xmm1`<br>`pxor xmm0, xmm1` |
| @253:62 | i32x4.le_u | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `movaps xmm2, xmm0`<br>`pminud xmm2, xmm1`<br>`pcmpeqd xmm0, xmm2` |
| @253:63 | i32x4.ge_s | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pcmpgtd xmm1, xmm0`<br>`pcmpeqd xmm0, xmm0`<br>`pxor xmm0, xmm1` |
| @253:64 | i32x4.ge_u | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `movaps xmm2, xmm0`<br>`pmaxud xmm2, xmm1`<br>`pcmpeqd xmm0, xmm2` |
| @253:65 | f32x4.eq | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `cmpeqps xmm0, xmm1` |
| @253:66 | f32x4.ne | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `cmpneqps xmm0, xmm1` |
| @253:67 | f32x4.lt | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `cmpltps xmm0, xmm1` |
| @253:68 | f32x4.gt | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `cmpltps xmm1, xmm0`<br>`movaps xmm0, xmm1` |
| @253:69 | f32x4.le | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `cmpleps xmm0, xmm1` |
| @253:70 | f32x4.ge | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `cmpleps xmm1, xmm0`<br>`movaps xmm0, xmm1` |
| @253:71 | f64x2.eq | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `cmpeqpd xmm0, xmm1` |
| @253:72 | f64x2.ne | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `cmpneqpd xmm0, xmm1` |
| @253:73 | f64x2.lt | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `cmpltpd xmm0, xmm1` |
| @253:74 | f64x2.gt | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `cmpltpd xmm1, xmm0`<br>`movaps xmm0, xmm1` |
| @253:75 | f64x2.le | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `cmplepd xmm0, xmm1` |
| @253:76 | f64x2.ge | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `cmplepd xmm1, xmm0`<br>`movaps xmm0, xmm1` |
| @253:77 | v128.not | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pcmpeqd xmm1, xmm1`<br>`pxor xmm0, xmm1` |
| @253:78 | v128.and | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pand xmm0, xmm1` |
| @253:79 | v128.andnot | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pandn xmm1, xmm0`<br>`movaps xmm0, xmm1` |
| @253:80 | v128.or | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `por xmm0, xmm1` |
| @253:81 | v128.xor | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pxor xmm0, xmm1` |
| @253:82 | v128.bitselect | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pand xmm0, xmm2`<br>`pandn xmm2, xmm1`<br>`por xmm0, xmm2` |
| @253:83 | v128.any_true | v128 → i32 (vào xmm0, ra eax) | `ptest xmm0, xmm0`<br>`setne al`<br>`movzx eax, al` |
| @253:84 | v128.load8_lane | nạp một làn | `movzx ecx, byte ptr {m}`<br>`mov byte ptr {l}, cl` |
| @253:85 | v128.load16_lane | nạp một làn | `movzx ecx, word ptr {m}`<br>`mov word ptr {l}, cx` |
| @253:86 | v128.load32_lane | nạp một làn | `mov ecx, dword ptr {m}`<br>`mov dword ptr {l}, ecx` |
| @253:87 | v128.load64_lane | nạp một làn | `mov rcx, qword ptr {m}`<br>`mov qword ptr {l}, rcx` |
| @253:88 | v128.store8_lane | ghi một làn | `mov cl, byte ptr {l}`<br>`mov byte ptr {m}, cl` |
| @253:89 | v128.store16_lane | ghi một làn | `mov cx, word ptr {l}`<br>`mov word ptr {m}, cx` |
| @253:90 | v128.store32_lane | ghi một làn | `mov ecx, dword ptr {l}`<br>`mov dword ptr {m}, ecx` |
| @253:91 | v128.store64_lane | ghi một làn | `mov rcx, qword ptr {l}`<br>`mov qword ptr {m}, rcx` |
| @253:92 | v128.load32_zero | nạp từ bộ nhớ (rax = địa chỉ đã kiểm biên) | `movd xmm0, dword ptr {m}` |
| @253:93 | v128.load64_zero | nạp từ bộ nhớ (rax = địa chỉ đã kiểm biên) | `movq xmm0, qword ptr {m}` |
| @253:94 | f32x4.demote_f64x2_zero | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `cvtpd2ps xmm0, xmm0` |
| @253:95 | f64x2.promote_low_f32x4 | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `cvtps2pd xmm0, xmm0` |
| @253:96 | i8x16.abs | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pabsb xmm0, xmm0` |
| @253:97 | i8x16.neg | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pxor xmm1, xmm1`<br>`psubb xmm1, xmm0`<br>`movaps xmm0, xmm1` |
| @253:98 | i8x16.popcnt | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `movaps xmm1, K(b0f)`<br>`movaps xmm2, xmm0`<br>`psrlw xmm2, 4`<br>`pand xmm2, xmm1`<br>`pand xmm0, xmm1`<br>`movaps xmm3, K(popc)`<br>`movaps xmm4, xmm3`<br>`pshufb xmm3, xmm0`<br>`pshufb xmm4, xmm2`<br>`paddb xmm3, xmm4`<br>`movaps xmm0, xmm3` |
| @253:99 | i8x16.all_true | v128 → i32 (vào xmm0, ra eax) | `pxor xmm1, xmm1`<br>`pcmpeqb xmm1, xmm0`<br>`ptest xmm1, xmm1`<br>`sete al`<br>`movzx eax, al` |
| @253:100 | i8x16.bitmask | v128 → i32 (vào xmm0, ra eax) | `pmovmskb eax, xmm0` |
| @253:101 | i8x16.narrow_i16x8_s | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `packsswb xmm0, xmm1` |
| @253:102 | i8x16.narrow_i16x8_u | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `packuswb xmm0, xmm1` |
| @253:103 | f32x4.ceil | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `roundps xmm0, xmm0, 2` |
| @253:104 | f32x4.floor | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `roundps xmm0, xmm0, 1` |
| @253:105 | f32x4.trunc | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `roundps xmm0, xmm0, 3` |
| @253:106 | f32x4.nearest | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `roundps xmm0, xmm0, 0` |
| @253:107 | i8x16.shl | dịch bit (số bước ở ecx đã lấy theo mô-đun độ rộng làn) | `movd xmm1, ecx`<br>`psllw xmm0, xmm1`<br>`mov eax, 0xff`<br>`shl eax, cl`<br>`movzx eax, al`<br>`imul eax, eax, 0x01010101`<br>`movd xmm2, eax`<br>`pshufd xmm2, xmm2, 0`<br>`pand xmm0, xmm2` |
| @253:108 | i8x16.shr_s | dịch bit (số bước ở ecx đã lấy theo mô-đun độ rộng làn) | `movaps xmm2, xmm0`<br>`punpcklbw xmm2, xmm2`<br>`punpckhbw xmm0, xmm0`<br>`add ecx, 8`<br>`movd xmm1, ecx`<br>`psraw xmm2, xmm1`<br>`psraw xmm0, xmm1`<br>`packsswb xmm2, xmm0`<br>`movaps xmm0, xmm2` |
| @253:109 | i8x16.shr_u | dịch bit (số bước ở ecx đã lấy theo mô-đun độ rộng làn) | `movd xmm1, ecx`<br>`psrlw xmm0, xmm1`<br>`mov eax, 0xff`<br>`shr eax, cl`<br>`imul eax, eax, 0x01010101`<br>`movd xmm2, eax`<br>`pshufd xmm2, xmm2, 0`<br>`pand xmm0, xmm2` |
| @253:110 | i8x16.add | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `paddb xmm0, xmm1` |
| @253:111 | i8x16.add_sat_s | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `paddsb xmm0, xmm1` |
| @253:112 | i8x16.add_sat_u | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `paddusb xmm0, xmm1` |
| @253:113 | i8x16.sub | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `psubb xmm0, xmm1` |
| @253:114 | i8x16.sub_sat_s | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `psubsb xmm0, xmm1` |
| @253:115 | i8x16.sub_sat_u | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `psubusb xmm0, xmm1` |
| @253:116 | f64x2.ceil | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `roundpd xmm0, xmm0, 2` |
| @253:117 | f64x2.floor | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `roundpd xmm0, xmm0, 1` |
| @253:118 | i8x16.min_s | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pminsb xmm0, xmm1` |
| @253:119 | i8x16.min_u | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pminub xmm0, xmm1` |
| @253:120 | i8x16.max_s | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pmaxsb xmm0, xmm1` |
| @253:121 | i8x16.max_u | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pmaxub xmm0, xmm1` |
| @253:122 | f64x2.trunc | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `roundpd xmm0, xmm0, 3` |
| @253:123 | i8x16.avgr_u | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pavgb xmm0, xmm1` |
| @253:124 | i16x8.extadd_pairwise_i8x16_s | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `movaps xmm1, K(b01)`<br>`pmaddubsw xmm1, xmm0`<br>`movaps xmm0, xmm1` |
| @253:125 | i16x8.extadd_pairwise_i8x16_u | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pmaddubsw xmm0, K(b01)` |
| @253:126 | i32x4.extadd_pairwise_i16x8_s | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pmaddwd xmm0, K(w0001)` |
| @253:127 | i32x4.extadd_pairwise_i16x8_u | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `movaps xmm1, xmm0`<br>`psrld xmm1, 16`<br>`pxor xmm2, xmm2`<br>`pblendw xmm0, xmm2, 0xaa`<br>`paddd xmm0, xmm1` |
| @253:128 | i16x8.abs | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pabsw xmm0, xmm0` |
| @253:129 | i16x8.neg | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pxor xmm1, xmm1`<br>`psubw xmm1, xmm0`<br>`movaps xmm0, xmm1` |
| @253:130 | i16x8.q15mulr_sat_s | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pmulhrsw xmm0, xmm1`<br>`movaps xmm1, K(w8000)`<br>`pcmpeqw xmm1, xmm0`<br>`pxor xmm0, xmm1` |
| @253:131 | i16x8.all_true | v128 → i32 (vào xmm0, ra eax) | `pxor xmm1, xmm1`<br>`pcmpeqw xmm1, xmm0`<br>`ptest xmm1, xmm1`<br>`sete al`<br>`movzx eax, al` |
| @253:132 | i16x8.bitmask | v128 → i32 (vào xmm0, ra eax) | `packsswb xmm0, xmm0`<br>`pmovmskb eax, xmm0`<br>`movzx eax, al` |
| @253:133 | i16x8.narrow_i32x4_s | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `packssdw xmm0, xmm1` |
| @253:134 | i16x8.narrow_i32x4_u | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `packusdw xmm0, xmm1` |
| @253:135 | i16x8.extend_low_i8x16_s | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pmovsxbw xmm0, xmm0` |
| @253:136 | i16x8.extend_high_i8x16_s | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `psrldq xmm0, 8`<br>`pmovsxbw xmm0, xmm0` |
| @253:137 | i16x8.extend_low_i8x16_u | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pmovzxbw xmm0, xmm0` |
| @253:138 | i16x8.extend_high_i8x16_u | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `psrldq xmm0, 8`<br>`pmovzxbw xmm0, xmm0` |
| @253:139 | i16x8.shl | dịch bit (số bước ở ecx đã lấy theo mô-đun độ rộng làn) | `movd xmm1, ecx`<br>`psllw xmm0, xmm1` |
| @253:140 | i16x8.shr_s | dịch bit (số bước ở ecx đã lấy theo mô-đun độ rộng làn) | `movd xmm1, ecx`<br>`psraw xmm0, xmm1` |
| @253:141 | i16x8.shr_u | dịch bit (số bước ở ecx đã lấy theo mô-đun độ rộng làn) | `movd xmm1, ecx`<br>`psrlw xmm0, xmm1` |
| @253:142 | i16x8.add | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `paddw xmm0, xmm1` |
| @253:143 | i16x8.add_sat_s | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `paddsw xmm0, xmm1` |
| @253:144 | i16x8.add_sat_u | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `paddusw xmm0, xmm1` |
| @253:145 | i16x8.sub | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `psubw xmm0, xmm1` |
| @253:146 | i16x8.sub_sat_s | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `psubsw xmm0, xmm1` |
| @253:147 | i16x8.sub_sat_u | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `psubusw xmm0, xmm1` |
| @253:148 | f64x2.nearest | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `roundpd xmm0, xmm0, 0` |
| @253:149 | i16x8.mul | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pmullw xmm0, xmm1` |
| @253:150 | i16x8.min_s | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pminsw xmm0, xmm1` |
| @253:151 | i16x8.min_u | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pminuw xmm0, xmm1` |
| @253:152 | i16x8.max_s | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pmaxsw xmm0, xmm1` |
| @253:153 | i16x8.max_u | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pmaxuw xmm0, xmm1` |
| @253:155 | i16x8.avgr_u | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pavgw xmm0, xmm1` |
| @253:156 | i16x8.extmul_low_i8x16_s | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pmovsxbw xmm0, xmm0`<br>`pmovsxbw xmm1, xmm1`<br>`pmullw xmm0, xmm1` |
| @253:157 | i16x8.extmul_high_i8x16_s | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `psrldq xmm0, 8`<br>`psrldq xmm1, 8`<br>`pmovsxbw xmm0, xmm0`<br>`pmovsxbw xmm1, xmm1`<br>`pmullw xmm0, xmm1` |
| @253:158 | i16x8.extmul_low_i8x16_u | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pmovzxbw xmm0, xmm0`<br>`pmovzxbw xmm1, xmm1`<br>`pmullw xmm0, xmm1` |
| @253:159 | i16x8.extmul_high_i8x16_u | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `psrldq xmm0, 8`<br>`psrldq xmm1, 8`<br>`pmovzxbw xmm0, xmm0`<br>`pmovzxbw xmm1, xmm1`<br>`pmullw xmm0, xmm1` |
| @253:160 | i32x4.abs | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pabsd xmm0, xmm0` |
| @253:161 | i32x4.neg | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pxor xmm1, xmm1`<br>`psubd xmm1, xmm0`<br>`movaps xmm0, xmm1` |
| @253:163 | i32x4.all_true | v128 → i32 (vào xmm0, ra eax) | `pxor xmm1, xmm1`<br>`pcmpeqd xmm1, xmm0`<br>`ptest xmm1, xmm1`<br>`sete al`<br>`movzx eax, al` |
| @253:164 | i32x4.bitmask | v128 → i32 (vào xmm0, ra eax) | `movmskps eax, xmm0` |
| @253:167 | i32x4.extend_low_i16x8_s | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pmovsxwd xmm0, xmm0` |
| @253:168 | i32x4.extend_high_i16x8_s | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `psrldq xmm0, 8`<br>`pmovsxwd xmm0, xmm0` |
| @253:169 | i32x4.extend_low_i16x8_u | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pmovzxwd xmm0, xmm0` |
| @253:170 | i32x4.extend_high_i16x8_u | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `psrldq xmm0, 8`<br>`pmovzxwd xmm0, xmm0` |
| @253:171 | i32x4.shl | dịch bit (số bước ở ecx đã lấy theo mô-đun độ rộng làn) | `movd xmm1, ecx`<br>`pslld xmm0, xmm1` |
| @253:172 | i32x4.shr_s | dịch bit (số bước ở ecx đã lấy theo mô-đun độ rộng làn) | `movd xmm1, ecx`<br>`psrad xmm0, xmm1` |
| @253:173 | i32x4.shr_u | dịch bit (số bước ở ecx đã lấy theo mô-đun độ rộng làn) | `movd xmm1, ecx`<br>`psrld xmm0, xmm1` |
| @253:174 | i32x4.add | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `paddd xmm0, xmm1` |
| @253:177 | i32x4.sub | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `psubd xmm0, xmm1` |
| @253:181 | i32x4.mul | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pmulld xmm0, xmm1` |
| @253:182 | i32x4.min_s | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pminsd xmm0, xmm1` |
| @253:183 | i32x4.min_u | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pminud xmm0, xmm1` |
| @253:184 | i32x4.max_s | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pmaxsd xmm0, xmm1` |
| @253:185 | i32x4.max_u | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pmaxud xmm0, xmm1` |
| @253:186 | i32x4.dot_i16x8_s | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pmaddwd xmm0, xmm1` |
| @253:188 | i32x4.extmul_low_i16x8_s | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `movaps xmm2, xmm0`<br>`pmullw xmm2, xmm1`<br>`pmulhw xmm0, xmm1`<br>`punpcklwd xmm2, xmm0`<br>`movaps xmm0, xmm2` |
| @253:189 | i32x4.extmul_high_i16x8_s | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `movaps xmm2, xmm0`<br>`pmullw xmm2, xmm1`<br>`pmulhw xmm0, xmm1`<br>`punpckhwd xmm2, xmm0`<br>`movaps xmm0, xmm2` |
| @253:190 | i32x4.extmul_low_i16x8_u | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `movaps xmm2, xmm0`<br>`pmullw xmm2, xmm1`<br>`pmulhuw xmm0, xmm1`<br>`punpcklwd xmm2, xmm0`<br>`movaps xmm0, xmm2` |
| @253:191 | i32x4.extmul_high_i16x8_u | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `movaps xmm2, xmm0`<br>`pmullw xmm2, xmm1`<br>`pmulhuw xmm0, xmm1`<br>`punpckhwd xmm2, xmm0`<br>`movaps xmm0, xmm2` |
| @253:192 | i64x2.abs | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pxor xmm1, xmm1`<br>`pcmpgtq xmm1, xmm0`<br>`pxor xmm0, xmm1`<br>`psubq xmm0, xmm1` |
| @253:193 | i64x2.neg | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pxor xmm1, xmm1`<br>`psubq xmm1, xmm0`<br>`movaps xmm0, xmm1` |
| @253:195 | i64x2.all_true | v128 → i32 (vào xmm0, ra eax) | `pxor xmm1, xmm1`<br>`pcmpeqq xmm1, xmm0`<br>`ptest xmm1, xmm1`<br>`sete al`<br>`movzx eax, al` |
| @253:196 | i64x2.bitmask | v128 → i32 (vào xmm0, ra eax) | `movmskpd eax, xmm0` |
| @253:199 | i64x2.extend_low_i32x4_s | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pmovsxdq xmm0, xmm0` |
| @253:200 | i64x2.extend_high_i32x4_s | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `psrldq xmm0, 8`<br>`pmovsxdq xmm0, xmm0` |
| @253:201 | i64x2.extend_low_i32x4_u | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pmovzxdq xmm0, xmm0` |
| @253:202 | i64x2.extend_high_i32x4_u | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `psrldq xmm0, 8`<br>`pmovzxdq xmm0, xmm0` |
| @253:203 | i64x2.shl | dịch bit (số bước ở ecx đã lấy theo mô-đun độ rộng làn) | `movd xmm1, ecx`<br>`psllq xmm0, xmm1` |
| @253:204 | i64x2.shr_s | dịch bit (số bước ở ecx đã lấy theo mô-đun độ rộng làn) | `movd xmm1, ecx`<br>`psrlq xmm0, xmm1`<br>`pcmpeqd xmm2, xmm2`<br>`psllq xmm2, 63`<br>`psrlq xmm2, xmm1`<br>`pxor xmm0, xmm2`<br>`psubq xmm0, xmm2` |
| @253:205 | i64x2.shr_u | dịch bit (số bước ở ecx đã lấy theo mô-đun độ rộng làn) | `movd xmm1, ecx`<br>`psrlq xmm0, xmm1` |
| @253:206 | i64x2.add | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `paddq xmm0, xmm1` |
| @253:209 | i64x2.sub | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `psubq xmm0, xmm1` |
| @253:213 | i64x2.mul | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `movaps xmm2, xmm0`<br>`psrlq xmm2, 32`<br>`pmuludq xmm2, xmm1`<br>`movaps xmm3, xmm1`<br>`psrlq xmm3, 32`<br>`pmuludq xmm3, xmm0`<br>`paddq xmm2, xmm3`<br>`psllq xmm2, 32`<br>`pmuludq xmm0, xmm1`<br>`paddq xmm0, xmm2` |
| @253:214 | i64x2.eq | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pcmpeqq xmm0, xmm1` |
| @253:215 | i64x2.ne | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pcmpeqq xmm0, xmm1`<br>`pcmpeqd xmm1, xmm1`<br>`pxor xmm0, xmm1` |
| @253:216 | i64x2.lt_s | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pcmpgtq xmm1, xmm0`<br>`movaps xmm0, xmm1` |
| @253:217 | i64x2.gt_s | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pcmpgtq xmm0, xmm1` |
| @253:218 | i64x2.le_s | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pcmpgtq xmm0, xmm1`<br>`pcmpeqd xmm1, xmm1`<br>`pxor xmm0, xmm1` |
| @253:219 | i64x2.ge_s | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pcmpgtq xmm1, xmm0`<br>`pcmpeqd xmm0, xmm0`<br>`pxor xmm0, xmm1` |
| @253:220 | i64x2.extmul_low_i32x4_s | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pshufd xmm0, xmm0, 80`<br>`pshufd xmm1, xmm1, 80`<br>`pmuldq xmm0, xmm1` |
| @253:221 | i64x2.extmul_high_i32x4_s | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pshufd xmm0, xmm0, 250`<br>`pshufd xmm1, xmm1, 250`<br>`pmuldq xmm0, xmm1` |
| @253:222 | i64x2.extmul_low_i32x4_u | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pshufd xmm0, xmm0, 80`<br>`pshufd xmm1, xmm1, 80`<br>`pmuludq xmm0, xmm1` |
| @253:223 | i64x2.extmul_high_i32x4_u | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pshufd xmm0, xmm0, 250`<br>`pshufd xmm1, xmm1, 250`<br>`pmuludq xmm0, xmm1` |
| @253:224 | f32x4.abs | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pcmpeqd xmm1, xmm1`<br>`psrld xmm1, 1`<br>`andps xmm0, xmm1` |
| @253:225 | f32x4.neg | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pcmpeqd xmm1, xmm1`<br>`pslld xmm1, 31`<br>`xorps xmm0, xmm1` |
| @253:227 | f32x4.sqrt | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `sqrtps xmm0, xmm0` |
| @253:228 | f32x4.add | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `addps xmm0, xmm1` |
| @253:229 | f32x4.sub | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `subps xmm0, xmm1` |
| @253:230 | f32x4.mul | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `mulps xmm0, xmm1` |
| @253:231 | f32x4.div | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `divps xmm0, xmm1` |
| @253:232 | f32x4.min | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `movaps xmm2, xmm1`<br>`minps xmm2, xmm0`<br>`minps xmm0, xmm1`<br>`orps xmm2, xmm0`<br>`cmpunordps xmm0, xmm2`<br>`orps xmm2, xmm0`<br>`psrld xmm0, 10`<br>`andnps xmm0, xmm2` |
| @253:233 | f32x4.max | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `movaps xmm2, xmm1`<br>`maxps xmm2, xmm0`<br>`maxps xmm0, xmm1`<br>`xorps xmm0, xmm2`<br>`orps xmm2, xmm0`<br>`subps xmm2, xmm0`<br>`cmpunordps xmm0, xmm2`<br>`psrld xmm0, 10`<br>`andnps xmm0, xmm2` |
| @253:234 | f32x4.pmin | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `minps xmm1, xmm0`<br>`movaps xmm0, xmm1` |
| @253:235 | f32x4.pmax | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `maxps xmm1, xmm0`<br>`movaps xmm0, xmm1` |
| @253:236 | f64x2.abs | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pcmpeqd xmm1, xmm1`<br>`psrlq xmm1, 1`<br>`andpd xmm0, xmm1` |
| @253:237 | f64x2.neg | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pcmpeqd xmm1, xmm1`<br>`psllq xmm1, 63`<br>`xorpd xmm0, xmm1` |
| @253:239 | f64x2.sqrt | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `sqrtpd xmm0, xmm0` |
| @253:240 | f64x2.add | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `addpd xmm0, xmm1` |
| @253:241 | f64x2.sub | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `subpd xmm0, xmm1` |
| @253:242 | f64x2.mul | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `mulpd xmm0, xmm1` |
| @253:243 | f64x2.div | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `divpd xmm0, xmm1` |
| @253:244 | f64x2.min | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `movaps xmm2, xmm1`<br>`minpd xmm2, xmm0`<br>`minpd xmm0, xmm1`<br>`orpd xmm2, xmm0`<br>`cmpunordpd xmm0, xmm2`<br>`orpd xmm2, xmm0`<br>`psrlq xmm0, 13`<br>`andnpd xmm0, xmm2` |
| @253:245 | f64x2.max | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `movaps xmm2, xmm1`<br>`maxpd xmm2, xmm0`<br>`maxpd xmm0, xmm1`<br>`xorpd xmm0, xmm2`<br>`orpd xmm2, xmm0`<br>`subpd xmm2, xmm0`<br>`cmpunordpd xmm0, xmm2`<br>`psrlq xmm0, 13`<br>`andnpd xmm0, xmm2` |
| @253:246 | f64x2.pmin | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `minpd xmm1, xmm0`<br>`movaps xmm0, xmm1` |
| @253:247 | f64x2.pmax | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `maxpd xmm1, xmm0`<br>`movaps xmm0, xmm1` |
| @253:248 | i32x4.trunc_sat_f32x4_s | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `movaps xmm1, xmm0`<br>`cmpeqps xmm1, xmm1`<br>`pand xmm0, xmm1`<br>`pxor xmm1, xmm0`<br>`cvttps2dq xmm0, xmm0`<br>`pand xmm1, xmm0`<br>`psrad xmm1, 31`<br>`pxor xmm0, xmm1` |
| @253:249 | i32x4.trunc_sat_f32x4_u | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pxor xmm1, xmm1`<br>`maxps xmm0, xmm1`<br>`pcmpeqd xmm1, xmm1`<br>`psrld xmm1, 1`<br>`cvtdq2ps xmm1, xmm1`<br>`movaps xmm2, xmm0`<br>`subps xmm2, xmm1`<br>`cmpleps xmm1, xmm2`<br>`cvttps2dq xmm2, xmm2`<br>`pxor xmm2, xmm1`<br>`pxor xmm1, xmm1`<br>`pmaxsd xmm2, xmm1`<br>`cvttps2dq xmm0, xmm0`<br>`paddd xmm0, xmm2` |
| @253:250 | f32x4.convert_i32x4_s | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `cvtdq2ps xmm0, xmm0` |
| @253:251 | f32x4.convert_i32x4_u | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pxor xmm1, xmm1`<br>`pblendw xmm1, xmm0, 0x55`<br>`psubd xmm0, xmm1`<br>`cvtdq2ps xmm1, xmm1`<br>`psrld xmm0, 1`<br>`cvtdq2ps xmm0, xmm0`<br>`addps xmm0, xmm0`<br>`addps xmm0, xmm1` |
| @253:252 | i32x4.trunc_sat_f64x2_s_zero | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `movaps xmm1, xmm0`<br>`cmpeqpd xmm1, xmm1`<br>`andps xmm1, K(dmaxi32)`<br>`minpd xmm0, xmm1`<br>`cvttpd2dq xmm0, xmm0` |
| @253:253 | i32x4.trunc_sat_f64x2_u_zero | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `pxor xmm1, xmm1`<br>`maxpd xmm0, xmm1`<br>`minpd xmm0, K(dmaxu32)`<br>`roundpd xmm0, xmm0, 3`<br>`addpd xmm0, K(d2p52)`<br>`shufps xmm0, xmm1, 0x88` |
| @253:254 | f64x2.convert_low_i32x4_s | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `cvtdq2pd xmm0, xmm0` |
| @253:255 | f64x2.convert_low_i32x4_u | v128 → v128 (vào xmm0, xmm1, xmm2; ra xmm0) | `unpcklps xmm0, K(k4330)`<br>`subpd xmm0, K(d2p52)` |

Hằng dùng chung (2 số 64 bit, byte thấp trước):

- `b01`: 0x0101010101010101, 0x0101010101010101
- `b0f`: 0x0f0f0f0f0f0f0f0f, 0x0f0f0f0f0f0f0f0f
- `b70`: 0x7070707070707070, 0x7070707070707070
- `w0001`: 0x0001000100010001, 0x0001000100010001
- `w8000`: 0x8000800080008000, 0x8000800080008000
- `popc`: 0x0302020102010100, 0x0403030203020201
- `k4330`: 0x4330000043300000, 0x4330000043300000
- `d2p52`: 0x4330000000000000, 0x4330000000000000
- `dmaxi32`: 0x41dfffffffc00000, 0x41dfffffffc00000
- `dmaxu32`: 0x41efffffffe00000, 0x41efffffffe00000
