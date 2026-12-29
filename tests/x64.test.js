// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Bộ dịch x86-64 (src/x64.js): dịch .lenh ra hợp ngữ x86-64, LLVM (clang + ld.lld) ghép thành tệp ELF, chạy thẳng trên
// máy Linux x86-64 rồi so từng kết quả với cùng mô-đun chạy bằng WebAssembly trên Node. Cách so giống bài ARM64
// (tests/arm64.test.js), dùng lại các mô-đun thử ở tests/arm64/. Thêm hai bước riêng cho x86-64:
//   1. mọi lệnh máy trong tệp đã ghép phải nằm trong danh sách lệnh chip Ivy Bridge (i5-3230M) có;
//   2. bản Windows (PE) được ghép và kiểm cấu trúc (chỉ nhập kernel32, thêm bcrypt khi có random_get), nhưng KHÔNG chạy
//      được ở đây; phần riêng của Windows chạy thử bằng kernel32 giả (mục 6, 7).
// Máy không phải Linux x86-64 hoặc thiếu clang/ld.lld thì các bài cần chạy được bỏ qua và ghi rõ lý do.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const cp = require("child_process");
const { assemble } = require("../src/ghep.js");
const X = require("../src/x64.js");

const ROOT = path.join(__dirname, "..");
const has = c => process.env.PATH.split(path.delimiter).some(d => fs.existsSync(path.join(d, c)));
const LLVM = has("clang") && has("ld.lld");
const RUN = process.platform === "linux" && process.arch === "x64";
const skipLLVM = LLVM ? false : "thiếu clang hoặc ld.lld";
const skipRun = !LLVM ? skipLLVM : RUN ? false : "cần máy Linux x86-64 để chạy tệp ELF";
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "atx-x64-"));
let nTmp = 0;
const newDir = () => { const d = path.join(TMP, String(nTmp++)); fs.mkdirSync(d); return d; };
const BUILT = [];                                   // mọi tệp ELF đã ghép (bài kiểm tập lệnh đọc lại hết)
const linkElf = asm => { const f = X.link(asm, "linux", newDir()); BUILT.push(f); return f; };
function build(src, opts) {
  const bytes = typeof src === "string" ? assemble(src).bytes : src, r = X.compile(bytes, opts);
  return { bytes, elf: linkElf(r.asm), funcs: r.funcs, asm: r.asm, wide: r.wide };
}

const K = require("../tools/kiem-x64.js");
const { u64, f32bits, f64bits, runX, show, compare } = K;
const B = require("./x64/bai-thu.js");
const { V32, V64, BIN32, BIN64, CMP64, UN32, UN64, RES, opModule, opCalls, MEM, CTRL, LD, ST, memAll, rng, pick, TIDX, TN, tableCalls, TBL, BULK, BIDX,
  bulkCalls, TPROBE, XREF, xrefCalls, XFIXED, BIG, ALL1, FOPS, fname, fopsSrc, fcalls } = B;
// so một danh sách lệnh số thực: mỗi lệnh gọi với mọi giá trị biên (cách so NaN xem fcompare trong tools/kiem-x64.js)
const fcompare = (b, list) => K.fcompare(b, list.flatMap(fcalls), Object.fromEntries(list.map(o => [fname(o), o])));
// làm hỏng hợp ngữ rồi chạy lại: bài so phải thấy khác Node (hoặc chương trình sập)
function caught(b, calls, asm) {
  assert.notEqual(asm, b.asm, "không tìm thấy chỗ để làm hỏng");
  const elf = X.link(asm, "linux", newDir());       // ghép phải được: lỗi ghép không tính là "bắt được"
  try { return compare({ ...b, elf }, calls).bad.length > 0; } catch { return true; }
}

// ---------------- 1. số nguyên ----------------

let OPS = null;
const ops = () => OPS || (OPS = build(opModule()));

test("66 lệnh số nguyên i32/i64 với giá trị biên: x86-64 khớp Node, kể cả bẫy chia 0 và tràn", { skip: skipRun, timeout: 300000 }, (t) => {
  const r = compare(ops(), opCalls());
  assert.deepEqual(r.bad.slice(0, 10), []);
  assert.ok(r.n > 8000, `chỉ có ${r.n} lệnh gọi`);
  const traps = r.x.filter(x => x.trap);
  assert.ok(traps.some(x => x.trap === "div0") && traps.some(x => x.trap === "overflow"), "phải có cả bẫy chia 0 và bẫy tràn");
  t.diagnostic(`${r.n} lệnh gọi`);
});

test("kết quả i32 luôn có 32 bit cao bằng 0 (x86-64 ghi đủ 8 byte)", { skip: skipRun }, () => {
  const b = ops(), calls = [];
  for (const op of BIN32) calls.push([`o${op}`, [0xffffffff, 0xffffffff]], [`o${op}`, [0x80000000, 3]]);
  for (const op of [...CMP64.map(o => [o, 2]), [80, 1], [167, 1]]) calls.push([`o${op[0]}`, op[1] === 2 ? [u64(-1), 1] : [u64(-1)]]);
  for (const op of UN32.filter(o => !RES[o])) calls.push([`o${op}`, [0xffffffff]], [`o${op}`, [0x80000000]]);
  for (const x of runX(b, calls)) if (!x.trap) assert.ok(x.vals[0] <= 0xffffffffn, `giá trị ${x.vals[0].toString(16)}`);
});

// ---------------- 2. bộ nhớ, rẽ nhánh, gọi hàm, bẫy ----------------
test("bộ nhớ: nạp/ghi mọi cỡ, kiểm biên sát mép (lệch 1 byte), độ lệch lớn không quay vòng, memory.grow trong và quá trần", { skip: skipRun }, () => {
  const b = build(MEM), E = 65536;
  const calls = [
    ["ghi64", [8, 0x8000000000000081n]], ["nap8s", [8]], ["nap16u", [8]], ["nap32", [8]], ["nap64", [8]], ["nap32s64", [12]],
    ["ghi32", [E - 4, 0xdeadbeef]], ["nap32", [E - 4]], ["nap32", [E - 3]], ["nap32_lech", [E - 8]], ["nap32_lech", [E - 7]],
    ["nap64", [E - 8]], ["nap64", [E - 7]], ["ghi8", [E - 1, 0x1ff]], ["nap8s", [E - 1]], ["ghi8", [E, 1]],
    ["nap32", [0xffffffff]], ["nap32", [0x80000000]], ["ghi_lech_lon", [1, 5]], ["ghi_lech_lon", [0xffffffff, 5]],
    ["co", []], ["mo_rong", [0]], ["mo_rong", [1]], ["co", []], ["ghi32", [2 * E - 4, 7]], ["nap32", [2 * E - 4]], ["nap32", [2 * E - 3]],
    ["mo_rong", [1]], ["mo_rong", [0xffffffff]], ["co", []],
  ];
  const r = compare(b, calls);
  assert.deepEqual(r.bad, []);
  assert.ok(r.x.filter(x => x.trap === "oob").length >= 8);
});

test("mọi lệnh nạp/ghi (19 mã) ở giữa, sát mép và lệch 1 byte; drop, local.tee, select có kiểu", { skip: skipRun, timeout: 120000 }, () => {
  const b = build(memAll()), E = 65536, calls = [];
  const pat = 0x8182838485868788n;
  for (const [op, [t, n]] of Object.entries(ST)) {
    for (const a of [0, 100, E - n, E - n + 1, E - 1, E, 0xffffffff]) {
      calls.push([`g${op}`, [a, t === 127 ? 0x8384f5f6 : pat]]);
      for (const [lop, [, ln]] of Object.entries(LD)) if (ln <= n) calls.push([`n${lop}`, [a]]);
    }
  }
  calls.push(["tee", [41]], ["tee", [0xffffffff]], ["chon64", [1, 2, 1]], ["chon64", [1, 2, 0]], ["chon64", [pat, 2, 0x80000000]]);
  const r = compare(b, calls);
  assert.deepEqual(r.bad.slice(0, 10), []);
  assert.ok(r.x.filter(x => x.trap === "oob").length > 20);
  assert.ok(r.x.filter(x => !x.trap).length > 100);
});

test("rẽ nhánh, br_table, if/else, vòng lặp, đệ quy, nhiều kết quả, biến toàn cục, unreachable, tràn ngăn xếp", { skip: skipRun, timeout: 120000 }, () => {
  const b = build(CTRL);
  const calls = [
    ["chon", [5, 6, 1]], ["chon", [5, 6, 0]], ["chon", [5, 6, 0x80000000]],
    ["nhanh", [0]], ["nhanh", [1]], ["nhanh", [2]], ["nhanh", [3]], ["nhanh", [0xffffffff]],
    ["neu", [0]], ["neu", [7]], ["dem", [0]], ["dem", [1000]], ["de_quy", [0]], ["de_quy", [100]], ["de_quy", [3000]],
    ["khong_den", []], ["hai_kq", [41]], ["goi_hai", [9]], ["toan_cuc", [5]], ["toan_cuc", [0xffffffff]], ["vo_tan", [1]], ["toan_cuc", [1]],
  ];
  const r = compare(b, calls);
  assert.deepEqual(r.bad, []);
  assert.equal(r.x.find((x, k) => calls[k][0] === "vo_tan").trap, "stack");
});

test("các bài mẫu trong vi-du/ dịch ra x86-64 chạy đúng như Node", { skip: skipRun, timeout: 120000 }, () => {
  const read = f => fs.readFileSync(path.join(ROOT, "vi-du", f), "utf8");
  const cases = {
    "cong.lenh": [["cộng", [2, 40]], ["cộng", [0xffffffff, 1]]],
    "giai-thua.lenh": [["giai_thua", [0]], ["giai_thua", [20]], ["giai_thua", [21]]],
    "fibonacci.lenh": [["fib", [0]], ["fib", [1]], ["fib", [30]]],
    "tong-mang.lenh": [["ghi", [0, 5]], ["ghi", [1, 7]], ["ghi", [2, 30]], ["tong", [3]], ["ghi", [16384, 1]]],
    "so-thuc.lenh": [["canh_huyen", [f64bits(3), f64bits(4)]], ["canh_huyen", [f64bits(1e200), f64bits(1e200)]], ["canh_huyen", [f64bits(-0), f64bits(1.5)]],
      ["nhan_doi", [f32bits(1.25)]], ["nhan_doi", [f32bits(3e38)]], ["nhan_doi", [f32bits(1e-45)]]],
    "goi-gian-tiep.lenh": [["ap_dung", [0, 21]], ["ap_dung", [1, 9]], ["ap_dung", [2, 9]], ["ap_dung", [0xffffffff, 9]]],
    "bang-ham.lenh": [["goi", [0, 5]], ["nap", [1]], ["goi", [1, 5]], ["goi", [2, 5]], ["chep", [0, 1, 2]], ["goi", [0, 5]], ["dat", [3]], ["goi", [3, 5]],
      ["nap", [3]], ["bo", []], ["nap", [0]], ["chep", [3, 2, 2]], ["goi", [4, 5]]],
    "bo-nho-khoi.lenh": [["nap", [0]], ["chep", [1, 0, 9]], ["dien", [0, 65, 1]], ["nap", [65527]], ["nap", [65528]], ["dien", [65535, 1, 2]], ["bo", []], ["nap", [0]]],
    "bang-tham-chieu.lenh": [["so_o", []], ["rong", [0]], ["dat", [0, 7]], ["lay", [0]], ["rong", [0]], ["dien", [1, 9, 3]], ["lay", [3]], ["lay", [4]],
      ["noi", [5, 2]], ["so_o", []], ["lay", [5]], ["xoa", [0]], ["lay", [0]], ["dien", [5, 1, 2]], ["noi", [0xffffffffffffffffn, 0xffffffff]]],
    "lon-nhat.lenh": null, "nhieu-ket-qua.lenh": null, "bang-nhay.lenh": null, "do-dai-chuoi.lenh": null,
  };
  for (const [f, given] of Object.entries(cases)) {
    const b = build(read(f));
    // không ghi sẵn lệnh gọi thì gọi mọi hàm với vài bộ đối số biên
    const calls = given || b.funcs.filter(fn => fn.name).flatMap(fn => [0, 1, 3, 0x7fffffff, 0xffffffff].map(v => [fn.name, fn.params.map((_, j) => j === 0 ? v : 2)]));
    const r = compare(b, calls);
    assert.deepEqual(r.bad, [], f);
  }
});

// ---------------- 3c. bảng hàm, gọi gián tiếp, bộ nhớ khối ----------------
function tableTrapsByKind(b, calls) {                              // đếm loại bẫy bên x86-64
  const c = {}; runX(b, calls).forEach(x => { if (x.trap) c[x.trap] = (c[x.trap] || 0) + 1; }); return c;
}

test("bảng hàm: call_indirect nhiều chữ ký và 3 bảng, get/set/size/grow/fill/copy/init/elem.drop, 8 dạng đoạn phần tử: x86-64 khớp Node", { skip: skipRun, timeout: 600000 }, (t) => {
  const b = build(TBL());
  let calls = 0, traps = {};
  for (let seed = 1; seed <= 30; seed++) {
    const cs = tableCalls(seed * 7919, 80);
    const r = compare(b, cs);
    assert.deepEqual(r.bad, [], `hạt ${seed}`);
    calls += cs.length;
    r.x.forEach(x => { const k = x.trap || "ok"; traps[k] = (traps[k] || 0) + 1; });
  }
  t.diagnostic(`${calls} lệnh gọi; ${JSON.stringify(traps)}`);
  for (const k of ["ok", "table", "null", "sig"]) assert.ok(traps[k] > 20, `quá ít ca ${k}`);
});

