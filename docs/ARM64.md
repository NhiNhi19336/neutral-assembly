# Dịch @_x thẳng ra ARM64

`src/arm64.js` dịch một mô-đun (bản `.wasm` do `.lenh` ghép ra) thành hợp ngữ AArch64 dạng chữ. LLVM (`clang --target=aarch64-linux-gnu`, `ld.lld`) ghép thành tệp ELF tĩnh chạy trên Linux ARM64. Có số nguyên (i32, i64), số thực (f32, f64), bảng hàm (funcref), bộ nhớ khối, phần số nguyên của SIMD (v128 sang NEON), và đủ 46 hàm WASI preview1 dịch thành lời gọi hệ thống Linux.

```
node lenh.js arm64 vi-du/fibonacci.lenh -o fib.s --elf fib     # ra hợp ngữ, và ELF nếu có clang + ld.lld
node lenh.js chay-arm64 vi-du/giai-thua.lenh giai_thua 20       # dịch, ghép, chạy trong bộ giả lập
node lenh.js chay-arm64 vi-du/so-thuc.lenh canh_huyen 3 4        # tham số số thực viết thập phân
node lenh.js wasi-arm64 vi-du/doi-so-wasi.lenh mot hai           # chương trình WASI, chạy trong bộ giả lập
node lenh.js arm64 vi-du/xin-chao-wasi.lenh --elf xc && qemu-aarch64-static xc   # Xin chào, @_x!
```

## Phạm vi

437 mã: trọn 172 lệnh của WebAssembly 1.0, cả 29 lệnh thêm ở 2.0, và cả 236 lệnh SIMD. Có cả hai kiểu tham chiếu, funcref và externref. Cụ thể:

- điều khiển: `@0` `@1` `@2` `@3` `@4` `@5` `@11` `@12` `@13` `@14` `@15` `@16` `@17` (call_indirect)
- ngăn xếp, biến: `@26` `@27` `@28` `@32`–`@36`
- bộ nhớ: 14 lệnh nạp `@40`–`@53`, 9 lệnh ghi `@54`–`@62`, `@63` `@64`
- hằng: `@65`–`@68`
- số nguyên: so sánh `@69`–`@90`, `@103`–`@138` (cộng trừ nhân chia, dư, bit, dịch, xoay, đếm bit)
- số thực: so sánh `@91`–`@102`, phép tính `@139`–`@166` (abs, neg, ceil, floor, trunc, nearest, sqrt, cộng trừ nhân chia, min, max, copysign)
- đổi kiểu: `@167`–`@191` (cắt có bẫy, đổi số nguyên sang số thực, demote, promote, reinterpret), mở rộng dấu của 2.0 `@192`–`@196`, cắt bão hòa `@252:0`–`@252:7`
- bảng và tham chiếu: `@37` table.get, `@38` table.set, `@208` ref.null, `@209` ref.is_null, `@210` ref.func, `@252:12`–`@252:17` (table.init, elem.drop, table.copy, table.grow, table.size, table.fill); nhiều bảng, bảng funcref và bảng externref; cả 8 dạng đoạn phần tử
- bộ nhớ khối: `@252:8`–`@252:11` (memory.init, data.drop, memory.copy, memory.fill); đoạn dữ liệu bị động
- biến cục bộ, biến toàn cục, kết quả khối, `select` có kiểu: bốn kiểu số, v128, funcref và externref
- SIMD (`@253:k`), 184 lệnh: nạp ghi v128 cả 12 dạng nạp (mở rộng, nhân bản, nạp vào ô 0), nạp ghi một làn; `v128.const`, `i8x16.shuffle`, `i8x16.swizzle`; splat, extract_lane, replace_lane cho cả 6 dạng làn (kể cả f32x4, f64x2, vì chỉ chép bit); logic `not and andnot or xor bitselect any_true`; trên làn số nguyên: so sánh, cộng trừ (cả bão hoà), nhân, min, max, trung bình, abs, neg, popcnt, dịch, all_true, bitmask, thu hẹp, mở rộng, cộng từng cặp, tích vô hướng, nhân mở rộng, `q15mulr_sat`
- SIMD làn số thực (từ 0.12.0): 52 lệnh cộng trừ nhân chia, so sánh, min, max, pmin, pmax, abs, neg, sqrt, làm tròn, đổi kiểu giữa số nguyên và số thực, demote, promote

Mô-đun có lệnh SIMD số thực, hàm nhập ngoài 46 hàm WASI ở dưới, hay nhập bảng, bộ nhớ, biến toàn cục thì bộ dịch báo lỗi rõ, không sinh mã. Mô-đun không qua `WebAssembly.validate` cũng bị từ chối trước khi dịch. Ngoài bước đó, bộ dịch tự chặn những chỗ trộn kiểu tham chiếu có thể thành gọi hàm bậy: `call_indirect` trên bảng không phải funcref, `table.copy` giữa hai bảng khác kiểu, `table.init` hay đoạn chủ động khác kiểu bảng, `ref.func` trong đoạn externref. Các mô-đun này vốn không qua `WebAssembly.validate`; chặn thêm để khi bộ dịch chạy ở chỗ không có `WebAssembly` vẫn không sinh mã sai.

## Cách dịch

Dịch một lượt theo khuôn, giống hướng của V8 Liftoff và wasm3: mỗi lệnh @ sinh một đoạn lệnh ARM64 cố định.

