# gpu: thử cho một hàm @_x chạy trên GPU / a trial: one @_x function on a GPU

Bản thử nhỏ, tách khỏi lõi: không thêm mã `@`, không đổi cú pháp. Một hàm cộng hai mảng viết bằng `@` được dịch ra WGSL (ngôn ngữ của WebGPU) rồi so từng ô với CPU.
A small trial, separate from the core: no new `@` code, no syntax change. An array addition written in `@` is translated to WGSL and compared with the CPU cell by cell.

**Nói thật trước / first, honestly:** GPU thật mới có một loại: GPU Apple của máy macOS GitHub, dùng qua trình điều khiển ảo hóa (AppleParavirtGPU), bằng Chrome (`gpu.yml`, 27/12/2026: khớp Node, f32 không lệch bit nào, 10 lỗi cố ý đều bị bắt). Safari 27.2 và Firefox 162 không mở được GPU đó. Còn lại là GPU giả lập bằng CPU (Mesa lavapipe, SwiftShader, `gpu-gia-lap.yml`). Chưa chạy trên card Nvidia, AMD, Intel nào.
One real GPU so far: the Apple GPU of GitHub's macOS machine, behind a paravirtual driver, through Chrome; Safari and Firefox could not open it. The rest are software GPUs. No Nvidia, AMD or Intel card yet.

## Dùng / use

Mở `gpu/cong-mang.html` bằng Chrome hoặc Edge. Một tệp, không mạng. Trang ghi tên GPU, có khớp CPU không, và thời gian gồm cả chép dữ liệu.
Open `gpu/cong-mang.html` in Chrome or Edge. One file, no network. It shows the GPU, whether it agrees with the CPU, and timings that include copying.

Laptop Windows có hai GPU: Chrome thường chọn GPU tích hợp và bỏ qua yêu cầu của trang. Mở `chrome://flags/#force-high-performance-gpu`, chọn Enabled, mở lại trình duyệt, rồi xem trang ghi `nvidia`.
On a two-GPU Windows laptop Chrome usually picks the integrated one; turn on that flag and restart.

## Một hàm thành nhiều luồng / one function, many threads

- Mỗi luồng gọi hàm đúng một lần. Tham số đầu là số thứ tự luồng 0 .. n-1, các tham số sau giống nhau ở mọi luồng. / one call per thread; the first parameter is the thread number, the rest are shared.
- Bộ nhớ `@0:5` thành một vùng nhớ GPU chung, kết quả ghi vào đó. / the memory becomes one shared GPU buffer.
- Người viết phải tự bảo đảm không luồng nào đụng ô mà luồng khác ghi. Bộ dịch không kiểm được điều này; bài thử kiểm bằng cách chạy ngược và xáo thứ tự trên CPU. / threads must not touch words written by others; the translator does not check this, the tests do by reordering calls on the CPU.

## Dịch được gì / what is covered

24 mã: `@1 @11 @26 @32 @33 @34 @40 @42 @54 @56 @65 @67 @106 @107 @108 @113`…`@118 @146 @147 @148`. Hàm chạy thẳng, tham số i32, không trả giá trị. Mọi mã khác (rẽ nhánh, vòng lặp, gọi hàm, chia, i64, f64, SIMD) bị từ chối, báo rõ mã nào.
24 opcodes, straight-line functions, i32 parameters, no result. Everything else is refused by name.

| | WebAssembly trên CPU | WGSL trên GPU | Bộ dịch làm gì / what the translator does |
|---|---|---|---|
| i32 tràn / overflow | quấn vòng 2^32 | quấn vòng 2^32 | khớp từng bit / bit for bit |
| i32 dịch bit / shifts | số bước mod 32 | mod 32, hằng từ 32 trở lên là lỗi | luôn viết `& 31u` |
| f32 `+ - *` | làm tròn về số gần nhất | được làm tròn lên hoặc xuống, được gộp hay đổi thứ tự phép | chỉ nhận một phép f32 mỗi hàm, nên lệch nhiều nhất 1 ULP / at most 1 ULP |
| NaN, vô cực, số dưới chuẩn, dấu của 0 | theo IEEE 754 | không bảo đảm / not guaranteed | không hứa; hằng NaN, vô cực bị từ chối |
| Địa chỉ ra ngoài / out of bounds | bẫy / trap | không bẫy, có thể đọc nhầm chỗ khác | tự kiểm, ghi cờ, luồng dừng; phải bỏ kết quả |
| Địa chỉ không chia hết 4 / unaligned | chạy được | không có | ghi cờ, từ chối / flagged and refused |
| i64, f64 | có | không có / none | từ chối / refused |

Theo đặc tả WGSL và WebGPU, bản trong kho `gpuweb/gpuweb` ngày 21/12/2026. / from the WGSL and WebGPU specifications, 21 Dec 2026.

## Kiểm / tests

```
node --test tests/gpu.test.js                                   # không cần GPU; phần chạy WGSL báo bỏ qua / the WGSL part is skipped
ATX_WEBGPU=<đường dẫn mô-đun webgpu> node --test tests/gpu.test.js    # chạy WGSL thật qua Dawn / really runs it
ATX_TRINH_DUYET=chrome node --test tests/gpu.test.js                  # trong trình duyệt thật, qua WebDriver / in a real browser
```

Repo không kèm và không khai mô-đun `webgpu` (bản Dawn cho Node). Đã kiểm ngày 26/12/2026 với `webgpu` 0.6.2, Mesa lavapipe 25.2.8, Node 22, và trang trên Chromium 158 với SwiftShader:
The repo neither ships nor declares the `webgpu` module (Dawn for Node). Checked on 26 Dec 2026 with the versions above:

- Từng phép i32 khớp Node từng bit, kể cả mọi cặp giá trị ở biên; f32 trong 1 ULP. / every i32 operation bit for bit, f32 within 1 ULP.
- Bài mẫu từ 1 tới 4 194 340 ô (quá 65 535 nhóm luồng). / the sample from 1 to 4,194,340 cells.
- 10 lỗi cố ý đều bị bắt. / 10 planted faults all caught.

Trên GPU giả lập, f32 khớp cả từng bit. Card thật có thể khác. / the software GPUs matched f32 exactly; a real card may not.

## Chậm hay nhanh / speed

Cộng là phép rất nhẹ, còn dữ liệu phải chép lên rồi chép về, nên GPU có thể chậm hơn CPU ở bài này. Trang nói thẳng khi như vậy. GPU chỉ đáng dùng khi mỗi ô tính nhiều.
Adding is so cheap that copying can cost more than computing; the page says so when the GPU loses.

Chưa làm / not done: rẽ nhánh, vòng lặp trong hàm, nhiều phép f32, card thật. / branches, loops inside the function, several f32 operations, a real card.
