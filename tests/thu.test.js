// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Bài thử. Chạy: npm test   (cần Node 18 trở lên, không cần cài thêm gì)
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const BM = require("../src/bang-ma.js");
const LEB = require("../src/leb.js");
const { assemble } = require("../src/ghep.js");
const { disassemble } = require("../src/tach.js");
const G = require("../src/goi.js");

const ROOT = path.join(__dirname, "..");
const read = f => fs.readFileSync(path.join(ROOT, f), "utf8");
const run = (src, imports) => new WebAssembly.Instance(new WebAssembly.Module(assemble(src).bytes), imports || {}).exports;
const same = (a, b) => assert.equal(Buffer.compare(Buffer.from(a), Buffer.from(b)), 0);
const roundTrip = src => { const a = assemble(src).bytes; const b = assemble(disassemble(a)).bytes; same(a, b); return a; };

// ---------- 1. Bảng mã ----------
const specList = f => read(f).split("\n").filter(l => l && !l.startsWith("#")).map(l => l.split(" "));
test("bảng mã: phần 1.0 vẫn đủ 172 lệnh, khớp danh sách trích từ đặc tả 1.0", () => {
  const spec = specList("tests/dac-ta-mvp.txt");
  assert.equal(spec.length, 172);
  for (const [b, n] of spec) assert.equal(BM.BY_CODE.get(+b).ref, n, "@" + b);
});
test("bảng mã: 437 lệnh của 2.0 (cả SIMD), khớp từng khóa và tên trích từ đặc tả 2.0", () => {
  assert.equal(BM.OPS.length, 437);
  assert.equal(new Set(BM.OPS.map(o => o.key)).size, 437);
  assert.equal(BM.OPS.filter(o => o.code === 253).length, 236);
  const spec = specList("tests/dac-ta-2.0.txt");
  assert.equal(spec.length, 437);
  assert.deepEqual(spec.map(r => r[0]).sort(), BM.OPS.map(o => o.key).sort());
  for (const [k, n] of spec) assert.equal(BM.BY_KEY.get(k).ref, n, "@" + k);
  // lệnh có tiền tố chỉ dùng byte 252, 253, và hai byte đó không phải lệnh một byte
  assert.ok(BM.OPS.filter(o => o.sub !== undefined).every(o => o.code === 252 || o.code === 253));
  assert.equal(BM.BY_CODE.get(252), undefined); assert.equal(BM.BY_CODE.get(253), undefined);
});

test("lõi trung lập: bảng mã không chứa chữ của tiếng nào; lời giải thích tiếng Việt nằm riêng, đủ 437 mã, BANG-MA.md sinh ra giống tệp đã lưu", () => {
  assert.match(JSON.stringify(BM.OPS), /^[\x20-\x7e]*$/, "bảng mã có ký tự ngoài ASCII");
  assert.ok(!BM.OPS.some(o => "vi" in o));
  const VI = JSON.parse(read("giai-thich/vi.json"))["nghĩa"];
  assert.deepEqual(Object.keys(VI).sort(), BM.OPS.map(o => o.key).sort());
  assert.ok(Object.values(VI).every(v => typeof v === "string" && v.length > 2 && !/undefined/.test(v)));
  const fresh = require("child_process").execFileSync(process.execPath, [path.join(ROOT, "tools", "tao-bang-ma.js")]).toString();
  assert.equal(fresh, read("docs/BANG-MA.md"), "docs/BANG-MA.md cũ: chạy npm run bang-ma");
});

test("bảng mã: @N đúng bằng byte opcode (vài mốc quen thuộc)", () => {
  const at = n => BM.BY_CODE.get(n).ref;
  assert.equal(at(32), "local.get"); assert.equal(at(33), "local.set"); assert.equal(at(65), "i32.const");
  assert.equal(at(106), "i32.add"); assert.equal(at(11), "end"); assert.equal(at(15), "return");
  assert.equal(at(96), "f32.ge");   // @96 là lệnh thật, không dùng làm khai báo hàm
  assert.equal(at(192), "i32.extend8_s"); assert.equal(at(208), "ref.null");
  assert.equal(BM.BY_KEY.get("252:10").ref, "memory.copy"); assert.equal(BM.BY_KEY.get("252:0").ref, "i32.trunc_sat_f32_s");
  assert.equal(BM.BY_KEY.get("253:12").ref, "v128.const"); assert.equal(BM.BY_KEY.get("253:174").ref, "i32x4.add");
  // từ k = 128, mã con LEB chiếm hai byte: @253:128 là FD 80 01
  assert.equal(BM.BY_KEY.get("253:127").hex, "0xFD 7F"); assert.equal(BM.BY_KEY.get("253:128").hex, "0xFD 80 01");
  assert.equal(BM.BY_KEY.get("253:255").hex, "0xFD FF 01");
});

