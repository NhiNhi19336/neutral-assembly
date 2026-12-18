# WASI trong @_x

WASI preview1 là giao diện hệ thống chuẩn của WebAssembly: in ra màn hình, đọc bàn phím, đối số dòng lệnh, biến môi trường, giờ, số ngẫu nhiên, tệp, thoát chương trình. Một tệp `.wasm` dùng WASI chạy được trên mọi máy ảo có WASI mà không cần sửa.

Lõi `@_x` không thêm gì mới cho WASI. Hàm WASI chỉ là hàm nhập (`@0:3`) từ mô-đun có tên `wasi_snapshot_preview1`; tên hàm (`fd_write`, `proc_exit`…) là chuỗi nhập do đặc tả quy định, không phải từ khóa của `@_x`. Mọi lệnh vẫn là `@` số khớp 1-1 với byte máy.

## Ví dụ

`vi-du/xin-chao-wasi.lenh`:

```
@0:3 viet wasi_snapshot_preview1 fd_write 127 127 127 127 : 127
@0:3 thoat wasi_snapshot_preview1 proc_exit 127 :
@0:5 1
@0:7 2 0 memory
@0:11 16 "Xin chào, @_x!\n"
@0:11 0 16 0 0 0 16 0 0 0
@0:1 _start
@65 1 @65 0 @65 1 @65 8 @16 viet
@4 64 @65 1 @16 thoat @11
@11
```

```
node lenh.js wasi vi-du/xin-chao-wasi.lenh                     # Xin chào, @_x!
node lenh.js wasi vi-du/doi-so-wasi.lenh mot "hai ba"          # in từng đối số, mã thoát 3
node lenh.js ghep vi-du/xin-chao-wasi.lenh -o xin-chao.wasm    # tệp dùng được với máy ảo WASI khác
```

Trang demo chạy hai bài này bằng một WASI nhỏ viết sẵn trong `src/wasi.js` (không có tệp); ô "Số" thành đối số dòng lệnh.

## Quy tắc

- Tên mô-đun đúng `wasi_snapshot_preview1`. Bộ ghép kiểm tên trường và chữ ký theo bảng dưới; sai tên hay sai kiểu là lỗi lúc ghép. Kiểm ở đây vì máy ảo JS nhận hàm nhập sai chữ ký mà không báo, lỗi chỉ lộ ra lúc chạy.
- Phải xuất bộ nhớ tên `memory` (`@0:5 1` và `@0:7 2 0 memory`). Máy chủ WASI đọc ghi chuỗi, iovec, kết quả qua bộ nhớ này. Node và Bun từ chối chạy nếu thiếu (đã thử), nên bộ ghép báo lỗi.
- Chương trình bắt đầu ở hàm xuất `_start`, không tham số, không kết quả.
- Mọi hàm trả về `i32` là mã lỗi errno, 0 là thành công. Riêng `proc_exit` không trả về.
- Kết quả thật được ghi vào bộ nhớ qua con trỏ ở cuối danh sách tham số (cột "ra" trong bảng).
- Số nguyên trong bộ nhớ là byte thấp trước (little-endian).

## Cách hạ kiểu (từ witx xuống WebAssembly lõi)

Đặc tả viết chữ ký bằng witx. Quy tắc hạ: số nguyên tới 32 bit, con trỏ, số fd thành `i32` (127); số 64 bit và cờ quyền 64 bit thành `i64` (126); chuỗi và danh sách thành hai `i32` (con trỏ, độ dài); `(expected T (error $errno))` thành kết quả `i32` errno, còn T thành một con trỏ ra thêm ở cuối (bộ đôi thì hai con trỏ).

Bảng không gõ tay. `tools/doi-chieu-wasi.js` đọc tệp witx của nhánh `wasi-0.1` trong repo WebAssembly/WASI (thư mục `preview1/witx`, commit fae981b), tự hạ theo quy tắc trên rồi so với `src/wasi.js`. Bảng được đối chiếu thêm với hai nguồn độc lập: khai báo C trong wasi-libc (`__wasilibc_real.c`, khớp 45 hàm; wasi-libc không khai báo `proc_raise`) và danh sách hàm mà `node:wasi` cung cấp (đúng 46 tên).

