# du-lieu-atx-lon.zip

Bộ dữ liệu lớn dạy model viết @_x (20/12/2026): 29 804 bài có mã, mỗi bài đã ghép bằng `src/ghep.js` và chạy ra đúng đáp số; 126 dạng học, 25 dạng giữ riêng, bài sửa lỗi, bài thuật toán v1; kèm bộ sinh (chỉ Node), máy chấm `cham.js`, bộ train và công tắc kiểm đầu ra. Đọc `README.md`, `HUONG-DAN.md`, `CLAUDE.md` trong zip.

*Large machine-checked dataset for teaching a model to write @_x. See README.md and CLAUDE.md inside.*

- sha256: `3790ae15ec3160fccd1ea70b5720eba5912b56b9c54ac8bc2fb37f955d67be84` (ghim trong `tools/kiem-het.js`)
- Kiểm: giải nén cạnh repo, `node cham.js ../neutral-assembly bai-giu-rieng.jsonl` phải ra 100%.
