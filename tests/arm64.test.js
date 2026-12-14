// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Bộ dịch ARM64 (src/arm64.js): dịch .lenh ra hợp ngữ AArch64, LLVM (clang + ld.lld) ghép thành tệp ELF,
// chạy trong bộ giả lập tools/gia-lap-arm64.js và (nếu máy có) trên qemu-aarch64, rồi so từng kết quả với cùng
// mô-đun chạy bằng WebAssembly trên Node. Bộ giả lập tự viết nên được kiểm thêm bằng hai cách độc lập:
//   1. chương trình C dịch cho ARM64 chạy trong bộ giả lập phải in giống hệt bản dịch cho x86-64 chạy thật;
//   2. vài tính chất ghi rõ trong sách kiến trúc Arm (chia cho 0 ra 0, độ dịch lấy theo mô-đun độ rộng...).
// Thiếu clang hay ld.lld thì các bài liên quan được bỏ qua và ghi rõ lý do.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const cp = require("child_process");
const { assemble } = require("../src/ghep.js");
const A = require("../src/arm64.js");
const G = require("../tools/gia-lap-arm64.js");

const ROOT = path.join(__dirname, "..");
const has = c => { try { cp.execFileSync(c, ["--version"], { stdio: "ignore" }); return true; } catch { return false; } };
const LLVM = has("clang") && has("ld.lld");

const skipLLVM = LLVM ? false : "thiếu clang hoặc ld.lld";
// qemu-aarch64 (chế độ người dùng) chạy mã ARM64 thật trên máy x86-64. Có thì mọi tệp ELF chạy cả trên qemu
// lẫn bộ giả lập, và hai bên phải ra giống hệt nhau (stdout, stderr, mã thoát).
const QEMU = ["qemu-aarch64-static", "qemu-aarch64"].find(has) || null;
let nQemu = 0;
function runElf(elf, stdin, maxSteps) {
  const r = G.run(elf, { stdin, maxSteps });
  if (QEMU) {
    const f = path.join(TMP, "q" + nTmp++); fs.writeFileSync(f, elf, { mode: 0o755 });
    const q = cp.spawnSync(QEMU, [f], { input: stdin || Buffer.alloc(0), maxBuffer: 1 << 26 });
    assert.equal(q.status, r.code, "qemu và bộ giả lập khác mã thoát");
    assert.equal(Buffer.compare(q.stdout, Buffer.from(r.stdout)), 0, "qemu và bộ giả lập khác stdout");
    assert.equal(Buffer.compare(q.stderr, Buffer.from(r.stderr)), 0, "qemu và bộ giả lập khác stderr");
    nQemu++;
  }
  return r;
}
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "atx-arm64-"));
let nTmp = 0;

// hợp ngữ -> ELF tĩnh AArch64
function link(asm) {
  const d = path.join(TMP, String(nTmp++)); fs.mkdirSync(d);
  fs.writeFileSync(path.join(d, "p.s"), asm);
  cp.execFileSync("clang", ["--target=aarch64-linux-gnu", "-c", path.join(d, "p.s"), "-o", path.join(d, "p.o")]);
  cp.execFileSync("ld.lld", ["-static", "-e", "_start", path.join(d, "p.o"), "-o", path.join(d, "p")]);
  return fs.readFileSync(path.join(d, "p"));
}
function build(src, opts) {
  const bytes = assemble(src).bytes, r = A.compile(bytes, opts);
  return { bytes, elf: link(r.asm), funcs: r.funcs, asm: r.asm };
}
const u64 = (v) => BigInt.asUintN(64, BigInt(v));
// giá trị trả về của Node -> số 64 bit không dấu như bên ARM64 ghi ra (i32 nới không dấu)
const fdv = new DataView(new ArrayBuffer(8));
const f32bits = x => { fdv.setFloat32(0, x); return BigInt(fdv.getUint32(0)); };
const f64bits = x => { fdv.setFloat64(0, x); return fdv.getBigUint64(0); };
const bitsF32 = b => { fdv.setUint32(0, Number(b & 0xffffffffn)); return fdv.getFloat32(0); };
const bitsF64 = b => { fdv.setBigUint64(0, BigInt.asUintN(64, BigInt(b))); return fdv.getFloat64(0); };
const norm = (v, t) => t === 127 ? BigInt(v >>> 0) : t === 125 ? f32bits(v) : t === 124 ? f64bits(v) : u64(v);
// đối số (bit) -> giá trị JavaScript theo kiểu tham số
const arg = (a, t) => t === 126 ? BigInt.asIntN(64, BigInt(a)) : t === 125 ? bitsF32(BigInt(a)) : t === 124 ? bitsF64(BigInt(a)) : Number(BigInt.asIntN(32, BigInt(a)));

