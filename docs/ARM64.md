# Dịch @_x thẳng ra ARM64

`src/arm64.js` dịch một mô-đun (bản `.wasm` do `.lenh` ghép ra) thành hợp ngữ AArch64 dạng chữ. LLVM (`clang --target=aarch64-linux-gnu`, `ld.lld`) ghép thành tệp ELF tĩnh chạy trên Linux ARM64. Có số nguyên (i32, i64), số thực (f32, f64), bảng hàm (funcref), bộ nhớ khối, và 11 hàm WASI preview1 dịch thành lời gọi hệ thống Linux.

```
node lenh.js arm64 vi-du/fibonacci.lenh -o fib.s --elf fib     # ra hợp ngữ, và ELF nếu có clang + ld.lld
node lenh.js chay-arm64 vi-du/giai-thua.lenh giai_thua 20       # dịch, ghép, chạy trong bộ giả lập
node lenh.js chay-arm64 vi-du/so-thuc.lenh canh_huyen 3 4        # tham số số thực viết thập phân
node lenh.js wasi-arm64 vi-du/doi-so-wasi.lenh mot hai           # chương trình WASI, chạy trong bộ giả lập
node lenh.js arm64 vi-du/xin-chao-wasi.lenh --elf xc && qemu-aarch64-static xc   # Xin chào, @_x!
```

## Phạm vi

201 mã: trọn 172 lệnh của WebAssembly 1.0 và cả 29 lệnh thêm ở 2.0, tức mọi lệnh trừ SIMD. Kiểu tham chiếu chỉ có funcref (externref chưa có). Cụ thể:

- điều khiển: `@0` `@1` `@2` `@3` `@4` `@5` `@11` `@12` `@13` `@14` `@15` `@16` `@17` (call_indirect)
- ngăn xếp, biến: `@26` `@27` `@28` `@32`–`@36`
- bộ nhớ: 14 lệnh nạp `@40`–`@53`, 9 lệnh ghi `@54`–`@62`, `@63` `@64`
- hằng: `@65`–`@68`
- số nguyên: so sánh `@69`–`@90`, `@103`–`@138` (cộng trừ nhân chia, dư, bit, dịch, xoay, đếm bit)
- số thực: so sánh `@91`–`@102`, phép tính `@139`–`@166` (abs, neg, ceil, floor, trunc, nearest, sqrt, cộng trừ nhân chia, min, max, copysign)
- đổi kiểu: `@167`–`@191` (cắt có bẫy, đổi số nguyên sang số thực, demote, promote, reinterpret), mở rộng dấu của 2.0 `@192`–`@196`, cắt bão hòa `@252:0`–`@252:7`
- bảng và tham chiếu: `@37` table.get, `@38` table.set, `@208` ref.null, `@209` ref.is_null, `@210` ref.func, `@252:12`–`@252:17` (table.init, elem.drop, table.copy, table.grow, table.size, table.fill); nhiều bảng; cả 8 dạng đoạn phần tử
- bộ nhớ khối: `@252:8`–`@252:11` (memory.init, data.drop, memory.copy, memory.fill); đoạn dữ liệu bị động
- biến cục bộ, biến toàn cục, kết quả khối, `select` có kiểu: bốn kiểu số và funcref

Mô-đun có v128, externref, lệnh có tiền tố 253, hàm nhập ngoài 11 hàm WASI ở dưới, hay nhập bảng, bộ nhớ, biến toàn cục thì bộ dịch báo lỗi rõ, không sinh mã. Mô-đun không qua `WebAssembly.validate` cũng bị từ chối trước khi dịch.

## Cách dịch

Dịch một lượt theo khuôn, giống hướng của V8 Liftoff và wasm3: mỗi lệnh @ sinh một đoạn lệnh ARM64 cố định.

