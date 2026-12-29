# soi-tep: soi một tệp .wasm lạ / inspect an unknown .wasm

Dự án phụ, tách khỏi lõi (lõi không đổi). Đưa một tệp `.wasm` lạ vào, có ba việc: báo cáo nó đòi quyền gì, dữ liệu đi đâu, chỗ nào đáng xem kỹ; so với bản cũ xem có gì bị chen vào; đọc một hàm ra dạng gần mã người viết. Chỉ để phòng thủ và học.
A side project, separate from the core. Give it an unknown `.wasm` and it does three things: reports what the file asks for, where data flows and where to look; compares it with an older version to see what was slipped in; turns a function into something close to source. For defence and learning only.

**Chỉ đọc byte, không bao giờ chạy tệp. Mỗi dấu hiệu là lý do để xem, không phải kết luận. Không thấy gì không có nghĩa là an toàn.**
**It only reads bytes and never runs the file. A finding is a reason to look, never a verdict. No finding does not mean safe.**

```
node soi-tep/soi.js tep.wasm              # báo cáo / report
node soi-tep/soi.js tep.wasm --xem 173    # mã @ quanh byte 173 / @ code around byte 173
node soi-tep/so-ban.js cu.wasm moi.wasm             # hai bản khác nhau chỗ nào / what changed between two versions
node soi-tep/so-ban.js cu.wasm moi.wasm --ham 12    # hàm 12 của bản mới đổi dòng @ nào / @ diff of one function
node soi-tep/doc-nguoc.js tep.wasm 12               # hàm 12 dạng gần mã người viết / function 12, close to source
```

Tập với mẫu tự viết, vô hại / Practise on our own harmless samples:

```
node lenh.js ghep soi-tep/mau/may-dao-gia.lenh -o may-dao-gia.wasm   # máy đào giả, vô hại / harmless pretend miners
node lenh.js ghep soi-tep/mau/ban-cu.lenh -o cu.wasm
node lenh.js ghep soi-tep/mau/ban-moi.lenh -o moi.wasm     # bị chen một hàm / one function slipped in
node soi-tep/so-ban.js cu.wasm moi.wasm
node soi-tep/doc-nguoc.js moi.wasm 6
```

Hàm bị chen, đọc ngược ra / The slipped-in function, decompiled:

```
f6() {
  v0 = sp - 288;
  sp = v0;
  environ_sizes_get(v0 + 28, v0 + 24);
  if (i32[v0 + 28] <=u 64 && i32[v0 + 24] <=u 4000) {
    environ_get(v0 + 32, 1040);
    i32[v0 + 12] = 1040;
    i32[v0 + 16] = i32[v0 + 24];
    sock_send(4, v0 + 12, 1, 0, v0 + 20);
  }
  sp = v0 + 288;
}
```

## Dấu hiệu, và tệp lành báo bao nhiêu / Findings, and how often harmless files fire them

Số gói npm phổ biến có ít nhất một tệp bị báo. Ngưỡng chọn trên 78 gói, chốt lại, rồi mới tải 55 gói khác để đo (cột giữ riêng). Tổng 285 tệp, 1,4 GB, đọc trọn cả 285; tên, bản, sha256 từng tệp ở `kho-lanh.tsv`.
Published npm packages with at least one file that fires. Thresholds were picked on 78 packages, frozen, then measured on 55 others.