test("bảng hàm: đúng loại bẫy (ô rỗng, sai chữ ký, ngoài bảng), ô biên, nới tới trần khai báo, các đoạn chủ động đã bị bỏ", { skip: skipRun }, () => {
  const b = build(TBL());
  const calls = [
    ["g_ii", [0, 5]], ["g_ii", [1, 5]], ["g_ll", [5, 2]], ["g_v", [5]],
    ["g_ii", [3, 5]],                                   // ô 3 rỗng (dạng 4 đặt @208)
    ["g_ii", [2, 5]],                                   // ô 2 là cong5 (i64): sai chữ ký
    ["g_v", [0]],                                       // cong1 nhận i32, gọi với chữ ký không tham số: sai chữ ký
    ["g_ii", [4, 5]], ["g_ii", [0xffffffff, 5]],        // ngoài bảng (cỡ 4), kể cả chỉ số âm
    ["h_hai", [1, 7, 9]], ["h_dd", [f64bits(2.5), 2]], ["h_ii", [0, 1]], ["k_v", [0]],
    ["noi0", [4, 0]], ["co0", []], ["g_ii", [7, 5]], ["noi0", [1, 0]], ["co0", []], ["noi0", [0, 0]],   // tới trần 8, thêm 1 thì -1, thêm 0 vẫn được
    ["noi2", [2]], ["k_v", [1]], ["noi2", [1]], ["co2", []],
    ["nap0", [0, 0, 0]], ["nap0", [0, 0, 1]],            // đoạn chủ động đã bỏ: n = 0 được, n = 1 bẫy
    ["nap6", [0, 0, 0]], ["nap6", [0, 0, 1]],            // đoạn khai báo: như đã bỏ
    ["nap4", [0, 0, 3]], ["g_ii", [0, 5]], ["g_v", [2]], ["bo4", []], ["nap4", [0, 3, 0]], ["nap4", [0, 0, 1]],
    ["nap5", [0, 0, 2]], ["h_ii", [0, 1]], ["h_hai", [1, 3, 4]],
    ["chep00", [4, 0, 1]], ["chep00", [3, 0, 2]], ["chep00", [4, 4, 0]], ["chep00", [5, 4, 0]],
    ["dien0", [3, 1]], ["dien0", [4, 0]], ["dien0", [4, 1]], ["dien0", [2, 3]],
  ];
  const r = compare(b, calls);
  assert.deepEqual(r.bad, []);
  const p = compare(b, TPROBE);
  assert.deepEqual(p.bad, []);
  assert.deepEqual(p.x.map(show), ["", "6", "15", "10", "", "6", "15", "10", "bẫy sig"]);
  const at = (name, args) => r.x[calls.findIndex(c => c[0] === name && JSON.stringify(c[1]) === JSON.stringify(args))];
  assert.equal(at("g_ii", [3, 5]).trap, "null");
  assert.equal(at("g_ii", [2, 5]).trap, "sig");
  assert.equal(at("g_v", [0]).trap, "sig");
  assert.equal(at("g_ii", [0xffffffff, 5]).trap, "table");
  assert.equal(at("g_ll", [5, 2]).vals[0], 10n);
  assert.deepEqual(at("h_hai", [1, 7, 9]).vals, [9n, 7n]);
});

test("bảng hàm: hai kiểu cùng chữ ký nhưng khác số kiểu vẫn gọi được (so theo cấu trúc như WebAssembly)", { skip: skipRun }, () => {
  // viết tay: kiểu 0 và kiểu 1 đều (i32) -> i32; hàm 0 mang kiểu 1; hàm 1 gọi gián tiếp với kiểu 0; kiểu 2 () -> i32 khác hẳn
  const sec = (id, body) => [id, body.length, ...body];
  const fn0 = [0, 0x20, 0, 0x41, 1, 0x6a, 0x0b], fn1 = [0, 0x20, 1, 0x20, 0, 0x11, 0, 0, 0x0b], fn2 = [0, 0x20, 0, 0x11, 2, 0, 0x0b];
  const bytes = new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0,
    ...sec(1, [4, 0x60, 1, 0x7f, 1, 0x7f, 0x60, 1, 0x7f, 1, 0x7f, 0x60, 0, 1, 0x7f, 0x60, 2, 0x7f, 0x7f, 1, 0x7f]),
    ...sec(3, [3, 1, 3, 3]),
    ...sec(4, [1, 0x70, 0, 1]),
    ...sec(7, [2, 1, 0x61, 0, 1, 1, 0x62, 0, 2]),
    ...sec(9, [1, 0, 0x41, 0, 0x0b, 1, 0]),
    ...sec(10, [3, fn0.length, ...fn0, fn1.length, ...fn1, fn2.length, ...fn2])]);
  assert.ok(WebAssembly.validate(bytes));
  const c = X.compile(bytes);
  const b = { bytes, elf: linkElf(c.asm), funcs: c.funcs };
  const r = compare(b, [["a", [0, 41]], ["b", [0, 41]], ["a", [1, 41]]]);
  assert.deepEqual(r.bad, []);
  assert.equal(r.x[0].vals[0], 42n);
  assert.equal(r.x[1].trap, "sig");
  assert.equal(r.x[2].trap, "table");
});

test("bảng hàm: nới tới đúng trần 65536 ô rồi thêm 1 thì -1; cần sẵn quá 65536 ô thì từ chối khi dịch", { skip: skipRun }, () => {
  const b = build("@0:4 0 65536\n@0:1 noi 127 : 127\n@208 112 @32 0 @252:15 0\n@11\n@0:1 co : 127\n@252:16 0\n@11\n@0:1 lay 127 : 127\n@32 0 @37 0 @209\n@11");
  const r = compare(b, [["noi", [65535]], ["noi", [2]], ["noi", [1]], ["co", []], ["noi", [1]], ["noi", [0]], ["lay", [65535]], ["lay", [65536]]]);
  assert.deepEqual(r.bad, []);
  assert.equal(r.x[3].vals[0], 65536n);
  assert.throws(() => X.compile(assemble("@0:4 65537").bytes), /vượt trần/);
});

// ---------------- 3d. externref ----------------

test("externref: tham số, kết quả, select có kiểu, khối, biến cục bộ/toàn cục, gọi gián tiếp, 3 bảng externref và 1 bảng funcref: x86-64 khớp Node", { skip: skipRun, timeout: 600000 }, (t) => {
  const b = build(XREF());
  const calls = XFIXED.map(x => x[0]);
  const r = compare(b, calls);
  assert.deepEqual(r.bad, []);
  // ngoài khớp Node, từng lệnh còn phải ra đúng giá trị ghi tay ("" = không có kết quả, "0" = null)
  XFIXED.forEach(([c, w], k) => assert.equal(show(r.x[k]), w, `${c[0]}(${c[1].join(", ")})`));
  let n = calls.length, kinds = {};
  for (let seed = 1; seed <= 30; seed++) {
    const cs = xrefCalls(seed * 6151, 80);
    const rr = compare(b, cs);
    assert.deepEqual(rr.bad, [], `hạt ${seed}`);
    n += cs.length;
    rr.x.forEach(x => { const k = x.trap || "ok"; kinds[k] = (kinds[k] || 0) + 1; });
  }
  t.diagnostic(`${n} lệnh gọi; ${JSON.stringify(kinds)}`);
  for (const k of ["ok", "table", "sig"]) assert.ok(kinds[k] > 20, `quá ít ca ${k}`);
});

test("bộ nhớ khối: fill/copy (chồng lấn hai chiều)/init/data.drop ở giữa, sát mép, lệch 1 byte, n = 0 ở mép: x86-64 khớp Node", { skip: skipRun, timeout: 600000 }, (t) => {
  const b = build(BULK());
  const fixed = [
    ["doc", [65532]], ["doc8", [65528]],                                  // đoạn chủ động đã chép sát mép
    ["nap0", [0, 0, 0]], ["nap0", [0, 0, 1]],                             // đã bỏ
    ["nap1", [16, 0, 5]], ["doc8", [16]], ["chep", [17, 16, 5]], ["doc8", [16]], ["nap1", [16, 0, 5]], ["chep", [16, 17, 4]], ["doc8", [16]],
    ["dien", [65535, 7, 1]], ["doc", [65532]], ["dien", [65536, 7, 0]], ["dien", [65536, 7, 1]], ["dien", [65537, 7, 0]],
    ["chep", [65536, 0, 0]], ["chep", [0, 65536, 0]], ["chep", [65535, 0, 2]], ["chep", [0, 65535, 2]], ["chep", [0, 65537, 0]],
    ["nap1", [65531, 0, 5]], ["doc", [65532]], ["nap1", [65532, 0, 5]], ["nap1", [0, 5, 0]], ["nap1", [0, 6, 0]], ["nap1", [0, 4, 2]],
    ["dien", [100, 0x1ff, 3]], ["doc", [100]], ["bo1", []], ["nap1", [0, 0, 0]], ["nap1", [0, 0, 1]], ["nap2", [0, 0, 0]], ["nap2", [0, 1, 0]],
  ];
  const r0 = compare(b, fixed);
  assert.deepEqual(r0.bad, []);
  let calls = fixed.length, traps = {};
  for (let seed = 1; seed <= 25; seed++) {
    const cs = bulkCalls(seed * 104729, 60);
    const r = compare(b, cs);
    assert.deepEqual(r.bad, [], `hạt ${seed}`);
    calls += cs.length;
    r.x.forEach(x => { const k = x.trap || "ok"; traps[k] = (traps[k] || 0) + 1; });
  }
  t.diagnostic(`${calls} lệnh gọi; ${JSON.stringify(traps)}`);
  assert.ok(traps.ok > 300 && traps.oob > 50);
});

// ---------------- 3b. số thực ----------------

let FB = null;
const fbuild = () => FB || (FB = build(fopsSrc(FOPS)));

test("66 lệnh số thực (f32/f64, so sánh, đổi kiểu có bẫy và bão hoà): x86-64 khớp Node, NaN theo đặc tả", { skip: skipRun, timeout: 600000 }, (t) => {
  assert.equal(FOPS.length, 66);
  const r = fcompare(fbuild(), FOPS);
  assert.deepEqual(r.bad.slice(0, 10), []);
  assert.ok(r.n > 50000, `chỉ có ${r.n} lệnh gọi`);
  assert.ok(r.st.nan > 1000 && r.st.conv > 20 && r.st.overflow > 50, JSON.stringify(r.st));
  t.diagnostic(`${r.n} lệnh gọi, ${r.st.nan} kết quả NaN, ${r.st.conv} bẫy NaN, ${r.st.overflow} bẫy ngoài khoảng`);
});

test("số thực ngoài phép tính: hằng NaN báo hiệu, nạp/ghi, select, khối, biến toàn cục/cục bộ giữ nguyên từng bit", { skip: skipRun }, () => {
  const b = build(fs.readFileSync(path.join(__dirname, "arm64", "so-thuc-khac.lenh"), "utf8"));
  const calls = [["hang", []], ["ghi_nap", [8, 0x7f812345, u64(-1)]], ["ghi_nap", [65524, 0xff800001, 0x7ff0000000000001n]], ["ghi_nap", [65528, 1, 2]],
    ["chon", [0x7ff4000000000001n, 2, 0]], ["chon", [0x7ff4000000000001n, 2, 1]], ["khoi", [0x7fa00001]],
    ["toan_cuc", [0xfff0000000000001n]], ["toan_cuc", [5]], ["cuc_bo", []]];
  const r = compare(b, calls);
  assert.deepEqual(r.bad, []);
  assert.equal(r.x[2].trap, "oob");                          // 65528 + 8 + 8 vượt trang
});


// ---------------- 4. bài thử có bắt được lỗi không: cố ý làm hỏng mã sinh ra ----------------
// Mỗi kiểu lỗi là một chỗ dễ sai khi dịch sang x86-64. Lần nào bài so với Node cũng phải thấy khác (hoặc chương trình sập).
function checkMuts(list) {
  for (const [b, calls, name, f] of list) assert.ok(caught(b, calls, f(b.asm)), `${name}: bài so không phát hiện`);
}
test("cố ý làm hỏng phần số nguyên, bộ nhớ, rẽ nhánh (10 kiểu lỗi): lần nào bài so với Node cũng phát hiện", { skip: skipRun, timeout: 600000 }, () => {
  const o = ops(), oc = opCalls(), mb = build(memAll()), E = 65536, ct = build(CTRL);
  const mc = [["g55", [E - 8, 5]], ["n41", [E - 8]], ["g55", [E - 7, 5]], ["n41", [E - 7]], ["g54", [E - 4, 5]], ["n40", [E - 3]], ["n40", [0xffffffff]]];
  const cc = [["nhanh", [0]], ["nhanh", [1]], ["nhanh", [2]], ["nhanh", [3]], ["vo_tan", [1]], ["de_quy", [100]], ["hai_kq", [41]]];
  checkMuts([
    [o, oc, "sar thành shr (dịch phải có dấu)", s => s.replace(/sar (eax|rax), cl/g, "shr $1, cl")],
    [o, oc, "so sánh có dấu thành không dấu (setl thành setb)", s => s.replace(/setl cl/g, "setb cl")],
    [o, oc, "bỏ kiểm tràn INT_MIN / -1", s => s.replace(/je __trap_overflow/g, "nop")],
    [o, oc, "bỏ kiểm chia cho 0", s => s.replace(/jz __trap_div0/g, "nop")],
    [o, oc, "clz/ctz quên ca số 0 (bỏ cmovz)", s => s.replace(/cmovz (eax|rax), (ecx|rcx)/g, "nop")],
    [o, oc, "chia có dấu quên nới dấu (cdq/cqo thành xor edx)", s => s.replace(/\n    (cdq|cqo)\n/g, "\n    xor edx, edx\n")],
    [mb, mc, "kiểm biên bộ nhớ lệch một (ja thành jae... ngược: bỏ cỡ truy cập)", s => s.replace(/lea rdx, \[rax \+ (\d)\]/g, "lea rdx, [rax + 0]")],
    [mb, mc, "bỏ kiểm biên bộ nhớ", s => s.replace(/ja __trap_oob/g, "nop")],
    [ct, cc, "bỏ kiểm tràn ngăn xếp", s => s.replace(/jb __trap_stack/g, "nop")],
    [ct, cc, "br_table so chỉ số lệch một", s => s.replace(/cmp ecx, (\d+)\n    jne/g, (_, k) => `cmp ecx, ${+k + 1}\n    jne`)],
  ]);
});