// Phân loại lỗi bẫy của Node theo cùng năm loại bên ARM64 dùng
function kindOf(e) {
  if (e instanceof RangeError && /call stack/i.test(e.message)) return "stack";
  const s = e && e.message || "";
  if (/by zero/i.test(s)) return "div0";                       // V8: "divide by zero", "remainder by zero"
  if (/float unrepresentable/i.test(s)) return "unrepr";       // V8 dùng một câu cho cả NaN lẫn ngoài khoảng
  if (/unrepresentable|overflow/i.test(s)) return "overflow";
  if (/out of bounds/i.test(s)) return "oob";
  if (/unreachable/i.test(s)) return "unreachable";
  return "khác: " + s;
}
const KIND_BY_CODE = Object.fromEntries(Object.entries(A.TRAPS).map(([k, n]) => [100 + n, k]));

// Chạy một dãy lệnh gọi trên ARM64. Gặp bẫy thì chương trình dừng: ghi bẫy cho lệnh gọi đó,
// rồi chạy lại từ đầu (trạng thái mới) cho các lệnh gọi sau, giống bên Node tạo phiên bản mới.
function runArm(b, calls) {
  const out = [];
  let i = 0;
  while (i < calls.length) {
    const parts = [];
    for (let k = i; k < calls.length; k++) {
      const [name, args] = calls[k], f = b.funcs.find(f => f.name === name);
      const buf = Buffer.alloc(8 * (1 + args.length));
      buf.writeBigUInt64LE(BigInt(f.index), 0);
      args.forEach((a, j) => buf.writeBigUInt64LE(u64(a), 8 + 8 * j));
      parts.push(buf);
    }
    const r = runElf(b.elf, Buffer.concat(parts), 5e8);
    const so = Buffer.from(r.stdout);
    let pos = 0;
    for (; i < calls.length; i++) {
      const f = b.funcs.find(f => f.name === calls[i][0]);
      if (pos + 8 * (1 + f.results.length) > so.length) break;
      assert.equal(so.readBigUInt64LE(pos), BigInt(f.results.length), "ô số kết quả sai"); pos += 8;
      const vals = []; for (let k = 0; k < f.results.length; k++, pos += 8) vals.push(so.readBigUInt64LE(pos));
      out.push({ vals });
    }
    if (r.code === 0) { assert.equal(i, calls.length, "chương trình thoát sớm"); assert.equal(pos, so.length, "thừa byte ra"); break; }
    assert.equal(pos, so.length, "kết quả dở dang trước bẫy");
    const kind = KIND_BY_CODE[r.code];
    assert.ok(kind, `mã thoát lạ ${r.code}: ${Buffer.from(r.stderr)}`);
    assert.equal(Buffer.from(r.stderr).toString(), `wasm trap: ${A.TRAP_MSG[A.TRAPS[kind]]}\n`);
    out.push({ trap: kind }); i++;
  }
  return out;
}
function runNode(b, calls) {
  let inst = null;
  return calls.map(([name, args]) => {
    if (!inst) inst = new WebAssembly.Instance(new WebAssembly.Module(b.bytes), {}).exports;
    const f = b.funcs.find(f => f.name === name);
    try {
      const r = inst[name](...args.map((a, j) => arg(a, f.params[j])));
      const arr = f.results.length === 0 ? [] : f.results.length === 1 ? [r] : r;
      return { vals: arr.map((v, k) => norm(v, f.results[k])) };
    } catch (e) { inst = null; return { trap: kindOf(e) }; }
  });
}
const show = r => r.trap ? "bẫy " + r.trap : r.vals.join(",");
function compare(b, calls) {
  const a = runArm(b, calls), n = runNode(b, calls);
  const bad = [];
  calls.forEach((c, k) => { if (show(a[k]) !== show(n[k])) bad.push(`${c[0]}(${c[1].join(", ")}): ARM64 ${show(a[k])}, Node ${show(n[k])}`); });
  return { bad, n: calls.length, arm: a };
}