## 46 hàm

Sinh bằng `node tools/doi-chieu-wasi.js <thư-mục-witx> --bang`. Cột thứ hai chép thẳng vào dòng `@0:3` sau tên trường.

| Hàm | Dòng `@0:3` (chữ ký) | Tham số theo thứ tự |
|---|---|---|
| `args_get` | `127 127 : 127` | argv i32, argv_buf i32 |
| `args_sizes_get` | `127 127 : 127` | ra1 i32, ra2 i32 |
| `environ_get` | `127 127 : 127` | environ i32, environ_buf i32 |
| `environ_sizes_get` | `127 127 : 127` | ra1 i32, ra2 i32 |
| `clock_res_get` | `127 127 : 127` | id i32, ra i32 |
| `clock_time_get` | `127 126 127 : 127` | id i32, precision i64, ra i32 |
| `fd_advise` | `127 126 126 127 : 127` | fd i32, offset i64, len i64, advice i32 |
| `fd_allocate` | `127 126 126 : 127` | fd i32, offset i64, len i64 |
| `fd_close` | `127 : 127` | fd i32 |
| `fd_datasync` | `127 : 127` | fd i32 |
| `fd_fdstat_get` | `127 127 : 127` | fd i32, ra i32 |
| `fd_fdstat_set_flags` | `127 127 : 127` | fd i32, flags i32 |
| `fd_fdstat_set_rights` | `127 126 126 : 127` | fd i32, fs_rights_base i64, fs_rights_inheriting i64 |
| `fd_filestat_get` | `127 127 : 127` | fd i32, ra i32 |
| `fd_filestat_set_size` | `127 126 : 127` | fd i32, size i64 |
| `fd_filestat_set_times` | `127 126 126 127 : 127` | fd i32, atim i64, mtim i64, fst_flags i32 |
| `fd_pread` | `127 127 127 126 127 : 127` | fd i32, iovs_ptr i32, iovs_len i32, offset i64, ra i32 |
| `fd_prestat_get` | `127 127 : 127` | fd i32, ra i32 |
| `fd_prestat_dir_name` | `127 127 127 : 127` | fd i32, path i32, path_len i32 |
| `fd_pwrite` | `127 127 127 126 127 : 127` | fd i32, iovs_ptr i32, iovs_len i32, offset i64, ra i32 |
| `fd_read` | `127 127 127 127 : 127` | fd i32, iovs_ptr i32, iovs_len i32, ra i32 |
| `fd_readdir` | `127 127 127 126 127 : 127` | fd i32, buf i32, buf_len i32, cookie i64, ra i32 |
| `fd_renumber` | `127 127 : 127` | fd i32, to i32 |
| `fd_seek` | `127 126 127 127 : 127` | fd i32, offset i64, whence i32, ra i32 |
| `fd_sync` | `127 : 127` | fd i32 |
| `fd_tell` | `127 127 : 127` | fd i32, ra i32 |
| `fd_write` | `127 127 127 127 : 127` | fd i32, iovs_ptr i32, iovs_len i32, ra i32 |
| `path_create_directory` | `127 127 127 : 127` | fd i32, path_ptr i32, path_len i32 |
| `path_filestat_get` | `127 127 127 127 127 : 127` | fd i32, flags i32, path_ptr i32, path_len i32, ra i32 |
| `path_filestat_set_times` | `127 127 127 127 126 126 127 : 127` | fd i32, flags i32, path_ptr i32, path_len i32, atim i64, mtim i64, fst_flags i32 |
| `path_link` | `127 127 127 127 127 127 127 : 127` | old_fd i32, old_flags i32, old_path_ptr i32, old_path_len i32, new_fd i32, new_path_ptr i32, new_path_len i32 |
| `path_open` | `127 127 127 127 127 126 126 127 127 : 127` | fd i32, dirflags i32, path_ptr i32, path_len i32, oflags i32, fs_rights_base i64, fs_rights_inheriting i64, fdflags i32, ra i32 |
| `path_readlink` | `127 127 127 127 127 127 : 127` | fd i32, path_ptr i32, path_len i32, buf i32, buf_len i32, ra i32 |
| `path_remove_directory` | `127 127 127 : 127` | fd i32, path_ptr i32, path_len i32 |
| `path_rename` | `127 127 127 127 127 127 : 127` | fd i32, old_path_ptr i32, old_path_len i32, new_fd i32, new_path_ptr i32, new_path_len i32 |
| `path_symlink` | `127 127 127 127 127 : 127` | old_path_ptr i32, old_path_len i32, fd i32, new_path_ptr i32, new_path_len i32 |
| `path_unlink_file` | `127 127 127 : 127` | fd i32, path_ptr i32, path_len i32 |
| `poll_oneoff` | `127 127 127 127 : 127` | in i32, out i32, nsubscriptions i32, ra i32 |
| `proc_exit` | `127 : ` | rval i32 |
| `proc_raise` | `127 : 127` | sig i32 |
| `sched_yield` | ` : 127` | (không) |
| `random_get` | `127 127 : 127` | buf i32, buf_len i32 |
| `sock_accept` | `127 127 127 : 127` | fd i32, flags i32, ra i32 |
| `sock_recv` | `127 127 127 127 127 127 : 127` | fd i32, ri_data_ptr i32, ri_data_len i32, ri_flags i32, ra1 i32, ra2 i32 |
| `sock_send` | `127 127 127 127 127 : 127` | fd i32, si_data_ptr i32, si_data_len i32, si_flags i32, ra i32 |
| `sock_shutdown` | `127 127 : 127` | fd i32, how i32 |