test("cố ý làm hỏng phần số thực (8 kiểu lỗi): lần nào bài so với Node cũng phát hiện", { skip: skipRun, timeout: 900000 }, () => {
  const fb = fbuild(), sub = codes => FOPS.filter(o => codes.includes(o.code));
  const run = (codes, name, f) => {
    const list = sub(codes), b = build(fopsSrc(list)), asm = f(b.asm);
    assert.notEqual(asm, b.asm, `${name}: không tìm thấy chỗ để làm hỏng`);
    const elf = X.link(asm, "linux", newDir());
    let found; try { found = fcompare({ ...b, elf }, list).bad.length > 0; } catch { found = true; }
    assert.ok(found, `${name}: bài so không phát hiện`);
  };
  assert.ok(fb);
  run([150, 151, 164, 165], "min/max quên ca NaN (bỏ jp)", s => s.replace(/ucomi(ss|sd) xmm0, xmm1\n    jp \.L\d+/g, "ucomi$1 xmm0, xmm1\n    nop"));
  run([150, 151, 164, 165], "min/max quên ca ±0 (bỏ or/and bit)", s => s.replace(/(or|and)p(s|d) xmm0, xmm1/g, "nop"));
  run([91, 97], "so bằng quên NaN (bỏ setnp)", s => s.replace(/and al, cl/g, "nop"));
  run([93, 99, 95, 101], "so nhỏ hơn không đổi chỗ toán hạng", s => s.replace(/ucomi(ss|sd) xmm1, xmm0/g, "ucomi$1 xmm0, xmm1"));
  run([168, 170, 174, 176], "đổi kiểu có bẫy quên NaN (bỏ jp __trap_conv)", s => s.replace(/jp __trap_conv/g, "nop"));
  run([170], "cận dưới i32 từ f64 lấy cả -2^31 - 1 (jbe thành jb)", s => s.replace(/jbe __trap_overflow/g, "jb __trap_overflow"));
  run([181, 186], "u64 lớn sang số thực quên giữ bit thấp", s => s.replace(/or rcx, rax/g, "nop"));
  run([144, 158], "nearest làm tròn về 0 (mode 0 thành 3)", s => s.replace(/round(ss|sd) xmm0, xmm0, 0/g, "round$1 xmm0, xmm0, 3"));
});

test("cố ý làm hỏng bảng hàm, bộ nhớ khối, externref (9 kiểu lỗi): lần nào bài so với Node cũng phát hiện", { skip: skipRun, timeout: 900000 }, () => {
  const tb = build(TBL()), bk = build(BULK()), xb = build(XREF());
  const tcalls = [].concat(TPROBE, ...[1, 2, 3, 4, 5, 6].map(s => tableCalls(s * 7919, 80)));
  const bcalls = [].concat(...[1, 2, 3, 4].map(s => bulkCalls(s * 104729, 60)),
    [["nap1", [16, 0, 5]], ["chep", [17, 16, 5]], ["doc8", [16]], ["chep", [16, 17, 4]], ["doc8", [16]], ["dien", [65535, 7, 1]], ["doc", [65532]]]);
  const xcalls = [].concat(XFIXED.map(x => x[0]), ...[1, 2, 3].map(s => xrefCalls(s * 6151, 80)));
  checkMuts([
    [tb, tcalls, "bỏ kiểm chữ ký", s => s.replace(/jne __trap_sig/g, "nop")],
    [tb, tcalls, "bỏ kiểm ô rỗng (cả lớp chặn số ngoài khoảng hàm)", s => s.replace(/jz __trap_null/g, "nop").replace(/jae __trap_sig/g, "nop")],
    [tb, tcalls, "kiểm chỉ số bảng lệch một (jae thành ja)", s => s.replace(/jae __trap_table/g, "ja __trap_table")],
    [tb, tcalls, "chép bảng luôn xuôi chiều", s => s.replace(/ja \.Ltcb\n/g, "nop\n")],
    [bk, bcalls, "chép bộ nhớ luôn xuôi chiều", s => s.replace(/ja \.Lmcb\n/g, "nop\n")],
    [bk, bcalls, "memory.init không kiểm độ dài đoạn", s => s.replace(/(__minit:\n    lea rax, \[rsi \+ rdx\]\n    cmp rax, r8\n    )ja __trap_oob/, "$1nop")],
    [xb, xcalls, "table.set chỉ ghi 32 bit", s => s.replace(/mov qword ptr \[r10 \+ rax\*8\], rcx/g, "mov dword ptr [r10 + rax*8], ecx")],
    [xb, xcalls, "ref.is_null đảo", s => s.replace(/sete al\n    mov qword ptr \[rsp \+ (\d+)\], rax/g, "setne al\n    mov qword ptr [rsp + $1], rax")],
    [xb, xcalls, "table.grow không điền giá trị", s => s.replace(/mov qword ptr \[r10 \+ r9\*8\], rdx/g, "mov qword ptr [r10 + r9*8], 0")],
  ]);
});

// ---------------- 4b. SIMD (v128) dịch ra SSE tới 4.2 ----------------
// Bộ thử chung với ARM64 (tests/simd-du.js): mỗi lệnh @253 một hàm bọc, so từng bit với Node; làn số thực so theo luật
// NaN của WebAssembly. Bảng lệnh máy ở src/x64-simd.js, in ra docs/X64-SIMD.md bằng tools/tao-simd-x64.js.
const SD = require("./simd-du.js");
const compareF = (b, d) => SD.compareF(b, d, runX, K.runNode, "x86-64");
let VB = null, VFB = null, VCB = null;
const vb = () => VB || (VB = build(SD.VEC.src)), vfb = () => VFB || (VFB = build(SD.VECF.src)), vcb = () => VCB || (VCB = build(SD.VCTL()));
// dãy lệnh gọi cho bài điều khiển: ghi ngẫu nhiên 64 byte đầu, gọi một hàm, đọc lại 80 byte
function vctlCalls(b, seed, n, all) {
  const r = rng(seed), V = () => BigInt(r()) << 32n | BigInt(r()), calls = [];
  const names = b.funcs.filter(f => f.name && f.name !== "w64" && f.name !== "r64" && !f.import).map(f => f.name);
  for (let k = 0; k < n; k++) {
    for (let a = 0; a < 64; a += 8) calls.push(["w64", [a, V()]]);
    for (const name of all ? names : [pick(r, names)]) {
      calls.push([name, b.funcs.find(x => x.name === name).params.map(() => BigInt(pick(r, [0, 1, 2, 3, 4, 5, 7, 0xffffffff, r()])))]);
      for (let a = 48; a < 128; a += 8) calls.push(["r64", [a]]);
    }
  }
  return calls;
}

test("SIMD: 184 lệnh làn số nguyên, logic, nạp/ghi, làn, shuffle, hằng: x86-64 (SSE) khớp Node từng bit, mọi chỉ số làn", { skip: skipRun, timeout: 900000 }, (t) => {
  const b = vb();
  assert.ok(b.wide, "mô-đun có v128 phải dùng ô 16 byte");
  assert.equal(new Set(SD.VEC.fns.map(f => f.op.sub)).size, 184);
  let n = 0;
  for (const seed of [11, 23, 37]) {
    const r = compare(b, SD.vecCalls(seed * 7919, 12));
    assert.deepEqual(r.bad.slice(0, 5), []); n += r.n;
  }
  const e = compare(b, SD.vecEdgeCalls());
  assert.deepEqual(e.bad.slice(0, 5), []);
  const traps = e.x.filter(x => x.trap).length;
  assert.ok(traps > 100 && traps < e.n, `số bẫy ${traps}/${e.n}`);
  t.diagnostic(`${n} lệnh gọi thường + ${e.n} lệnh gọi sát mép (${traps} bẫy oob)`);
});

test("SIMD: đủ 236 lệnh có trong bảng src/x64-simd.js và dịch được khi đứng riêng", () => {
  const XS = require("../src/x64-simd.js");
  assert.equal(SD.SIMDOPS.length, 236);
  assert.deepEqual(SD.SIMDOPS.filter(o => !XS.T[o.sub]).map(o => o.ref), []);
  for (const op of SD.SIMDOPS.filter(o => !o.imm)) {
    const p = op.pop.map(t => SD.VTC[t]), body = op.pop.map((_, i) => `@32 ${i}`).join(" ") + " " + op.at;
    const r = X.compile(assemble(`@0:1 f ${p.join(" ")} : ${op.push.map(t => SD.VTC[t]).join(" ")}\n${body}\n@11`).bytes);
    assert.ok(r.wide && r.asm.includes(`// ${op.ref}`), op.ref);
  }
  // không có v128 trong kiểu nào nhưng thân hàm dùng SIMD: dịch lại với ô 16 byte
  const r = X.compile(assemble("@0:1 f : 127\n@253:12 1 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 @253:83\n@11").bytes);
  assert.ok(r.wide);
  assert.ok(!X.compile(assemble("@0:1 f : 127\n@65 1\n@11").bytes).wide, "mô-đun không có SIMD vẫn dùng ô 8 byte");
});

test("SIMD: docs/X64-SIMD.md sinh từ bảng giống tệp đã lưu (bảng khớp tên đặc tả, mọi lệnh máy đều trong danh sách được phép)", () => {
  const fresh = cp.execFileSync(process.execPath, [path.join(ROOT, "tools", "tao-simd-x64.js")]).toString();
  assert.equal(fresh, fs.readFileSync(path.join(ROOT, "docs", "X64-SIMD.md"), "utf8"), "docs/X64-SIMD.md cũ: chạy npm run simd-x64");
});

test("SIMD: 52 lệnh làn số thực (tính, so sánh, min/max/pmin/pmax, làm tròn, đổi kiểu): x86-64 (SSE) khớp Node, NaN theo luật WebAssembly", { skip: skipRun, timeout: 900000 }, (t) => {
  const b = vfb();
  assert.ok(b.wide);
  assert.equal(new Set(SD.VECF.fns.map(f => f.op.sub)).size, 52);
  const g = compareF(b, SD.vecGridF());
  assert.deepEqual(g.bad.slice(0, 5), []);
  let n = 0, nan = g.st.nan;
  for (const seed of [5, 17, 29]) {
    const r = compareF(b, SD.vecCallsF(seed * 104729, 40));
    assert.deepEqual(r.bad.slice(0, 5), []); n += r.n; nan += r.st.nan;
  }
  assert.ok(nan > 1000, `quá ít làn NaN: ${nan}`);
  t.diagnostic(`${g.n} lệnh gọi quét mẫu biên (${g.trials} lần thử) + ${n} lệnh gọi ngẫu nhiên, ${nan} làn ra NaN`);
});

test("SIMD: v128 qua tham số, kết quả, biến cục bộ/toàn cục, select, khối, br/br_if/br_table, vòng lặp, gọi trực tiếp/gián tiếp, nhiều kết quả, khung lớn", { skip: skipRun, timeout: 300000 }, (t) => {
  const b = vcb();
  assert.ok(b.wide);
  const c = compare(b, vctlCalls(b, 4242, 400, false));
  assert.deepEqual(c.bad.slice(0, 5), []);
  const k = {}; c.x.forEach(x => { if (x.trap) k[x.trap] = (k[x.trap] || 0) + 1; });
  assert.ok(k.stack > 0 && (k.table || 0) + (k.null || 0) + (k.sig || 0) > 0, JSON.stringify(k));
  t.diagnostic(`${c.n} lệnh gọi, bẫy ${JSON.stringify(k)}`);
});

test("SIMD: bài mẫu vi-du/tong-vecto.lenh chạy trên x86-64 như Node", { skip: skipRun }, () => {
  const b = build(fs.readFileSync(path.join(ROOT, "vi-du", "tong-vecto.lenh"), "utf8"));
  const calls = [];
  for (let i = 0; i < 37; i++) calls.push(["ghi", [i, i * 7 - 50]]);
  for (const n of [0, 1, 3, 4, 5, 8, 10, 11, 36, 37]) calls.push(["tong", [n]]);
  const c = compare(b, calls);
  assert.deepEqual(c.bad, []);
  assert.equal(c.x[c.x.length - 1].vals[0], BigInt(37 * 36 / 2 * 7 - 37 * 50 >>> 0));
});

// chương trình WASI có v128: hàm nhập vẫn đọc tham số 8 byte, phải đi qua cầu fw (Linux; bản Windows thử ở mục 7)
const WASI_V128 = [
  "@0:3 viet wasi_snapshot_preview1 fd_write 127 127 127 127 : 127",
  "@0:5 1", "@0:7 2 0 memory",
  "@0:1 -dem 123 : 123",                                          // hàm nội bộ nhận và trả v128
  "@32 0 @32 0 @253:110", "@11",
  "@0:1 _start",
  "@65 100 @253:12 72 105 33 10 0 0 0 0 0 0 0 0 0 0 0 0 @253:11", // "Hi!\n"
  "@65 0 @65 100 @54 2 0 @65 4 @65 4 @54 2 0",
  "@65 1 @65 0 @65 1 @65 8 @16 viet @26",
  "@65 112 @253:12 33 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 @16 dem @253:11",   // 33 + 33 = 66 = "B"
  "@65 113 @65 10 @58 0 0",
  "@65 0 @65 112 @54 2 0 @65 4 @65 2 @54 2 0",
  "@65 1 @65 0 @65 1 @65 8 @16 viet @26", "@11",
].join("\n");
test("SIMD: mô-đun WASI có v128 vẫn gọi đúng hàm WASI (tham số ô 16 byte đổi về 8 byte)", { skip: skipRun }, () => {
  const b = build(WASI_V128);
  assert.ok(b.wide && b.asm.includes("call fw0"));
  const a = require("./x64/wasi.js").xWasi(b.elf, ["p"], {}, Buffer.alloc(0));
  assert.equal(a.code, 0);
  assert.equal(a.stdout.toString(), "Hi!\nB\n");
});