- Mỗi biến cục bộ và mỗi ô ngăn xếp WebAssembly là một ô 8 byte trong khung hàm, độ lệch biết trước lúc dịch: biến i ở `[sp, #8*i]`, ô ngăn xếp k ở `[sp, #8*(số biến + k)]`.
- Giá trị i32 luôn cất ở dạng nới không dấu (32 bit cao bằng 0). Lệnh ARM64 ghi vào thanh ghi `w` tự xoá 32 bit cao nên giữ được điều này.
- Thanh ghi cố định: `x28` gốc bộ nhớ, `x27` cỡ bộ nhớ (byte), `x26` gốc biến toàn cục, `x25` giới hạn ngăn xếp.
- Gọi hàm: `x0` trỏ tới ô tham số đầu trong khung bên gọi; bên được gọi chép tham số vào biến, khi về ghi kết quả đè lên chính chỗ đó. Nhờ vậy nhiều kết quả không cần cách riêng.
- Kiểm biên bộ nhớ: địa chỉ i32 (nới không dấu) cộng độ lệch tính bằng 64 bit nên không quay vòng; bẫy khi `địa chỉ + độ lệch + cỡ > cỡ bộ nhớ`.
- Ô rộng: mô-đun có v128 (trong chữ ký, biến, biến toàn cục, kiểu khối, hay chỉ trong một lệnh `@253`) dịch với ô 16 byte cho mọi biến, ô ngăn xếp, tham số, kết quả, biến toàn cục: chép ô bằng thanh ghi `q`. Giá trị vô hướng nằm ở 8 byte thấp; kết quả vô hướng trả về ghi 8 byte cao bằng 0. Mô-đun không có v128 vẫn dùng ô 8 byte, mã sinh ra giống hệt bản trước (kiểm trên mọi tệp `.lenh` trong repo). Khung hàm ô rộng tối đa 16 368 byte (ô hẹp 32 760). Hàm WASI nhận ô 8 byte, nên mỗi hàm nhập có một đoạn đệm nhỏ chép tham số từ ô 16 byte sang ô 8 byte rồi nhảy vào.
- SIMD: mỗi lệnh nạp hai ô v128 vào `v0`, `v1` (thanh ghi `q`), làm một hay vài lệnh NEON, ghi lại. Phần lớn ứng thẳng một lệnh: `add`, `sqadd`, `uqadd`, `cmgt`, `cmhi`, `smin`, `urhadd`, `cnt`, `sqxtn`, `sxtl`, `saddlp`, `smull`... `lt` và `le` dùng `cmgt`/`cmge` đảo hai toán hạng; `ne` là `cmeq` rồi `mvn`. Dịch: lấy số bước theo mô-đun độ rộng làn, dịch phải là `sshl`/`ushl` với số âm. `shuffle` là `tbl` trên hai thanh ghi liền nhau với bảng chỉ số lấy từ lệnh (đã kiểm < 32 lúc dịch); `swizzle` là `tbl` một thanh ghi (chỉ số ≥ 16 ra 0, đúng như WebAssembly). `i64x2.mul` không có lệnh NEON nên nhân từng nửa bằng thanh ghi thường. `bitmask` lấy bit cao từng làn bằng `umov` + `lsr` + `orr`. Lệnh nạp kiểm biên như nạp thường, cỡ là số byte thật lệnh đọc.
- SIMD làn số thực: `fadd`, `fsub`, `fmul`, `fdiv`, `fsqrt` (NaN ra theo luật của ARM: giữ tải, bật bit yên, đúng luật NaN của WebAssembly). `min`/`max` là `fmin`/`fmax` (có NaN thì ra NaN, -0 < +0), không phải `fminnm`. `pmin`/`pmax` không phải min/max: `pmin = b < a ? b : a` nên dịch là `fcmgt` rồi `bsl` chọn nguyên bit. `abs`, `neg` là `fabs`, `fneg` (chỉ đổi bit dấu, kể cả NaN). So sánh: `fcmeq`, `fcmgt`, `fcmge`, `lt`/`le` đảo toán hạng, `ne` là `fcmeq` rồi `mvn`; NaN cho sai, `ne` cho đúng. Làm tròn: ceil `frintp`, floor `frintm`, trunc `frintz`, nearest `frintn`. `trunc_sat` là `fcvtzs`/`fcvtzu` (bão hoà, NaN ra 0, đúng nghĩa); bản `f64x2 ... _zero` thêm `sqxtn`/`uqxtn` .2s, lệnh ghi .2s tự xoá 64 bit cao. `convert` là `scvtf`/`ucvtf`; `convert_low` là `sxtl`/`uxtl` rồi đổi (số i32 nằm gọn trong f64 nên đúng). `demote_f64x2_zero` là `fcvtn` .2s (nửa cao về 0), `promote_low` là `fcvtl`. Mọi lệnh làm tròn theo FPCR mặc định của Linux (gần nhất chẵn, không xả số dưới chuẩn).
- Số thực: ô khung giữ nguyên bit (f32 nới bằng 0 lên 8 byte). Phép tính nạp vào thanh ghi `s`/`d`, tính, ghi lại bằng `str d` (ghi thanh ghi `s` xoá phần trên). Nạp ghi bộ nhớ, `reinterpret`, `select`, biến cục bộ chỉ chép bit nên NaN báo hiệu đi qua nguyên vẹn.
- Tham chiếu: mỗi giá trị là một ô 8 byte, 0 là null. funcref: hàm f là f + 1. externref: số 64 bit khác 0 do bên ngoài đưa vào; mô-đun chỉ chép đi chép lại và so với 0, không đọc được bên trong, nên mọi lệnh bảng, biến, `select`, khối dùng chung một cách chép 8 byte.
- Bảng: mỗi ô 8 byte, 0 là rỗng. Bảng nằm trong vùng nhớ tĩnh, sức chứa = tối đa đã khai, không khai thì 65536 ô; `table.grow` quá sức chứa trả -1 (đặc tả cho phép lớn lên thất bại; V8 cho bảng không khai tối đa lớn tới 10 triệu ô, nên chỗ này có thể khác Node). Bảng cần sẵn quá 65536 ô thì từ chối khi dịch.
- call_indirect: kiểm theo thứ tự chỉ số < cỡ bảng (không thì bẫy 107), ô khác rỗng (108), số hàm trong ô nhỏ hơn số hàm của mô-đun (109; mô-đun hợp lệ không bao giờ vi phạm, đây là lớp chặn thêm), chữ ký của hàm trong ô bằng chữ ký cần gọi (109), rồi `blr`. Chữ ký so theo cấu trúc: hai kiểu cùng tham số và kết quả được đổi về cùng một số lúc dịch, nên khác chỉ số kiểu vẫn gọi được, như WebAssembly.
- memory.copy, table.copy chép ngược khi đích ở sau nguồn, nên vùng chồng lấn vẫn đúng. Mọi lệnh khối kiểm hết biên trước rồi mới chép: bẫy thì không byte hay ô nào bị ghi. n = 0 ở đúng mép vẫn hợp lệ, quá mép 1 thì bẫy, như đặc tả.
- Lúc khởi động: đặt các đoạn phần tử chủ động vào bảng, rồi chép các đoạn dữ liệu chủ động, rồi bỏ chúng (độ dài về 0); đoạn khai báo coi như đã bỏ. Biên của đoạn chủ động kiểm lúc dịch.
- `memory.grow` thành công tới trần đã khai (`@0:5 tối-thiểu tối-đa`), không khai thì trần 256 trang (16 MiB); quá trần trả -1.

## Những chỗ ARM64 khác WebAssembly, phải chèn kiểm tra

