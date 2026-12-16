# Standard library for @_x / Thư viện chuẩn cho @_x

The library is plain `.lenh` source written only with the locked `@` opcodes. It adds no opcode, no syntax and no change to `src/ghep.js`. Comments are bilingual (Vietnamese + English); function names are English.

Thư viện là mã `.lenh` viết bằng đúng các mã `@` đã khóa; không thêm mã, không đổi cú pháp, không sửa `src/ghep.js`.

Status: in development, checked as described below, not audited. / Đang phát triển, chưa kiểm đủ.

## Loading / Nạp

```
node lenh.js chay  bai.lenh i32_gcd 12 18 --lib lib/math.lenh
node lenh.js wasi  bai.lenh --lib lib/mem.lenh --lib lib/str.lenh --lib lib/alloc.lenh --lib lib/io.lenh
```

`--lib` works with every command that reads a `.lenh` file and may be repeated. `src/noi.js` appends each library after the program and moves all `@0:3` imports to the top, as `ghep.js` requires. Library functions are declared `-name` (not exported) and are called by name: `@16 i32_gcd`. Indices shift when libraries are added, so always call by name. Errors are reported with the original file and line.

Dependencies (load them too, in this order):

| Library | Needs | Program must declare |
|---|---|---|
| math | – | nothing |
| mem | – | memory `@0:5` |
| str | mem | memory |
| alloc | – | memory (uses global `alloc_top`) |
| io | mem, str, alloc | memory exported as `memory` (`@0:7 2 0 memory`), WASI host |
| vec | – | memory |
| audio | vec | memory |

## Conventions / Quy ước

- A memory range is `(address, byte count)`; an f32 array is `(address, element count)`.
- Out-of-range memory traps like a normal load or store. `n = 0` touches nothing.
- "Not found" is `-1`. Parsers return `(value, ok)`; writers return the number of bytes written.
- Integer overflow wraps like the machine ops.
- `vec_dot`, `vec_sum`, `vec_norm` sum in 4 lanes and combine `(l0 + l1) + (l2 + l3)`, then add the tail one by one. All other vec/audio functions give the same per-element result as doing it one number at a time.
- NaN: WebAssembly lets the sign and payload of a NaN result differ between machines. Results are compared with every NaN folded to one pattern. `dst` may be the same array as a source; a partial overlap is not supported (with NaN it can give machine-dependent numbers).

## What was checked / Đã kiểm

`tests/lib.test.js` (part of `npm test`):

| Library | Node vs JavaScript reference | ARM64 (`src/arm64.js` + emulator) vs Node | Deliberate breaks caught |
|---|---|---|---|
| math | yes | 22,521 calls | 429 failures from a broken function |
| mem | yes, traps included | 19,086 calls | – |
| str | yes | 12,380 calls | 4 of 4 |
| alloc | yes (stateful model) | 4,808 calls | 4 of 5 (see below) |
| io | 46 WASI programs, node:wasi vs JS model | the same 46 programs | 4 of 4 |
| vec, audio | yes, bit for bit (f32 rounding) | 11,093 calls | 4 of 4 |

## Not checked / Chưa kiểm

- `alloc`: the case where an allocation ends exactly at 2^32 bytes needs 4 GiB of memory.
- `io`: the read-error path (code 3) and short writes, because Node never produces them.
- x86-64 (`src/x64.js`) has no SIMD yet, so vec and audio do not run there; the other libraries were not compared on x86-64.
- No real ARM chip, qemu, Wasmtime or browser run of the library yet.
- `node lenh.js wasi-arm64` does not pass standard input to the emulator, so `io` reading gets end of input there (an existing limit of the CLI, not of the library). `node lenh.js wasi` works.
- ARM64: memory with no declared maximum is limited to 256 pages (16 MiB) by default, so `alloc` returns 0 earlier than on Node.

## Functions / Danh sách hàm

### lib/math.lenh (30)

