// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Mô-đun thử và dãy lệnh gọi cho bộ dịch x86-64, dùng chung bởi tests/x64.test.js (chạy trên Linux) và
// tools/goi-thu-windows.js (đóng gói để chạy trên Windows). Phần lớn chép từ tests/arm64.test.js, cùng hạt ngẫu nhiên.
"use strict";
const fs = require("fs");
const path = require("path");
const { u64, f32bits, f64bits } = require("../../tools/kiem-x64.js");

const V32 = [0, 1, 2, 3, 7, 31, 32, 33, 0x7f, 0x80, 0xff, 0x7fff, 0x8000, 0xffff, 0x10000, 0x7fffffff, 0x80000000, 0x80000001, 0xfffffffe, 0xffffffff, 0x12345678, 0xdeadbeef];
const V64 = [0n, 1n, 2n, 7n, 31n, 32n, 63n, 64n, 65n, 0xffn, 0x7fffffffn, 0x80000000n, 0xffffffffn, 0x100000000n, 0x123456789abcdef0n,
  0x7fffffffffffffffn, 0x8000000000000000n, 0x8000000000000001n, 0xfffffffffffffffen, 0xffffffffffffffffn, 0xdeadbeefcafebaben];
const BIN32 = [106, 107, 108, 109, 110, 111, 112, 113, 114, 115, 116, 117, 118, 119, 120, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79];
const BIN64 = [124, 125, 126, 127, 128, 129, 130, 131, 132, 133, 134, 135, 136, 137, 138];
const CMP64 = [81, 82, 83, 84, 85, 86, 87, 88, 89, 90];
const UN32 = [69, 103, 104, 105, 192, 193, 172, 173];                // i32 -> i32 hoặc i32 -> i64
const UN64 = [80, 121, 122, 123, 167, 194, 195, 196];
const RES = { 172: 126, 173: 126, 80: 127, 167: 127, 194: 126, 195: 126, 196: 126, 121: 126, 122: 126, 123: 126 };

function opModule() {
  const L = [];
  for (const op of BIN32) L.push(`@0:1 o${op} 127 127 : 127`, "@32 0 @32 1 @" + op, "@11");
  for (const op of BIN64) L.push(`@0:1 o${op} 126 126 : 126`, "@32 0 @32 1 @" + op, "@11");
  for (const op of CMP64) L.push(`@0:1 o${op} 126 126 : 127`, "@32 0 @32 1 @" + op, "@11");
  for (const op of UN32) L.push(`@0:1 o${op} 127 : ${RES[op] || 127}`, "@32 0 @" + op, "@11");
  for (const op of UN64) L.push(`@0:1 o${op} 126 : ${RES[op] || 126}`, "@32 0 @" + op, "@11");
  return L.join("\n");
}
function opCalls() {
  const c = [];
  for (const op of BIN32) for (const a of V32) for (const b of V32) c.push([`o${op}`, [a, b]]);
  for (const op of [...BIN64, ...CMP64]) for (const a of V64) for (const b of V64) c.push([`o${op}`, [a, b]]);
  for (const op of UN32) for (const a of V32) c.push([`o${op}`, [a]]);
  for (const op of UN64) for (const a of V64) c.push([`o${op}`, [a]]);
  return c;
}

const MEM = `
@0:5 1 2
@0:1 nap32 127 : 127
@32 0 @40 2 0 @11
@0:1 nap32_lech 127 : 127
@32 0 @40 2 4 @11
@0:1 nap8s 127 : 127
@32 0 @44 0 0 @11
@0:1 nap16u 127 : 127
@32 0 @47 1 0 @11
@0:1 nap64 127 : 126
@32 0 @41 3 0 @11
@0:1 nap32s64 127 : 126
@32 0 @52 2 0 @11
@0:1 ghi8 127 127
@32 0 @32 1 @58 0 0 @11
@0:1 ghi32 127 127
@32 0 @32 1 @54 2 0 @11
@0:1 ghi64 127 126
@32 0 @32 1 @55 3 0 @11
@0:1 ghi_lech_lon 127 127
@32 0 @32 1 @54 2 4294967295 @11
@0:1 co : 127
@63 @11
@0:1 mo_rong 127 : 127
@32 0 @64 @11
`;