// ---------------- 1. kiểm chính bộ giả lập ----------------

test("bộ giả lập: chương trình C cho ARM64 in giống hệt bản x86-64 chạy thật (-O0, -O2)", { skip: skipLLVM || (process.platform !== "linux" || process.arch !== "x64" ? "cần máy Linux x86-64 để chạy bản đối chiếu" : false), timeout: 300000 }, () => {
  const src = path.join(__dirname, "arm64", "doi-chieu.c");
  const x = path.join(TMP, "x86");
  cp.execFileSync("clang", ["-O2", "-ffreestanding", "-nostdlib", "-fno-stack-protector", "-static", src, "-o", x]);
  const want = cp.execFileSync(x, { maxBuffer: 1 << 24 });
  assert.ok(want.length > 600000, "bản x86 in quá ít");
  for (const O of ["-O0", "-O2"]) {
    const e = path.join(TMP, "c" + O);
    cp.execFileSync("clang", ["--target=aarch64-linux-gnu", O, "-mgeneral-regs-only", "-ffreestanding", "-nostdlib", "-fno-stack-protector",
      "-static", "-fuse-ld=lld", "-Wl,-e,_start", src, "-o", e]);
    const r = runElf(fs.readFileSync(e), null, 1e8);
    assert.equal(r.code, 0);
    assert.equal(Buffer.compare(Buffer.from(r.stdout), want), 0, `bản ARM64 ${O} in khác bản x86-64`);
  }
});

test("bộ giả lập: tính chất ghi trong sách kiến trúc Arm", { skip: skipLLVM }, () => {
  // mỗi dòng: lệnh tính vào x0, rồi ghi x0 ra (8 byte)
  const cases = [
    ["mov x1, #7; mov x2, #0; udiv x0, x1, x2", 0n],                              // chia cho 0 ra 0, không bẫy
    ["mov x1, #-7; mov x2, #0; sdiv x0, x1, x2", 0n],
    ["mov x1, #1; lsl x1, x1, #63; mov x2, #-1; sdiv x0, x1, x2", 1n << 63n],       // INT64_MIN / -1 = INT64_MIN
    ["mov w1, #-2147483648; mov w2, #-1; sdiv w0, w1, w2", 0x80000000n],           // bản 32 bit, 32 bit cao về 0
    ["mov x0, #-1; mov w0, w0", 0xffffffffn],                                      // ghi thanh ghi w xoá 32 bit cao
    ["mov x1, #3; mov x2, #65; lsl x0, x1, x2", 6n],                               // độ dịch lấy mod 64
    ["mov w1, #3; mov w2, #33; lsl w0, w1, w2", 6n],                               // độ dịch lấy mod 32
    ["mov w1, #-16; mov w2, #36; asr w0, w1, w2", 0xffffffffn],                    // -16 >> 4 = -1
    ["mov w1, #1; mov w2, #33; ror w0, w1, w2", 0x80000000n],
    ["mov x1, #0; clz x0, x1", 64n],
    ["mov w1, #0; clz w0, w1", 32n],
    ["mov w1, #1; rbit w1, w1; clz w0, w1", 0n],                                   // ctz(1) = 0
    ["mov w1, #-2147483648; rbit w1, w1; clz w0, w1", 31n],                         // ctz(0x80000000) = 31
    ["mov w1, #0x7fffffff; adds w1, w1, #1; cset w0, vs", 1n],                     // tràn có dấu bật cờ V
    ["mov x1, #0; subs x1, x1, #1; cset x0, lo", 1n],                              // mượn: C = 0, điều kiện lo đúng
    ["mov x1, #-1; mov x2, #2; umulh x0, x1, x2", 1n],
    ["mov x1, #-1; mov x2, #2; smulh x0, x1, x2", 0xffffffffffffffffn],
    ["mov w1, #0x80; sxtb x0, w1", 0xffffffffffffff80n],
  ];
  const body = cases.map((c, i) => `${c[0].split("; ").map(s => "    " + s).join("\n")}\n    str x0, [x20, #${8 * i}]`).join("\n");
  const asm = `    .globl _start\n_start:\n    adrp x20, buf\n    add x20, x20, :lo12:buf\n${body}\n` +
    `    mov x0, #1\n    mov x1, x20\n    mov x2, #${8 * cases.length}\n    mov x8, #64\n    svc #0\n    mov x0, #0\n    mov x8, #93\n    svc #0\n` +
    `    .bss\nbuf:\n    .zero ${8 * cases.length}\n`;
  const r = runElf(link(asm));
  assert.equal(r.code, 0);
  const so = Buffer.from(r.stdout);
  cases.forEach((c, i) => assert.equal(so.readBigUInt64LE(8 * i), c[1], c[0]));
});

