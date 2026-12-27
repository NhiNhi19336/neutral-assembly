# @_x trên Go / @_x on Go

[wazero](https://github.com/tetratelabs/wazero) là máy WebAssembly viết hoàn toàn bằng Go. `chay.js` ghép @_x ra `.wasm`, chạy cùng một dãy lệnh gọi trên Node và trên wazero rồi so từng bit.
wazero is a WebAssembly runtime written entirely in Go. `chay.js` runs the same calls on Node and on wazero and compares every bit.

```
node wazero/chay.js [hạt giống / seed]      # cần Go 1.25 trở lên / needs Go 1.25+
```

- **Chạy gì / What runs:** 17 bài `vi-du/`, 8 tệp `lib/` (gọi thẳng từng hàm, trừ `io_exit`), `luong-tu/`, `giai-ma/`, `hien-thi/`; 31 tệp `.wasm`, khoảng 58 000 lệnh gọi, đối số ngẫu nhiên theo hạt giống.
- **So gì / What is compared:** kết quả, loại bẫy, bộ nhớ, biến toàn cục, stdout, stderr, mã thoát; ở cả hai kiểu chạy của wazero (dịch ra mã máy, thông dịch).
- **Tự thử / Self-test:** cài 10 lỗi, mỗi lỗi đổi một lệnh `@` trong bản đưa cho wazero; sót một lỗi là hỏng. / Plants 10 one-op faults; missing any is a failure.

Hai chỗ các máy được phép khác nhau, nên không tính là lệch / Two places where runtimes may legitimately differ:

- **Bit của NaN:** đặc tả để máy tự chọn. NaN chỉ so là NaN; riêng `vec` và `audio` mỗi lệnh gọi dùng một bản chạy mới để NaN không lan sang lần sau.
  NaN bits are left to the runtime by the spec, so a NaN only has to be a NaN.
- **Mã lỗi WASI khi con trỏ nằm ngoài bộ nhớ:** `fd_write` với địa chỉ 0xffffffff trả 61 (overflow) trên Node, 21 (fault) trên wazero. Bài thử không gọi `io` với con trỏ như vậy.
  For an out-of-memory pointer `fd_write` returns 61 on Node and 21 on wazero; the test does not call `io` with such pointers.

Go chỉ dùng trong thư mục này: wazero 1.12.0 và `golang.org/x/sys` mà nó cần, ghim trong `go.sum`. Lõi @_x không phụ thuộc Go.
Go is used only in this folder, pinned in `go.sum`. The @_x core does not depend on it.
