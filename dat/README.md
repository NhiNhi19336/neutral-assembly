# dat/: @_x tự sinh `tu-ghep/atx.dat` / @_x generating `tu-ghep/atx.dat`

<div align="justify">

`tao.mam` làm lại bằng @_x việc `tao.js` của `main` làm cho `atx.dat`: bảng mã lệnh, chữ ký WASI, hai bảng NFC, địa chỉ từng bảng và `HEAP`. `tao.js` vẫn giữ nguyên; hai đường ra cùng một tệp, trùng từng byte.
`tao.mam` redoes in @_x what `tao.js` on `main` does for `atx.dat`. `tao.js` stays; both give the same bytes.

```
sh dat/dung.sh <thư mục Unicode>
```

| Đầu vào | Từ đâu |
|---|---|
| `atx.nguon` | 437 mã lệnh WebAssembly 2.0, 46 hàm WASI; trích một lần từ `src/bang-ma.js`, `src/wasi.js` của `main` (26b8e61) |
| `UnicodeData.txt`, `CompositionExclusions.txt` | Unicode 17.0 (`unicode.org/Public/17.0.0/ucd/`), không nằm trong repo; `dung.sh` kiểm sha256 |

Căn lề và cỡ làn suy từ tên lệnh như `describe()` của `bang-ma.js`. NFC tính theo UAX #15 từ hai tệp Unicode, không qua `String.normalize`, nên cũng là phép so chéo với bảng Node (ICU 78) đã tính. Thêm lệnh hay hàm WASI vào `atx.nguon` thì địa chỉ các bảng sau tự dời.
Alignment and lane size come from the instruction names; NFC follows UAX #15 from the two Unicode files, a cross-check of Node's tables. Adding an entry to `atx.nguon` moves the later tables by itself.

Chưa có: `mam.dat`, `soi.dat` và ba tệp chip vẫn chỉ có bản tách từ `tao.js`. Dòng đầu `atx.dat` sinh ra vẫn ghi `tao.js` vì phải trùng từng byte với bản cũ. Cần thêm `sha256sum`.
Not yet: the other `.dat` files. The generated header still names `tao.js` to stay byte-identical. Needs `sha256sum`.

</div>