| Dấu hiệu / finding | hiệu chỉnh / tuning | giữ riêng / held out | Thấy gì / what it sees | Nguồn |
|---|---|---|---|---|
| `chay-js` | 13/78 | 6/55 | nhập hàm mà theo tên là để chạy chuỗi JavaScript / an import named like a JS evaluator | [3] |
| `tron-bit` | 23/78 | 14/55 | hàm có từ 100 lệnh xor, dịch, xoay, chiếm từ 30% (không tính dời biến cục bộ) / dense xor, shift, rotate | [1] |
| `mat-na-2mb` | 3/78 | 1/55 | mặt nạ địa chỉ `0x1FFFF0` từ 2 lần trong một hàm / the CryptoNight scratchpad mask | [4] |
| `vong-nhay` | 2/78 | 1/55 | vòng lặp nhảy trong vùng nhớ lớn: đọc, trộn, lấy kết quả làm địa chỉ kế tiếp, ghi lại / a loop whose next address is mixed from what it just read, in a large region it also writes |
| `xor-tai-cho` | 17/78 | 7/55 | vòng lặp tới 40 lệnh nạp một byte, xor, ghi lại đúng chỗ / short in-place xor loop | [2] |
| `chuoi-dao` | 0/78 | 0/55 | chữ của giao thức stratum hay phần mềm đào / mining protocol or software names | [1] |
| `web-giau` | 9/78 | 3/55 | từ hai mẩu HTML/JavaScript kiểu chèn trang trong dữ liệu, hoặc một mẩu mà hơn nửa tệp là nó / two or more page-injection snippets, or one that fills over half the file | [2] |
| `khoi-mo` | 7/78 | 3/55 | khối từ 64 KiB, mỗi 4 KiB trên 7,8 bit/byte / near-random data block | [5] |
| `phan-la` | 1/78 | 0/55 | phần tùy biến mang tên lạ / unknown custom section | [6] |

Báo cáo còn ghi hai điều không tính là dấu hiệu: hàm tự chạy khi nạp (14/78 và 20/55 gói lành cũng có), và thuật toán quen nhận qua hằng số trong chuẩn (SHA-256, SHA-1, MD5, BLAKE, Keccak, AES).
Two plain facts are also printed: a start function, and known algorithms recognised by their standard constants.

"Tệp lành" ở đây là gói phổ biến trên npm, chưa ai chứng minh từng tệp sạch. / "Harmless" means popular npm packages; nobody proved each file clean.

## Trên mã độc thật / On real malware

Đo 29/12/2026 trên bộ WasmMal-15K [7]: 7 512 tệp xấu, 7 512 tệp lành, nhãn do tác giả bộ mẫu gắn. Chỉ đọc byte, không chạy, xong thì xóa; không mẫu nào nằm trong repo này. Lần đo đầu dùng ngưỡng đã chốt từ trước khi thấy mẫu.
Measured on WasmMal-15K [7]: 7,512 malicious and 7,512 benign files, labelled by its authors. Bytes only, never run, deleted afterwards; no sample is in this repo. The first run used thresholds fixed before seeing any sample.

| Dấu hiệu / finding | tệp xấu / malicious | tệp lành / benign |
|---|---|---|
| ít nhất một / any | 7 452 (99,2%) | 547 (7,3%) |
| `tron-bit` | 7 301 (97,2%) | 208 (2,8%) |
| `mat-na-2mb` | 6 910 (92,0%) | 6 (0,1%) |
| `chuoi-dao` | 1 547 (20,6%) | 2 (0,03%) |