const CTRL = `
@0:1 chon 127 127 127 : 127
@32 0 @32 1 @32 2 @27 @11
@0:1 nhanh 127 : 127
@2 64 @2 64 @2 64
  @32 0 @14 2 0 1 2
  @11 @65 10 @15
  @11 @65 20 @15
  @11 @65 30 @11
@0:1 neu 127 : 127
@32 0 @4 127 @65 1 @5 @65 2 @11 @11
@0:1 dem 127 : 127
@0:2 127
@3 64 @32 1 @65 1 @106 @33 1 @32 1 @32 0 @73 @13 0 @11 @32 1 @11
@0:1 de_quy 126 : 126
@32 0 @80 @4 126 @66 0 @5 @32 0 @32 0 @66 1 @125 @16 4 @124 @11 @11
@0:1 khong_den : 127
@0 @11
@0:1 sau 127 : 127
@32 0 @16 7 @11
@0:1 vo_tan 127 : 127
@32 0 @16 6 @11
@0:1 hai_kq 127 : 127 127
@32 0 @32 0 @65 1 @106 @11
@0:1 goi_hai 127 : 127
@32 0 @16 8 @107 @11
@0:1 toan_cuc 127 : 127
@35 0 @32 0 @106 @36 0 @35 0 @11
@0:6 127 1 100
`;
// Mọi lệnh nạp (12 mã) và ghi (7 mã): giá trị có bit dấu ở từng byte, địa chỉ sát mép bộ nhớ và lệch 1 byte.
const LD = { 40: [127, 4], 41: [126, 8], 44: [127, 1], 45: [127, 1], 46: [127, 2], 47: [127, 2], 48: [126, 1], 49: [126, 1], 50: [126, 2], 51: [126, 2], 52: [126, 4], 53: [126, 4] };
const ST = { 54: [127, 4], 55: [126, 8], 58: [127, 1], 59: [127, 2], 60: [126, 1], 61: [126, 2], 62: [126, 4] };
const ALIGN = { 1: 0, 2: 1, 4: 2, 8: 3 };
function memAll() {
  const L = ["@0:5 1 1"];
  for (const [op, [t, n]] of Object.entries(LD)) L.push(`@0:1 n${op} 127 : ${t}`, `@32 0 @${op} ${ALIGN[n]} 0`, "@11");
  for (const [op, [t, n]] of Object.entries(ST)) L.push(`@0:1 g${op} 127 ${t}`, `@32 0 @32 1 @${op} ${ALIGN[n]} 0`, "@11");
  // drop, local.tee, select có kiểu
  L.push("@0:1 tee 127 : 127", "@0:2 127", "@32 0 @34 1 @26 @32 1 @65 1 @106 @11");
  L.push("@0:1 chon64 126 126 127 : 126", "@32 0 @32 1 @32 2 @28 126 @11");
  return L.join("\n");
}

