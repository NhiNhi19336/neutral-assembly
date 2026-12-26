# Thêm một ngôn ngữ hiển thị

Lõi chỉ có số. Một ngôn ngữ (kể cả tiếng Anh) là một **gói tên**: tệp JSON đặt từ cho từng mã. Thêm gói không cần sửa dòng mã nào của lõi, và không làm đổi một bit nào của tệp `.wasm`.

## Định dạng

```json
{
  "ten": "Tên gói",
  "ma": {
    "@0:1": "hàm",
    "@32": "lấy",
    "@106": "cộng",
    "@11": "hết"
  }
}
```

Khóa ghép `@N.a` gán một từ cho lệnh kèm toán hạng đầu cố định, ví dụ `"@4.127": "nếu"` (if trả về i32) hay `"@4.64": "nếu_rỗng"`. Khi đọc, khóa dài nhất khớp được ưu tiên; khi ghi ngược, từ được trả lại đúng `@4 127`. Chỉ lệnh có toán hạng mới dùng khóa ghép được.

Quy tắc cho mỗi từ: không chứa dấu cách, `#` hay `"`; không bắt đầu bằng `@`, `-` hoặc chữ số; không trùng với từ khác trong cùng gói. Mã nào để trống hoặc không ghi thì vẫn hiện bằng `@N`.

## Các bước

1. In khung gói đủ 457 ô (437 lệnh + 20 chỉ thị). Khóa của lệnh có tiền tố viết `"@252:10"`, khóa của dạng đoạn viết `"@0:9:3"`:
   `node lenh.js khung-goi "Tên gói" > goi/xx.json`
2. Điền từ vào các ô, tay hay bằng công cụ đều được. `tools/tao-goi-tham-chieu.js` là ví dụ điền tự động.
3. Đổi một bài sang gói mới: `node lenh.js doi vi-du/giai-thua.lenh --sang goi/xx.json`
4. Ghép thẳng từ dạng có gói: `node lenh.js ghep bai.lenh --goi goi/xx.json`

Văn bản vào được chuẩn hóa NFC, nên chữ Việt gõ dựng sẵn hay tổ hợp đều ra cùng một byte.

Trình tải gói (`src/goi.js`) báo lỗi ngay nếu từ sai quy tắc hoặc trùng nhau, nên một gói đã nạp được thì luôn đổi qua lại 1-1 với dạng `@`.

## Nạp gói cũ (13 tiếng của repo neutral-language)

Gói cũ có dạng `{ "từ": [loại, mã, số toán hạng] }`. Đổi sang dạng mới:

```
node tools/nhap-goi-cu.js ../neutral-language/goi/vi.json "Tiếng Việt" > goi/vi.json
```

Đã thử cả 13 gói cũ (ar, de, en, es, fr, hi, id, ja, ko, pt, ru, vi, zh): gói nào cũng đổi và nạp được, 29 từ mỗi gói. Chỉ từ tầng câu (vòng `khi`/`while`) bị bỏ qua, vì tầng thấp không có lệnh đó. `goi/vi-mau.json` là gói tiếng Việt đổi theo cách này, để giải thích, chưa phải gói tiếng Việt chính thức.

## Chế tác ngôn ngữ code mới

Gói tên chỉ đổi chữ, giữ nguyên cấu trúc một-lệnh-một-dòng. Muốn một ngôn ngữ có cú pháp riêng (biểu thức, khối, vòng `khi`), viết một tầng trên dịch xuống dạng `@`. Lõi không cần biết tầng trên. Chỉ cần đầu ra ghép được bằng `node lenh.js ghep` là tệp `.wasm` hợp lệ, và `node lenh.js tach` luôn đọc ngược được về `@`. Tiền tố `@1:` và `@2:` để dành cho các tầng đó.

## Lời giải thích nghĩa theo từng tiếng

Gói tên đổi chữ của lệnh; lời giải thích nghĩa của lệnh là phần khác, nằm ở `giai-thich/`. `giai-thich/vi.json` có 437 câu tiếng Việt, khóa là cột `key` của bảng mã (ví dụ `"106"`, `"252:8"`, `"253:174"`). Tiếng khác thêm một tệp cùng dạng, ví dụ `giai-thich/en.json`. Lõi (`src/bang-ma.js`) không chứa chữ của tiếng nào, nên thêm hay sửa lời giải thích không đổi một byte `.wasm` nào.

## Giới hạn hiện tại

- Dạng có gói viết mỗi dòng một lệnh; chỉ từ đầu dòng được dịch. Khi viết bài, thêm `@` trước từ cũng được (`@cộng` = `cộng`); gói có `"dau": "@"` thì in ra kèm `@`. Dạng `@` thì viết nhiều lệnh một dòng được.
- Toán hạng (số, tên hàm) giữ nguyên, không dịch.
- Có hai gói mẫu: `goi/tham-chieu.json` (tên trong đặc tả WebAssembly) và `goi/vi-mau.json` (29 từ tiếng Việt lấy từ repo cũ). Gói tiếng Việt đủ 182 ô và các tiếng khác làm ở bước sau.
