// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Bộ dịch ARM64 (src/arm64.js): dịch .lenh ra hợp ngữ AArch64, LLVM (clang + ld.lld) ghép thành tệp ELF,
// chạy trong bộ giả lập tools/gia-lap-arm64.js và trên qemu-aarch64 hoặc thẳng trên chip ARM64 thật, rồi so từng kết quả với cùng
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
// Bên ARM64 "thật": trên máy Linux ARM64 (Raspberry Pi, máy chủ ARM, Android qua Termux) mọi tệp ELF chạy thẳng
// trên chip; máy khác thì qua qemu-aarch64 (chế độ người dùng) nếu có. Có bên thật thì mọi tệp ELF chạy cả ở đó lẫn
// trong bộ giả lập, và hai bên phải ra giống hệt nhau (stdout, stderr, mã thoát). Biến ATX_ARM=chip|qemu|khong ép chọn.
const ARM_MAY = (process.platform === "linux" || process.platform === "android") && process.arch === "arm64";
const ARM_CHE_DO = process.env.ATX_ARM || (ARM_MAY ? "chip" : "qemu");
const QEMU = ARM_CHE_DO === "qemu" ? ["qemu-aarch64-static", "qemu-aarch64"].find(has) || null : null;
const THAT = ARM_CHE_DO === "chip" ? "chip ARM64" : QEMU;      // tên bên thật, null nếu không có
const skipThat = THAT ? false : "không có qemu-aarch64 và máy không phải Linux ARM64";
// lệnh để chạy tệp ELF f trên bên thật: [chương trình, đối số]; argv0 đặt đối số 0 cho chương trình ARM64
function thatCmd(f, args = [], argv0) {
  if (ARM_CHE_DO === "chip") return [f, args, argv0 === undefined ? {} : { argv0 }];
  return [QEMU, (argv0 === undefined ? [] : ["-0", argv0]).concat([f], args), {}];
}
function spawnThat(f, args, opts, argv0) { const [c, a, o] = thatCmd(f, args, argv0); return cp.spawnSync(c, a, { ...opts, ...o }); }
let nQemu = 0;
function runElf(elf, stdin, maxSteps) {
  const r = G.run(elf, { stdin, maxSteps });
  if (THAT) {
    const f = path.join(TMP, "q" + nTmp++); fs.writeFileSync(f, elf, { mode: 0o755 });
    const q = spawnThat(f, [], { input: stdin || Buffer.alloc(0), maxBuffer: 1 << 26 });
    assert.equal(q.status, r.code, `${THAT} và bộ giả lập khác mã thoát${q.signal ? " (bị tín hiệu " + q.signal + ")" : ""}${q.error ? " (" + q.error.code + ")" : ""}`);
    assert.equal(Buffer.compare(q.stdout, Buffer.from(r.stdout)), 0, THAT + " và bộ giả lập khác stdout");
    assert.equal(Buffer.compare(q.stderr, Buffer.from(r.stderr)), 0, THAT + " và bộ giả lập khác stderr");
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
  return { bytes, elf: link(r.asm), funcs: r.funcs, asm: r.asm, wide: r.wide };
}
const u64 = (v) => BigInt.asUintN(64, BigInt(v));
// giá trị trả về của Node -> số 64 bit không dấu như bên ARM64 ghi ra (i32 nới không dấu)
const fdv = new DataView(new ArrayBuffer(8));
const f32bits = x => { fdv.setFloat32(0, x); return BigInt(fdv.getUint32(0)); };
const f64bits = x => { fdv.setFloat64(0, x); return fdv.getBigUint64(0); };
const bitsF32 = b => { fdv.setUint32(0, Number(b & 0xffffffffn)); return fdv.getFloat32(0); };
const bitsF64 = b => { fdv.setBigUint64(0, BigInt.asUintN(64, BigInt(b))); return fdv.getFloat64(0); };
// externref: bên ARM64 là số 64 bit (0 = null); bên Node mỗi số k khác 0 ứng với đúng một đối tượng riêng H(k),
// nên Node trả về đối tượng nào thì đổi ngược được ra số; giá trị lạ (không do H tạo) thành "?" để bài so báo sai.
const HOBJ = new Map(), HNUM = new Map();
const H = k => { if (!HOBJ.has(k)) { const o = { k }; HOBJ.set(k, o); HNUM.set(o, k); } return HOBJ.get(k); };
const extNorm = v => v === null ? 0n : HNUM.has(v) ? HNUM.get(v) : "?";
const norm = (v, t) => t === 127 ? BigInt(v >>> 0) : t === 125 ? f32bits(v) : t === 124 ? f64bits(v) : t === 111 ? extNorm(v) : u64(v);
// đối số (bit) -> giá trị JavaScript theo kiểu tham số
const arg = (a, t) => t === 126 ? BigInt.asIntN(64, BigInt(a)) : t === 125 ? bitsF32(BigInt(a)) : t === 124 ? bitsF64(BigInt(a))
  : t === 111 ? (u64(a) === 0n ? null : H(u64(a))) : Number(BigInt.asIntN(32, BigInt(a)));

// Phân loại lỗi bẫy của Node theo cùng năm loại bên ARM64 dùng
function kindOf(e) {
  if (e instanceof RangeError && /call stack/i.test(e.message)) return "stack";
  const s = e && e.message || "";
  if (/by zero/i.test(s)) return "div0";                       // V8: "divide by zero", "remainder by zero"
  if (/float unrepresentable/i.test(s)) return "unrepr";       // V8 dùng một câu cho cả NaN lẫn ngoài khoảng
  if (/unrepresentable|overflow/i.test(s)) return "overflow";
  if (/table index is out of bounds|element segment out of bounds/i.test(s)) return "table";
  if (/null function or function signature mismatch/i.test(s)) return "nullsig";   // V8 gộp ô rỗng và sai chữ ký
  if (/out of bounds/i.test(s)) return "oob";
  if (/unreachable/i.test(s)) return "unreachable";
  return "khác: " + s;
}
const KIND_BY_CODE = Object.fromEntries(Object.entries(A.TRAPS).map(([k, n]) => [100 + n, k]));

// Chạy một dãy lệnh gọi trên ARM64. Gặp bẫy thì chương trình dừng: ghi bẫy cho lệnh gọi đó,
// rồi chạy lại từ đầu (trạng thái mới) cho các lệnh gọi sau, giống bên Node tạo phiên bản mới.
function runArm(b, calls) {
  const out = [], S = b.wide ? 16 : 8;
  let i = 0;
  while (i < calls.length) {
    const parts = [];
    for (let k = i; k < calls.length; k++) {
      const [name, args] = calls[k], f = b.funcs.find(f => f.name === name);
      // số hàm luôn 8 byte; mô-đun có v128 dùng ô 16 byte cho mọi đối số và kết quả (ở đây chỉ truyền số nguyên
      // hay bit nên 8 byte cao là 0)
      const buf = Buffer.alloc(8 + S * args.length);
      buf.writeBigUInt64LE(BigInt(f.index), 0);
      args.forEach((a, j) => buf.writeBigUInt64LE(u64(a), 8 + S * j));
      parts.push(buf);
    }
    const r = runElf(b.elf, Buffer.concat(parts), 5e8);
    const so = Buffer.from(r.stdout);
    let pos = 0;
    for (; i < calls.length; i++) {
      const f = b.funcs.find(f => f.name === calls[i][0]);
      if (pos + 8 + S * f.results.length > so.length) break;
      assert.equal(so.readBigUInt64LE(pos), BigInt(f.results.length), "ô số kết quả sai"); pos += 8;   // ô đầu luôn 8 byte
      const vals = [];
      for (let k = 0; k < f.results.length; k++, pos += S) {
        vals.push(so.readBigUInt64LE(pos));
        if (S === 16 && f.results[k] !== 0x7b) assert.equal(so.readBigUInt64LE(pos + 8), 0n, "8 byte cao của kết quả vô hướng khác 0");
      }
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
  const same = (x, y) => show(x) === show(y) || (y.trap === "nullsig" && (x.trap === "null" || x.trap === "sig"));
  calls.forEach((c, k) => { if (!same(a[k], n[k])) bad.push(`${c[0]}(${c[1].join(", ")}): ARM64 ${show(a[k])}, Node ${show(n[k])}`); });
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

test("mã không tới được có đủ loại số đi kèm (hằng, biến, gọi, nạp/ghi, br_table, bảng, bộ nhớ khối, khối lồng) vẫn dịch được và chạy như Node", { skip: skipLLVM, timeout: 120000 }, () => {
  const b = build(fs.readFileSync(path.join(__dirname, "arm64", "ma-chet.lenh"), "utf8"));
  const calls = ["sau_unreachable", "sau_br", "sau_return", "sau_br_table", "sau_khoi_chet"]
    .flatMap(n => [0, 1, 7, 0x7fffffff, 0xffffffff].map(v => [n, [v]]));
  const r = compare(b, calls);
  assert.deepEqual(r.bad, []);
  assert.equal(r.arm.filter(x => x.trap === "unreachable").length, 4);
  // có v128 trong đoạn chết thì mô-đun dịch theo ô 16 byte, vẫn phải đọc qua đúng
  const bs = build(fs.readFileSync(path.join(__dirname, "arm64", "ma-chet-simd.lenh"), "utf8"));
  const rs = compare(bs, [0, 1, 0xffffffff].map(v => ["sau_unreachable", [v]]));
  assert.deepEqual(rs.bad, []);
  assert.equal(rs.arm.filter(x => x.trap === "unreachable").length, 2);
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

test("bộ dịch từ chối rõ ràng phần chưa hỗ trợ thay vì sinh mã sai", () => {
  const bad = (src, re) => assert.throws(() => A.compile(assemble(src).bytes), re);
  assert.throws(() => A.compile(new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0, 1, 4, 1, 0x60, 0, 0, 3, 2, 1, 0, 10, 5, 1, 3, 0, 0x6a, 0x0b])), /không hợp lệ/);  // i32.add trên ngăn rỗng
  const wn = Buffer.from("wasi_snapshot_preview1"), kn = Buffer.from("khong_co");              // bộ ghép đã chặn tên lạ, nên viết thẳng byte
  assert.throws(() => A.compile(new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0, 1, 4, 1, 0x60, 0, 0, 2, 35, 1, wn.length, ...wn, kn.length, ...kn, 0, 0])), /khong_co chưa hỗ trợ/);
  bad("@0:3 in moi in_so 127 :", /moi\.in_so chưa hỗ trợ/);                                    // mô-đun nhập khác WASI
  assert.throws(() => A.compile(new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0, 2, 8, 1, 1, 0x61, 1, 0x62, 2, 0, 1])), /chỉ nhập được hàm/);  // nhập bộ nhớ a.b
});

// ---------------- 3c. bảng hàm, gọi gián tiếp, bộ nhớ khối ----------------
// Dãy lệnh gọi giả ngẫu nhiên (hạt cố định) chạy nối tiếp trên một phiên bản, để trạng thái bảng/bộ nhớ dồn lại
// qua nhiều lệnh. Node báo chung "null function or function signature mismatch" cho ô rỗng và sai chữ ký,
// nên khi so chỉ đòi ARM64 bẫy một trong hai; bài riêng ở dưới kiểm đúng loại.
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
const TBL = () => fs.readFileSync(path.join(__dirname, "arm64", "bang-ham-khac.lenh"), "utf8");
const BULK = () => fs.readFileSync(path.join(__dirname, "arm64", "bo-nho-khoi-khac.lenh"), "utf8");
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
function tableTrapsByKind(b, calls) {                              // đếm loại bẫy bên ARM64
  const c = {}; runArm(b, calls).forEach(x => { if (x.trap) c[x.trap] = (c[x.trap] || 0) + 1; }); return c;
}

test("bảng hàm: call_indirect nhiều chữ ký và 3 bảng, get/set/size/grow/fill/copy/init/elem.drop, 8 dạng đoạn phần tử: ARM64 khớp Node", { skip: skipLLVM, timeout: 600000 }, (t) => {
  const b = build(TBL());
  let calls = 0, traps = {};
  for (let seed = 1; seed <= 30; seed++) {
    const cs = tableCalls(seed * 7919, 80);
    const r = compare(b, cs);
    assert.deepEqual(r.bad, [], `hạt ${seed}`);
    calls += cs.length;
    r.arm.forEach(x => { const k = x.trap || "ok"; traps[k] = (traps[k] || 0) + 1; });
  }
  t.diagnostic(`${calls} lệnh gọi; ${JSON.stringify(traps)}`);
  for (const k of ["ok", "table", "null", "sig"]) assert.ok(traps[k] > 20, `quá ít ca ${k}`);
});

test("bảng hàm: đúng loại bẫy (ô rỗng, sai chữ ký, ngoài bảng), ô biên, nới tới trần khai báo, các đoạn chủ động đã bị bỏ", { skip: skipLLVM }, () => {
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
  assert.deepEqual(p.arm.map(show), ["", "6", "15", "10", "", "6", "15", "10", "bẫy sig"]);
  const at = (name, args) => r.arm[calls.findIndex(c => c[0] === name && JSON.stringify(c[1]) === JSON.stringify(args))];
  assert.equal(at("g_ii", [3, 5]).trap, "null");
  assert.equal(at("g_ii", [2, 5]).trap, "sig");
  assert.equal(at("g_v", [0]).trap, "sig");
  assert.equal(at("g_ii", [0xffffffff, 5]).trap, "table");
  assert.equal(at("g_ll", [5, 2]).vals[0], 10n);
  assert.deepEqual(at("h_hai", [1, 7, 9]).vals, [9n, 7n]);
});

test("bảng hàm: hai kiểu cùng chữ ký nhưng khác số kiểu vẫn gọi được (so theo cấu trúc như WebAssembly)", { skip: skipLLVM }, () => {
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
  const c = A.compile(bytes);
  const b = { bytes, elf: link(c.asm), funcs: c.funcs };
  const r = compare(b, [["a", [0, 41]], ["b", [0, 41]], ["a", [1, 41]]]);
  assert.deepEqual(r.bad, []);
  assert.equal(r.arm[0].vals[0], 42n);
  assert.equal(r.arm[1].trap, "sig");
  assert.equal(r.arm[2].trap, "table");
});

test("bảng hàm: nới tới đúng trần 65536 ô rồi thêm 1 thì -1; cần sẵn quá 65536 ô thì từ chối khi dịch", { skip: skipLLVM }, () => {
  const b = build("@0:4 0 65536\n@0:1 noi 127 : 127\n@208 112 @32 0 @252:15 0\n@11\n@0:1 co : 127\n@252:16 0\n@11\n@0:1 lay 127 : 127\n@32 0 @37 0 @209\n@11");
  const r = compare(b, [["noi", [65535]], ["noi", [2]], ["noi", [1]], ["co", []], ["noi", [1]], ["noi", [0]], ["lay", [65535]], ["lay", [65536]]]);
  assert.deepEqual(r.bad, []);
  assert.equal(r.arm[3].vals[0], 65536n);
  assert.throws(() => A.compile(assemble("@0:4 65537").bytes), /vượt trần/);
});

// ---------------- 3d. externref ----------------
// Bên ARM64 một externref là số 64 bit do bên ngoài đưa vào (0 = null); bên Node là đối tượng H(k). Số 2^63 và
// 2^64 - 1 có mặt để thấy ngay nếu chỗ nào chỉ chép 32 bit thấp. Bảng 0 trần 8, bảng 2 không trần, bảng 3 đầy sẵn.
const XREF = () => fs.readFileSync(path.join(__dirname, "arm64", "tham-chieu-ngoai.lenh"), "utf8");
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

