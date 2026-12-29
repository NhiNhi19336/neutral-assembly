# soi-app: soi app Android và tệp Windows / inspect Android apps and Windows programs

Dự án phụ, cùng nếp với `soi-tep/`, tách khỏi lõi. Đưa một tệp `.apk`, `.aab`, `.exe` hay `.dll` vào, ra báo cáo: nó đòi quyền gì, ai ký, có bị sửa sau khi ký không, chỗ nào đáng xem. Dùng để xem trước khi mở, và để xem bản phát hành của chính mình lộ ra những gì.
A side project like `soi-tep/`, separate from the core. Give it an `.apk`, `.aab`, `.exe` or `.dll`; it reports permissions, who signed it, whether it was altered afterwards, and where to look. For checking a file before opening it, and for seeing what your own release reveals.

**Chỉ đọc byte: không chạy, không sửa, không giải nén ra đĩa, không ra mạng. Mỗi dấu hiệu là lý do để xem, không phải kết luận. Không thấy gì không có nghĩa là an toàn.**
**It only reads bytes: never runs, changes or unpacks the file, never goes online. A finding is a reason to look, never a verdict. No finding does not mean safe.**

```
node soi-app/soi-app.js app.aab                 # báo cáo / report
node soi-app/soi-app.js ban-cu.apk ban-moi.apk  # bản mới khác chỗ nào / what the new version changes
node soi-app/soi-app.js app.exe --json

node soi-app/mau.js .                           # dựng hai app giả vờ, vô hại, để tập / builds two harmless pretend apps
node soi-app/soi-app.js gia-vo.apk gia-vo-moi.apk
```

Khóa bí mật tìm được chỉ in 4 ký tự đầu. Tệp `.wasm` nằm bên trong được giao cho `soi-tep/`.
Secrets are shown by their first 4 characters only. Any `.wasm` inside is handed to `soi-tep/`.

## Chữ ký nói được gì / What the signature line means

"Khớp" nghĩa là nội dung chưa bị sửa từ lúc ký, và chữ ký đúng là của khóa trong chứng chỉ đi kèm. **Chưa kiểm** chứng chỉ có dẫn tới gốc tin cậy không, đã bị thu hồi chưa, dấu thời gian có đúng không. Ai cũng tự làm được chứng chỉ mang tên bất kỳ, nên hãy so vân tay với bản chính hãng. APK kiểu v2, v3 và v1; AAB kiểu v1; Windows kiểu Authenticode.
"Khớp" (matches) means the content is unchanged since signing and the key belongs to the embedded certificate. **Not checked:** chain to a trusted root, revocation, timestamps. Anyone can make a certificate with any name, so compare fingerprints with an official copy.

## Dấu hiệu, và tệp lành báo bao nhiêu / Findings, and how often harmless files fire them

Số gói có ít nhất một tệp bị báo. Cột đầu để chọn ngưỡng; cột giữ riêng chỉ mở ra đo sau khi chốt. Tên, bản, sha256 từng tệp ở `kho-lanh.tsv`.
Packages with at least one file that fires. The first column tuned the thresholds; the held-out one was opened after freezing.

Android: 66 tệp, 55 gói, 200 MB.

| Dấu hiệu / finding | hiệu chỉnh / tuning | giữ riêng / held out | Thấy gì / what it sees |
|---|---|---|---|
| `bi-mat` | 3/44 | 0/11 | khóa bí mật để lại trong tệp / leftover secrets |
| `chu-ky-hong` | 1/44 | 0/11 | chữ ký sai, tệp bị sửa, thêm hay bỏ sau khi ký / broken signature, altered files |
| `tep-an` | 4/44 | 1/11 | mã chạy được nằm ngoài chỗ thường / code in an unusual place |
| `go-loi` | 21/44 | 7/11 | bật gỡ lỗi, hoặc ký bằng khóa thử / debuggable, or signed with a test key |
| `http-tran` | 35/44 | 8/11 | cho phép HTTP không mã hóa / cleartext HTTP allowed |
| `mo-ngoai` | 22/44 | 8/11 | thành phần mở cho app khác, không đòi quyền / open components |
| `quyen-nang` | 8/44 | 5/11 | quyền mã độc hay xin / heavy permissions |
| `nap-ma` | 7/44 | 3/11 | nạp thêm mã lúc chạy / loads code at run time |
| `chay-lenh` | 18/44 | 7/11 | chạy lệnh hệ thống / runs system commands |
| `web-cau` | 4/44 | 2/11 | trang web gọi được vào mã app / JavaScript bridge |
| `ssl-bo` | 7/44 | 5/11 | hàm kiểm chứng chỉ bị bỏ rỗng / empty certificate check |
| `gui-sms` | 1/44 | 0/11 | gửi SMS / sends SMS |
| `dieu-khien` | 5/44 | 3/11 | bấm, vuốt thay người dùng / acts on the screen |
| `quay-man` | 2/44 | 2/11 | quay màn hình / screen capture |
| `the-nfc` | 1/44 | 0/11 | đóng giả thẻ thanh toán, hoặc nói chuyện với thẻ chip / payment-card emulation or raw card access |
| `chiem-may` | 2/44 | 2/11 | đủ bộ quyền của mã độc ngân hàng / the full banking-trojan set |