test("bộ giả lập: lệnh chưa hỗ trợ thì dừng và báo, không đoán", { skip: skipLLVM }, () => {
  const elf = link("    .globl _start\n_start:\n    fmadd d0, d1, d2, d3\n");    // nhân-cộng gộp: bộ dịch không dùng
  assert.throws(() => G.run(elf), /chưa hỗ trợ: 0x1f420c20/);
});

// ---------------- 2. so từng lệnh với Node ----------------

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

let OPS = null;
const ops = () => OPS || (OPS = build(opModule()));

test("66 lệnh số nguyên i32/i64 với giá trị biên: ARM64 khớp Node, kể cả bẫy chia 0 và tràn", { skip: skipLLVM, timeout: 300000 }, () => {
  const calls = opCalls();
  const r = compare(ops(), calls);
  assert.deepEqual(r.bad.slice(0, 10), []);
  assert.ok(r.n > 8000, `chỉ có ${r.n} lệnh gọi`);
  const traps = r.arm.filter(x => x.trap);
  assert.ok(traps.some(x => x.trap === "div0") && traps.some(x => x.trap === "overflow"), "phải có cả bẫy chia 0 và bẫy tràn");
});

test("kết quả i32 luôn có 32 bit cao bằng 0 (ARM64 ghi đủ 8 byte)", { skip: skipLLVM }, () => {
  const b = ops(), calls = [];
  for (const op of BIN32) calls.push([`o${op}`, [0xffffffff, 0xffffffff]], [`o${op}`, [0x80000000, 3]]);
  for (const x of runArm(b, calls)) if (!x.trap) assert.ok(x.vals[0] <= 0xffffffffn, `giá trị ${x.vals[0].toString(16)}`);
});

// ---------------- 3. bộ nhớ, rẽ nhánh, gọi hàm, bẫy ----------------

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
test("bộ nhớ: nạp/ghi mọi cỡ, kiểm biên sát mép (lệch 1 byte), độ lệch lớn không quay vòng, memory.grow trong và quá trần", { skip: skipLLVM }, () => {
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
  assert.ok(r.arm.filter(x => x.trap === "oob").length >= 8);
});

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
test("mọi lệnh nạp/ghi (19 mã) ở giữa, sát mép và lệch 1 byte; drop, local.tee, select có kiểu", { skip: skipLLVM, timeout: 120000 }, () => {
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
  assert.ok(r.arm.filter(x => x.trap === "oob").length > 20);
  assert.ok(r.arm.filter(x => !x.trap).length > 100);
});

test("rẽ nhánh, br_table, if/else, vòng lặp, đệ quy, nhiều kết quả, biến toàn cục, unreachable, tràn ngăn xếp", { skip: skipLLVM, timeout: 120000 }, () => {
  const b = build(CTRL);
  const calls = [
    ["chon", [5, 6, 1]], ["chon", [5, 6, 0]], ["chon", [5, 6, 0x80000000]],
    ["nhanh", [0]], ["nhanh", [1]], ["nhanh", [2]], ["nhanh", [3]], ["nhanh", [0xffffffff]],
    ["neu", [0]], ["neu", [7]], ["dem", [0]], ["dem", [1000]], ["de_quy", [0]], ["de_quy", [100]], ["de_quy", [3000]],
    ["khong_den", []], ["hai_kq", [41]], ["goi_hai", [9]], ["toan_cuc", [5]], ["toan_cuc", [0xffffffff]], ["vo_tan", [1]], ["toan_cuc", [1]],
  ];
  const r = compare(b, calls);
  assert.deepEqual(r.bad, []);
  assert.equal(r.arm.find((x, k) => calls[k][0] === "vo_tan").trap, "stack");
});