test("externref: tham số, kết quả, select có kiểu, khối, biến cục bộ/toàn cục, gọi gián tiếp, 3 bảng externref và 1 bảng funcref: ARM64 khớp Node", { skip: skipLLVM, timeout: 600000 }, (t) => {
  const b = build(XREF());
  const calls = XFIXED.map(x => x[0]);
  const r = compare(b, calls);
  assert.deepEqual(r.bad, []);
  // ngoài khớp Node, từng lệnh còn phải ra đúng giá trị ghi tay ("" = không có kết quả, "0" = null)
  XFIXED.forEach(([c, w], k) => assert.equal(show(r.arm[k]), w, `${c[0]}(${c[1].join(", ")})`));
  let n = calls.length, kinds = {};
  for (let seed = 1; seed <= 30; seed++) {
    const cs = xrefCalls(seed * 6151, 80);
    const rr = compare(b, cs);
    assert.deepEqual(rr.bad, [], `hạt ${seed}`);
    n += cs.length;
    rr.arm.forEach(x => { const k = x.trap || "ok"; kinds[k] = (kinds[k] || 0) + 1; });
  }
  t.diagnostic(`${n} lệnh gọi; ${JSON.stringify(kinds)}`);
  for (const k of ["ok", "table", "sig"]) assert.ok(kinds[k] > 20, `quá ít ca ${k}`);
});

test("externref: mô-đun sai kiểu lọt qua khi máy không có WebAssembly.validate vẫn không gọi được hàm ngoài khoảng; kiểu bảng/đoạn sai thì từ chối", { skip: skipLLVM }, () => {
  // viết tay, CỐ Ý sai kiểu: đặt i32 5 hoặc i64 -1 vào bảng funcref rồi call_indirect ô đó (chỉ có 1 hàm)
  const mk = (val) => {
    const body = [0, 0x41, 0, ...val, 0x26, 0, 0x41, 0, 0x11, 0, 0, 0x0b];
    return new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0, 1, 5, 1, 0x60, 0, 1, 0x7f, 3, 2, 1, 0, 4, 4, 1, 0x70, 0, 1,
      7, 5, 1, 1, 0x61, 0, 0, 10, body.length + 2, 1, body.length, ...body]);
  };
  // 5 và -1: số ngoài khoảng hàm; 2^40 + 1: đủ xa để nếu không chặn thì đọc bảng chữ ký ra ngoài vùng nhớ đã cấp
  for (const [val, far] of [[[0x41, 5], false], [[0x42, 0x7f], false], [[0x42, 0x81, 0x80, 0x80, 0x80, 0x80, 0x20], true]]) {
    const bytes = mk(val);
    assert.equal(WebAssembly.validate(bytes), false);
    assert.throws(() => A.compile(bytes), /không hợp lệ/);
    const W = globalThis.WebAssembly;
    let c; delete globalThis.WebAssembly;
    try { c = A.compile(bytes); } finally { globalThis.WebAssembly = W; }
    const r = runArm({ elf: link(c.asm), funcs: c.funcs }, [["a", []]]);
    assert.deepEqual(r, [{ trap: "sig" }]);
    if (!far) continue;
    // đối chứng (chỉ với số xa): bỏ lớp chặn đó thì chương trình đọc ra ngoài vùng nhớ, không còn bẫy đúng như vậy.
    // với số gần, bảng chữ ký đọc lố có khi vẫn khác chữ ký nên vẫn bẫy sig: chỉ là may, không dựa vào được
    const bad = c.asm.replace(/b\.hs __trap_sig/g, "nop");
    assert.notEqual(bad, c.asm);
    let r2; try { r2 = runArm({ elf: link(bad), funcs: c.funcs }, [["a", []]]); } catch (e) { r2 = "sập"; }
    assert.notDeepEqual(r2, [{ trap: "sig" }]);
  }
  const W = globalThis.WebAssembly;
  const noVal = src => { const bytes = assemble(src).bytes; delete globalThis.WebAssembly; try { return A.compile(bytes); } finally { globalThis.WebAssembly = W; } };
  // các câu dưới đều hợp lệ; ở đây chỉ thử rằng bộ dịch tự chặn khi kiểu bảng/đoạn không khớp, kể cả không có WebAssembly
  assert.throws(() => A.compile(assemble("@0:4 1 - 111\n@0:1 f : 127\n@65 0 @17 : 127\n@11").bytes), /không hợp lệ|funcref/);
  assert.throws(() => A.compile(assemble("@0:4 1 - 111\n@0:4 1\n@0:1 f :\n@65 0 @65 0 @65 0 @252:14 0 1\n@11").bytes), /không hợp lệ|khác kiểu/);
  noVal("@0:4 1 - 111\n@0:1 f : 127\n@252:16 0\n@11");
});