- **Đừng đọc 99,2% là "bắt được mọi mã độc".** Bộ này gần như toàn máy đào CryptoNight, và 7 512 tệp xấu chỉ có 144 hàm lớn nhất khác nhau; 10 nhóm đầu chiếm 6 256 tệp. Loại mã độc khác thì chưa biết. / Do not read 99.2% as "catches all malware": the set is nearly all CryptoNight miners, with only 144 distinct largest functions. Other kinds are unknown.
- 60 tệp sót đều là một kiểu: tệp nhỏ chỉ chở một đoạn trang quảng cáo. Đã thêm điều kiện "hơn nửa tệp là nó" cho `web-giau`; đo lại bắt đủ 7 512, tệp lành vẫn 547. Con số sau này không còn là đo mù. / All 60 misses carry the same ad popup; a rule was added, and the re-run finds all 7,512 with benign unchanged. That second number is no longer blind.
- Chỗ yếu của lần đo đó: đổi cỡ vùng nhớ thì `mat-na-2mb` hụt, và phần mềm mã hóa lành cũng ra `tron-bit`. Vì vậy có thêm `vong-nhay`, tìm chính cái vòng mà máy đào kiểu này không bỏ được. / `vong-nhay` was added for miners that change the region size.
- **`vong-nhay` đo lần đầu thì hỏng: chỉ ra 140 trong 7 512 tệp xấu**, dù bắt đủ sáu máy đào giả trong `mau/may-dao-gia.lenh`. Mẫu tự viết dễ hơn mã thật. Xem 9 nhóm lớn nhất thì thấy ngưỡng mật độ trộn đặt quá cao; hạ xuống cho vùng chia ô đều, đo lại ra 6 787 tệp xấu (90,3%) và 13 tệp lành (0,2%). / Its first, blind run found only 140 of 7,512; our own samples were easier than real code. After lowering one threshold it finds 6,787 (90.3%) and 13 benign files.
- Con số sau đã chỉnh theo mẫu, nên không còn là đo mù. Trong 70 nhóm chưa nhìn tới lúc chỉnh, bắt 64. Có 135 tệp dùng vùng 1 MB mà `mat-na-2mb` không thấy. / That second figure is tuned; of the 70 groups not looked at while tuning, 64 are found. 135 files use a 1 MB region that `mat-na-2mb` misses.
- Theo dấu dữ liệu không giúp gì ở đây: máy đào không lấy cắp dữ liệu, và trong 144 tệp thử (mỗi nhóm một tệp) không tệp nào có cả nơi lấy vào lẫn nơi gửi ra. / Data flow does not help with miners.
- Đọc ngược 144 tệp, mỗi nhóm một tệp: đủ 5 568 hàm, không ném lỗi, lâu nhất 0,4 giây một tệp. / The decompiler read all 5,568 functions of 144 samples, one per group.
- Ít nhất ba tệp bị gắn nhãn lành lại xuất hàm mang tên `cryptonight_hash`, nên nhãn của bộ mẫu không đúng tuyệt đối. / At least three files labelled benign export functions named `cryptonight_hash`.

## Dòng dữ liệu / Data flow (`theo.js`)

Từ nơi lấy vào (tệp, biến môi trường, tham số, mạng, cookie) tới nơi gửi ra (mạng, JavaScript, tệp, màn hình). "Chắc" là đi qua biến, tham số, ô nhớ hay mảng biết chỗ; "có thể" là qua con trỏ không rõ, hay báo dư.
From sources (files, environment, arguments, network, cookies) to sinks (network, JavaScript, files, screen). "Chắc" (firm) goes through known variables and memory; "có thể" (possible) through unclear pointers, and over-reports.

- 1 760 chương trình C ngẫu nhiên tự sinh, dịch ở nhiều mức tối ưu, chạy thật hai lần với hai bí mật khác nhau để biết có lộ hay không: 660 chương trình lộ thật, sót 0. Đổi lại báo dư nhiều: chương trình không lộ mà vẫn bị báo "chắc" là 9% ở loại không ghi đè bộ đệm, 30% ở loại có ghi đè. / 1,760 random C programs of our own, run twice with different secrets: 660 really leak, 0 missed; 9% to 30% of the clean ones still get a firm finding.
- Trên 37 tệp npm có đủ cả nơi lấy vào lẫn nơi gửi ra: 7 tệp theo hết, 30 tệp lớn dừng giữa chừng vì hết ngân sách, và báo cáo nói rõ điều đó. Lâu nhất 10 giây. / On 37 npm files with both a source and a sink, 7 are followed to the end; 30 larger ones run out of budget, and the report says so.
- Không thấy: lộ qua rẽ nhánh (`if` theo từng bit), hai con trỏ lạ trỏ cùng chỗ, dữ liệu do trang web đưa vào qua tham số, nơi gửi ra có tên đã rút gọn. / Not seen: leaks through branches, aliasing of unknown pointers, data handed in as arguments, sinks with minified names.

## So hai bản / Comparing two versions (`so-ban.js`)

Số hiệu hàm và địa chỉ trôi đi sau mỗi lần dịch lại; công cụ bỏ phần trôi, chỉ giữ chỗ đổi thật. / Function numbers and addresses drift on every rebuild; the tool removes the drift and keeps the real changes.