Windows: 851 tệp, 219 gói, 5,2 GB.

| Dấu hiệu / finding | hiệu chỉnh / tuning | giữ riêng / held out | Thấy gì / what it sees |
|---|---|---|---|
| `chu-ky-hong` | 1/141 | 0/78 | chữ ký sai, tệp bị sửa, thêm hay bỏ sau khi ký / broken signature, altered files |
| `ghi-chay` | 1/141 | 0/78 | vùng vừa ghi vừa chạy / writable and executable |
| `tiem` | 0/141 | 2/78 | đủ bộ hàm chèn mã vào chương trình khác / injection imports |
| `nghe-phim` | 16/141 | 8/78 | hàm theo dõi phím / keyboard hooks |
| `tai-chay` | 1/141 | 2/78 | tải tệp rồi chạy / download and run |
| `tu-chay` | 1/141 | 2/78 | chữ để tự chạy khi mở máy / autostart strings |
| `duoi-la` | 17/141 | 5/78 | từ 64 KiB gắn sau chương trình / large overlay |

Không gói nào báo / never fired: `ten-bank` (tên nhiều app ngân hàng / several bank apps named), `zip-la` (zip bất thường / odd zip), `vo-boc` (tên phần mềm bọc / packer names), `khoi-mo` (tệp lớn gần ngẫu nhiên / near-random blob), `tin-ca` (tin chứng chỉ người dùng cài / trusts user certificates), `nen-goi` (mã bị nén / packed code), `tat-bao-ve` (lệnh tắt bảo vệ / disables protection).

Đọc các số này cho đúng / Reading these numbers fairly:

- Kho Android nhỏ và lệch: đa số là app mẫu, app thử, app đời cũ trên Maven Central, npm, PyPI; giữ riêng chỉ có 11 gói. App lớn đời mới trên Play có thể khác nhiều. / The Android set is small and skewed to sample, test and old apps.
- Bốn dấu hiệu thêm sau (`quay-man`, `the-nfc`, `ten-bank`, `chiem-may`) đo lại trên 64 trong 66 tệp; hai tệp không tải lại được thì giữ kết quả cũ. Kho này không có app ngân hàng hay ví thật, nên tỉ lệ báo nhầm trên loại đó chưa biết. / The four later findings were measured on 64 of 66 files, with no real bank or wallet app among them.
- Kho Windows đa số là công cụ lập trình, ít phần mềm cho người dùng thường. / The Windows set is mostly developer tools.
- "Lành" nghĩa là gói phổ biến ở kho chính thức; chưa ai chứng minh từng tệp sạch. / "Harmless" means published on the official registries, not proven clean.
- Ba lần báo `bi-mat` là thật: hai gói mang khóa thử của Netty, một gói mang khóa thử trong mã kiểm. / The three secret hits are real embedded test keys.

## Mã độc đánh vào ngân hàng / Banking malware

Bốn dấu hiệu `chiem-may`, `quay-man`, `the-nfc`, `ten-bank` thêm ngày 29/12/2026, rút từ báo cáo công khai, không tải mẫu nào. **Chưa thử trên mẫu thật**, nên không biết bắt được bao nhiêu.
Four findings added from public reports only. **Not tested on real samples.**

- `chiem-may`: báo cáo về RedHook [1], một họ nhắm người dùng Việt Nam, và bốn họ khác [2] tả cùng một đường: dụ bật dịch vụ trợ năng, rồi vẽ đè màn hình, đọc OTP, quay màn hình, bấm thay. App trợ năng, app nhắn tin hay app họp thường chỉ cần một phần; đủ bộ mới báo. / One accessibility service plus two of: overlay, OTP access, installing apps, screen capture.
- `the-nfc`: NGate [3] dụ áp thẻ vào điện thoại rồi chuyển tiếp ra cây rút tiền. Biến thể mới [4] không đòi thêm quyền nào, nên chỉ nhìn quyền thì sót. / NFC relay needs almost no permissions.
- `ten-bank`: danh sách mã gói app ngân hàng lấy từ bài về Remo [5]. Nhiều họ tải danh sách từ máy chủ, khi đó trong tệp không có gì để thấy. / Many families fetch the list later.
- Kiểu nén bịa: RecruitRat, SaferRat [2] và Konfety [6] khai kiểu nén không có thật để công cụ soi bỏ cuộc, trong khi Android vẫn cài. Trước đây soi-app cũng dừng ở đó; nay vẫn đọc ra bản khai và báo `zip-la`. / A bogus compression method no longer stops the manifest from being read.