test("cố ý làm hỏng phần externref (6 kiểu lỗi): lần nào bài so với Node cũng phát hiện", { skip: skipLLVM, timeout: 600000 }, () => {
  const b = build(XREF());
  const calls = [].concat(XFIXED.map(x => x[0]), ...[1, 2, 3].map(s => xrefCalls(s * 6151, 80)));
  const muts = [
    ["ref.is_null đảo", s => s.replace(/cmp x9, #0\n    cset w9, eq/g, "cmp x9, #0\n    cset w9, ne")],
    ["table.set chỉ ghi 32 bit", s => s.replace(/str x12, \[x10, x9, lsl #3\]/g, "str w12, [x10, x9, lsl #3]")],
    ["table.grow không điền giá trị", s => s.replace(/str x10, \[x15, x16, lsl #3\]/g, "str xzr, [x15, x16, lsl #3]")],
    ["table.fill chỉ ghi 32 bit", s => s.replace(/str x1, \[x10\], #8/g, "str w1, [x10], #8")],
    ["global.set chỉ ghi 32 bit", s => s.replace(/str x9, \[x26, #(\d+)\]/g, "str w9, [x26, #$1]")],
    ["select chỉ chép 32 bit", s => s.replace(/csel x9, x9, x10, ne/g, "csel w9, w9, w10, ne")],
  ];
  for (const [name, f] of muts) {
    const asm = f(b.asm);
    assert.notEqual(asm, b.asm, `${name}: không tìm thấy chỗ để làm hỏng`);
    let found;
    try { found = compare({ ...b, elf: link(asm) }, calls).bad.length > 0; } catch { found = true; }
    assert.ok(found, `${name}: bài so không phát hiện`);
  }
});

test("bộ nhớ khối: fill/copy (chồng lấn hai chiều)/init/data.drop ở giữa, sát mép, lệch 1 byte, n = 0 ở mép: ARM64 khớp Node", { skip: skipLLVM, timeout: 600000 }, (t) => {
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
    r.arm.forEach(x => { const k = x.trap || "ok"; traps[k] = (traps[k] || 0) + 1; });
  }
  t.diagnostic(`${calls} lệnh gọi; ${JSON.stringify(traps)}`);
  assert.ok(traps.ok > 300 && traps.oob > 50);
});

test("cố ý làm hỏng bảng hàm và bộ nhớ khối (6 kiểu lỗi): lần nào bài so với Node cũng phát hiện", { skip: skipLLVM, timeout: 600000 }, () => {
  const tb = build(TBL()), bk = build(BULK());
  const tcalls = [].concat(TPROBE, ...[1, 2, 3, 4, 5, 6].map(s => tableCalls(s * 7919, 80)));
  const bcalls = [].concat(...[1, 2, 3, 4].map(s => bulkCalls(s * 104729, 60)),
    [["nap1", [16, 0, 5]], ["chep", [17, 16, 5]], ["doc8", [16]], ["chep", [16, 17, 4]], ["doc8", [16]], ["dien", [65535, 7, 1]], ["doc", [65532]]]);
  const muts = [
    [tb, tcalls, "bỏ kiểm chữ ký", s => s.replace(/b\.ne __trap_sig/g, "nop")],
    // ô rỗng (0) trừ 1 thành số quá lớn nên lớp chặn số ngoài khoảng hàm cũng bẫy; phải bỏ cả hai mới thấy hỏng
    [tb, tcalls, "bỏ kiểm ô rỗng (cả lớp chặn số ngoài khoảng hàm)", s => s.replace(/cbz x12, __trap_null/g, "nop").replace(/b\.hs __trap_sig/g, "nop")],
    [tb, tcalls, "kiểm chỉ số bảng lệch một (hs thành hi)", s => s.replace(/b\.hs __trap_table/g, "b.hi __trap_table")],
    [tb, tcalls, "chép bảng luôn xuôi chiều", s => s.replace(/b\.hi \.Ltcb\n/g, "nop\n")],
    [bk, bcalls, "chép bộ nhớ luôn xuôi chiều", s => s.replace(/b\.hi \.Lcpb\n/g, "nop\n")],
    [bk, bcalls, "memory.init không kiểm độ dài đoạn", s => s.replace(/cmp x9, x4\n    b\.hi __trap_oob/g, "cmp x9, x4\n    nop")],
  ];
  for (const [b, calls, name, f] of muts) {
    const asm = f(b.asm);
    assert.notEqual(asm, b.asm, `${name}: không tìm thấy chỗ để làm hỏng`);
    let found;
    try { found = compare({ ...b, elf: link(asm) }, calls).bad.length > 0; } catch { found = true; }   // chương trình hỏng tới mức sập cũng là bắt được
    assert.ok(found, `${name}: bài so không phát hiện`);
  }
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

test("bộ giả lập: mọi lệnh số thực bộ dịch dùng, trên NaN, ±0, vô cực, số dưới chuẩn, biên đổi kiểu: giống hệt qemu hoặc chip thật từng bit", { skip: skipLLVM || skipThat, timeout: 120000 }, (t) => {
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

// ---------------- 3d. WASI preview1 ----------------
// Bên Node chạy trong một tiến trình con (node:wasi, args/env như bên ARM64) để bắt riêng stdout/stderr mà WASI ghi.
// Bên ARM64 chạy trên bộ giả lập và qemu (runElf đòi hai bên giống hệt). Đồng hồ và số ngẫu nhiên khác nhau mỗi lần
// nên chỉ so mã lỗi, không đọc lại giá trị; giá trị đồng hồ được kiểm riêng trên qemu.
// fd 0, 1, 2 của tiến trình con do Node tạo là cặp socket hai chiều (không phải ống một chiều), nên đọc fd 1 sẽ chờ mãi
// và ghi fd 0 lại được. Vì vậy bài gọi trực tiếp chỉ ghi ra fd 2 và fd lạ, chỉ đọc fd 0 với iovec rỗng (không lấy mất
// dữ liệu lệnh gọi) và fd lạ; đọc stdin thật nằm ở bài chạy thẳng chương trình.
const WASI_CHILD = `
const fs = require("fs"), { WASI } = require("node:wasi");
const [wasmF, cfgF, outF] = process.argv.slice(1);
const cfg = JSON.parse(fs.readFileSync(cfgF, "utf8"));
const w = new WASI({ version: "preview1", args: cfg.args, env: cfg.env, returnOnExit: true });
const inst = new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(wasmF)), w.getImportObject());
if (cfg.calls) {
  w.initialize(inst);
  const res = cfg.calls.map(([n, a]) => {
    try { const r = inst.exports[n](...a.map(x => typeof x === "string" ? BigInt(x) : x)); return r === undefined ? "" : String(r >>> 0); }
    catch (e) { return "bẫy " + e.message; }
  });
  fs.writeFileSync(outF, JSON.stringify(res));
} else process.exitCode = w.start(inst);`;
function nodeWasi(bytes, cfg, stdin) {
  const d = path.join(TMP, "n" + nTmp++); fs.mkdirSync(d);
  fs.writeFileSync(path.join(d, "m.wasm"), bytes); fs.writeFileSync(path.join(d, "c.json"), JSON.stringify(cfg));
  const r = cp.spawnSync(process.execPath, ["--no-warnings", "-e", WASI_CHILD, path.join(d, "m.wasm"), path.join(d, "c.json"), path.join(d, "o.json")],
    { input: stdin || Buffer.alloc(0), maxBuffer: 1 << 26 });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr, res: cfg.calls ? JSON.parse(fs.readFileSync(path.join(d, "o.json"), "utf8")) : null };
}
// chương trình WASI trên ARM64: bộ giả lập và qemu (đối số 0 đặt bằng -0, biến môi trường đúng như cho)
function armWasi(elf, args, env, stdin, cmpEmu = true) {
  const f = path.join(TMP, "w" + nTmp++); fs.writeFileSync(f, elf, { mode: 0o755 });
  const envList = Object.entries(env).map(([k, v]) => k + "=" + v);
  const e = G.run(elf, { args, env: envList, stdin: stdin || Buffer.alloc(0) });
  const emu = { code: e.code, stdout: Buffer.from(e.stdout), stderr: Buffer.from(e.stderr) };
  if (!THAT) return emu;
  const q = spawnThat(f, args.slice(1), { input: stdin || Buffer.alloc(0), env, maxBuffer: 1 << 26 }, args[0]);
  const qe = { code: q.status, stdout: q.stdout, stderr: q.stderr };
  if (cmpEmu) assert.deepEqual(qe, emu, THAT + " và bộ giả lập khác nhau");
  nQemu++;
  return qe;
}
const WREAD = f => fs.readFileSync(path.join(__dirname, "arm64", f), "utf8");
const W_ADDR = [0, 4, 100, 108, 65528, 65531, 65532, 65533, 65535, 65536, 65537, 0x7fffffff, 0xfffffffc, 0xffffffff];
const W_BUFS = [[100, 10], [100, 0], [65530, 6], [65530, 7], [65536, 0], [65535, 1], [0xfffffff0, 16], [0, 0], [100, 11]];
const wIn = (a, n) => a < 65536 && a + n <= 65536;
// Dãy lệnh gọi: mở đầu bằng các ca biên cố định, rồi giả ngẫu nhiên. Ghi xong số liệu đổi mỗi lần (đồng hồ, số
// ngẫu nhiên) thì xoá lại vùng đó về 0, để các lần đọc sau giống nhau ở hai bên.
function wasiCalls(seed, n) {
  const r = rng(seed), c = [];
  const zero = (a, len) => { for (let k = 0; k < len; k += 4) c.push(["ghi32", [a + k, 0]]); };
  const read32 = a => { if (wIn(a, 4)) c.push(["doc32", [a]]); };
  c.push(["w_rand", [65536, 0]], ["w_rand", [65535, 1]], ...[["ghi32", [65532, 0]]], ["w_rand", [60000, 16]], ["w_rand", [0xffffffff, 0]]);
  zero(60000, 16); // byte ngẫu nhiên khác nhau giữa các lần chạy: xoá trước khi có lệnh ghi nào đưa vùng này ra stderr
  c.push(["w_write", [2, 20000, 1025, 32]], ["doc32", [32]], ["w_read", [0, 20000, 1500, 36]], ["doc32", [36]]);
  c.push(["w_clock", [4, "0", 0]], ["w_clock", [0xffffffff, "0", 0]], ["w_res", [4, 8]]);
  c.push(["ghi32", [200, 100]], ["ghi32", [204, 5]], ["w_write", [7, 200, 1, 40]], ["doc32", [40]], ["w_write", [2, 200, 1, 40]], ["doc32", [40]]);
  for (let k = 0; k < n; k++) {
    const op = r() % 8, a = pick(r, W_ADDR), b2 = pick(r, W_ADDR);
    if (op <= 1) {
      const iovs = r() % 4 === 0 ? 200 : a, nIov = pick(r, [0, 1, 2, 3, 3, 1025]), pout = b2;
      if (nIov <= 3 && wIn(iovs, 8 * nIov)) for (let j = 0; j < nIov; j++) { const [bp, bl] = pick(r, W_BUFS); c.push(["ghi32", [iovs + 8 * j, bp]], ["ghi32", [iovs + 8 * j + 4, bl]]); }
      c.push(op === 0 ? ["w_write", [pick(r, [2, 2, 3, 7, 0xffffffff]), iovs, nIov, pout]] : ["w_read", [pick(r, [3, 4, 0xffffffff]), iovs, nIov, pout]]);
      read32(pout);
    } else if (op === 2) { c.push([pick(r, ["w_asz", "w_esz"]), [a, b2]]); read32(a); read32(b2); }
    else if (op === 3) c.push([pick(r, ["w_aget", "w_eget"]), [a, b2]]);
    else if (op === 4) {
      const id = pick(r, [0, 1, 2, 3, 4, 9, 0xffffffff]), clock = r() % 2 === 0;
      c.push(clock ? ["w_clock", [id, pick(r, ["0", "1", "18446744073709551615"]), a]] : ["w_res", [id, a]]);
      if (id <= 3 && wIn(a, 8)) zero(a, 8);
    } else if (op === 5) {
      const [bp, bl] = pick(r, [[60000, 16], [60000, 0], [65530, 6], [65535, 1], [65536, 0], [65537, 0], [0, 0xffffffff], [65530, 7], [0xffffffff, 1]]);
      c.push(["w_rand", [bp, bl]]); if (bl && wIn(bp, bl)) bp === 60000 ? zero(60000, 16) : zero(65528, 8);
    } else if (op === 6) c.push(["w_yield", []]);
    else read32(pick(r, [0, 4, 32, 100, 200, 204, 65528, 65532]));
  }
  return c;
}
let WG = null;
const wgoi = () => WG || (WG = build(WREAD("wasi-goi.lenh")));
function armCalls(b, calls) {
  const parts = calls.map(([name, args]) => {
    const f = b.funcs.find(f => f.name === name), buf = Buffer.alloc(8 * (1 + args.length));
    buf.writeBigUInt64LE(BigInt(f.index), 0); args.forEach((x, j) => buf.writeBigUInt64LE(u64(x), 8 + 8 * j)); return buf;
  });
  const r = runElf(b.elf, Buffer.concat(parts), 5e8), so = Buffer.from(r.stdout), res = [];
  let pos = 0;
  for (const [name] of calls) {
    const f = b.funcs.find(f => f.name === name);
    if (pos + 8 > so.length) break;
    pos += 8; res.push(f.results.length ? String(so.readBigUInt64LE(pos)) : ""); pos += 8 * f.results.length;
  }
  return { code: r.code, res, stderr: Buffer.from(r.stderr) };
}
function wasiCompare(b, calls) {
  const a = armCalls(b, calls), n = nodeWasi(b.bytes, { args: [], env: {}, calls: calls.map(([k, v]) => [k, v]) });
  const bad = [];
  if (a.code !== 0) bad.push(`ARM64 thoát mã ${a.code}: ${a.stderr}`);
  let known = 0;
  calls.forEach((c, k) => {
    // khác biệt đã biết: Node trả 28 (inval) cho args_get/environ_get khi danh sách rỗng; ARM64 trả 0 (không có gì để chép)
    if ((c[0] === "w_aget" || c[0] === "w_eget") && a.res[k] === "0" && n.res[k] === "28") { known++; return; }
    if (a.res[k] !== n.res[k]) bad.push(`${c[0]}(${c[1].join(", ")}): ARM64 ${a.res[k]}, Node ${n.res[k]}`);
  });
  if (Buffer.compare(a.stderr, n.stderr) !== 0) bad.push(`stderr khác: ARM64 ${JSON.stringify(a.stderr.toString())}, Node ${JSON.stringify(n.stderr.toString())}`);
  return { bad, res: a.res, known };
}

test("WASI: 11 hàm gọi trực tiếp với con trỏ giữa, sát mép, đúng mép, ngoài bộ nhớ, fd lạ, đồng hồ lạ, hơn 1024 iovec: ARM64 khớp Node", { skip: skipLLVM, timeout: 600000 }, (t) => {
  const b = wgoi();
  let total = 0, known = 0; const tally = {};
  for (let seed = 1; seed <= 12; seed++) {
    const calls = wasiCalls(seed, 120), r = wasiCompare(b, calls);
    assert.deepEqual(r.bad.slice(0, 5), [], `hạt ${seed}`); known += r.known;
    calls.forEach((c, k) => { if (c[0].startsWith("w_")) { const key = r.res[k]; tally[key] = (tally[key] || 0) + 1; } });
    total += calls.length;
  }
  t.diagnostic(`${total} lệnh gọi; mã trả của hàm WASI (bên ARM64): ${Object.entries(tally).map(([k, v]) => k + "×" + v).join(" ")}; ${known} ca args_get/environ_get danh sách rỗng Node trả 28`);
  for (const e of ["0", "8", "28", "61"]) assert.ok(tally[e] > 5, `ít ca trả ${e}`);
});

test("WASI: bảng errno Linux trong bộ dịch đúng số với tệp tiêu đề asm-generic/errno-base.h của máy", { skip: fs.existsSync("/usr/include/asm-generic/errno-base.h") ? false : "máy không có tệp tiêu đề Linux" }, () => {
  const h = fs.readFileSync("/usr/include/asm-generic/errno-base.h", "utf8");
  const found = [...h.matchAll(/#define\s+E([A-Z0-9]+)\s+(\d+)/g)].map(m => [m[1].toLowerCase(), +m[2]]);
  assert.equal(found.length, 34);
  for (const [name, num] of found) assert.equal(A.LINUX_ERRNO[num], name, `E${name.toUpperCase()}`);
  const W = require("../src/wasi.js");
  for (let i = 1; i <= 34; i++) assert.equal(W.ERRNO[A.ERRMAP[i]], A.LINUX_ERRNO[i] === "notblk" ? "io" : A.LINUX_ERRNO[i]);
  // phần còn lại trong errno.h (35..133, không có 41 và 58); tên bí danh (EWOULDBLOCK, EDEADLOCK) không khớp mẫu số nên tự bỏ qua
  const g = fs.readFileSync("/usr/include/asm-generic/errno.h", "utf8");
  const more = [...g.matchAll(/#define\s+E([A-Z0-9]+)\s+(\d+)/g)].map(m => [m[1].toLowerCase(), +m[2]]);
  assert.equal(more.length, 97);
  for (const [name, num] of more) assert.equal(A.LINUX_ERRNO[num], name, `E${name.toUpperCase()}`);
  assert.equal(A.ERRMAP.length, 134);
  for (let i = 1; i < 134; i++) assert.ok(A.ERRMAP[i] > 0 && A.ERRMAP[i] <= 76, `errno ${i}`);
});

test("WASI: hai bài mẫu và chương trình thử chạy thẳng (đối số, biến môi trường, stdin, stderr, mã thoát): ARM64 khớp Node", { skip: skipLLVM, timeout: 600000 }, (t) => {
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
    const a = armWasi(b.elf, args, env, Buffer.from(stdin)), n = nodeWasi(b.bytes, { args, env }, Buffer.from(stdin));
    const tag = `${args[0]} ${args.length - 1} đối số, ${Object.keys(env).length} biến`;
    assert.equal(a.code, n.code, tag + ": mã thoát");
    assert.equal(a.stdout.toString("latin1"), n.stdout.toString("latin1"), tag + ": stdout");
    assert.equal(a.stderr.toString("latin1"), n.stderr.toString("latin1"), tag + ": stderr");
    if (b === ct) assert.match(a.stdout.toString(), /111111\n$/);
  }
  // args_get với danh sách không rỗng (argv = ["ab"], 3 byte) ở sát mép: mã thoát = errno
  for (const [pp, pb] of [[65532, 65533], [65532, 65534], [65533, 0], [0, 65536], [100, 200]]) {
    const b = build(`@0:3 lay wasi_snapshot_preview1 args_get 127 127 : 127\n@0:3 thoat wasi_snapshot_preview1 proc_exit 127 :\n@0:5 1\n@0:7 2 0 memory\n@0:1 _start\n@65 ${pp} @65 ${pb} @16 lay @16 thoat\n@11`);
    const a = armWasi(b.elf, ["ab"], {}, Buffer.alloc(0)), n = nodeWasi(b.bytes, { args: ["ab"], env: {} });
    assert.equal(a.code, n.code, `args_get(${pp}, ${pb})`);
    assert.equal(a.stdout.length + a.stderr.length + n.stdout.length + n.stderr.length, 0); cases.push(null);
  }
  t.diagnostic(`${cases.length} lần chạy, mỗi lần so mã thoát, stdout, stderr`);
});

test("WASI trên qemu hoặc chip thật: đồng hồ thật lệch Date.now dưới 10 giây, đồng hồ đơn điệu không lùi, độ phân giải đồng hồ 0..2 bằng Node", { skip: skipLLVM || skipThat }, (t) => {
  const b = wgoi(), f = path.join(TMP, "c" + nTmp++); fs.writeFileSync(f, b.elf, { mode: 0o755 });
  const calls = [["w_clock", [0, "0", 1000]], ["doc32", [1000]], ["doc32", [1004]], ["w_clock", [1, "0", 1008]], ["w_yield", []], ["w_clock", [1, "0", 1016]],
    ["doc32", [1008]], ["doc32", [1012]], ["doc32", [1016]], ["doc32", [1020]], ...[0, 1, 2, 3].flatMap(i => [["w_res", [i, 1024 + 8 * i]], ["doc32", [1024 + 8 * i]], ["doc32", [1028 + 8 * i]]])];
  const parts = calls.map(([name, args]) => { const fn = b.funcs.find(x => x.name === name), buf = Buffer.alloc(8 * (1 + args.length)); buf.writeBigUInt64LE(BigInt(fn.index), 0); args.forEach((x, j) => buf.writeBigUInt64LE(u64(x), 8 + 8 * j)); return buf; });
  const q = spawnThat(f, [], { input: Buffer.concat(parts) }), so = q.stdout, v = [];
  for (let pos = 0; pos < so.length; pos += 8) { const cnt = so.readBigUInt64LE(pos); if (cnt) { pos += 8; v.push(so.readBigUInt64LE(pos)); } else v.push(null); }
  const w64 = (lo, hi) => (v[hi] << 32n) | v[lo];
  assert.equal(v[0], 0n);
  const real = w64(1, 2), drift = Number(real / 1000000n) - Date.now();
  assert.ok(Math.abs(drift) < 10000, `lệch ${drift} ms`);
  assert.ok(w64(8, 9) >= w64(6, 7), "đồng hồ đơn điệu lùi");
  const res = [0, 1, 2, 3].map(i => [v[10 + 3 * i], w64(11 + 3 * i, 12 + 3 * i)]);
  const node = nodeWasi(b.bytes, { args: [], env: {}, calls: [0, 1, 2, 3].flatMap(i => [["w_res", [i, 2000 + 8 * i]], ["doc32", [2000 + 8 * i]]]) }).res;
  for (const i of [0, 1, 2]) { assert.equal(res[i][0], 0n); assert.equal(String(res[i][1]), node[2 * i + 1], `độ phân giải đồng hồ ${i}`); }
  t.diagnostic(`lệch ${drift} ms; độ phân giải đồng hồ 3 (luồng): ARM64 ${res[3][1]} ns, Node ${node[7]} (Node không theo clock_getres ở đồng hồ này)`);
});

test("WASI: ghi vào ống đã đóng trả lỗi pipe (64) như Node, không bị tín hiệu SIGPIPE giết", { skip: skipLLVM || skipThat, timeout: 60000 }, async () => {
  const src = `@0:3 doc wasi_snapshot_preview1 fd_read 127 127 127 127 : 127
@0:3 viet wasi_snapshot_preview1 fd_write 127 127 127 127 : 127
@0:3 thoat wasi_snapshot_preview1 proc_exit 127 :
@0:5 1
@0:7 2 0 memory
@0:11 0 16 0 0 0 64 0 0 0
@0:1 _start
@2 64 @3 64 @65 0 @65 0 @65 1 @65 8 @16 doc @13 1 @65 8 @40 2 0 @69 @13 1 @12 0 @11 @11
@65 1 @65 0 @65 1 @65 8 @16 viet @16 thoat
@11`;
  const b = build(src), f = path.join(TMP, "p" + nTmp++); fs.writeFileSync(f, b.elf, { mode: 0o755 });
  const wf = path.join(TMP, "p" + nTmp++ + ".wasm"); fs.writeFileSync(wf, b.bytes);
  const cfgF = wf + ".json"; fs.writeFileSync(cfgF, JSON.stringify({ args: ["p"], env: {} }));
  // đọc stdin tới hết rồi mới ghi: đóng đầu đọc của stdout trước, chờ, rồi mới đóng stdin
  const runClosed = (cmd, args) => new Promise(res => {
    const ch = cp.spawn(cmd, args, { stdio: ["pipe", "pipe", "ignore"] });
    ch.stdout.destroy();
    setTimeout(() => ch.stdin.end(), 500);
    ch.on("exit", (code, sig) => res({ code, sig }));
  });
  const arm = await runClosed(...thatCmd(f).slice(0, 2));
  const node = await runClosed(process.execPath, ["--no-warnings", "-e", WASI_CHILD, wf, cfgF, wf + ".out"]);
  assert.deepEqual(node, { code: 64, sig: null }, "Node");
  assert.deepEqual(arm, { code: 64, sig: null }, "ARM64 trên " + THAT);
});

// stdin đóng thật (không phải /dev/null): lúc khởi động fstat(0) lỗi nên ô fd 0 để trống, fd_read trả 8 (badf).
// Node mở lại fd 0 bằng /dev/null khi khởi động nên không so được với Node ở ca này; chỉ kiểm trên qemu.
// mở tệp không có trong thư mục mở sẵn: Linux trả ENOENT, qua bảng errno phải ra 44 (noent), làm mã thoát
const NOENT_SRC = `@0:3 mo wasi_snapshot_preview1 path_open 127 127 127 127 127 126 126 127 127 : 127
@0:3 thoat wasi_snapshot_preview1 proc_exit 127 :
@0:5 1
@0:7 2 0 memory
@0:11 100 "khong-co"
@0:1 _start
@65 3 @65 0 @65 100 @65 8 @65 0 @66 0 @66 0 @65 0 @65 200 @16 mo @16 thoat
@11`;
const noentRun = elf => runElf(elf).code;          // bộ giả lập, và qemu hoặc chip thật nếu có (runElf đòi hai bên cùng mã thoát)
const CLOSED_SRC = `@0:3 doc wasi_snapshot_preview1 fd_read 127 127 127 127 : 127
@0:3 thoat wasi_snapshot_preview1 proc_exit 127 :
@0:5 1
@0:7 2 0 memory
@0:11 0 16 0 0 0 4 0 0 0
@0:1 _start
@65 0 @65 0 @65 1 @65 8 @16 doc @16 thoat
@11`;
let CLOSED = null;
function closedStdin(elf) {
  const f = path.join(TMP, "s" + nTmp++); fs.writeFileSync(f, elf, { mode: 0o755 });
  return cp.spawnSync("sh", ["-c", 'exec <&- "$0" "$@"', ...[].concat(...thatCmd(f).slice(0, 2))]).status;
}
test("WASI trên qemu hoặc chip thật: đọc stdin đã đóng thật trả 8 (badf) qua bảng errno", { skip: skipLLVM || skipThat }, () => {
  CLOSED = build(CLOSED_SRC);
  assert.equal(closedStdin(CLOSED.elf), 8);
});

test("cố ý làm hỏng phần WASI (5 kiểu lỗi): lần nào bài so với Node cũng phát hiện", { skip: skipLLVM, timeout: 600000 }, () => {
  const NOENT = build(NOENT_SRC, { dirs: [{ host: TMP, guest: "/t" }] });
  const b = wgoi(), doi = build(fs.readFileSync(path.join(ROOT, "vi-du", "doi-so-wasi.lenh"), "utf8"));
  const calls = wasiCalls(1, 40);
  const fuzzBad = asm => { try { return wasiCompare({ ...b, elf: link(asm) }, calls).bad.length > 0; } catch { return true; } };   // qemu khác bộ giả lập cũng là phát hiện
  const muts = [
    ["kiểm biên cho địa chỉ đúng bằng cỡ bộ nhớ khi độ dài 0", b.asm, s => s.replace(/cmp x(\d+), x27\n(\s+)b\.hs (\.Lw\d+_oob)/g, "cmp x$1, x27\n$2b.hi $3"), fuzzBad],
    ["gộp 2048 iovec một lần (vượt IOV_MAX của Linux)", b.asm, s => s.replace(/cmp x5, #1024/g, "cmp x5, #2048"), fuzzBad],
    ["bảng errno: ENOENT thành io", NOENT.asm, s => s.replace(/(__errmap:\n\s+\.byte \d+, \d+, )44,/, "$129,"), asm => noentRun(link(asm)) !== 44],
    ["không chặn số đồng hồ > 3 (Linux có đồng hồ 4)", b.asm, s => s.replace(/cmp x9, #3\n(\s+)b\.hi (\.Lw\d+_inval)/g, "cmp x9, #3\n$1nop"), fuzzBad],
    ["argv bắt đầu lệch một ô (mất đối số 0)", doi.asm, s => s.replace(/add x14, x12, #8/g, "add x14, x12, #16"), asm => {
      const e = link(asm), args = ["doi-so-wasi", "mot", "hai"];
      const a = armWasi(e, args, {}, Buffer.alloc(0)), n = nodeWasi(doi.bytes, { args, env: {} });
      return a.code !== n.code || Buffer.compare(a.stdout, n.stdout) !== 0;
    }],
  ];
  for (const [name, base, f, detect] of muts) {
    const asm = f(base);
    assert.notEqual(asm, base, `${name}: không tìm thấy chỗ để làm hỏng`);
    assert.ok(!detect(base), `${name}: bản chưa làm hỏng cũng bị coi là sai (phép đối chứng hỏng)`);
    assert.ok(detect(asm), `${name}: bài so không phát hiện`);
  }
});

// ---------------- 3e. WASI đủ 46 hàm: tệp, thư mục, liên kết, poll, tín hiệu, ổ cắm ----------------
// Ba bên chạy cùng dãy lệnh gọi, mỗi bên trên một bản sao hộp cát dựng giống hệt: Node (thư mục mở sẵn /sb), ARM64
// trên bộ giả lập và trên qemu (ELF mở "sb" tương đối với thư mục làm việc). So mọi giá trị trả về và mọi byte đọc
// lại, trừ số inode và các mốc giờ "bây giờ" (khác nhau giữa hai bản sao), rồi so cả cây tệp sau khi chạy.
// Những chỗ ARM64 cố ý khác Node được đánh dấu từng lệnh gọi kèm giá trị ARM64 phải trả (xem docs/WASI.md).
const DU_RW = require("../src/arm64-wasi.js").RIGHTS;
let WD = null;
const wdu = () => WD || (WD = build(WREAD("wasi-du.lenh"), { mode: "goi", dirs: [{ host: "sb", guest: "/sb" }] }));
function duBox() {
  const root = path.join(TMP, "h" + nTmp++), sb = path.join(root, "sb");
  fs.mkdirSync(path.join(sb, "d1", "d2"), { recursive: true }); fs.mkdirSync(path.join(sb, "e"));
  fs.writeFileSync(path.join(root, "out.txt"), "outside!!\n");
  fs.writeFileSync(path.join(sb, "a.txt"), "hello world\n");
  fs.writeFileSync(path.join(sb, "d1", "d2", "c.txt"), "12345");
  fs.writeFileSync(path.join(sb, "big.bin"), Buffer.alloc(70000, 7));
  for (const [l, t] of [["ln_in", "a.txt"], ["ln_out", "../out.txt"], ["ln_abs", "/khong-co-o-dau"], ["ln_loop", "ln_loop"], ["lnd", "d1"],
    ["d1/ln_up", "../a.txt"], ["ln_dang", "nothing"], ["ln_abs_sb", "/sb/a.txt"], ["lne", "e"]]) fs.symlinkSync(t, path.join(sb, l));
  for (const f of ["a.txt", "d1/d2/c.txt", "big.bin"]) fs.utimesSync(path.join(sb, f), 1000000000.5, 1100000000.25);
  return root;
}
function duTree(dir) {
  const o = [];
  const walk = (d, rel) => {
    for (const n of fs.readdirSync(d).sort()) {
      const p = path.join(d, n), st = fs.lstatSync(p), r = rel + n;
      if (st.isSymbolicLink()) o.push(r + " -> " + fs.readlinkSync(p));
      else if (st.isDirectory()) { o.push(r + "/"); walk(p, r + "/"); }
      else o.push(r + " " + st.size + " " + fs.readFileSync(p).toString("hex").slice(0, 40) + (st.mtimeMs < 1.5e12 ? " m" + st.mtimeMs : ""));
    }
  };
  walk(dir, ""); return o;
}
// Dựng dãy lệnh gọi. Chuỗi đặt từ 4096 trở đi. tag: "bo" = bỏ qua khi so (giờ hiện tại); { arm } = ARM64 cố ý
// khác Node, phải trả đúng giá trị này; { dirent } = byte trong vùng fd_readdir (so sau khi che số inode);
// "fl" = byte thấp của fs_flags: Node ghi nguyên cờ F_GETFL của Linux, có cả 2 bit chế độ mở (O_RDONLY/O_WRONLY/O_RDWR)
// vốn không phải cờ fdflags; ARM64 chỉ ghi cờ theo đặc tả, nên so với giá trị của Node đã bỏ 2 bit đó.
class DuGoi {
  constructor() { this.c = []; this.tag = []; this.off = 4096; this.nd = 0; }
  push(c, t) { this.c.push(c); this.tag.push(t || null); }
  str(s) { const b = Buffer.from(s, "latin1"), a = this.off; b.forEach((x, i) => this.push(["ghi8", [a + i, x]])); this.off += b.length + 16; return [a, b.length]; }
  bytes(a, buf) { buf.forEach((x, i) => this.push(["ghi8", [a + i, x]])); }
  w32(a, v) { this.push(["ghi32", [a, v | 0]]); }
  w64(a, v) { v = u64(v); this.w32(a, Number(v & 0xffffffffn)); this.w32(a + 4, Number(v >> 32n)); }
  zero(a, n) { for (let i = 0; i < n; i += 4) this.w32(a + i, 0); }
  r8(a, t) { this.push(["doc8", [a]], t); } r32(a, t) { this.push(["doc32", [a]], t); } r64(a, t) { this.push(["doc64", [a]], t); }
  rd(a, n) { for (let i = 0; i < n; i++) this.r8(a + i); }
  dirents(a, n) { const g = this.nd++; for (let i = 0; i < n; i++) this.push(["doc8", [a + i]], { dirent: g, k: i }); }
  call(n, ...a) { const W = require("../src/wasi.js"), t = W.FUNCS[n][0]; const last = a.length > t.length ? a.pop() : null;
    this.push(["w_" + n, a.map((v, i) => t[i] === 126 ? String(v) : Number(v))], last); }
}
function duCalls() {
  const b = new DuGoi(), FB = String(DU_RW.FILE_BASE), DB = String(DU_RW.DIR_BASE), DI = String(DU_RW.DIR_INH);
  const P = s => b.str(s), FDP = 200;
  const fst = (a, times) => { b.r8(a + 16); b.r64(a + 24); b.r64(a + 32); if (times) b.r64(a + 48); };   // loại, nlink, cỡ, mtim (atim đổi khi đọc tệp nên không so)
  // --- nhóm fd: mở, đọc, dời, quyền, cỡ, giờ, cờ, đổi số ---
  const [pa, pl] = P("a.txt"), [pn, pnl] = P("new.txt"), [pd, pdl] = P("d1");
  b.call("path_open", 3, 0, pa, pl, 0, DI, DI, 0, FDP); b.r32(FDP);
  b.call("fd_fdstat_get", 4, 300); b.r8(300); b.r8(302, "fl"); b.r64(308); b.r64(316);
  b.w32(400, 1000); b.w32(404, 5); b.w32(408, 1010); b.w32(412, 100);
  b.call("fd_read", 4, 400, 2, 420); b.r32(420); b.rd(1000, 14);
  b.call("fd_tell", 4, 430); b.r64(430);
  b.call("fd_seek", 4, "-3", 2, 430); b.r64(430);
  b.call("fd_seek", 4, "-100", 1, 430); b.r64(430);
  b.call("fd_seek", 4, 0, 3, 430); b.call("fd_seek", 4, 0, 256 + 2, 430); b.r64(430); b.call("fd_seek", 4, 1, 256, 430); b.r64(430);
  b.call("fd_pread", 4, 400, 2, "6", 420); b.r32(420); b.rd(1000, 14);
  b.call("fd_pread", 4, 400, 2, "-1", 420); b.call("fd_pread", 4, 400, 0, "0", 420); b.r32(420);
  b.call("fd_filestat_get", 4, 500); fst(500, true);
  b.call("fd_advise", 4, 0, 10, 1); b.call("fd_advise", 4, 0, 10, 6); b.call("fd_advise", 4, 0, 10, 256 + 6); b.call("fd_advise", 4, "0", "-1", 0);
  b.call("fd_sync", 4); b.call("fd_datasync", 4);
  b.call("fd_fdstat_set_rights", 4, 2, 0); b.call("fd_fdstat_get", 4, 300); b.r64(308);
  b.call("fd_read", 4, 400, 1, 420); b.call("fd_write", 4, 400, 1, 420); b.call("fd_fdstat_set_rights", 4, 6, 0);
  b.call("path_open", 3, 0, pn, pnl, 1 | 4, DI, "0", 0, FDP); b.r32(FDP);
  b.call("path_open", 3, 0, pn, pnl, 1 | 4, DI, "0", 0, FDP);                                     // EXCL: đã có
  b.call("fd_fdstat_get", 5, 300); b.r64(308); b.r64(316);
  b.bytes(1000, Buffer.from("ABCDEFGHIJ"));
  b.call("fd_write", 5, 400, 2, 420); b.r32(420); b.call("fd_pwrite", 5, 400, 1, "20", 420); b.r32(420);
  b.call("fd_tell", 5, 430); b.r64(430); b.call("fd_filestat_get", 5, 500); b.r64(532);
  b.call("fd_allocate", 5, 100, 50); b.call("fd_filestat_get", 5, 500); b.r64(532);
  b.call("fd_allocate", 5, 0, 0); b.call("fd_allocate", 5, "-1", 1); b.call("fd_allocate", 4, 0, 10);
  b.call("fd_filestat_set_size", 5, 7); b.call("fd_filestat_get", 5, 500); b.r64(532); b.call("fd_filestat_set_size", 5, "-1");
  b.call("fd_filestat_set_times", 5, "1200000000000000000", "1300000000000000000", 5); b.call("fd_filestat_get", 5, 500); b.r64(540); b.r64(548);
  b.call("fd_filestat_set_times", 5, 0, 0, 3); b.call("fd_filestat_set_times", 5, 0, 0, 16); b.call("fd_filestat_set_times", 5, 0, 0, 65536 + 4);
  b.call("fd_fdstat_set_flags", 5, 1); b.call("fd_write", 5, 400, 1, 420); b.call("fd_filestat_get", 5, 500); b.r64(532);
  b.call("fd_renumber", 5, 9); b.call("fd_renumber", 5, 4); b.call("fd_renumber", 9, 9); b.call("fd_renumber", 4, 4);
  b.call("fd_tell", 4, 430); b.r64(430); b.call("fd_tell", 5, 430);
  b.call("path_open", 3, 0, pd, pdl, 2, DI, DI, 0, FDP); b.r32(FDP);
  b.call("fd_fdstat_get", 5, 300); b.r8(300); b.r64(308); b.r64(316);
  b.call("fd_advise", 5, 0, 0, 0); b.call("fd_read", 5, 400, 1, 420); b.call("fd_seek", 5, 0, 0, 430);
  b.call("fd_prestat_get", 3, 600); b.r8(600); b.r32(604); b.call("fd_prestat_get", 4, 600); b.call("fd_prestat_get", 99, 600);
  b.call("fd_prestat_dir_name", 3, 700, 3); b.rd(700, 4); b.call("fd_prestat_dir_name", 3, 700, 2); b.call("fd_prestat_dir_name", 4, 700, 3);
  b.call("fd_close", 5); b.call("fd_close", 5); b.call("fd_close", 4);
  b.call("fd_fdstat_get", 0, 131070); b.call("fd_filestat_get", 0, 131070); b.call("fd_tell", 0, 131070); b.call("fd_read", 0, 400, 1, 131070);
  // --- path_filestat_get trên đủ kiểu đường, có và không theo liên kết ---
  for (const p of ["a.txt", "", ".", "..", "d1/..", "d1/../..", "./a.txt", "a.txt/", "d1/", "d1//d2/c.txt", "/a.txt", "/sb/a.txt", "ln_in", "ln_loop",
    "lnd/d2/c.txt", "d1/ln_up", "ln_dang", "lnd/../a.txt", "d1/d2/../../a.txt", "nope", "a.txt/x", "ln_in/", "lnd/", "a\0b"])
    for (const fl of [0, 1]) { const [a, l] = P(p); b.zero(800, 64); b.call("path_filestat_get", 3, fl, a, l, 800); fst(800); }
  // Liên kết tuyệt đối hoặc dẫn ra ngoài /sb: ARM64 luôn từ chối (76). Node cũng từ chối khi liên kết ở cuối đường, nhưng
  // ln_abs_sb ("/sb/a.txt") thì Node đọc như đường trong hộp cát, còn liên kết ra ngoài nằm giữa đường thì Node đi theo
  // ra tận ngoài rồi mới báo lỗi (54: out.txt không phải thư mục).
  for (const [p, fl, arm] of [["ln_out", 1, null], ["ln_abs_sb", 1, 76], ["ln_out/x", 0, 76], ["ln_out/x", 1, 76], ["ln_abs", 1, null]]) {
    const [a, l] = P(p); b.call("path_filestat_get", 3, fl, a, l, 800, arm === null ? null : { arm });
  }
  { const [a, l] = P("ln_out/q"); b.call("path_create_directory", 3, a, l, { arm: 76 }); }
  // rmdir("."): uvwasi đổi "." thành chính thư mục mở sẵn nên Linux báo ENOTEMPTY (55); ARM64 gọi thẳng nên Linux báo EINVAL (28)
  { const [a, l] = P("."); b.call("path_remove_directory", 3, a, l, { arm: 28 }); b.call("path_unlink_file", 3, a, l); }
  // --- nhóm thư mục ---
  for (const p of ["nd", "nd", "nd/", "nd/x/y", "a.txt", "e", "ln_dang", "lnd", "lne/", "..", "", "nd2/", "d1/../nd3"]) { const [a, l] = P(p); b.call("path_create_directory", 3, a, l); }
  for (const p of ["nd", "nd2", "e", "a.txt", "d1", "nope", "lne", "nd3/", "lnd/", "ln_in"]) { const [a, l] = P(p); b.call("path_remove_directory", 3, a, l); }
  for (const p of ["ln_in", "d1", "nope", "a.txt/", "ln_loop", "d1/ln_up", "lne/"]) { const [a, l] = P(p); b.call("path_unlink_file", 3, a, l); }
  for (const [x, y] of [["a.txt", "a2.txt"], ["a2.txt", "d1/a3.txt"], ["nope", "z"], ["d1/a3.txt", "e"], ["d1", "d1/d2/x"], ["ln_dang", "ln_dang2"],
    ["big.bin", "lnd/big.bin"], ["lne", "lne2/"]]) { const [a, l] = P(x), [c, m] = P(y); b.call("path_rename", 3, a, l, 3, c, m); }
  for (const [fl, x, y] of [[0, "d1/a3.txt", "hl"], [0, "hl", "hl"], [0, "ln_dang2", "hl2"], [1, "lne2", "hl3"], [0, "lnd", "hl4"], [1, "lnd", "hl5"],
    [0, "nope", "x"], [0, "d1/d2", "dirlink"]]) { const [a, l] = P(x), [c, m] = P(y); b.call("path_link", 3, fl, a, l, 3, c, m); }
  for (const [t, y] of [["a.txt", "s1"], ["/etc/passwd", "s2"], ["../x", "s3"], ["d1/../a.txt", "s4"], ["x", "s1"], ["", "s5"], ["d1/../../x", "s6"],
    ["ok", "d1/s7"], ["ok", "nope/s8"]]) { const [a, l] = P(t), [c, m] = P(y); b.call("path_symlink", a, l, 3, c, m); }
  for (const [p, n] of [["s1", 100], ["s1", 5], ["s1", 6], ["lnd", 2], ["lnd", 3], ["a2.txt", 100], ["nope", 10], ["s1/", 100], ["lnd/", 100]]) {
    const [a, l] = P(p); b.zero(800, 8); b.call("path_readlink", 3, a, l, 800, n, 900); b.r32(900); b.rd(800, 7);
  }
  for (const [p, of, base, inh, fdf] of [["d1", 2, DB, DI, 0], ["hl", 0, FB, "0", 0], ["lnd", 2, DB, DI, 0], ["d1/", 0, "2", "0", 0], ["hl/", 0, "2", "0", 0],
    ["cr.txt", 1, FB, "0", 0], ["cr.txt", 1 | 4, FB, "0", 0], ["cr2/", 1, FB, "0", 0], ["d1/d2/c.txt", 8, "2", "0", 0], ["d1/d2/c.txt", 8, String(2 + 2 ** 19), "0", 0],
    ["ln_dang2", 1, FB, "0", 0], ["d1", 0, "64", "0", 0], ["hl", 0, "64", "0", 1], ["hl", 0, "64", "0", 16], ["hl", 0, "2", "0", 65536 + 1],
    ["hl", 65536 + 2, DB, "0", 0], ["ln_abs", 0, "2", "0", 0], ["ln_loop2", 0, "2", "0", 0], [".", 2, DB, DI, 0], ["", 0, "2", "0", 0],
    ["d1/big.bin", 0, "0", "0", 0], ["hl", 0, String(2 ** 29), "0", 0], ["hl", 0, "2", String(2 ** 29), 0], ["hl", 0, String(2 ** 30), "0", 0]]) {
    const [a, l] = P(p); b.w32(FDP, 0); b.call("path_open", 3, 1, a, l, of, base, inh, fdf, FDP); b.r32(FDP);
    b.call("fd_fdstat_get", 4, 300); b.r8(300); b.r8(302, "fl"); b.r64(308); b.r64(316); b.call("fd_close", 4);
  }
  { const [a, l] = P("d1"); b.call("path_open", 3, 0, a, l, 2, String(2 ** 13 + 2 ** 18), "2", 0, FDP); b.r32(FDP);     // thư mục chỉ có quyền mở và stat
    const [c, m] = P("d2/c.txt"); b.call("path_open", 4, 0, c, m, 0, "2", "0", 0, FDP); b.r32(FDP); b.call("path_open", 4, 0, c, m, 0, "64", "0", 0, FDP);
    b.call("path_filestat_get", 4, 0, c, m, 800); b.r64(832); b.call("path_create_directory", 4, c, m);
    const [u, v] = P("../hl"); b.call("path_filestat_get", 4, 1, u, v, 800); b.call("fd_close", 5); b.call("fd_close", 4); }
  for (const [fl, p, f] of [[1, "d1/big.bin", 5], [0, "hl", 1], [1, "hl", 4], [1, "nope", 5], [1, "d1/big.bin", 0], [1, "nope", 0]]) {
    const [a, l] = P(p); b.call("path_filestat_set_times", 3, fl, a, l, "1500000000000000000", "1600000000000000000", f);
    b.call("path_filestat_get", 3, 0, a, l, 800); b.r64(840, f & 6 ? "bo" : null); b.r64(848, f & 6 ? "bo" : null);
  }
  { const [a, l] = P("d1"); b.call("path_open", 3, 0, a, l, 2, DB, DI, 0, FDP); b.r32(FDP);
    for (const [n, ck] of [[4096, 0], [4096, 1], [4096, 2], [30, 0], [24, 0], [23, 0], [0, 0], [4096, 99]]) { b.zero(2000, 128); b.call("fd_readdir", 4, 2000, n, String(ck), 900); b.r32(900); b.dirents(2000, 128); }
    b.call("fd_close", 4); }
  // --- liên kết ở cuối đường khi không có cờ theo liên kết ---
  // Node vẫn đi theo liên kết (kể cả ra ngoài /sb, và tạo tệp qua liên kết treo s1); ARM64 trả 32 như O_NOFOLLOW
  for (const p of ["s1", "s4", "ln_out", "ln_abs", "ln_dang2", "lnd", "ln_abs_sb"]) for (const of of [0, 1]) {
    const [a, l] = P(p); b.w32(FDP, 0); b.call("path_open", 3, 0, a, l, of, FB, "0", 0, FDP, { arm: 32 }); b.r32(FDP, { arm: 0 }); b.call("fd_close", 4, { arm: 8 });
  }
  // --- poll_oneoff, proc_raise, ổ cắm ---
  { const [a, l] = P("hl"); b.call("path_open", 3, 0, a, l, 0, FB, "0", 0, FDP); }
  const IN = 8000, EV = 9000, NE = 7996;
  const sub = (k, ud, tag, f) => { const o = IN + 48 * k; b.zero(o, 48); b.w64(o, ud); b.w32(o + 8, tag); f(o); };
  const clock = (id, t, flags) => o => { b.w32(o + 16, id); b.w64(o + 24, t); b.w32(o + 40, flags); };
  const fdrw = fd => o => b.w32(o + 16, fd);
  const run = (n, ns = n) => { b.zero(EV, 32 * Math.max(ns, 1) + 32); b.w32(NE, 777); b.call("poll_oneoff", IN, EV, n, NE); b.r32(NE);
    for (let i = 0; i < ns; i++) { b.r64(EV + 32 * i); b.r32(EV + 32 * i + 8); b.r64(EV + 32 * i + 16); b.r32(EV + 32 * i + 24); } };
  run(0);
  sub(0, 11, 0, clock(1, 0, 0)); run(1);
  sub(0, 14, 0, clock(2, 1000, 0)); run(1);
  sub(0, 15, 0, clock(3, 1000, 0)); run(1);
  sub(0, 17, 0, clock(1, 1000, 2)); run(1);
  sub(0, 23, 2, fdrw(1)); run(1);
  sub(0, 26, 3, fdrw(1)); run(1);
  sub(0, 27, 2 + 256, fdrw(1)); run(1);
  sub(0, 31, 0, clock(1, 5e6, 0)); sub(1, 32, 2, fdrw(1)); run(2);
  sub(0, 35, 0, clock(1, 0, 0)); sub(1, 36, 0, clock(1, 0, 0)); run(2);
  b.call("poll_oneoff", IN, EV, 1, 70000 * 4); b.call("poll_oneoff", 131072 - 20, EV, 1, NE); b.call("poll_oneoff", IN, 131072 - 20, 1, NE);
  for (const s of [0, 13, 16, 17, 22, 27, 99, 256 + 16, 31]) b.call("proc_raise", s);
  for (const [fd, h] of [[0, 0], [0, 4], [9, 2], [3, 2], [4, 2], [1, 256 + 1], [2, 3]]) b.call("sock_shutdown", fd, h);
  for (const [fd, f] of [[9, 0], [3, 0], [4, 0], [4, 65536 + 4]]) b.call("sock_accept", fd, f, 100);
  b.w32(400, 1000); b.w32(404, 4);
  for (const [fd, fl] of [[9, 0], [3, 0], [4, 0]]) b.call("sock_recv", fd, 400, 1, fl, 420, 424);
  for (const [fd, fl] of [[9, 0], [3, 0], [4, 0]]) b.call("sock_send", fd, 400, 1, fl, 420);
  // --- quét biên: mỗi con trỏ của 35 hàm mới đặt ở mép bộ nhớ (2 trang), fd 99 để không làm gì ngoài kiểm biên ---
  const M = 131072, E = s => [M - s, M - s + 1, M, 4294967295, 4294967296 - s];   // vừa khít, lố 1 byte, đúng mép, 0xffffffff, quay vòng
  const [ga, gl] = P("a.txt"), [gs, gsl] = P("s1"), X = 99;
  const sweep = (n, args, k, s) => { for (const v of E(s)) { const a = args.slice(); a[k] = v; b.call(n, ...a); } };
  const pair = (n, args, kp, kl) => { for (const [p, l] of [[M - 3, 3], [M - 2, 3], [M, 0], [M + 5, 0], [4294967295, 1], [4294967294, 2], [10, 4294967295]]) { const a = args.slice(); a[kp] = p; a[kl] = l; b.call(n, ...a); } };
  for (const fd of [X, 3]) { sweep("fd_fdstat_get", [fd, 0], 1, 24); sweep("fd_filestat_get", [fd, 0], 1, 64); sweep("fd_prestat_get", [fd, 0], 1, 8); pair("fd_prestat_dir_name", [fd, 0, 0], 1, 2); }
  sweep("fd_tell", [X, 0], 1, 8); sweep("fd_seek", [X, 0, 0, 0], 3, 8);
  for (const n of ["fd_pread", "fd_pwrite"]) { sweep(n, [X, 0, 1, 0, 420], 1, 8); sweep(n, [X, 400, 1, 0, 0], 4, 4); sweep(n, [X, 400, 3, 0, 420], 1, 24); }
  for (const [p, l] of [[M - 4, 4], [M - 3, 4], [M, 0], [M + 1, 0], [4294967295, 1], [4294967293, 4]]) { b.w32(400, p); b.w32(404, l);
    b.call("fd_pread", X, 400, 1, 0, 420); b.call("fd_pwrite", X, 400, 1, 0, 420); b.call("sock_recv", X, 400, 1, 0, 420, 424); b.call("sock_send", X, 400, 1, 0, 420); }
  b.w32(400, 1000); b.w32(404, 4);
  for (const fd of [X, 3]) { pair("fd_readdir", [fd, 0, 0, 0, 420], 1, 2); sweep("fd_readdir", [fd, 1000, 64, 0, 0], 4, 4); }
  for (const n of ["path_create_directory", "path_remove_directory", "path_unlink_file"]) pair(n, [X, 0, 0], 1, 2);
  pair("path_filestat_get", [X, 0, 0, 0, 500], 2, 3); sweep("path_filestat_get", [X, 0, ga, gl, 0], 4, 64); { const [da, dl] = P("."); sweep("path_filestat_get", [3, 0, da, dl, 0], 4, 64); }   // ".": tới đây a.txt chỉ còn bên Node (Node tạo lại qua liên kết treo s1)
  pair("path_filestat_set_times", [X, 0, 0, 0, 0, 0, 0], 2, 3);
  pair("path_link", [X, 0, 0, 0, X, ga, gl], 2, 3); pair("path_link", [X, 0, ga, gl, X, 0, 0], 5, 6);
  pair("path_open", [X, 0, 0, 0, 0, 0, 0, 0, FDP], 2, 3); sweep("path_open", [X, 0, ga, gl, 0, 0, 0, 0, 0], 8, 4);
  pair("path_readlink", [X, 0, 0, 1000, 10, 420], 1, 2); pair("path_readlink", [X, gs, gsl, 0, 0, 420], 3, 4); sweep("path_readlink", [X, gs, gsl, 1000, 10, 0], 5, 4);
  pair("path_readlink", [3, gs, gsl, 0, 0, 420], 3, 4); sweep("path_readlink", [3, gs, gsl, 1000, 10, 0], 5, 4);
  pair("path_rename", [X, 0, 0, X, ga, gl], 1, 2); pair("path_rename", [X, ga, gl, X, 0, 0], 4, 5);
  pair("path_symlink", [0, 0, X, ga, gl], 0, 1); pair("path_symlink", [ga, gl, X, 0, 0], 3, 4);
  b.zero(M - 64, 64);                                                    // mép vừa bị filestat ghi (inode, giờ khác nhau giữa các hộp): xoá trước khi đọc làm subscription
  sweep("poll_oneoff", [0, EV, 1, NE], 0, 48); sweep("poll_oneoff", [IN, 0, 1, NE], 1, 32); sweep("poll_oneoff", [IN, EV, 1, 0], 3, 4);
  sweep("sock_accept", [X, 0, 0], 2, 4); sweep("sock_send", [X, 400, 1, 0, 0], 4, 4);
  sweep("sock_recv", [X, 400, 1, 0, 0, 424], 4, 4); sweep("sock_recv", [X, 400, 1, 0, 420, 0], 5, 2);
  return b;
}
const DU_CHILD = `
const fs = require("fs"), { WASI } = require("node:wasi");
const [wasmF, cfgF, outF] = process.argv.slice(1);
const cfg = JSON.parse(fs.readFileSync(cfgF, "utf8"));
const w = new WASI({ version: "preview1", args: [], env: {}, preopens: cfg.preopens, returnOnExit: true });
const inst = new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(wasmF)), w.getImportObject());
w.initialize(inst);
const res = cfg.calls.map(([n, a]) => {
  try { const r = inst.exports[n](...a.map(x => typeof x === "string" ? BigInt(x) : x));
    return r === undefined ? "" : typeof r === "bigint" ? String(BigInt.asUintN(64, r)) : String(r >>> 0); }
  catch (e) { return "bẫy " + e.message; }
});
fs.writeFileSync(outF, JSON.stringify(res));`;
// chạy dãy lệnh gọi trên 3 bản sao hộp cát; elf có thể là bản đã làm hỏng
function duRun(b, calls, elf) {
  const roots = THAT ? [duBox(), duBox(), duBox()] : [duBox(), duBox()];   // bản sao thứ ba chỉ khi có qemu hoặc chip thật
  let n = null;
  {
    const d = path.join(TMP, "n" + nTmp++); fs.mkdirSync(d);
    fs.writeFileSync(path.join(d, "m.wasm"), b.bytes); fs.writeFileSync(path.join(d, "c.json"), JSON.stringify({ preopens: { "/sb": path.join(roots[0], "sb") }, calls }));
    const r = cp.spawnSync(process.execPath, ["--no-warnings", "-e", DU_CHILD, path.join(d, "m.wasm"), path.join(d, "c.json"), path.join(d, "o.json")], { timeout: 120000 });
    assert.equal(r.status, 0, "Node: " + String(r.stderr));
    n = JSON.parse(fs.readFileSync(path.join(d, "o.json"), "utf8"));
  }
  const stdin = Buffer.concat(calls.map(([name, args]) => {
    const f = b.funcs.find(f => f.name === name), buf = Buffer.alloc(8 * (1 + args.length));
    buf.writeBigUInt64LE(BigInt(f.index), 0); args.forEach((x, j) => buf.writeBigUInt64LE(u64(x), 8 + 8 * j)); return buf;
  }));
  const parse = out => { const so = Buffer.from(out), res = []; let pos = 0;
    for (const [name] of calls) { if (pos + 8 > so.length) break; const k = Number(so.readBigUInt64LE(pos)); pos += 8;
      res.push(k ? String(so.readBigUInt64LE(pos) & (b.funcs.find(f => f.name === name).results[0] === 127 ? 0xffffffffn : 0xffffffffffffffffn)) : ""); pos += 8 * k; }
    return res; };
  const e = G.run(elf, { stdin, cwd: roots[1], maxSteps: 2e9 });
  const out = { n, e: parse(e.stdout), eCode: e.code, roots };
  if (THAT) {
    const f = path.join(TMP, "q" + nTmp++); fs.writeFileSync(f, elf, { mode: 0o755 });
    const q = spawnThat(f, [], { input: stdin, cwd: roots[2], maxBuffer: 1 << 26, timeout: 120000 });
    out.q = parse(q.stdout); out.qCode = q.status; nQemu++;
  }
  out.trees = roots.map(r => duTree(r));
  return out;
}
// so: trả danh sách chỗ khác (rỗng là khớp); arm = kết quả ARM64 (bộ giả lập và qemu phải giống nhau)
function duCompare(b, r) {
  const bad = [], known = [];
  const sides = [["bộ giả lập", r.e]].concat(r.q ? [[THAT, r.q]] : []);
  if (r.eCode !== 0) bad.push(`bộ giả lập thoát mã ${r.eCode}`);
  if (r.q && r.qCode !== 0) bad.push(`${THAT} thoát mã ${r.qCode}`);
  const groups = {};
  b.c.forEach((c, i) => {
    const t = b.tag[i], vals = sides.map(([, v]) => v[i]);
    if (t === "bo") return;
    if (t && t.dirent !== undefined) { (groups[t.dirent] = groups[t.dirent] || []).push(i); return; }
    for (const [name, v] of sides) if (v[i] !== r.e[i]) bad.push(`${i} ${c[0]}(${c[1].join(", ")}): ${name} ${v[i]}, bộ giả lập ${r.e[i]}`);
    if (t === "fl") { if (r.n && String(Number(r.n[i]) & ~3) !== vals[0]) bad.push(`${i} fs_flags: ARM64 ${vals[0]}, Node ${r.n[i]} (bỏ 2 bit chế độ mở)`); else if (r.n && r.n[i] !== vals[0]) known.push([i, r.n[i], vals[0]]); return; }
    if (t && t.arm !== undefined) { if (vals[0] !== String(t.arm)) bad.push(`${i} ${c[0]}(${c[1].join(", ")}): ARM64 ${vals[0]}, phải ${t.arm}`); else if (r.n) known.push([i, r.n[i], vals[0]]); return; }
    if (r.n && r.n[i] !== vals[0]) bad.push(`${i} ${c[0]}(${c[1].join(", ")}): ARM64 ${vals[0]}, Node ${r.n[i]}`);
  });
  // vùng fd_readdir: che 8 byte inode của từng mục (Node ghi 0, Linux ghi số thật) rồi so
  const mask = bytes => { const o = bytes.slice(); let p = 0;
    while (p + 24 <= o.length) { const nl = o[p + 16] | o[p + 17] << 8; for (let k = 8; k < 16; k++) o[p + k] = "-"; p += 24 + nl; } return o.join(","); };
  for (const [g, idx] of Object.entries(groups)) {
    const get = v => mask(idx.map(i => v[i]));
    const ref = get(r.e);
    for (const [name, v] of sides) if (get(v) !== ref) bad.push(`fd_readdir nhóm ${g}: ${name} khác bộ giả lập`);
    if (r.n && get(r.n) !== ref) bad.push(`fd_readdir nhóm ${g}: ARM64 ${ref.slice(0, 120)}, Node ${get(r.n).slice(0, 120)}`);
  }
  // cây tệp: hai bên ARM64 giống hệt nhau; Node có thêm đúng tệp rỗng sb/a.txt, tạo qua liên kết treo s1 khi không theo liên kết
  for (let k = 2; k < r.trees.length; k++) if (r.trees[k].join("\n") !== r.trees[1].join("\n")) bad.push("cây tệp " + THAT + " khác bộ giả lập");
  const nodeTree = r.trees[0].filter(x => x !== "sb/a.txt 0 ");
  if (r.n && nodeTree.length !== r.trees[0].length - 1) bad.push("Node không tạo sb/a.txt như đã biết");
  if (nodeTree.join("\n") !== r.trees[1].join("\n")) bad.push(`cây tệp ARM64 khác Node: ${r.trees[1].filter(x => !nodeTree.includes(x)).concat(nodeTree.filter(x => !r.trees[1].includes(x))).join(" | ")}`);
  return { bad, known };
}
test("WASI đủ 46 hàm (tệp, thư mục, liên kết, poll, tín hiệu, ổ cắm) trên hộp cát giống hệt: ARM64 khớp Node, chỗ cố ý khác đúng như ghi", { skip: skipLLVM, timeout: 900000 }, (t) => {
  const b = duCalls(), w = wdu(), r = duRun(w, b.c, w.elf), { bad, known } = duCompare(b, r);
  t.diagnostic(`${b.c.length} lệnh gọi, ${new Set(b.c.filter(c => c[0].startsWith("w_")).map(c => c[0])).size} hàm WASI được gọi; ${known.length} chỗ cố ý khác Node`);
  assert.deepEqual(bad.slice(0, 40), []);
});

// Các ca làm Node treo hoặc sập nên không so với Node được; kiểm ARM64 (bộ giả lập và qemu giống nhau) theo đặc tả:
// - poll_oneoff với mốc tuyệt đối đã qua: uvwasi lấy mốc trừ giờ thật theo số không dấu, ra số khổng lồ và chờ mãi;
// - poll_oneoff có fd sai cùng một fd khác: Node sập (SIGSEGV); một fd sai một mình thì Node ghi sự kiện toàn số 0;
// - path_filestat_set_times với cờ mâu thuẫn (ATIM|ATIM_NOW): uvwasi trả 28 nhưng quên nhả khoá fd, lần dùng fd sau treo;
// - sock_accept trên fd 0..2: Node sập.
function duArm(b, elf) {
  const roots = [duBox(), duBox()];
  const stdin = Buffer.concat(b.c.map(([name, args]) => {
    const f = WD.funcs.find(f => f.name === name), buf = Buffer.alloc(8 * (1 + args.length));
    buf.writeBigUInt64LE(BigInt(f.index), 0); args.forEach((x, j) => buf.writeBigUInt64LE(u64(x), 8 + 8 * j)); return buf;
  }));
  const parse = out => { const so = Buffer.from(out), res = []; let pos = 0;
    for (const [name] of b.c) { if (pos + 8 > so.length) break; const k = Number(so.readBigUInt64LE(pos)); pos += 8;
      res.push(k ? String(so.readBigUInt64LE(pos) & (WD.funcs.find(f => f.name === name).results[0] === 127 ? 0xffffffffn : 0xffffffffffffffffn)) : ""); pos += 8 * k; }
    return res; };
  const e = G.run(elf, { stdin, cwd: roots[0], maxSteps: 2e9 }), res = parse(e.stdout);
  assert.equal(e.code, 0, "bộ giả lập");
  if (THAT) {
    const f = path.join(TMP, "q" + nTmp++); fs.writeFileSync(f, elf, { mode: 0o755 });
    const q = spawnThat(f, [], { input: stdin, cwd: roots[1], timeout: 60000 }); nQemu++;
    assert.equal(q.status, 0, THAT); assert.deepEqual(parse(q.stdout), res, THAT + " khác bộ giả lập");
  }
  return res;
}
test("WASI: ca làm Node treo hoặc sập (mốc tuyệt đối đã qua, fd sai cùng fd khác, cờ giờ mâu thuẫn, accept trên stdio): ARM64 trả theo đặc tả", { skip: skipLLVM, timeout: 120000 }, () => {
  const w = wdu(), b = new DuGoi(), want = [];
  const IN = 8000, EV = 9000, NE = 7996;
  const expect = v => want.push([b.c.length - 1, String(v)]);
  const poll = (subs, n) => {
    b.zero(IN, 48 * subs.length); b.zero(EV, 64); b.w32(NE, 777);
    subs.forEach(([ud, tag, id, t, fl], k) => { const o = IN + 48 * k; b.w64(o, ud); b.w32(o + 8, tag); b.w32(o + 16, id); if (tag === 0) { b.w64(o + 24, t); b.w32(o + 40, fl); } });
    b.call("poll_oneoff", IN, EV, n || subs.length, NE); expect(0); b.r32(NE);
  };
  for (const id of [0, 1, 2, 3]) {                                           // mốc tuyệt đối 1 ns: đã qua với mọi đồng hồ
    poll([[50 + id, 0, id, 1, 1]]); expect(1); b.r64(EV); expect(50 + id); b.r32(EV + 8); expect(0);
  }
  poll([[60, 0, 1, 1, 3]]); expect(1); b.r64(EV); expect(60);               // cờ 3: bit ABSTIME vẫn được nhận
  poll([[61, 1, 99], [62, 2, 1]]); expect(2);                               // fd sai rồi fd ghi được: hai sự kiện theo thứ tự đăng ký
  b.r64(EV); expect(61); b.r32(EV + 8); expect(8 + (1 << 16)); b.r64(EV + 32); expect(62); b.r32(EV + 40); expect(2 << 16);
  poll([[63, 1, 99]]); expect(1); b.r64(EV); expect(63); b.r32(EV + 8); expect(8 + (1 << 16));
  const [a, l] = b.str("a.txt");
  for (const f of [3, 12, 15]) { b.call("path_filestat_set_times", 3, 1, a, l, "1", "1", f); expect(28); }
  b.call("path_filestat_get", 3, 1, a, l, 800); expect(0);                  // fd 3 vẫn dùng được
  for (const fd of [0, 1, 2]) { b.call("sock_accept", fd, 0, 100); expect(28); }
  const res = duArm(b, w.elf);
  for (const [i, v] of want) assert.equal(res[i], v, `${i} ${b.c[i][0]}(${b.c[i][1].join(", ")})`);
});

test("WASI: proc_raise với tín hiệu làm chết tiến trình: ARM64 chết đúng tín hiệu đó như Node; tín hiệu Linux không có thì 52", { skip: skipLLVM || skipThat, timeout: 120000 }, () => {
  const w = wdu();
  const one = s => { const buf = Buffer.alloc(16); buf.writeBigUInt64LE(BigInt(w.funcs.find(f => f.name === "w_proc_raise").index), 0); buf.writeBigUInt64LE(BigInt(s), 8); return buf; };
  const f = path.join(TMP, "r" + nTmp++); fs.writeFileSync(f, w.elf, { mode: 0o755 });
  for (const [s, sig] of [[1, "SIGHUP"], [2, "SIGINT"], [6, "SIGABRT"], [9, "SIGKILL"], [15, "SIGTERM"], [30, "SIGSYS"]]) {
    const box = duBox(), q = spawnThat(f, [], { input: one(s), cwd: box }), e = G.run(w.elf, { stdin: one(s), cwd: box });
    const d = path.join(TMP, "n" + nTmp++); fs.mkdirSync(d); fs.writeFileSync(path.join(d, "m.wasm"), w.bytes);
    fs.writeFileSync(path.join(d, "c.json"), JSON.stringify({ preopens: {}, calls: [["w_proc_raise", [s]]] }));
    const n = cp.spawnSync(process.execPath, ["--no-warnings", "-e", DU_CHILD, path.join(d, "m.wasm"), path.join(d, "c.json"), path.join(d, "o.json")]);
    assert.equal(n.signal, sig, `Node, tín hiệu WASI ${s}`); assert.equal(q.signal, sig, `${THAT}, tín hiệu WASI ${s}`); assert.equal(e.signal, sig, `bộ giả lập, tín hiệu WASI ${s}`);
  }
  const b = new DuGoi(); for (const s of [26, 27, 28, 29]) b.call("proc_raise", s);
  assert.deepEqual(duArm(b, w.elf), ["52", "52", "52", "52"]);
});

test("cố ý làm hỏng phần WASI mới (7 kiểu lỗi): lần nào bài so 3 bên cũng phát hiện", { skip: skipLLVM, timeout: 900000 }, () => {
  const w = wdu(), b = duCalls();
  const detect = asm => { try { return duCompare(b, duRun(w, b.c, link(asm))).bad.length > 0; } catch { return true; } };
  const errmap = (s, i, v) => s.replace(/(__errmap:\n\s+\.byte )([\d, ]+)/, (m, h, list) => { const a = list.split(", "); a[i] = String(v); return h + a.join(", "); });
  const muts = [
    ["liên kết tuyệt đối không bị chặn", s => s.replace(/(ldrb w17, \[x2\]\n\s+cmp w17, #47\n\s+)b\.eq __wf76/, "$1nop")],
    ['đường chuẩn hoá thành ".." không bị chặn', s => s.replace(/(cmp x0, #2\n\s+)b\.eq __wf76/, "$1nop")],
    ["bảng errno: ENOTEMPTY thành io", s => errmap(s, 39, 29)],
    ["poll_oneoff ghi loại sự kiện 0", s => s.replace(/strb w13, \[x15, #10\]/, "strb wzr, [x15, #10]")],
    ["fd_allocate không nới tệp", s => s.replace(/cmp x12, x1\n(\s+)b\.hs (\.Lw\d+_ok)/, "cmp x12, x1\n$1b $2")],
    ["fd_readdir lệch cookie một mục", s => s.replace(/cmp x10, x11\n(\s+)b\.ls (\.Lw\d+_ent)/, "cmp x10, x11\n$1b.lo $2")],
    ["path_filestat_set_times bỏ bước stat (Linux không báo lỗi đường khi cả hai mốc OMIT)", s => s.replace(/mov x3, #0x100\n(\s+)mov x8, #79\n\s+svc #0\n\s+cmn x0, #4095\n\s+b\.hs __werr\n(?=(?:.*\n){0,12}?\s+mov x8, #88)/, "mov x3, #0x100\n$1nop\n")],
  ];
  assert.ok(!detect(w.asm), "bản chưa làm hỏng cũng bị coi là sai (phép đối chứng hỏng)");
  for (const [name, f] of muts) {
    const asm = f(w.asm);
    assert.notEqual(asm, w.asm, `${name}: không tìm thấy chỗ để làm hỏng`);
    assert.ok(detect(asm), `${name}: bài so không phát hiện`);
  }
});

// ---------------- 3f. SIMD (v128) dịch ra NEON ----------------
// Mỗi lệnh SIMD có một hàm bọc như tests/simd.test.js: vectơ vào đặt ở byte 0/16/32, vectơ ra ghi ở byte 48.
// Số thực vô hướng vào/ra đi qua bit (reinterpret, ghi bộ nhớ) để so được từng bit. Mỗi lần thử là một dãy lệnh
// gọi: w64 ghi đầu vào, gọi hàm bọc, r64 đọc 16 byte kết quả; cả dãy chạy trên ARM64 (bộ giả lập + qemu) và Node.
// Phần 1: 184 lệnh làn số nguyên, logic, bộ nhớ, làn (so từng bit). Phần 2: 52 lệnh làn số thực (phép tính, so sánh,
// đổi kiểu), so từng bit trừ làn NaN: Node ra NaN thì ARM64 cũng phải ra NaN theo luật NaN của WebAssembly.
const BM = require("../src/bang-ma.js");
const SIMDOPS = BM.OPS.filter(o => o.code === 253);
const FLOAT_LANE = r => /f32|f64/.test(r) && !/splat|extract_lane|replace_lane/.test(r);   // phần 2
const VTC = { i32: 127, i64: 126, f32: 125, f64: 124, v128: 123 };
const VSHIFTS = [0, 1, 7, 8, 9, 15, 16, 17, 31, 32, 33, 63, 64, 65, -1, -8, -65, 2147483647, -2147483648];
const VEDGE = {
  8: [0n, 1n, -1n, 127n, -128n, 126n, -127n, 2n, 0x55n, -0x56n, 64n, -64n],
  16: [0n, 1n, -1n, 32767n, -32768n, 32766n, -32767n, 255n, 256n, -256n, 0x5555n, 16384n, -16384n],
  32: [0n, 1n, -1n, 2147483647n, -2147483648n, 65535n, 65536n, -65536n, 0x55555555n, 1073741824n, -1073741824n, 32767n, -32768n],
  64: [0n, 1n, -1n, (1n << 63n) - 1n, -(1n << 63n), 1n << 32n, -(1n << 32n), 0xffffffffn, 0x80000000n, 2147483647n, -2147483648n],
};
const VW = { i8x16: 8, i16x8: 16, i32x4: 32, i64x2: 64, f32x4: 32, f64x2: 64 };
// 16 byte -> [lo, hi] (2 số 64 bit không dấu)
function vecPair(r, shape) {
  const b = Buffer.alloc(16);
  if (!shape || r() % 4 === 0) { for (let i = 0; i < 16; i++) b[i] = r() & 255; }
  else {
    const w = VW[shape], n = 128 / w;
    for (let i = 0; i < n; i++) {
      let x = r() % 4 ? pick(r, VEDGE[w]) : BigInt(r()) << 32n | BigInt(r());
      x = BigInt.asUintN(w, x);
      for (let k = 0; k < w / 8; k++) b[i * w / 8 + k] = Number((x >> BigInt(8 * k)) & 255n);
    }
  }
  return [b.readBigUInt64LE(0), b.readBigUInt64LE(8)];
}
function vecSrc(want = op => !FLOAT_LANE(op.ref)) {
  const lines = ["@0:5 1", "@0:7 2 0 m",
    "@0:1 w64 127 126", "@32 0 @32 1 @55 3 0", "@11",                 // w64(địa chỉ, giá trị)
    "@0:1 r64 127 : 126", "@32 0 @41 3 0", "@11"];                    // r64(địa chỉ)
  const fns = [];
  const add = (name, params, results, body) => lines.push(`@0:1 ${name} ${params.map(t => VTC[t]).join(" ")} : ${results.map(t => VTC[t]).join(" ")}`, body, "@11");
  function lanewise(op, name, imm) {
    const res = op.push[0], viaMem = res === "v128" || res === "f32" || res === "f64";
    let vi = 0, pi = 0, body = viaMem ? "@65 48 " : "";
    const params = [];
    for (const t of op.pop) {
      if (t === "v128") body += `@65 ${16 * vi++} @253:0 `;
      else if (t === "f32") { body += `@32 ${pi++} @190 `; params.push("i32"); }
      else if (t === "f64") { body += `@32 ${pi++} @191 `; params.push("i64"); }
      else { body += `@32 ${pi++} `; params.push(t); }
    }
    body += op.at + (imm !== undefined ? " " + imm : "") + (res === "v128" ? " @253:11" : res === "f32" ? " @56 2 0" : res === "f64" ? " @57 3 0" : "");
    add(name, params, viaMem ? [] : [res], body);
    return params;
  }
  const sh = [[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], [16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31],
    [31, 0, 16, 15, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 30], [0, 16, 1, 17, 2, 18, 3, 19, 4, 20, 5, 21, 6, 22, 7, 23],
    [3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3], [5, 29, 12, 18, 0, 31, 7, 23, 16, 2, 27, 9, 14, 20, 1, 30]];
  const consts = [Array(16).fill(0), Array(16).fill(255), [0, 1, 127, 128, 255, 255, 128, 7, 8, 9, 10, 11, 12, 13, 14, 15], [222, 173, 190, 239, 1, 2, 3, 4, 250, 251, 252, 253, 0, 128, 64, 32]];
  for (const op of SIMDOPS) {
    if (!want(op)) continue;
    const id = `s${op.sub}`;
    const shape = (op.ref.match(/(i8x16|i16x8|i32x4|i64x2|f32x4|f64x2)/g) || []).pop() || null;   // dạng đầu vào (chữ cuối)
    if (!op.imm) fns.push({ name: id, op, kind: "lane", shape, params: lanewise(op, id) });
    else if (op.imm === "ln") for (let L = 0; L < op.lanes; L++) fns.push({ name: `${id}_${L}`, op, kind: "lane", shape, params: lanewise(op, `${id}_${L}`, String(L)) });
    else if (op.imm === "shf") sh.forEach((ix, k) => fns.push({ name: `${id}_${k}`, op, kind: "lane", shape, params: lanewise(op, `${id}_${k}`, ix.join(" ")) }));
    else if (op.imm === "v16") consts.forEach((bs, k) => { add(`${id}_${k}`, [], [], `@65 48 ${op.at} ${bs.join(" ")} @253:11`); fns.push({ name: `${id}_${k}`, op, kind: "lane", params: [] }); });
    else if (op.imm === "mem") for (const off of [0, 7]) {
      const name = `${id}_${off}`;
      if (op.push.length) add(name, ["i32"], [], `@65 48 @32 0 ${op.at} ${op.align} ${off} @253:11`);
      else add(name, ["i32"], [], `@32 0 @65 0 @253:0 ${op.at} 0 ${off}`);
      fns.push({ name, op, kind: "mem", off, store: !op.push.length });
    }
    else if (op.imm === "ml") for (let L = 0; L < op.lanes; L++) {
      const name = `${id}_${L}`, off = L % 2 ? 9 : 0;
      if (op.push.length) add(name, ["i32"], [], `@65 48 @32 0 @65 0 @253:0 ${op.at} ${op.align} ${off} ${L} @253:11`);
      else add(name, ["i32"], [], `@32 0 @65 0 @253:0 ${op.at} ${op.align} ${off} ${L}`);
      fns.push({ name, op, kind: "mem", off, store: !op.push.length });
    }
  }
  return { src: lines.join("\n") + "\n", fns };
}
const VEC = vecSrc();
function scalarArg(r, t, op) {
  if (/\.sh[lr]/.test(op.ref)) return BigInt.asUintN(32, BigInt(pick(r, [...VSHIFTS, r()])));
  if (t === "i64") return BigInt.asUintN(64, r() % 3 ? pick(r, VEDGE[64]) : BigInt(r()) << 32n | BigInt(r()));
  if (t === "i32" && /^f32/.test(op.ref)) return BigInt(r() % 4 ? pick(r, [0, 0x80000000, 0x7f800000, 0xff800000, 0x7fc00001, 0x7fa00000, 0x3f800000, 1]) : r());
  return BigInt.asUintN(32, r() % 3 ? pick(r, [...VEDGE[8], ...VEDGE[16], ...VEDGE[32]]) : BigInt(r()));
}
const R48 = [["r64", [48]], ["r64", [56]]];
function vecCalls(seed, trials) {
  const r = rng(seed), calls = [];
  for (const f of VEC.fns) {
    for (let t = 0; t < (f.kind === "mem" ? Math.max(4, trials >> 2) : trials); t++) {
      if (f.kind === "mem") {
        const addr = 1024 + r() % 32;
        for (let k = 0; k < 8; k++) calls.push(["w64", [1024 + 8 * k, vecPair(r, null)[0]]]);
        vecPair(r, null).forEach((x, k) => calls.push(["w64", [8 * k, x]]));
        calls.push(["w64", [48, 0xeeeeeeeeeeeeeeeen]], ["w64", [56, 0xeeeeeeeeeeeeeeeen]]);
        calls.push([f.name, [addr]]);
        if (f.store) for (let k = 0; k < 8; k++) calls.push(["r64", [1024 + 8 * k]]);
        else calls.push(...R48);
        continue;
      }
      const src = f.shape && !/swizzle|shuffle/.test(f.op.ref) ? f.shape : null;
      const vs = [0, 1, 2].map(() => vecPair(r, r() % 5 ? src : pick(r, [null, "i8x16", "i16x8", "i32x4", "i64x2"])));
      // một phần lần thử: b = a, hoặc b chỉ khác a ở bit dấu của mỗi làn (bắt lỗi so bằng, lấy nhỏ/lớn, bão hoà)
      if (r() % 4 === 0) vs[1] = r() & 1 ? vs[0].slice() : vs[0].map(x => x ^ 0x8080808080808080n);
      // nửa vectơ bằng 0 (hay toàn bit 1): bắt lỗi chỉ xét 8 byte thấp hoặc cao (any_true, all_true, bitmask)
      if (r() % 6 === 0) vs[0][r() & 1] = r() & 1 ? 0n : 0xffffffffffffffffn;
      if (t === 0) vs[0] = [0n, 0x0000008000000000n]; else if (t === 1) vs[0] = [0x0000000000800000n, 0n];   // ca cố định
      if (/swizzle/.test(f.op.ref) && r() & 1) vs[1] = [0, 1].map(() => Buffer.from(Array.from({ length: 8 }, () => pick(r, [0, 1, 15, 16, 17, 31, 127, 128, 255, r() % 16]))).readBigUInt64LE(0));
      vs.forEach(([lo, hi], k) => calls.push(["w64", [32 * k / 2, lo]], ["w64", [32 * k / 2 + 8, hi]]));
      calls.push([f.name, f.params.map(t => scalarArg(r, t, f.op))]);
      if (!f.op.push.length || f.op.push[0] !== "i32" && f.op.push[0] !== "i64") calls.push(...R48);
    }
  }
  return calls;
}
// địa chỉ sát mép bộ nhớ 1 trang: ea + cỡ = 65536 thì được, lố 1 byte thì bẫy; địa chỉ quay vòng 32 bit cũng bẫy
function vecEdgeCalls() {
  const calls = [];
  for (const f of VEC.fns.filter(f => f.kind === "mem"))
    for (const s of [0, 1, 2, 3, 4, 5, 7, 8, 9, 15, 16, 17]) calls.push([f.name, [65536 - f.off - s]]);
  for (const f of VEC.fns.filter(f => f.kind === "mem")) for (const a of [0xffffffff, 0xfffffff9, 0x80000000, 65536]) calls.push([f.name, [a]]);
  return calls;
}
const VCTL = () => fs.readFileSync(path.join(__dirname, "arm64", "vecto-khac.lenh"), "utf8");

test("SIMD: 184 lệnh làn số nguyên, logic, nạp/ghi, làn, shuffle, hằng: ARM64 (NEON) khớp Node từng bit, mọi chỉ số làn", { skip: skipLLVM, timeout: 900000 }, (t) => {
  const b = build(VEC.src);
  assert.ok(b.wide, "mô-đun có v128 phải dùng ô 16 byte");
  const covered = new Set(VEC.fns.map(f => f.op.sub));
  assert.equal(covered.size, 184);
  assert.equal(SIMDOPS.filter(o => FLOAT_LANE(o.ref)).length, 52);
  let n = 0;
  for (const seed of [11, 23, 37]) {
    const r = compare(b, vecCalls(seed * 7919, 12));
    assert.deepEqual(r.bad.slice(0, 5), []); n += r.n;
  }
  const e = compare(b, vecEdgeCalls());
  assert.deepEqual(e.bad.slice(0, 5), []);
  const traps = e.arm.filter(x => x.trap).length;
  assert.ok(traps > 100 && traps < e.n, `số bẫy ${traps}/${e.n}`);
  t.diagnostic(`${n} lệnh gọi thường + ${e.n} lệnh gọi sát mép (${traps} bẫy oob)`);
});

test("SIMD: đủ 236 lệnh đều dịch được khi đứng riêng; khung quá 16 KiB thì từ chối", () => {
  assert.throws(() => A.compile(assemble("@0:1 f 127 : 127\n@0:2 " + "123 ".repeat(1100) + "\n@32 0\n@11").bytes), /khung hàm 0 quá lớn/);
  assert.equal(SIMDOPS.length, 236);
  for (const op of SIMDOPS.filter(o => !o.imm)) {                    // lệnh không có số đi kèm: một hàm chỉ có lệnh đó
    const p = op.pop.map(t => VTC[t]), body = op.pop.map((_, i) => `@32 ${i}`).join(" ") + " " + op.at;
    const r = A.compile(assemble(`@0:1 f ${p.join(" ")} : ${op.push.map(t => VTC[t]).join(" ")}\n${body}\n@11`).bytes);
    assert.ok(r.wide && r.asm.includes(`// ${op.ref}`), op.ref);
  }
});

// ---- phần 2: làn số thực ----
const VECF = vecSrc(op => FLOAT_LANE(op.ref));
const F32E = [...Q.F32, 0x4b800000n, 0xcb800000n, 0x4b800001n, 0x3f7ffffen, 0x00400000n, 0x80400000n, 0x7fffffffn, 0xffffffffn];
const F64E = [...Q.F64, 0x4330000000000000n, 0xc330000000000000n, 0x7fffffffffffffffn, 0xffffffffffffffffn, 0x3ff0000000000001n];
const I32E = [0n, 1n, -1n, 2147483647n, -2147483648n, 16777216n, 16777217n, 16777219n, -16777217n, 0x7fffffc0n, 0x7fffffbfn, 0xffffff80n, 0xffffff7fn, 0x80000080n, 0x80000081n, 33554435n];
const F_NAN_OK = /\.(add|sub|mul|div|min|max|sqrt|ceil|floor|trunc|nearest|demote_f64x2_zero|promote_low_f32x4)$/;   // kết quả NaN được khác bit
// một vectơ theo dạng đầu vào: làn số thực lấy từ mẫu biên (NaN có tải, ±0, vô cực, dưới chuẩn, biên đổi kiểu) hay ngẫu nhiên
function vecPairF(r, shape) {
  const w = shape === "f64x2" ? 64 : 32, n = 128 / w, ls = [];
  for (let i = 0; i < n; i++) {
    let x;
    if (shape === "f32x4") x = r() % 5 ? pick(r, F32E) : BigInt(r());
    else if (shape === "f64x2") x = r() % 5 ? pick(r, F64E) : BigInt(r()) << 32n | BigInt(r());
    else x = r() % 4 ? pick(r, I32E) : BigInt(r());
    ls.push(BigInt.asUintN(w, x));
  }
  return w === 64 ? ls : [ls[0] | ls[1] << 32n, ls[2] | ls[3] << 32n];
}
const lanesOf = ([lo, hi], w) => w === 64 ? [lo, hi] : [lo & 0xffffffffn, lo >> 32n, hi & 0xffffffffn, hi >> 32n];
const fNaN = (v, w) => w === 32 ? isNaNb(v, 125) : isNaNb(v, 124);
// một lần thử: ghi hai vectơ vào, gọi hàm bọc, đọc 16 byte ra
function fTrial(f, a, b, calls, meta) {
  [a, b, [0n, 0n]].forEach(([lo, hi], k) => calls.push(["w64", [16 * k, lo]], ["w64", [16 * k + 8, hi]]));
  calls.push([f.name, []]);
  meta.push({ f, a, b, at: calls.length });
  calls.push(...R48);
}
function vecCallsF(seed, trials) {
  const r = rng(seed), calls = [], meta = [];
  for (const f of VECF.fns) {
    const shape = f.shape;
    for (let t = 0; t < trials; t++) {
      const a = vecPairF(r, shape); let b = vecPairF(r, shape);
      const sgn = shape === "f64x2" ? 1n << 63n : 0x80000000n | 0x80000000n << 32n;
      const k = r() % 6;
      if (k === 0) b = a.slice(); else if (k === 1) b = a.map(x => x ^ sgn);   // bằng nhau, hay chỉ khác dấu (±0, NaN đổi dấu)
      fTrial(f, a, b, calls, meta);
    }
  }
  return { calls, meta };
}
// quét có hệ thống: mọi cặp mẫu biên gặp nhau ở một làn (lệnh hai ngôi), mọi mẫu ở mọi làn (lệnh một ngôi)
function vecGridF() {
  const calls = [], meta = [];
  for (const f of VECF.fns) {
    const shape = f.shape, w = shape === "f64x2" ? 64 : 32, n = 128 / w, E = shape === "f32x4" ? F32E : shape === "f64x2" ? F64E : I32E;
    const pack = ls => w === 64 ? ls : [ls[0] | ls[1] << 32n, ls[2] | ls[3] << 32n];
    const m = (1n << BigInt(w)) - 1n;
    if (f.op.pop.length === 2) {
      const pairs = []; for (const x of E) for (const y of E) pairs.push([x & m, y & m]);
      for (let i = 0; i < pairs.length; i += n) {
        const ch = Array.from({ length: n }, (_, j) => pairs[(i + j) % pairs.length]);
        fTrial(f, pack(ch.map(p => p[0])), pack(ch.map(p => p[1])), calls, meta);
      }
    } else for (let i = 0; i < E.length; i++) fTrial(f, pack(Array.from({ length: n }, (_, j) => E[(i + j * 7) % E.length] & m)), [0n, 0n], calls, meta);
  }
  return { calls, meta };
}
// so: kết quả 16 byte theo làn; làn Node ra NaN (với lệnh tính toán) thì ARM64 phải ra NaN, NaN chuẩn nếu mọi NaN vào đều
// chuẩn, và luôn có bit yên; còn lại phải giống từng bit
function compareF(b, { calls, meta }) {
  const A_ = runArm(b, calls), N_ = runNode(b, calls), bad = [], st = { nan: 0, lanes: 0 };
  for (const { f, a, b: bv, at } of meta) {
    const ref = f.op.ref, av = [A_[at].vals[0], A_[at + 1].vals[0]], nv = [N_[at].vals[0], N_[at + 1].vals[0]];
    if (A_[at].trap || N_[at].trap) { bad.push(`${ref}: bẫy lạ`); continue; }
    const ow = /^f64x2/.test(ref) ? 64 : 32, iw = f.shape === "f64x2" ? 64 : 32, tag = `${ref}(${[...a, ...bv].map(x => x.toString(16)).join(",")})`;
    const al = lanesOf(av, ow), nl = lanesOf(nv, ow), ia = lanesOf(a, iw), ib = lanesOf(bv, iw);
    const tol = F_NAN_OK.test(ref) && /^f/.test(ref);
    for (let k = 0; k < al.length; k++) {
      st.lanes++;
      const hasIn = /demote/.test(ref) ? k < 2 : true;
      if (tol && hasIn && fNaN(nl[k], ow)) {
        st.nan++;
        const QU = ow === 64 ? 1n << 51n : 1n << 22n, FR = ow === 64 ? (1n << 52n) - 1n : (1n << 23n) - 1n;
        const IQ = iw === 64 ? 1n << 51n : 1n << 22n, IF = iw === 64 ? (1n << 52n) - 1n : (1n << 23n) - 1n;
        const ins = (f.op.pop.length === 2 ? [ia[k], ib[k]] : [ia[k]]).filter(x => fNaN(x, iw));
        if (!fNaN(al[k], ow)) { bad.push(`${tag} làn ${k}: Node ra NaN, ARM64 0x${al[k].toString(16)}`); continue; }
        if (ins.every(x => (x & IF) === IQ) && (al[k] & FR) !== QU) bad.push(`${tag} làn ${k}: NaN ra phải chuẩn, ARM64 0x${al[k].toString(16)}`);
        if (!(al[k] & QU)) bad.push(`${tag} làn ${k}: NaN thiếu bit yên`);
        continue;
      }
      if (al[k] !== nl[k]) bad.push(`${tag} làn ${k}: ARM64 0x${al[k].toString(16)}, Node 0x${nl[k].toString(16)}`);
    }
  }
  return { bad, n: calls.length, trials: meta.length, st };
}

test("SIMD: 52 lệnh làn số thực (tính, so sánh, min/max/pmin/pmax, làm tròn, đổi kiểu): ARM64 (NEON) khớp Node, NaN theo luật WebAssembly", { skip: skipLLVM, timeout: 900000 }, (t) => {
  const b = build(VECF.src);
  assert.ok(b.wide);
  assert.equal(new Set(VECF.fns.map(f => f.op.sub)).size, 52);
  assert.equal(new Set([...VEC.fns, ...VECF.fns].map(f => f.op.sub)).size, 236);
  const g = compareF(b, vecGridF());
  assert.deepEqual(g.bad.slice(0, 5), []);
  let n = 0, nan = g.st.nan;
  for (const seed of [5, 17, 29]) {
    const r = compareF(b, vecCallsF(seed * 104729, 40));
    assert.deepEqual(r.bad.slice(0, 5), []); n += r.n; nan += r.st.nan;
  }
  assert.ok(nan > 1000, `quá ít làn NaN: ${nan}`);
  t.diagnostic(`${g.n} lệnh gọi quét mẫu biên (${g.trials} lần thử) + ${n} lệnh gọi ngẫu nhiên, ${nan} làn ra NaN`);
});

test("SIMD: v128 qua tham số, kết quả, biến cục bộ/toàn cục, select, khối, br/br_if/br_table, vòng lặp, gọi trực tiếp/gián tiếp, nhiều kết quả, khung lớn", { skip: skipLLVM, timeout: 300000 }, (t) => {
  const b = build(VCTL());
  assert.ok(b.wide);
  const r = rng(4242), V = () => BigInt(r()) << 32n | BigInt(r()), calls = [];
  const names = b.funcs.filter(f => f.name && f.name !== "w64" && f.name !== "r64" && !f.import).map(f => f.name);
  for (let k = 0; k < 400; k++) {
    for (let a = 0; a < 64; a += 8) calls.push(["w64", [a, V()]]);
    const name = pick(r, names), f = b.funcs.find(x => x.name === name);
    calls.push([name, f.params.map(() => BigInt(pick(r, [0, 1, 2, 3, 4, 5, 7, 0xffffffff, r()])))]);
    for (let a = 48; a < 128; a += 8) calls.push(["r64", [a]]);
  }
  const c = compare(b, calls);
  assert.deepEqual(c.bad.slice(0, 5), []);
  const k = {}; c.arm.forEach(x => { if (x.trap) k[x.trap] = (k[x.trap] || 0) + 1; });
  assert.ok(k.stack > 0 && (k.table || 0) + (k.null || 0) + (k.sig || 0) > 0, JSON.stringify(k));
  t.diagnostic(`${c.n} lệnh gọi, ${names.length} hàm, bẫy ${JSON.stringify(k)}`);
});

test("SIMD: bài mẫu vi-du/tong-vecto.lenh chạy trên ARM64 như Node", { skip: skipLLVM }, () => {
  const b = build(fs.readFileSync(path.join(ROOT, "vi-du", "tong-vecto.lenh"), "utf8"));
  const calls = [];
  for (let i = 0; i < 37; i++) calls.push(["ghi", [i, i * 7 - 50]]);
  for (const n of [0, 1, 3, 4, 5, 8, 10, 11, 36, 37]) calls.push(["tong", [n]]);
  const c = compare(b, calls);
  assert.deepEqual(c.bad, []);
  assert.equal(c.arm[c.arm.length - 1].vals[0], BigInt(37 * 36 / 2 * 7 - 37 * 50 >>> 0));
});

test("SIMD: mô-đun WASI có v128 vẫn gọi đúng hàm WASI (tham số ô 16 byte đổi về 8 byte)", { skip: skipLLVM }, () => {
  const src = [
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
  const bytes = assemble(src).bytes, rr = A.compile(bytes);
  assert.ok(rr.wide);
  const r = runElf(link(rr.asm));
  assert.equal(r.code, 0);
  assert.equal(Buffer.from(r.stdout).toString(), "Hi!\nB\n");
  const n = nodeWasi(bytes, {}, Buffer.alloc(0));
  assert.equal(n.stdout.toString(), "Hi!\nB\n");
});

test("cố ý làm hỏng phần SIMD (16 kiểu lỗi): lần nào bài so với Node cũng phát hiện", { skip: skipLLVM, timeout: 900000 }, () => {
  const b = build(VEC.src), calls = vecCalls(99991, 4).concat(vecEdgeCalls());
  const cb = build(VCTL()), r = rng(5), V = () => BigInt(r()) << 32n | BigInt(r()), ccalls = [];
  for (let k = 0; k < 60; k++) {
    for (let a = 0; a < 64; a += 8) ccalls.push(["w64", [a, V()]]);
    for (const f of cb.funcs.filter(f => f.name && !f.import && f.name !== "w64" && f.name !== "r64")) {
      ccalls.push([f.name, f.params.map(() => BigInt(r() % 6))]);
      for (let a = 48; a < 128; a += 8) ccalls.push(["r64", [a]]);
    }
  }
  const muts = [
    ["so lớn hơn có dấu thành không dấu", s => s.replace(/cmgt v0\.(16b|8h|4s|2d), v0/g, "cmhi v0.$1, v0")],
    ["dịch phải có dấu thành không dấu", s => s.replace(/sshl v0/g, "ushl v0")],
    ["thu hẹp bão hoà thành cắt bớt", s => s.replace(/sqxtn v0/g, "xtn v0")],
    ["cộng bão hoà thành cộng thường", s => s.replace(/uqadd v0/g, "add v0")],
    ["bỏ kiểm biên khi nạp", s => s.replace(/b\.hi __trap_oob/g, "nop")],
    ["shuffle chỉ tra 16 byte của vectơ đầu", s => s.replace(/tbl v0\.16b, \{v1\.16b, v2\.16b\}/g, "tbl v0.16b, {v1.16b}")],
    ["any_true chỉ xét 8 byte thấp", s => s.replace(/umaxv b0, v0\.16b/g, "umaxv b0, v0.8b")],
  ];
  for (const [name, f] of muts) {
    const asm = f(b.asm);
    assert.notEqual(asm, b.asm, `${name}: không tìm thấy chỗ để làm hỏng`);
    let found; try { found = compare({ ...b, elf: link(asm) }, calls).bad.length > 0; } catch { found = true; }
    assert.ok(found, `${name}: bài so không phát hiện`);
  }
  // hai lỗi ở đường đi của ô 16 byte, thử trên bài điều khiển
  const ctl = [
    ["kết quả v128 khi về chỉ chép 8 byte", s => s.replace(/str q9, \[x11, #/g, "str d9, [x11, #")],
    ["global.get v128 chỉ chép 8 byte", s => s.replace(/ldr q9, \[x26, #/g, "ldr d9, [x26, #")],
  ];
  for (const [name, f] of ctl) {
    const asm = f(cb.asm);
    assert.notEqual(asm, cb.asm, `${name}: không tìm thấy chỗ để làm hỏng`);
    let found; try { found = compare({ ...cb, elf: link(asm) }, ccalls).bad.length > 0; } catch { found = true; }
    assert.ok(found, `${name}: bài so không phát hiện`);
  }
  // làn số thực: lệnh thay thế đều là lệnh bộ giả lập có, nên phát hiện là do kết quả sai chứ không do bộ giả lập dừng
  const fb = build(VECF.src), fcalls = vecCallsF(31337, 6);
  const fm = [
    ["lt không đổi chỗ hai nguồn", s => s.replace(/fcmgt v0\.4s, v1\.4s, v0\.4s/g, "fcmgt v0.4s, v0.4s, v1.4s")],
    ["ge thành gt", s => s.replace(/fcmge v0\.2d/g, "fcmgt v0.2d")],
    ["pmin chọn ngược", s => s.replace(/bsl v2\.16b, v1\.16b, v0\.16b/g, "bsl v2.16b, v0.16b, v1.16b")],
    ["trunc_sat không dấu thành có dấu", s => s.replace(/fcvtzu v0\.4s/g, "fcvtzs v0.4s")],
    ["nearest thành floor", s => s.replace(/frintn v0\.2d/g, "frintm v0.2d")],
    ["trunc_sat_zero thu hẹp không bão hoà", s => s.replace(/sqxtn v0\.2s, v0\.2d/g, "xtn v0.2s, v0.2d")],
    ["convert không dấu thành có dấu", s => s.replace(/ucvtf v0\.4s/g, "scvtf v0.4s")],
  ];
  for (const [name, f] of fm) {
    const asm = f(fb.asm);
    assert.notEqual(asm, fb.asm, `${name}: không tìm thấy chỗ để làm hỏng`);
    assert.ok(compareF({ ...fb, elf: link(asm) }, fcalls).bad.length > 0, `${name}: bài so không phát hiện`);
  }
});

test("qemu-aarch64 hoặc chip ARM64 thật: mọi tệp ELF ở trên cũng chạy ở đó và ra giống hệt bộ giả lập", { skip: skipThat }, (t) => {
  t.diagnostic(`số lần chạy trên ${THAT}: ${nQemu}`);
  assert.ok(nQemu > 100, `mới chạy ${nQemu} lần trên ${THAT}`);
});