- esbuild-wasm 0.27.0 với 0.27.1 (13 MB, 5 103 hàm): 12 hàm đổi, 1 hàm thêm, 5 090 hàm giữ nguyên, trong đó 2 737 hàm chỉ trôi số. / 12 changed, 1 added, 5,090 unchanged.
- Sửa lén đúng một chỗ trong 74 tệp npm (đổi lời gọi, con số, độ lệch, phép tính, biến toàn cục), 1 298 lần: lần nào cũng chỉ ra đúng hàm đó và chỉ hàm đó. Lần đo đầu lọt 3 chỗ, đã vá. / One silent edit in 74 npm files, 1,298 times: always that function and only that function. The first run missed 3; fixed.
- Ghép cặp khi giấu tên, rồi chấm bằng tên thật (web-tree-sitter): 0.27.2 với 0.27.3 đúng 702/708 hàm, sai 2; cách xa hơn (0.26.6) đúng 679/690, sai 2. / Matching with names hidden, checked against the real names.
- Đổi hẳn trình dịch hay mức tối ưu thì không ghép được (wasm-flate 0.1 với 1.0: đúng 77/183), và báo cáo nói "không đáng tin mấy". / A new compiler or optimisation level defeats it, and the report says so.

## Đọc ngược / Decompiling (`doc-nguoc.js`)

Gộp biểu thức, dựng lại `if`, `else`, `while`, `do`, `switch`, ghi chữ cạnh địa chỉ. Tên biến và kiểu gốc đã mất, không ai lấy lại được. / Folds expressions, rebuilds structure, shows strings next to addresses. Original names and types are gone for good.

- Kiểm nghĩa: in chính cây đó ra JavaScript rồi chạy song song với tệp gốc, chỉ trên chương trình của mình: 53 000 mô-đun ngẫu nhiên và 5 thuật toán viết bằng C (SHA-256, sắp xếp, máy tính biểu thức, số 64 bit, gọi qua bảng) ở 6 mức tối ưu, bản hiện tại không lệch chỗ nào. Bộ thử này đã tìm ra nhiều lỗi trong lúc làm, có lỗi chỉ hiện 3 lần trên 20 000 mô-đun. / The same tree is printed as JavaScript and run beside the original, on our own programs only: 53,000 random modules and 5 C algorithms, no mismatch in the current version.
- Trên tệp npm: đọc được khoảng 98% của 54 892 hàm lấy mẫu; còn lại gần hết là hàm có lệnh bắt ngoại lệ. / About 98% of 54,892 sampled npm functions; nearly all the rest use exception handling.
- Không so: bẫy do nạp ngoài bộ nhớ có thể xảy ra ở thứ tự khác bản gốc; SIMD in dạng tên hàm, chưa kiểm nghĩa. / Out-of-bounds traps may move; SIMD is printed as calls and not semantically checked.

## So với công cụ cùng loại / Against similar tools

26 tệp npm giữ riêng dưới 1,2 MB, đo 29/12/2026. Dòng và nhãn chỉ tính trên 20 tệp (13 194 hàm) mà cả ba đọc được. Ít nhãn thì dễ đọc hơn. / 26 held-out npm files under 1.2 MB; lines and labels over the 20 files all three can read.

| | đọc ngược này / this | WABT `wasm-decompile` 1.0.34 | Binaryen `wasm2js` 134 |
|---|---|---|---|
| tệp đọc được / files read | 26 (1 tệp sót 87/359 hàm) | **26** | 20 |
| nhảy có nhãn / labelled jumps | 22 085 | 69 883 | **21 630** |
| số dòng / lines | 645 619 | **637 025** | 939 177 |
| thời gian / time | 11 s | **3 s** | 77 s |
| có dấu và không dấu / signed vs unsigned | phân biệt (`<`, `<u`) | in giống nhau | phân biệt (`>>> 0`) |

