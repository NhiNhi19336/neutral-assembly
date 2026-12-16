// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Đóng gói bài thử x86-64 để chạy trên máy Windows thật (máy dựng gói không chạy được Windows).
//
//   node tools/goi-thu-windows.js <thư mục ra> [--os linux]
//
// Gói gồm các tệp .exe (bộ dịch x86-64 sinh ra, ghép bằng lld-link, chỉ gọi kernel32), cùng mô-đun ở dạng .wasm,
// goi.json (lệnh gọi, đều là số) và kiem-x64.js. Trên Windows chỉ cần Node: node kiem-x64.js <thư mục gói>.
// Mỗi .exe được chạy và so với chính mô-đun đó chạy bằng WebAssembly trên Node của máy ấy.
// --os linux: dựng cùng gói ở dạng ELF, để thử đường đóng gói ngay trên máy Linux x86-64.
"use strict";
const fs = require("fs");
const path = require("path");
const { assemble } = require("../src/ghep.js");
const X = require("../src/x64.js");
const B = require("../tests/x64/bai-thu.js");

const args = process.argv.slice(2), osIdx = args.indexOf("--os");
const OS = osIdx >= 0 ? args.splice(osIdx, 2)[1] : "windows";
const OUT = args[0];
if (!OUT || !["windows", "linux"].includes(OS)) { console.error("cách dùng: node tools/goi-thu-windows.js <thư mục ra> [--os linux]"); process.exit(2); }
if (fs.existsSync(OUT) && fs.readdirSync(OUT).length) { console.error(`${OUT} đã có tệp, hãy chọn thư mục trống`); process.exit(2); }
fs.mkdirSync(OUT, { recursive: true });

const E = 65536, read = f => fs.readFileSync(path.join(__dirname, "..", "vi-du", f), "utf8");
const GROW = "@0:5 1\n@0:1 co : 127\n@63 @11\n@0:1 mo_rong 127 : 127\n@32 0 @64 @11\n@0:1 ghi 127 127\n@32 0 @32 1 @54 2 0 @11\n@0:1 nap 127 : 127\n@32 0 @40 2 0 @11";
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
];

const bai = [];
let nCalls = 0;
for (const [ten, src, calls, extra] of SUITES) {
  const bytes = assemble(src).bytes, r = X.compile(bytes, { os: OS });
  const tmp = fs.mkdtempSync(path.join(require("os").tmpdir(), "atx-goi-"));
  const built = X.link(r.asm, OS, tmp), exe = ten + (OS === "windows" ? ".exe" : "");
  fs.copyFileSync(built, path.join(OUT, exe)); fs.chmodSync(path.join(OUT, exe), 0o755);
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.writeFileSync(path.join(OUT, ten + ".wasm"), bytes);
  bai.push({ ten, exe, wasm: ten + ".wasm", funcs: r.funcs, calls: calls.map(([n, a]) => [n, a.map(v => BigInt.asUintN(64, BigInt(v)).toString())]), ...extra });
  nCalls += calls.length;
}
fs.writeFileSync(path.join(OUT, "goi.json"), JSON.stringify({ ban: require("../package.json").version, os: OS, bai }));
fs.copyFileSync(path.join(__dirname, "kiem-x64.js"), path.join(OUT, "kiem-x64.js"));
console.log(`${bai.length} bài, ${nCalls} lệnh gọi, dạng ${OS === "windows" ? "PE (.exe)" : "ELF"} -> ${OUT}`);