| Name | Params | Results | Note (Việt / English) |
|---|---|---|---|
| `i32_min` | i32 i32 | i32 | nhỏ hơn, có dấu / signed min |
| `i32_max` | i32 i32 | i32 | lớn hơn, có dấu / signed max |
| `u32_min` | i32 i32 | i32 | nhỏ hơn, không dấu / unsigned min |
| `u32_max` | i32 i32 | i32 | lớn hơn, không dấu / unsigned max |
| `i32_abs` | i32 | i32 | trị tuyệt đối; abs(-2147483648) = -2147483648 / abs, INT_MIN stays INT_MIN |
| `i32_sign` | i32 | i32 | -1, 0 hoặc 1 / -1, 0 or 1 |
| `i32_clamp` | i32 i32 i32 | i32 | (x, thấp, cao) = min(max(x, thấp), cao); thấp > cao thì ra cao / (x, lo, hi), lo > hi gives hi |
| `u32_clamp` | i32 i32 i32 | i32 | như i32_clamp, không dấu / same as i32_clamp, unsigned |
| `u32_gcd` | i32 i32 | i32 | ước chung lớn nhất, Euclid; gcd(0, 0) = 0 / greatest common divisor |
| `i32_pow` | i32 i32 | i32 | (cơ số, mũ không dấu), bình phương liên tiếp / (base, unsigned exp), by squaring |
| `i32_div_floor` | i32 i32 | i32 | chia làm tròn xuống; bẫy như @109 / floor division, traps like @109 |
| `i32_mod_floor` | i32 i32 | i32 | dư cùng dấu số chia; chia 0 thì bẫy / remainder with divisor's sign |
| `u32_align_up` | i32 i32 | i32 | (x, a) làm tròn lên bội của a; a là lũy thừa của 2 / round up to multiple of a power of two |
| `u32_isqrt` | i32 | i32 | căn bậc hai nguyên, làm tròn xuống / integer square root, floor |
| `u32_bswap` | i32 | i32 | đảo thứ tự 4 byte / reverse the 4 bytes |
| `i64_min` | i64 i64 | i64 |  |
| `i64_max` | i64 i64 | i64 |  |
| `u64_min` | i64 i64 | i64 |  |
| `u64_max` | i64 i64 | i64 |  |
| `i64_abs` | i64 | i64 | abs(INT64_MIN) = INT64_MIN |
| `i64_sign` | i64 | i32 | ra i32: -1, 0 hoặc 1 / returns i32 |
| `i64_clamp` | i64 i64 i64 | i64 |  |
| `u64_clamp` | i64 i64 i64 | i64 |  |
| `u64_gcd` | i64 i64 | i64 |  |
| `i64_pow` | i64 i64 | i64 | (cơ số, mũ không dấu) / (base, unsigned exp) |
| `i64_div_floor` | i64 i64 | i64 |  |
| `i64_mod_floor` | i64 i64 | i64 |  |
| `u64_align_up` | i64 i64 | i64 |  |
| `u64_isqrt` | i64 | i64 | đoán bằng f64 rồi sửa cho đúng / f64 guess, then corrected |
| `u64_bswap` | i64 | i64 | đảo thứ tự 8 byte / reverse the 8 bytes |

### lib/mem.lenh (8)

| Name | Params | Results | Note (Việt / English) |
|---|---|---|---|
| `mem_compare` | i32 i32 i32 | i32 | (a, b, n) so từng byte không dấu: -1, 0, 1 / compare unsigned bytes |
| `mem_equal` | i32 i32 i32 | i32 | (a, b, n) 1 nếu giống hệt, 0 nếu khác / 1 if identical |
| `mem_find` | i32 i32 i32 | i32 | (p, n, byte) chỉ số đầu tiên / first index |
| `mem_find_last` | i32 i32 i32 | i32 | (p, n, byte) chỉ số cuối cùng / last index |
| `mem_count` | i32 i32 i32 | i32 | (p, n, byte) số lần xuất hiện / number of occurrences |
| `mem_search` | i32 i32 i32 i32 | i32 | (p, n, q, m) chỗ đầu tiên vùng q dài m nằm trong p; m = 0 ra 0 |
| `mem_reverse` | i32 i32 | – | (p, n) đảo ngược tại chỗ / reverse in place |
| `mem_swap` | i32 i32 i32 | – | (a, b, n) đổi chỗ hai vùng không chồng nhau / swap two non-overlapping ranges |

### lib/str.lenh (23)