## Cấu trúc trong bộ nhớ

| Cấu trúc | Cỡ (byte) | Trường @ độ lệch |
|---|---|---|
| iovec, ciovec | 8 | buf@0, buf_len@4 |
| fdstat | 24 | filetype@0, flags@2, rights_base@8, rights_inheriting@16 |
| filestat | 64 | dev@0, ino@8, filetype@16, nlink@24, size@32, atim@40, mtim@48, ctim@56 |
| prestat | 8 | tag@0 (0 = thư mục), độ dài tên@4 |
| event | 32 | userdata@0, error@8, type@10, fd_readwrite@16 |
| subscription | 48 | userdata@0, u@8 (loại@8, với đồng hồ: id@16, timeout@24, precision@32, flags@40) |
| dirent | 24, tên đi liền sau | d_next@0, d_ino@8, d_namlen@16, d_type@20 |

Cỡ và độ lệch cũng do `tools/doi-chieu-wasi.js --cau-truc` tính từ witx.

## Mã lỗi errno

77 mã, theo thứ tự trong đặc tả (số là giá trị):

0 success, 1 2big, 2 acces, 3 addrinuse, 4 addrnotavail, 5 afnosupport, 6 again, 7 already, 8 badf, 9 badmsg, 10 busy, 11 canceled, 12 child, 13 connaborted, 14 connrefused, 15 connreset, 16 deadlk, 17 destaddrreq, 18 dom, 19 dquot, 20 exist, 21 fault, 22 fbig, 23 hostunreach, 24 idrm, 25 ilseq, 26 inprogress, 27 intr, 28 inval, 29 io, 30 isconn, 31 isdir, 32 loop, 33 mfile, 34 mlink, 35 msgsize, 36 multihop, 37 nametoolong, 38 netdown, 39 netreset, 40 netunreach, 41 nfile, 42 nobufs, 43 nodev, 44 noent, 45 noexec, 46 nolck, 47 nolink, 48 nomem, 49 nomsg, 50 noprotoopt, 51 nospc, 52 nosys, 53 notconn, 54 notdir, 55 notempty, 56 notrecoverable, 57 notsock, 58 notsup, 59 notty, 60 nxio, 61 overflow, 62 ownerdead, 63 perm, 64 pipe, 65 proto, 66 protonosupport, 67 prototype, 68 range, 69 rofs, 70 spipe, 71 srch, 72 stale, 73 timedout, 74 txtbsy, 75 xdev, 76 notcapable

