// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Chạy thật các lệnh 2.0 (bộ nhớ khối, bảng, tham chiếu, nhiều kết quả) và so với kết quả tính tay.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { assemble } = require("../src/ghep.js");
const { disassemble } = require("../src/tach.js");

const ROOT = path.join(__dirname, "..");
const read = f => fs.readFileSync(path.join(ROOT, f), "utf8");
const inst = src => new WebAssembly.Instance(new WebAssembly.Module(assemble(src).bytes), {}).exports;
// Câu báo bẫy khác nhau giữa máy ảo (V8 của Node, JavaScriptCore của Bun) nên mẫu so khớp gồm cả hai cách viết.
const trap = (fn, re) => assert.throws(fn, e => e instanceof WebAssembly.RuntimeError && (!re || re.test(e.message)));
const same = (a, b) => assert.equal(Buffer.compare(Buffer.from(a), Buffer.from(b)), 0);

test("bộ nhớ khối: điền, chép chồng lấn, nạp đoạn bị động, bỏ đoạn thì nạp lại bẫy", () => {
  const x = inst(read("vi-du/bo-nho-khoi.lenh"));
  const m = () => new Uint8Array(x.bo_nho.buffer);
  x.dien(10, 0xAB, 5);
  assert.deepEqual([...m().slice(9, 16)], [0, 0xAB, 0xAB, 0xAB, 0xAB, 0xAB, 0]);
  // chép chồng lấn: [1..6] -> [3..8], kết quả phải như chép qua vùng đệm (memmove)
  m().set([1, 2, 3, 4, 5, 6], 100);
  x.chep(102, 100, 6);
  assert.deepEqual([...m().slice(100, 108)], [1, 2, 1, 2, 3, 4, 5, 6]);
  x.chep(100, 102, 6);  // chồng lấn chiều ngược lại
  assert.deepEqual([...m().slice(100, 108)], [1, 2, 3, 4, 5, 6, 5, 6]);
  assert.equal(x.nap(200), 9);
  assert.equal(Buffer.from(m().slice(200, 209)).toString("utf8"), "Xin chào");
  x.chep(300, 200, 0);  // độ dài 0: không làm gì, không bẫy
  trap(() => x.dien(65530, 1, 7), /out of bounds/i);  // vượt cuối trang
  assert.equal(m()[65530], 0, "bẫy phải xảy ra trước khi ghi byte nào");
  x.bo();
  trap(() => x.nap(0), /out of bounds/i);
  x.bo();  // bỏ hai lần: hợp lệ theo đặc tả
});

test("bảng externref: đặt, lấy, kiểm rỗng, nới, điền; vượt ô thì bẫy", () => {
  const x = inst(read("vi-du/bang-tham-chieu.lenh"));
  const a = { ten: "a" }, b = { ten: "b" };
  assert.equal(x.so_o(), 4);
  assert.equal(x.rong(0), 1);
  x.dat(0, a);
  assert.equal(x.lay(0), a, "phải trả đúng đối tượng JS đã đặt (cùng định danh)");
  assert.equal(x.rong(0), 0);
  x.xoa(0);
  assert.equal(x.lay(0), null);
  assert.equal(x.noi(b, 3), 4);
  assert.equal(x.so_o(), 7);
  assert.equal(x.lay(6), b);
  x.dien(1, a, 3);
  assert.deepEqual([0, 1, 2, 3, 4].map(i => x.lay(i)), [null, a, a, a, b]);  // ô 4..6 là b từ lần nới
  trap(() => x.lay(7), /out of bounds/i);
  trap(() => x.dien(5, a, 3), /out of bounds/i);
  assert.equal(x.lay(5), b, "dien bẫy thì không được ghi dở (ô 5 vẫn là b, không thành a)");
});

test("bảng hàm: table.init từ đoạn bị động, table.copy, ref.func, call_indirect trên bảng 1", () => {
  const x = inst(read("vi-du/bang-ham.lenh"));
  trap(() => x.goi(0, 5), /null|uninitialized|undefined|signature that does not match/i);
  x.nap(1);                      // ô 1 = nhan_doi, ô 2 = binh_phuong
  assert.equal(x.goi(1, 7), 14);
  assert.equal(x.goi(2, 7), 49);
  x.chep(0, 1, 2);               // ô 0 = nhan_doi, ô 1 = binh_phuong
  assert.equal(x.goi(0, 7), 14);
  assert.equal(x.goi(1, 7), 49);
  x.dat(3);
  assert.equal(x.goi(3, 21), 42);
  trap(() => x.goi(4, 1), /out of bounds|undefined/i);
  x.bo();
  trap(() => x.nap(0), /out of bounds/i);
  x.nap.length;  // hàm vẫn còn
  // độ dài 0 sau khi bỏ đoạn: hợp lệ khi chỉ số đúng 0
  const y = inst("@0:4 2\n@0:1 -f : \n@11\n@0:9:1 f\n@0:1 t :\n@252:13 0 @65 0 @65 0 @65 0 @252:12 0 0\n@11");
  y.t();
});

