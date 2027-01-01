# soi-goi: so hai bản của một gói phần mềm / compare two versions of a package

<div align="justify">

Dự án phụ, cùng nếp với `soi-tep/` và `soi-app/`, tách khỏi lõi. Đưa bản cũ và bản mới của một gói npm, tiện ích Chrome, Firefox hay VS Code vào, ra báo cáo: bản mới lòi thêm gì đáng đọc trước khi cập nhật. Nhắm kiểu tấn công chiếm tài khoản người làm phần mềm rồi phát hành một bản có mã chen thêm.
A side project like `soi-tep/` and `soi-app/`. Give it the old and new version of an npm package or a Chrome, Firefox or VS Code extension; it shows what the new one adds that is worth reading before you update.

**Chỉ đọc byte: không cài, không chạy, không giải nén ra đĩa, không ra mạng. Mỗi dấu hiệu là lý do để xem, không phải kết luận. Không thấy gì không có nghĩa là an toàn.**
**It only reads bytes: never installs, runs or unpacks, never goes online. A finding is a reason to look, never a verdict. No finding does not mean safe.**

```
node soi-goi/soi-goi.js cu.tgz moi.tgz                  # báo cáo / report
node soi-goi/soi-goi.js cu.vsix moi.vsix --json
node soi-goi/soi-goi.js cu.tgz moi.tgz --kem goi-phu  # soi luôn gói phụ thuộc mới / follow new dependencies
node soi-goi/soi-goi.js nguon.tar phat-hanh.tgz --nguon # gói phát hành có gì mà mã nguồn không có / release against source

node soi-goi/mau.js .                                   # dựng một cặp gói giả vờ, vô hại, để tập / a harmless pair to practise on
node soi-goi/soi-goi.js goi-cu.tgz goi-moi.tgz
```

Nhận `.tgz`, `.tar`, `.zip`, `.vsix`, `.xpi`, `.crx`, hoặc thư mục đã cài (Chrome giữ mỗi bản của tiện ích trong một thư mục riêng). Lấy gói npm về mà không cài: `npm pack ten@ban`. Tệp `.wasm` bên trong được giao cho `soi-tep/`.
`npm pack name@version` downloads a package without installing it. Any `.wasm` inside is handed to `soi-tep/`.

Trước khi so, mã JavaScript được đưa về dạng dễ đọc: bỏ chú thích, giải `\x41`, nối chuỗi bị xé, mở base64, hex, mã ký tự. Chỉ phần mã chưa từng có ở bản cũ mới bị xét.
JavaScript is normalised first (comments dropped, escapes decoded, split strings joined, base64 and hex opened), and only code absent from the old version is judged.

## Dấu hiệu, và gói lành báo bao nhiêu / Findings, and how often harmless updates fire them

Mỗi số là số lần cập nhật có báo. Cột đầu để chọn ngưỡng, trên 1201 lần cập nhật của 403 gói npm. Cột giữ riêng chỉ mở sau khi chốt: 1137 lần, 388 gói. Cột tiện ích gộp hai nửa: 130 lần, 45 gói. Danh sách ở `kho-lanh.tsv`.
Counts are updates that fired: tuning (1201), held out (1137), extensions (130, both halves).

