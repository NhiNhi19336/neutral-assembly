# C và C++ qua mã @ / C and C++ through @ codes

Chiều ngược của trình ghép: clang biên dịch C và C++ ra `.wasm`, `src/tach.js` đọc ra mã `@`, `src/ghep.js` ghép lại.
The reverse direction: clang compiles C and C++ to `.wasm`, `src/tach.js` reads it into `@` codes, `src/ghep.js` builds it again.

```
node cpp/chay.js clang++-18      # hoặc / or clang++-20
```

Cần / needs (Ubuntu 24.04): `clang-18 lld-18 libclang-rt-18-dev-wasm32 libc++-18-dev-wasm32 libc++abi-18-dev-wasm32 wasi-libc wabt`, Node, Go.

Chín chương trình, mỗi cái bốn mức tối ưu (`-O0`, `-Os`, `-O2`, `-O3 -msimd128`) / Nine programs at four optimisation levels:

- **C17:** `bo-nho` (con trỏ, malloc, union, trường bit), `ham-con-tro` (con trỏ hàm, qsort, varargs, Duff), `may-tinh` (đọc biểu thức, mảng độ dài động, số phức).
- **C++20:** `sap-xep` (vector, sort, chuỗi), `da-hinh` (hàm ảo, `std::function`), `dem-tu` (iostream, map, stdin), `so-thuc` (double in đủ bit), `sha256` (`__int128`, xoay bit), `sinh-so` (coroutine C++20).

Mỗi bản phải qua cả ba / Each build must pass all three:

1. **Cùng từng lệnh:** WABT đọc bản gốc và bản ghép lại ra cùng một văn bản. / WABT reads the same text from both files.
2. **Cùng kết quả:** stdout, stderr, mã thoát giống chính chương trình đó biên dịch thẳng cho máy đang chạy, trên Node và trên wazero. / Same output as the natively compiled program, on Node and wazero.
3. **Đọc rồi ghép lần hai** ra đúng các byte cũ. / A second round trip gives identical bytes.

Tệp ghép lại không trùng byte với tệp của clang: @_x viết số theo dạng ngắn nhất, đánh số kiểu theo thứ tự gặp, và bỏ phần tên cùng thông tin gỡ lỗi. Lệnh và dữ liệu thì y nguyên.
The rebuilt file is not byte-identical to clang's: numbers use the shortest form, types are numbered by first use, names and debug info are dropped. Instructions and data are unchanged.

Ngoài WebAssembly 2.0 thì @_x từ chối và nói rõ byte nào / Beyond WebAssembly 2.0 it refuses and names the byte: gọi đuôi (`-mtail-call`), ngoại lệ (`-fwasm-exceptions`), nguyên tử (`-matomics`), SIMD nới lỏng (`-mrelaxed-simd`), bộ nhớ 64 bit (`wasm64`). Vì vậy C++ ở đây biên dịch với `-fno-exceptions`.
