# soi-tep: soi một tệp .wasm lạ / inspect an unknown .wasm

Dự án phụ, tách khỏi lõi (lõi không đổi). Đưa một tệp `.wasm` lạ vào, ra báo cáo: nó đòi quyền gì, làm gì, chỗ nào đáng xem kỹ, mỗi chỗ kèm lệnh `@` và vị trí byte. Chỉ để phòng thủ và học.
A side project, separate from the core. Give it an unknown `.wasm`; it reports what the file asks for, what it does and where to look, each with the `@` instruction and byte offset. For defence and learning only.

**Chỉ đọc byte, không bao giờ chạy tệp. Mỗi dấu hiệu là lý do để xem, không phải kết luận. Không thấy gì không có nghĩa là an toàn.**
**It only reads bytes and never runs the file. A finding is a reason to look, never a verdict. No finding does not mean safe.**

```
node soi-tep/soi.js tep.wasm              # báo cáo / report
node soi-tep/soi.js tep.wasm --xem 173    # mã @ quanh byte 173 / @ code around byte 173
node soi-tep/soi.js tep.wasm --json

node lenh.js ghep soi-tep/mau/gia-vo.lenh -o gia-vo.wasm   # mẫu giả vờ, vô hại, để tập / a harmless pretend sample
node soi-tep/soi.js gia-vo.wasm
```

## Dấu hiệu, và tệp lành báo bao nhiêu / Findings, and how often harmless files fire them

Số gói npm phổ biến có ít nhất một tệp bị báo. Ngưỡng chọn trên 78 gói, chốt lại, rồi mới tải 55 gói khác để đo (cột giữ riêng). Tổng 285 tệp, 1,4 GB, đọc trọn cả 285; tên, bản, sha256 từng tệp ở `kho-lanh.tsv`.
Published npm packages with at least one file that fires. Thresholds were picked on 78 packages, frozen, then measured on 55 others.

| Dấu hiệu / finding | hiệu chỉnh / tuning | giữ riêng / held out | Thấy gì / what it sees | Nguồn |
|---|---|---|---|---|
| `chay-js` | 13/78 | 6/55 | nhập hàm mà theo tên là để chạy chuỗi JavaScript / an import named like a JS evaluator | [3] |
| `tron-bit` | 23/78 | 14/55 | hàm có từ 100 lệnh xor, dịch, xoay, chiếm từ 30% (không tính dời biến cục bộ) / dense xor, shift, rotate | [1] |
| `mat-na-2mb` | 3/78 | 1/55 | mặt nạ địa chỉ `0x1FFFF0` từ 2 lần trong một hàm / the CryptoNight scratchpad mask | [4] |
| `xor-tai-cho` | 17/78 | 7/55 | vòng lặp tới 40 lệnh nạp một byte, xor, ghi lại đúng chỗ / short in-place xor loop | [2] |
| `chuoi-dao` | 0/78 | 0/55 | chữ của giao thức stratum hay phần mềm đào / mining protocol or software names | [1] |
| `web-giau` | 9/78 | 3/55 | từ hai mẩu HTML/JavaScript kiểu chèn trang trong dữ liệu / two or more page-injection snippets | [2] |
| `khoi-mo` | 7/78 | 3/55 | khối từ 64 KiB, mỗi 4 KiB trên 7,8 bit/byte / near-random data block | [5] |
| `phan-la` | 1/78 | 0/55 | phần tùy biến mang tên lạ / unknown custom section | [6] |

Báo cáo còn ghi hai điều không tính là dấu hiệu: hàm tự chạy khi nạp (14/78 và 20/55 gói lành cũng có), và thuật toán quen nhận qua hằng số trong chuẩn (SHA-256, SHA-1, MD5, BLAKE, Keccak, AES).
Two plain facts are also printed: a start function, and known algorithms recognised by their standard constants.

"Tệp lành" ở đây là gói phổ biến trên npm, chưa ai chứng minh từng tệp sạch. / "Harmless" means popular npm packages; nobody proved each file clean.

## Bỏ sót gì / What it misses

- **Chưa thử trên mã độc thật** (cố ý không tải), nên không biết bắt được bao nhiêu phần trăm mã độc. / Never tested on real malware, on purpose, so the detection rate is unknown.
- `tron-bit` yếu với mã băm viết gọn trong vòng lặp. Trong gói mật mã: 7/8 gói hiệu chỉnh bị báo, nhưng 0/4 gói giữ riêng (as-sha256, as-chacha20poly1305, secp256k1-wasm, bcrypt); 2 trong 4 gói đó vẫn được nhận ra SHA-256 qua hằng số. / Weak on compact hash loops: 7/8 crypto packages on the tuning set, 0/4 on the held-out set.
- Người cố ý giấu thì giấu được: đổi lệnh tương đương, chẻ hàm, mã hóa chuỗi, đổi tên hàm nhập. [6] đã né được VirusTotal với 30/33 mẫu. / Anyone who tries to hide can: [6] fully evaded VirusTotal on 30 of 33 samples.
- Tên hàm nhập bị rút gọn thì không đoán được quyền: quá nửa tên trong tệp ở 51/133 gói. Mã độc cũng có thể nằm ở phần JavaScript đi kèm, thứ này không đọc. / Minified import names hide permissions, and the JavaScript next to the module is not read.
- Không tìm lỗ hổng, không theo dòng dữ liệu, không kiểm tệp có hợp lệ về kiểu hay không. / No vulnerability search, no data flow, no type validation.
- Lệnh sau WebAssembly 2.0 (luồng, ngoại lệ, gọi đuôi, SIMD nới lỏng) chỉ được bước qua; GC thì hàm chứa nó bị ghi là không đọc được. Component chưa đọc. / Post-2.0 instructions are only stepped over; GC functions are reported unread; components are not read.
- Firmware, `.exe`, app Android: ngoài phạm vi, có thể làm sau. / Out of scope for now.