test("cố ý làm hỏng phần SIMD (20 kiểu lỗi): lần nào bài so với Node cũng phát hiện", { skip: skipRun, timeout: 900000 }, () => {
  const b = vb(), calls = SD.vecCalls(99991, 4).concat(SD.vecEdgeCalls());
  const cb = vcb(), ccalls = vctlCalls(cb, 5, 60, true);
  const fb = vfb(), fcalls = SD.vecCallsF(31337, 6);
  const run = (bb, cc, cmp, list) => {
    for (const [name, f] of list) {
      const asm = f(bb.asm);
      assert.notEqual(asm, bb.asm, `${name}: không tìm thấy chỗ để làm hỏng`);
      let found; const elf = X.link(asm, "linux", newDir()); try { found = cmp({ ...bb, elf }, cc).bad.length > 0; } catch { found = true; }
      assert.ok(found, `${name}: bài so không phát hiện`);
    }
  };
  run(b, calls, compare, [
    ["lt_s không đổi chỗ hai nguồn", s => s.replace(/pcmpgtw xmm1, xmm0/g, "pcmpgtw xmm0, xmm1")],
    ["so không dấu làm bằng min có dấu", s => s.replace(/pminub xmm2, xmm1/g, "pminsb xmm2, xmm1")],
    ["dịch phải có dấu thành không dấu", s => s.replace(/psraw xmm0, xmm1/g, "psrlw xmm0, xmm1")],
    ["thu hẹp có dấu thành không dấu", s => s.replace(/packsswb xmm0, xmm1/g, "packuswb xmm0, xmm1")],
    ["cộng bão hoà thành cộng thường", s => s.replace(/paddusb xmm0, xmm1/g, "paddb xmm0, xmm1")],
    ["bỏ kiểm biên khi nạp", s => s.replace(/ja __trap_oob/g, "nop")],
    ["shuffle lấy làn của b bằng bảng của a", s => s.replace(/(pshufb xmm0, (xmmword ptr \[rip \+ __vk_shf\w+\])\n\s+pshufb xmm1, )xmmword ptr \[rip \+ __vk_shf\w+\]/g, "$1$2")],
    ["any_true chỉ xét 8 byte thấp", s => s.replace(/ptest xmm0, xmm0/g, "movq xmm0, xmm0\n    ptest xmm0, xmm0")],
    ["dịch byte quên che", s => s.replace(/pshufd xmm2, xmm2, 0\n\s+pand xmm0, xmm2/g, "pshufd xmm2, xmm2, 0")],
    ["nới nửa cao mà lấy nửa thấp", s => s.replace(/psrldq xmm0, 8\n(\s+)pmovsx/g, "$1pmovsx")],
    ["i64x2.mul bỏ phần nhân chéo", s => s.replace(/pmuludq xmm0, xmm1\n(\s+)paddq xmm0, xmm2/g, "pmuludq xmm0, xmm1")],
    ["q15mulr bỏ sửa tràn", s => s.replace(/pcmpeqw xmm1, xmm0\n\s+pxor xmm0, xmm1/g, "pcmpeqw xmm1, xmm0")],
  ]);
  run(cb, ccalls, compare, [                                          // đường đi của ô 16 byte
    ["kết quả v128 khi về chỉ chép 8 byte", s => s.replace(/movups xmmword ptr \[rdi \+ (\d+)\], xmm0/g, "movq qword ptr [rdi + $1], xmm0")],
    ["global.get v128 chỉ chép 8 byte", s => s.replace(/movups xmm0, xmmword ptr \[r13 \+ (\d+)\]/g, "movq xmm0, qword ptr [r13 + $1]")],
    ["tham số v128 chỉ chép 8 byte", s => s.replace(/movups xmm0, xmmword ptr \[rdi \+ (\d+)\]/g, "movq xmm0, qword ptr [rdi + $1]")],
  ]);
  run(fb, fcalls, compareF, [
    ["gt không đổi chỗ hai nguồn", s => s.replace(/cmpltps xmm1, xmm0/g, "cmpltps xmm0, xmm1")],
    ["pmin chọn ngược", s => s.replace(/minps xmm1, xmm0/g, "minps xmm0, xmm1")],
    ["trunc_sat không dấu bỏ phần trên 2^31", s => s.replace(/cvttps2dq xmm0, xmm0\n(\s+)paddd xmm0, xmm2/g, "cvttps2dq xmm0, xmm0")],
    ["nearest thành floor", s => s.replace(/roundpd xmm0, xmm0, 0/g, "roundpd xmm0, xmm0, 1")],
    ["min chỉ làm một chiều", s => s.replace(/movaps xmm2, xmm1\n(\s+)minps xmm2, xmm0/g, "movaps xmm2, xmm0\n$1minps xmm2, xmm0")],
  ]);
});

// ---------------- 5. tập lệnh và bản Windows ----------------
// Đọc ngược mọi tệp đã ghép ở trên (llvm-objdump) và đòi mỗi lệnh máy nằm trong X.LENH_DUOC_DUNG: chip i5-3230M
// (Ivy Bridge) không có AVX2, BMI, LZCNT, TZCNT. Máy chạy bài thử có thể là chip mới hơn nên chạy được không chứng minh gì.
// Đủ 437 mã (mọi lệnh 2.0, kể cả 236 lệnh SIMD): đọc ngược mọi mô-đun thử ra .lenh, gom các mã thật sự có mặt
test("phủ mã: cả 437 mã của WebAssembly 2.0 (kể cả SIMD) đều có trong các mô-đun đã so với Node ở trên", { skip: skipRun }, () => {
  const { OPS } = require("../src/bang-ma.js"), { disassemble } = require("../src/tach.js");
  const NOP = "@0:1 a : 127\n@1 @65 5 @1 @11";
  assert.deepEqual(compare(build(NOP), [["a", []]]).bad, []);
  const vd = f => fs.readFileSync(path.join(ROOT, "vi-du", f), "utf8");
  const srcs = [opModule(), MEM, CTRL, memAll(), TBL(), BULK(), XREF(), fopsSrc(FOPS), NOP, SD.VEC.src, SD.VECF.src, SD.VCTL(),
    fs.readFileSync(path.join(__dirname, "arm64", "so-thuc-khac.lenh"), "utf8"),
    ...["cong", "giai-thua", "fibonacci", "tong-mang", "so-thuc", "goi-gian-tiep", "bang-ham", "bo-nho-khoi", "bang-tham-chieu",
      "lon-nhat", "nhieu-ket-qua", "bang-nhay", "do-dai-chuoi"].map(f => vd(f + ".lenh"))];
  const seen = new Set();
  for (const s of srcs) for (const m of disassemble(assemble(s).bytes, { comments: false }).matchAll(/@(\d+(?::\d+)?)/g)) seen.add(m[1]);
  const all = OPS;
  assert.equal(all.length, 437);
  assert.deepEqual(all.filter(o => !seen.has(o.key)).map(o => o.ref), []);
});

test("mã không tới được có đủ loại số đi kèm vẫn dịch được và chạy như Node (bài tests/arm64/ma-chet.lenh)", { skip: skipRun }, () => {
  const b = build(fs.readFileSync(path.join(__dirname, "arm64", "ma-chet.lenh"), "utf8"));
  const calls = ["sau_unreachable", "sau_br", "sau_return", "sau_br_table", "sau_khoi_chet"]
    .flatMap(n => [0, 1, 7, 0x7fffffff, 0xffffffff].map(v => [n, [v]]));
  const r = compare(b, calls);
  assert.deepEqual(r.bad, []);
  assert.equal(r.x.filter(x => x.trap === "unreachable").length, 4);
});

// ---------------- 5. WASI preview1 (bước 1: 11 hàm, Linux) ----------------
// Cùng bộ ca với ARM64: bên Node chạy node:wasi trong tiến trình con, bên x86-64 chạy thẳng tệp ELF. Đồng hồ và số ngẫu
// nhiên khác nhau mỗi lần nên chỉ so mã lỗi; giá trị đồng hồ kiểm riêng.
const WX = require("./x64/wasi.js");
const WREAD = f => fs.readFileSync(path.join(__dirname, "arm64", f), "utf8");
let WG = null;
const wgoi = () => WG || (WG = build(WREAD("wasi-goi.lenh")));
const wcalls = (b, calls) => { const parts = calls.map(([name, args]) => { const f = b.funcs.find(x => x.name === name), buf = Buffer.alloc(8 * (1 + args.length));
  buf.writeBigUInt64LE(BigInt(f.index), 0); args.forEach((x, j) => buf.writeBigUInt64LE(WX.u64(x), 8 + 8 * j)); return buf; }); return Buffer.concat(parts); };

test("WASI: 11 hàm gọi trực tiếp với con trỏ giữa, sát mép, đúng mép, ngoài bộ nhớ, fd lạ, đồng hồ lạ, hơn 1024 iovec: x86-64 khớp Node", { skip: skipRun, timeout: 600000 }, (t) => {
  const b = wgoi();
  let total = 0, known = 0; const tally = {};
  for (let seed = 1; seed <= 12; seed++) {
    const calls = WX.wasiCalls(seed, 120), r = WX.wasiCompare(TMP, b, calls);
    assert.deepEqual(r.bad.slice(0, 5), [], `hạt ${seed}`); known += r.known;
    calls.forEach((c, k) => { if (c[0].startsWith("w_")) { const key = r.res[k]; tally[key] = (tally[key] || 0) + 1; } });
    total += calls.length;
  }
  t.diagnostic(`${total} lệnh gọi; mã trả của hàm WASI (bên x86-64): ${Object.entries(tally).map(([k, v]) => k + "×" + v).join(" ")}; ${known} ca args_get/environ_get danh sách rỗng Node trả 28`);
  for (const e of ["0", "8", "28", "61"]) assert.ok(tally[e] > 5, `ít ca trả ${e}`);
});

test("WASI: hai bài mẫu và chương trình thử chạy thẳng (đối số, biến môi trường, stdin, stderr, mã thoát): x86-64 khớp Node", { skip: skipRun, timeout: 600000 }, (t) => {
  const cases = [];
  const xin = build(fs.readFileSync(path.join(ROOT, "vi-du", "xin-chao-wasi.lenh"), "utf8"));
  const doi = build(fs.readFileSync(path.join(ROOT, "vi-du", "doi-so-wasi.lenh"), "utf8"));
  const ct = build(WREAD("wasi-chuong-trinh.lenh"));
  cases.push([xin, ["xin-chao-wasi"], {}, ""]);
  for (const args of [[], ["mot", "hai", "ba"], ["xin chào", "", "日本語", "@_x"], Array.from({ length: 60 }, (_, i) => "a" + i), ["x".repeat(5000)]])
    cases.push([doi, ["doi-so-wasi", ...args], {}, ""]);
  const bin = Buffer.from(Array.from({ length: 3000 }, (_, i) => (i * 37 + 11) & 255));
  for (const [env, stdin] of [[{}, ""], [{ A: "1", B: "xin chào" }, "abc"], [{ K: "=", RONG: "" }, bin],
    [Object.fromEntries(Array.from({ length: 40 }, (_, i) => ["BIEN_" + i, "gia tri " + i])), "dòng 1\ndòng 2\n"]])
    cases.push([ct, ["chuong-trinh"], env, stdin]);
  for (const [b, args, env, stdin] of cases) {
    const a = WX.xWasi(b.elf, args, env, Buffer.from(stdin)), n = WX.nodeWasi(TMP, b.bytes, { args, env }, Buffer.from(stdin));
    const tag = `${args[0]} ${args.length - 1} đối số, ${Object.keys(env).length} biến`;
    assert.equal(a.code, n.code, tag + ": mã thoát");
    assert.equal(a.stdout.toString("latin1"), n.stdout.toString("latin1"), tag + ": stdout");
    assert.equal(a.stderr.toString("latin1"), n.stderr.toString("latin1"), tag + ": stderr");
    if (b === ct) assert.match(a.stdout.toString(), /111111\n$/);
  }
  // args_get với danh sách không rỗng (argv = ["ab"], 3 byte) ở sát mép: mã thoát = errno
  for (const [pp, pb] of [[65532, 65533], [65532, 65534], [65533, 0], [0, 65536], [100, 200]]) {
    const b = build(`@0:3 lay wasi_snapshot_preview1 args_get 127 127 : 127\n@0:3 thoat wasi_snapshot_preview1 proc_exit 127 :\n@0:5 1\n@0:7 2 0 memory\n@0:1 _start\n@65 ${pp} @65 ${pb} @16 lay @16 thoat\n@11`);
    const a = WX.xWasi(b.elf, ["ab"], {}, Buffer.alloc(0)), n = WX.nodeWasi(TMP, b.bytes, { args: ["ab"], env: {} });
    assert.equal(a.code, n.code, `args_get(${pp}, ${pb})`);
    assert.equal(a.stdout.length + a.stderr.length + n.stdout.length + n.stderr.length, 0); cases.push(null);
  }
  t.diagnostic(`${cases.length} lần chạy, mỗi lần so mã thoát, stdout, stderr`);
});

test("WASI: đồng hồ thật lệch Date.now dưới 10 giây, đồng hồ đơn điệu không lùi, độ phân giải đồng hồ 0..2 bằng Node", { skip: skipRun }, (t) => {
  const b = wgoi();
  const calls = [["w_clock", [0, "0", 1000]], ["doc32", [1000]], ["doc32", [1004]], ["w_clock", [1, "0", 1008]], ["w_yield", []], ["w_clock", [1, "0", 1016]],
    ["doc32", [1008]], ["doc32", [1012]], ["doc32", [1016]], ["doc32", [1020]], ...[0, 1, 2, 3].flatMap(i => [["w_res", [i, 1024 + 8 * i]], ["doc32", [1024 + 8 * i]], ["doc32", [1028 + 8 * i]]])];
  const q = cp.spawnSync(b.elf, [], { input: wcalls(b, calls) }), so = q.stdout, v = [];
  for (let pos = 0; pos < so.length; pos += 8) { const cnt = so.readBigUInt64LE(pos); if (cnt) { pos += 8; v.push(so.readBigUInt64LE(pos)); } else v.push(null); }
  const w64 = (lo, hi) => (v[hi] << 32n) | v[lo];
  assert.equal(v[0], 0n);
  const drift = Number(w64(1, 2) / 1000000n) - Date.now();
  assert.ok(Math.abs(drift) < 10000, `lệch ${drift} ms`);
  assert.ok(w64(8, 9) >= w64(6, 7), "đồng hồ đơn điệu lùi");
  const res = [0, 1, 2, 3].map(i => [v[10 + 3 * i], w64(11 + 3 * i, 12 + 3 * i)]);
  const node = WX.nodeWasi(TMP, b.bytes, { args: [], env: {}, calls: [0, 1, 2, 3].flatMap(i => [["w_res", [i, 2000 + 8 * i]], ["doc32", [2000 + 8 * i]]]) }).res;
  for (const i of [0, 1, 2]) { assert.equal(res[i][0], 0n); assert.equal(String(res[i][1]), node[2 * i + 1], `độ phân giải đồng hồ ${i}`); }
  t.diagnostic(`lệch ${drift} ms; độ phân giải đồng hồ 3 (luồng): x86-64 ${res[3][1]} ns, Node ${node[7]}`);
});