// Dãy lệnh gọi giả ngẫu nhiên (hạt cố định) chạy nối tiếp trên một phiên bản, để trạng thái bảng/bộ nhớ dồn lại
// qua nhiều lệnh. Node báo chung "null function or function signature mismatch" cho ô rỗng và sai chữ ký,
// nên khi so chỉ đòi x86-64 bẫy một trong hai; bài riêng ở dưới kiểm đúng loại.
function rng(seed) { let x = seed >>> 0 || 1; return () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x; }; }
const pick = (r, a) => a[r() % a.length];
const TIDX = [0, 0, 1, 1, 2, 2, 3, 3, 4, 5, 6, 7, 8, 9, 0x80000000, 0xffffffff];
const TN = [0, 0, 1, 1, 2, 3, 4, 5, 0xffffffff, 0x80000000];
function tableCalls(seed, n) {
  const r = rng(seed), I = () => pick(r, TIDX), N = () => pick(r, TN), X = () => r();
  const D = () => pick(r, [f64bits(1.5), f64bits(-0), 0x7ff4000000000001n, f64bits(1e308)]);
  const gen = [
    () => ["g_ii", [I(), X()]], () => ["g_ll", [BigInt(X()) << 20n, I()]], () => ["g_dd", [D(), I()]], () => ["g_v", [I()]],
    () => ["g_hai", [I(), X(), X()]], () => ["h_ii", [I(), X()]], () => ["h_hai", [I(), X(), X()]], () => ["h_dd", [D(), I()]], () => ["k_v", [I()]],
    () => ["rong0", [I()]], () => ["rong1", [I()]], () => ["rong2", [I()]], () => ["sao0", [I(), I()]], () => ["sao01", [I(), I()]],
    () => ["xoa0", [I()]], () => ["dat_nhan3", [I()]], () => ["dat_bon_hai2", [I()]], () => ["co0", []], () => ["co1", []], () => ["co2", []],
    () => ["noi0", [N(), r() & 1]], () => ["noi1", [N()]], () => ["noi2", [N()]], () => ["dien0", [I(), N()]], () => ["dienrong1", [I(), N()]],
    () => ["chep00", [I(), I(), N()]], () => ["chep01", [I(), I(), N()]], () => ["nap4", [I(), I(), N()]], () => ["nap5", [I(), I(), N()]],
    () => ["nap0", [I(), I(), N()]], () => ["nap6", [I(), I(), N()]], () => ["bo4", []], () => ["bo5", []],
  ];
  return Array.from({ length: n }, () => pick(r, gen)());
}
const TBL = () => fs.readFileSync(path.join(__dirname, "..", "arm64", "bang-ham-khac.lenh"), "utf8");
const BULK = () => fs.readFileSync(path.join(__dirname, "..", "arm64", "bo-nho-khoi-khac.lenh"), "utf8");
const BIDX = [0, 1, 2, 5, 9, 16, 17, 100, 65530, 65531, 65535, 65536, 65537, 0x80000000, 0xffffffff];
function bulkCalls(seed, n) {
  const r = rng(seed), A = () => pick(r, BIDX), N = () => pick(r, [0, 1, 2, 3, 5, 6, 7, 16, 0xffffffff]);
  const gen = [
    () => ["dien", [A(), r(), N()]], () => ["chep", [A(), A(), N()]], () => ["chep", [16, 17, 7]], () => ["chep", [17, 16, 7]],
    () => ["nap1", [A(), r() % 7, N()]], () => ["nap0", [A(), 0, r() % 2]], () => ["nap2", [A(), r() % 2, r() % 2]], () => ["bo1", []], () => ["bo0", []],
    () => ["doc", [pick(r, [0, 16, 17, 20, 65530, 65532, 65533])]], () => ["doc8", [pick(r, [9, 16, 65528, 65529])]],
  ];
  return Array.from({ length: n }, () => pick(r, gen)());
}
// chép bảng chồng lấn hai chiều trên trạng thái ban đầu [cong1, nhan3, cong5, rỗng], rồi gọi thử từng ô để thấy kết quả
const TPROBE = [["chep00", [1, 0, 3]], ["g_ii", [1, 5]], ["g_ii", [2, 5]], ["g_ll", [5, 3]],
  ["chep00", [0, 1, 3]], ["g_ii", [0, 5]], ["g_ii", [1, 5]], ["g_ll", [5, 2]], ["g_ii", [3, 5]]];

