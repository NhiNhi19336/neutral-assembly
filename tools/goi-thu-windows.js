// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Đóng gói bài thử x86-64 để chạy trên máy Windows thật (máy dựng gói không chạy được Windows).
//
//   node tools/goi-thu-windows.js <thư mục ra> [--os linux]
//
// Gói gồm các tệp .exe (bộ dịch x86-64 sinh ra, ghép bằng lld-link, chỉ gọi kernel32), cùng mô-đun ở dạng .wasm,
// goi.json (lệnh gọi, đều là số), kiem-x64.js và HUONG-DAN.txt (cách chạy, gõ từng lệnh). Trên Windows chỉ cần Node: node kiem-x64.js <thư mục gói>.
// Mỗi .exe được chạy và so với chính mô-đun đó chạy bằng WebAssembly trên Node của máy ấy.
// --os linux: dựng cùng gói ở dạng ELF, để thử đường đóng gói ngay trên máy Linux x86-64.
"use strict";
const fs = require("fs");
const path = require("path");
const { assemble } = require("../src/ghep.js");
const X = require("../src/x64.js");
const B = require("../tests/x64/bai-thu.js");
const SD = require("../tests/simd-du.js");
const WX = require("../tests/x64/wasi.js");

const args = process.argv.slice(2), osIdx = args.indexOf("--os");
const OS = osIdx >= 0 ? args.splice(osIdx, 2)[1] : "windows";
const OUT = args[0];
if (!OUT || !["windows", "linux"].includes(OS)) { console.error("cách dùng: node tools/goi-thu-windows.js <thư mục ra> [--os linux]"); process.exit(2); }
if (fs.existsSync(OUT) && fs.readdirSync(OUT).length) { console.error(`${OUT} đã có tệp, hãy chọn thư mục trống`); process.exit(2); }
fs.mkdirSync(OUT, { recursive: true });