// ---------- 2. Mỗi mã lệnh đều ghép ra mô-đun hợp lệ ----------
const SIG = { i32: 127, i64: 126, f32: 125, f64: 124, v128: 123, funcref: 112, externref: 111 };
function moduleFor(op) {
  // bảng 0 funcref, bảng 1 externref; đoạn phần tử 0 chủ động, 1 bị động; đoạn dữ liệu 0 bị động
  const head = "@0:5 1\n@0:4 1\n@0:4 1 - 111\n@0:6 127 1 0 g\n@0:1 -dich : \n@11\n@0:9 0 dich\n@0:9:1 dich\n@0:11:1 \"ab\"\n";
  const fn = (params, results, body, locals) =>
    head + `@0:1 f ${params.map(t => SIG[t]).join(" ")} : ${results.map(t => SIG[t]).join(" ")}\n` + (locals ? `@0:2 ${locals}\n` : "") + body + "\n@11\n";
  const c = op.at.slice(1);
  if (op.code === 0x1C) return fn(["i64", "i64", "i32"], ["i64"], `@32 0 @32 1 @32 2 @${c} 126`);
  switch (op.ref) {
    case "ref.null": return fn([], ["externref"], `@${c} 111`);
    case "ref.is_null": return fn(["externref"], ["i32"], `@32 0 @${c}`);
    case "ref.func": return fn([], ["funcref"], `@${c} dich`);
    case "table.get": return fn([], ["externref"], `@65 0 @${c} 1`);
    case "table.set": return fn(["externref"], [], `@65 0 @32 0 @${c} 1`);
    case "table.grow": return fn([], ["i32"], `@208 111 @65 1 @${c} 1`);
    case "table.fill": return fn([], [], `@65 0 @208 111 @65 1 @${c} 1`);
    case "table.size": return fn([], ["i32"], `@${c} 1`);
    case "table.init": return fn([], [], `@65 0 @65 0 @65 1 @${c} 1 0`);
    case "table.copy": return fn([], [], `@65 0 @65 0 @65 1 @${c} 0 0`);
    case "elem.drop": return fn([], [], `@${c} 1`);
    case "memory.init": return fn([], [], `@65 0 @65 0 @65 2 @${c} 0`);
    case "data.drop": return fn([], [], `@${c} 0`);
    case "unreachable": case "nop": return fn([], [], `@${c}`);
    case "block": case "loop": return fn([], ["i32"], `@${c} 127 @65 1 @11`);
    case "if": return fn(["i32"], ["i32"], `@32 0 @${c} 127 @65 1 @5 @65 2 @11`);
    case "else": return fn(["i32"], [], `@32 0 @4 64 @1 @${c} @1 @11`);
    case "end": return fn([], [], `@2 64 @${c}`);
    case "br": return fn([], [], `@2 64 @${c} 0 @11`);
    case "br_if": return fn(["i32"], [], `@2 64 @32 0 @${c} 0 @11`);
    case "br_table": return fn(["i32"], [], `@2 64 @2 64 @32 0 @${c} 0 1 @11 @11`);
    case "return": return fn([], ["i32"], `@65 7 @${c}`);
    case "call": return fn([], [], `@${c} dich`);
    case "call_indirect": return fn([], [], `@65 0 @${c} :`);
    case "drop": return fn(["i32"], [], `@32 0 @${c}`);
    case "select": return fn(["i64", "i64", "i32"], ["i64"], `@32 0 @32 1 @32 2 @${c}`);
    case "local.get": return fn(["f64"], ["f64"], `@${c} 0`);
    case "local.set": return fn(["f64"], [], `@32 0 @${c} 1`, "124");
    case "local.tee": return fn(["f64"], ["f64"], `@32 0 @${c} 1`, "124");
    case "global.get": return fn([], ["i32"], `@${c} g`);
    case "global.set": return fn(["i32"], [], `@32 0 @${c} g`);
  }
  if (op.imm === "i32" || op.imm === "i64" || op.imm === "f32" || op.imm === "f64") return fn([], op.push, `@${c} 0`);
  const loads = op.pop.map((_, i) => `@32 ${i}`).join(" ");
  if (op.imm === "v16") return fn([], ["v128"], `@${c} 0 1 127 128 255 -1 -128 7 8 9 10 11 12 13 14 15`);
  if (op.imm === "shf") return fn(["v128", "v128"], ["v128"], `${loads} @${c} 31 0 16 15 1 2 3 4 5 6 7 8 9 10 11 30`);
  if (op.imm === "ln") return fn(op.pop, op.push, `${loads} @${c} ${op.lanes - 1}`);            // làn lớn nhất còn hợp lệ
  if (op.imm === "ml") return fn(op.pop, op.push, `${loads} @${c} ${op.align} 3 ${op.lanes - 1}`);
  return fn(op.pop, op.push, `${loads} @${c}`);
}
test("mọi mã lệnh: ghép ra .wasm mà WebAssembly của Node xác nhận hợp lệ", () => {
  for (const op of BM.OPS) {
    const src = moduleFor(op);
    const r = assemble(src);
    assert.ok(WebAssembly.validate(r.bytes), `${op.at} (${op.ref}) không hợp lệ:\n${src}`);
    const want = op.sub === undefined ? [op.code] : [op.code, ...LEB.uleb(op.sub)];
    assert.ok(r.listing.some(l => want.every((x, i) => l.bytes[i] === x)), `${op.at} không có trong thân hàm`);
  }
});
test("mọi mã lệnh: ghép -> tách -> ghép lại ra đúng từng byte", () => {
  for (const op of BM.OPS) roundTrip(moduleFor(op));
});
// WABT là bộ công cụ WebAssembly chính thức, viết độc lập với repo này: nó phải nhận mọi mô-đun, đọc mỗi byte ra đúng tên
// lệnh trong bảng mã, và dịch chữ của nó ngược lại ra đúng byte phần mã. Không có WABT thì bỏ qua.
// WABT is independent of this repo: it must accept every module, read each opcode as the name in our table, and turn its own
// text back into the same code bytes. Skipped without WABT.
test("WABT: 437 mã đọc ra đúng tên, mọi mô-đun hợp lệ, dịch ngược lại đúng byte / WABT agrees on all 437 opcodes and every sample", t => {
  const cp = require("child_process"), os = require("os");
  if (["wasm-validate", "wasm2wat", "wat2wasm"].some(c => cp.spawnSync(c, ["--version"]).status !== 0)) return t.skip("chưa cài WABT / WABT not installed");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "atx-wabt-")), f = n => path.join(dir, n);
  const tool = (c, ...a) => { const r = cp.spawnSync(c, a, { encoding: "utf8", maxBuffer: 1 << 28 }); assert.equal(r.status, 0, `${c}: ${r.stderr}`); return r.stdout; };
  const code = u => { for (let p = 8; p < u.length;) { const id = u[p++]; let n = 0, s = 0, y; do { y = u[p++]; n |= (y & 127) << s; s += 7; } while (y & 128); if (id === 10) return Buffer.from(u.subarray(p, p + n)); p += n; } return Buffer.alloc(0); };
  const check = (bytes, what) => {
    fs.writeFileSync(f("a.wasm"), bytes); tool("wasm-validate", f("a.wasm"));
    const wat = tool("wasm2wat", f("a.wasm")); fs.writeFileSync(f("a.wat"), wat); tool("wat2wasm", f("a.wat"), "-o", f("b.wasm"));
    assert.equal(Buffer.compare(code(bytes), code(fs.readFileSync(f("b.wasm")))), 0, what); return wat;
  };
  const words = wat => new Set(wat.split(/[\s()]+/));
  try {
    for (const op of BM.OPS) assert.ok(words(check(assemble(moduleFor(op)).bytes, op.at)).has(op.ref), `${op.at}: WABT không đọc ra / does not read ${op.ref}`);
    let n = 0;
    for (const d of ["vi-du", "tests/arm64", "luong-tu", "giai-ma", "verilog/bai"]) for (const x of fs.readdirSync(path.join(ROOT, d)).filter(x => x.endsWith(".lenh"))) { check(assemble(read(d + "/" + x)).bytes, x); n++; }
    // bảng cố ý sai phải bị bắt: đổi i32.add thành i32.sub / a wrong table must be caught
    assert.ok(!words(check(assemble(moduleFor(BM.BY_CODE.get(107))).bytes, "")).has(BM.BY_CODE.get(106).ref));
    t.diagnostic(`437 mã, ${n} chương trình / programs`);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ---------- 3. Bài mẫu chạy đúng ----------
test("bài mẫu: cộng (dạng cũ) ra đúng 44 byte như tang4.js viết tay của repo cũ", () => {
  const bytes = assemble(read("vi-du/cong.lenh")).bytes;
  same(bytes, [0x00,0x61,0x73,0x6D,1,0,0,0, 1,7,1,0x60,2,0x7F,0x7F,1,0x7F, 3,2,1,0,
    7,0x0A,1,6,0x63,0xE1,0xBB,0x99,0x6E,0x67,0,0, 0x0A,9,1,7,0,0x20,0,0x20,1,0x6A,0x0B]);
  assert.equal(run(read("vi-du/cong.lenh"))["cộng"](2, 3), 5);
});
test("bài mẫu: lớn nhất", () => { const e = run(read("vi-du/lon-nhat.lenh")); assert.equal(e.lon_nhat(7, 12), 12); assert.equal(e.lon_nhat(-1, -9), -1); });
test("bài mẫu: giai thừa i64", () => { const e = run(read("vi-du/giai-thua.lenh")); assert.equal(e.giai_thua(0n), 1n); assert.equal(e.giai_thua(20n), 2432902008176640000n); });
test("bài mẫu: fibonacci", () => { const e = run(read("vi-du/fibonacci.lenh")); assert.deepEqual([0, 1, 2, 10, 30].map(e.fib), [0, 1, 1, 55, 832040]); });
test("bài mẫu: độ dài chuỗi UTF-8 trong bộ nhớ", () => {
  const e = run(read("vi-du/do-dai-chuoi.lenh"));
  assert.equal(e.do_dai(16), 13);
  assert.equal(new TextDecoder().decode(new Uint8Array(e.bo_nho.buffer, 16, 13)), "Xin chào @_x");
});
test("bài mẫu: mảng trong bộ nhớ (load/store)", () => {
  const e = run(read("vi-du/tong-mang.lenh")); e.ghi(0, 5); e.ghi(1, 7); e.ghi(2, 30); assert.equal(e.tong(3), 42); assert.equal(e.tong(0), 0);
});
test("bài mẫu: số thực f64 và f32", () => { const e = run(read("vi-du/so-thuc.lenh")); assert.equal(e.canh_huyen(3, 4), 5); assert.equal(e.nhan_doi(1.25), 2.5); });
test("bài mẫu: nhảy theo bảng", () => { const e = run(read("vi-du/bang-nhay.lenh")); assert.deepEqual([0, 1, 2, 3, -5].map(e.chon), [100, 200, 300, -1, -1]); });
test("bài mẫu: gọi gián tiếp, hàm không xuất thì không lộ ra ngoài", () => {
  const e = run(read("vi-du/goi-gian-tiep.lenh"));
  assert.equal(e.ap_dung(0, 5), 10); assert.equal(e.ap_dung(1, 5), 25);
  assert.deepEqual(Object.keys(e), ["ap_dung"]);
  assert.throws(() => e.ap_dung(2, 5));             // ô bảng ngoài khoảng -> bẫy
});
test("bài mẫu: cổng gọi ra ngoài (hàm nhập) và biến toàn cục", () => {
  const seen = [];
  const e = run(read("vi-du/cong-ngoai.lenh"), { moi: { in_so: x => seen.push(x) } });
  assert.equal(e.dem_len(), 1); assert.equal(e.dem_len(), 2);
  assert.deepEqual(seen, [1, 2]); assert.equal(e.dem.value, 2);
});
test("bài mẫu: mọi tệp vi-du/*.lenh ghép -> tách -> ghép lại ra đúng từng byte", () => {
  for (const f of fs.readdirSync(path.join(ROOT, "vi-du")).filter(f => f.endsWith(".lenh"))) roundTrip(read("vi-du/" + f));
});

// ---------- 4. Hằng số và LEB128 ----------
test("LEB128: các mốc biên", () => {
  assert.deepEqual(LEB.uleb(0), [0]); assert.deepEqual(LEB.uleb(127), [127]); assert.deepEqual(LEB.uleb(128), [0x80, 1]);
  assert.deepEqual(LEB.uleb(624485), [0xE5, 0x8E, 0x26]);
  assert.deepEqual(LEB.sleb(-1), [0x7F]); assert.deepEqual(LEB.sleb(63), [0x3F]); assert.deepEqual(LEB.sleb(64), [0xC0, 0]);
  assert.deepEqual(LEB.sleb(-123456), [0xC0, 0xBB, 0x78]);
  for (const v of [0n, 1n, -1n, 2n ** 31n - 1n, -(2n ** 31n), 2n ** 63n - 1n, -(2n ** 63n)]) assert.equal(LEB.readSleb(LEB.sleb(v), 0, 64)[0], v);
});
test("hằng số i32/i64 ở biên, kể cả viết dạng không dấu", () => {
  const e = run(`@0:1 a : 127\n@65 -2147483648\n@11\n@0:1 b : 127\n@65 4294967295\n@11\n@0:1 c : 126\n@66 -9223372036854775808\n@11\n@0:1 d : 126\n@66 0xFFFFFFFFFFFFFFFF\n@11\n`);
  assert.equal(e.a(), -2147483648); assert.equal(e.b(), -1); assert.equal(e.c(), -(2n ** 63n)); assert.equal(e.d(), -1n);
});
test("hằng số thực: thập phân, -0, vô cực và NaN bằng mẫu bit", () => {
  const e = run(`@0:1 a : 124\n@68 -0.0\n@11\n@0:1 b : 125\n@67 0x7F800000\n@11\n@0:1 c : 124\n@68 0x7FF8000000000001\n@11\n@0:1 d : 125\n@67 0.1\n@11\n`);
  assert.ok(Object.is(e.a(), -0)); assert.equal(e.b(), Infinity); assert.ok(Number.isNaN(e.c())); assert.equal(e.d(), Math.fround(0.1));
  roundTrip(`@0:1 c : 124\n@68 0x7FF8000000000001\n@11\n@0:1 a : 124\n@68 -0.0\n@11\n`);
});

// Điểm giữa hai f32 liền nhau viết đúng từng chữ số, rồi nhích 10^-160 về mỗi phía: biết trước đáp án, không cần phép tính số thực nào.
// The exact midpoint of two adjacent f32 values, then nudged by 10^-160 each way: the answer is known without any float arithmetic.
test("hằng f32 thập phân: làm tròn đúng một lần, kể cả sát điểm giữa, số dưới chuẩn, tràn", () => {
  const f32 = (s, src = `@0:1 a : 125\n@67 ${s}\n@11`) => Buffer.from(assemble(src).bytes).readUInt32LE(32);
  assert.equal(f32("1.000000059604644775390626"), 0x3F800001);
  const units = b => { const e = b >> 23, m = BigInt(b & 0x7FFFFF); return e ? (m | 0x800000n) << BigInt(e - 1) : m; };   // giá trị tính theo 2^-149
  let seed = 1;
  const rnd = () => (seed = Math.imul(seed, 48271) >>> 0) % 0x7F800000;
  for (const b of [0, 1, 0x7FFFFF, 0x800000, 0x3F800000, 0x3F800001, 0x7F7FFFFE, 0x7F7FFFFF, ...Array.from({ length: 2000 }, rnd)]) {
    const mid = (units(b) + units(b + 1)) * 5n ** 150n * 10n ** 10n;   // nhân 10^160 / times 10^160
    for (const [d, want] of [[-1n, b], [0n, b + (b & 1)], [1n, b + 1]]) {
      const n = String(mid + d).padStart(161, "0"), dot = n.slice(0, -160) + "." + n.slice(-160);
      assert.equal(f32(n + "e-160"), want, `${b} ${d}`);
      assert.equal(f32("-" + dot), (want | 0x80000000) >>> 0, `-${b} ${d}`);
    }
  }
  for (const [s, want] of [["1e400", 0x7F800000], ["-1e400", 0xFF800000], ["1e-400", 0], ["-1e-400", 0x80000000], ["1.5e+3", 0x44BB8000], [".5", 0x3F000000], ["1.", 0x3F800000]]) assert.equal(f32(s), want, s);
  const glb = Buffer.from(assemble("@0:6 125 0 1.000000059604644775390626").bytes);   // giá trị đầu của biến toàn cục đi cùng đường
  assert.equal(glb.readUInt32LE(glb.length - 5), 0x3F800001);
});

// ---------- 5. Báo lỗi rõ ràng, có số dòng ----------
test("báo lỗi: mã không thuộc MVP, sai toán hạng, sai cấu trúc", () => {
  const bad = (src, re) => assert.throws(() => assemble(src), re);
  bad("@0:1 f\n@200\n@11", /Dòng 2: @200 không phải mã lệnh/);
  bad("@0:1 f\n@6\n@11", /@6 không phải mã lệnh WebAssembly 2.0/);
  bad("@0:1 f\n@254:0\n@11", /@254 không phải byte tiền tố/);
  bad("@0:1 f\n@253\n@11", /@253 là byte tiền tố/);
  bad("@0:1 f\n@253:154\n@11", /@253:154 không phải mã lệnh/);           // chỗ trống trong dãy SIMD
  bad("@0:1 f\n@253:256\n@11", /@253:256 không phải mã lệnh/);
  bad("@0:1 f : 127\n@253:12 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 @253:21 16\n@11", /chỉ có làn 0..15, gặp 16/);
  bad("@0:1 f : 127\n@253:12 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 @253:29 2\n@11", /chỉ có làn 0..1, gặp 2/);
  bad("@0:1 f\n@253:12 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0\n@11", /cần đúng 16 số, gặp 15/);
  bad("@0:1 f\n@253:12 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 256\n@11", /256 ngoài khoảng -128..255/);
  bad("@0:1 f\n@253:12 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 -129\n@11", /ngoài khoảng/);
  bad("@0:1 f\n@253:13 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 32\n@11", /32 ngoài khoảng 0..31/);
  bad("@0:5 1\n@0:1 f\n@65 0 @253:0 5\n@11", /căn lề 5 vượt mức tự nhiên 4 của @253:0/);
  bad("@0:5 1\n@0:1 f\n@65 0 @253:7 1\n@11", /căn lề 1 vượt mức tự nhiên 0 của @253:7/);
  bad("@0:5 1\n@0:1 f\n@253:84\n@11", /viết: \[căn-lề \[độ-lệch\]\] làn/);
  bad("@0:5 1\n@0:1 f\n@253:85 1 0 0 8\n@11", /viết: \[căn-lề \[độ-lệch\]\] làn/);
  bad("@0:5 1\n@0:1 f\n@253:85 8\n@11", /chỉ có làn 0..7, gặp 8/);
  bad("@0:6 123 0 0", /giá trị đầu kiểu v128 viết dính 16 byte/);
  bad("@0:6 123 0 @253:12.1.2.3", /giá trị đầu kiểu v128 viết dính 16 byte/);
  bad("@0:1 f\n@252\n@11", /@252 là byte tiền tố, phải viết kèm số lệnh/);
  bad("@0:1 f\n@252:18\n@11", /@252:18 không phải mã lệnh/);
  bad("@0:1 f\n@106:1\n@11", /@106 không phải byte tiền tố/);
  bad("@0:1 f : 112\n@210 f\n@11\n@0:1 -g : 112\n@210 g\n@11", /chưa được khai báo ngoài thân hàm: thêm "@0:9:3 g"/);
  bad("@0:5 1\n@0:1 f\n@252:9 0\n@11", /không có đoạn dữ liệu số 0/);
  bad("@0:9:8 0", /@0:9:8 không có/);
  bad("@0:11:3 0", /@0:11:3 không có/);
  bad("@0:5:1 1", /không có dạng phụ/);
  bad("@0:5 1\n@0:5 1", /chỉ cho một bộ nhớ/);
  bad("@0:4 1 - 127", /kiểu tham chiếu 127 không có/);
  bad("@0:6 111 0 0", /viết @208.111/);
  bad("@0:9:4 0 @208.111", /cần tham chiếu funcref/);
  bad("@65 1", /ngoài hàm/);
  bad("@0:1 f : 127\n@65\n@11", /cần một hằng số/);
  bad("@0:1 f : 127\n@65 1 2\n@11", /tối đa 1 toán hạng/);
  bad("@0:1 f : 127\n@65 4294967296\n@11", /ngoài khoảng/);
  bad("@0:1 f\n@2 64\n@11", /chưa đóng/);
  bad("@0:1 f 128\n@11", /kiểu 128 không có/);
  bad("@0:5 1\n@0:1 f\n@65 0 @40 3 0 @26\n@11", /căn lề 3 vượt/);
  bad("@0:1 f\n@11\n@0:1 f\n@11", /đã dùng/);
  bad("@0:1 f\n@16 khong_co\n@11", /không có hàm tên "khong_co"/);
  bad('@0:5 1\n@0:11 0 "chưa đóng\n', /chuỗi chưa đóng/);
  bad("@0:1 f\n@11\n@0:3 x m n", /phải đứng trước mọi @0:1/);
  bad("@0:13 1", /không có chỉ thị @0:13/);
  bad("@0:12 1", /@0:12 không nhận toán hạng/);
  bad("@0:1 f\n@11\n@0:7 0 f g thừa", /Dòng 3: @0:7 chỉ nhận/);
  bad("@0:1 f\n@11\n@0:8 f thừa", /Dòng 3: @0:8 chỉ nhận/);
  bad("@2:1", /tầng trên/);
});

// ---------- 6. Gói tên: lớp hiển thị không đổi một bit nào ----------
test("gói tên: khung gói có đủ 437 lệnh + 20 chỉ thị", () => {
  assert.equal(Object.keys(G.packSkeleton().ma).length, 457);
});
test("gói tên: đổi sang gói tham chiếu rồi đổi về, .wasm giống hệt", () => {
  const pack = G.loadPack(read("goi/tham-chieu.json"));
  for (const f of ["lon-nhat.lenh", "giai-thua.lenh", "do-dai-chuoi.lenh", "goi-gian-tiep.lenh", "cong-ngoai.lenh", "bang-nhay.lenh"]) {
    const src = read("vi-du/" + f);
    // dạng có gói cần mỗi dòng một lệnh: dùng bản tách chuẩn
    const neutral = disassemble(assemble(src).bytes);
    const named = G.fromNeutral(neutral, pack);
    assert.ok(!/^\s*@\d/m.test(named), "gói tham chiếu phải đặt tên cho mọi mã");
    same(assemble(G.toNeutral(named, pack)).bytes, assemble(src).bytes);
  }
});
test("gói tên: gói nhỏ tự viết, mã chưa có tên vẫn hiện @N", () => {
  const pack = G.loadPack({ ten: "thử", ma: { "@0:1": "hàm", "@32": "lấy", "@106": "cộng", "@11": "" } });
  const named = G.fromNeutral("@0:1 cộng 2\n@32 0\n@32 1\n@106\n@11", pack);
  assert.equal(named, "hàm cộng 2\nlấy 0\nlấy 1\ncộng\n@11");
  same(assemble(G.toNeutral(named, pack)).bytes, assemble(read("vi-du/cong.lenh")).bytes);
});
test("gói tên: từ chối gói sai", () => {
  assert.throws(() => G.loadPack({ ma: { "@6": "x" } }), /không phải mã lệnh/);
  assert.throws(() => G.loadPack({ ma: { "@106": "cộng", "@107": "cộng" } }), /bị dùng cho cả/);
  assert.throws(() => G.loadPack({ ma: { "@106": "có cách" } }), /không hợp lệ/);
  assert.throws(() => G.loadPack({ ma: { "@106": "@1" } }), /không hợp lệ/);
});

// ---------- 7. Gói nhiều tầng nghĩa, gói kiểu cũ, chuẩn Unicode, chạy trong trình duyệt ----------
test("gói tên: khóa ghép @4.127 / @4.64 cho hai từ khác nhau trên cùng một lệnh", () => {
  const pack = G.loadPack({ ten: "thử", ma: { "@0:1": "hàm", "@32": "lấy", "@74": "lớn_hơn", "@4.127": "nếu", "@4.64": "nếu_làm", "@5": "không_thì", "@11": "hết" } });
  const src = read("vi-du/lon-nhat.lenh");
  const named = G.fromNeutral(disassemble(assemble(src).bytes, { comments: false }), pack);
  assert.match(named, /^nếu$/m);
  assert.doesNotMatch(named, /nếu 127/);
  same(assemble(G.toNeutral(named, pack)).bytes, assemble(src).bytes);
  assert.equal(G.fromNeutral("@4 64", pack), "nếu_làm");
  assert.equal(G.fromNeutral("@4.127", pack), "nếu");
  assert.equal(G.fromNeutral("@4 126", pack), "@4 126");          // không có từ cho @4.126: giữ nguyên
  assert.throws(() => G.loadPack({ ma: { "@106.1": "x" } }), /không có toán hạng/);
});
test("gói tên: nhập gói kiểu cũ của repo neutral-language, bỏ qua từ tầng câu", () => {
  const old = { "hàm": [0, 1, 0], "biến": [0, 2, 0], "lấy": [1, 32, 1], "cộng": [1, 106, 0], "nếu": [1, [4, 127], 0], "hết": [1, 11, 0], "khi": [2, 1, 0] };
  const { pack, skipped } = G.fromOldPack(old, "vi");
  assert.deepEqual(skipped, ["khi"]);
  assert.deepEqual(pack.ma, { "@0:1": "hàm", "@0:2": "biến", "@32": "lấy", "@106": "cộng", "@4.127": "nếu", "@11": "hết" });
  const p = G.loadPack(pack);
  same(assemble(G.toNeutral("hàm cộng 2\nlấy 0\nlấy 1\ncộng\nhết", p)).bytes, assemble(read("vi-du/cong.lenh")).bytes);
});
test("gói tên: gói mẫu tiếng Việt nạp được và đổi qua lại không mất byte", () => {
  const p = G.loadPack(read("goi/vi-mau.json"));
  for (const f of ["cong.lenh", "lon-nhat.lenh", "fibonacci.lenh"]) {
    const bytes = assemble(read("vi-du/" + f)).bytes;
    same(assemble(G.toNeutral(G.fromNeutral(disassemble(bytes), p), p)).bytes, bytes);
  }
});
test("chuẩn Unicode: chữ Việt gõ kiểu tổ hợp hay dựng sẵn đều ra cùng byte", () => {
  const composed = "@0:1 cộng 2\n@32 0\n@32 1\n@106\n@11", decomposed = composed.normalize("NFD");
  assert.notEqual(composed, decomposed);
  same(assemble(decomposed).bytes, assemble(composed).bytes);
  const p = G.loadPack({ ma: { "@106": "cộng".normalize("NFD"), "@0:1": "hàm", "@32": "lấy", "@11": "hết" } });
  same(assemble(G.toNeutral("hàm cộng 2\nlấy 0\nlấy 1\ncộng\nhết".normalize("NFD"), p)).bytes, assemble(composed).bytes);
});
test("trình duyệt: các tệp src chạy được khi không có require/module (như trang demo)", () => {
  const vm = require("node:vm");
  const ctx = vm.createContext({ TextEncoder, TextDecoder, WebAssembly });
  for (const f of ["bang-ma.js", "leb.js", "wasi.js", "ghep.js", "tach.js", "goi.js"]) vm.runInContext(read("src/" + f), ctx, { filename: f });
  vm.runInContext(read("demo/du-lieu.js"), ctx);
  const r = vm.runInContext(`AtxGhep.assemble(AtxDuLieu.samples["fibonacci.lenh"]).bytes`, ctx);
  same(r, assemble(read("vi-du/fibonacci.lenh")).bytes);
  const fresh = vm.runInContext(`JSON.stringify(Object.keys(AtxDuLieu.samples))`, ctx);
  assert.deepEqual(JSON.parse(fresh), fs.readdirSync(path.join(ROOT, "vi-du")).filter(f => f.endsWith(".lenh")).sort(), "demo/du-lieu.js cũ: chạy npm run demo");
  for (const [f, src] of Object.entries(vm.runInContext("AtxDuLieu.samples", ctx))) assert.equal(src, read("vi-du/" + f), "demo/du-lieu.js cũ: chạy npm run demo");
});

test("mô-đun lớn: phần mã dài hơn 120 KB ghép được / a code section over 120 KB assembles", () => {
  const n = 100000, r = assemble(`@0:1 f : 127\n@65 0\n${"@65 1 @106\n".repeat(n)}@11\n`);
  assert.equal(new WebAssembly.Instance(new WebAssembly.Module(r.bytes)).exports.f(), n);
});
