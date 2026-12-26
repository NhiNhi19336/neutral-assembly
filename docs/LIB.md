# Standard library for @_x / Thư viện chuẩn cho @_x

The library (`lib/*.lenh`: math, mem, str, alloc, io, vec, audio, big) is plain `.lenh` source written only with the locked `@` opcodes. It adds no opcode, no syntax and no change to `src/ghep.js`. Comments are bilingual (Vietnamese + English); function names are English.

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
| big | – | memory |

## Conventions / Quy ước

- A memory range is `(address, byte count)`; an f32 array is `(address, element count)`.
- Out-of-range memory traps like a normal load or store. `n = 0` touches nothing.
- "Not found" is `-1`. Parsers return `(value, ok)`; writers return the number of bytes written.
- Integer overflow wraps like the machine ops.
- `vec_dot`, `vec_sum`, `vec_norm` sum in 4 lanes and combine `(l0 + l1) + (l2 + l3)`, then add the tail one by one. All other vec/audio functions give the same per-element result as doing it one number at a time.
- big: see the section on `lib/big.lenh` below.
- `mat_*` trap (out of bounds) when a matrix of m×n f32 would need 2^32 bytes or more, instead of wrapping the index.
- NaN: WebAssembly lets the sign and payload of a NaN result differ between machines. Results are compared with every NaN folded to one pattern. `dst` may be the same array as a source; a partial overlap is not supported (with NaN it can give machine-dependent numbers).

## What was checked / Đã kiểm

`tests/lib.test.js` (part of `npm test`):

Every ARM64 call runs in the emulator (`tools/gia-lap-arm64.js`) and, where present, also in `qemu-aarch64` or straight on an ARM64 chip; both must agree. On a Linux ARM64 machine `ATX_CHI_CHIP=1 node --test tests/lib.test.js` skips the emulator and runs only on the chip; the GitHub ARM64 workflow does this on every push.

Mỗi lệnh gọi ARM64 chạy trong bộ giả lập và, nếu có, qua qemu hoặc thẳng trên chip ARM64; hai bên phải khớp nhau. CI chạy thư viện thẳng trên chip ARM64 thật của GitHub mỗi lần đẩy.

| Library | Node vs JavaScript reference | ARM64 vs Node (emulator + qemu 8.2.2) | x86-64 (`src/x64.js`) vs Node | Deliberate breaks caught |
|---|---|---|---|---|
| math | yes | 22,521 calls | 22,621 calls | 429 failures from a broken function |
| mem | yes, traps included | 19,086 calls | 19,975 calls | – |
| str | yes | 12,380 calls | 12,527 calls | 4 of 4 |
| alloc | yes (stateful model) | 4,808 calls | 5,004 calls | 4 of 5 (see below) |
| io | 46 WASI programs, node:wasi vs JS model | the same 46 programs | the same 46 programs | 4 of 4 |
| vec, audio | yes, bit for bit (f32 rounding) | 11,093 calls | 11,521 calls | 4 of 4 |
| big | yes, against Node `BigInt`: overflow, traps, bad strings, edge addresses | 26,423 calls | 27,657 calls | 4 of 5 (see below) |

The ARM64 count is lower because a run stops at a trap and the counter adds only calls that returned; the same calls are compared. / Số ARM64 thấp hơn vì bộ đếm chỉ cộng lệnh gọi trả về; vẫn so đủ các lệnh gọi.

## Not checked / Chưa kiểm

- Checked since 26 Dec 2026 in `tests/lib-bien.test.js`, on Node only: `alloc` at the 4 GiB edge (a block ending exactly at 2^32 is refused, one ending 16 bytes earlier works), and `io` read errors (code 3) and short writes, with a fake JS host.
  Đã kiểm từ 26/12/2026, chỉ trên Node: `alloc` ở mép 4 GiB, `io` đọc lỗi (mã 3) và ghi thiếu, bằng máy chủ JS giả.
- x86-64 ran only on Linux. The Windows `.exe` path of the library was not run.
- `big`: one deliberate break was not caught, the extra top bit `H` in `divmod`. It turned out it can never be 1: before each shift the remainder is at most `a >> 1`, below 2^(w-1). The guard is kept because it is harmless; a test cannot catch its removal.
- Wasmtime and browsers: not run. Termux, Raspberry Pi and 16K/64K pages: not run.
- `node lenh.js wasi-arm64` does not pass standard input to the emulator, so `io` reading gets end of input there (an existing limit of the CLI, not of the library). `node lenh.js wasi` works.
- ARM64: memory with no declared maximum is limited to 256 pages (16 MiB) by default, so `alloc` returns 0 earlier than on Node.

## lib/big.lenh: big integers / số nguyên lớn