| Dấu hiệu / finding | hiệu chỉnh / tuning | giữ riêng / held out | tiện ích / extensions | Thấy gì / what it sees |
|---|---|---|---|---|
| `chay-cai` | 1 | 1 | 0 | có lệnh tự chạy lúc cài mà bản cũ không có, hoặc lệnh đó đã đổi / new or changed install-time command |
| `quyen-them` | 1 | 0 | 10 | tiện ích đòi thêm quyền, thêm trang web, hoặc tự chạy sớm hơn / extension asks for more |
| `do-khoa` | 6 | 11 | 5 | mã mới đụng tới chỗ cất khóa, mật khẩu, ví, hoặc gom hết biến môi trường / touches credentials, wallets or the whole environment |
| `do-phien` | 0 | 0 | 3 | mã mới đọc cookie hàng loạt, hoặc chặn giữa đường gửi dữ liệu của trang / bulk cookies, hooks page requests |
| `goi-ai` | 0 | 0 | 0 | mã mới gọi trợ lý AI ở chế độ bỏ hỏi quyền / runs an AI agent with prompts disabled |
| `giau-chu` | 0 | 0 | 0 | mã mới giấu địa chỉ hay lệnh trong base64, hex, mã ký tự / address or command hidden in base64, hex |
| `lam-roi` | 1 | 1 | 4 | mã mới bị làm rối, hoặc có chữ tàng hình, mã đẩy khuất mép màn hình / obfuscated, invisible or off-screen code |
| `tep-gia` | 0 | 0 | 0 | tệp mới mang đuôi ảnh, phông chữ nhưng ruột không phải / file content does not match its extension |
| `phu-thuoc-la` | 0 | 0 | 0 | gói phụ thuộc mới lấy từ địa chỉ riêng, không từ kho chung / dependency from a private address |
| `wasm-moi` | 1 | 0 | 0 | tệp .wasm mới có dấu hiệu hoặc quyền mà bản cũ không có / new findings in a .wasm |
| `zip-la` | 1 | 0 | 0 | cấu trúc gói bất thường, bản cũ không có / odd archive structure |
| `may-chu-la` | 14 | 17 | 9 | mã mới có tên máy chủ chưa từng thấy ở bản cũ / host never seen before |
| `chay-lenh` | 11 | 15 | 4 | mã mới chạy lệnh hệ thống nhiều hơn / runs more system commands |
| `ma-dong` | 7 | 6 | 2 | mã mới dựng mã từ chữ rồi chạy (eval, new Function) / builds code from text |
| `goi-an` | 6 | 3 | 6 | mã mới gọi hàm hệ thống qua tên ghép lúc chạy / system names computed at run time |
| `ra-mang` | 4 | 1 | 0 | lần đầu có mã gọi ra mạng / first network code |
| `cai-doi` | 7 | 9 | 0 | (nhẹ) lệnh lúc cài giữ nguyên nhưng tệp nó gọi đã đổi / file run at install time changed |
| `tep-chay` | 4 | 2 | 2 | (nhẹ) có thêm chương trình hoặc tệp lệnh chạy được / new program or script file |
| `tep-la` | 53 | 49 | 7 | (nhẹ) có tệp mã mới ở thư mục trước đây không chứa mã / code in a folder that had none |
| `phu-thuoc` | 52 | 58 | 3 | (nhẹ) có thêm gói phụ thuộc / new dependency |
| `phinh` | 3 | 8 | 5 | (nhẹ) mã phình to bất thường / code size jumps |

**Có ít nhất một dấu hiệu nặng / at least one strong finding: 41/1137 lần cập nhật gói npm (3,6%), và 11/71 lần với tiện ích ở nửa giữ riêng (15%).**

Đọc các số này cho đúng / Reading these numbers fairly:

- Kho là bốn bản mới nhất của mỗi gói lúc đo (29/12/2026), đa số gói phổ biến, nhiều bản chỉ sửa rất ít. Gói ít người dùng hay nhảy bản lớn có thể báo nhiều hơn. / The four latest versions of mostly popular packages; many updates are tiny.
- Kho tiện ích nhỏ và lệch: lấy từ những tiện ích có đăng trên npm, phần lớn ít người dùng. Chưa đo trên tiện ích tải từ cửa hàng Chrome hay VS Code. / The extension set is small and is not from the Chrome or VS Code stores.
- "Lành" nghĩa là đang có trên kho chính thức, mã kiểm khớp. Chưa ai chứng minh từng gói sạch. / "Harmless" means published, not proven clean.

## Bắt được gì trên mẫu tự viết / What it catches on self-written samples

`mau.js` chen 18 kiểu dấu vết vô hại vào 89 gói thật ở nửa giữ riêng rồi đếm. **Mẫu do chính người viết công cụ soạn, nên con số này chỉ nói công cụ chạy đúng ý, không phải tỉ lệ bắt mã độc thật.**
18 kinds of inert traces were injected into 89 real held-out packages. **The samples were written by the tool's own author, so this shows it works as designed, not a real-world detection rate.**

| Kiểu chen / injection | Báo nặng / strong |
|---|---|
| 10 kiểu theo báo cáo công khai: lệnh lúc cài, sai trợ lý AI lục khóa, làm rối và chặn đường gửi, lấy cookie, chữ tàng hình, `binding.gyp` ngầm, mã đẩy khuất màn hình, phụ thuộc từ git riêng, địa chỉ trong base64, gửi hết biến môi trường | 89/89 mỗi kiểu / each |
| 4 kiểu né nghĩ ra trước khi chốt: xé chữ, XOR, gửi về trang quen, mã trong tệp ảnh | 89/89 mỗi kiểu / each |
| Chỉ thêm một gói phụ thuộc, mã độc nằm ở gói đó / payload in a new dependency | 0/89, chỉ báo nhẹ; phải dùng `--kem` / weak only, use `--kem` |
| 3 kiểu né nghĩ ra **sau khi chốt**: viết ngược chữ, gọi qua Reflect với tên giấu trong số, thêm điều kiện cửa sau / evasions written after freezing | **0/89 mỗi kiểu / each** |

## Gói phụ thuộc mới: `--kem` / New dependencies