## Đã thử rồi bỏ / Tried and dropped

- Gọi gián tiếp với chỉ số nạp thẳng từ bộ nhớ (chỗ dễ bị chiếm theo [3]): 35/39 gói lành có, báo thế là vô ích. / Indirect calls indexed straight from memory: 35 of 39 harmless packages.
- Vòng lặp có nạp byte, xor, ghi byte mà không xét cùng chỗ: 26/39 gói. Siết lại thành `xor-tai-cho`. / The loose version of the xor loop.
- Từng mẩu chữ web đơn lẻ (`=>`, `document.`): 29/39 và 6/39 gói. Nay cần hai mẩu mạnh hơn. / Single web tokens.
- Bản đầu của `tron-bit` tính cả lệnh dời biến và quên SIMD nên sót Argon2, BLAKE3. Thấy điều đó trên kho giữ riêng cũ, nên kho đó bị gộp vào hiệu chỉnh và tải kho giữ riêng mới. / The first version missed SIMD; the old held-out set was spent finding that, so a new one was downloaded.

## Đã kiểm / Checks (`tests/soi-tep.test.js`)

- Dãy lệnh khớp `src/tach.js`, vị trí byte khớp `wasm-objdump` của WABT; chạy tay thêm trên 76 tệp npm: 6 527 759 lệnh, không lệch chỗ nào. / Same instructions as `src/tach.js`, same offsets as WABT, also on 76 npm files by hand.
- Mẫu tự viết cho cả 8 dấu hiệu, kèm bản gần giống mà không được báo. / Hand-written samples for all 8, with near misses.
- 5 700 tệp hỏng: cắt ở mọi byte, đổi byte, rác, số đếm 4 tỉ, lồng 1 triệu khối, mã điều khiển màn hình trong tên. Không ném lỗi, không treo. Tệp phá 250 MB viết tay: lâu nhất 11 giây, 1,1 GB bộ nhớ. / Broken and hostile files: no throw, no hang.
- 22 lỗi cố ý trong mã đều bị bắt; lần đầu lọt 5, đã thêm ca (một lỗi thay bằng lỗi khác vì không đổi kết quả). / 22 planted faults caught; 5 slipped through at first.
- Bài thử chặn: không gọi `WebAssembly`, không mạng, không chạy chương trình khác, chỉ nhận tệp thường tới 256 MiB. / The test forbids running, network and subprocesses.

Đo lại tỉ lệ / measure again: `npm pack tên@bản`, giải nén mỗi gói vào một thư mục, rồi `node soi-tep/do.js <hiệu chỉnh> <giữ riêng>`.

## Nguồn / Sources

Đọc qua bản tóm lược do công cụ trích từ toàn văn, trừ chỗ ghi khác. / Read through tool extracts of the full text unless noted.

1. Konoth et al., "MineSweeper: An In-depth Look into Drive-by Cryptocurrency Mining and Its Defense", CCS 2018: đếm xor, dịch, xoay theo hàm; bài không nêu ngưỡng, ngưỡng ở đây là của mình. / Their threshold is not given; ours is our own.
2. Musch et al., "New Kid on the Web: A Study on the Prevalence of WebAssembly in the Wild", DIMVA 2019: 10 mô-đun giấu HTML/JavaScript trong bộ nhớ, một mô-đun chỉ để giải mã xor.
3. Lehmann, Kinder, Pradel, "Everything Old is New Again: Binary Security of WebAssembly", USENIX Security 2020: muốn gọi `eval` thì mô-đun phải nhập nó.
4. Mã nguồn Monero, `src/crypto/slow-hash.c`: `MEMORY (1 << 21)`, `MASK (((MEMORY / AES_BLOCK_SIZE) - 1) << 4)` = 0x1FFFF0. Monero bỏ CryptoNight từ 11/2019. / Monero left CryptoNight in Nov 2019.
5. Lyda, Hamrock, "Using Entropy Analysis to Find Encrypted and Packed Malware", IEEE Security & Privacy 2007: mới đối chiếu tên bài, chưa đọc. / Title checked only, not read.
6. Cabrera-Arteaga et al., "WebAssembly Diversification for Malware Evasion", arXiv:2212.08427: sửa phần tùy biến là một trong các cách biến đổi để né dò.
