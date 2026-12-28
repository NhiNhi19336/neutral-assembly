# Bộ dịch chip của @_x viết bằng @_x / the @_x chip translators written in @_x

Mỗi tệp `.lenh` ở đây đọc một tệp `.wasm` ở đầu vào chuẩn và ghi chương trình chạy thẳng trên chip ra đầu ra chuẩn. Trình hợp ngữ và phần ghi tệp chạy nằm sẵn bên trong, nên lúc dùng không cần Node, clang hay trình nối nào.
Each `.lenh` file here reads a `.wasm` on standard input and writes a native program to standard output. The assembler and the executable writer are inside, so using it needs no Node, no clang and no linker.

Phần này đứng riêng: không sửa `src/`, `tu-ghep/`, không thêm mã @ nào. / This folder stands alone: `src/` and `tu-ghep/` are untouched and no @ code is added.

| Tệp | Đích |
|---|---|
| `x64.lenh` | x86-64: Linux (ELF), Windows (PE, thêm đối số `-w`) |

## Dùng / use

```
node lenh.js ghep tu-dich/x64.lenh -o x64.wasm                 # mồi, chỉ một lần / bootstrap, once
wasmtime run x64.wasm < x64.wasm > x64                         # bộ dịch thành chương trình x86-64 / the translator as a native program
chmod +x x64

./x64 < bai.wasm > bai                                         # từ đây không cần gì khác / nothing else needed from here on
./x64 -w < bai.wasm > bai.exe                                  # Windows
./x64 -s < bai.wasm > bai.s                                    # chỉ lấy hợp ngữ / assembly text only
```

Cùng với `tu-ghep/`, cả đường từ chữ @ tới chương trình đều do @_x làm / with `tu-ghep/`, the whole way from @ text to a program is @_x:

```
./atx < tu-dich/x64.lenh > moi.wasm && ./x64 < moi.wasm > moi  # trùng x64 từng byte / identical to x64
```

Tệp `.wasm` sai kiểu, hỏng hay dùng thứ chưa hỗ trợ thì có lời báo ra luồng lỗi, thoát mã 1, không ghi byte nào. / Invalid, corrupted or unsupported modules give a message on standard error, exit code 1 and no output.

## Phần nào sinh ra từ đâu / what is generated from what

| Tệp | Là gì |
|---|---|
| `x64.lenh` | bộ dịch, toàn mã @. **Sinh bởi `tao.js`, đừng sửa tay** / the translator, generated |
| `doc.mam`, `kiem.mam` | đọc `.wasm`, kiểm theo đặc tả WebAssembly 2.0 / reader and validator |
| `cau.mam`, `di.mam` | ghi hợp ngữ, đi qua thân hàm / text output, walking function bodies |
| `x64.mam` | phần riêng của x86-64 / the x86-64 part |
| `hop-ngu.mam`, `x64-ma.mam` | trình hợp ngữ / the assembler |
| `elf.mam`, `pe.mam` | ghi tệp chạy / executable writers |
| `mau.js`, `mau-x64.js` | rút khuôn câu của từng mã và phần chạy từ `src/x64.js`: dò hai lần với số khác nhau, điền lại phải trùng từng chữ / text templates probed from `src/x64.js`, twice, with an exact refill check |
| `x64-bang.js` | bảng tên lệnh và thanh ghi / instruction and register names |
| `tu-dich.test.js`, `bai.js`, `dich.js`, `chay.js`, `pha.js` | bộ thử / tests |

Dùng lại `chung.mam` và `mam.js` của `tu-ghep/`. Đổi `src/x64.js` thì chạy lại `node tu-dich/tao.js`; bộ thử báo nếu quên. / Shares `chung.mam` and `mam.js` with `tu-ghep/`. After changing `src/x64.js`, run `tao.js` again; the tests notice if you forget.

## Đã kiểm / what was checked

```
node --test tu-dich/tu-dich.test.js                            # ATX_GIAY, ATX_HAT, ATX_BO_THU: xem đầu tệp / see the top of the file
node tu-dich/pha.js                                            # cố ý làm hỏng / planted faults
```

Bản so: `src/` ở `6a632c4`, rồi clang 18, ld.lld và lld-link. ELF so phần nhân Linux nạp (bỏ bảng phần, bảng nhãn). PE so trọn tệp với `/timestamp:0`.
The reference is `src/` at `6a632c4` through clang 18, ld.lld and lld-link. ELF files are compared without section and symbol tables; PE files whole, with `/timestamp:0`.

28/12/2026, Node 22, Linux x86-64:

| Bài / modules | x86-64 Linux | x86-64 Windows |
|---|---|---|
| Bộ thử chính thức WebAssembly 2.0 (`821a208`, tệp WABT không đọc được lấy ở `c2a67a5`): 1 499 mô-đun hợp lệ / the official testsuite | trùng chữ và trùng byte cả / all identical | trùng cả / all identical |
| cùng bộ đó, 3 116 mô-đun sai / its invalid modules | cùng từ chối / all rejected | cùng từ chối / all rejected |
| 39 tệp `.lenh` ghép được trong repo, kể cả `x64.lenh` / the repo's sources, itself included | trùng cả / all identical | trùng cả / all identical |
| Mô-đun ngẫu nhiên, đủ mã và 46 hàm WASI / random modules | 3 827 trùng chữ / identical text | 6 685 trùng chữ / identical text |
| Mô-đun bị sửa hỏng / corrupted modules | 2 084 trùng, 18 750 cùng từ chối, 3 báo sớm, 0 lệch | 3 558 trùng, 32 276 cùng từ chối, 5 báo sớm, 0 lệch |
| Chương trình sinh ra tự dựng lại chính nó, không có Node trong vòng / the native program rebuilds itself | trùng byte, chạy trên chip x86-64 thật / on a real chip | chưa chạy / not run |
| 27 chỗ cố ý làm hỏng / planted faults | bắt được cả 27 / all caught | |

"Báo sớm" là mô-đun có mã nằm ngoài WebAssembly 2.0 ở chỗ không chạy tới: V8 và bản JS cho qua, bản này báo lỗi. / "Early" means an opcode beyond WebAssembly 2.0 in unreachable code, which V8 and the JS translator let through.

## Chưa có / limits

- Thư mục mở sẵn (`--dir`), trần bộ nhớ và cỡ ngăn xếp tự chọn: vẫn dùng `lenh.js x64`. / Preopened directories and custom memory or stack limits still need `lenh.js x64`.
- Bộ nhớ trần 256 MiB: đủ cho `.wasm` khoảng vài MB, quá thì báo lỗi. / A 256 MiB memory cap, enough for a `.wasm` of a few MB; beyond that it reports an error.
- Trình hợp ngữ chỉ nhận đúng tập câu lệnh bộ dịch sinh ra. / The assembler accepts only what the translator emits.
- Tệp `.exe` mới so từng byte, chưa chạy trên Windows. Bộ thử chưa nằm trong `npm test` và CI. / The `.exe` files were compared byte by byte but not run on Windows. Not part of `npm test` or CI yet.