Bản mới có thể sạch mà gói nó kéo theo thì không. `--kem <thư mục>` soi từng gói phụ thuộc mới, rồi tới gói mà chúng kéo theo. Thư mục đó chứa các tệp `.tgz` tải bằng `npm pack`, hoặc là một `node_modules` có sẵn. Công cụ không tự tải: thiếu gói nào thì nó in ra lệnh `npm pack` cho gói đó, và mã thoát là 1.
A clean update can pull in a bad package. `--kem <folder>` inspects each new dependency and whatever it pulls in, from `npm pack` files or an existing `node_modules`. Nothing is downloaded for you: missing packages are named with the command to fetch them, and the exit code is 1.

Gói chưa từng dùng thì cái gì cũng mới, nên chỉ mười dấu hiệu được tính; ra mạng, chạy lệnh, dựng mã từ chữ chỉ được kể ra. `do-khoa` chỉ tính khi cùng tệp đó có mã gửi ra ngoài.
In a package never used before everything is new, so only ten findings count; network, commands and code from text are merely listed.

| Đo 1/1/2027 / measured | Có dấu hiệu / flagged |
|---|---|
| Gói npm lành soi trọn như gói mới, hiệu chỉnh / whole harmless packages, tuning | 31/403 |
| Như trên, giữ riêng / held out | 31/388 |
| Lần cập nhật thật có thêm gói phụ thuộc, soi đủ cây, 679 gói / real updates with their full dependency tree | 3/55 |
| 12 kiểu mẫu tự viết, chen vào 92 gói / 12 kinds of self-written samples | 90 tới 92/92 mỗi kiểu |
| 5 kiểu né: xé chữ, XOR, viết ngược, Reflect, thêm điều kiện / 5 evasions | **0/92 mỗi kiểu / each** |

Ba lần cập nhật khác không dựng được cây trên Linux nên không đo. / Three more updates could not be resolved on Linux.

## Bỏ sót gì / What it misses

- **Chưa thử trên gói độc thật.** / Never tested on real malicious packages.
- Ai đọc mã này rồi cố tình né thì né được, như ba kiểu cuối bảng trên. Cửa sau viết bằng mã bình thường (đổi một điều kiện) không có gì lạ để thấy. / Anyone who reads this code can evade it; a logic backdoor looks like normal code.
- Không có `--kem` thì gói phụ thuộc mới chỉ được nêu tên. Bản mới của gói phụ thuộc cũ thì không báo, kể cả với `--kem`: so riêng hai bản của nó. / Without `--kem` dependencies are only named; new versions of old ones are never followed.
- `--kem` soi mọi bản có trong thư mục và in số bản, không tự kiểm bản đó có đúng khoảng được xin không. / It prints the version it found but does not check it against the requested range.
- Nếu bản cũ đã bị chen thì so ra không thấy gì. / A compromised old version hides everything.
- Chỉ JavaScript được đọc theo cú pháp. Python, shell, HTML chỉ dò chữ, kể cả trong chú thích. TypeScript và JSX đọc gần đúng. / Only JavaScript is parsed; the rest is a text search.
- Tệp `.json`, `.md`, `.map`, `.css`, `.svg` không bị dò mã, nên mã giấu trong đó chỉ lộ nếu đoạn nạp nó lộ. / Data files are not searched for code.
- `--nguon` chỉ so từng byte. Gói có bước đóng gói thì tệp dựng ra luôn khác nguồn, phải tự dựng lại mới biết. Thử trên express, commander, debug, ws: trùng hết; dotenv: ba tệp do đóng gói sinh ra. / Build output always differs from source.
- Trần: tệp 500 MB, tổng giải nén 1 GB, một tệp chữ 64 MB. Vượt thì báo rõ. / Caps are stated when hit.

## Đã kiểm / Checks (`tests/soi-goi.test.js`)

- Phần tách chú thích, chuỗi, biểu thức chính quy so với bộ đọc JavaScript acorn có sẵn trong Node, trên 9 901 tệp (136 MB): 3 tệp lệch, đều do `if (x) /re/` hay `for (…) /re/` không có ngoặc nhọn. / The splitter agrees with Node's bundled acorn on all but 3 of 9,901 files.
- 69 lỗi cố ý trong mã đều bị bắt; 3 000 gói hỏng chỉ báo lỗi thường; 14 kiểu mã cố ý phá và một bom gzip không làm treo. / 69 planted faults caught, 3,000 broken packages, 14 hostile inputs.

Đo lại / measure again: tải đúng các bản trong `kho-lanh.tsv`, xếp như đầu tệp `do.js` ghi, rồi `node soi-goi/do.js <kho>`, thêm `--moi` cho bảng `--kem`.

</div>