test("nhiều kết quả: hàm trả 2 giá trị, khối nhận và trả 2 giá trị, select có kiểu", () => {
  const x = inst(read("vi-du/nhieu-ket-qua.lenh"));
  assert.deepEqual(x.chia_du(17, 5), [3, 2]);
  assert.deepEqual(x.chia_du(-17, 5), [-3, -2]);
  assert.deepEqual(x.doi_cho(1, 2), [2, 1]);
  assert.equal(x.chon(7n, 9n, 1), 7n);
  assert.equal(x.chon(7n, 9n, 0), 9n);
  trap(() => x.chia_du(1, 0), /divide by zero|division by zero/i);
  // khối dạng chỉ số kiểu với @3 (loop) và @4 (if) cũng chạy
  const y = inst(`@0:1 tong 127 : 127 127
@0:2 127 127
@65 0 @32 0
@3 127 127 : 127 127
  @33 1 @33 2
  @32 2 @32 1 @106  @32 1 @65 1 @107
  @32 1 @65 1 @71 @13 0
@11
@11
@0:1 neu 127 : 127 127
@65 3 @32 0
@4 127 : 127 127
  @65 10
@5
  @65 20
@11
@11`);
  assert.deepEqual(y.tong(4), [10, 0]);   // 4+3+2+1, bộ đếm về 0
  assert.deepEqual(y.neu(1), [3, 10]);
  assert.deepEqual(y.neu(0), [3, 20]);
});

test("tham chiếu: ref.null, ref.is_null, ref.func, toàn cục kiểu tham chiếu", () => {
  // -f không xuất và không nằm trong đoạn phần tử: được khai báo nhờ chính giá trị đầu của toàn cục
  const x = inst(`@0:6 112 1 @210.f gf
@0:6 111 1 @208.111 ge
@0:7 3 gf
@0:1 -f : 127
@65 5
@11
@0:1 rong_f : 127
@35 0 @209
@11
@0:1 rong_null : 127
@208 112 @209
@11
@0:1 dat_e 111 :
@32 0 @36 1
@11
@0:1 lay_e : 111
@35 1
@11`);
  assert.equal(x.rong_f(), 0);
  assert.equal(x.rong_null(), 1);
  assert.equal(x.lay_e(), null);
  const o = {};
  x.dat_e(o);
  assert.equal(x.lay_e(), o);
  assert.equal(typeof x.gf.value, "function");
  assert.equal(x.gf.value(), 5);
});

test("mọi dạng đoạn phần tử 0..7 và đoạn dữ liệu 0..2: hợp lệ, tách rồi ghép lại đúng từng byte, chạy đúng", () => {
  const src = `@0:5 1
@0:4 4
@0:4 4
@0:1 f0 : 127
@65 10
@11
@0:1 f1 : 127
@65 11
@11
@0:9 0 f0
@0:9:1 f1
@0:9:2 1 0 f1
@0:9:3 f0
@0:9:4 1 @210.f1 @208.112
@0:9:5 112 @210.f0
@0:9:6 1 2 112 @210.f0 @208.112
@0:9:7 112 @210.f1
@0:11 0 "A"
@0:11:1 "B"
@0:11:2 0 1 "C"
@0:1 g 127 : 127
@32 0 @17 : 127
@11
@0:1 h 127 : 127
@32 0 @17 : 127 : 1
@11
@0:1 cp :
@65 3 @65 0 @65 1 @252:14 1 0
@11
@0:1 init1 :
@65 0 @65 0 @65 1 @252:12 1 1
@65 0 @65 0 @65 1 @252:8 1
@11
@0:7 2 0 mem`;
  const a = assemble(src).bytes;
  const t = disassemble(a);
  same(assemble(t).bytes, a);
  for (let f = 1; f <= 7; f++) assert.match(t, new RegExp("^@0:9:" + f + " ", "m"), "dạng " + f);
  assert.match(t, /^@0:11:1 /m); assert.match(t, /^@0:11:2 /m);
  const x = new WebAssembly.Instance(new WebAssembly.Module(a), {}).exports;
  assert.equal(x.g(0), 10);      // dạng 0
  assert.equal(x.g(1), 11);      // dạng 4
  trap(() => x.g(2));            // dạng 4, ô rỗng
  assert.equal(x.h(0), 11);      // dạng 2
  assert.equal(x.h(2), 10);      // dạng 6
  trap(() => x.h(3));            // dạng 6, ô rỗng
  const m = new Uint8Array(x.mem.buffer);
  assert.deepEqual([...m.slice(0, 2)], [65, 67]);  // "A" ở 0, "C" ở 1
  x.cp();                        // table.copy đích 1, nguồn 0: bảng0[0] (f0) -> bảng1[3]; nếu đảo thứ tự thì h(3) vẫn bẫy
  assert.equal(x.h(3), 10);
  x.init1();
  assert.equal(x.h(0), 11);
  assert.equal(m[0], 66);        // "B" từ đoạn bị động
});

test("tách: mã con sau 252 viết LEB dài (FC 80 00) thì báo lỗi, không lặng lẽ đổi byte", () => {
  const a = Array.from(assemble("@0:1 f 125 : 127\n@32 0 @252:0\n@11").bytes);
  const i = a.findIndex((x, k) => x === 0xFC && a[k + 1] === 0);
  const b = [...a.slice(0, i + 1), 0x80, 0x00, ...a.slice(i + 2)];
  let p = 8; while (p < b.length) { if (b[p] === 10) { b[p + 1]++; b[p + 3]++; break; } p += 2 + b[p + 1]; }
  assert.ok(WebAssembly.validate(new Uint8Array(b)), "máy vẫn nhận dạng dài");
  assert.throws(() => disassemble(new Uint8Array(b)), /LEB dài hơn cần/);
  disassemble(new Uint8Array(a));  // dạng ngắn vẫn tách bình thường
});