// Bên x86-64 một externref là số 64 bit do bên ngoài đưa vào (0 = null); bên Node là đối tượng H(k). Số 2^63 và
// 2^64 - 1 có mặt để thấy ngay nếu chỗ nào chỉ chép 32 bit thấp. Bảng 0 trần 8, bảng 2 không trần, bảng 3 đầy sẵn.
const XREF = () => fs.readFileSync(path.join(__dirname, "..", "arm64", "tham-chieu-ngoai.lenh"), "utf8");
const XH = [0, 0, 1, 2, 3, 0x7fffffff, 0x100000000, 1n << 63n, (1n << 64n) - 1n];
const XI = [0, 0, 1, 1, 2, 3, 4, 5, 7, 8, 0x80000000, 0xffffffff];
function xrefCalls(seed, n) {
  const r = rng(seed), h = () => pick(r, XH), I = () => pick(r, XI), N = () => pick(r, TN), c = () => pick(r, [0, 0, 1, 2, 0x80000000]);
  const gen = [
    () => ["id", [h()]], () => ["la_rong", [h()]], () => ["doi", [h(), h()]], () => ["chon", [h(), h(), c()]], () => ["chon_rong", [h(), c()]],
    () => ["khoi", [h(), h(), c()]], () => ["neu", [h(), c()]], () => ["cuc_bo", []], () => ["cuc_bo_dat", [h()]],
    () => ["g_dat", [h()]], () => ["g_lay", []], () => ["g_hang", []], () => ["gian_tiep", [h(), I()]], () => ["gian_tiep_rong", [h(), I()]],
    () => ["dat", [I(), h()]], () => ["dat", [I(), h()]], () => ["lay", [I()]], () => ["lay", [I()]], () => ["rong", [I()]], () => ["xoa", [I()]],
    () => ["noi", [h(), N()]], () => ["noi_rong", [N()]], () => ["so_o", []], () => ["dien", [I(), h(), N()]], () => ["chep", [I(), I(), N()]],
    () => ["nap", [I(), I(), N()]], () => ["bo", []], () => ["nap7", [I(), I(), N()]], () => ["doi_trai", []],
    () => ["noi2", [h(), N()]], () => ["lay2", [I()]], () => ["so2", []], () => ["dat3", [I(), h()]], () => ["lay3", [I()]], () => ["noi3", [h(), N()]],
    () => ["chep30", [I(), I(), N()]], () => ["chep03", [I(), I(), N()]], () => ["chep20", [I(), I(), N()]],
  ];
  return Array.from({ length: n }, () => pick(r, gen)());
}
const BIG = 1n << 63n, ALL1 = (1n << 64n) - 1n;
// dãy viết tay: mỗi khúc kết thúc bằng một bẫy (bẫy thì phiên bản làm lại từ đầu), giá trị mong đợi ghi bên phải
const XFIXED = [
  [["id", [0]], "0"], [["id", [BIG]], String(BIG)], [["id", [ALL1]], String(ALL1)], [["la_rong", [0]], "1"], [["la_rong", [0x100000000]], "0"],
  [["doi", [1, ALL1]], `${ALL1},1`], [["chon", [1, 2, 1]], "1"], [["chon", [1, 2, 0]], "2"], [["chon", [1, 2, 0x80000000]], "1"],
  [["chon_rong", [9, 0]], "0"], [["chon_rong", [9, 5]], "9"], [["khoi", [3, 4, 1]], "3"], [["khoi", [3, 4, 0]], "4"], [["neu", [6, 0]], "0"], [["neu", [BIG, 7]], String(BIG)],
  [["cuc_bo", []], "2"], [["cuc_bo_dat", [8]], "8"], [["g_lay", []], "0"], [["g_dat", [ALL1]], ""], [["g_lay", []], String(ALL1)], [["g_hang", []], "1"],
  [["gian_tiep", [12, 0]], "12"], [["gian_tiep_rong", [0, 1]], "1"], [["gian_tiep_rong", [BIG, 1]], "0"], [["gian_tiep", [12, 1]], "bẫy sig"],
  [["g_lay", []], "0"], [["gian_tiep", [12, 2]], "bẫy sig"], [["gian_tiep_rong", [0, 0]], "bẫy sig"], [["gian_tiep", [12, 3]], "bẫy table"],
  [["gian_tiep", [12, 0xffffffff]], "bẫy table"],
  [["so_o", []], "4"], [["dat", [3, ALL1]], ""], [["lay", [3]], String(ALL1)], [["rong", [3]], "0"], [["rong", [2]], "1"],
  [["noi", [BIG, 4]], "4"], [["noi", [5, 1]], "4294967295"], [["noi", [5, 0]], "8"], [["lay", [7]], String(BIG)], [["lay", [4]], String(BIG)],
  [["dien", [6, 30, 2]], ""], [["lay", [7]], "30"], [["lay", [5]], String(BIG)], [["doi_trai", []], ""], [["lay", [2]], String(ALL1)], [["lay", [7]], "0"], [["lay", [6]], "30"],
  [["chep", [0, 5, 3]], ""], [["lay", [0]], "30"], [["lay", [1]], "30"], [["lay", [2]], "0"], [["chep", [1, 0, 7]], ""], [["lay", [7]], "30"],
  [["dien", [8, 1, 0]], ""], [["chep", [8, 0, 0]], ""], [["lay", [8]], "bẫy table"],
  [["dat", [0, 77]], ""], [["nap", [0, 1, 2]], ""], [["lay", [0]], "0"], [["lay", [2]], "0"], [["nap", [3, 2, 1]], ""], [["nap", [3, 3, 0]], ""], [["bo", []], ""],
  [["nap", [0, 0, 0]], ""], [["nap7", [4, 0, 0]], ""], [["nap7", [0, 0, 1]], "bẫy table"],
  [["nap", [0, 3, 1]], "bẫy table"], [["bo", []], ""], [["nap", [0, 0, 1]], "bẫy table"], [["dien", [3, 1, 2]], "bẫy table"],
  [["lay3", [1]], "0"], [["dat3", [1, BIG]], ""], [["noi3", [1, 1]], "4294967295"], [["noi3", [1, 0]], "2"], [["dat", [0, 9]], ""], [["dat", [1, 10]], ""],
  [["chep30", [2, 0, 2]], ""], [["lay", [3]], String(BIG)], [["chep03", [0, 0, 2]], ""], [["lay3", [0]], "9"], [["lay3", [1]], "10"], [["chep03", [1, 0, 2]], "bẫy table"],
  [["so2", []], "0"], [["lay2", [0]], "bẫy table"], [["noi2", [BIG, 3]], "0"], [["noi2", [0, 65533]], "3"], [["so2", []], "65536"], [["lay2", [2]], String(BIG)],
  [["lay2", [3]], "0"], [["chep20", [0, 1, 2]], ""], [["lay", [0]], String(BIG)], [["lay", [1]], String(BIG)], [["chep20", [0, 65535, 2]], "bẫy table"],
];