const E = 65536, read = f => fs.readFileSync(path.join(__dirname, "..", "vi-du", f), "utf8");
const GROW = "@0:5 1\n@0:1 co : 127\n@63 @11\n@0:1 mo_rong 127 : 127\n@32 0 @64 @11\n@0:1 ghi 127 127\n@32 0 @32 1 @54 2 0 @11\n@0:1 nap 127 : 127\n@32 0 @40 2 0 @11";
const DU_SRC = fs.readFileSync(path.join(__dirname, "..", "tests", "arm64", "wasi-du.lenh"), "utf8");
const fmeta = Object.fromEntries(B.FOPS.map(o => [B.fname(o), { ins: o.ins, out: o.out, code: o.code }]));
// [tên, mã nguồn .lenh, lệnh gọi, thêm]
const SUITES = [
  ["so-nguyen", B.opModule(), B.opCalls()],
  ["bo-nho", B.MEM, [["ghi64", [8, 0x8000000000000081n]], ["nap8s", [8]], ["nap16u", [8]], ["nap64", [8]], ["ghi32", [E - 4, 0xdeadbeef]], ["nap32", [E - 4]],
    ["nap32", [E - 3]], ["nap64", [E - 7]], ["nap32", [0xffffffff]], ["ghi_lech_lon", [1, 5]], ["co", []], ["mo_rong", [1]], ["ghi32", [2 * E - 4, 7]],
    ["nap32", [2 * E - 4]], ["nap32", [2 * E - 3]], ["mo_rong", [0xffffffff]], ["co", []]]],
  ["bo-nho-tung-trang", GROW, [["ghi", [8, 5]], ["nap", [8]], ["co", []], ["mo_rong", [1]], ["ghi", [2 * E - 4, 7]], ["nap", [2 * E - 4]],
    ["mo_rong", [3]], ["ghi", [5 * E - 4, 9]], ["nap", [5 * E - 4]], ["mo_rong", [251]], ["mo_rong", [0]], ["ghi", [256 * E - 4, 3]],
    ["nap", [256 * E - 4]], ["nap", [256 * E - 3]], ["nap", [E - 4]]]],
  // trần mặc định 256 trang: Node không có trần này nên chỉ so với kết quả ghi tay
  ["tran-256-trang", GROW, [["mo_rong", [255]], ["mo_rong", [1]], ["co", []]], { chi_mong: true, mong: [[0, "1"], [1, "4294967295"], [2, "256"]] }],
  ["nap-ghi", B.memAll(), (() => { const c = []; for (const [op, [t, n]] of Object.entries(B.ST)) for (const a of [0, E - n, E - n + 1, E]) {
    c.push([`g${op}`, [a, t === 127 ? 0x8384f5f6 : 0x8182838485868788n]]); for (const [lop, [, ln]] of Object.entries(B.LD)) if (ln <= n) c.push([`n${lop}`, [a]]); } return c; })()],
  ["re-nhanh", B.CTRL, [["chon", [5, 6, 0x80000000]], ["nhanh", [2]], ["nhanh", [0xffffffff]], ["neu", [7]], ["dem", [1000]], ["de_quy", [100]],
    ["de_quy", [3000]], ["khong_den", []], ["hai_kq", [41]], ["goi_hai", [9]], ["toan_cuc", [5]], ["vo_tan", [1]], ["toan_cuc", [1]]]],
  ["bang-ham", B.TBL(), [].concat(B.TPROBE, ...[1, 2, 3, 4, 5].map(s => B.tableCalls(s * 7919, 80))), { mong: B.TPROBE.map((_, k) => [k, ["", "6", "15", "10", "", "6", "15", "10", "bẫy sig"][k]]) }],
  ["tham-chieu-ngoai", B.XREF(), B.XFIXED.map(x => x[0]).concat(...[1, 2, 3].map(s => B.xrefCalls(s * 6151, 80))), { mong: B.XFIXED.map((x, k) => [k, x[1]]) }],
  ["bo-nho-khoi", B.BULK(), [].concat(...[1, 2, 3, 4, 5].map(s => B.bulkCalls(s * 104729, 60)))],
  ["so-thuc", B.fopsSrc(B.FOPS), B.FOPS.flatMap(B.fcalls), { meta: fmeta }],
  ["vi-du-fibonacci", read("fibonacci.lenh"), [["fib", [0]], ["fib", [1]], ["fib", [30]]], { mong: [[2, "832040"]] }],
  ["vi-du-giai-thua", read("giai-thua.lenh"), [["giai_thua", [0]], ["giai_thua", [20]], ["giai_thua", [21]]]],
  ["vi-du-bang-ham", read("bang-ham.lenh"), [["goi", [0, 5]], ["nap", [1]], ["goi", [1, 5]], ["goi", [2, 5]], ["chep", [0, 1, 2]], ["goi", [0, 5]], ["dat", [3]], ["goi", [3, 5]]]],
  // SIMD: 184 lệnh làn số nguyên (so từng bit), 52 lệnh làn số thực quét mẫu biên (so theo luật NaN)
  ["simd-so-nguyen", SD.VEC.src, SD.vecCalls(7, 6).concat(SD.vecEdgeCalls())],
  ["simd-so-thuc", SD.VECF.src, ...(() => { const g = SD.vecGridF(); return [g.calls, { vmeta: g.meta.map(m => ({ ref: m.f.op.ref, iw: m.f.shape === "f64x2" ? 64 : 32,
    nin: m.f.op.pop.length, a: m.a.map(String), b: m.b.map(String), at: m.at })) }]; })()],
  // WASI: chương trình chạy trọn (so mã thoát, stdout, stderr với node:wasi trên cùng máy)
  ["wasi-xin-chao", read("xin-chao-wasi.lenh"), [], { wasi: "chuong-trinh", args: [] }],
  ["wasi-doi-so", read("doi-so-wasi.lenh"), [], { wasi: "chuong-trinh", args: ["mot", "một hai", 'a"b', "\\x\\"] }],
  // WASI đủ 46 hàm ở chế độ gọi, fd 2 là tệp thường, thiết bị ký tự (NUL), ống; bỏ ổ cắm và proc_raise (node:wasi sập
  // hoặc tiến trình chết), xem docs/WASI.md
  ...[["tep", "file", "file"], ["nul", "null", "null"], ["ong", "pipe", "fifo"]].map(([t, fd2, k]) => [`wasi-46-${t}`, DU_SRC, WX.stdioDuCalls(k).c.filter(([n]) => !/^w_(sock_|proc_)/.test(n)),
    { wasi: "goi", fd2 }]),
];