- Mỗi biến cục bộ và mỗi ô ngăn xếp WebAssembly là một ô 8 byte trong khung hàm, độ lệch biết trước lúc dịch: biến i ở `[sp, #8*i]`, ô ngăn xếp k ở `[sp, #8*(số biến + k)]`.
- Giá trị i32 luôn cất ở dạng nới không dấu (32 bit cao bằng 0). Lệnh ARM64 ghi vào thanh ghi `w` tự xoá 32 bit cao nên giữ được điều này.
- Thanh ghi cố định: `x28` gốc bộ nhớ, `x27` cỡ bộ nhớ (byte), `x26` gốc biến toàn cục, `x25` giới hạn ngăn xếp.
- Gọi hàm: `x0` trỏ tới ô tham số đầu trong khung bên gọi; bên được gọi chép tham số vào biến, khi về ghi kết quả đè lên chính chỗ đó. Nhờ vậy nhiều kết quả không cần cách riêng.
- Kiểm biên bộ nhớ: địa chỉ i32 (nới không dấu) cộng độ lệch tính bằng 64 bit nên không quay vòng; bẫy khi `địa chỉ + độ lệch + cỡ > cỡ bộ nhớ`.
- Số thực: ô khung giữ nguyên bit (f32 nới bằng 0 lên 8 byte). Phép tính nạp vào thanh ghi `s`/`d`, tính, ghi lại bằng `str d` (ghi thanh ghi `s` xoá phần trên). Nạp ghi bộ nhớ, `reinterpret`, `select`, biến cục bộ chỉ chép bit nên NaN báo hiệu đi qua nguyên vẹn.
- Bảng: mỗi ô 8 byte, 0 là rỗng, hàm f là f + 1. Bảng nằm trong vùng nhớ tĩnh, sức chứa = tối đa đã khai, không khai thì 65536 ô; `table.grow` quá sức chứa trả -1 (đặc tả cho phép lớn lên thất bại; V8 cho bảng không khai tối đa lớn tới 10 triệu ô, nên chỗ này có thể khác Node). Bảng cần sẵn quá 65536 ô thì từ chối khi dịch.
- call_indirect: kiểm theo thứ tự chỉ số < cỡ bảng (không thì bẫy 107), ô khác rỗng (108), chữ ký của hàm trong ô bằng chữ ký cần gọi (109), rồi `blr`. Chữ ký so theo cấu trúc: hai kiểu cùng tham số và kết quả được đổi về cùng một số lúc dịch, nên khác chỉ số kiểu vẫn gọi được, như WebAssembly.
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

Chế độ gọi (mặc định khi không phải chương trình WASI): chương trình đọc lệnh gọi từ stdin, số 64 bit byte thấp trước: số hàm, rồi các tham số. Gọi xong ghi ra stdout số kết quả, rồi từng kết quả (8 byte mỗi cái). Hết stdin thì thoát 0; số hàm sai thoát 99; stdin bị cắt giữa chừng thoát 98.

Chế độ WASI (tự chọn khi mô-đun có hàm nhập và xuất `_start` kiểu `() -> ()`; `lenh.js` ép được bằng `wasi-arm64` hay `chay-arm64`): chạy khởi động, gọi `_start`, rồi thoát 0, như Node. Đối số và biến môi trường lấy từ ngăn xếp ban đầu Linux đặt cho tiến trình.

## WASI

11 hàm của `wasi_snapshot_preview1`, mỗi hàm là một đoạn mã nhỏ cùng cách gọi với hàm thường, gọi thẳng lời gọi hệ thống Linux aarch64 (`svc #0`), không qua thư viện C:

| Hàm WASI | Làm gì | Lời gọi Linux |
|---|---|---|
| `args_sizes_get`, `args_get` | đếm và chép đối số từ ngăn xếp ban đầu | không |
| `environ_sizes_get`, `environ_get` | đếm và chép biến môi trường | không |
| `fd_write`, `fd_read` | chỉ fd 0, 1, 2 | `writev` 66, `readv` 65 |
| `clock_time_get`, `clock_res_get` | đồng hồ 0–3 (thật, đơn điệu, CPU tiến trình, CPU luồng), cùng số với Linux | `clock_gettime` 113, `clock_getres` 114 |
| `random_get` | lặp tới khi đủ, gặp EINTR thì gọi lại | `getrandom` 278 |
| `sched_yield` | | 124 |
| `proc_exit` | | `exit_group` 94 |