| Phép | ARM64 tự làm | WebAssembly cần | Cách làm |
|---|---|---|---|
| chia, lấy dư cho 0 | `sdiv`/`udiv` ra 0 | bẫy | `cbz` số chia rồi nhảy tới bẫy |
| `INT_MIN / -1` | `sdiv` ra `INT_MIN` | bẫy tràn | so hai giá trị trước khi chia |
| `INT_MIN % -1` | `msub` ra 0 | ra 0 | không cần kiểm thêm |
| dịch, xoay | lấy số bước theo mô-đun độ rộng | giống | dùng thẳng `lsl` `asr` `lsr` `ror` |
| rotl | không có | xoay trái | `ror` với số bước đổi dấu |
| ctz, popcnt | không có lệnh số nguyên | | `rbit` + `clz`; popcnt cộng bit theo nhóm (không dùng NEON) |
| cắt số thực ra số nguyên (`@168`…) | `fcvtzs`/`fcvtzu` bão hòa, NaN ra 0 | bẫy khi NaN hay ngoài khoảng | `fcmp x, x` + `b.vs` (NaN), rồi so với hai cận nạp từ mẫu bit; cận dưới của i32 từ f64 là `> -2^31 - 1`, từ f32 là `≥ -2^31` |
| cắt bão hòa (`@252:0`–`7`) | `fcvtzs`/`fcvtzu` | bão hòa, NaN ra 0 | dùng thẳng |
| abs, neg, copysign | `fabs`/`fneg` không đổi NaN | chỉ đổi bit dấu | làm bằng phép bit trên thanh ghi số nguyên cho chắc |
| so sánh có NaN | `fcmp` đặt cờ 0011 | lt, le, gt, ge, eq ra 0; ne ra 1 | lt dùng `mi`, le dùng `ls` (không dùng `lt`, `le` vì hai cờ này đúng khi không thứ tự) |
| min, max | `fmin`/`fmax`: NaN lan, -0 < +0 | giống | dùng thẳng (không dùng `fminnm`) |
| nearest | `frintn` hòa về chẵn | giống | dùng thẳng |
| NaN ra | NaN mặc định `0x7fc00000`, hoặc NaN vào được bật bit yên | đặc tả để không tất định, chỉ đòi NaN chuẩn hoặc có bit yên | dùng thẳng |

## Bẫy và giao thức chạy

Bẫy ghi `wasm trap: <lý do>` ra stderr và thoát với mã 100 + loại: 101 unreachable, 102 chia cho 0, 103 tràn, 104 vượt bộ nhớ, 105 tràn ngăn xếp (mặc định 1 MiB), 106 đổi số thực sang số nguyên không hợp lệ (NaN), 107 vượt bảng (chỉ số bảng hay đoạn phần tử), 108 ô bảng rỗng, 109 sai chữ ký khi gọi gián tiếp. V8 gộp 108 và 109 thành một câu, nên khi so với Node chỉ đòi ARM64 bẫy một trong hai; bài riêng kiểm đúng loại.

Chế độ gọi (mặc định khi không phải chương trình WASI): chương trình đọc lệnh gọi từ stdin, số 64 bit byte thấp trước: số hàm, rồi các tham số. Gọi xong ghi ra stdout số kết quả, rồi từng kết quả (8 byte mỗi cái). Mô-đun có v128 (ô rộng): số hàm và số kết quả vẫn 8 byte, mỗi tham số và kết quả 16 byte (số vô hướng ở 8 byte thấp, 8 byte cao bằng 0). Tham số và kết quả externref là đúng số 64 bit đó, 0 là null; nên bên ngoài không đưa vào được một externref khác null mang số 0. Khi so với Node, mỗi số k khác 0 ứng với một đối tượng JavaScript riêng, Node trả lại đối tượng nào thì đổi ngược ra số; giá trị lạ thì bài so báo sai. Hết stdin thì thoát 0; số hàm sai thoát 99; stdin bị cắt giữa chừng thoát 98.

Chế độ WASI (tự chọn khi mô-đun có hàm nhập và xuất `_start` kiểu `() -> ()`; `lenh.js` ép được bằng `wasi-arm64` hay `chay-arm64`): chạy khởi động, gọi `_start`, rồi thoát 0, như Node. Đối số và biến môi trường lấy từ ngăn xếp ban đầu Linux đặt cho tiến trình.

## WASI

Đủ 46 hàm của `wasi_snapshot_preview1`, trong `src/arm64-wasi.js`. Mỗi hàm là một đoạn hợp ngữ cùng cách gọi với hàm thường, gọi thẳng Linux aarch64 (`svc #0`), không qua thư viện C. Cách làm chép theo `node:wasi` (uvwasi): thứ tự kiểm lỗi, quyền (rights), bảng fd.

| Nhóm | Hàm WASI | Lời gọi Linux |
|---|---|---|
| đối số, biến môi trường | `args_*`, `environ_*` | không (đọc ngăn xếp ban đầu) |
| đồng hồ, ngẫu nhiên, thoát | `clock_time_get`, `clock_res_get`, `random_get`, `sched_yield`, `proc_exit` | `clock_gettime`, `clock_getres`, `getrandom`, `sched_yield`, `exit_group` |
| đọc ghi | `fd_read`, `fd_write`, `fd_pread`, `fd_pwrite` | `readv`, `writev`, `preadv`, `pwritev` |
| fd | `fd_seek`, `fd_tell`, `fd_close`, `fd_sync`, `fd_datasync`, `fd_advise`, `fd_allocate`, `fd_renumber`, `fd_fdstat_*`, `fd_filestat_*`, `fd_prestat_*` | `lseek`, `close`, `fsync`, `fdatasync`, `fadvise64`, `fstat`, `ftruncate`, `fcntl`, `utimensat` |
| thư mục, đường dẫn | `fd_readdir`, `path_open`, `path_filestat_get`, `path_filestat_set_times`, `path_create_directory`, `path_remove_directory`, `path_unlink_file`, `path_rename`, `path_link`, `path_symlink`, `path_readlink` | `getdents64`, `openat`, `fstatat`, `utimensat`, `mkdirat`, `unlinkat`, `renameat2`, `linkat`, `symlinkat`, `readlinkat` |
| chờ | `poll_oneoff` | `ppoll` |
| tín hiệu | `proc_raise` | `getpid`, `kill` |
| ổ cắm | `sock_accept`, `sock_recv`, `sock_send`, `sock_shutdown` | `accept4`, `recvmsg`, `sendmsg`, `shutdown` |