// Bài WASI chế độ gọi: chạy bản Linux x86-64 (đã khớp Node và ARM64 ở bài thử) trên máy dựng gói để có giá trị đối chiếu.
// lin: kết quả bản Linux; chỗ khác Node mà Windows ra đúng như bản Linux là chỗ đã biết (docs/WASI.md: Node 22 theo cờ Linux,
// trả lỗi khác đặc tả...). bo_node: poll_oneoff với mốc tuyệt đối làm node:wasi treo, bên Node bỏ lệnh gọi đó và các lệnh đọc
// ngay sau. biet: chỗ bản Windows cố ý khác (docs/X64.md).
function wasiRef(bytes, calls, fd2) {
  const K = require("./kiem-x64.js"), tmp = fs.mkdtempSync(path.join(require("os").tmpdir(), "atx-goi-"));
  const r = X.compile(bytes, { mode: "goi" }), b = { elf: X.link(r.asm, "linux", tmp), funcs: r.funcs }, x = K.runDuX(b, calls, fd2, tmp);
  fs.rmSync(tmp, { recursive: true, force: true });
  if (x.code !== 0 || x.xs.length !== calls.length) throw new Error("bản Linux của bài WASI không chạy xong");
  const mem = new Map(), skip = [], biet = [];
  calls.forEach(([n, a], i) => {
    if (n === "ghi32") mem.set(a[0], a[1]);
    else if (n === "w_poll_oneoff" && ((mem.get(a[0] + 40) || 0) & 1)) { skip.push(i); for (let k = i + 1; k < calls.length && /^doc/.test(calls[k][0]); k++) skip.push(k); }
    if (n === "w_fd_fdstat_set_flags" && a[0] === 2 && (a[1] & 31)) biet.push([i, "52", "Windows không đổi được chế độ chặn"]);
    if ((n === "w_fd_sync" || n === "w_fd_datasync") && a[0] === 2 && fd2 === "null") biet.push([i, "0", "NUL: xong ngay"]);
    if (n === "w_fd_seek" && a[0] === 2 && fd2 === "null" && String(a[1]).startsWith("-")) biet.push([i, "28", "NUL: lùi về âm, Windows từ chối (POSIX cho phép)"]);
  });
  return { lin: x.xs, bo_node: skip.map(i => [i, x.xs[i]]), biet };
}
const bai = [];
let nCalls = 0;
for (const [ten, src, calls, extra] of SUITES) {
  const bytes = assemble(src).bytes, r = X.compile(bytes, { os: OS, mode: extra && extra.wasi === "goi" ? "goi" : undefined });
  const tmp = fs.mkdtempSync(path.join(require("os").tmpdir(), "atx-goi-"));
  const built = X.link(r.asm, OS, tmp), exe = ten + (OS === "windows" ? ".exe" : "");
  fs.copyFileSync(built, path.join(OUT, exe)); fs.chmodSync(path.join(OUT, exe), 0o755);
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.writeFileSync(path.join(OUT, ten + ".wasm"), bytes);
  if (extra && extra.wasi === "goi") Object.assign(extra, wasiRef(bytes, calls, extra.fd2));
  bai.push({ ten, exe, wasm: ten + ".wasm", funcs: r.funcs, wide: r.wide, calls: extra && extra.wasi ? calls : calls.map(([n, a]) => [n, a.map(v => BigInt.asUintN(64, BigInt(v)).toString())]), ...extra });
  nCalls += calls.length || 1;
}
fs.writeFileSync(path.join(OUT, "goi.json"), JSON.stringify({ ban: require("../package.json").version, os: OS, bai }));
fs.copyFileSync(path.join(__dirname, "kiem-x64.js"), path.join(OUT, "kiem-x64.js"));
// hướng dẫn viết không dấu để cửa sổ cmd trang mã nào cũng đọc được
fs.writeFileSync(path.join(OUT, "HUONG-DAN.txt"), `Goi thu @_x x86-64 tren Windows (ban ${require("../package.json").version})

Can: Node (ban nao tu 18 tro len). Khong can cai them gi.

1. Giai nen ca thu muc, vi du ra D:\\goi-thu-x64
2. Mo cmd (Command Prompt), go mot dong (sua duong dan Node neu khac):
   D:\\node-v26.15.0-win-x64\\node.exe D:\\goi-thu-x64\\kiem-x64.js D:\\goi-thu-x64 > D:\\goi-thu-x64\\ket-qua.txt
3. Doi vai phut (khong in gi ra man hinh, ket qua ghi vao ket-qua.txt).
   Mo ket-qua.txt bang Notepad. Dong cuoi "Tat ca khop Node (...)" la dat.
   Co dong "KHAC" thi gui lai ca tep ket-qua.txt.

Gom ${bai.length} bai:
- so nguyen, so thuc, bo nho, re nhanh, bang ham, vi du: so voi Node, nhu ban truoc.
- simd-so-nguyen, simd-so-thuc: lenh SIMD dich sang SSE den 4.2 (chip Ivy Bridge co du).
- wasi-xin-chao, wasi-doi-so: chuong trinh WASI chay tron, so ma thoat va chu in ra.
- wasi-46-tep, wasi-46-nul, wasi-46-ong: du 46 ham WASI goi tung ham, fd 2 la tep, NUL, ong.
  Ben so sanh la node:wasi tren chinh may Windows nay. Cho nay co the KHAC that, vi day la
  lan dau chay tren Windows that; ket qua gui lai giup sua cho dung.

Moi tep .exe do bo dich x86-64 cua @_x sinh ra tu tep .wasm cung ten. Cac .exe chi goi
kernel32.dll (doc/ghi dau vao dau ra chuan, xin bo nho, thoat; bai WASI them dong ho, thong tin
tep, doi kich thuoc tep; 3 bai wasi-46 them bcrypt.dll de lay so ngau nhien). Khong dung mang. Bai wasi-46-tep tao tep tam trong thu muc %TEMP%
(chu "0123456789"), kiem-x64.js xoa khi xong. Tep chua ky so nen Windows Defender hoac
SmartScreen co the hoi; neu bi chan, dung tat bao ve, chi can bao lai.
`);
console.log(`${bai.length} bài, ${nCalls} lệnh gọi, dạng ${OS === "windows" ? "PE (.exe)" : "ELF"} -> ${OUT}`);