## Đã chạy thật những gì

`tests/wasi.test.js` ghép một mô-đun `@_x` nhập đủ 46 hàm, mỗi hàm có hàm bọc để gọi từ JS, rồi chạy trên `node:wasi` (Node 22) và so với tệp, giờ, đối số thật ở máy chủ.

- 41 hàm được gọi với đối số thật và kiểm kết quả: `args_get`, `args_sizes_get`, `environ_get`, `environ_sizes_get`, `clock_res_get`, `clock_time_get`, `random_get`, `sched_yield`, `poll_oneoff`, `proc_exit`, `fd_write`, `fd_read`, `fd_pwrite`, `fd_pread`, `fd_seek`, `fd_tell`, `fd_close`, `fd_sync`, `fd_datasync`, `fd_advise`, `fd_allocate`, `fd_filestat_get`, `fd_filestat_set_size`, `fd_filestat_set_times`, `fd_fdstat_get`, `fd_fdstat_set_flags`, `fd_fdstat_set_rights`, `fd_renumber`, `fd_prestat_get`, `fd_prestat_dir_name`, `fd_readdir`, `path_open`, `path_filestat_get`, `path_filestat_set_times`, `path_create_directory`, `path_remove_directory`, `path_unlink_file`, `path_rename`, `path_symlink`, `path_readlink`, `path_link`.
- 5 hàm chỉ gọi được tới mức trả errno: `proc_raise` (Node trả `nosys`), `sock_accept`, `sock_recv`, `sock_send`, `sock_shutdown` (cần ổ cắm mở sẵn, `node:wasi` không có cách đưa vào).
- Cả 46 hàm được gọi với đối số rác: hàm nào cũng trả errno hợp lệ, không làm hỏng máy ảo.
- Hai bài mẫu chạy trên `node:wasi` và trên WASI nhỏ của `src/wasi.js`, kết quả và mã thoát giống nhau. `tools/chay-cheo-wasi.js` chạy lại chúng trên Bun (JavaScriptCore, máy ảo khác V8): kết quả giống Node từng byte.

Điều tìm được khi thử: `fd_fdstat_get` của Node 22 trả cờ mở tệp của Linux thay cho cờ `fdflags` của WASI (mở không cờ vẫn ra 32770). Bài thử kiểm cờ append bằng hành vi ghi thay vì đọc cờ. Bun cung cấp 45 hàm, thiếu `sock_accept`, và bỏ qua tuỳ chọn `stdout`, `returnOnExit` của `node:wasi`, nên bài thử đầy đủ chỉ chạy trên Node.

## Trên ARM64

`src/arm64-wasi.js` dịch đủ 46 hàm thành lời gọi hệ thống Linux aarch64, không qua thư viện C; thư mục mở sẵn đưa vào bằng `--dir máy[:tên]`. Mỗi hàm được chạy trên qemu-aarch64 và trên bộ giả lập tự viết, so với `node:wasi` trên ba hộp cát giống hệt: 4 662 lệnh gọi (658 lệnh gọi 37 hàm WASI, còn lại ghi đối số và đọc lại kết quả), kể cả quét biên mọi con trỏ của 35 hàm mới. Các hàm đối số, biến môi trường, đồng hồ, đọc ghi stdio đã so từ bản 0.8.0 (2 805 lệnh gọi, 15 lần chạy cả chương trình). Cách dịch và danh sách đầy đủ ở `docs/ARM64.md`.

Không hàm nào phải bỏ: cả 46 hàm đều làm được bằng lời gọi hệ thống Linux. Chỗ khác Node, tóm tắt (chi tiết ở `docs/ARM64.md`):