const PIPE_SRC = `@0:3 doc wasi_snapshot_preview1 fd_read 127 127 127 127 : 127
@0:3 viet wasi_snapshot_preview1 fd_write 127 127 127 127 : 127
@0:3 thoat wasi_snapshot_preview1 proc_exit 127 :
@0:5 1
@0:7 2 0 memory
@0:11 0 16 0 0 0 64 0 0 0
@0:1 _start
@2 64 @3 64 @65 0 @65 0 @65 1 @65 8 @16 doc @13 1 @65 8 @40 2 0 @69 @13 1 @12 0 @11 @11
@65 1 @65 0 @65 1 @65 8 @16 viet @16 thoat
@11`;
test("WASI: ghi vào ống đã đóng trả lỗi pipe (64) như Node, không bị tín hiệu SIGPIPE giết", { skip: skipRun, timeout: 60000 }, async () => {
  const b = build(PIPE_SRC), wf = path.join(newDir(), "p.wasm"); fs.writeFileSync(wf, b.bytes);
  fs.writeFileSync(wf + ".json", JSON.stringify({ args: ["p"], env: {} }));
  // đọc stdin tới hết rồi mới ghi: đóng đầu đọc của stdout trước, chờ, rồi mới đóng stdin
  const runClosed = (cmd, args) => new Promise(res => {
    const ch = cp.spawn(cmd, args, { stdio: ["pipe", "pipe", "ignore"] });
    ch.stdout.destroy();
    setTimeout(() => ch.stdin.end(), 500);
    ch.on("exit", (code, sig) => res({ code, sig }));
  });
  assert.deepEqual(await runClosed(process.execPath, ["--no-warnings", "-e", WX.WASI_CHILD, wf, wf + ".json", wf + ".out"]), { code: 64, sig: null }, "Node");
  assert.deepEqual(await runClosed(b.elf, []), { code: 64, sig: null }, "x86-64");
});

// ổ cắm TCP thật trên 127.0.0.1 (tests/o-cam-du.js): Node sập ở các hàm ổ cắm kiểu này nên so với giá trị đúng theo
// đặc tả và Linux, với byte bên kia nhận được; bài ARM64 chạy cùng chương trình trên qemu hoặc chip thật
test("WASI: ổ cắm TCP thật (sock_accept, sock_recv, sock_send, sock_shutdown, cờ nonblock): 30 bước đúng như đặc tả, bên kia nhận đúng byte; 3 lỗi cố ý bị bắt", { skip: skipRun, timeout: 120000 }, async () => {
  const OC = require("./o-cam-du.js");
  const b = build(fs.readFileSync(path.join(__dirname, "o-cam.lenh"), "utf8"));
  const r = await OC.chayOCam(b.elf, []);
  assert.deepEqual({ code: r.code, stderr: r.stderr, got: r.got }, { code: 0, stderr: "", got: OC.NHAN });
  assert.deepEqual(r.res, OC.KY_VONG);
  for (const [ten, f] of [
    ["sock_accept bỏ cờ nonblock", s => s.replace(/\n\s+or r10d, 0x800/g, "")],
    ["sock_shutdown đóng chiều đọc thay chiều gửi", s => s.replace(/mov esi, 1(\n\s+mov eax, 48)/g, "mov esi, 0$1")],
    ["sock_recv chỉ đưa 1 iovec", s => s.replace(/mov qword ptr \[rsi \+ 24\], r12/g, "mov qword ptr [rsi + 24], 1")],
  ]) {
    const asm = f(b.asm); assert.notEqual(asm, b.asm, ten + ": không tìm thấy chỗ để làm hỏng");
    const m = await OC.chayOCam(X.link(asm, "linux", newDir()), []);
    assert.ok(m.code !== 0 || m.got !== OC.NHAN || JSON.stringify(m.res) !== JSON.stringify(OC.KY_VONG), ten + ": không bị bắt");
  }
});

// stdin đóng thật: fstat lúc khởi động lỗi nên fd 0 không vào bảng, đọc ra 8 (Node mở lại fd 0 bằng /dev/null nên không so với Node được)
const CLOSED_SRC = `@0:3 doc wasi_snapshot_preview1 fd_read 127 127 127 127 : 127
@0:3 thoat wasi_snapshot_preview1 proc_exit 127 :
@0:5 1
@0:7 2 0 memory
@0:11 0 16 0 0 0 4 0 0 0
@0:1 _start
@65 0 @65 0 @65 1 @65 8 @16 doc @16 thoat
@11`;
const closedStdin = elf => cp.spawnSync("sh", ["-c", 'exec <&- "$0"', elf]).status;
// đầu đọc stdout đóng trước khi chương trình ghi (stdin chờ 0,3 giây mới hết): trả mã thoát của chương trình
const pipeCode = elf => Number(cp.spawnSync("sh", ["-c", '(sleep 0.3) | ("$0"; echo $? >&2) | true', elf]).stderr.toString().trim());
test("WASI: đọc stdin đã đóng thật trả 8 (badf): fd 0 không vào bảng fd lúc khởi động", { skip: skipRun }, () => {
  assert.equal(closedStdin(build(CLOSED_SRC).elf), 8);
});

test("WASI: hàm nhập ngoài WASI preview1, sai chữ ký, chế độ wasi thiếu _start, chế độ lạ đều bị từ chối khi dịch, báo rõ", () => {
  const head = "@0:5 1\n@0:7 2 0 memory\n";
  const bad = [
    [`@0:3 dong wasi_snapshot_preview1 fd_close 127 : 127\n${head}`, { os: "windows", dirs: [{ host: "a", guest: "/a" }] }, /thư mục mở sẵn chưa hỗ trợ trên Windows/],
    [`@0:3 dong wasi_unstable fd_close 127 : 127\n${head}`, {}, /chưa hỗ trợ \(chỉ WASI preview1\)/],
    [`@0:3 viet wasi_snapshot_preview2 fd_write 127 127 127 : 127\n${head}`, { fix: true }, /fd_write sai chữ ký WASI/],   // trình ghép chặn sai chữ ký trước, nên đổi tên mô-đun sau khi ghép
    [`@0:3 nhuong wasi_snapshot_preview1 sched_yield : 127\n${head}@0:1 f : 127\n@16 nhuong @11`, { mode: "wasi" }, /_start/],
    [`@0:3 nhuong wasi_snapshot_preview1 sched_yield : 127\n${head}@0:1 _start\n@16 nhuong @26 @11`, { mode: "chay" }, /chế độ chay/],
  ];
  for (const [src, opts, re] of bad) {
    const bytes = Buffer.from(assemble(src).bytes);
    if (opts.fix) bytes.set(Buffer.from("preview1"), bytes.indexOf("preview2"));
    assert.throws(() => X.compile(bytes, opts), re);
  }
});

test("cố ý làm hỏng phần WASI (5 kiểu lỗi): lần nào bài so với Node cũng phát hiện", { skip: skipRun, timeout: 600000 }, () => {
  const b = wgoi(), doi = build(fs.readFileSync(path.join(ROOT, "vi-du", "doi-so-wasi.lenh"), "utf8")), pp = build(PIPE_SRC);
  assert.equal(pipeCode(pp.elf), 64, "bản chưa làm hỏng");
  const calls = WX.wasiCalls(1, 40);
  const fuzzBad = asm => { const elf = X.link(asm, "linux", newDir()); try { return WX.wasiCompare(TMP, { ...b, elf }, calls).bad.length > 0; } catch { return true; } };
  const muts = [
    ["kiểm biên cho địa chỉ đúng bằng cỡ bộ nhớ khi độ dài 0", b.asm, s => s.replace(/cmp (\w+), r14\n(\s+)jae (\.Lw\d+_oob)/g, "cmp $1, r14\n$2ja $3"), fuzzBad],
    ["gộp 2048 iovec một lần (vượt IOV_MAX của Linux)", b.asm, s => s.replace(/cmp rdx, 1024/g, "cmp rdx, 2048"), fuzzBad],
    // stdin đóng giờ bị bảng fd chặn trước (8) nên lỗi bảng errno thử bằng ống đã đóng: EPIPE phải ra 64
    ["bảng errno: EPIPE thành io", pp.asm, s => s.replace(/(__errmap:\n\s+\.byte (\d+, ){32})64,/, "$129,"), asm => pipeCode(X.link(asm, "linux", newDir())) !== 64],
    ["không chặn số đồng hồ > 3 (Linux có đồng hồ 4)", b.asm, s => s.replace(/cmp rdi, 3\n(\s+)ja (\.Lw\d+_inval)/g, "cmp rdi, 3\n$1nop"), fuzzBad],
    ["argv bắt đầu lệch một ô (mất đối số 0)", doi.asm, s => s.replace(/add r8, 8\n/g, "add r8, 16\n"), asm => {
      const elf = X.link(asm, "linux", newDir()), args = ["doi", "mot", "hai"];
      return WX.xWasi(elf, args, {}).stdout.toString() !== WX.nodeWasi(TMP, doi.bytes, { args, env: {} }).stdout.toString(); }],
  ];
  for (const [name, asm0, f, found] of muts) {
    const asm = f(asm0);
    assert.notEqual(asm, asm0, `${name}: không tìm thấy chỗ để làm hỏng`);
    assert.ok(found(asm), `${name}: bài so không phát hiện`);
  }
});

// ---------------- 5b. WASI đủ 46 hàm trên Linux: tệp, thư mục, liên kết, poll, tín hiệu, ổ cắm ----------------
// Cùng bộ ca với ARM64 (tests/wasi-du.js): Node (thư mục mở sẵn /sb) và tệp ELF x86-64 (mở "sb" tương đối với thư mục
// làm việc) chạy cùng dãy lệnh gọi, mỗi bên trên một bản sao hộp cát dựng giống hệt. So mọi giá trị trả về, mọi byte đọc
// lại (trừ số inode và mốc giờ "bây giờ"), rồi cả cây tệp. Chỗ cố ý khác Node đánh dấu theo từng lệnh gọi; x86-64 phải
// trả đúng giá trị ARM64 trả (docs/WASI.md).
const DU = require("./wasi-du.js");
let XD = null;
const xdu = () => XD || (XD = build(fs.readFileSync(path.join(__dirname, "arm64", "wasi-du.lenh"), "utf8"), { mode: "goi", dirs: [{ host: "sb", guest: "/sb" }] }));
const duBox = () => DU.duBox(newDir());
function duNode(b, calls, preopens) {
  const d = newDir(), f = n => path.join(d, n);
  fs.writeFileSync(f("m.wasm"), b.bytes); fs.writeFileSync(f("c.json"), JSON.stringify({ preopens, calls }));
  const r = cp.spawnSync(process.execPath, ["--no-warnings", "-e", DU.DU_CHILD, f("m.wasm"), f("c.json"), f("o.json")], { timeout: 120000 });
  return { code: r.status, signal: r.signal, stderr: String(r.stderr), res: fs.existsSync(f("o.json")) ? JSON.parse(fs.readFileSync(f("o.json"), "utf8")) : null };
}
// chạy dãy lệnh gọi bằng tệp ELF trong thư mục root: kết quả từng lệnh (chuỗi như bên Node), mã thoát, tín hiệu
function duX(b, calls, elf, root) {
  const fn = name => b.funcs.find(f => f.name === name);
  const input = Buffer.concat(calls.map(([name, args]) => {
    const buf = Buffer.alloc(8 * (1 + args.length)); buf.writeBigUInt64LE(BigInt(fn(name).index), 0);
    args.forEach((x, j) => buf.writeBigUInt64LE(u64(x), 8 + 8 * j)); return buf;
  }));
  const q = cp.spawnSync(elf, [], { input, cwd: root, maxBuffer: 1 << 26, timeout: 120000 }), so = q.stdout, res = [];
  for (let i = 0, pos = 0; i < calls.length && pos + 8 <= so.length; i++) {
    const k = Number(so.readBigUInt64LE(pos)); pos += 8;
    res.push(k ? String(so.readBigUInt64LE(pos) & (fn(calls[i][0]).results[0] === 127 ? 0xffffffffn : 0xffffffffffffffffn)) : ""); pos += 8 * k;
  }
  return { res, code: q.status, signal: q.signal };
}
function duRun(b, calls, elf) {
  const roots = [duBox(), duBox()], n = duNode(b, calls, { "/sb": path.join(roots[0], "sb") });
  assert.equal(n.code, 0, "Node: " + n.stderr);
  return { n: n.res, x: duX(b, calls, elf, roots[1]), trees: roots.map(DU.duTree) };
}
// so (cách che và nhãn như bài ARM64): trả chỗ khác và các chỗ cố ý khác Node
function duCompare(g, r) {
  const bad = [], known = [], groups = {}, x = r.x.res;
  if (r.x.code !== 0) bad.push(`x86-64 thoát mã ${r.x.code} ${r.x.signal || ""}`);
  g.c.forEach((c, i) => {
    const t = g.tag[i], at = `${i} ${c[0]}(${c[1].join(", ")})`;
    if (t === "bo") return;
    if (t && t.dirent !== undefined) { (groups[t.dirent] = groups[t.dirent] || []).push(i); return; }
    if (t === "fl") { if (String(Number(r.n[i]) & ~3) !== x[i]) bad.push(`${at} fs_flags: x86-64 ${x[i]}, Node ${r.n[i]} (bỏ 2 bit chế độ mở)`); else if (r.n[i] !== x[i]) known.push(i); return; }
    if (t && t.arm !== undefined) { if (x[i] !== String(t.arm)) bad.push(`${at}: x86-64 ${x[i]}, phải ${t.arm}`); else known.push(i); return; }
    if (r.n[i] !== x[i]) bad.push(`${at}: x86-64 ${x[i]}, Node ${r.n[i]}`);
  });
  // vùng fd_readdir: che 8 byte inode của từng mục (Node ghi 0, Linux ghi số thật) rồi so
  const mask = bytes => { const o = bytes.slice(); let p = 0;
    while (p + 24 <= o.length) { const nl = Number(o[p + 16]) | Number(o[p + 17]) << 8; for (let k = 8; k < 16; k++) o[p + k] = "-"; p += 24 + nl; } return o.join(","); };
  for (const [k, idx] of Object.entries(groups)) {
    const get = v => mask(idx.map(i => v[i]));
    if (get(r.n) !== get(x)) bad.push(`fd_readdir nhóm ${k}: x86-64 ${get(x).slice(0, 120)}, Node ${get(r.n).slice(0, 120)}`);
  }
  // cây tệp: Node có thêm đúng tệp rỗng sb/a.txt, tạo qua liên kết treo s1 khi không theo liên kết
  const nodeTree = r.trees[0].filter(e => e !== "sb/a.txt 0 ");
  if (nodeTree.length !== r.trees[0].length - 1) bad.push("Node không tạo sb/a.txt như đã biết");
  if (nodeTree.join("\n") !== r.trees[1].join("\n")) bad.push(`cây tệp x86-64 khác Node: ${r.trees[1].filter(e => !nodeTree.includes(e)).concat(nodeTree.filter(e => !r.trees[1].includes(e))).join(" | ")}`);
  return { bad, known };
}
test("WASI đủ 46 hàm (tệp, thư mục, liên kết, poll, tín hiệu, ổ cắm) trên hộp cát giống hệt: x86-64 khớp Node, chỗ cố ý khác đúng như ARM64", { skip: skipRun, timeout: 600000 }, (t) => {
  const g = DU.duCalls(), w = xdu(), { bad, known } = duCompare(g, duRun(w, g.c, w.elf));
  t.diagnostic(`${g.c.length} lệnh gọi, ${new Set(g.c.filter(c => c[0].startsWith("w_")).map(c => c[0])).size} hàm WASI được gọi; ${known.length} chỗ cố ý khác Node`);
  assert.deepEqual(bad.slice(0, 40), []);
});
test("WASI: ca làm Node treo hoặc sập (mốc tuyệt đối đã qua, fd sai cùng fd khác, cờ giờ mâu thuẫn, accept trên stdio): x86-64 trả theo đặc tả", { skip: skipRun, timeout: 120000 }, () => {
  const w = xdu(), { b, want } = DU.duHang(), r = duX(w, b.c, w.elf, duBox());
  assert.equal(r.code, 0);
  for (const [i, v] of want) assert.equal(r.res[i], v, `${i} ${b.c[i][0]}(${b.c[i][1].join(", ")})`);
});
test("WASI: proc_raise với tín hiệu làm chết tiến trình: x86-64 chết đúng tín hiệu đó như Node; tín hiệu Linux không có thì 52", { skip: skipRun, timeout: 120000 }, () => {
  const w = xdu();
  for (const [s, sig] of [[1, "SIGHUP"], [2, "SIGINT"], [6, "SIGABRT"], [9, "SIGKILL"], [15, "SIGTERM"], [30, "SIGSYS"]]) {
    const calls = [["w_proc_raise", [s]]];
    assert.equal(duNode(w, calls, {}).signal, sig, `Node, tín hiệu WASI ${s}`);
    assert.equal(duX(w, calls, w.elf, duBox()).signal, sig, `x86-64, tín hiệu WASI ${s}`);
  }
  const b = new DU.DuGoi(); for (const s of [26, 27, 28, 29]) b.call("proc_raise", s);
  assert.deepEqual(duX(w, b.c, w.elf, duBox()).res, ["52", "52", "52", "52"]);
});

