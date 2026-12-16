// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Bộ dịch x86-64 (src/x64.js): dịch .lenh ra hợp ngữ x86-64, LLVM (clang + ld.lld) ghép thành tệp ELF, chạy thẳng trên
// máy Linux x86-64 rồi so từng kết quả với cùng mô-đun chạy bằng WebAssembly trên Node. Cách so giống bài ARM64
// (tests/arm64.test.js), dùng lại các mô-đun thử ở tests/arm64/. Thêm hai bước riêng cho x86-64:
//   1. mọi lệnh máy trong tệp đã ghép phải nằm trong danh sách lệnh chip Ivy Bridge (i5-3230M) có;
//   2. bản Windows (PE) được ghép và kiểm cấu trúc (chỉ nhập 5 hàm kernel32), nhưng KHÔNG chạy được ở đây.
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
  return { bytes, elf: linkElf(r.asm), funcs: r.funcs, asm: r.asm };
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

// ---------------- 5. tập lệnh và bản Windows ----------------
// Đọc ngược mọi tệp đã ghép ở trên (llvm-objdump) và đòi mỗi lệnh máy nằm trong X.LENH_DUOC_DUNG: chip i5-3230M
// (Ivy Bridge) không có AVX2, BMI, LZCNT, TZCNT. Máy chạy bài thử có thể là chip mới hơn nên chạy được không chứng minh gì.
// Đủ 201 mã (mọi lệnh 2.0 trừ SIMD): đọc ngược mọi mô-đun thử ra .lenh, gom các mã thật sự có mặt
test("phủ mã: cả 201 mã của WebAssembly 2.0 trừ SIMD đều có trong các mô-đun đã so với Node ở trên", { skip: skipRun }, () => {
  const { OPS } = require("../src/bang-ma.js"), { disassemble } = require("../src/tach.js");
  const NOP = "@0:1 a : 127\n@1 @65 5 @1 @11";
  assert.deepEqual(compare(build(NOP), [["a", []]]).bad, []);
  const vd = f => fs.readFileSync(path.join(ROOT, "vi-du", f), "utf8");
  const srcs = [opModule(), MEM, CTRL, memAll(), TBL(), BULK(), XREF(), fopsSrc(FOPS), NOP,
    fs.readFileSync(path.join(__dirname, "arm64", "so-thuc-khac.lenh"), "utf8"),
    ...["cong", "giai-thua", "fibonacci", "tong-mang", "so-thuc", "goi-gian-tiep", "bang-ham", "bo-nho-khoi", "bang-tham-chieu",
      "lon-nhat", "nhieu-ket-qua", "bang-nhay", "do-dai-chuoi"].map(f => vd(f + ".lenh"))];
  const seen = new Set();
  for (const s of srcs) for (const m of disassemble(assemble(s).bytes, { comments: false }).matchAll(/@(\d+(?::\d+)?)/g)) seen.add(m[1]);
  const all = OPS.filter(o => !o.key.startsWith("253"));
  assert.equal(all.length, 201);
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

const ALLOWED = new Set(Object.values(X.LENH_DUOC_DUNG).join(" ").split(" "));
function mnemonics(file) {
  const txt = cp.execFileSync("llvm-objdump", ["-d", "--no-show-raw-insn", "--no-leading-addr", "-M", "intel", file], { maxBuffer: 1 << 28 }).toString();
  const seen = new Set();
  for (const l of txt.split("\n")) {
    if (!/^\s+\S/.test(l)) continue;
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
const K32GIA = path.join(__dirname, "x64", "kernel32-gia.s");
function buildWinOnLinux(src) {
  const bytes = assemble(src).bytes, r = X.compile(bytes, { os: "windows" }), d = newDir();
  fs.writeFileSync(path.join(d, "p.s"), r.asm);
  cp.execFileSync("clang", ["--target=x86_64-linux-gnu", "-c", path.join(d, "p.s"), "-o", path.join(d, "p.o")]);
  cp.execFileSync("clang", ["--target=x86_64-linux-gnu", "-c", K32GIA, "-o", path.join(d, "k.o")]);
  cp.execFileSync("ld.lld", ["-static", "-e", "_start", path.join(d, "p.o"), path.join(d, "k.o"), "-o", path.join(d, "p")]);
  return { bytes, elf: path.join(d, "p"), funcs: r.funcs, asm: r.asm };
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
  const relink = asm => { const d = newDir(); fs.writeFileSync(path.join(d, "p.s"), asm);
    cp.execFileSync("clang", ["--target=x86_64-linux-gnu", "-c", path.join(d, "p.s"), "-o", path.join(d, "p.o")]);
    cp.execFileSync("clang", ["--target=x86_64-linux-gnu", "-c", K32GIA, "-o", path.join(d, "k.o")]);
    cp.execFileSync("ld.lld", ["-static", "-e", "_start", path.join(d, "p.o"), path.join(d, "k.o"), "-o", path.join(d, "p")]); return path.join(d, "p"); };
  const muts = [
    ["không canh ngăn xếp 16 byte", s => s.replace(/and rsp, -16\n    sub rsp, 48/g, "sub rsp, 48")],
    ["giữ số fd ở r10 (Win64 cho phép bên được gọi làm hỏng) thay vì r12", s => s.replace("mov r12d, edi", "mov r10d, edi").replace("mov edi, r12d", "mov edi, r10d")],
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
test("Windows: ghép ra tệp PE x86-64, chỉ nhập 5 hàm của kernel32.dll, cùng tập lệnh Ivy Bridge (chưa chạy được ở đây)", { skip: !LLVM || !LINKW ? "thiếu clang, lld-link hoặc llvm-dlltool" : !hasObjdump ? "thiếu llvm-objdump" : false, timeout: 120000 }, () => {
  for (const src of [TBL(), BULK(), opModule(), fopsSrc(FOPS), fs.readFileSync(path.join(ROOT, "vi-du", "fibonacci.lenh"), "utf8")]) {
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