- Thư mục mở sẵn: `--dir máy[:tên]` (như `preopens` của Node), ghi vào ELF, mở lúc khởi động thành fd 3, 4...; mở không được thì thoát 71. Loại của fd 0, 1, 2 lấy bằng `fstat` lúc khởi động; fd đã đóng thì ô để trống.
- Bảng fd riêng 1024 ô, hết thì 33 (mfile). Đường dẫn tối đa 4095 byte, dài hơn thì 37 (nametoolong).
- Đường dẫn chuẩn hoá như uvwasi; `..` vượt khỏi gốc của fd thì 76 (notcapable). Sau đó đi từng đoạn: đoạn nào là liên kết mềm có đích tuyệt đối hoặc trỏ ra ngoài thì 76. Đoạn cuối mở với `AT_SYMLINK_NOFOLLOW` hoặc `O_NOFOLLOW` khi không có cờ follow.
- Biên: mọi con trỏ và vùng ghi đều kiểm `địa chỉ < cỡ bộ nhớ` và `địa chỉ + độ dài ≤ cỡ bộ nhớ` (tính 64 bit, kể cả độ dài 0) trước lời gọi hệ thống đầu tiên, như Node; sai trả 61 (overflow), không bẫy, không ghi dở.
- iovec của WebAssembly (2 số 32 bit) đổi sang iovec Linux (2 số 64 bit) trong vùng đệm tĩnh, mỗi lần tối đa 1024 cái (IOV_MAX); nhiều hơn thì gọi nhiều lần, dừng khi Linux chép thiếu.
- Mã lỗi Linux 1..133 (`asm-generic/errno-base.h` và `errno.h`) đổi sang errno WASI theo tên, bảng 134 ô; tên không có bên WASI thành 29 (io).
- Lúc khởi động bỏ qua SIGPIPE như Node: ghi vào ống đã đóng trả 64 (pipe).

Khác Node, đã biết. Phần lớn là chỗ Node có lỗi hoặc làm theo libuv thay vì đặc tả; ARM64 theo đặc tả:

- Liên kết mềm: Node để nhân hệ điều hành đi các đoạn giữa, nên liên kết trỏ ra ngoài ở giữa đường vẫn đi qua (Node báo 54), và liên kết tuyệt đối `/sb/a.txt` được hiểu là đường trong hộp cát. `path_open` không có cờ follow thì Node vẫn theo liên kết cuối: đọc được tệp ngoài hộp cát và tạo được tệp qua liên kết treo. ARM64 trả 76 cho liên kết tuyệt đối hoặc trỏ ra ngoài; không có cờ follow thì 32 (loop, như `O_NOFOLLOW`), hoặc 54 khi kèm `O_DIRECTORY`.
- `fd_fdstat_get`: Node ghi cờ `F_GETFL` của Linux vào `fs_flags` (mở đọc ghi ra 2); ARM64 ghi `fdflags` theo đặc tả.
- `fd_readdir`: Node ghi `d_ino` = 0; ARM64 ghi inode thật. Giờ trong `filestat` giữ đủ nano giây.
- `path_remove_directory(".")`: Node 55, ARM64 28 (EINVAL của Linux).
- Mã lỗi: Node chỉ đổi các lỗi libuv biết; ARM64 đổi cả 131 số lỗi của Linux theo tên.
- `poll_oneoff`: đồng hồ lạ (> 3) thì cả lần gọi trả 28 (Node bỏ qua số đồng hồ). Mốc tuyệt đối đo trên đúng đồng hồ của subscription, mốc đã qua trả về ngay (Node trừ số không dấu nên chờ mãi). fd sai cho sự kiện có lỗi 8 (Node ghi sự kiện toàn số 0, hoặc sập khi có thêm fd khác). Tệp thường luôn sẵn sàng (Node trả 63). `nbytes` bằng 0 như Node.
- `path_filestat_set_times` với cờ mâu thuẫn trả 28 như Node, nhưng Node quên nhả khoá fd nên lần dùng fd đó sau bị treo; ARM64 dùng tiếp được.
- `sock_accept` trên fd 0..2: Node sập (SIGSEGV), ARM64 trả 28. Node không kiểm biên ô nhận fd mới; ARM64 kiểm sau cờ và fd (cùng thứ tự lỗi Node trả), trước `accept4`.
- `proc_raise(10)` (USR1): Node tự bắt tín hiệu này nên trả 0; ARM64 chết vì SIGUSR1 như mọi chương trình không bắt. Tín hiệu dừng tiến trình (18..21) thì dừng thật.
- `args_get`, `environ_get` khi danh sách rỗng: Node trả 28 với mọi con trỏ trong bộ nhớ (đặc tả không đòi); ARM64 trả 0. Con trỏ ngoài bộ nhớ thì cả hai trả 61.
- `clock_res_get` đồng hồ 3 (CPU luồng): Linux trả 1 ns, Node trả một số lớn đổi mỗi lần chạy.

Chưa phòng: đổi tệp giữa lúc kiểm liên kết và lúc mở (TOCTOU) khi có tiến trình khác cùng sửa thư mục. Đóng fd 0..2 của máy chủ rồi mở tệp mới có thể làm thông báo bẫy ghi vào tệp đó.

## Chạy và kiểm

Máy dựng là x86-64, không có máy ARM64. Mã ARM64 chạy bằng hai đường độc lập:

- `qemu-aarch64` 8.2.2 (gói `qemu-user-static` của Ubuntu): máy ảo ARM64 dùng rộng rãi, chạy tệp ELF Linux ARM64 trên máy x86-64.
- `tools/gia-lap-arm64.js`: bộ giả lập AArch64 tự viết theo mã giả trong sách kiến trúc Arm, số nguyên, số thực vô hướng (s, d), các lệnh NEON số nguyên và số thực bộ dịch dùng (thanh ghi `q` đủ 128 bit), nạp ghi, rẽ nhánh, 41 lời gọi hệ thống mà bộ dịch dùng (đọc ghi, tệp, thư mục, liên kết, stat, giờ tệp, `ppoll`, tín hiệu, ổ cắm, đồng hồ, getrandom...; tệp và thư mục là thật, qua `fs` của Node), và ngăn xếp ban đầu có đối số, biến môi trường như Linux. Gặp lệnh chưa có thì dừng và báo mã lệnh. Dùng được khi máy không có qemu.

Khi máy có qemu, bài thử chạy mỗi tệp ELF trên cả hai và đòi stdout, stderr, mã thoát giống hệt nhau (11 944 lần chạy, kể cả các bản cố ý làm hỏng).

Bộ giả lập tự viết thì có thể sai cùng kiểu với bộ dịch, nên nó còn được kiểm riêng (`tests/arm64.test.js`):