- Biên: mọi con trỏ và vùng ghi đều kiểm `địa chỉ < cỡ bộ nhớ` và `địa chỉ + độ dài ≤ cỡ bộ nhớ` (tính 64 bit, không quay vòng), kể cả khi độ dài 0, theo đúng cách Node làm; sai thì trả 61 (overflow), không bẫy. Kiểm hết biên rồi mới làm, nên lỗi không để lại gì ghi dở.
- `fd_write`, `fd_read`: iovec của WebAssembly (2 số 32 bit) được đổi sang iovec Linux (2 số 64 bit, địa chỉ thật) trong vùng đệm tĩnh, mỗi lần tối đa 1024 cái (IOV_MAX của Linux); nhiều hơn thì gọi nhiều lần, dừng khi Linux chép thiếu. fd khác 0–2 trả 8 (badf).
- Mã lỗi Linux (âm) đổi sang errno WASI qua bảng 128 ô sinh từ tên lỗi (`EBADF` → `badf` → 8...); số không có trong bảng thành 29 (io).
- Lúc khởi động, chế độ WASI bỏ qua tín hiệu SIGPIPE (`rt_sigaction` 134), như Node: ghi vào ống đã đóng trả 64 (pipe) thay vì bị giết.
- Hàm WASI khác (`fd_close`, `path_open`, ổ cắm...) chưa có: bộ dịch từ chối và ghi tên hàm.

Khác Node, đã biết:

- `args_get`, `environ_get` khi danh sách rỗng: Node trả 28 (inval) với mọi con trỏ trong bộ nhớ (thấy được khi chạy thử, chưa rõ nguyên do; đặc tả không đòi lỗi ở đây). ARM64 trả 0 vì không có gì để chép. Con trỏ ngoài bộ nhớ thì cả hai trả 61.
- `clock_res_get` đồng hồ 3 (CPU luồng): Linux trả 1 ns, Node trả một số lớn thay đổi mỗi lần chạy. Đồng hồ 0–2 trả giống Node.

## Chạy và kiểm

Máy dựng là x86-64, không có máy ARM64. Mã ARM64 chạy bằng hai đường độc lập:

- `qemu-aarch64` 8.2.2 (gói `qemu-user-static` của Ubuntu): máy ảo ARM64 dùng rộng rãi, chạy tệp ELF Linux ARM64 trên máy x86-64.
- `tools/gia-lap-arm64.js`: bộ giả lập AArch64 tự viết theo mã giả trong sách kiến trúc Arm, số nguyên, số thực vô hướng (s, d), nạp ghi, rẽ nhánh, 11 lời gọi hệ thống (read, write, readv, writev, exit, exit_group, clock_gettime, clock_getres, sched_yield, rt_sigaction, getrandom), và ngăn xếp ban đầu có đối số, biến môi trường như Linux. Gặp lệnh chưa có thì dừng và báo mã lệnh. Dùng được khi máy không có qemu.

Khi máy có qemu, bài thử chạy mỗi tệp ELF trên cả hai và đòi stdout, stderr, mã thoát giống hệt nhau (5 777 lần chạy, kể cả các bản cố ý làm hỏng).

Bộ giả lập tự viết thì có thể sai cùng kiểu với bộ dịch, nên nó còn được kiểm riêng (`tests/arm64.test.js`):

