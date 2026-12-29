# Màn hình đen trắng / a black and white screen

<div align="justify">

Gõ tên là chạy phần mềm dòng lệnh người khác viết sẵn, miễn đã có bản `.wasm`. Bộ dịch viết bằng @_x đổi nó ra chương trình của máy, không cần máy chạy WebAssembly. Đây là lớp nhỏ chạy đè lên Linux, không phải hệ điều hành.

Type a name to run existing command-line programs that ship as `.wasm`. The translator written in @_x turns them into native programs; no WebAssembly runtime is needed. This is a thin layer over Linux, not an operating system.

```
sh man-hinh/dung.sh              # dựng, tải, dịch: khoảng nửa phút / build, download, translate
sh ra/may-x64/man-hinh.sh        # mở màn hình / open the screen
```

```
> seq 5 | sort -r > so.txt
> qjs -e 'console.log(2**10)'
1024
```

Thêm phần mềm của bạn / add your own: `sh man-hinh/dung.sh x64 bai.wasm`, rồi gõ `bai`.

## Có gì / what is inside

| Tệp | Là gì |
|---|---|
| `kho.tsv` | phần mềm lấy ở đâu, sha256; tải sai một byte là bỏ / sources and sha256 |
| `tach.mam` | tách dòng gõ vào, viết bằng @_x / the line splitter, in @_x |
| `chinh.mam`, `x64.mam`, `arm64.mam` | nối vào bộ dịch của `tu-dich/` để chương trình thấy thư mục đang đứng / let programs see the current folder |
| `man-hinh.sh` | màn hình / the screen |

Phần mềm: [quickjs-ng](https://github.com/quickjs-ng/quickjs) 0.19.0 và [uutils coreutils](https://github.com/uutils/coreutils) 0.13.0 (`ls`, `cat`, `sort`… 77 lệnh), đều giấy phép MIT. Repo không chứa tệp của họ; ai chia sẻ `ra/may-*` thì kèm giấy phép của họ. / Both MIT; not stored here.

## Hàng rào / the fence

- Phần mềm chỉ thấy thư mục đang đứng trong `nha/`, không thấy phần còn lại của máy, không thấy biến môi trường của bạn. / Programs see only the current folder inside `nha/` and none of your environment variables.
- Đây là hàng rào của chuẩn WASI do bộ dịch này tự dựng, chưa ai ngoài dự án soi. Đừng dùng để chạy thử mã độc. / Not audited; do not use it to run malware.

## Đã kiểm, 29/12/2026 / checked

- Linux x86-64: 21 lệnh ra trùng từng byte với lệnh GNU của máy. Gõ thử qua cửa sổ dòng lệnh giả: nối lệnh, ghi tệp, Ctrl-C, `cd` ra ngoài bị chặn. / 21 commands match the GNU tools byte for byte.
- ARM64: cùng 21 lệnh trùng với bản x86-64, chạy bằng `qemu`. / the same 21 under `qemu`.

## Chưa có / limits

- Chưa chạy trên điện thoại hay Termux thật. `sh man-hinh/dung.sh arm64` dựng sẵn `ra/may-arm64/` để chép qua. App nào mở chương trình qua `linker64` sẽ từ chối, vì tệp này không phải dạng PIE. / Not run on a real phone; apps that start programs through `linker64` will refuse these non-PIE files.
- Chưa có phím mũi tên lên để gọi lại lệnh cũ, `;`, `&`, biến `$`. Chưa có mạng. / No history, `;`, `&`, variables or network.
- `ls -l` hiện quyền và chủ tệp giả, vì WASI không cho biết. / WASI does not report owners or permissions.
- Đứng trong thư mục con thì phần mềm không với ngược ra thư mục cha. / From a subfolder, programs cannot reach the parent.
- Mỗi phần mềm tối đa 256 MiB bộ nhớ. Dịch coreutils cần khoảng 450 MB RAM. / 256 MiB per program; translating coreutils takes about 450 MB of RAM.

</div>