test("cố ý làm hỏng phần WASI đủ 46 hàm (9 kiểu lỗi, 2 kiểu riêng của x86-64): lần nào bài so với Node cũng phát hiện", { skip: skipRun, timeout: 600000 }, () => {
  const w = xdu(), g = DU.duCalls();
  const detect = asm => { const elf = X.link(asm, "linux", newDir()); try { return duCompare(g, duRun(w, g.c, elf)).bad.length > 0; } catch { return true; } };
  const errmap = (s, i, v) => s.replace(/(__errmap:\n\s+\.byte )([\d, ]+)/, (m, h, list) => { const a = list.split(", "); a[i] = String(v); return h + a.join(", "); });
  const muts = [
    ["liên kết tuyệt đối không bị chặn", s => s.replace(/(cmp byte ptr \[rdx\], 47\n\s+)je __wf76/, "$1nop")],
    ['đường chuẩn hoá thành ".." không bị chặn', s => s.replace(/(cmp rax, 2\n\s+)je __wf76/, "$1nop")],
    ["bảng errno: ENOTEMPTY thành io", s => errmap(s, 39, 29)],
    ["poll_oneoff ghi loại sự kiện 0", s => s.replace("mov byte ptr [rcx + 10], dil", "mov byte ptr [rcx + 10], 0")],
    ["fd_allocate không nới tệp", s => s.replace(/(cmp qword ptr \[rip \+ __wst \+ 48\], rsi\n\s+)jae/, "$1jmp")],
    ["fd_readdir lệch cookie một mục", s => s.replace(/(cmp rax, rcx\n\s+)jbe (\.Lw\d+_ent)/, "$1jb $2")],
    ["path_filestat_set_times bỏ bước stat (Linux không báo lỗi đường khi cả hai mốc OMIT)",
      s => s.replace(/(mov r10d, 0x100\n\s+)mov eax, 262\n\s+syscall\n\s+cmp rax, -4095\n\s+jae __werr\n(?=(?:.*\n){0,4}?\s+call __wtimes)/, "$1nop\n")],
    ["đọc st_mode ở chỗ của aarch64 (+16 thay vì +24)", s => s.replace(/(__wfst:\n(?:.*\n)*?\s+)mov eax, dword ptr \[rsi \+ 24\]/, "$1mov eax, dword ptr [rsi + 16]")],
    ["O_NOFOLLOW theo số của aarch64 (0x8000)", s => s.replace(`or edx, ${0x20000 | 0x80000}`, `or edx, ${0x8000 | 0x80000}`)],
  ];
  assert.ok(!detect(w.asm), "bản chưa làm hỏng cũng bị coi là sai (phép đối chứng hỏng)");
  for (const [name, f] of muts) {
    const asm = f(w.asm);
    assert.notEqual(asm, w.asm, `${name}: không tìm thấy chỗ để làm hỏng`);
    assert.ok(detect(asm), `${name}: bài so không phát hiện`);
  }
});
const ALLOWED = new Set(Object.values(X.LENH_DUOC_DUNG).join(" ").split(" "));
function mnemonics(file) {
  const txt = cp.execFileSync("llvm-objdump", ["-d", "--no-show-raw-insn", "--no-leading-addr", "-M", "intel", file], { maxBuffer: 1 << 28 }).toString();
  const seen = new Set();
  for (const l of txt.split("\n")) {
    if (!/^\s+[^\s#]/.test(l)) continue;           // dòng chỉ có chú thích "# ..." (llvm-objdump ngắt dòng dài) thì bỏ
    const w = l.trim().split(/\s+/);
    seen.add(w[0]); if (w[0] === "rep") seen.add(w[1]);
  }
  return seen;
}
const hasObjdump = has("llvm-objdump");
test("tập lệnh: mọi lệnh máy trong các tệp đã ghép đều có trên chip Ivy Bridge (không AVX2, BMI, LZCNT, TZCNT)", { skip: skipRun || (hasObjdump ? false : "thiếu llvm-objdump"), timeout: 300000 }, (t) => {
  assert.ok(BUILT.length > 20, `chỉ có ${BUILT.length} tệp (bài này phải chạy sau các bài trên)`);
  const all = new Set();
  for (const f of BUILT) for (const m of mnemonics(f)) all.add(m);
  const bad = [...all].filter(m => !ALLOWED.has(m));
  assert.deepEqual(bad, []);
  for (const must of ["popcnt", "roundss", "roundsd", "bsr", "bsf", "cvttsd2si"]) assert.ok(all.has(must), `không thấy ${must}: bài này có đọc đúng tệp không?`);
  t.diagnostic(`${BUILT.length} tệp, ${all.size} lệnh khác nhau`);
  // đối chứng: một lệnh ngoài danh sách (lzcnt, có từ Haswell) phải bị phát hiện
  const d = newDir(); fs.writeFileSync(path.join(d, "a.s"), ".intel_syntax noprefix\n.globl _start\n_start:\n lzcnt eax, ecx\n");
  cp.execFileSync("clang", ["--target=x86_64-linux-gnu", "-c", path.join(d, "a.s"), "-o", path.join(d, "a.o")]);
  assert.ok(!ALLOWED.has([...mnemonics(path.join(d, "a.o"))][0]));
});

// Bản Windows chạy thử trên Linux: cùng hợp ngữ đích Windows, ghép thành ELF với kernel32 giả (tests/x64/kernel32-gia.s).
// Cách này kiểm phần riêng của Windows trong bộ dịch (cách gọi Win64, canh ngăn xếp, vòng đọc/ghi dở dang, VirtualAlloc
// giữ chỗ rồi xin dần khi memory.grow), không kiểm được bộ nạp PE và kernel32 thật.
const K32GIA = path.join(__dirname, "x64", "kernel32-gia.s"), K32GIAC = path.join(__dirname, "x64", "kernel32-gia-wasi.c");
function linkWinOnLinux(asm) {
  const d = newDir(), o = f => path.join(d, f), cc = a => cp.execFileSync("clang", ["--target=x86_64-linux-gnu", "-c", ...a]);
  fs.writeFileSync(o("p.s"), asm);
  cc([o("p.s"), "-o", o("p.o")]); cc([K32GIA, "-o", o("k.o")]);
  cc(["-O2", "-ffreestanding", "-fno-builtin", "-fno-stack-protector", "-mgeneral-regs-only", K32GIAC, "-o", o("kc.o")]);
  cp.execFileSync("ld.lld", ["-static", "-e", "_start", o("p.o"), o("k.o"), o("kc.o"), "-o", o("p")]);
  return o("p");
}
function buildWinOnLinux(src, opts = {}) {
  const bytes = assemble(src).bytes, r = X.compile(bytes, { ...opts, os: "windows" });
  return { bytes, elf: linkWinOnLinux(r.asm), funcs: r.funcs, asm: r.asm, wide: r.wide };
}
test("Windows (bản đích Windows chạy với kernel32 giả trên Linux): số nguyên, bộ nhớ, memory.grow, bẫy, bảng hàm, số thực khớp Node", { skip: skipRun, timeout: 900000 }, (t) => {
  let n = 0;
  const go = (src, calls) => { const r = compare(buildWinOnLinux(src), calls); assert.deepEqual(r.bad.slice(0, 10), []); n += r.n; return r; };
  go(opModule(), opCalls());
  const E = 65536;
  // bộ nhớ không khai trần: giữ chỗ 256 trang, xin dần khi memory.grow
  const GROW = "@0:5 1\n@0:1 co : 127\n@63 @11\n@0:1 mo_rong 127 : 127\n@32 0 @64 @11\n@0:1 ghi 127 127\n@32 0 @32 1 @54 2 0 @11\n@0:1 nap 127 : 127\n@32 0 @40 2 0 @11";
  const mem = go(GROW, [["ghi", [8, 5]], ["nap", [8]], ["co", []], ["mo_rong", [1]], ["ghi", [2 * E - 4, 7]], ["nap", [2 * E - 4]],
    ["mo_rong", [3]], ["ghi", [5 * E - 4, 9]], ["nap", [5 * E - 4]], ["mo_rong", [251]], ["mo_rong", [0]], ["ghi", [256 * E - 4, 3]],
    ["nap", [256 * E - 4]], ["mo_rong", [0xffffffff]], ["co", []], ["nap", [256 * E - 3]], ["nap", [E - 4]]]);
  assert.equal(show(mem.x[8]), "9");                     // trang thứ 5 vừa xin bằng VirtualAlloc đọc ghi được
  assert.equal(show(mem.x[12]), "3");                    // trang cuối của trần 256 trang
  assert.equal(show(mem.x[15]), "bẫy oob");
  // quá trần mặc định 256 trang thì memory.grow trả -1 (Node không có trần này nên chỉ kiểm bên x86-64, như ARM64)
  assert.deepEqual(runX(buildWinOnLinux(GROW), [["mo_rong", [255]], ["mo_rong", [1]], ["co", []]]).map(show), ["1", "4294967295", "256"]);
  go(CTRL, [["de_quy", [3000]], ["vo_tan", [1]], ["dem", [1000]], ["khong_den", []], ["hai_kq", [41]]]);
  go(TBL(), [].concat(TPROBE, ...[1, 2, 3].map(s => tableCalls(s * 7919, 80))));
  go(BULK(), [].concat(...[1, 2, 3].map(s => bulkCalls(s * 104729, 60))));
  const fl = fcompare(buildWinOnLinux(fopsSrc(FOPS)), FOPS);
  assert.deepEqual(fl.bad.slice(0, 10), []);
  n += fl.n;
  t.diagnostic(`${n} lệnh gọi`);
});

test("kernel32 giả bắt được lỗi gọi Win64 (3 kiểu lỗi cố ý): ngăn xếp lệch, giữ giá trị trong thanh ghi bị phép hỏng, quên xin trang", { skip: skipRun, timeout: 300000 }, () => {
  const b = buildWinOnLinux(MEM), E = 65536;
  const calls = [["ghi64", [8, 5]], ["nap64", [8]], ["mo_rong", [1]], ["ghi32", [2 * E - 4, 7]], ["nap32", [2 * E - 4]], ["nap32", [2 * E - 3]], ["co", []]];
  assert.deepEqual(compare(b, calls).bad, []);
  const relink = linkWinOnLinux;
  const muts = [
    ["không canh ngăn xếp 16 byte", s => s.replace(/and rsp, -16\n    sub rsp, 48/g, "sub rsp, 48")],
    ["vòng đọc giữ số byte còn thiếu ở r10 (Win64 cho phép bên được gọi làm hỏng) thay vì rbx", s => s.replace(/__read_exact:[^]*?\.Lrret:/, x => x.replace(/rbx/g, "r10").replace("push r10", "push rbx").replace("pop r10", "pop rbx"))],
    ["memory.grow quên xin trang (bỏ gọi __commit)", s => s.replace(/push rcx\n    push rdx\n    mov rax, rdx\n    shl rax, 16\n    call __commit/, "push rcx\n    push rdx\n    mov rax, rdx\n    shl rax, 16\n    mov eax, 1")],
  ];
  for (const [name, f] of muts) {
    const asm = f(b.asm);
    assert.notEqual(asm, b.asm, `${name}: không tìm thấy chỗ để làm hỏng`);
    const elf = relink(asm);
    let found; try { found = compare({ ...b, elf }, calls).bad.length > 0; } catch { found = true; }
    assert.ok(found, `${name}: bài so không phát hiện`);
  }
});

const LINKW = has("lld-link") && has("llvm-dlltool");
test("Windows: ghép ra tệp PE x86-64, chỉ nhập hàm kernel32.dll thật sự dùng, cùng tập lệnh Ivy Bridge (chưa chạy được ở đây)", { skip: !LLVM || !LINKW ? "thiếu clang, lld-link hoặc llvm-dlltool" : !hasObjdump ? "thiếu llvm-objdump" : false, timeout: 120000 }, () => {
  for (const src of [TBL(), BULK(), opModule(), fopsSrc(FOPS), fs.readFileSync(path.join(ROOT, "vi-du", "fibonacci.lenh"), "utf8"), SD.VEC.src, SD.VECF.src]) {
    const r = X.compile(assemble(src).bytes, { os: "windows" });
    const exe = X.link(r.asm, "windows", newDir());
    const head = fs.readFileSync(exe);
    assert.equal(head.toString("latin1", 0, 2), "MZ");
    const pe = head.readUInt32LE(0x3c);
    assert.equal(head.toString("latin1", pe, pe + 4), "PE\0\0");
    assert.equal(head.readUInt16LE(pe + 4), 0x8664, "máy đích phải là x86-64");
    assert.equal(head.readUInt16LE(pe + 24 + 68), 3, "hệ con phải là cửa sổ lệnh (console)");
    const p = cp.execFileSync("llvm-objdump", ["-p", exe]).toString();
    const dlls = [...p.matchAll(/DLL Name: (\S+)/g)].map(x => x[1].toLowerCase());
    assert.deepEqual(dlls, ["kernel32.dll"]);
    const names = [...p.matchAll(/^\s+\d+\s+(\w+)\s*$/gm)].map(x => x[1]).sort();
    assert.deepEqual(names, [...X.K32].filter(n => names.includes(n)).sort());
    assert.ok(names.length >= 4 && names.every(n => X.K32.includes(n)), names.join(","));
    const bad = [...mnemonics(exe)].filter(m => !ALLOWED.has(m));
    assert.deepEqual(bad, []);
  }
});

// ---------------- 7. WASI trên Windows (bước 1), chạy bằng kernel32 giả ----------------
// Dòng lệnh Windows là một chuỗi; tệp chạy tự tách đối số theo luật của C runtime Microsoft. Hàm tách dưới đây là bản
// tham chiếu bằng JS, được kiểm với bảng ví dụ trong tài liệu Microsoft ("Parsing C command-line arguments") trước khi
// dùng để tính đối số đưa cho Node.
function ucrtArgs(cmd) {
  const out = []; let i = 0, a = "", q = false;
  for (; i < cmd.length && (q || (cmd[i] !== " " && cmd[i] !== "\t")); i++) if (cmd[i] === '"') q = !q; else a += cmd[i];
  out.push(a);
  for (;;) {
    while (cmd[i] === " " || cmd[i] === "\t") i++;
    if (i >= cmd.length) return out;
    a = ""; q = false;
    while (i < cmd.length && (q || (cmd[i] !== " " && cmd[i] !== "\t"))) {
      if (cmd[i] === "\\") {
        let n = 0; while (cmd[i] === "\\") { n++; i++; }
        if (cmd[i] === '"') { a += "\\".repeat(n >> 1); if (n & 1) { a += '"'; i++; } } else a += "\\".repeat(n);
      } else if (cmd[i] === '"') { if (q && cmd[i + 1] === '"') { a += '"'; i += 2; } else { q = !q; i++; } }
      else a += cmd[i++];
    }
    out.push(a);
  }
}
const MS_DOC = [[`"a b c" d e`, ["a b c", "d", "e"]], [`"ab\\"c" "\\\\" d`, ['ab"c', "\\", "d"]], [`a\\\\\\b d"e f"g h`, ["a\\\\\\b", "de fg", "h"]],
  [`a\\\\\\"b c d`, ['a\\"b', "c", "d"]], [`a\\\\\\\\"b c" d e`, ["a\\\\b c", "d", "e"]], [`a"b"" c d`, ['ab" c d']]];
test("tách dòng lệnh Windows (bản tham chiếu JS) khớp bảng ví dụ của Microsoft", () => {
  for (const [cmd, want] of MS_DOC) assert.deepEqual(ucrtArgs("p.exe " + cmd).slice(1), want, cmd);
  assert.deepEqual(ucrtArgs(`"C:\\Program Files\\p.exe" x`), ["C:\\Program Files\\p.exe", "x"]);
});
const xWin = (elf, cmd, env, stdin) => { const r = cp.spawnSync(elf, [cmd], { env, input: stdin || Buffer.alloc(0), maxBuffer: 1 << 26 }); return { code: r.status, stdout: r.stdout, stderr: r.stderr }; };
const nodeEnv = env => Object.fromEntries(Object.entries(env).filter(([k]) => !k.startsWith("=")));
let WGW = null;
const wgoiWin = () => WGW || (WGW = buildWinOnLinux(WREAD("wasi-goi.lenh")));

test("WASI Windows: 11 hàm gọi trực tiếp (cùng bộ ca với Linux) khớp Node", { skip: skipRun, timeout: 600000 }, (t) => {
  const b = wgoiWin(); let total = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const calls = WX.wasiCalls(seed, 120), r = WX.wasiCompare(TMP, b, calls);
    assert.deepEqual(r.bad.slice(0, 5), [], `hạt ${seed}`); total += calls.length;
  }
  t.diagnostic(`${total} lệnh gọi`);
});

const WIN_CMDS = ["p.exe", "p.exe mot hai ba", ...MS_DOC.map(([c]) => "p.exe " + c), `"C:\\Program Files\\p.exe"  "xin chào"  ""  日本語 😀 @_x`,
  "p.exe \t a\tb ", `p.exe "x""y" "" ""`, "p.exe " + Array.from({ length: 60 }, (_, i) => "a" + i).join(" "), "p.exe " + "x".repeat(5000), ""];
test("WASI Windows: chạy chương trình với dòng lệnh, biến môi trường (có biến =C: bị bỏ), stdin: khớp Node", { skip: skipRun, timeout: 600000 }, (t) => {
  const doi = buildWinOnLinux(fs.readFileSync(path.join(ROOT, "vi-du", "doi-so-wasi.lenh"), "utf8")), ct = buildWinOnLinux(WREAD("wasi-chuong-trinh.lenh"));
  const xin = buildWinOnLinux(fs.readFileSync(path.join(ROOT, "vi-du", "xin-chao-wasi.lenh"), "utf8"));
  const cases = [[xin, "xin-chao.exe", {}, ""], ...WIN_CMDS.map(c => [doi, c, {}, ""])];
  const bin = Buffer.from(Array.from({ length: 3000 }, (_, i) => (i * 37 + 11) & 255));
  for (const [env, stdin] of [[{}, ""], [{ A: "1", B: "xin chào", "=C:": "=C:\\thu" }, "abc"], [{ K: "=", RONG: "" }, bin],
    [Object.fromEntries(Array.from({ length: 40 }, (_, i) => ["BIEN_" + i, "giá trị " + i])), "dòng 1\ndòng 2\n"]])
    cases.push([ct, "chuong-trinh.exe", env, stdin]);
  for (const [b, cmd, env, stdin] of cases) {
    const a = xWin(b.elf, cmd, env, Buffer.from(stdin)), n = WX.nodeWasi(TMP, b.bytes, { args: ucrtArgs(cmd), env: nodeEnv(env) }, Buffer.from(stdin));
    const tag = `${JSON.stringify(cmd).slice(0, 40)}, ${Object.keys(env).length} biến`;
    assert.equal(a.code, n.code, tag + ": mã thoát");
    assert.equal(a.stdout.toString("latin1"), n.stdout.toString("latin1"), tag + ": stdout");
    assert.equal(a.stderr.toString("latin1"), n.stderr.toString("latin1"), tag + ": stderr");
  }
  t.diagnostic(`${cases.length} lần chạy`);
});

test("SIMD trên Windows (kernel32 giả): 184 lệnh số nguyên, 52 lệnh số thực, bài điều khiển và WASI có v128 khớp Node", { skip: skipRun, timeout: 900000 }, (t) => {
  const b = buildWinOnLinux(SD.VEC.src);
  assert.ok(b.wide);
  const r = compare(b, SD.vecCalls(7, 6).concat(SD.vecEdgeCalls()));
  assert.deepEqual(r.bad.slice(0, 5), []);
  const f = SD.compareF(buildWinOnLinux(SD.VECF.src), SD.vecGridF(), runX, K.runNode, "x86-64 Windows");
  assert.deepEqual(f.bad.slice(0, 5), []);
  const cb = buildWinOnLinux(SD.VCTL()), c = compare(cb, vctlCalls(cb, 77, 150, false));
  assert.deepEqual(c.bad.slice(0, 5), []);
  const w = buildWinOnLinux(WASI_V128), a = xWin(w.elf, "p", {}, Buffer.alloc(0));
  assert.ok(w.wide && w.asm.includes("call fw0"));
  assert.equal(a.code, 0); assert.equal(a.stdout.toString(), "Hi!\nB\n");
  t.diagnostic(`${r.n + f.n + c.n} lệnh gọi`);
});

test("WASI Windows: đồng hồ thật lệch Date.now dưới 10 giây, đơn điệu không lùi, độ phân giải 1, 1, 100, 100 như uvwasi", { skip: skipRun }, (t) => {
  const b = wgoiWin();
  const calls = [["w_clock", [0, "0", 1000]], ["doc32", [1000]], ["doc32", [1004]], ["w_clock", [1, "0", 1008]], ["w_yield", []], ["w_clock", [1, "0", 1016]],
    ["doc32", [1008]], ["doc32", [1012]], ["doc32", [1016]], ["doc32", [1020]], ...[0, 1, 2, 3].flatMap(i => [["w_res", [i, 1024 + 8 * i]], ["doc32", [1024 + 8 * i]]]),
    ["w_clock", [2, "0", 1100]], ["doc32", [1104]], ["w_clock", [3, "0", 1108]], ["doc32", [1112]]];
  const r = WX.xCalls(b, calls), v = r.res.map(x => x === "" ? null : BigInt(x)), w64 = (lo, hi) => (v[hi] << 32n) | v[lo];
  assert.equal(r.code, 0);
  const drift = Number(w64(1, 2) / 1000000n) - Date.now();
  assert.ok(Math.abs(drift) < 10000, `lệch ${drift} ms`);
  assert.ok(w64(8, 9) >= w64(6, 7), "đồng hồ đơn điệu lùi");
  assert.deepEqual([11, 13, 15, 17].map(k => v[k]), [1n, 1n, 100n, 100n]);
  assert.deepEqual([18, 20].map(k => v[k]), [0n, 0n]);                 // đồng hồ CPU trả 0 (thành công); giá trị < 2^32 ns
  t.diagnostic(`lệch ${drift} ms`);
});

test("WASI Windows: stdin đóng trả 8, ghi vào ống đã đóng trả 64 (không có SIGPIPE)", { skip: skipRun, timeout: 60000 }, async () => {
  assert.equal(closedStdin(buildWinOnLinux(CLOSED_SRC).elf), 8);
  const elf = buildWinOnLinux(PIPE_SRC).elf;
  const code = await new Promise(res => {
    const ch = cp.spawn(elf, [], { stdio: ["pipe", "pipe", "ignore"] });
    ch.stdout.destroy(); setTimeout(() => ch.stdin.end(), 500); ch.on("exit", c => res(c));
  });
  assert.equal(code, 64);
});

test("cố ý làm hỏng phần WASI riêng của Windows (4 kiểu lỗi): lần nào bài so cũng phát hiện", { skip: skipRun, timeout: 600000 }, () => {
  const doi = buildWinOnLinux(fs.readFileSync(path.join(ROOT, "vi-du", "doi-so-wasi.lenh"), "utf8")), ct = buildWinOnLinux(WREAD("wasi-chuong-trinh.lenh"));
  const cl = buildWinOnLinux(CLOSED_SRC);                 // đọc stdin một lần rồi thoát với mã = errno
  const runDiff = (b, cmd, env, stdin) => asm => { const a = xWin(linkWinOnLinux(asm), cmd, env, Buffer.from(stdin)), n = WX.nodeWasi(TMP, b.bytes, { args: ucrtArgs(cmd), env: nodeEnv(env) }, Buffer.from(stdin));
    return a.code !== n.code || Buffer.compare(a.stdout, n.stdout) !== 0; };
  const drift = asm => { const r = WX.xCalls({ ...wgoiWin(), elf: linkWinOnLinux(asm) }, [["w_clock", [0, "0", 1000]], ["doc32", [1004]]]);
    return Math.abs(Number((BigInt(r.res[1]) << 32n) / 1000000n) - Date.now()) > 10000; };
  const muts = [
    ['"" trong ngoặc kép không còn là " thường', doi.asm, s => s.replace(/cmp byte ptr \[rsi \+ 1\], 34\n(\s+)jne \.Lwa_qt/, "jmp .Lwa_qt\n$1nop"), runDiff(doi, `p.exe "x""y" z`, {}, "")],
    ["không bỏ biến môi trường bắt đầu bằng =", ct.asm, s => s.replace(/cmp eax, 61\n(\s+)je \.Lwa_ev1/, "nop\n$1nop"), runDiff(ct, "p.exe", { A: "1", "=C:": "=C:\\x" }, "")],
    ["đọc: ống bị đóng (109) coi là lỗi thay vì hết dữ liệu", cl.asm, s => s.replace(/cmp eax, 109\n(\s+)je (\.Lw\d+_done)\n(\s+)cmp eax, 38/, "cmp eax, 38"), runDiff(cl, "p.exe", {}, "")],
    ["giờ thật quên trừ mốc 1601 -> 1970", wgoiWin().asm, s => s.replace(/movabs rcx, 116444736000000000\n(\s+)sub rax, rcx/, "movabs rcx, 116444736000000000\n$1nop"), drift],
  ];
  for (const [name, asm0, f, found] of muts) {
    const asm = f(asm0);
    assert.notEqual(asm, asm0, `${name}: không tìm thấy chỗ để làm hỏng`);
    assert.ok(found(asm), `${name}: bài so không phát hiện`);
  }
});

test("WASI Windows: ghép ra PE chỉ nhập kernel32 (thêm bcrypt khi có random_get), đúng tập lệnh Ivy Bridge", { skip: !LLVM || !LINKW ? "thiếu clang, lld-link hoặc llvm-dlltool" : !hasObjdump ? "thiếu llvm-objdump" : false, timeout: 120000 }, () => {
  for (const [f, dlls] of [["wasi-goi.lenh", ["bcrypt.dll", "kernel32.dll"]], ["wasi-chuong-trinh.lenh", null], ["../../vi-du/doi-so-wasi.lenh", ["kernel32.dll"]]]) {
    const r = X.compile(assemble(WREAD(f)).bytes, { os: "windows" }), exe = X.link(r.asm, "windows", newDir());
    const p = cp.execFileSync("llvm-objdump", ["-p", exe]).toString();
    const got = [...p.matchAll(/DLL Name: (\S+)/g)].map(x => x[1].toLowerCase()).sort();
    if (dlls) assert.deepEqual(got, dlls, f);
    const names = [...p.matchAll(/^\s+\d+\s+(\w+)\s*$/gm)].map(x => x[1]);
    assert.ok(names.every(n => X.K32.includes(n) || n === "BCryptGenRandom"), names.join(","));
    assert.deepEqual([...mnemonics(exe)].filter(m => !ALLOWED.has(m)), [], f);
  }
});

// ---------------- 8. WASI trên Windows (bước 2: 35 hàm bảng fd), chạy bằng kernel32 giả ----------------
// Bản Windows chỉ có stdio (không có thư mục mở sẵn). Cùng dãy lệnh gọi chạy bằng bản Linux x86-64 (đã so với Node ở
// mục 6) và bản Windows trên kernel32 giả, fd 2 lần lượt là /dev/null (thiết bị ký tự), tệp thường, FIFO (ống) và ổ cắm;
// so từng giá trị. Chỗ Windows cố ý khác ghi ở winKnown (docs/WASI.md). fd 0, 1 dành cho giao thức gọi nên chỉ thử
// những lệnh không đụng tới dữ liệu của chúng.
let WDUW = null, WDUL = null;
const DU_SRC = () => fs.readFileSync(path.join(__dirname, "arm64", "wasi-du.lenh"), "utf8");
const wduWin = () => WDUW || (WDUW = buildWinOnLinux(DU_SRC(), { mode: "goi" }));
const wduLinux = () => WDUL || (WDUL = build(DU_SRC(), { mode: "goi" }));
function fd2Of(kind) {
  const d = newDir();
  if (kind === "null") return fs.openSync("/dev/null", "r+");
  if (kind === "file") { const f = path.join(d, "e.txt"); fs.writeFileSync(f, "0123456789"); return fs.openSync(f, "r+"); }
  if (kind === "fifo") { const f = path.join(d, "p"); cp.execFileSync("mkfifo", [f]); return fs.openSync(f, "r+"); }
  if (kind === "fifo-w") { const f = path.join(d, "p"); cp.execFileSync("mkfifo", [f]); fs.openSync(f, "r+"); return fs.openSync(f, "w"); }   // chỉ ghi, như stderr là ống trên Windows
  return "pipe";                                          // Node dựng ổ cắm (socketpair) cho stdio "pipe" trên Linux
}
function emptyPipePoll() {
  const p = new DU.DuGoi(); p.zero(2000, 96); p.w64(2000, 79); p.w32(2008, 1); p.w32(2016, 2); p.w64(2024, 1000000000);
  p.w64(2048, 89); p.w32(2064, 1); p.w64(2072, 5000000); p.call("poll_oneoff", 2000, 3000, 2, 3500); p.r32(3500); p.r64(3000); p.r32(3008); return p;
}
function duStdio(b, calls, kind) {
  const fn = name => b.funcs.find(f => f.name === name);
  const input = Buffer.concat(calls.map(([name, args]) => {
    const buf = Buffer.alloc(8 * (1 + args.length)); buf.writeBigUInt64LE(BigInt(fn(name).index), 0);
    args.forEach((x, j) => buf.writeBigUInt64LE(u64(x), 8 + 8 * j)); return buf;
  }));
  const q = cp.spawnSync(b.elf, [], { input, stdio: ["pipe", "pipe", fd2Of(kind)], maxBuffer: 1 << 26, timeout: 60000 }), so = q.stdout, res = [];
  for (let i = 0, pos = 0; i < calls.length && pos + 8 <= so.length; i++) {
    const k = Number(so.readBigUInt64LE(pos)); pos += 8;
    res.push(k ? String(so.readBigUInt64LE(pos) & (fn(calls[i][0]).results[0] === 127 ? 0xffffffffn : 0xffffffffffffffffn)) : ""); pos += 8 * k;
  }
  return { res, code: q.status, signal: q.signal };
}
// dãy lệnh gọi trên stdio; kind quyết định lệnh nào chạy được mà không chặn (đọc FIFO, ổ cắm rỗng thì chặn)
const stdioDuCalls = WX.stdioDuCalls;
// chỗ Windows cố ý khác (docs/WASI.md): giá trị Windows phải trả, hoặc undefined nếu phải bằng Linux
function winKnown(kind, [name, args]) {
  if (name === "w_fd_fdstat_set_flags" && (args[1] & 31) && args[0] === 2) return "52";
  if ((name === "w_fd_datasync" || name === "w_fd_sync") && args[0] === 2 && kind === "null") return "0";   // NUL: xong ngay; Linux fsync /dev/null 28
  if (name === "w_fd_seek" && args[0] === 2 && kind === "null" && String(args[1]).startsWith("-")) return "28";   // NUL lùi về âm: Windows từ chối, Linux /dev/null 0; POSIX cho phép cả hai
  return undefined;
}
test("WASI Windows bước 2: 35 hàm bảng fd trên stdio (fd 2 là thiết bị ký tự, tệp, FIFO, ổ cắm) khớp bản Linux x86-64, trừ chỗ cố ý khác", { skip: skipRun, timeout: 600000 }, (t) => {
  const w = wduWin(), l = wduLinux(); let n = 0, known = 0;
  for (const kind of ["null", "file", "fifo", "sock"]) {
    const g = stdioDuCalls(kind), a = duStdio(w, g.c, kind), b = duStdio(l, g.c, kind);
    assert.equal(a.code, 0, `${kind}: Windows thoát ${a.code} ${a.signal || ""}`); assert.equal(b.code, 0, `${kind}: Linux thoát ${b.code}`);
    assert.equal(a.res.length, g.c.length, kind); assert.equal(b.res.length, g.c.length, kind);
    const bad = [];
    g.c.forEach((c, i) => {
      const k = winKnown(kind, c), at = `${kind} ${i} ${c[0]}(${c[1].join(", ")})`;
      if (k !== undefined) { if (a.res[i] !== k) bad.push(`${at}: Windows ${a.res[i]}, phải ${k}`); else known++; }
      else if (a.res[i] !== b.res[i]) bad.push(`${at}: Windows ${a.res[i]}, Linux ${b.res[i]}`);
    });
    assert.deepEqual(bad.slice(0, 20), []);
    n += g.c.filter(c => c[0].startsWith("w_")).length;
  }
  t.diagnostic(`${n} lệnh gọi WASI, ${known} chỗ cố ý khác`);
});
test("WASI Windows bước 2: ổ cắm (không dùng ws2_32: ống, thiết bị ký tự 57, ổ cắm thật 52) và proc_raise (2, 3, 9, 15 thoát mã 1, còn lại 52)", { skip: skipRun, timeout: 120000 }, () => {
  const w = wduWin(), l = wduLinux();
  const b = new DU.DuGoi(); b.w32(700, 800); b.w32(704, 4);
  b.call("sock_send", 2, 700, 1, 0, 900); b.call("sock_shutdown", 2, 2); b.call("sock_accept", 2, 0, 900);
  b.call("sock_send", 2, 700, 1, 1, 900); b.call("sock_shutdown", 2, 1); b.call("sock_accept", 2, 1, 900); b.call("sock_send", 9, 700, 1, 0, 900);
  const want = { null: ["57", "57", "57", "28", "58", "58", "8"], file: ["76", "76", "76", "28", "58", "58", "8"], fifo: ["57", "57", "57", "28", "58", "58", "8"], sock: ["52", "52", "52", "28", "58", "58", "8"] };
  const only = (c, r) => r.res.filter((_, i) => c[i][0].startsWith("w_"));
  for (const kind of ["null", "file", "fifo", "sock"]) {
    assert.deepEqual(only(b.c, duStdio(w, b.c, kind)), want[kind], `Windows, fd 2 ${kind}`);
    if (kind !== "sock") assert.deepEqual(only(b.c, duStdio(l, b.c, kind)), want[kind], `Linux, fd 2 ${kind}`);
  }
  // ống mới, chưa ai ghi: đọc fd 2 chưa sẵn sàng, chỉ đồng hồ 5 ms báo (cả hai bản)
  const e = emptyPipePoll(); assert.deepEqual(duStdio(w, e.c, "fifo").res, duStdio(l, e.c, "fifo").res);
  assert.deepEqual(duStdio(w, e.c, "fifo").res.slice(-3), ["1", "89", "0"]);
  // đầu ống chỉ ghi (stderr là ống do Node tạo trên Windows): đọc không bao giờ sẵn sàng, chỉ đồng hồ báo (cả hai bản)
  assert.deepEqual(duStdio(w, e.c, "fifo-w").res.slice(-3), ["1", "89", "0"]); assert.deepEqual(duStdio(l, e.c, "fifo-w").res.slice(-3), ["1", "89", "0"]);
  // poll đọc fd 2 khi fd 2 là ổ cắm: Windows báo sự kiện đọc với lỗi 58 (không hỏi được ổ cắm khi không có ws2_32)
  const p = new DU.DuGoi(); p.zero(2000, 48); p.w32(2000, 99); p.w32(2008, 1); p.w32(2016, 2); p.call("poll_oneoff", 2000, 3000, 1, 3500); p.r32(3500); p.r64(3000); p.r32(3008);
  assert.deepEqual(only(p.c, duStdio(w, p.c, "sock")), ["0"]);
  assert.deepEqual(duStdio(w, p.c, "sock").res.slice(-3), ["1", "99", String(58 + (1 << 16))]);
  const r = new DU.DuGoi(); r.call("proc_raise", 0); r.call("proc_raise", 1); r.call("proc_raise", 26); r.call("proc_raise", 256 + 2);
  const q0 = duStdio(w, r.c, "null");
  assert.deepEqual([q0.res, q0.code, q0.signal], [["52", "52", "52"], 1, null]);
  for (const s of [2, 3, 9, 15, 256 + 9]) {
    const q = duStdio(w, [["w_proc_raise", [s]]], "null");
    assert.deepEqual([q.res, q.code, q.signal], [[], 1, null], `tín hiệu ${s}`);
  }
});
test("cố ý làm hỏng phần WASI bước 2 của Windows (6 kiểu lỗi): lần nào bài so với bản Linux cũng phát hiện", { skip: skipRun, timeout: 900000 }, () => {
  const w = wduWin(), l = wduLinux(), kinds = ["null", "file", "fifo", "sock"];
  const ref = Object.fromEntries(kinds.map(k => { const g = stdioDuCalls(k); return [k, [g, duStdio(l, g.c, k)]]; }));
  const eref = duStdio(l, emptyPipePoll().c, "fifo").res.join();
  const detect = asm => {
    const b = { ...w, elf: linkWinOnLinux(asm) };
    const e = emptyPipePoll(); if (duStdio(b, e.c, "fifo").res.join() !== eref) return true;
    return kinds.some(k => { const [g, lr] = ref[k], a = duStdio(b, g.c, k);
      return a.code !== 0 || g.c.some((c, i) => { const kn = winKnown(k, c); return kn !== undefined ? a.res[i] !== kn : a.res[i] !== lr.res[i]; }); });
  };
  const muts = [
    ["fd_pread/fd_pwrite quên trả vị trí tệp", s => s.replace(/cmp qword ptr \[rip \+ __wloc \+ 8\], 0\n(\s+)je (\.Lw\d+_nr)/g, "nop\n$1jmp $2")],
    ["ống (GetFileType 3) thành thiết bị ký tự", s => s.replace(/mov r8d, 6\n(\s+)mov r9d, /, "mov r8d, 2\n$1mov r9d, ")],
    ["poll_oneoff coi ống rỗng là có dữ liệu", s => s.replace(/cmp dword ptr \[rip \+ __wpos\], 0\n(\s+)je (\.Lw\d+_sn)/, "nop\n$1nop")],
    ["fd_advise bỏ kiểm lời khuyên lạ", s => s.replace(/cmp eax, 5\n(\s+)ja __wf28/, "nop\n$1nop")],
    ["fd_filestat_set_times quên cộng mốc 1601", s => s.replace(/div rcx\n(\s+)movabs rcx, 116444736000000000\n(\s+)add rax, rcx/, "div rcx\n$1movabs rcx, 116444736000000000\n$2nop")],
    ["path_link/path_rename không hỏi đoạn giữa của đường cũ trước", s => s.replace(/call __wnodir/g, "call __wprep")],
  ];
  for (const [name, f] of muts) {
    const asm = f(w.asm);
    assert.notEqual(asm, w.asm, `${name}: không tìm thấy chỗ để làm hỏng`);
    assert.ok(detect(asm), `${name}: bài so không phát hiện`);
  }
});

test("kiem-x64: câu báo bẫy bảng hàm của Node 22 và Node 26 đều xếp vào ô rỗng hoặc sai chữ ký", () => {
  for (const m of ["null function or function signature mismatch", "function signature mismatch"]) assert.equal(K.kindOf(new WebAssembly.RuntimeError(m)), "nullsig", m);
  assert.equal(K.kindOf(new WebAssembly.RuntimeError("table index is out of bounds")), "table");
  assert.equal(K.kindOf(new WebAssembly.RuntimeError("unreachable")), "unreachable");
});

test("lenh.js chay-x64, chay-arm64: i32 âm và mô-đun có v128 ra như lệnh chay", { skip: skipRun, timeout: 120000 }, () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "chay-")), ghi = (n, s) => { fs.writeFileSync(path.join(d, n), s); return path.join(d, n); };
  const chay = (...a) => { const r = cp.spawnSync("node", [path.join(__dirname, "../lenh.js"), ...a]); return [r.stdout.toString().trim(), r.status === 0]; };
  const noi = ghi("a.lenh", "@0:1 f 127 : 126\n@32 0\n@173\n@11\n"), rong = ghi("b.lenh", "@0:1 f 127 127 : 127\n@0:2 123\n@32 0\n@32 1\n@107\n@11\n");
  const nap = ghi("c.lenh", "@0:5 1\n@0:1 f 127 : 126\n@32 0\n@41 3 0\n@11\n");
  for (const cmd of ["chay", "chay-x64", "chay-arm64"]) {
    assert.deepEqual(chay(cmd, noi, "f", "-1"), ["4294967295", true], cmd);      // i64.extend_i32_u
    assert.deepEqual(chay(cmd, rong, "f", "7", "-3"), ["10", true], cmd);
    assert.deepEqual(chay(cmd, nap, "f", "-8"), ["", false], cmd);               // địa chỉ 4294967288: phải bẫy
  }
  fs.rmSync(d, { recursive: true });
});