128, 160 and 256-bit integers made of 32-bit words in memory. These are library functions, many times slower than the machine's own 32 and 64-bit ops (`i32`, `i64`), which stay the fastest way for numbers that fit.

Số nguyên 128, 160, 256 bit ghép từ các ô 32 bit trong bộ nhớ. Đây là hàm thư viện, chậm hơn nhiều so với lệnh máy 32 và 64 bit (`i32`, `i64`); số nào vừa 64 bit thì dùng lệnh máy.

**Generated / Sinh bằng script.** `lib/big.lenh` is written by `tools/tao-so-lon.js`. Do not edit it by hand: change the script, then run `npm run so-lon`. A test (and `npm run kiem-het`) fails when the committed file differs from the script's output. Other widths (multiples of 32, from 64 to 1024) can be made into a separate file: `node tools/tao-so-lon.js 96 512 > my-big.lenh`.

Đừng sửa tay `lib/big.lenh`: sửa script rồi chạy `npm run so-lon`. Bài thử báo hỏng nếu tệp đã commit khác đầu ra script.

Rules / Quy ước:

- A w-bit number is w/32 consecutive 32-bit words, low word first (little-endian), 4n bytes for n = w/32. Any address works; alignment is not needed.
- `u` = unsigned, `i` = signed two's complement. The same bits mean both, so `add`, `sub`, `mul`, `and`, `shl` and the others serve both.
- Overflow wraps like the machine ops. `add` returns the carry, `sub` the borrow.
- `dst` may be the same address as `a` or `b` (everything is computed in locals before storing). A partial overlap is not supported. Exceptions: `divmod` needs `q` ≠ `r`; `to_hex` and `to_dec` need `out` not to overlap `a`.
- Division by 0 traps like the divide op. An address out of memory traps like a load or store.
- Parsing a bad string (empty, a wrong character, a value too big) returns 0 and stores 0 in `dst`. Hex accepts any number of leading zeros.
- Shifts read `s` as unsigned. `s ≥ w` gives 0, or all sign bits for `i{w}_shr`.

Each function below exists for w = 128, 160 and 256 (`u128_add`, `u160_add`, `u256_add`…), 31 per width, 93 in all. Params are i32 addresses unless marked. / Mỗi hàm có cho cả 3 độ rộng.

| Name | Params | Results | Note (Việt / English) |
|---|---|---|---|
| `u{w}_zero` | d | – | d = 0 |
| `u{w}_copy` | d, a | – | d = a |
| `u{w}_from_u64` | d, x: i64 | – | d = x không dấu / zero-extended |
| `i{w}_from_i64` | d, x: i64 | – | d = x có dấu / sign-extended |
| `u{w}_low64` | a | i64 | 64 bit thấp / low 64 bits |
| `u{w}_is_zero` | a | i32 | 1 nếu a = 0 / 1 if a is zero |
| `u{w}_add` | d, a, b | i32 | d = a + b, trả nhớ / returns carry |
| `u{w}_sub` | d, a, b | i32 | d = a - b, trả mượn / returns borrow |
| `i{w}_neg` | d, a | – | d = -a |
| `u{w}_cmp`, `i{w}_cmp` | a, b | i32 | -1, 0, 1, không dấu / có dấu (unsigned / signed) |
| `u{w}_and`, `u{w}_or`, `u{w}_xor` | d, a, b | – | phép bit / bitwise |
| `u{w}_not` | d, a | – | đảo mọi bit / flip every bit |
| `u{w}_shl` | d, a, s: i32 | – | d = a << s |
| `u{w}_shr`, `i{w}_shr` | d, a, s: i32 | – | d = a >> s, lấp 0 / lấp bit dấu (logical / arithmetic) |
| `u{w}_clz`, `u{w}_ctz`, `u{w}_popcnt` | a | i32 | bit 0 ở đầu, ở cuối, số bit 1 / leading zeros, trailing zeros, set bits; 0..w |
| `u{w}_mul` | d, a, b | – | d = a * b, giữ w bit thấp / low w bits (đúng cả có dấu / right for signed too) |
| `u{w}_mul_wide` | d, a, b | – | d = a * b đủ 2w bit, d cần 8n byte / full 2w-bit product, d needs 8n bytes |
| `u{w}_divmod` | q, r, a, b | – | q = a / b, r = a % b không dấu / unsigned; b = 0 thì bẫy / traps |
| `u{w}_to_hex` | out, a | i32 | chữ hệ 16 thường, không số 0 đầu, trả số byte (tối đa w/4) / lowercase hex, no leading zeros, returns length (at most w/4) |
| `u{w}_from_hex` | d, p, len | i32 | đọc 0-9 a-f A-F, trả 1 nếu được / parse hex, 1 if ok |
| `u{w}_to_dec`, `i{w}_to_dec` | out, a | i32 | chữ hệ 10, `-` nếu âm, trả số byte (128: 39/40, 160: 49/50, 256: 78/79) / decimal, returns length |
| `u{w}_from_dec` | d, p, len | i32 | đọc chữ số, trả 1 nếu được / parse digits, 1 if ok |
| `i{w}_from_dec` | d, p, len | i32 | đọc `[+-]` chữ số, trong khoảng có dấu / parse optionally signed digits, signed range |