- Thua WABT: chậm hơn hơn 3 lần, chưa đọc được hàm bắt ngoại lệ, không đoán cấu trúc dữ liệu (`struct`). / We lose to WABT on speed, exceptions and struct guessing.
- Thua wasm2js: nhãn nhiều hơn chút, và mã của nó chạy lại được ngay, của mình thì không. / wasm2js has slightly fewer labels and its output runs.
- Hơn WABT: ít nhãn hơn 3 lần; `wasm-decompile` in phép xoay bit `rotl` thành `<<` như phép dịch, đọc mã băm hay mã hóa sẽ hiểu sai. / `wasm-decompile` prints a rotate as `<<`, which misreads hash and crypto code.
- So hai bản: chưa thấy công cụ mở nào ghép hàm `.wasm` khi mất tên để so. `twiggy diff` 0.8.0 so kích thước theo tên; với esbuild ở trên (không có tên) nó ra 8 262 dòng. / No open tool found that matches stripped wasm functions; twiggy compares sizes by name.
- Dòng dữ liệu: Wassail và Wasmati làm việc này sâu hơn về lý thuyết; mình chưa chạy được để so. / Wassail and Wasmati do data flow with stronger theory; not run for comparison yet.

## Bỏ sót gì / What it misses

- **Mới thử trên một bộ mã độc, gần như toàn máy đào CryptoNight** (mục trên). Mã độc kiểu khác thì chưa biết bắt được bao nhiêu. / Tested on one malware set, nearly all CryptoNight miners; other kinds are unknown.
- `vong-nhay` chỉ xét vòng nằm trong một hàm, nhiều nhất tám chỗ rẽ nhánh. Cắt vòng ra nhiều hàm, rắc thêm rẽ nhánh hay lệnh thừa thì qua mặt được. RandomX và thuật toán không nhảy kiểu này thì không thấy. / `vong-nhay` looks inside one function with few branches; padding or splitting evades it.
- `tron-bit` yếu với mã băm viết gọn trong vòng lặp. Trong gói mật mã: 7/8 gói hiệu chỉnh bị báo, nhưng 0/4 gói giữ riêng (as-sha256, as-chacha20poly1305, secp256k1-wasm, bcrypt); 2 trong 4 gói đó vẫn được nhận ra SHA-256 qua hằng số. / Weak on compact hash loops: 7/8 crypto packages on the tuning set, 0/4 on the held-out set.
- Người cố ý giấu thì giấu được: đổi lệnh tương đương, chẻ hàm, mã hóa chuỗi, đổi tên hàm nhập. [6] đã né được VirusTotal với 30/33 mẫu. / Anyone who tries to hide can: [6] fully evaded VirusTotal on 30 of 33 samples.
- Tên hàm nhập bị rút gọn thì không đoán được quyền: quá nửa tên trong tệp ở 51/133 gói. Mã độc cũng có thể nằm ở phần JavaScript đi kèm, thứ này không đọc. / Minified import names hide permissions, and the JavaScript next to the module is not read.
- Không tìm lỗ hổng, không kiểm tệp có hợp lệ về kiểu hay không. / No vulnerability search, no type validation.
- Lệnh sau WebAssembly 2.0 (luồng, ngoại lệ, gọi đuôi, SIMD nới lỏng) chỉ được bước qua; GC thì hàm chứa nó bị ghi là không đọc được. Component chưa đọc. / Post-2.0 instructions are only stepped over; GC functions are reported unread; components are not read.
- App Android, `.exe`, `.dll`: xem `soi-app/`. Firmware: chưa. / Apps and Windows files: see `soi-app/`. Firmware: not yet.

## Đã thử rồi bỏ / Tried and dropped