// Mỗi lệnh số thực được bọc trong một hàm nhận và trả BIT (i32/i64, đổi bằng reinterpret), để Node không làm
// mất tải của NaN khi đổi sang số JavaScript. Đặc tả WebAssembly để NaN ra là "không tất định": khi kết quả
// là NaN, chỉ đòi (a) x86-64 cũng ra NaN, (b) nếu mọi NaN vào đều chuẩn (hoặc không có NaN vào) thì NaN ra
// chuẩn, (c) nếu không thì NaN ra có bit yên. abs, neg, copysign thì phải khớp đúng từng bit.
const Q = require("../arm64/quet-so-thuc.js");
const FOPS = [];
{
  const add = (code, ins, out) => FOPS.push({ code, ins, out });
  for (let c = 139; c <= 145; c++) add(c, [125], 125);
  for (let c = 146; c <= 152; c++) add(c, [125, 125], 125);
  for (let c = 153; c <= 159; c++) add(c, [124], 124);
  for (let c = 160; c <= 166; c++) add(c, [124, 124], 124);
  for (let c = 91; c <= 96; c++) add(c, [125, 125], 127);
  for (let c = 97; c <= 102; c++) add(c, [124, 124], 127);
  [[168, 125, 127], [169, 125, 127], [170, 124, 127], [171, 124, 127], [174, 125, 126], [175, 125, 126], [176, 124, 126], [177, 124, 126],
    [178, 127, 125], [179, 127, 125], [180, 126, 125], [181, 126, 125], [182, 124, 125],
    [183, 127, 124], [184, 127, 124], [185, 126, 124], [186, 126, 124], [187, 125, 124]].forEach(([c, i, o]) => add(c, [i], o));
  [[125, 127], [125, 127], [124, 127], [124, 127], [125, 126], [125, 126], [124, 126], [124, 126]].forEach(([i, o], k) => add("252:" + k, [i], o));
}
const BITT = t => t === 125 ? 127 : t === 124 ? 126 : t;
const fname = o => "f" + String(o.code).replace(":", "_");
function fopsSrc(list) {
  return list.map(o => [
    `@0:1 ${fname(o)} ${o.ins.map(BITT).join(" ")} : ${BITT(o.out)}`,
    o.ins.map((t, j) => `@32 ${j}` + (t === 125 ? " @190" : t === 124 ? " @191" : "")).join(" ") + ` @${o.code}` + (o.out === 125 ? " @188" : o.out === 124 ? " @189" : ""),
    "@11"].join("\n")).join("\n");
}
const fval = (() => {
  const r = (seed, W) => { let s = BigInt(seed); return () => { s = (s * 6364136223846793005n + 1442695040888963407n) & ((1n << 64n) - 1n); return W === 32 ? s >> 32n : s; }; };
  const g32 = r(101, 32), g64 = r(103, 64), gi = r(107, 64), pick = (base, g, n) => base.concat(Array.from({ length: n }, g));
  const ints = pick(Q.INTS, gi, 10);
  return { 125: pick(Q.F32, g32, 10), 124: pick(Q.F64, g64, 10), 126: ints, 127: [...new Set(ints.map(v => v & 0xffffffffn))] };
})();
function fcalls(o) {
  const vs = o.ins.map(t => fval[t]);
  if (vs.length === 1) return vs[0].map(a => [fname(o), [a]]);
  const out = []; for (const a of vs[0]) for (const b of vs[1]) out.push([fname(o), [a, b]]); return out;
}
module.exports = { V32, V64, BIN32, BIN64, CMP64, UN32, UN64, RES, opModule, opCalls, MEM, CTRL, LD, ST, ALIGN, memAll, rng, pick, TIDX, TN, tableCalls, TBL, BULK, BIDX, bulkCalls, TPROBE, XREF, XH, XI, xrefCalls, BIG, ALL1, XFIXED, Q, FOPS, BITT, fname, fopsSrc, fval, fcalls };