1. Chương trình C `tests/arm64/doi-chieu.c` (phép số nguyên, dịch, chia, đếm bit, so sánh, nhân 128 bit trên 29 giá trị biên) dịch bằng clang cho ARM64 ở -O0 và -O2, chạy trong bộ giả lập và trên qemu, phải in giống hệt bản dịch cho x86-64 chạy thật: 40 368 dòng. Đã thử thêm -O1 và -Os, cũng khớp trên cả hai.
2. 18 tính chất ghi trong sách Arm: chia cho 0 ra 0, `INT_MIN / -1`, số bước dịch lấy theo mô-đun, ghi thanh ghi `w` xoá 32 bit cao, cờ tràn, nhân lấy nửa cao.
3. Số thực: `tests/arm64/quet-so-thuc.js` sinh chương trình chạy mọi lệnh số thực bộ dịch dùng (và vài lệnh bài đột biến dùng) trên 51 mẫu bit f32, 52 mẫu f64 (NaN yên, NaN báo hiệu có tải, ±0, ±vô cực, số dưới chuẩn, các biên đổi kiểu, số ngẫu nhiên) và 32 số nguyên chọn để lộ lỗi làm tròn hai lần; in kết quả theo bit và cờ NZCV. Qemu và bộ giả lập phải in giống hệt: 53 509 ô 8 byte.

Sau đó bộ dịch được so với Node: cùng mô-đun chạy bằng WebAssembly trên Node và bằng ARM64 (qemu và bộ giả lập), so từng kết quả và từng bẫy:

- 66 lệnh số nguyên với giá trị biên: 23 469 lệnh gọi
- 19 lệnh nạp ghi ở giữa, sát mép, lệch 1 byte, địa chỉ 0xffffffff: 460 lệnh gọi; độ lệch 4 294 967 295 không quay vòng; memory.grow trong và quá trần
- rẽ nhánh, br_table (cả chỉ số vượt bảng), if/else, vòng lặp, đệ quy sâu, nhiều kết quả, biến toàn cục, unreachable, tràn ngăn xếp
- 66 lệnh số thực, mỗi lệnh bọc trong hàm nhận và trả bit để không mất tải NaN: 70 829 lệnh gọi, trong đó 7 126 kết quả NaN, 48 bẫy NaN, 136 bẫy ngoài khoảng. Kết quả NaN so theo đặc tả (ARM64 cũng ra NaN; NaN vào đều chuẩn thì NaN ra chuẩn; không thì có bit yên); còn lại và abs, neg, copysign phải khớp từng bit
- bảng hàm (`tests/arm64/bang-ham-khac.lenh`: 3 bảng, 6 hàm 5 chữ ký, cả 8 dạng đoạn phần tử): 30 dãy, mỗi dãy 80 lệnh gọi chọn giả ngẫu nhiên nối tiếp trên một phiên bản để trạng thái bảng dồn lại, chỉ số gồm 0–9, 0x80000000, 0xffffffff: 2 400 lệnh gọi, trong đó 884 chạy xong, 1 285 bẫy vượt bảng, 158 sai chữ ký, 73 ô rỗng. Thêm bài riêng: đúng loại bẫy, chép bảng chồng lấn hai chiều rồi gọi thử từng ô, nới tới trần khai báo, nới tới đúng 65536 ô rồi thêm 1, hai kiểu cùng chữ ký khác chỉ số (mô-đun viết tay)
- bộ nhớ khối (`tests/arm64/bo-nho-khoi-khac.lenh`): 34 lệnh gọi chọn tay (chồng lấn hai chiều, sát mép, n = 0 ở mép, đoạn đã bỏ, đoạn rỗng) và 25 dãy giả ngẫu nhiên: 1 534 lệnh gọi, 479 bẫy vượt bộ nhớ
- hằng NaN báo hiệu, nạp ghi f32/f64 ở sát mép, `select` có kiểu, khối trả f32, biến toàn cục và cục bộ số thực: giữ nguyên từng bit
- 12 bài mẫu trong `vi-du/` (thêm `goi-gian-tiep.lenh`, `bang-ham.lenh`, `bo-nho-khoi.lenh`)
- Cố ý làm hỏng mã sinh ra 7 kiểu (dịch phải có dấu thành không dấu, so sánh có dấu thành không dấu, bỏ kiểm tràn, bỏ kiểm chia 0, mở rộng dấu sai, rotl thành rotr, kiểm biên lệch 1 byte): lần nào bài so cũng báo lệch. Phần số thực thêm 6 kiểu (so sánh `lt` thay `mi`, bỏ kiểm NaN trước khi cắt, cận trên lệch một, `frintn` thành `frinta`, `fmin` thành `fminnm`, neg lật nhầm một bit): cả 6 bị bắt. Phần bảng và bộ nhớ khối thêm 6 kiểu (bỏ kiểm chữ ký, bỏ kiểm ô rỗng, kiểm chỉ số bảng lệch một, chép bảng luôn xuôi, chép bộ nhớ luôn xuôi, memory.init không kiểm độ dài đoạn): cả 6 bị bắt; riêng "bỏ kiểm ô rỗng" làm chương trình nhảy tới địa chỉ 0 và dừng, bài thử tính là bắt được.
- WASI (`tests/arm64/wasi-goi.lenh` gọi thẳng cả 10 hàm không thoát; `tests/arm64/wasi-chuong-trinh.lenh` là một chương trình đầy đủ): 12 dãy giả ngẫu nhiên, 2 805 lệnh gọi với con trỏ ở giữa, sát mép, đúng mép, ngoài bộ nhớ, 0xffffffff, fd lạ, đồng hồ 4, 9, 0xffffffff, 1025 iovec; ARM64 trả 0 ở 482 lệnh, 61 ở 801, 28 ở 62, 8 ở 56, khớp Node trừ 70 ca `args_get`/`environ_get` danh sách rỗng nói ở trên. 15 lần chạy cả chương trình (hai bài mẫu WASI, không đối số, đối số tiếng Việt, 60 đối số, đối số 5 000 ký tự, biến môi trường, 3 000 byte stdin nhị phân, `args_get` sát mép) so mã thoát, stdout, stderr với Node. Bảng errno so với tệp `asm-generic/errno-base.h` của máy. Đồng hồ thật lệch `Date.now` dưới 10 giây, đồng hồ đơn điệu không lùi. Ghi vào ống đã đóng ra 64 như Node; đọc stdin đã đóng thật ra 8. Cố ý làm hỏng 5 kiểu (kiểm biên `b.hs` thành `b.hi`, gộp 2048 iovec, EBADF thành io, bỏ chặn đồng hồ > 3, argv lệch một ô): cả 5 bị bắt, và bản chưa làm hỏng thì không bị báo.

Bài thử cần `clang` và `ld.lld`; thiếu thì bỏ qua và ghi lý do. Không có qemu thì chỉ chạy trên bộ giả lập.

## Chưa có

- Chạy trên chip ARM64 thật (điện thoại, Raspberry Pi, máy chủ ARM). qemu và bộ giả lập đều là phần mềm mô phỏng chạy trên x86-64.
- externref, SIMD sang NEON; hàm nhập ngoài 11 hàm WASI; 35 hàm WASI còn lại (tệp, thư mục, ổ cắm, `poll_oneoff`...).
- WASI trên ARM64 mới so với Node; chưa so với Wasmtime hay WAMR.
- Bảng không khai tối đa chỉ lớn tới 65536 ô (V8 cho tới 10 triệu).
- Số thực chưa chạy trên chip ARM thật: chip thật có thể đặt FPCR khác (xả số dưới chuẩn, NaN mặc định); Linux mặc định để tắt cả hai, qemu cũng vậy.
- Tối ưu: mỗi giá trị đi qua bộ nhớ khung, chưa giữ trong thanh ghi.
- Ngắt vòng lặp vô tận: chương trình không tự dừng, chỉ bộ giả lập có giới hạn số bước.