App điều khiển máy thật cũng đủ bộ `chiem-may`: bốn gói báo trong kho lành đều chứa Appium Settings hoặc Yosemite của Airtest. Dấu hiệu này chỉ đáng lo khi app xưng là ngân hàng, cơ quan nhà nước, hay được cài từ đường dẫn người lạ gửi. / Genuine remote-control tools fire it too.

## Bỏ sót gì / What it misses

- **Chưa thử trên mã độc thật**, nên không biết bắt được bao nhiêu phần trăm. / Never tested on real malware; the detection rate is unknown.
- Đây là cái nhìn đầu, không phải trình dịch ngược: không ra mã Java hay C, không theo dữ liệu chạy từ đâu tới đâu. / A first look, not a decompiler, and no data flow.
- Mã độc ngân hàng hay chia hai lớp: tệp đầu trông lành, lớp trong mã hóa, bung ra lúc chạy. Khi đó chỉ thấy `khoi-mo`, `nap-ma` hoặc `cài app khác` trong quyền, không thấy bộ quyền của lớp trong. / Droppers hide the real payload; only the outer layer is seen.
- Người cố ý giấu thì giấu được: mã hóa chuỗi, gọi hàm qua tên ghép lúc chạy, tải mã về sau. / Anyone who tries to hide can.
- Tệp bị nén hay bọc thì chỉ biết là có bọc. Công cụ này không gỡ lớp bọc. / Packed files are only reported as packed; it does not unpack them.
- Mã máy (`.so`, `.exe`) không được đọc từng lệnh. Với .NET, hàm nhập không nói lên gì. / Native code is not disassembled; imports say little about .NET.
- Bản khai trỏ vào tài nguyên thì báo là chưa tra được. Dòng lệnh JavaScript trong app lai web chỉ được dò khóa và tên máy chủ. `.xapk`, `.apks` phải lấy `.apk` bên trong ra trước. Zip64 và DEX kiểu gộp nhiều tệp chưa đọc được. / Resource references are not resolved; JavaScript is only searched for secrets and hosts; split bundles must be opened first; zip64 and container DEX are not read.
- Trần: tệp 500 MB, một mục 192 MB, tổng giải nén 1 GB. Vượt thì báo rõ là chưa soi. / Caps are stated when hit.

## Đã kiểm / Checks (`tests/soi-app.test.js`)

Đối chiếu tay với công cụ độc lập / compared by hand with independent tools:

- 22 269 277 lệnh DEX: cùng vị trí với `dexdump`, không lệch chỗ nào. / Same offsets as `dexdump`.
- Quyền, tên gói, số bản của 65 APK khớp `aapt`. Bản khai đọc từ dạng nhị phân và từ dạng protobuf do `aapt2` chuyển ra cho cùng kết quả. / Manifests match `aapt`; both encodings agree through `aapt2`.
- Chữ ký 90 APK so với `apksigner`: lệch 4, đều hiểu được. Ba tệp `apksigner` chê vì không hợp máy Android đời cũ, nội dung vẫn nguyên. Một tệp là mẫu tấn công của F-Droid có thêm khối chữ ký thứ hai: `apksigner` chỉ đọc khối đầu, soi-app báo khối sau sai. / Four explained differences.
- 827 tệp Windows: các phần và hàm nhập khớp `pefile`, trừ 6 tệp vượt trần 8 192 hàm của `pefile`. Cả 174 chữ ký khớp `osslsigncode`. / Sections and imports match `pefile`; all 174 signatures match `osslsigncode`.

Tự động / automated: mẫu tự dựng cho đủ 29 dấu hiệu, 56 lỗi cố ý trong mã đều bị bắt (lần đầu lọt 8, đã thêm ca), khoảng 9 500 tệp hỏng không treo, 10 tệp cố ý phá. Bom zip 30 GB dừng sau 10 giây, tốn 514 MB bộ nhớ. / 56 planted faults caught; about 9,500 broken files; a 30 GB zip bomb stops after 10 seconds.

Đo lại tỉ lệ / measure again: tải đúng gói trong `kho-lanh.tsv`, xếp như đầu tệp `do.js` ghi, rồi `node soi-app/do.js <kho>`.

## Nguồn / Sources

1. Cyble, "RedHook: A New Android Banking Trojan Targeting Users In Vietnam", 2025; FPT IS Security, "RedHook Android RAT", 2026.
2. Zimperium, "Android Bankers: 4 Campaigns In A Row", 2026.
3. CERT Polska, "Analysis of NGate malware campaign (NFC relay)", 2025.
4. ESET, "New NGate variant hides in a trojanized NFC payment app".
5. Cyble, "New Remo Android Banking Trojan Targets Over 50 Banking Applications And Crypto Wallets".
6. Zimperium, "Konfety Returns: Classic Mobile Threat with New Evasion Techniques", 2025.