1. Chương trình C `tests/arm64/doi-chieu.c` (phép số nguyên, dịch, chia, đếm bit, so sánh, nhân 128 bit trên 29 giá trị biên) dịch bằng clang cho ARM64 ở -O0 và -O2, chạy trong bộ giả lập và trên qemu, phải in giống hệt bản dịch cho x86-64 chạy thật: 40 368 dòng. Đã thử thêm -O1 và -Os, cũng khớp trên cả hai.
2. 18 tính chất ghi trong sách Arm: chia cho 0 ra 0, `INT_MIN / -1`, số bước dịch lấy theo mô-đun, ghi thanh ghi `w` xoá 32 bit cao, cờ tràn, nhân lấy nửa cao.
3. Số thực: `tests/arm64/quet-so-thuc.js` sinh chương trình chạy mọi lệnh số thực bộ dịch dùng (và vài lệnh bài đột biến dùng) trên 51 mẫu bit f32, 52 mẫu f64 (NaN yên, NaN báo hiệu có tải, ±0, ±vô cực, số dưới chuẩn, các biên đổi kiểu, số ngẫu nhiên) và 32 số nguyên chọn để lộ lỗi làm tròn hai lần; in kết quả theo bit và cờ NZCV. Từ 0.12.0 chương trình còn chạy các lệnh NEON số thực bộ dịch dùng (`fadd` … `fcmgt`, `fcmgt` + `bsl` của pmin, `fsqrt`, `frint*`, `fabs`, `fneg`, `fcvtzs`/`fcvtzu`, `scvtf`/`ucvtf`, `fcvtn`, `fcvtl`, `sqxtn`/`uqxtn` .2s, `sxtl`/`uxtl` .2d) ở dạng .4s và .2d, mỗi vectơ ghép các mẫu ở các làn khác nhau nên mọi cặp mẫu gặp nhau ở làn 0. Qemu và bộ giả lập phải in giống hệt: 170 693 ô 8 byte. Bốn đột biến cố ý trong bộ giả lập (FMIN thành FMAX, FCVTZU thành có dấu, FRINTM thành FRINTZ, FCVTN giữ nửa cao) đều làm lệch với qemu.

Sau đó bộ dịch được so với Node: cùng mô-đun chạy bằng WebAssembly trên Node và bằng ARM64 (qemu và bộ giả lập), so từng kết quả và từng bẫy:

- 66 lệnh số nguyên với giá trị biên: 23 469 lệnh gọi
- 19 lệnh nạp ghi ở giữa, sát mép, lệch 1 byte, địa chỉ 0xffffffff: 460 lệnh gọi; độ lệch 4 294 967 295 không quay vòng; memory.grow trong và quá trần
- rẽ nhánh, br_table (cả chỉ số vượt bảng), if/else, vòng lặp, đệ quy sâu, nhiều kết quả, biến toàn cục, unreachable, tràn ngăn xếp
- 66 lệnh số thực, mỗi lệnh bọc trong hàm nhận và trả bit để không mất tải NaN: 70 829 lệnh gọi, trong đó 7 126 kết quả NaN, 48 bẫy NaN, 136 bẫy ngoài khoảng. Kết quả NaN so theo đặc tả (ARM64 cũng ra NaN; NaN vào đều chuẩn thì NaN ra chuẩn; không thì có bit yên); còn lại và abs, neg, copysign phải khớp từng bit
- bảng hàm (`tests/arm64/bang-ham-khac.lenh`: 3 bảng, 6 hàm 5 chữ ký, cả 8 dạng đoạn phần tử): 30 dãy, mỗi dãy 80 lệnh gọi chọn giả ngẫu nhiên nối tiếp trên một phiên bản để trạng thái bảng dồn lại, chỉ số gồm 0–9, 0x80000000, 0xffffffff: 2 400 lệnh gọi, trong đó 884 chạy xong, 1 285 bẫy vượt bảng, 158 sai chữ ký, 73 ô rỗng. Thêm bài riêng: đúng loại bẫy, chép bảng chồng lấn hai chiều rồi gọi thử từng ô, nới tới trần khai báo, nới tới đúng 65536 ô rồi thêm 1, hai kiểu cùng chữ ký khác chỉ số (mô-đun viết tay)
- bộ nhớ khối (`tests/arm64/bo-nho-khoi-khac.lenh`): 34 lệnh gọi chọn tay (chồng lấn hai chiều, sát mép, n = 0 ở mép, đoạn đã bỏ, đoạn rỗng) và 25 dãy giả ngẫu nhiên: 1 534 lệnh gọi, 479 bẫy vượt bộ nhớ
- hằng NaN báo hiệu, nạp ghi f32/f64 ở sát mép, `select` có kiểu, khối trả f32, biến toàn cục và cục bộ số thực: giữ nguyên từng bit
- 13 bài mẫu trong `vi-du/` (thêm `goi-gian-tiep.lenh`, `bang-ham.lenh`, `bo-nho-khoi.lenh`, `bang-tham-chieu.lenh`)
- externref (`tests/arm64/tham-chieu-ngoai.lenh`: 3 bảng externref, một bảng trần 8, một không khai trần, một đầy sẵn 2/2, thêm một bảng funcref có hàm nhận và trả externref; biến toàn cục externref đổi được và không đổi; đoạn externref dạng 5, 6, 7): 93 lệnh gọi viết tay, mỗi lệnh có giá trị mong đợi ghi sẵn ngoài việc khớp Node (tham số, nhiều kết quả, `select` có kiểu, khối, if, biến cục bộ mặc định null, gọi thẳng và gián tiếp với chữ ký externref, sai chữ ký, get/set/size/grow/fill/copy/init/elem.drop, chép giữa hai bảng externref, nới bảng không trần tới đúng 65536 ô, vòng lặp dời cả bảng), rồi 30 dãy giả ngẫu nhiên 80 lệnh với số 0, 1, 2, 3, 0x7fffffff, 2^32, 2^63, 2^64 - 1: tổng 2 493 lệnh gọi, 1 567 chạy xong, 798 bẫy vượt bảng, 35 sai chữ ký. Mô-đun viết tay cố ý sai kiểu (đặt i32 hay i64 vào bảng funcref rồi gọi gián tiếp) dịch khi tạm bỏ `WebAssembly`: bẫy 109; đối chứng bỏ lớp chặn mới thì qemu sập vì đọc ngoài vùng nhớ.
- Cố ý làm hỏng mã sinh ra 7 kiểu (dịch phải có dấu thành không dấu, so sánh có dấu thành không dấu, bỏ kiểm tràn, bỏ kiểm chia 0, mở rộng dấu sai, rotl thành rotr, kiểm biên lệch 1 byte): lần nào bài so cũng báo lệch. Phần số thực thêm 6 kiểu (so sánh `lt` thay `mi`, bỏ kiểm NaN trước khi cắt, cận trên lệch một, `frintn` thành `frinta`, `fmin` thành `fminnm`, neg lật nhầm một bit): cả 6 bị bắt. Phần bảng và bộ nhớ khối thêm 6 kiểu (bỏ kiểm chữ ký, bỏ kiểm ô rỗng, kiểm chỉ số bảng lệch một, chép bảng luôn xuôi, chép bộ nhớ luôn xuôi, memory.init không kiểm độ dài đoạn): cả 6 bị bắt; "bỏ kiểm ô rỗng" từ bản 0.10.0 phải bỏ cả lớp chặn số ngoài khoảng hàm, vì ô rỗng trừ 1 thành số quá lớn nên lớp đó cũng bẫy. Phần externref thêm 6 kiểu (`ref.is_null` đảo, `table.set`, `table.fill`, `global.set`, `select` chỉ chép 32 bit thấp, `table.grow` không điền giá trị): cả 6 bị bắt, bản chưa làm hỏng thì không bị báo.
- SIMD (NEON): mỗi lệnh trong 184 lệnh có hàm bọc như `tests/simd.test.js` (vectơ vào ở byte 0/16/32, ra ở byte 48; số thực vô hướng đi qua bit), mọi chỉ số làn, 6 bộ chỉ số shuffle, 4 hằng. 3 hạt giống, mỗi lần thử ghi đầu vào bằng `w64`, gọi hàm bọc, đọc 16 byte kết quả bằng `r64`: 95 256 lệnh gọi. Đầu vào gồm biên từng làn (0, ±1, nhỏ nhất, lớn nhất, sát biên), byte ngẫu nhiên, b = a, b chỉ khác a ở bit dấu, nửa vectơ bằng 0 hay toàn bit 1, chỉ số swizzle ≥ 16, số bước dịch âm và ≥ độ rộng. Thêm 1 408 lệnh nạp ghi ở sát mép bộ nhớ (ea + cỡ = 65536 và lố từng byte, địa chỉ quay vòng): 650 bẫy vượt bộ nhớ, đúng chỗ như Node. Bài điều khiển (`tests/arm64/vecto-khac.lenh`): v128 qua tham số và kết quả hàm nội bộ, nhiều kết quả trộn số và vectơ, biến cục bộ mặc định 0, biến toàn cục đổi được và không đổi, `select` có kiểu, khối, if/else, br_if, br_table, vòng lặp có tham số, return từ khối lồng, call_indirect, khung 1 000 biến v128 (hơn 16 000 byte), đệ quy tới tràn ngăn xếp: 7 600 lệnh gọi, có 35 bẫy tràn ngăn xếp, 16 vượt bảng, 5 sai chữ ký, 3 ô rỗng. Bài mẫu `vi-du/tong-vecto.lenh`; một chương trình WASI có hàm nhận và trả v128 in đúng như Node.
- SIMD làn số thực (52 lệnh, cùng cách bọc): quét có hệ thống 49 mẫu f32, 47 mẫu f64, 16 số nguyên i32 (NaN yên và báo hiệu có tải, ±0, ±vô cực, số dưới chuẩn, biên đổi kiểu, số làm tròn sát nửa); lệnh hai ngôi gặp đủ mọi cặp mẫu ở một làn: 24 908 lần thử, 224 172 lệnh gọi. Thêm 3 hạt giống ngẫu nhiên (b = a, b chỉ khác bit dấu): 56 160 lệnh gọi. 10 467 làn ra NaN. Làn NaN so theo luật WebAssembly như số thực vô hướng (ARM64 cũng ra NaN; NaN vào đều chuẩn thì NaN ra chuẩn; luôn có bit yên); còn lại, và abs, neg, pmin, pmax, so sánh, đổi kiểu, phải khớp từng bit. Mỗi lệnh trong 236 lệnh SIMD đứng riêng một hàm đều dịch được.
- Cố ý làm hỏng phần SIMD 16 kiểu (phần số thực 7: `lt` không đảo toán hạng, `ge` thành `gt`, pmin chọn ngược, `fcvtzu` thành `fcvtzs`, `frintn` thành `frintm`, `sqxtn` thành `xtn` ở trunc_sat_zero, `ucvtf` thành `scvtf`; lệnh thay đều có trong bộ giả lập nên bị bắt vì kết quả lệch chứ không vì bộ giả lập dừng; còn lại 9 kiểu: `cmgt` thành `cmhi`, `sshl` thành `ushl`, `sqxtn` thành `xtn`, `uqadd` thành `add`, bỏ kiểm biên, shuffle chỉ tra vectơ đầu, any_true chỉ xét 8 byte thấp, kết quả v128 khi về chỉ chép 8 byte, `global.get` v128 chỉ chép 8 byte): cả 16 bị bắt. Ở phần số nguyên, lần chạy đầu, "any_true" và "global.get" lọt: bài so thiếu ca nửa vectơ bằng 0, và bài điều khiển gọi nhiều hàm rồi mới đọc kết quả nên hàm sau ghi đè; đã thêm ca cố định và đọc sau mỗi hàm.
- WASI (`tests/arm64/wasi-goi.lenh` gọi thẳng cả 10 hàm không thoát; `tests/arm64/wasi-chuong-trinh.lenh` là một chương trình đầy đủ): 12 dãy giả ngẫu nhiên, 2 805 lệnh gọi với con trỏ ở giữa, sát mép, đúng mép, ngoài bộ nhớ, 0xffffffff, fd lạ, đồng hồ 4, 9, 0xffffffff, 1025 iovec; ARM64 trả 0 ở 482 lệnh, 61 ở 801, 28 ở 62, 8 ở 56, khớp Node trừ 70 ca `args_get`/`environ_get` danh sách rỗng nói ở trên. 15 lần chạy cả chương trình (hai bài mẫu WASI, không đối số, đối số tiếng Việt, 60 đối số, đối số 5 000 ký tự, biến môi trường, 3 000 byte stdin nhị phân, `args_get` sát mép) so mã thoát, stdout, stderr với Node. Bảng errno so với tệp `asm-generic/errno-base.h` và `asm-generic/errno.h` của máy (131 số). Đồng hồ thật lệch `Date.now` dưới 10 giây, đồng hồ đơn điệu không lùi. Ghi vào ống đã đóng ra 64 như Node; đọc stdin đã đóng thật ra 8.
- WASI đủ 46 hàm (`tests/arm64/wasi-du.lenh` nhập cả 46 hàm, mỗi hàm một hàm bọc gọi từ ngoài): một hộp cát giống hệt dựng ba lần (thư mục lồng nhau, tệp 70 000 byte, giờ tệp đặt sẵn, liên kết mềm trỏ trong, trỏ ra ngoài, tuyệt đối, vòng, treo, trỏ thư mục, và một tệp ngoài hộp cát), chạy cùng dãy 4 662 lệnh gọi trên Node, bộ giả lập, qemu. Trong đó 658 lệnh gọi 37 hàm WASI (35 hàm mới cùng `fd_read`, `fd_write`), còn lại ghi đối số và đọc lại từng ô kết quả, tên tệp, vùng đọc được. ARM64 trả 0 ở 161 lệnh, 61 ở 254, 8 ở 101, 76 ở 31, 44 ở 31, còn lại 10 mã lỗi khác. Gồm: mở với đủ cờ và quyền, đọc ghi theo vị trí, dời, cấp chỗ, đổi cỡ, đặt giờ (cả cờ mâu thuẫn, cờ lạ ở bit cao), đổi số fd, quyền bị bớt; tạo, xoá, đổi tên, liên kết cứng và mềm, đọc liên kết; đọc thư mục từ từng cookie với vùng đệm cắt giữa mục; poll đồng hồ và fd; tín hiệu; ổ cắm trên fd sai và fd không phải ổ cắm; và quét biên: mỗi con trỏ của 35 hàm mới đặt vừa khít mép, lố 1 byte, đúng mép, 0xffffffff, quay vòng, với fd sai và fd đúng. Bộ giả lập và qemu phải giống hệt từng ô; Node phải giống trừ 59 ô đã ghi ở trên (bài thử kiểm cả giá trị ARM64 ở các ô đó). Sau khi chạy, cây thư mục (tên, loại, cỡ, đích liên kết) của ba hộp cát phải giống nhau, trừ tệp `sb/a.txt` Node tạo lại qua liên kết treo.
- Ca làm Node treo hoặc sập (mốc tuyệt đối đã qua với 4 đồng hồ, fd sai cùng fd khác, cờ giờ mâu thuẫn rồi dùng lại fd, `sock_accept` trên stdio): kiểm ARM64 theo đặc tả, bộ giả lập và qemu giống nhau. `proc_raise` với 1, 2, 6, 9, 15, 30: Node, qemu, bộ giả lập cùng chết đúng tín hiệu; 26..29 trả 52.
- Cố ý làm hỏng phần WASI mới 7 kiểu (không chặn liên kết tuyệt đối, không chặn `..`, ENOTEMPTY thành io, poll ghi loại sự kiện 0, `fd_allocate` không nới tệp, cookie đọc thư mục lệch một, đặt giờ bỏ bước stat): cả 7 bị bắt bởi chỗ lệch thật trong bài so, bản chưa làm hỏng thì không bị báo. Cố ý làm hỏng 5 kiểu (kiểm biên `b.hs` thành `b.hi`, gộp 2048 iovec, ENOENT thành io, bỏ chặn đồng hồ > 3, argv lệch một ô): cả 5 bị bắt, và bản chưa làm hỏng thì không bị báo.