- Bản đầu của `vong-nhay` báo tới 96 trong 133 gói lành. Siết theo cỡ vùng, số lần đọc ghi, số rẽ nhánh và mật độ trộn thì còn 3. Lần siết này nhìn cả hai kho, nên với `vong-nhay` cột giữ riêng không còn là đo mù. / The first `vong-nhay` fired on 96 of 133 harmless packages, now 3; both sets were used, so its held-out column is not blind.
- Gọi gián tiếp với chỉ số nạp thẳng từ bộ nhớ (chỗ dễ bị chiếm theo [3]): 35/39 gói lành có, báo thế là vô ích. / Indirect calls indexed straight from memory: 35 of 39 harmless packages.
- Vòng lặp có nạp byte, xor, ghi byte mà không xét cùng chỗ: 26/39 gói. Siết lại thành `xor-tai-cho`. / The loose version of the xor loop.
- Từng mẩu chữ web đơn lẻ (`=>`, `document.`): 29/39 và 6/39 gói. Nay cần hai mẩu mạnh hơn. / Single web tokens.
- Bản đầu của `tron-bit` tính cả lệnh dời biến và quên SIMD nên sót Argon2, BLAKE3. Thấy điều đó trên kho giữ riêng cũ, nên kho đó bị gộp vào hiệu chỉnh và tải kho giữ riêng mới. / The first version missed SIMD; the old held-out set was spent finding that, so a new one was downloaded.

## Đã kiểm / Checks (`tests/soi-tep.test.js`, `tests/soi-tep-2.test.js`)

- Dãy lệnh khớp `src/tach.js`, vị trí byte khớp `wasm-objdump` của WABT; chạy tay thêm trên 76 tệp npm: 6 527 759 lệnh, không lệch chỗ nào. / Same instructions as `src/tach.js`, same offsets as WABT, also on 76 npm files by hand.
- Mẫu tự viết cho cả 8 dấu hiệu, kèm bản gần giống mà không được báo. / Hand-written samples for all 8, with near misses.
- 5 700 tệp hỏng: cắt ở mọi byte, đổi byte, rác, số đếm 4 tỉ, lồng 1 triệu khối, mã điều khiển màn hình trong tên. Không ném lỗi, không treo. Tệp phá 250 MB viết tay: lâu nhất 11 giây, 1,1 GB bộ nhớ. / Broken and hostile files: no throw, no hang.
- 38 lỗi cố ý trong mã đều bị bắt; lần đầu lọt 7, đã thêm ca (một lỗi thay bằng lỗi khác vì không đổi kết quả). / 38 planted faults caught; 7 slipped through at first.
- Ba công cụ mới: 31 lỗi cố ý đều bị bắt, 1 200 tệp hỏng mỗi lần chạy, hơn 20 000 tệp hỏng chạy tay. Lần đầu tệp hỏng làm ném lỗi ở 3 chỗ, đã vá. / The new tools: 31 planted faults caught, 1,200 broken files per run, over 20,000 by hand.
- So chéo với bộ soi thứ hai viết bằng @_x (nhánh `thuan`): nó chỉ ra ba lỗi ở đây, đã vá. Lỗi: nhầm biến 1 với 12 nên sót `xor-tai-cho`; mẩu web chép thêm vào đoạn nhỏ phía trước thì sót `web-giau`; 400 000 lệnh nạp nối nhau làm chạy quá 50 giây. Vá xong, 7 500 tệp tự sinh và 9 000 tệp hỏng: hai bộ báo y nhau (trừ `vong-nhay`, bộ kia chưa có). / A second inspector written in @_x (branch `thuan`) exposed three bugs here, now fixed: local 1 confused with 12, a small decoy segment hiding `web-giau`, and 50+ seconds on a chain of 400,000 loads. Both now agree on 7,500 generated and 9,000 broken files, except for `vong-nhay`, which the other lacks.
- Độ lệch địa chỉ từ 64 tới 127 (và các số có cùng dạng) từng bị `--xem` in sai; đã sửa và có bài thử. / Address offsets such as 87 used to print wrong in `--xem`; fixed and tested.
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
7. Sun et al., "WasmGuard: Enhancing Web Security through Robust Raw-Binary Detection of WebAssembly Malware", WWW 2025; bộ mẫu `Yuxia-Sun/WasmMal` trên GitHub. Mới đọc phần giới thiệu của bộ mẫu, chưa đọc cả bài. / Only the dataset's introduction was read.