test("các bài mẫu trong vi-du/ dịch ra ARM64 chạy đúng như Node", { skip: skipLLVM, timeout: 120000 }, () => {
  const read = f => fs.readFileSync(path.join(ROOT, "vi-du", f), "utf8");
  const cases = {
    "cong.lenh": [["cộng", [2, 40]], ["cộng", [0xffffffff, 1]]],
    "giai-thua.lenh": [["giai_thua", [0]], ["giai_thua", [20]], ["giai_thua", [21]]],
    "fibonacci.lenh": [["fib", [0]], ["fib", [1]], ["fib", [30]]],
    "tong-mang.lenh": [["ghi", [0, 5]], ["ghi", [1, 7]], ["ghi", [2, 30]], ["tong", [3]], ["ghi", [16384, 1]]],
    "so-thuc.lenh": [["canh_huyen", [f64bits(3), f64bits(4)]], ["canh_huyen", [f64bits(1e200), f64bits(1e200)]], ["canh_huyen", [f64bits(-0), f64bits(1.5)]],
      ["nhan_doi", [f32bits(1.25)]], ["nhan_doi", [f32bits(3e38)]], ["nhan_doi", [f32bits(1e-45)]]],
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

test("bộ dịch từ chối rõ ràng phần chưa hỗ trợ thay vì sinh mã sai", () => {
  const bad = (src, re) => assert.throws(() => A.compile(assemble(src).bytes), re);
  bad(fs.readFileSync(path.join(ROOT, "vi-du", "goi-gian-tiep.lenh"), "utf8"), /chưa hỗ trợ/);
  bad(fs.readFileSync(path.join(ROOT, "vi-du", "xin-chao-wasi.lenh"), "utf8"), /chưa hỗ trợ/);
  bad("@0:5 1\n@0:1 f 127 127 127\n@32 0 @32 1 @32 2 @252:11\n@11", /chưa hỗ trợ/);
});

// ---------------- 3b. số thực ----------------
// Mỗi lệnh số thực được bọc trong một hàm nhận và trả BIT (i32/i64, đổi bằng reinterpret), để Node không làm
// mất tải của NaN khi đổi sang số JavaScript. Đặc tả WebAssembly để NaN ra là "không tất định": khi kết quả
// là NaN, chỉ đòi (a) ARM64 cũng ra NaN, (b) nếu mọi NaN vào đều chuẩn (hoặc không có NaN vào) thì NaN ra
// chuẩn, (c) nếu không thì NaN ra có bit yên. abs, neg, copysign thì phải khớp đúng từng bit.
const Q = require("./arm64/quet-so-thuc.js");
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
const isNaNb = (v, t) => t === 125 ? ((v >> 23n) & 0xffn) === 0xffn && (v & 0x7fffffn) !== 0n : ((v >> 52n) & 0x7ffn) === 0x7ffn && (v & 0xfffffffffffffn) !== 0n;
const QUIET = { 125: 0x400000n, 124: 0x8000000000000n }, FRAC = { 125: 0x7fffffn, 124: 0xfffffffffffffn };
const SIGNOPS = new Set([139, 140, 152, 153, 154, 166]);
// So một lệnh số thực: trả danh sách chỗ sai và số liệu (bao nhiêu kết quả NaN, bao nhiêu bẫy mỗi loại)
function fcompare(b, list) {
  const calls = list.flatMap(fcalls), a = runArm(b, calls), n = runNode(b, calls), bad = [], st = { nan: 0, conv: 0, overflow: 0 };
  const byName = Object.fromEntries(list.map(o => [fname(o), o]));
  calls.forEach(([name, args], k) => {
    const o = byName[name], A_ = a[k], N_ = n[k], tag = `${name}(${args.map(x => "0x" + x.toString(16)).join(", ")})`;
    if (N_.trap) {
      const want = N_.trap === "unrepr" ? (isNaNb(args[0], o.ins[0]) ? "conv" : "overflow") : N_.trap;
      if (A_.trap !== want) bad.push(`${tag}: ARM64 ${show(A_)}, Node bẫy ${N_.trap} (đòi ${want})`); else st[want] = (st[want] || 0) + 1;
      return;
    }
    if (A_.trap) { bad.push(`${tag}: ARM64 ${show(A_)}, Node ${show(N_)}`); return; }
    const av = A_.vals[0], nv = N_.vals[0], t = o.out;
    if ((t === 125 || t === 124) && !SIGNOPS.has(o.code) && isNaNb(nv & (t === 125 ? 0xffffffffn : -1n & ((1n << 64n) - 1n)), t)) {
      st.nan++;
      if (!isNaNb(av, t)) { bad.push(`${tag}: Node ra NaN, ARM64 0x${av.toString(16)}`); return; }
      const nanIn = args.map((x, j) => [x, o.ins[j]]).filter(([x, ti]) => (ti === 125 || ti === 124) && isNaNb(x, ti));
      const allCanon = nanIn.every(([x, ti]) => (x & FRAC[ti]) === QUIET[ti]);
      if (allCanon && (av & FRAC[t]) !== QUIET[t]) bad.push(`${tag}: NaN ra phải chuẩn, ARM64 0x${av.toString(16)}`);
      if ((av & QUIET[t]) === 0n) bad.push(`${tag}: NaN ra thiếu bit yên, ARM64 0x${av.toString(16)}`);
      return;
    }
    if (av !== nv) bad.push(`${tag}: ARM64 0x${av.toString(16)}, Node 0x${nv.toString(16)}`);
  });
  return { bad, n: calls.length, st };
}
let FB = null;
const fbuild = () => FB || (FB = build(fopsSrc(FOPS)));

test("bộ giả lập: mọi lệnh số thực bộ dịch dùng, trên NaN, ±0, vô cực, số dưới chuẩn, biên đổi kiểu: giống hệt qemu từng bit", { skip: skipLLVM || (QEMU ? false : "máy không có qemu-aarch64"), timeout: 120000 }, (t) => {
  const g = Q.generate();
  const r = runElf(link(g.asm), null, 5e8);                     // runElf tự so với qemu
  assert.equal(r.code, 0);
  assert.equal(r.stdout.length, 8 * g.count);
  t.diagnostic(`${g.count} kết quả so từng bit`);
});

test("66 lệnh số thực (f32/f64, so sánh, đổi kiểu có bẫy và bão hoà): ARM64 khớp Node, NaN theo đặc tả", { skip: skipLLVM, timeout: 600000 }, (t) => {
  assert.equal(FOPS.length, 66);
  const r = fcompare(fbuild(), FOPS);
  assert.deepEqual(r.bad.slice(0, 10), []);
  assert.ok(r.n > 50000, `chỉ có ${r.n} lệnh gọi`);
  assert.ok(r.st.nan > 1000 && r.st.conv > 20 && r.st.overflow > 50, JSON.stringify(r.st));
  t.diagnostic(`${r.n} lệnh gọi, ${r.st.nan} kết quả NaN, ${r.st.conv} bẫy NaN, ${r.st.overflow} bẫy ngoài khoảng`);
});

test("số thực ngoài phép tính: hằng NaN báo hiệu, nạp/ghi, select, khối, biến toàn cục/cục bộ giữ nguyên từng bit", { skip: skipLLVM }, () => {
  const b = build(fs.readFileSync(path.join(__dirname, "arm64", "so-thuc-khac.lenh"), "utf8"));
  const calls = [["hang", []], ["ghi_nap", [8, 0x7f812345, u64(-1)]], ["ghi_nap", [65524, 0xff800001, 0x7ff0000000000001n]], ["ghi_nap", [65528, 1, 2]],
    ["chon", [0x7ff4000000000001n, 2, 0]], ["chon", [0x7ff4000000000001n, 2, 1]], ["khoi", [0x7fa00001]],
    ["toan_cuc", [0xfff0000000000001n]], ["toan_cuc", [5]], ["cuc_bo", []]];
  const r = compare(b, calls);
  assert.deepEqual(r.bad, []);
  assert.equal(r.arm[2].trap, "oob");                          // 65528 + 8 + 8 vượt trang
});

// ---------------- 4. bài thử có bắt được lỗi không: cố ý làm hỏng bộ dịch ----------------

test("cố ý làm hỏng mã sinh ra (7 kiểu lỗi): lần nào bài so với Node cũng phát hiện", { skip: skipLLVM, timeout: 300000 }, () => {
  const base = ops();
  const muts = [
    ["asr thành lsr (i32.shr_s)", s => s.replace(/asr w9, w9, w10/g, "lsr w9, w9, w10")],
    ["so sánh có dấu thành không dấu (i32.lt_s)", s => s.replace(/cset w9, lt/g, "cset w9, lo")],
    ["bỏ kiểm tràn INT_MIN / -1", s => s.replace(/b\.eq __trap_overflow/g, "nop")],
    ["bỏ kiểm chia cho 0", s => s.replace(/cbz (w|x)10, __trap_div0/g, "nop")],
    ["i64.extend_i32_s không nới dấu", s => s.replace(/sxtw x9, w9/g, "mov w9, w9")],
    ["rotl thành rotr", s => s.replace(/neg (w|x)10, (w|x)10\n/g, "")],
  ];
  const calls = opCalls();
  for (const [name, f] of muts) {
    const asm = f(base.asm);
    assert.notEqual(asm, base.asm, `${name}: không tìm thấy chỗ để làm hỏng`);
    const r = compare({ ...base, elf: link(asm) }, calls);
    assert.ok(r.bad.length > 0, `${name}: bài so không phát hiện`);
  }
  const mem = build(MEM);
  const asm = mem.asm.replace(/b\.hi __trap_oob/g, "b.hs __trap_oob");               // kiểm biên lệch 1 byte
  const r = compare({ ...mem, elf: link(asm) }, [["ghi32", [65532, 1]], ["nap32", [65532]]]);
  assert.ok(r.bad.length > 0, "kiểm biên lệch 1 byte: bài so không phát hiện");
});

test("cố ý làm hỏng phần số thực (6 kiểu lỗi): lần nào bài so với Node cũng phát hiện", { skip: skipLLVM, timeout: 600000 }, () => {
  const base = fbuild();
  const muts = [
    ["f32.lt dùng lt thay mi (sai khi có NaN)", s => s.replace(/cset w9, mi/g, "cset w9, lt")],
    ["bỏ kiểm NaN trước khi cắt", s => s.replace(/b\.vs __trap_conv/g, "nop")],
    ["cận trên của phép cắt lệch một (ge thành gt)", s => s.replace(/b\.ge __trap_overflow/g, "b.gt __trap_overflow")],
    ["nearest làm tròn hoà ra xa 0 (frintn thành frinta)", s => s.replace(/frintn/g, "frinta")],
    ["min/max bỏ qua NaN (fmin thành fminnm)", s => s.replace(/fmin (s|d)0/g, "fminnm $10").replace(/fmax (s|d)0/g, "fmaxnm $10")],
    ["f32.neg lật nhầm thêm một bit định trị", s => s.replace(/eor w9, w9, #0x80000000/g, "eor w9, w9, #0x80000001")],
  ];
  for (const [name, f] of muts) {
    const asm = f(base.asm);
    assert.notEqual(asm, base.asm, `${name}: không tìm thấy chỗ để làm hỏng`);
    const r = fcompare({ ...base, elf: link(asm) }, FOPS);
    assert.ok(r.bad.length > 0, `${name}: bài so không phát hiện`);
  }
});

test("qemu-aarch64: mọi tệp ELF ở trên cũng chạy trên qemu và ra giống hệt bộ giả lập", { skip: QEMU ? false : "máy không có qemu-aarch64" }, (t) => {
  t.diagnostic(`số lần chạy trên qemu: ${nQemu}`);
  assert.ok(nQemu > 100, `mới chạy ${nQemu} lần trên qemu`);
});