- Liên kết mềm tuyệt đối hoặc trỏ ra ngoài hộp cát: ARM64 trả 76. Node để nhân đi các đoạn giữa nên có lúc ra ngoài; `path_open` không có cờ follow thì Node vẫn theo liên kết cuối, đọc được tệp ngoài hộp cát và tạo được tệp qua liên kết treo. ARM64 trả 32 (hoặc 54 khi mở thư mục).
- Node ghi cờ `F_GETFL` của Linux vào `fs_flags` và `d_ino` = 0 khi đọc thư mục; ARM64 theo đặc tả và ghi inode thật.
- `path_remove_directory(".")`: Node 55, ARM64 28. Mã lỗi Linux libuv không biết: Node gộp, ARM64 đổi theo tên.
- `poll_oneoff`: đồng hồ lạ trả 28; mốc tuyệt đối đo trên đúng đồng hồ và mốc đã qua trả về ngay; fd sai cho sự kiện lỗi 8; tệp thường luôn sẵn sàng.
- `proc_raise(10)`: Node tự bắt SIGUSR1 nên trả 0, ARM64 chết vì tín hiệu đó.
- `args_get`, `environ_get` với danh sách rỗng: Node 28, ARM64 0. `clock_res_get` đồng hồ 3: Linux 1 ns, Node một số đổi mỗi lần.

Lỗi của Node 22 (uvwasi 0.0.23) tìm thấy khi so, các ca này không so với Node được nên chỉ kiểm ARM64 theo đặc tả:

- `poll_oneoff` với mốc tuyệt đối đã qua: uvwasi trừ số không dấu, chờ gần như mãi mãi.
- `poll_oneoff` có fd sai cùng một fd khác: Node sập (SIGSEGV).
- `path_filestat_set_times` với cờ mâu thuẫn: trả 28 nhưng không nhả khoá fd, lần dùng fd đó sau bị treo.
- `sock_accept` trên fd 0, 1, 2: Node sập (SIGSEGV). Kể cả khi fd 0 là ổ cắm TCP thật (đang nghe, hay đã nối), `sock_accept`, `sock_recv`, `sock_send` đều làm Node 22 sập: uvwasi chỉ làm được với ổ cắm do chính nó tạo.

## Chưa kiểm

- Chưa chạy trên Wasmtime, WAMR, wasm3 hay trình duyệt thật. Việc cài Wasmtime trên máy dựng bị chặn. Tệp `.wasm` theo chuẩn nên về nguyên tắc chạy được, nhưng chưa thử.
- Ổ cắm: WASI preview1 không có cách mở ổ cắm, nên bài thử đưa một ổ cắm TCP đang nghe trên 127.0.0.1 vào làm fd 0 (như inetd, systemd), rồi mở hai kết nối (`tests/o-cam.lenh`, `tests/o-cam-du.js`). Bản x86-64 (chạy thẳng) và bản ARM64 (qemu-aarch64) qua đủ 30 bước: nhận kết nối, đọc vào 2 iovec, gửi lại, cờ nonblock trên kết nối mới, ổ đang nghe đặt nonblock trả `again`, đóng chiều gửi rồi gửi trả `pipe` không có SIGPIPE, đọc tới hết, các ca lỗi; bên kia nhận đúng từng byte. Không so được với Node (sập, xem trên), nên so với giá trị đúng theo đặc tả và Linux. Một điều rút ra: cờ nonblock của `sock_accept` đặt cho kết nối mới, không làm lệnh nhận khỏi chờ; muốn nhận không chờ phải đặt cờ cho ổ đang nghe bằng `fd_fdstat_set_flags`. Chưa thử: UDP, IPv6, Windows (bản Windows có hàm ổ cắm nhưng không dùng `ws2_32`: trả 57 trên ống, 52 trên ổ cắm thật, xem `docs/X64.md`).
- Bản ARM64 mới chạy trên một loại chip ARM64 thật (Arm Neoverse N2, máy chủ của GitHub, 15/12/2026, các bài WASI qua); chưa chạy trên Android thật, chưa so với Wasmtime hay WAMR.
- WASI preview2 (mô hình thành phần) khác hẳn và chưa có.