| Name | Params | Results | Note (Việt / English) |
|---|---|---|---|
| `ascii_is_space` | i32 | i32 | dấu cách, \t \n \v \f \r / space, \t \n \v \f \r |
| `ascii_is_digit` | i32 | i32 | '0'..'9' |
| `ascii_is_alpha` | i32 | i32 | 'A'..'Z', 'a'..'z' |
| `ascii_lower` | i32 i32 | – | (p, n) đổi A-Z thành a-z tại chỗ / A-Z to a-z in place |
| `ascii_upper` | i32 i32 | – | (p, n) đổi a-z thành A-Z tại chỗ / a-z to A-Z in place |
| `str_trim` | i32 i32 | i32 i32 | (p, n) bỏ khoảng trắng ASCII hai đầu / strip ASCII whitespace at both ends |
| `str_len` | i32 | i32 | số byte trước byte 0 đầu tiên / bytes before the first 0 byte |
| `str_compare` | i32 i32 i32 i32 | i32 | (a, an, b, bn) thứ tự byte, cũng là thứ tự mã ký tự: -1, 0, 1 |
| `str_equal` | i32 i32 i32 i32 | i32 | (a, an, b, bn) 1 nếu giống hệt / 1 if identical |
| `utf8_count` | i32 i32 | i32 | (p, n) số ký tự: đếm byte không phải byte nối / code points: bytes that are not continuation bytes |
| `utf8_decode` | i32 i32 | i32 i32 | (p, n) -> (mã ký tự, số byte) / (code point, byte count) |
| `utf8_valid` | i32 i32 | i32 | (p, n) 1 nếu cả vùng là UTF-8 đúng / 1 if the whole range is valid UTF-8 |
| `utf8_encode` | i32 i32 | i32 | (mã ký tự, out) số byte đã ghi; mã sai ghi 0 byte / bytes written; invalid code point writes none |
| `u64_to_dec` | i64 i32 | i32 | (x, out) thập phân / decimal |
| `i64_to_dec` | i64 i32 | i32 |  |
| `u32_to_dec` | i32 i32 | i32 |  |
| `i32_to_dec` | i32 i32 | i32 |  |
| `u32_to_hex` | i32 i32 | i32 | (x, out) đúng 8 chữ số hex thường / exactly 8 lowercase hex digits |
| `u64_to_hex` | i64 i32 | i32 | (x, out) đúng 16 chữ số hex thường / exactly 16 lowercase hex digits |
| `dec_to_u64` | i32 i32 | i64 i32 | (p, n) -> (số, được) / (value, ok); tràn thì ok = 0 / overflow gives ok = 0 |
| `dec_to_i64` | i32 i32 | i64 i32 |  |
| `dec_to_u32` | i32 i32 | i32 i32 |  |
| `dec_to_i32` | i32 i32 | i32 i32 |  |

### lib/alloc.lenh (8)

| Name | Params | Results | Note (Việt / English) |
|---|---|---|---|
| `alloc_ensure` | – | i32 | bắt đầu nếu chưa; 1 = được, 0 = bộ nhớ đã đầy 4 GiB / start if needed; 1 ok, 0 memory full |
| `alloc_aligned` | i32 i32 | i32 | (n, a) n byte, đầu khối chia hết cho a (lũy thừa của 2, 0 coi như 1) -> địa chỉ, 0 nếu không được |
| `alloc` | i32 | i32 | (n) n byte, đầu khối chia hết cho 16 (đủ cho v128) / 16-byte aligned (fits v128) |
| `alloc_zeroed` | i32 | i32 | như alloc, khối đã điền 0 / like alloc, block filled with 0 |
| `alloc_copy` | i32 i32 | i32 | (src, n) cấp khối mới rồi chép n byte từ src / new block holding a copy of n bytes at src |
| `alloc_init` | i32 | – | (base) lần cấp sau bắt đầu từ base; 0 = như lúc đầu / next block starts at base; 0 = reset to start |
| `alloc_mark` | – | i32 | đỉnh hiện tại để trả về sau, 0 nếu bộ nhớ đầy / current top to return to later, 0 if memory full |
| `alloc_reset` | i32 | – | (mark) trả mọi khối cấp sau alloc_mark / free every block allocated after alloc_mark |

### lib/io.lenh (20)

| Name | Params | Results | Note (Việt / English) |
|---|---|---|---|
| `io_scratch` | – | i32 | địa chỉ vùng nháp, 0 nếu không xin được / scratch address, 0 if unavailable |
| `io_write` | i32 i32 i32 | i32 | (fd, p, n) ghi hết n byte, ghi thiếu thì ghi tiếp / write all n bytes, retrying short writes |
| `io_print` | i32 i32 | i32 | (p, n) ra màn hình (fd 1) / to standard output (fd 1) |
| `io_eprint` | i32 i32 | i32 | (p, n) ra luồng lỗi (fd 2) / to standard error (fd 2) |
| `io_print_byte` | i32 | i32 | (b) một byte / one byte |
| `io_newline` | – | i32 | "\n" |
| `io_println` | i32 i32 | i32 | (p, n) rồi "\n" / then "\n" |
| `io_print_u64` | i64 | i32 | số thập phân không dấu / unsigned decimal |
| `io_print_i64` | i64 | i32 | số thập phân có dấu / signed decimal |
| `io_print_u32` | i32 | i32 |  |
| `io_print_i32` | i32 | i32 |  |
| `io_print_hex64` | i64 | i32 | đúng 16 chữ số hex thường / exactly 16 lowercase hex digits |
| `io_fill` | – | i32 | 1 nếu bộ đệm còn byte (đọc thêm khi cần), 0 nếu hết / 1 if a byte is ready, 0 at the end |
| `io_read_byte` | – | i32 | byte kế tiếp, -1 nếu hết hoặc lỗi / next byte, -1 at the end or on error |
| `io_read_line` | i32 i32 | i32 i32 | (p, cap) -> (độ dài, mã) / (length, code) |
| `io_read_token` | i32 i32 | i32 i32 | (p, cap) bỏ khoảng trắng ASCII, đọc một cụm / skip ASCII whitespace, read one word |
| `io_read_u64` | – | i64 i32 | đọc một số không dấu / read an unsigned number -> (số, trạng thái) |
| `io_read_i64` | – | i64 i32 | như io_read_u64, nhận dấu +/- / like io_read_u64, accepts a +/- sign |
| `io_last_errno` | – | i32 | errno của lần đọc hỏng gần nhất, 0 nếu chưa hỏng / last read errno, 0 if none |
| `io_exit` | i32 | – | (mã) kết thúc chương trình / end the program with this exit code |