Bài thử cần `clang` và `ld.lld`; thiếu thì bỏ qua và ghi lý do. Trên máy Linux ARM64 mọi tệp ELF chạy thẳng trên chip; máy khác chạy qua qemu-aarch64 nếu có, không có thì chỉ chạy trên bộ giả lập. Biến `ATX_ARM=chip|qemu|khong` ép chọn.

## Thử trên chip ARM64 thật

Ai có máy Linux ARM64 đều thử được: Raspberry Pi 3, 4, 5 (hệ điều hành 64 bit), máy chủ ARM (AWS Graviton, Ampere, Oracle Cloud), điện thoại Android qua Termux, Linux trong máy ảo trên Mac chip M, WSL2 trên Windows ARM. Cần Node 18 trở lên, `clang`, `ld.lld`, `git`. Không cần `npm install`, không tải thư viện nào.

Android (Termux), từng dòng một:

```
pkg install git nodejs clang lld
cd ~
git clone https://github.com/NhiNhi19336/neutral-assembly
cd neutral-assembly
node tools/thu-chip-that.js --nhanh
node tools/thu-chip-that.js
```

Debian, Ubuntu, Raspberry Pi OS: `sudo apt install git nodejs clang lld`, rồi ba dòng cuối như trên. Pi Zero 2 W: từng bước ở [PI-ZERO-2W.md](PI-ZERO-2W.md).

`--nhanh` chạy dưới một phút: in thông tin máy (kiến trúc, nhân, lõi CPU, tính năng, cỡ trang), dịch và chạy thẳng trên chip 7 bài (số nguyên, vòng lặp, số thực có NaN và số dưới chuẩn, bẫy chia 0 và tràn, SIMD sang NEON, hai chương trình WASI) rồi so với WebAssembly của Node. Không có `--nhanh` thì chạy thêm trọn `tests/arm64.test.js` với `ATX_ARM=chip`: mọi tệp ELF trong bộ thử (hơn 11 000 lần chạy) chạy thẳng trên chip và trong bộ giả lập, hai bên phải giống hệt từng byte, và kết quả phải khớp Node. Máy chậm có thể mất 10 đến 30 phút.

Kết quả ghi vào `bao-cao-chip-arm64.txt` ở thư mục đang đứng. Tệp không ghi tên máy, tên người dùng hay đường dẫn thư mục nhà. Gửi tệp này cho chủ repo (ví dụ mở issue trên GitHub) là đủ.

Đọc kết quả hỏng:

- `bị tín hiệu SIGILL`: chip không có lệnh đó. Không nên xảy ra, vì bộ dịch chỉ dùng lệnh ARMv8.0 (xem dưới).
- `bị tín hiệu SIGSYS`: Android chặn một lời gọi hệ thống (seccomp). Ghi lại tên bài và bản Android.
- `EACCES` khi chạy tệp ELF: thư mục không cho chạy chương trình. Tự kiểm tự chuyển sang `~/.cache` nếu `/tmp` gắn `noexec`; trên Android thì để repo trong `~` của Termux, không để trong `/sdcard`.
- `chip ARM64 và bộ giả lập khác ...`: chip thật làm khác bộ giả lập (và khác qemu). Đây là kết quả đáng gửi nhất.

Những chỗ chip thật có thể khác qemu, đã xét trước:

- Tập lệnh: mã sinh ra chỉ dùng lệnh ARMv8.0-A và NEON (NEON bắt buộc có trên Linux ARM64), không dùng LSE, CSSC hay lệnh của bản sau. Kiểm: trọn bộ thử (104 bài) qua trên qemu đặt mô hình Cortex-A53 (`QEMU_CPU=cortex-a53`, lõi ARMv8.0 của Raspberry Pi 3 và nhiều điện thoại cũ); đối chứng một lệnh LSE (ARMv8.1) trên mô hình đó thì bị SIGILL, nên cách kiểm này bắt được lệnh mới.
- Cỡ trang: `ld.lld` canh các đoạn của ELF theo 64 KiB, bộ nhớ WebAssembly nằm trong `.bss` canh 64 KiB, mã không gọi `mmap` và không giả định trang 4 KiB. Nên chạy được trên nhân trang 4 KiB, 16 KiB (Asahi Linux trên chip Apple, vài máy Android mới) và 64 KiB (một số máy chủ). Tự kiểm đọc cỡ trang của nhân và so với độ canh của tệp ELF.
- Căn lề: nạp ghi lệch địa chỉ (`ldr`, `ldr q`) được phép trên bộ nhớ thường của Linux; mã không dùng lệnh nguyên tử hay độc quyền (là loại đòi căn lề).
- Bộ đệm lệnh và W^X: tệp ELF tĩnh, mã có sẵn trong tệp, không sinh hay sửa mã lúc chạy (không JIT), nên không cần xả bộ đệm lệnh và không cần trang vừa ghi vừa chạy.
- FPCR: Linux và Android để mặc định làm tròn gần nhất chẵn, tắt xả số dưới chuẩn, tắt NaN mặc định; chương trình không đổi FPCR. Bài so với Node xét NaN theo đặc tả, còn bài so chip với bộ giả lập đòi giống từng bit, nên nếu chip ra NaN khác qemu thì thấy ngay.
- Android: (1) seccomp chỉ cho ứng dụng dùng một danh sách lời gọi hệ thống; các lời gọi bộ dịch dùng (`read`, `write`, `openat`, `renameat2`, `getrandom`, `ppoll`, `clock_gettime`...) đều là loại thư viện C của Android dùng, nhưng chưa thử trên máy thật, nhất là Android 8 và 9. (2) Bộ nhớ chung `/sdcard` không cho chạy chương trình. (3) Termux bản Google Play có thể bị Android chặn chạy tệp tự dịch trong thư mục của ứng dụng; bản F-Droid hay GitHub thì không. (4) Node trên Termux báo hệ là `android`; tự kiểm và bài thử đều nhận.
- Bộ nhớ: mô-đun khai trần bộ nhớ lớn (tới 65 536 trang, 4 GiB) thì `.bss` lớn tương ứng, máy ít RAM có thể không nạp được tệp ELF. Không khai trần thì 256 trang (16 MiB).
- macOS trên chip Apple M không chạy được ELF của Linux. Dùng Linux trong máy ảo (UTM, Lima, Docker Desktop, OrbStack): lệnh trong máy ảo chạy thẳng trên chip M.

Máy chủ ARM64 của GitHub: `.github/workflows/arm64-chip.yml` chạy mỗi lần đẩy lên `main` (và mỗi yêu cầu kéo) trên `ubuntu-24.04-arm`, miễn phí cho repo công khai: các bài thử không cần ARM64, rồi `tools/thu-chip-that.js`. Không dùng action của bên thứ ba, không đọc secret, chỉ có quyền đọc repo. Kết quả ở tab Actions.

Kết quả đã có (ghi bằng chữ, không kèm ảnh):

| Ngày | Máy | Kết quả |
|---|---|---|
| 15/12/2026 | Máy chủ ARM64 của GitHub (`ubuntu-24.04-arm`), lõi Arm Neoverse N2 (mã 0xd49), 4 lõi, Linux 7.0 aarch64, trang 4 KiB, commit `95ef541` | 61/61 bài không cần ARM64; 7/7 bài nhanh; `tests/arm64.test.js` 42 qua, 0 hỏng, 1 bỏ qua (bài đối chiếu C cần máy x86-64); 11 942 lần chạy tệp ELF thẳng trên chip, giống hệt bộ giả lập và khớp Node. [Lần chạy](https://github.com/NhiNhi19336/neutral-assembly/actions/runs/49595833594) |

Mới một loại chip, trên máy chủ. Điện thoại Android (Termux), Raspberry Pi, nhân trang 16 KiB hay 64 KiB chưa có kết quả; ai chạy thì gửi `bao-cao-chip-arm64.txt` để ghi thêm vào bảng.

Trên máy x86-64 không có chip ARM: `QEMU_CPU=cortex-a53 npm test` chạy mọi tệp ELF qua qemu với lõi ARMv8.0. Máy đã đăng ký qemu-aarch64 qua `binfmt_misc` (cờ `PF`) thì `ATX_ARM=chip node tools/thu-chip-that.js` chạy được chính tệp tự kiểm, để thử tệp này; đó vẫn là qemu, không phải chip thật.

## Chưa có

- Kết quả trên nhiều loại chip ARM64. Mới chạy trên một loại (Arm Neoverse N2, máy chủ của GitHub, mục trên); chưa có điện thoại Android, Raspberry Pi (Cortex-A53, A72, A76), chip Apple qua máy ảo, nhân trang 16 KiB hay 64 KiB.
- Hàm nhập ngoài 46 hàm WASI preview1; nhập bảng, biến toàn cục externref từ môi trường.
- Ổ cắm thật: bốn hàm `sock_*` mới chạy tới mức trả lỗi (fd sai, fd không phải ổ cắm, stdio là socketpair); `accept4`, `recvmsg`, `sendmsg` trên ổ cắm đang nghe hay đang nối chưa chạy, vì WASI preview1 không có cách mở ổ cắm và Node cũng không đưa vào được.
- WASI trên ARM64 mới so với Node; chưa so với Wasmtime hay WAMR.
- Bảng không khai tối đa chỉ lớn tới 65536 ô (V8 cho tới 10 triệu).
- Số thực mới chạy trên một loại chip thật (Neoverse N2), ra giống từng bit bộ giả lập, kể cả NaN và số dưới chuẩn. Chip và hệ khác có thể đặt FPCR khác (xả số dưới chuẩn, NaN mặc định); Linux mặc định để tắt cả hai.
- Tối ưu: mỗi giá trị đi qua bộ nhớ khung, chưa giữ trong thanh ghi.
- Ngắt vòng lặp vô tận: chương trình không tự dừng, chỉ bộ giả lập có giới hạn số bước.