`u{w}_dec_core` is an internal helper of `to_dec`; do not call it. / Hàm nội bộ, đừng gọi.

How it was checked: 90 public functions × 3 widths in one fixture: 64 special values (0, 1, all ones, 2^(w-1) ± 1, powers of 10, random words), every value written in decimal and hex with signs and leading zeros, cut-off strings, shift counts around 0, 31, 32, w-1, w and 2^32 - 1, `dst` equal to a source, and addresses at the end of memory. Node runs are compared with a `BigInt` model that reads memory in the same order, so even which call traps must match. Then ARM64 and x86-64 must give the same results and memory as Node.

## Strict checks / Kiểm khó tính

Three extra layers, all plain Node, no outside tools. They make a mistake much harder to slip through; they do not prove the library correct.
Ba lớp kiểm thêm, chỉ dùng Node. Chúng làm lỗi khó lọt hơn nhiều, không chứng minh được là không thể sai.

**1. Function contracts / Hợp đồng hàm** (`tools/hop-dong.js`). Comment lines right under a function's `@0:1`:

```
@0:1 -u32_isqrt 127 : 127
#! post: r * r <= a && (r + 1) * (r + 1) > a
@0:1 -i32_div_floor 127 127 : 127
#! trap: b == 0 || (a == 0x80000000 && b == 0xffffffff)
```

`pre` = input condition (calls that break it are skipped), `post` = must hold when the call returns, `trap` = the call traps exactly when this holds. Names: `a b c…` params, `r` or `r0 r1` results, all as unsigned bit values; helpers `s32 s64 f32 isnan min max byte`. Only these names are accepted. Every Node result in `tests/lib.test.js` is checked against the contracts. 113 of 113 functions with results have one; 5 only say `true` because no simple property fits (`alloc_mark`, `vec_sum`, `u{w}_low64`). `io` has none (it is tested as whole WASI programs). Contracts see params and results only, not memory, so they are weaker than the models: a contract catches a `cmp` that returns 2, but not one that swaps -1 and 1.

**2. Bulk random testing / Thử ngẫu nhiên hàng loạt.** The last test in `tests/lib.test.js` reruns every call generator with more seeds and checks Node against the JavaScript/BigInt models and the contracts, plus `io` programs on random input. Default 10 seeds (about 1 million calls). A seed always gives the same calls, so a failure can be replayed: `ATX_HAT=1000 ATX_SO_HAT=100 node --test --test-name-pattern="thử ngẫu nhiên" tests/lib.test.js` (100 seeds took 6.5 minutes here: 9.9 million calls, 2,000 io programs, no failure). It uses the same models as the normal tests, so it finds what they could find with more inputs, not new kinds of bugs.

**3. Static check / Kiểm tĩnh** (`tools/kiem-tinh.js`). Before anything runs, it flags: integer division by a value that is not a nonzero constant (`chia0`), multiplication of two non-constants (`nhan`), float-to-int conversions that trap (`doikieu`), and loops that touch memory with no exit at all (`vong`). Each finding must be fixed or justified with `#ok <kind>: <reason>` on the line, the line above, or under `@0:1`. A reason that cites `@16 name` is only accepted if the function really calls `name`. Now: 0 open, 197 justified (11 `chia0`, 184 `nhan`, 2 `doikieu`). It is pattern matching, not proof.

It found one real bug: `mat_identity`, `mat_transpose`, `mat_vec` and `mat_mul` computed indices as `i×n + j` in 32 bits, so huge sizes wrapped instead of trapping. The old `mat_identity(0, 0xFFFFFFFF)` ran 4 billion rounds writing to the same cell and returned as if it had worked. Now each calls the internal `mat_check`, which traps out of bounds when m×n×4 bytes do not fit 32 bits; the tests include such sizes.

Deliberate breaks / Cố ý làm hỏng: contracts alone (model comparison switched off) caught 4 of 4 (isqrt + 1, wrong UTF-8 length, `cmp` returning ±2, `alloc` aligned to 8); the static check caught 4 of 4 (a removed `#ok`, `mat_check` removed, a division by a parameter, a memory loop with no exit); bulk random caught the break tried (`mem_search` missing the last position), which the normal tests also catch.

`npm run kiem-het` runs `tools/hop-dong.js` and `tools/kiem-tinh.js` after regenerating files, and the run-time contract checks and the 10-seed random test as part of the tests.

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