### lib/vec.lenh (17)

| Name | Params | Results | Note (Việt / English) |
|---|---|---|---|
| `vec_add` | i32 i32 i32 i32 | – | (dst, a, b, n) dst[i] = a[i] + b[i] / sum |
| `vec_sub` | i32 i32 i32 i32 | – | (dst, a, b, n) dst[i] = a[i] - b[i] / difference |
| `vec_mul` | i32 i32 i32 i32 | – | (dst, a, b, n) dst[i] = a[i] * b[i] / product |
| `vec_div` | i32 i32 i32 i32 | – | (dst, a, b, n) dst[i] = a[i] / b[i] / quotient |
| `vec_min` | i32 i32 i32 i32 | – | (dst, a, b, n) dst[i] = min(a[i], b[i]) / minimum (-0 < +0) |
| `vec_max` | i32 i32 i32 i32 | – | (dst, a, b, n) dst[i] = max(a[i], b[i]) / maximum (-0 < +0) |
| `vec_abs` | i32 i32 i32 | – | (dst, a, n) dst[i] = \|a[i]\| |
| `vec_scale` | i32 i32 f32 i32 | – | (dst, a, s, n) dst[i] = a[i] * s |
| `vec_axpy` | i32 i32 f32 i32 | – | (y, x, a, n) y[i] = a * x[i] + y[i]  (nhân rồi cộng, hai lần làm tròn / multiply then add, two roundings) |
| `vec_fill` | i32 f32 i32 | – | (dst, v, n) dst[i] = v |
| `vec_dot` | i32 i32 i32 | f32 | (a, b, n) tổng a[i] * b[i] / sum of a[i] * b[i] |
| `vec_sum` | i32 i32 | f32 | (a, n) tổng các phần tử / sum of the elements |
| `vec_norm` | i32 i32 | f32 | (a, n) độ dài Euclid sqrt(vec_dot(a, a, n)) / Euclidean length |
| `mat_mul` | i32 i32 i32 i32 i32 i32 | – | (dst, a, b, m, k, n) dst[m×n] = a[m×k] · b[k×n]; dst không được trùng a, b / dst must not overlap a or b |
| `mat_vec` | i32 i32 i32 i32 i32 | – | (dst, a, x, m, n) dst[i] = vec_dot(hàng i / row i, x, n); dst không trùng a, x / no overlap |
| `mat_transpose` | i32 i32 i32 i32 | – | (dst, a, m, n) dst[n×m] = chuyển vị / transpose of a[m×n]; dst không trùng a / no overlap |
| `mat_identity` | i32 i32 | – | (dst, n) ma trận đơn vị n×n / n×n identity matrix |

### lib/audio.lenh (6)

| Name | Params | Results | Note (Việt / English) |
|---|---|---|---|
| `audio_mix` | i32 i32 i32 i32 f32 f32 | – | (dst, a, b, n, ga, gb) dst[i] = a[i] * ga + b[i] * gb |
| `audio_clip` | i32 i32 i32 | – | (dst, a, n) dst[i] = min(max(a[i], -1), 1); NaN giữ NaN / NaN stays NaN |
| `audio_peak` | i32 i32 | f32 | (a, n) đỉnh: lớn nhất của \|a[i]\|, 0 nếu n = 0; có NaN thì ra NaN / peak: largest \|a[i]\|, 0 if n = 0; NaN if any NaN |
| `audio_rms` | i32 i32 | f32 | (a, n) căn trung bình bình phương sqrt(vec_dot(a, a, n) / n), 0 nếu n = 0 / root mean square |
| `audio_i16_to_f32` | i32 i32 i32 | – | (dst, src, n) dst[i] = src[i] / 32768, nên ra trong [-1, 1) / so within [-1, 1) |
| `audio_f32_to_i16` | i32 i32 i32 | – | (dst, src, n) dst[i] = làm tròn về số chẵn gần nhất / round half to even of |

