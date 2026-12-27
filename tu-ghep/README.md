# Trình ghép @_x viết bằng @_x / the @_x assembler written in @_x

`atx.lenh` đọc một bài `.lenh` ở đầu vào chuẩn và ghi `.wasm` ra đầu ra chuẩn. Nó ghép được chính nó, nên lúc dùng không cần Node, JavaScript hay ngôn ngữ nào khác.
`atx.lenh` reads a `.lenh` source on standard input and writes `.wasm` to standard output. It can assemble itself, so using it needs no Node, no JavaScript and no other language.

Phần này đứng riêng: không sửa `src/`, không thêm mã @ nào. / This folder stands alone: `src/` is untouched and no @ code is added.

## Dùng / use

```
node lenh.js ghep tu-ghep/atx.lenh -o atx.wasm                 # mồi, chỉ một lần / bootstrap, once

wasmtime run atx.wasm < bai.lenh > bai.wasm                    # từ đây không cần Node / no Node from here on
wasmtime run atx.wasm < tu-ghep/atx.lenh > doi-2.wasm          # tự ghép lại: trùng atx.wasm từng byte / identical to atx.wasm
```

Thành chương trình chạy thẳng trên chip (bộ dịch vẫn là JS, chỉ lúc chạy mới không cần Node) / as a native program (the translators are still JS, so only running is Node-free):

```
node lenh.js x64 tu-ghep/atx.lenh -o atx.s --exe atx           # x86-64
node lenh.js arm64 tu-ghep/atx.lenh -o atx.s --elf atx         # ARM64
node tools/riscv64.js dich tu-ghep/atx.lenh -o atx.s --elf atx # RISC-V
./atx < bai.lenh > bai.wasm
```

- **Ký hiệu gọn, gói tên / name packs:** đặt tệp gói trước bài: `cat goi-gon/gon.json bai.lenh | ./atx > bai.wasm`.
- **Thư viện / libraries:** nối sau bài: `cat bai.lenh lib/mem.lenh lib/str.lenh | ./atx > bai.wasm`.
- **Lỗi / errors:** `Dòng N: …` ra luồng lỗi, thoát mã 1, không ghi byte nào ra đầu ra. / `Dòng N: …` on standard error, exit code 1, nothing on standard output.

## Phần nào sinh ra từ đâu / what is generated from what

| Tệp | Là gì |
|---|---|
| `atx.lenh` | trình ghép, toàn mã @, mỗi dòng một câu lệnh kèm câu gốc ở chú thích. **Sinh bởi `tao.js`, đừng sửa tay** / the assembler, all @ codes, generated |
| `atx.mam` | nguồn viết tay của phần ghép / hand-written source of the assembler |
| `chung.mam` | nguồn viết tay của phần dùng chung: đọc vào, ghi ra, vùng ghi byte, LEB128, UTF-8, báo lỗi / shared part: input, output, byte buffers, LEB128, UTF-8, errors |
| `mam.js` | bộ sinh mã: `.mam` thành `.lenh` / the generator |
| `tao.js` | ghép nguồn với bốn bảng tính sẵn: 437 mã lệnh từ `src/bang-ma.js`, 46 chữ ký từ `src/wasi.js`, hai bảng NFC từ `String.normalize` của Node / combines the sources with four computed tables |
| `chay.js`, `tu-ghep.test.js`, `pha.js` | bộ thử / tests |

JavaScript chỉ dùng để sinh `atx.lenh` và để thử. Vòng tự ghép chỉ gồm `atx.lenh` và một máy chạy.
JavaScript only generates `atx.lenh` and runs the tests. The self-assembly loop contains nothing but `atx.lenh` and a runtime.

Viết công cụ khác bằng @_x thì dùng lại `mam.js` và `chung.mam`: `dich([{ ten, chu }…], { hang, chuoi, het })`, xem hàm `tao()` trong `tao.js`; công cụ đó tự khai bảng và hàm `_start` của mình.
To write another tool in @_x, reuse `mam.js` and `chung.mam` the way `tao()` in `tao.js` does.

## Đã kiểm / what was checked

```
node --test tu-ghep/tu-ghep.test.js                            # ATX_SO, ATX_HAT, ATX_RUST, ATX_WASMTIME: xem đầu tệp / see the top of the file
node tu-ghep/pha.js                                            # cố ý làm hỏng / planted faults
```

27/12/2026, Node 22 (Node 18 cũng qua, bỏ bài tên Unicode vì mang bản Unicode khác), Linux x86-64, so với `src/ghep.js` / compared with `src/ghep.js`:

| Bài / sources | Kết quả / result |
|---|---|
| Ghép chính nó, ba đời / itself, three generations | trùng từng byte; bản JS và bản Rust cũng ra đúng tệp đó / identical, and the JS and Rust assemblers give the same file |
| 49 tệp `.lenh` khác trong repo / the other 49 files | trùng cả 49 / all identical |
| 437 lệnh, mọi dạng toán hạng / all opcodes | trùng / identical |
| 270 022 số thực, có điểm giữa và số dưới chuẩn / floats, with midpoints and subnormals | trùng / identical |
| Tên Unicode, mọi kí tự / names, every character | trùng / identical |
| 180 000 bài thật bị sửa hỏng / corrupted sources | 66 520 trùng byte, 113 446 cùng báo lỗi, 34 báo sớm, 0 lệch / 0 differences |
| 22 chỗ cố ý làm hỏng / planted faults | bắt được cả 22 / all caught |
| Wasmtime 52, x86-64 thật; ARM64 và RISC-V qua qemu | tự ghép lại trùng byte, 49 tệp kia cũng trùng / self-assembly and all files identical |

"Báo sớm" là bài mà bản JS vẫn ghép rồi WebAssembly mới từ chối (chỉ số hàm hay biến ngoài khoảng); bản này báo ngay.
"Early" means the JS side wrote a file that WebAssembly then rejects (an index out of range); this one reports it at once.

## Chưa có / limits

- Không kiểm kiểu trên ngăn xếp: tệp sai kiểu vẫn ghép ra, máy chạy mới từ chối. `lenh.js ghep` nhờ WebAssembly của Node làm việc này. / No stack type checking; the runtime rejects such files.
- Chỉ ghép. Đọc ngược `.wasm`, đổi gói và ba bộ dịch chip vẫn là JS. / Assembling only; the disassembler and the chip translators are still JS.
- `cat` không dời dòng `@0:3` lên đầu như `--lib`, nên `lib/io.lenh` phải đứng trước mọi `@0:1` của bài, hoặc tự chép ba dòng `@0:3` lên đầu. / `cat` does not move imports to the top as `--lib` does.
- Bộ nhớ trần 256 MiB, đủ cho bài khoảng 8 MB; quá thì báo lỗi. / 256 MiB of memory, enough for a source of about 8 MB; beyond that it reports an error.
- Đầu vào phải là UTF-8 đúng; bản JS thì thay byte hỏng bằng kí tự U+FFFD. / Input must be valid UTF-8; the JS side replaces bad bytes.
- Bảng NFC theo phiên bản Unicode ghi ở đầu `atx.lenh`. / The NFC tables follow the Unicode version named at the top of `atx.lenh`.
- Chưa chạy trên chip ARM64, RISC-V thật, trên Windows, macOS; bộ thử chưa nằm trong `npm test` và CI. / Not run on real ARM64 or RISC-V chips, Windows or macOS; not part of `npm test` or CI yet.
