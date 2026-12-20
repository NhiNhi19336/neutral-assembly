// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Bài thử thư viện lib/*.lenh / tests for the libraries in lib/.
// Mỗi hàm được gọi qua một hàm bọc xuất ra ngoài, chạy trên Node và so với cách tính viết riêng bằng JavaScript;
// rồi cùng các lệnh gọi đó chạy trên ARM64 (bộ giả lập, và qemu nếu máy có) và phải ra giống hệt Node.
// Each function is called through an exported wrapper, run on Node and checked against an independent JavaScript
// reference; the same calls then run on ARM64 (emulator, plus qemu if present) and must match Node exactly.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const cp = require("child_process");
const { assemble } = require("../src/ghep.js");
const { join } = require("../src/noi.js");
const A = require("../src/arm64.js");
const G = require("../tools/gia-lap-arm64.js");
const X = require("../src/x64.js");
const HD = require("../tools/hop-dong.js");

const ROOT = path.join(__dirname, "..");
const LIB = f => fs.readFileSync(path.join(ROOT, "lib", f), "utf8");
const has = c => { try { cp.execFileSync(c, ["--version"], { stdio: "ignore" }); return true; } catch { return false; } };
const LLVM = has("clang") && has("ld.lld");
const QEMU = ["qemu-aarch64-static", "qemu-aarch64"].find(has) || null;
// Trên máy Linux ARM64 thật, tệp ELF chạy thẳng trên chip và được so với bộ giả lập; ATX_CHI_CHIP=1 bỏ bộ giả lập (nhanh, cho CI).
// On a real Linux ARM64 machine the ELF also runs on the chip and is compared with the emulator; ATX_CHI_CHIP=1 skips the emulator (fast, for CI).
const CHIP = process.platform === "linux" && process.arch === "arm64";
const CHIP_ONLY = CHIP && process.env.ATX_CHI_CHIP === "1";
const X64_RUN = process.platform === "linux" && process.arch === "x64";
const X64_SKIP = !LLVM ? "thiếu clang hoặc ld.lld / needs clang and ld.lld" : X64_RUN ? false : "cần Linux x86-64 / needs Linux x86-64";
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "atx-lib-"));
let nTmp = 0;

// ---- dựng mô-đun thử / build a test module ----
// Chữ ký các hàm thư viện đọc thẳng từ dòng "@0:1 -tên kiểu... : kiểu..." / signatures read from the library text.
function sigs(text) {
  const out = new Map();
  for (const l of text.split("\n")) {
    const m = /^@0:1\s+-(\S+)\s+([^#]*)/.exec(l);
    if (!m) continue;
    const [p, r] = m[2].split(":").map(s => s.trim().split(/\s+/).filter(Boolean).map(Number));
    out.set(m[1], { params: p, results: r || [] });
  }
  return out;
}
// Hàm bọc "t_tên" gọi thẳng hàm thư viện / wrapper "t_name" calls the library function.
function wrappers(sig, names, extra = "") {
  return extra + names.map(n => {
    const s = sig.get(n);
    return `@0:1 t_${n} ${s.params.join(" ")} : ${s.results.join(" ")}\n${s.params.map((_, i) => `@32 ${i}`).join(" ")} @16 ${n}\n@11\n`;
  }).join("");
}
function build(libs, names, extra) {
  const sig = new Map(); libs.forEach(f => sigs(LIB(f)).forEach((v, k) => sig.set(k, v)));
  const j = join({ name: "thu", text: wrappers(sig, names, extra) }, libs.map(f => ({ name: f, text: LIB(f) })));
  const bytes = assemble(j.text).bytes;
  assert.ok(WebAssembly.validate(bytes), "mô-đun không hợp lệ / invalid module");
  return { bytes, sig };
}

// ---- chạy trên Node / run on Node ----
const toArg = (v, t) => t === 126 ? BigInt.asIntN(64, BigInt(v)) : Number(BigInt.asIntN(32, BigInt(v)));
const bits = (v, t) => t === 126 ? BigInt.asUintN(64, BigInt(v)) : BigInt.asUintN(32, BigInt(v));
function trapKind(e) {
  const s = e && e.message || "";
  if (/by zero/i.test(s)) return "div0";
  if (/overflow|unrepresentable/i.test(s)) return "overflow";
  if (/out of bounds/i.test(s)) return "oob";
  if (/unreachable/i.test(s)) return "unreachable";
  throw e;
}
function runNode(b, calls) {
  let ex = null;
  return calls.map(([n, args]) => {
    if (!ex) ex = new WebAssembly.Instance(new WebAssembly.Module(b.bytes), {}).exports;
    const s = b.sig.get(n);
    try {
      const r = ex["t_" + n](...args.map((a, i) => toArg(a, s.params[i])));
      const arr = s.results.length === 1 ? [r] : (r || []);
      return arr.map((v, i) => bits(v, s.results[i]).toString()).join(",");
    } catch (e) { ex = null; return "trap " + trapKind(e); }
  });
}

// ---- chạy trên ARM64 / run on ARM64 ----
let ARM_CALLS = 0, QEMU_RUNS = 0;
function link(asm) {
  const d = path.join(TMP, String(nTmp++)); fs.mkdirSync(d);
  fs.writeFileSync(path.join(d, "p.s"), asm);
  cp.execFileSync("clang", ["--target=aarch64-linux-gnu", "-c", path.join(d, "p.s"), "-o", path.join(d, "p.o")]);
  cp.execFileSync("ld.lld", ["-static", "-e", "_start", path.join(d, "p.o"), "-o", path.join(d, "p")]);
  return fs.readFileSync(path.join(d, "p"));
}
// Chạy tệp ELF ARM64 thật: qua qemu, hoặc thẳng trên chip. / Run the ARM64 ELF for real: through qemu, or on the chip.
function runReal(elf, stdin, argv0) {
  const f = path.join(TMP, "q" + nTmp++); fs.writeFileSync(f, elf, { mode: 0o755 });
  const q = CHIP ? cp.spawnSync(f, [], { input: stdin, env: {}, argv0: argv0 || f, maxBuffer: 1 << 28 })
    : cp.spawnSync(QEMU, argv0 ? ["-0", argv0, f] : [f], { input: stdin, env: {}, maxBuffer: 1 << 28 });
  assert.ok((!q.error || q.error.code === "EPIPE") && !q.signal, `không chạy được / failed to run: ${q.error || q.signal}`);   // EPIPE: bẫy thoát trước khi đọc hết / a trap exits before reading all input
  QEMU_RUNS++;
  return { code: q.status, stdout: q.stdout, stderr: q.stderr };
}
function runElf(elf, stdin) {
  if (CHIP_ONLY) return runReal(elf, stdin);
  const r = G.run(elf, { stdin, maxSteps: 2e9 });
  if (QEMU || CHIP) {
    const q = runReal(elf, stdin);
    assert.equal(q.code, r.code); assert.equal(Buffer.compare(q.stdout, Buffer.from(r.stdout)), 0);
  }
  return r;
}
const KIND = { 102: "div0", 103: "overflow", 104: "oob", 101: "unreachable" };
function runArm(b, calls) {
  const c = A.compile(b.bytes, { mode: "goi" });
  const elf = link(c.asm), S = c.wide ? 16 : 8;
  const fn = n => c.funcs.find(f => f.name === "t_" + n);
  const out = [];
  const parts = calls.map(([n, args]) => {                   // dựng một lần / built once
    const buf = Buffer.alloc(8 + S * args.length);
    buf.writeBigUInt64LE(BigInt(fn(n).index), 0);
    args.forEach((a, k) => buf.writeBigUInt64LE(BigInt.asUintN(64, BigInt(a)), 8 + S * k));
    return buf;
  });
  const offs = [0]; parts.forEach(b => offs.push(offs[offs.length - 1] + b.length));
  const all = Buffer.concat(parts);
  let i = 0;
  while (i < calls.length) {
    const r = runElf(elf, all.subarray(offs[i])), start = i;
    const so = Buffer.from(r.stdout);
    let pos = 0;
    for (; i < calls.length; i++) {
      const s = b.sig.get(calls[i][0]);
      if (pos + 8 + S * s.results.length > so.length) break;
      pos += 8;
      const v = [];
      for (let k = 0; k < s.results.length; k++, pos += S) v.push(bits(so.readBigUInt64LE(pos), s.results[k]).toString());
      out.push(v.join(","));
    }
    ARM_CALLS += i - start;
    if (r.code === 0) { assert.equal(i, calls.length, "thoát sớm / exited early"); break; }
    assert.ok(KIND[r.code], `mã thoát lạ / odd exit ${r.code}`);
    out.push("trap " + KIND[r.code]); i++;
  }
  return out;
}

// ---- so / compare ----
// Hợp đồng hàm (dòng "#! pre/post/trap:" trong lib/*.lenh), kiểm trên mọi kết quả của Node.
// Function contracts ("#! pre/post/trap:" lines in lib/*.lenh), checked on every Node result.
const CONTRACTS = HD.loadAll(ROOT), CSTAT = new Map();
function contractBad(b, calls, node) {
  const bad = [];
  calls.forEach(([n, args], k) => {
    const c = CONTRACTS.get(n); if (!c || !c.src.length) return;
    const ps = b.sig.get(n).params, a = args.map((v, i) => bits(v, ps[i]));
    const res = node[k].startsWith("trap") ? "trap" : node[k].split(",").map(BigInt);
    const why = HD.check(c, a, res), st = CSTAT.get(n) || { held: 0, skipped: 0 };
    if (why === "skip") st.skipped++; else if (!why) st.held++; else bad.push(`${n}(${args.join(", ")}) -> ${node[k]}: ${why}`);
    CSTAT.set(n, st);
  });
  return bad;
}
function check(b, calls, ref) {
  const node = runNode(b, calls);
  const bad = [];
  calls.forEach(([n, args], k) => {
    const want = ref[n](...args.map(BigInt)), rs = b.sig.get(n).results;
    const w = typeof want === "string" ? want : Array.isArray(want) ? want.map((v, i) => bits(v, rs[i]).toString()).join(",") : bits(want, rs[0]).toString();
    if (node[k] !== w) bad.push(`${n}(${args.join(", ")}): Node ${node[k]}, JS ${w}`);
  });
  assert.deepEqual(bad.slice(0, 10), [], `${bad.length} sai / wrong`);
  const cbad = contractBad(b, calls, node);
  assert.deepEqual(cbad.slice(0, 10), [], `${cbad.length} lần trái hợp đồng / contract violations`);
  return node;
}
function checkArm(b, calls, node) {
  const arm = runArm(b, calls);
  const bad = [];
  calls.forEach(([n, args], k) => { if (arm[k] !== node[k]) bad.push(`${n}(${args.join(", ")}): ARM64 ${arm[k]}, Node ${node[k]}`); });
  assert.deepEqual(bad.slice(0, 10), [], `${bad.length} khác / differ`);
}
// ---- chạy trên x86-64 / run on x86-64 ---- cùng giao thức "goi" như ARM64 / the same "goi" protocol as ARM64
const X64_KIND = Object.fromEntries(Object.entries(X.TRAPS).map(([k, v]) => [100 + v, k]));
function runX64(b, calls) {
  const c = X.compile(b.bytes, { mode: "goi" }), elf = X.link(c.asm, "linux", fs.mkdtempSync(path.join(TMP, "x64-"))), S = c.wide ? 16 : 8;
  const fn = n => c.funcs.find(f => f.name === "t_" + n);
  const parts = calls.map(([n, args]) => {
    const buf = Buffer.alloc(8 + S * args.length); buf.writeBigUInt64LE(BigInt(fn(n).index), 0);
    args.forEach((a, k) => buf.writeBigUInt64LE(BigInt.asUintN(64, BigInt(a)), 8 + S * k)); return buf;
  });
  const offs = [0]; parts.forEach(p => offs.push(offs[offs.length - 1] + p.length));
  const all = Buffer.concat(parts), out = [];
  let i = 0;
  while (i < calls.length) {
    const q = cp.spawnSync(elf, [], { input: all.subarray(offs[i]), maxBuffer: 1 << 28 }), so = q.stdout;
    assert.ok((!q.error || q.error.code === "EPIPE") && !q.signal, `không chạy được / failed to run: ${q.error || q.signal}`);   // EPIPE: bẫy thoát trước khi đọc hết / a trap exits before reading all input
    let pos = 0;
    for (; i < calls.length; i++) {
      const s = b.sig.get(calls[i][0]);
      if (pos + 8 + S * s.results.length > so.length) break;
      pos += 8;
      const v = []; for (let k = 0; k < s.results.length; k++, pos += S) v.push(bits(so.readBigUInt64LE(pos), s.results[k]).toString());
      out.push(v.join(","));
    }
    if (q.status === 0) { assert.equal(i, calls.length, "thoát sớm / exited early"); break; }
    assert.ok(X64_KIND[q.status], `mã thoát lạ / odd exit ${q.status}`);
    out.push("trap " + X64_KIND[q.status]); i++;
  }
  return out;
}
function checkX64(b, calls, node, t) {
  const x = runX64(b, calls), bad = [];
  calls.forEach(([n, args], k) => { if (x[k] !== node[k]) bad.push(`${n}(${args.join(", ")}): x86-64 ${x[k]}, Node ${node[k]}`); });
  assert.deepEqual(bad.slice(0, 10), [], `${bad.length} khác / differ`);
  t.diagnostic(`x86-64: ${calls.length} lệnh gọi / calls`);
}

function rng(seed) { let x = seed >>> 0 || 1; return () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x; }; }
const V32 = [0, 1, 2, 3, 5, 7, 8, 31, 32, 255, 256, 0x7fff, 0x8000, 0xffff, 0x10000, 0x7fffffff, 0x80000000, 0x80000001, 0xfffffffe, 0xffffffff,
  0xfffffff9, 0xfffffffd, 0x12345678, 0xdeadbeef, 46340, 46341, 65535, 65536];
const V64 = [0n, 1n, 2n, 3n, 5n, 7n, 8n, 63n, 64n, 0xffffffffn, 0x100000000n, 0xfffffffe00000001n, 0xffffffff00000000n, 0x7fffffffffffffffn,
  0x8000000000000000n, 0x8000000000000001n, 0xfffffffffffffffen, 0xffffffffffffffffn, 0xfffffffffffffff9n, 0x123456789abcdef0n, 0xdeadbeefcafebaben];

// ================= lib/math.lenh =================
const s32 = x => BigInt.asIntN(32, x), u32 = x => BigInt.asUintN(32, x);
const s64 = x => BigInt.asIntN(64, x), u64 = x => BigInt.asUintN(64, x);
const min = (a, b) => a < b ? a : b, max = (a, b) => a > b ? a : b;
const sgn = x => x > 0n ? 1n : x < 0n ? -1n : 0n;
const gcd = (a, b) => { while (b) [a, b] = [b, a % b]; return a; };
const pow = (b, e, w) => { let r = 1n; b = BigInt.asUintN(w, b); for (let i = 0n; i < e; i++) r = BigInt.asUintN(w, r * b); return r; };
const powFast = (b, e, w) => { let r = 1n; b = BigInt.asUintN(w, b); while (e) { if (e & 1n) r = BigInt.asUintN(w, r * b); b = BigInt.asUintN(w, b * b); e >>= 1n; } return r; };
const isqrt = n => { if (n < 2n) return n; let x = n, y = (x + 1n) >> 1n; while (y < x) { x = y; y = (x + n / x) >> 1n; } return x; };
const floorDiv = (a, b, w) => {                                   // bẫy như máy / traps like the machine
  if (b === 0n) return "trap div0";
  if (b === -1n && a === -(1n << BigInt(w - 1))) return "trap overflow";
  const q = a / b; return (a % b !== 0n && (a < 0n) !== (b < 0n)) ? q - 1n : q;
};
const floorMod = (a, b) => { if (b === 0n) return "trap div0"; const r = a % b; return (r !== 0n && (r < 0n) !== (b < 0n)) ? r + b : r; };
const bswap = (x, n) => { let r = 0n; for (let i = 0; i < n; i++) r = (r << 8n) | ((x >> BigInt(8 * i)) & 0xffn); return r; };

const MATH = {
  i32_min: (a, b) => min(s32(a), s32(b)), i32_max: (a, b) => max(s32(a), s32(b)),
  u32_min: (a, b) => min(u32(a), u32(b)), u32_max: (a, b) => max(u32(a), u32(b)),
  i32_abs: a => s32(a) < 0n ? -s32(a) : s32(a), i32_sign: a => sgn(s32(a)),
  i32_clamp: (x, l, h) => min(max(s32(x), s32(l)), s32(h)), u32_clamp: (x, l, h) => min(max(u32(x), u32(l)), u32(h)),
  u32_gcd: (a, b) => gcd(u32(a), u32(b)), i32_pow: (b, e) => powFast(b, u32(e), 32),
  i32_div_floor: (a, b) => floorDiv(s32(a), s32(b), 32), i32_mod_floor: (a, b) => floorMod(s32(a), s32(b)),
  u32_align_up: (x, a) => u32(u32(x) + u32(a) - 1n) & u32(-u32(a)), u32_isqrt: a => isqrt(u32(a)), u32_bswap: a => bswap(u32(a), 4),
  i64_min: (a, b) => min(s64(a), s64(b)), i64_max: (a, b) => max(s64(a), s64(b)),
  u64_min: (a, b) => min(u64(a), u64(b)), u64_max: (a, b) => max(u64(a), u64(b)),
  i64_abs: a => s64(a) < 0n ? -s64(a) : s64(a), i64_sign: a => sgn(s64(a)),
  i64_clamp: (x, l, h) => min(max(s64(x), s64(l)), s64(h)), u64_clamp: (x, l, h) => min(max(u64(x), u64(l)), u64(h)),
  u64_gcd: (a, b) => gcd(u64(a), u64(b)), i64_pow: (b, e) => powFast(b, u64(e), 64),
  i64_div_floor: (a, b) => floorDiv(s64(a), s64(b), 64), i64_mod_floor: (a, b) => floorMod(s64(a), s64(b)),
  u64_align_up: (x, a) => u64(u64(x) + u64(a) - 1n) & u64(-u64(a)), u64_isqrt: a => isqrt(u64(a)), u64_bswap: a => bswap(u64(a), 8),
};

function mathCalls(seed = 20261215) {
  const r = rng(seed), calls = [];
  const r32 = () => r(), r64 = () => (BigInt(r()) << 32n) | BigInt(r());
  const sig = sigs(LIB("math.lenh"));
  for (const n of Object.keys(MATH)) {
    const s = sig.get(n), wide = s.params[0] === 126;
    const E = wide ? V64 : V32.map(BigInt), R = wide ? r64 : () => BigInt(r32());
    const pick = () => E[r() % E.length];
    if (s.params.length === 1) { for (const a of E) calls.push([n, [a]]); for (let i = 0; i < 300; i++) calls.push([n, [R()]]); }
    else if (s.params.length === 2) {
      const pow2 = /align_up/.test(n), expo = /pow/.test(n);
      for (const a of E) for (const b of E) calls.push([n, [a, pow2 ? 1n << (b % (wide ? 64n : 32n)) : expo ? b % 70n : b]]);
      for (let i = 0; i < 300; i++) { const b = R(); calls.push([n, [R(), pow2 ? 1n << (b % (wide ? 64n : 32n)) : expo ? b : b]]); }
    } else { for (let i = 0; i < 600; i++) calls.push([n, [pick(), pick(), pick()]]); for (let i = 0; i < 300; i++) calls.push([n, [R(), R(), R()]]); }
  }
  return calls;
}
let MB = null, MCALLS = null, MNODE = null;
const mathBuild = () => MB || (MB = build(["math.lenh"], Object.keys(MATH)));

test("lib/math: mọi hàm có trong bài thử, chữ ký đúng / every function is tested", () => {
  const sig = sigs(LIB("math.lenh"));
  assert.deepEqual([...sig.keys()].sort(), Object.keys(MATH).sort());
  assert.equal(sig.size, 30);
});

test("lib/math: Node khớp cách tính JavaScript viết riêng / Node matches the JS reference", () => {
  MCALLS = mathCalls(); MNODE = runNode(mathBuild(), MCALLS);
  check(mathBuild(), MCALLS, MATH);
  // vài mốc tính tay / a few hand-checked values
  const b = mathBuild(), one = (n, ...a) => runNode(b, [[n, a]])[0];
  assert.equal(one("i32_mod_floor", -7, 3), "2");
  assert.equal(one("i32_div_floor", -7, 2), String(2 ** 32 - 4));            // -4
  assert.equal(one("i32_abs", 0x80000000), String(0x80000000));
  assert.equal(one("u32_isqrt", 0xffffffff), "65535");
  assert.equal(one("u64_isqrt", 0xffffffffffffffffn), "4294967295");
  assert.equal(one("u32_bswap", 0x11223344), String(0x44332211));
  assert.equal(one("i32_pow", 3, 4), "81");
  assert.equal(one("i32_div_floor", 5, 0), "trap div0");
  assert.equal(one("i32_div_floor", 0x80000000, -1), "trap overflow");
  // lũy thừa nhanh khớp nhân lặp / fast power matches repeated multiply
  for (let e = 0n; e < 70n; e++) assert.equal(powFast(3n, e, 32), pow(3n, e, 32));
});

test("lib/math: ARM64 ra giống hệt Node / ARM64 matches Node", { skip: LLVM ? false : "thiếu clang hoặc ld.lld / needs clang and ld.lld", timeout: 600000 }, (t) => {
  if (!MCALLS) { MCALLS = mathCalls(); MNODE = runNode(mathBuild(), MCALLS); }
  ARM_CALLS = 0;
  checkArm(mathBuild(), MCALLS, MNODE);
  assert.ok(ARM_CALLS > 10000, "quá ít lệnh gọi / too few calls");
  t.diagnostic(`ARM64: ${ARM_CALLS} lệnh gọi / calls; ${CHIP ? "chip thật / real chip" : "qemu"}: ${QEMU || CHIP ? QEMU_RUNS + " lần chạy / runs" : "không có / absent"}`);
});
test("lib/math: x86-64 ra giống hệt Node / x86-64 matches Node", { skip: X64_SKIP, timeout: 600000 }, (t) => {
  if (!MCALLS) { MCALLS = mathCalls(); MNODE = runNode(mathBuild(), MCALLS); }
  checkX64(mathBuild(), MCALLS, MNODE, t);
});

test("lib: nối thư viện giữ nguyên từng dòng, chỉ dời @0:3 lên đầu / join keeps lines, only moves @0:3 up", () => {
  const main = { name: "a", text: "@0:1 f : 127\n@16 g\n@11\n@0:3 h m x :\n" };
  const lib = { name: "b", text: "# c\n@0:3 k m y :\n@0:1 -g : 127\n@65 1\n@11" };
  const j = join(main, [lib]);
  const lines = j.text.trimEnd().split("\n");
  assert.deepEqual(lines.slice(0, 2), ["@0:3 h m x :", "@0:3 k m y :"]);
  assert.deepEqual([...j.text.split("\n").slice(0, -1)].sort(), [...main.text.split("\n"), ...lib.text.split("\n")].sort());
  assert.deepEqual(j.where(1), { name: "a", line: 4 });
  assert.deepEqual(j.where(lines.indexOf("@0:1 -g : 127") + 1), { name: "b", line: 3 });
  // không có thư viện thì ghép ra đúng byte như trước / with no library the bytes are unchanged
  const src = fs.readFileSync(path.join(ROOT, "vi-du", "xin-chao-wasi.lenh"), "utf8");
  assert.deepEqual(assemble(join({ name: "x", text: src }, []).text).bytes, assemble(src).bytes);
});

// ================= lib/mem.lenh =================
// Bộ nhớ 1 trang; 1024 byte đầu nạp lại trước mỗi lệnh gọi (hàm bọc gọi "reset"), nên mỗi lần gọi bắt đầu như nhau.
// Hàm đổi bộ nhớ trả về băm FNV-1a của 2048 byte đầu. Cách tính JS mô phỏng từng lần đọc ghi, kể cả bẫy vượt bộ nhớ.
// (rồi xoá 1024..4096 và 64512..65536, chỗ hàm có thể đã ghi / then clears 1024..4096 and 64512..65536, where calls may write)
// One memory page; the first 1024 bytes are reloaded before each call, so every call starts the same.
// Functions that change memory return an FNV-1a hash of the first 2048 bytes. The JS reference models each access, traps included.
const PAGE = 65536, FIX = (() => {
  const r = rng(77), b = new Uint8Array(1024), A = [0, 1, 97, 98, 255];
  for (let i = 0; i < 512; i++) b[i] = r() % 4 ? A[r() % A.length] : r() & 255;
  for (let i = 512; i < 1024; i++) b[i] = i < 768 ? b[i - 512] ^ (r() % 16 ? 0 : 1) : r() & 255;
  return b;
})();
const memHead = fix => `@0:5 1\n@0:11:1 ${Array.from(fix).join(" ")}\n` +
  `@0:1 -reset\n@65 0 @65 0 @65 1024 @252:8 0 @65 1024 @65 0 @65 3072 @252:11 @65 64512 @65 0 @65 1024 @252:11\n@11\n` +
  `@0:1 -hash : 127\n@0:2 127 127\n@65 0x811C9DC5 @33 0\n@2 64 @3 64\n@32 1 @65 2048 @79 @13 1\n` +
  `@32 0 @32 1 @45 0 0 @115 @65 16777619 @108 @33 0\n@32 1 @65 1 @106 @33 1\n@12 0\n@11 @11\n@32 0\n@11\n`;
// Hàm ghi bộ nhớ (writes) trả thêm băm ở cuối / functions in "writes" also return the hash last.
function memWrappers(sig, names, fix = FIX, writes = new Set()) {
  return memHead(fix) + names.map(n => {
    const s = sig.get(n), get = s.params.map((_, i) => `@32 ${i}`).join(" ");
    return s.results.length && !writes.has(n)
      ? `@0:1 t_${n} ${s.params.join(" ")} : ${s.results.join(" ")}\n@16 reset ${get} @16 ${n}\n@11\n`
      : `@0:1 t_${n} ${s.params.join(" ")} : ${[...s.results, 127].join(" ")}\n@16 reset ${get} @16 ${n} @16 hash\n@11\n`;
  }).join("");
}
function buildWith(libs, text) {
  const sig = new Map(); libs.forEach(f => sigs(LIB(f)).forEach((v, k) => sig.set(k, v)));
  const main = text(sig), wsig = new Map();                 // chữ ký của hàm bọc / wrapper signatures
  for (const [k, v] of sigs(main.replace(/^@0:1 t_/gm, "@0:1 -"))) wsig.set(k, v);
  const j = join({ name: "thu", text: main }, libs.map(f => ({ name: f, text: LIB(f) })));
  const bytes = assemble(j.text).bytes;
  assert.ok(WebAssembly.validate(bytes), "mô-đun không hợp lệ / invalid module");
  return { bytes, sig: wsig };
}
class Oob extends Error {}
// body(rd, wr, ...args) chạy trên bản sao bộ nhớ mới / runs on a fresh copy of memory; mutates: thêm băm / append the hash
function memRef(body, mutates, fix = FIX) {
  return (...args) => {
    const m = new Uint8Array(PAGE); m.set(fix);
    const at = a => { a = Number(BigInt.asUintN(32, a)); if (a >= PAGE) throw new Oob(); return a; };
    const rd = a => BigInt(m[at(a)]), wr = (a, v) => { m[at(a)] = Number(BigInt(v) & 0xffn); };
    try {
      const r = body(rd, wr, ...args);
      if (!mutates) return r;
      let h = 0x811C9DC5n;
      for (let i = 0; i < 2048; i++) h = u32((h ^ BigInt(m[i])) * 16777619n);
      return r === undefined ? h : [...(Array.isArray(r) ? r : [r]), h];
    } catch (e) { if (e instanceof Oob) return "trap oob"; throw e; }
  };
}
const NEG1 = 0xffffffffn;
const MEM = {
  mem_compare: memRef((rd, wr, a, b, n) => { for (let i = 0n; i < n; i++) { const x = rd(a + i), y = rd(b + i); if (x !== y) return x > y ? 1n : NEG1; } return 0n; }),
  mem_equal: memRef((rd, wr, a, b, n) => { for (let i = 0n; i < n; i++) if (rd(a + i) !== rd(b + i)) return 0n; return 1n; }),
  mem_find: memRef((rd, wr, p, n, c) => { for (let i = 0n; i < n; i++) if (rd(p + i) === (c & 255n)) return i; return NEG1; }),
  mem_find_last: memRef((rd, wr, p, n, c) => { for (let i = n; i > 0n;) { i--; if (rd(p + i) === (c & 255n)) return i; } return NEG1; }),
  mem_count: memRef((rd, wr, p, n, c) => { let k = 0n; for (let i = 0n; i < n; i++) if (rd(p + i) === (c & 255n)) k++; return k; }),
  mem_search: memRef((rd, wr, p, n, q, m) => {
    if (m > n) return NEG1;
    for (let i = 0n; i <= n - m; i++) { let ok = true; for (let k = 0n; k < m; k++) if (rd(p + i + k) !== rd(q + k)) { ok = false; break; } if (ok) return i; }
    return NEG1;
  }),
  mem_reverse: memRef((rd, wr, p, n) => {
    if (n === 0n) return;
    let lo = p, hi = u32(p + n - 1n);
    while (lo < hi) { const t = rd(lo); wr(lo, rd(hi)); wr(hi, t); lo = u32(lo + 1n); hi = u32(hi - 1n); }
  }, true),
  mem_swap: memRef((rd, wr, a, b, n) => { for (let i = 0n; i < n; i++) { const t = rd(a + i); wr(a + i, rd(b + i)); wr(b + i, t); } }, true),
};
function memCalls(seed = 4242) {
  const r = rng(seed), calls = [], ri = k => BigInt(r() % k);
  const ptr = () => r() % 8 ? ri(1024) : pickEdge(), pickEdge = () => [0n, 1n, 1023n, 1024n, 2040n, 65535n, 65530n, 65536n, 0xffffffffn][r() % 9];
  const len = () => r() % 6 ? ri(40) : [0n, 1n, 2n, 255n, 600n, 1024n][r() % 6];
  const byte = () => r() % 5 ? [0n, 1n, 97n, 98n, 255n][r() % 5] : ri(1 << 16);       // trên 255 thì chỉ lấy byte thấp / only the low byte counts
  for (let i = 0; i < 2500; i++) {
    calls.push(["mem_compare", [ptr(), r() % 3 ? ptr() + 512n : ptr(), len()]]);
    calls.push(["mem_equal", [ptr(), r() % 3 ? ptr() + 512n : ptr(), len()]]);
    for (const n of ["mem_find", "mem_find_last", "mem_count"]) calls.push([n, [ptr(), len(), byte()]]);
    const p = ptr(), n = len(), s = r() % 3 ? p + ri(Number(n) + 1) : ptr();
    calls.push(["mem_search", [p, n, s, r() % 2 ? ri(5) : len()]]);
    calls.push(["mem_reverse", [ptr(), len()]]);
    const a = ri(1024), m = len();
    calls.push(["mem_swap", r() % 8 ? [a, a + m + ri(512), m] : [ptr(), ptr(), len()]]);
  }
  return calls.filter(([n, a]) => n !== "mem_swap" || a[0] + a[2] <= a[1] || a[1] + a[2] <= a[0] || r() % 4 === 0);  // chồng nhau: ít ca / few overlaps
}
let MEMB = null, MEMCALLS = null, MEMNODE = null;
const memBuild = () => MEMB || (MEMB = buildWith(["mem.lenh"], sig => memWrappers(sig, Object.keys(MEM))));

test("lib/mem: mọi hàm có trong bài thử / every function is tested", () => {
  assert.deepEqual([...sigs(LIB("mem.lenh")).keys()].sort(), Object.keys(MEM).sort());
});
test("lib/mem: Node khớp cách tính JavaScript viết riêng / Node matches the JS reference", () => {
  MEMCALLS = memCalls(); MEMNODE = runNode(memBuild(), MEMCALLS);
  check(memBuild(), MEMCALLS, MEM);
  const k = s => MEMNODE.filter(x => x === s).length;
  assert.ok(k("trap oob") > 50, "quá ít ca vượt bộ nhớ / too few out-of-bounds cases");
  assert.ok(MEMCALLS.filter((c, i) => c[0] === "mem_search" && MEMNODE[i] !== String(NEG1) && !MEMNODE[i].startsWith("trap")).length > 500, "quá ít ca tìm thấy / too few hits");
});
test("lib/mem: ARM64 ra giống hệt Node / ARM64 matches Node", { skip: LLVM ? false : "thiếu clang hoặc ld.lld / needs clang and ld.lld", timeout: 600000 }, (t) => {
  if (!MEMCALLS) { MEMCALLS = memCalls(); MEMNODE = runNode(memBuild(), MEMCALLS); }
  ARM_CALLS = 0;
  checkArm(memBuild(), MEMCALLS, MEMNODE);
  t.diagnostic(`ARM64: ${ARM_CALLS} lệnh gọi / calls`);
});
test("lib/mem: x86-64 ra giống hệt Node / x86-64 matches Node", { skip: X64_SKIP, timeout: 600000 }, (t) => {
  if (!MEMCALLS) { MEMCALLS = memCalls(); MEMNODE = runNode(memBuild(), MEMCALLS); }
  checkX64(memBuild(), MEMCALLS, MEMNODE, t);
});

// ================= lib/str.lenh =================
// Mẫu chữ: chuỗi nhiều thứ tiếng, số ở các biên, chuỗi UTF-8 sai đủ kiểu; cách nhau bằng byte 0.
// Fixture: text in several scripts, numbers at the limits, every kind of bad UTF-8; separated by 0 bytes.
const enc = s => Array.from(new TextEncoder().encode(s));
const STR_TOKENS = [
  ...["Xin chào @_x", "Tiếng Việt: ắ ằ ẳ ẵ ặ ơ ư đ", "日本語", "한국어", "Ελληνικά", "Русский", "عربى", "😀🎉", "  \t padded \r\n", "\v\f x \f",
    "ABCxyz09[@`{", "MiXeD CaSe", "", " ",
    "0", "-0", "+0", "7", "+12", "-12", "007", "2147483647", "2147483648", "-2147483648", "-2147483649", "4294967295", "4294967296",
    "9223372036854775807", "9223372036854775808", "-9223372036854775808", "-9223372036854775809", "18446744073709551615",
    "18446744073709551616", "18446744073709551610", "18446744073709551619", "18446744073709551620", "18446744073709551700", "184467440737095516150", "1844674407370955161", "99999999999999999999",
    "12a", "a12", "-", "+", "--1", "+-1", " 42", "1 ", "1/", ":1"].map(enc),
  [0xC0, 0x80], [0xC1, 0xBF], [0xE0, 0x80, 0x80], [0xE0, 0x9F, 0xBF], [0xE0, 0xA0, 0x80], [0xED, 0x9F, 0xBF], [0xED, 0xA0, 0x80],
  [0xED, 0xBF, 0xBF], [0xEE, 0x80, 0x80], [0xEF, 0xBF, 0xBF], [0xF0, 0x8F, 0xBF, 0xBF], [0xF0, 0x90, 0x80, 0x80], [0xF4, 0x8F, 0xBF, 0xBF],
  [0xF4, 0x90, 0x80, 0x80], [0xF5, 0x80, 0x80, 0x80], [0xF8, 0x88, 0x80, 0x80, 0x80], [0xFF], [0xFE], [0x80], [0xBF], [0xC2], [0xC2, 0x41],
  [0xE2, 0x82], [0xE2, 0x28, 0xA1], [0xF0, 0x9F, 0x98], [0xF0, 0x9F, 0x98, 0x41], [0xEF, 0xBB, 0xBF, 0x41], [0x7F], [0xDF, 0xBF], [0xC2, 0x80],
];
const STR = (() => {
  const b = new Uint8Array(1024), at = [];
  let p = 1;
  for (const t of STR_TOKENS) { at.push([p, t.length]); b.set(t, p); p += t.length + 1; }
  assert.ok(p < 800);
  const r = rng(99);
  for (let i = p; i < 1024; i++) b[i] = r() % 7 === 0 ? 0 : r() % 3 ? [0x41, 0x61, 0x20, 0x35, 0xC3, 0xA0, 0xE1, 0xBA, 0xAF, 0xF0, 0x9F][r() % 11] : r() & 255;
  return { fix: b, at };
})();
const sref = (body, mutates) => memRef(body, mutates, STR.fix);
const bytesOf = (rd, p, n) => { const a = new Uint8Array(Number(n)); for (let i = 0n; i < n; i++) a[Number(i)] = Number(rd(p + i)); return a; };
const strict = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const decodes = a => { try { return strict.decode(a); } catch { return null; } };
const SP = new Set([32, 9, 10, 11, 12, 13]);
const cmpBytes = (x, y) => { for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return x[i] < y[i] ? NEG1 : 1n; return x.length === y.length ? 0n : x.length < y.length ? NEG1 : 1n; };
const writeStr = (wr, out, s) => { [...s].forEach((c, i) => wr(out + BigInt(i), BigInt(c.charCodeAt(0)))); return BigInt(s.length); };
const parse = (rd, p, n, signed, lo, hi) => {
  const s = String.fromCharCode(...bytesOf(rd, p, n));
  if (!(signed ? /^[+-]?[0-9]+$/ : /^[0-9]+$/).test(s)) return [0n, 0n];
  const v = BigInt(s);
  return v < lo || v > hi ? [0n, 0n] : [v, 1n];
};
const STRF = {
  ascii_is_space: b => SP.has(Number(u32(b) > 255n ? 256n : b)) ? 1n : 0n,
  ascii_is_digit: b => u32(b) >= 48n && u32(b) <= 57n ? 1n : 0n,
  ascii_is_alpha: b => (u32(b) >= 65n && u32(b) <= 90n) || (u32(b) >= 97n && u32(b) <= 122n) ? 1n : 0n,
  ascii_lower: sref((rd, wr, p, n) => { for (let i = 0n; i < n; i++) { const c = rd(p + i); if (c >= 65n && c <= 90n) wr(p + i, c + 32n); } }, true),
  ascii_upper: sref((rd, wr, p, n) => { for (let i = 0n; i < n; i++) { const c = rd(p + i); if (c >= 97n && c <= 122n) wr(p + i, c - 32n); } }, true),
  str_trim: sref((rd, wr, p, n) => { const a = bytesOf(rd, p, n); let s = 0, e = a.length; while (s < e && SP.has(a[s])) s++; while (e > s && SP.has(a[e - 1])) e--; return [p + BigInt(s), BigInt(e - s)]; }),
  str_len: sref((rd, wr, p) => { let i = 0n; while (rd(p + i) !== 0n) i++; return i; }),
  str_compare: sref((rd, wr, a, an, b, bn) => cmpBytes(bytesOf(rd, a, an), bytesOf(rd, b, bn))),
  str_equal: sref((rd, wr, a, an, b, bn) => cmpBytes(bytesOf(rd, a, an), bytesOf(rd, b, bn)) === 0n ? 1n : 0n),
  utf8_count: sref((rd, wr, p, n) => BigInt(bytesOf(rd, p, n).filter(x => (x & 0xC0) !== 0x80).length)),
  utf8_decode: sref((rd, wr, p, n) => {
    if (n === 0n) return [NEG1, 0n];
    const a = bytesOf(rd, p, n < 4n ? n : 4n);
    for (let L = 1; L <= a.length; L++) { const s = decodes(a.subarray(0, L)); if (s !== null && [...s].length === 1) return [BigInt(s.codePointAt(0)), BigInt(L)]; }
    return [NEG1, 1n];
  }),
  utf8_valid: sref((rd, wr, p, n) => decodes(bytesOf(rd, p, n)) === null ? 0n : 1n),
  utf8_encode: sref((rd, wr, cp, out) => {
    cp = u32(cp);
    if (cp > 0x10FFFFn || (cp >= 0xD800n && cp <= 0xDFFFn)) return 0n;
    const a = new TextEncoder().encode(String.fromCodePoint(Number(cp)));
    a.forEach((x, i) => wr(out + BigInt(i), BigInt(x)));
    return BigInt(a.length);
  }, true),
  u64_to_dec: sref((rd, wr, x, out) => writeStr(wr, out, u64(x).toString()), true),
  i64_to_dec: sref((rd, wr, x, out) => writeStr(wr, out, s64(x).toString()), true),
  u32_to_dec: sref((rd, wr, x, out) => writeStr(wr, out, u32(x).toString()), true),
  i32_to_dec: sref((rd, wr, x, out) => writeStr(wr, out, s32(x).toString()), true),
  u32_to_hex: sref((rd, wr, x, out) => writeStr(wr, out, u32(x).toString(16).padStart(8, "0")), true),
  u64_to_hex: sref((rd, wr, x, out) => writeStr(wr, out, u64(x).toString(16).padStart(16, "0")), true),
  dec_to_u64: sref((rd, wr, p, n) => parse(rd, p, n, false, 0n, (1n << 64n) - 1n)),
  dec_to_i64: sref((rd, wr, p, n) => parse(rd, p, n, true, -(1n << 63n), (1n << 63n) - 1n)),
  dec_to_u32: sref((rd, wr, p, n) => parse(rd, p, n, false, 0n, (1n << 32n) - 1n)),
  dec_to_i32: sref((rd, wr, p, n) => parse(rd, p, n, true, -(1n << 31n), (1n << 31n) - 1n)),
};
const STR_WRITES = new Set(["utf8_encode", "u64_to_dec", "i64_to_dec", "u32_to_dec", "i32_to_dec", "u32_to_hex", "u64_to_hex"]);
function strCalls(seed = 31337) {
  const r = rng(seed), calls = [], ri = k => BigInt(r() % k);
  const RANGE = ["ascii_lower", "ascii_upper", "str_trim", "utf8_count", "utf8_decode", "utf8_valid", "dec_to_u64", "dec_to_i64", "dec_to_u32", "dec_to_i32"];
  const tok = () => STR.at[r() % STR.at.length].map(BigInt);
  for (const [p, n] of STR.at.map(x => x.map(BigInt))) {                  // mọi mẫu, nguyên vẹn / every token, whole
    for (const f of RANGE) calls.push([f, [p, n]]);
    calls.push(["str_len", [p]]);
    for (let k = 0; k < 4; k++) { const [q, m] = tok(); calls.push(["str_compare", [p, n, q, m]], ["str_equal", [p, n, q, m]]); }
    calls.push(["str_compare", [p, n, p, n]], ["str_equal", [p, n, p, n]]);
    if (n > 0n) calls.push(["str_compare", [p, n, p, n - 1n]], ["str_equal", [p, n - 1n, p, n]]);
  }
  for (let i = 0; i < 3000; i++) {                                         // cửa sổ ngẫu nhiên / random windows
    const p = ri(1000), n = ri(r() % 4 ? 8 : 24);
    calls.push([RANGE[r() % RANGE.length], [p, n]]);
    if (i % 3 === 0) calls.push(["str_len", [ri(1024)]], ["str_compare", [p, n, ri(1000), ri(12)]]);
  }
  for (let b = 0n; b < 300n; b++) for (const f of ["ascii_is_space", "ascii_is_digit", "ascii_is_alpha"]) calls.push([f, [b]]);
  for (let i = 0; i < 200; i++) for (const f of ["ascii_is_space", "ascii_is_digit", "ascii_is_alpha"]) calls.push([f, [BigInt(r())]]);
  const out = () => r() % 20 ? 1024n + ri(900) : [65530n, 65534n, 65535n, 65536n][r() % 4];
  const CPS = [0n, 1n, 0x41n, 0x7Fn, 0x80n, 0x7FFn, 0x800n, 0xD7FFn, 0xD800n, 0xDBFFn, 0xDC00n, 0xDFFFn, 0xE000n, 0xFFFDn, 0xFFFFn, 0x10000n,
    0x1F600n, 0x10FFFFn, 0x110000n, 0x7FFFFFFFn, 0x80000000n, 0xFFFFFFFFn];
  for (const c of CPS) calls.push(["utf8_encode", [c, out()]]);
  for (let i = 0; i < 1500; i++) calls.push(["utf8_encode", [r() % 3 ? ri(0x110000) : BigInt(r()), out()]]);
  for (const f of ["u32_to_dec", "i32_to_dec", "u32_to_hex"]) { for (const x of V32) calls.push([f, [BigInt(x), out()]]); for (let i = 0; i < 400; i++) calls.push([f, [BigInt(r() >>> (r() % 32)), out()]]); }
  for (const f of ["u64_to_dec", "i64_to_dec", "u64_to_hex"]) {
    for (const x of V64) calls.push([f, [x, out()]]);
    for (let i = 0; i < 400; i++) calls.push([f, [((BigInt(r()) << 32n) | BigInt(r())) >> BigInt(r() % 64), out()]]);
    for (let k = 0n; k < 20n; k++) calls.push([f, [10n ** k, out()]], [f, [10n ** k - 1n, out()]]);
  }
  return calls;
}
let STRB = null, STRCALLS = null, STRNODE = null;
const strBuild = () => STRB || (STRB = buildWith(["mem.lenh", "str.lenh"], sig => memWrappers(sig, Object.keys(STRF), STR.fix, STR_WRITES)));

test("lib/str: mọi hàm có trong bài thử / every function is tested", () => {
  assert.deepEqual([...sigs(LIB("str.lenh")).keys()].sort(), Object.keys(STRF).sort());
});
test("lib/str: Node khớp cách tính JavaScript viết riêng (TextDecoder chặt, BigInt) / Node matches the JS reference", () => {
  STRCALLS = strCalls(); STRNODE = runNode(strBuild(), STRCALLS);
  check(strBuild(), STRCALLS, STRF);
  // vài mốc tính tay / hand-checked values
  const tokAt = s => STR.at[STR_TOKENS.findIndex(t => Buffer.from(t).equals(Buffer.from(enc(s))))];
  const one = (n, ...a) => runNode(strBuild(), [[n, a.map(BigInt)]])[0];
  assert.equal(one("dec_to_i64", ...tokAt("-9223372036854775808")), "9223372036854775808,1");
  assert.equal(one("dec_to_u64", ...tokAt("18446744073709551616")), "0,0");
  assert.equal(one("dec_to_i32", ...tokAt("+12")), "12,1");
  assert.equal(one("utf8_count", ...tokAt("Tiếng Việt: ắ ằ ẳ ẵ ặ ơ ư đ")), String([..."Tiếng Việt: ắ ằ ẳ ẵ ặ ơ ư đ"].length));
  assert.equal(one("utf8_decode", ...tokAt("😀🎉")), "128512,4");
  const bad = (k) => STRCALLS.filter((c, i) => c[0] === k && STRNODE[i].startsWith(String(NEG1))).length;
  assert.ok(bad("utf8_decode") > 100 && STRNODE.some(x => x === "trap oob"), "thiếu ca sai hoặc vượt bộ nhớ / too few bad or out-of-bounds cases");
});
test("lib/str: ARM64 ra giống hệt Node / ARM64 matches Node", { skip: LLVM ? false : "thiếu clang hoặc ld.lld / needs clang and ld.lld", timeout: 600000 }, (t) => {
  if (!STRCALLS) { STRCALLS = strCalls(); STRNODE = runNode(strBuild(), STRCALLS); }
  ARM_CALLS = 0;
  checkArm(strBuild(), STRCALLS, STRNODE);
  t.diagnostic(`ARM64: ${ARM_CALLS} lệnh gọi / calls`);
});
test("lib/str: x86-64 ra giống hệt Node / x86-64 matches Node", { skip: X64_SKIP, timeout: 600000 }, (t) => {
  if (!STRCALLS) { STRCALLS = strCalls(); STRNODE = runNode(strBuild(), STRCALLS); }
  checkX64(strBuild(), STRCALLS, STRNODE, t);
});

// ================= lib/alloc.lenh =================
// Bộ nhớ 1 trang, tối đa 4 trang, để chắc ca hết chỗ; chạy cả chuỗi lệnh gọi vì bộ cấp phát giữ trạng thái.
// Memory of 1 page, at most 4, so running out is tested; calls run as one sequence because the allocator keeps state.
const ALLOC_MAIN = `@0:5 1 4
@0:1 -hr 127 127 : 127
@0:2 127 127
@65 0x811C9DC5 @33 2
@2 64 @3 64
  @32 3 @32 1 @79 @13 1
  @32 2 @32 0 @32 3 @106 @45 0 0 @115 @65 16777619 @108 @33 2
  @32 3 @65 1 @106 @33 3 @12 0
@11 @11
@32 2
@11
@0:1 t_alloc_ensure : 127 127
@16 alloc_ensure @35 alloc_top
@11
@0:1 t_alloc_aligned 127 127 : 127 127
@32 0 @32 1 @16 alloc_aligned @63
@11
@0:1 t_alloc 127 : 127 127
@32 0 @16 alloc @63
@11
@0:1 t_alloc_zeroed 127 : 127 127
@0:2 127
@32 0 @16 alloc_zeroed @34 1 @32 1 @32 0 @65 0 @32 1 @27 @16 hr
@11
@0:1 t_alloc_copy 127 127 : 127 127
@0:2 127
@32 0 @32 1 @16 alloc_copy @34 2 @32 2 @32 1 @65 0 @32 2 @27 @16 hr
@11
@0:1 t_alloc_init 127 : 127
@32 0 @16 alloc_init @35 alloc_top
@11
@0:1 t_alloc_mark : 127 127
@16 alloc_mark @35 alloc_top
@11
@0:1 t_alloc_reset 127 : 127
@32 0 @16 alloc_reset @35 alloc_top
@11
@0:1 t_scribble 127 127 127 : 127
@32 0 @32 2 @32 1 @252:11 @32 0 @32 1 @16 hr
@11
`;
const ALLOC_NAMES = ["alloc_ensure", "alloc_aligned", "alloc", "alloc_zeroed", "alloc_copy", "alloc_init", "alloc_mark", "alloc_reset"];
// Mô hình JavaScript viết riêng, giữ trạng thái; bẫy thì về trạng thái đầu như mô-đun mới.
// Independent stateful JavaScript model; a trap resets it like a fresh module instance.
function allocModel() {
  const MAXP = 4, G4 = 1n << 32n;
  let S;
  const fresh = () => { S = { pages: 1, top: 0n, m: new Uint8Array(MAXP * PAGE) }; };
  fresh();
  const size = () => BigInt(S.pages * PAGE);
  const span = (p, n) => { if (p + n > size()) throw new Oob(); };
  const hash = (p, n) => { span(p, n); let h = 0x811C9DC5; for (let i = 0n; i < n; i++) h = Math.imul(h ^ S.m[Number(p + i)], 16777619) >>> 0; return BigInt(h); };
  const ensure = () => {
    if (S.top) return 1n;
    if (size() >= G4) return 0n;
    S.top = size() > 16n ? size() : 16n;
    return 1n;
  };
  const aligned = (n, a) => {
    if (a === 0n) a = 1n;
    if (a & (a - 1n)) return 0n;
    if (!ensure()) return 0n;
    const p = (S.top + a - 1n) & ~(a - 1n), e = p + n;
    if (e >= G4) return 0n;
    if (e > size()) {
      const need = Number((e - size() + 65535n) >> 16n);
      if (S.pages + need > MAXP) return 0n;
      S.pages += need;
    }
    S.top = e;
    return p;
  };
  const alloc = n => aligned(n, 16n);
  const u = v => BigInt.asUintN(32, v);
  const body = {
    alloc_ensure: () => [ensure(), S.top],
    alloc_aligned: (n, a) => [aligned(u(n), u(a)), BigInt(S.pages)],
    alloc: n => [alloc(u(n)), BigInt(S.pages)],
    alloc_zeroed: n => { n = u(n); const p = alloc(n); if (p) { span(p, n); S.m.fill(0, Number(p), Number(p + n)); } return [p, hash(p, p ? n : 0n)]; },
    alloc_copy: (src, n) => {
      src = u(src); n = u(n); const p = alloc(n);
      if (p) { span(src, n); span(p, n); S.m.copyWithin(Number(p), Number(src), Number(src + n)); }
      return [p, hash(p, p ? n : 0n)];
    },
    alloc_init: b => (S.top = u(b)),
    alloc_mark: () => [ensure() ? S.top : 0n, S.top],
    alloc_reset: m => (S.top = u(m)),
    scribble: (p, n, v) => { p = u(p); n = u(n); span(p, n); S.m.fill(Number(v & 255n), Number(p), Number(p + n)); return hash(p, n); },
  };
  const ref = {};
  for (const [k, f] of Object.entries(body)) ref[k] = (...a) => { try { return f(...a); } catch (e) { if (e instanceof Oob) { fresh(); return "trap oob"; } throw e; } };
  return ref;
}
function allocCalls(seed = 2468) {
  const r = rng(seed), calls = [], ri = k => BigInt(r() % k);
  const ALIGNS = [0n, 1n, 2n, 3n, 4n, 6n, 8n, 16n, 64n, 256n, 4096n, 65536n, 0x80000000n, 0xffffffffn];
  const BASES = [0n, 1n, 16n, 100n, 1000n, 65535n, 65536n, 70000n, 200000n, 262128n, 262144n, 262145n, 0xfffffff0n, 0xffffffffn];
  const BIG = [65536n, 131072n, 196608n, 196609n, 262144n, 0x7fffffffn, 0xffffffffn, 0xfffffff0n];
  const marks = [];
  calls.push(["alloc_mark", []], ["alloc", [0n]], ["alloc", [1n]], ["alloc_ensure", []]);
  for (let i = 0; i < 5000; i++) {
    const k = r() % 100;
    if (k < 30) calls.push(["alloc", [r() % 4 ? ri(300) : ri(70000)]]);
    else if (k < 40) calls.push(["alloc_aligned", [ri(500), ALIGNS[r() % ALIGNS.length]]]);
    else if (k < 45) calls.push(["alloc", [BIG[r() % BIG.length]]]);
    else if (k < 52) calls.push(["alloc_zeroed", [ri(r() % 5 ? 600 : 40000)]]);
    else if (k < 58) calls.push(["alloc_copy", [r() % 6 ? ri(262144) : BigInt(r()), ri(r() % 5 ? 300 : 20000)]]);
    else if (k < 68) calls.push(["scribble", [ri(r() % 8 ? 262144 : 300000), ri(400), ri(256)]]);
    else if (k < 78) { calls.push(["alloc_mark", []]); marks.push(i); }
    else if (k < 88) calls.push(["alloc_reset", [r() % 4 ? [65536n, 65552n, 100000n, 150000n][r() % 4] : ri(262144)]]);
    else if (k < 93) calls.push(["alloc_init", [BASES[r() % BASES.length]]]);
    else calls.push(["alloc_ensure", []]);
  }
  return calls;
}
let ALLOCB = null;
const allocBuild = () => ALLOCB || (ALLOCB = buildWith(["alloc.lenh"], () => ALLOC_MAIN));
test("lib/alloc: mọi hàm có trong bài thử / every function is tested", () => {
  assert.deepEqual([...sigs(LIB("alloc.lenh")).keys()].sort(), [...ALLOC_NAMES].sort());
  assert.ok(ALLOC_NAMES.every(n => ALLOC_MAIN.includes(`@16 ${n} `)));
});
let ALLOCCALLS = null, ALLOCNODE = null;
test("lib/alloc: Node khớp mô hình JavaScript viết riêng / Node matches the JS model", () => {
  ALLOCCALLS = allocCalls(); ALLOCNODE = runNode(allocBuild(), ALLOCCALLS);
  check(allocBuild(), ALLOCCALLS, allocModel());
  // khối đầu nằm sau dữ liệu tĩnh, nới tới 4 trang rồi hết, có ca bẫy / first block after static data, grows to 4 pages then fails, traps happen
  assert.equal(ALLOCNODE[0], "65536,65536");
  assert.equal(ALLOCNODE[1], "65536,1");
  assert.equal(ALLOCNODE[2], "65536,2");
  assert.equal(ALLOCNODE[3], "1,65537");
  const fails = ALLOCCALLS.filter((c, i) => c[0] === "alloc" && ALLOCNODE[i].startsWith("0,")).length;
  assert.ok(fails > 100 && ALLOCNODE.some(x => /,4$/.test(x)) && ALLOCNODE.some(x => x === "trap oob"), "thiếu ca hết chỗ hoặc bẫy / too few failures or traps");
});
test("lib/alloc: ARM64 ra giống hệt Node / ARM64 matches Node", { skip: LLVM ? false : "thiếu clang hoặc ld.lld / needs clang and ld.lld", timeout: 600000 }, (t) => {
  if (!ALLOCCALLS) { ALLOCCALLS = allocCalls(); ALLOCNODE = runNode(allocBuild(), ALLOCCALLS); }
  ARM_CALLS = 0;
  checkArm(allocBuild(), ALLOCCALLS, ALLOCNODE);
  t.diagnostic(`ARM64: ${ARM_CALLS} lệnh gọi / calls`);
});
test("lib/alloc: x86-64 ra giống hệt Node / x86-64 matches Node", { skip: X64_SKIP, timeout: 600000 }, (t) => {
  if (!ALLOCCALLS) { ALLOCCALLS = allocCalls(); ALLOCNODE = runNode(allocBuild(), ALLOCCALLS); }
  checkX64(allocBuild(), ALLOCCALLS, ALLOCNODE, t);
});

// ================= lib/io.lenh =================
// Mỗi bài là một chương trình WASI (_start) đọc stdin, ghi stdout; chạy trên node:wasi (tiến trình con) và ARM64,
// so stdout, stderr, mã thoát với kết quả JavaScript tính riêng.
// Each case is a WASI program (_start) reading stdin and writing stdout; it runs on node:wasi (child process) and
// ARM64, and stdout, stderr and exit code are compared with an independent JavaScript result.
const IO_LIBS = ["mem.lenh", "str.lenh", "alloc.lenh", "io.lenh"];
const IO_HEAD = `@0:5 1
@0:7 2 0 memory
@0:1 _start
@0:2 127 127 127 126 127
`;
const IO_PROGS = {
  // (độ dài, mã) của từng dòng, dòng nằm trong [] / each line's (length, code), line inside []
  lines10: cap => `${IO_HEAD}@3 64
  @65 2048 @65 ${cap} @16 io_read_line @33 1 @33 0
  @32 0 @16 io_print_i32 @26 @65 32 @16 io_print_byte @26 @32 1 @16 io_print_i32 @26
  @65 32 @16 io_print_byte @26 @65 91 @16 io_print_byte @26 @65 2048 @32 0 @16 io_print @26 @65 93 @16 io_print_byte @26 @16 io_newline @26
  @32 1 @65 2 @73 @13 0
@11
@65 7 @16 io_exit
@11
`,
  tokens: cap => `${IO_HEAD}@3 64
  @65 2048 @65 ${cap} @16 io_read_token @33 1 @33 0
  @32 0 @16 io_print_i32 @26 @65 32 @16 io_print_byte @26 @32 1 @16 io_print_i32 @26
  @65 32 @16 io_print_byte @26 @65 91 @16 io_print_byte @26 @65 2048 @32 0 @16 io_print @26 @65 93 @16 io_print_byte @26 @16 io_newline @26
  @32 1 @65 2 @73 @13 0
@11
@65 7 @16 io_exit
@11
`,
  i64: () => `${IO_HEAD}@3 64
  @16 io_read_i64 @33 1 @33 3
  @32 1 @16 io_print_i32 @26 @65 32 @16 io_print_byte @26 @32 3 @16 io_print_i64 @26 @16 io_newline @26
  @32 1 @65 -1 @71 @13 0
@11
@65 7 @16 io_exit
@11
`,
  u64: () => `${IO_HEAD}@3 64
  @16 io_read_u64 @33 1 @33 3
  @32 1 @16 io_print_i32 @26 @65 32 @16 io_print_byte @26 @32 3 @16 io_print_u64 @26 @16 io_newline @26
  @32 1 @65 -1 @71 @13 0
@11
@65 7 @16 io_exit
@11
`,
  // số byte và băm FNV-1a của cả stdin / byte count and FNV-1a hash of all stdin
  bytes: () => `${IO_HEAD}@65 0x811C9DC5 @33 2
@3 64
  @16 io_read_byte @34 1 @65 -1 @71 @4 64
    @32 0 @65 1 @106 @33 0
    @32 2 @32 1 @115 @65 16777619 @108 @33 2
    @12 1
  @11
@11
@32 0 @16 io_print_u32 @26 @65 32 @16 io_print_byte @26 @32 2 @16 io_print_u32 @26 @16 io_newline @26
@16 io_read_byte @16 io_print_i32 @26 @16 io_last_errno @16 io_print_i32 @26
@65 7 @16 io_exit
@11
`,
  // in số đủ kiểu; cuối cùng in OR của mọi errno trả về (phải là 0) / prints numbers; finally the OR of all returned errnos (must be 0)
  numbers: () => `@0:5 1
@0:7 2 0 memory
@0:11 1024 "Xin chào @_x ✓"
@0:11 1100 "lỗi / error\\n"
@0:1 _start
@0:2 127
${V64.map(v => ["io_print_u64", "io_print_i64", "io_print_hex64"].map(f => `@66 0x${v.toString(16)} @16 ${f} @32 0 @114 @33 0 @65 32 @16 io_print_byte @32 0 @114 @33 0`).join("\n")
  + `\n@65 0x${(v & 0xffffffffn).toString(16)} @16 io_print_u32 @32 0 @114 @33 0 @65 32 @16 io_print_byte @32 0 @114 @33 0`
  + `\n@65 0x${(v & 0xffffffffn).toString(16)} @16 io_print_i32 @32 0 @114 @33 0 @16 io_newline @32 0 @114 @33 0`).join("\n")}
@65 1024 @65 ${enc("Xin chào @_x ✓").length} @16 io_println @32 0 @114 @33 0
@65 1100 @65 ${enc("lỗi / error\n").length} @16 io_eprint @32 0 @114 @33 0
@65 1024 @65 0 @16 io_print @32 0 @114 @33 0
@32 0 @16 io_print_i32 @26
@65 7 @16 io_exit
@11
`,
};
// mô hình JavaScript / JavaScript models
const ioCode = (len, code, bytes) => Buffer.concat([Buffer.from(`${len} ${code} [`), Buffer.from(bytes), Buffer.from("]\n")]);
const IO_MODEL = {
  lines10: (inp, cap) => {
    const out = []; let pos = 0, code;
    do {
      const line = []; code = null;
      while (code === null) {
        if (line.length >= cap) { code = pos >= inp.length ? 2 : inp[pos] === 10 ? (pos++, 0) : 1; break; }
        if (pos >= inp.length) { code = 2; break; }
        const c = inp[pos++];
        if (c === 10) code = 0; else line.push(c);
      }
      out.push(ioCode(line.length, code, line));
    } while (code < 2);
    return Buffer.concat(out);
  },
  tokens: (inp, cap) => {
    const out = []; let pos = 0;
    const tok = () => {
      while (pos < inp.length && SP.has(inp[pos])) pos++;
      if (pos >= inp.length) return [[], 2];
      const t = []; let long = 0;
      while (pos < inp.length) { const c = inp[pos++]; if (SP.has(c)) break; if (t.length < cap) t.push(c); else long = 1; }
      return [t, long];
    };
    for (;;) { const [t, code] = tok(); out.push(ioCode(t.length, code, t)); if (code >= 2) break; }
    return { out: Buffer.concat(out), tok };
  },
  num: (inp, signed) => {
    const lines = [], { tok } = (() => { let p = 0; const self = IO_MODEL.tokens(Buffer.alloc(0), 0); void self;
      return { tok: () => { while (p < inp.length && SP.has(inp[p])) p++; if (p >= inp.length) return [[], 2];
        const t = []; let long = 0; while (p < inp.length) { const c = inp[p++]; if (SP.has(c)) break; if (t.length < 40) t.push(c); else long = 1; } return [t, long]; } }; })();
    for (;;) {
      const [t, code] = tok();
      if (code >= 2) { lines.push("-1 0"); break; }
      if (code === 1) { lines.push("0 0"); continue; }
      const s = String.fromCharCode(...t), ok = (signed ? /^[+-]?[0-9]+$/ : /^[0-9]+$/).test(s);
      const v = ok ? BigInt(s) : 0n, lo = signed ? -(1n << 63n) : 0n, hi = signed ? (1n << 63n) - 1n : (1n << 64n) - 1n;
      lines.push(ok && v >= lo && v <= hi ? `1 ${v}` : "0 0");
    }
    return Buffer.from(lines.join("\n") + "\n");
  },
  bytes: inp => { let h = 0x811C9DC5; for (const c of inp) h = Math.imul(h ^ c, 16777619) >>> 0; return Buffer.from(`${inp.length} ${h}\n-10`); },
  numbers: () => Buffer.from(V64.map(v => [BigInt.asUintN(64, v), BigInt.asIntN(64, v), BigInt.asUintN(64, v).toString(16).padStart(16, "0"),
    v & 0xffffffffn, BigInt.asIntN(32, v)].join(" ")).join("\n") + "\nXin chào @_x ✓\n0"),
};
const IO_CHILD = `
const fs = require("fs"), { WASI } = require("node:wasi");
const w = new WASI({ version: "preview1", args: ["p"], env: {}, returnOnExit: true });
const inst = new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(process.argv[1])), w.getImportObject());
process.exitCode = w.start(inst);`;
function ioBuild(text) {
  const j = join({ name: "thu", text }, IO_LIBS.map(f => ({ name: f, text: LIB(f) })));
  const bytes = assemble(j.text).bytes;
  assert.ok(WebAssembly.validate(bytes), "mô-đun không hợp lệ / invalid module");
  return bytes;
}
function ioNode(bytes, stdin) {
  const f = path.join(TMP, "io" + nTmp++ + ".wasm"); fs.writeFileSync(f, bytes);
  const r = cp.spawnSync(process.execPath, ["--no-warnings", "-e", IO_CHILD, f], { input: stdin, maxBuffer: 1 << 26 });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}
function ioArm(bytes, stdin) {
  const c = A.compile(bytes, {});
  assert.equal(c.module.mode, "wasi");
  const elf = link(c.asm);
  if (CHIP_ONLY) return runReal(elf, stdin, "p");
  const e = G.run(elf, { args: ["p"], env: [], stdin, maxSteps: 2e9 });
  const emu = { code: e.code, stdout: Buffer.from(e.stdout), stderr: Buffer.from(e.stderr) };
  if (QEMU || CHIP) {
    const r = runReal(elf, stdin, "p");
    assert.equal(r.code, emu.code); assert.ok(r.stdout.equals(emu.stdout)); assert.ok(r.stderr.equals(emu.stderr));
  }
  return emu;
}
// Cùng chương trình WASI dịch ra x86-64, chạy thẳng trên máy Linux x86-64. / The same WASI program compiled to x86-64, run natively.
function ioX64(bytes, stdin) {
  const c = X.compile(bytes, {});
  const elf = X.link(c.asm, "linux", fs.mkdtempSync(path.join(TMP, "x64io-")));
  const r = cp.spawnSync(elf, [], { input: stdin, env: {}, argv0: "p", maxBuffer: 1 << 26 });
  assert.ok(!r.error && !r.signal, `không chạy được / failed to run: ${r.error || r.signal}`);
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}
const IO_TEXT = Buffer.concat([
  enc(["", "a", "hello world", "1234567890", "12345678901", "x".repeat(25), "crlf\r", "Tiếng Việt có dấu ✓ 😀", "\t  42  -7 +9 abc  ",
    "18446744073709551615 18446744073709551616 -9223372036854775808 9223372036854775808 -0 007 1-2 ++1",
    "12345678901234567890123456789012345678901234567890 1234567890123456789012345678901234567890 123456789012345678901234567890123456789 0000000000000000000000000000000000000042 00000000000000000000000000000000000000042 -000000000000000000000000000000000000042",
    "y".repeat(9000), "\v\f", ""].join("\n")),
  enc("tail")].map(a => Buffer.from(a)));
const IO_INPUTS = { text: IO_TEXT, nl: Buffer.from(IO_TEXT.toString("latin1") + "\n", "latin1"), empty: Buffer.alloc(0), blanks: Buffer.from("\n\n\n"),
  rand: Buffer.from(Array.from({ length: 20000 }, ((r) => () => r() & 255)(rng(555)))) };
function ioCases() {
  const cases = [];
  for (const [k, inp] of Object.entries(IO_INPUTS)) {
    for (const cap of [1, 10, 5000]) cases.push([`lines${cap} ${k}`, IO_PROGS.lines10(cap), inp, IO_MODEL.lines10(inp, cap)]);
    for (const cap of [1, 8, 40]) cases.push([`tokens${cap} ${k}`, IO_PROGS.tokens(cap), inp, IO_MODEL.tokens(inp, cap).out]);
    cases.push([`i64 ${k}`, IO_PROGS.i64(), inp, IO_MODEL.num(inp, true)], [`u64 ${k}`, IO_PROGS.u64(), inp, IO_MODEL.num(inp, false)]);
    cases.push([`bytes ${k}`, IO_PROGS.bytes(), inp, IO_MODEL.bytes(inp)]);
  }
  cases.push(["numbers", IO_PROGS.numbers(), Buffer.alloc(0), IO_MODEL.numbers()]);
  return cases;
}
test("lib/io: mọi hàm có trong bài thử / every function is tested", () => {
  const all = Object.values(IO_PROGS).map(f => f(10)).join("\n");
  const used = new Set([...sigs(LIB("io.lenh")).keys()].filter(n => all.includes(`@16 ${n}`)));
  // io_write, io_scratch, io_fill được gọi qua các hàm khác / io_write, io_scratch, io_fill are called through others
  for (const n of ["io_write", "io_scratch", "io_fill"]) used.add(n);
  assert.deepEqual([...sigs(LIB("io.lenh")).keys()].filter(n => !used.has(n)), []);
});
let IO_NODE = null;
test("lib/io: node:wasi khớp kết quả JavaScript / node:wasi matches JavaScript", () => {
  const cases = ioCases(); IO_NODE = [];
  const bad = [];
  for (const [name, prog, inp, want] of cases) {
    const r = ioNode(ioBuild(prog), inp); IO_NODE.push(r);
    const wantErr = name === "numbers" ? Buffer.from("lỗi / error\n") : Buffer.alloc(0);
    if (r.code !== 7 || !r.stdout.equals(want) || !r.stderr.equals(wantErr))
      bad.push(`${name}: mã ${r.code}, stdout ${JSON.stringify(r.stdout.toString("latin1").slice(0, 300))} / muốn ${JSON.stringify(want.toString("latin1").slice(0, 300))}, stderr ${JSON.stringify(r.stderr.toString().slice(0, 200))}`);
  }
  assert.deepEqual(bad.slice(0, 5), [], `${bad.length}/${cases.length} sai`);
});
test("lib/io: ARM64 ra giống hệt node:wasi / ARM64 matches node:wasi", { skip: LLVM ? false : "thiếu clang hoặc ld.lld / needs clang and ld.lld", timeout: 900000 }, (t) => {
  const cases = ioCases(), bad = [];
  cases.forEach(([name, prog, inp], i) => {
    const n = IO_NODE ? IO_NODE[i] : ioNode(ioBuild(prog), inp), a = ioArm(ioBuild(prog), inp);
    if (a.code !== n.code || !a.stdout.equals(n.stdout) || !a.stderr.equals(n.stderr)) bad.push(`${name}: ARM64 mã ${a.code} ${JSON.stringify(a.stdout.toString("latin1").slice(0, 200))}`);
  });
  assert.deepEqual(bad.slice(0, 5), [], `${bad.length}/${cases.length} khác`);
  t.diagnostic(`ARM64: ${cases.length} chương trình WASI / WASI programs`);
});
test("lib/io: x86-64 ra giống hệt node:wasi / x86-64 matches node:wasi", { skip: X64_SKIP, timeout: 600000 }, (t) => {
  const cases = ioCases(), bad = [];
  cases.forEach(([name, prog, inp], i) => {
    const n = IO_NODE ? IO_NODE[i] : ioNode(ioBuild(prog), inp), x = ioX64(ioBuild(prog), inp);
    if (x.code !== n.code || !x.stdout.equals(n.stdout) || !x.stderr.equals(n.stderr)) bad.push(`${name}: x86-64 mã ${x.code} ${JSON.stringify(x.stdout.toString("latin1").slice(0, 200))}`);
  });
  assert.deepEqual(bad.slice(0, 5), [], `${bad.length}/${cases.length} khác`);
  t.diagnostic(`x86-64: ${cases.length} chương trình WASI / WASI programs`);
});

// ================= lib/vec.lenh, lib/audio.lenh =================
// Hàm bọc nhận số thực f32 dưới dạng mẫu bit i32 (@190) và trả mẫu bit (@188); NaN được đưa về một mẫu (0x7FC00000)
// trước khi so, vì đặc tả cho phép mẫu bit NaN khác nhau giữa các máy. Mọi hàm bọc trả thêm băm bộ nhớ 0..2048.
// Wrappers take f32 values as i32 bit patterns (@190) and return bit patterns (@188); NaN is folded to one pattern
// (0x7FC00000) before comparing, since the spec lets NaN bits differ between machines. Every wrapper also returns
// the hash of memory 0..2048.
const F32 = new Float32Array(1), F32U = new Uint32Array(F32.buffer);
const fbits = x => { F32[0] = x; return F32U[0]; }, ffrom = b => { F32U[0] = Number(b) >>> 0; return F32[0]; };
const VFIX = (() => {
  const r = rng(808), b = new Uint8Array(1024), dv = new DataView(b.buffer);
  const SPECIAL = [0, -0, 1, -1, 0.5, -0.5, 1.5, -1.5, 2, 3, 0.1, -0.25, 1e-40, -1e-45, 1e-38, 3.4e38, -3.4e38, 1e20, Infinity, -Infinity,
    32767 / 32768, -1 / 32768, 0.99999, -0.99999, 1.0000001, 7, -7, 100, -1000, 123.456];
  for (let i = 0; i < 256; i++) {
    const k = r() % 10;
    let bitsv;
    if (i >= 192) bitsv = r();                                            // byte bất kỳ, cũng là mẫu i16 / any bytes, also i16 samples
    else if (k < 4) bitsv = fbits(SPECIAL[r() % SPECIAL.length]);
    else if (k < 8) bitsv = fbits(((r() % 20001) - 10000) / 997);
    else if (k < 9) bitsv = fbits((r() % 2001 - 1000) / 1000);
    else bitsv = [0x7fc00000, 0x7fa00001, 0xffc00000, 0xff800001][r() % 4]; // NaN
    dv.setUint32(i * 4, bitsv >>> 0, true);
  }
  return b;
})();
// băm FNV theo từng ô 4 byte của vùng kết quả 1024..2048, NaN đã gộp / FNV over 4-byte words of the output area 1024..2048, NaN folded
const VEC_CANON = `@0:1 -canonbits 127 : 127
@65 0x7FC00000 @32 0 @32 0 @65 0x7FFFFFFF @113 @65 0x7F800000 @75 @27
@11
@0:1 -vhash : 127
@0:2 127 127
@65 0x811C9DC5 @33 1 @65 1024 @33 0
@2 64 @3 64
  @32 0 @65 2048 @79 @13 1
  @32 1 @32 0 @40 2 0 @16 canonbits @115 @65 16777619 @108 @33 1
  @32 0 @65 4 @106 @33 0 @12 0
@11 @11
@32 1
@11
`;
function vecWrappers(sig, names) {
  return memHead(VFIX) + VEC_CANON + names.map(n => {
    const s = sig.get(n), P = s.params.map(t => t === 125 ? 127 : t), R = s.results.map(t => t === 125 ? 127 : t);
    const get = s.params.map((t, i) => `@32 ${i}${t === 125 ? " @190" : ""}`).join(" ");
    const fix = s.results.length ? (s.results[0] === 125 ? " @188 @16 canonbits" : "") : "";
    return `@0:1 t_${n} ${P.join(" ")} : ${[...R, 127].join(" ")}\n@16 reset ${get} @16 ${n}${fix} @16 vhash\n@11\n`;
  }).join("");
}
// Mô hình: đọc ghi f32 trên bộ nhớ byte của memRef; mỗi phép làm tròn về f32 / model: f32 access over memRef bytes, every op rounded to f32
const fr = Math.fround, fadd = (a, b) => fr(a + b), fsub = (a, b) => fr(a - b), fmul = (a, b) => fr(a * b), fdiv = (a, b) => fr(a / b);
const fmin = (a, b) => Math.min(a, b), fmax = (a, b) => Math.max(a, b);
const fnearest = x => { if (!isFinite(x) || x === 0) return x; const f = Math.floor(x), d = x - f; let r = d < 0.5 ? f : d > 0.5 ? f + 1 : (f % 2 === 0 ? f : f + 1); return r === 0 && x < 0 ? -0 : r; };
const truncSat = x => Number.isNaN(x) ? 0 : x >= 2147483647 ? 2147483647 : x <= -2147483648 ? -2147483648 : Math.trunc(x);
function vecRef(body, hasResult) {
  return memRef((rd, wr, ...args) => {
    const A = a => { a = BigInt.asUintN(32, BigInt(a)); return a; };
    const need = (a, n) => { if (A(a) + BigInt(n) > BigInt(PAGE)) throw new Oob(); return A(a); };
    const rd32 = a => { a = need(a, 4); let v = 0; for (let i = 3; i >= 0; i--) v = v * 256 + Number(rd(a + BigInt(i))); return v; };
    const wr32 = (a, v) => { a = need(a, 4); for (let i = 0; i < 4; i++) wr(a + BigInt(i), BigInt((v >>> (8 * i)) & 255)); };
    const M = {
      rf: a => ffrom(rd32(a)), wf: (a, v) => wr32(a, fbits(v)),
      rf4: a => { need(a, 16); return [0, 1, 2, 3].map(k => ffrom(rd32(A(a) + BigInt(4 * k)))); },
      wf4: (a, vs) => { need(a, 16); vs.forEach((v, k) => wr32(A(a) + BigInt(4 * k), fbits(v))); },
      ri16: a => { a = need(a, 2); const v = Number(rd(a)) | (Number(rd(a + 1n)) << 8); return v << 16 >> 16; },
      ri16x8: a => { need(a, 16); return [0, 1, 2, 3, 4, 5, 6, 7].map(k => { const p = A(a) + BigInt(2 * k); const v = Number(rd(p)) | (Number(rd(p + 1n)) << 8); return v << 16 >> 16; }); },
      wi16: (a, v) => { a = need(a, 2); wr(a, BigInt(v & 255)); wr(a + 1n, BigInt((v >> 8) & 255)); },
      wi16x8: (a, vs) => { need(a, 16); vs.forEach((v, k) => { const p = A(a) + BigInt(2 * k); wr(p, BigInt(v & 255)); wr(p + 1n, BigInt((v >> 8) & 255)); }); },
      add: (a, k) => A(A(a) + BigInt(k)),
    };
    const r = body(M, ...args.map(x => BigInt.asUintN(32, x)));
    let h = 0x811C9DC5;
    for (let a = 1024n; a < 2048n; a += 4n) { let w = rd32(a); if ((w & 0x7fffffff) >>> 0 > 0x7f800000) w = 0x7fc00000; h = Math.imul((h ^ w) >>> 0, 16777619) >>> 0; }
    return hasResult ? [Number.isNaN(r) ? 0x7fc00000n : BigInt(fbits(r)), BigInt(h)] : BigInt(h);
  }, false, VFIX);
}
// vòng 4 phần tử rồi phần lẻ, như mã @_x / 4 elements per round then the tail, like the @_x code
const chunks = (n, f4, f1, step = 4) => { let i = 0n; for (; n - i >= BigInt(step); i += BigInt(step)) f4(i); for (; i < n; i++) f1(i); };
const elemwise = op => vecRef((M, d, a, b, n) => chunks(n,
  i => { const x = M.rf4(M.add(a, 4n * i)), y = M.rf4(M.add(b, 4n * i)); M.wf4(M.add(d, 4n * i), x.map((v, k) => op(v, y[k]))); },
  i => M.wf(M.add(d, 4n * i), op(M.rf(M.add(a, 4n * i)), M.rf(M.add(b, 4n * i))))));
const unary = op => vecRef((M, d, a, n) => chunks(n,
  i => M.wf4(M.add(d, 4n * i), M.rf4(M.add(a, 4n * i)).map(op)), i => M.wf(M.add(d, 4n * i), op(M.rf(M.add(a, 4n * i))))));
const dotM = (M, a, b, n) => {
  const acc = [0, 0, 0, 0]; let s = 0, tail = false;
  chunks(n, i => { const x = M.rf4(M.add(a, 4n * i)), y = M.rf4(M.add(b, 4n * i)); for (let k = 0; k < 4; k++) acc[k] = fadd(acc[k], fmul(x[k], y[k])); },
    i => { if (!tail) { s = fadd(fadd(acc[0], acc[1]), fadd(acc[2], acc[3])); tail = true; } s = fadd(s, fmul(M.rf(M.add(a, 4n * i)), M.rf(M.add(b, 4n * i)))); });
  return tail ? s : fadd(fadd(acc[0], acc[1]), fadd(acc[2], acc[3]));
};
// mat_check: m×n×4 byte không vừa 32 bit thì bẫy vượt bộ nhớ / traps out of bounds when m×n×4 bytes do not fit 32 bits
const matCheck = (m, n) => { if (BigInt.asUintN(32, m) * BigInt.asUintN(32, n) > 1073741823n) throw new Oob(); };
const VEC = {
  vec_add: elemwise(fadd), vec_sub: elemwise(fsub), vec_mul: elemwise(fmul), vec_div: elemwise(fdiv), vec_min: elemwise(fmin), vec_max: elemwise(fmax),
  vec_abs: unary(Math.abs),
  vec_scale: vecRef((M, d, a, s, n) => { s = ffrom(s); chunks(n, i => M.wf4(M.add(d, 4n * i), M.rf4(M.add(a, 4n * i)).map(v => fmul(v, s))), i => M.wf(M.add(d, 4n * i), fmul(M.rf(M.add(a, 4n * i)), s))); }),
  vec_axpy: vecRef((M, y, x, a, n) => { a = ffrom(a); chunks(n,
    i => { const xs = M.rf4(M.add(x, 4n * i)), ys = M.rf4(M.add(y, 4n * i)); M.wf4(M.add(y, 4n * i), xs.map((v, k) => fadd(fmul(a, v), ys[k]))); },
    i => M.wf(M.add(y, 4n * i), fadd(fmul(a, M.rf(M.add(x, 4n * i))), M.rf(M.add(y, 4n * i))))); }),
  vec_fill: vecRef((M, d, v, n) => { v = ffrom(v); chunks(n, i => M.wf4(M.add(d, 4n * i), [v, v, v, v]), i => M.wf(M.add(d, 4n * i), v)); }),
  vec_dot: vecRef((M, a, b, n) => dotM(M, a, b, n), true),
  vec_sum: vecRef((M, a, n) => {
    const acc = [0, 0, 0, 0]; let s = null;
    chunks(n, i => { const x = M.rf4(M.add(a, 4n * i)); for (let k = 0; k < 4; k++) acc[k] = fadd(acc[k], x[k]); },
      i => { if (s === null) s = fadd(fadd(acc[0], acc[1]), fadd(acc[2], acc[3])); s = fadd(s, M.rf(M.add(a, 4n * i))); });
    return s === null ? fadd(fadd(acc[0], acc[1]), fadd(acc[2], acc[3])) : s;
  }, true),
  vec_norm: vecRef((M, a, n) => fr(Math.sqrt(dotM(M, a, a, n))), true),
  mat_mul: vecRef((M, d, a, b, m, k, n) => {
    matCheck(m, k); matCheck(k, n); matCheck(m, n);
    for (let i = 0n; i < m; i++) {
      let j = 0n;
      for (; n - j >= 4n; j += 4n) {
        const acc = [0, 0, 0, 0];
        for (let p = 0n; p < k; p++) { const av = M.rf(M.add(a, 4n * (i * k + p))), bv = M.rf4(M.add(b, 4n * (p * n + j))); for (let l = 0; l < 4; l++) acc[l] = fadd(acc[l], fmul(av, bv[l])); }
        M.wf4(M.add(d, 4n * (i * n + j)), acc);
      }
      for (; j < n; j++) { let s = 0; for (let p = 0n; p < k; p++) s = fadd(s, fmul(M.rf(M.add(a, 4n * (i * k + p))), M.rf(M.add(b, 4n * (p * n + j))))); M.wf(M.add(d, 4n * (i * n + j)), s); }
    }
  }),
  mat_vec: vecRef((M, d, a, x, m, n) => { matCheck(m, n); for (let i = 0n; i < m; i++) M.wf(M.add(d, 4n * i), dotM(M, M.add(a, 4n * i * n), x, n)); }),
  mat_transpose: vecRef((M, d, a, m, n) => { matCheck(m, n); for (let i = 0n; i < m; i++) for (let j = 0n; j < n; j++) M.wf(M.add(d, 4n * (j * m + i)), M.rf(M.add(a, 4n * (i * n + j)))); }),
  mat_identity: vecRef((M, d, n) => {
    matCheck(n, n);
    const bytes = BigInt.asUintN(32, n * n * 4n);
    if (BigInt.asUintN(32, d) + bytes > BigInt(PAGE)) throw new Oob();
    for (let q = 0n; q < bytes; q += 4n) M.wf(M.add(d, q), 0);
    for (let i = 0n; i < n; i++) M.wf(M.add(d, 4n * (i * n + i)), 1);
  }),
};
const clip = v => fmin(fmax(v, -1), 1), toI16 = v => truncSat(fnearest(fmul(clip(v), 32767)));
const AUDIO = {
  audio_mix: vecRef((M, d, a, b, n, ga, gb) => { ga = ffrom(ga); gb = ffrom(gb); chunks(n,
    i => { const x = M.rf4(M.add(a, 4n * i)), y = M.rf4(M.add(b, 4n * i)); M.wf4(M.add(d, 4n * i), x.map((v, k) => fadd(fmul(v, ga), fmul(y[k], gb)))); },
    i => M.wf(M.add(d, 4n * i), fadd(fmul(M.rf(M.add(a, 4n * i)), ga), fmul(M.rf(M.add(b, 4n * i)), gb)))); }),
  audio_clip: unary(clip),
  audio_peak: vecRef((M, a, n) => {
    const acc = [0, 0, 0, 0]; let s = null;
    chunks(n, i => M.rf4(M.add(a, 4n * i)).forEach((v, k) => { acc[k] = fmax(acc[k], Math.abs(v)); }),
      i => { if (s === null) s = fmax(fmax(acc[0], acc[1]), fmax(acc[2], acc[3])); s = fmax(s, Math.abs(M.rf(M.add(a, 4n * i)))); });
    return s === null ? fmax(fmax(acc[0], acc[1]), fmax(acc[2], acc[3])) : s;
  }, true),
  audio_rms: vecRef((M, a, n) => n === 0n ? 0 : fr(Math.sqrt(fdiv(dotM(M, a, a, n), fr(Number(n))))), true),
  audio_i16_to_f32: vecRef((M, d, s, n) => chunks(n,
    i => { const v = M.ri16x8(M.add(s, 2n * i)); M.wf4(M.add(d, 4n * i), v.slice(0, 4).map(x => fmul(x, 1 / 32768))); M.wf4(M.add(d, 4n * i + 16n), v.slice(4).map(x => fmul(x, 1 / 32768))); },
    i => M.wf(M.add(d, 4n * i), fmul(M.ri16(M.add(s, 2n * i)), 1 / 32768)), 8)),
  audio_f32_to_i16: vecRef((M, d, s, n) => chunks(n,
    i => { const lo = M.rf4(M.add(s, 4n * i)).map(toI16), hi = M.rf4(M.add(s, 4n * i + 16n)).map(toI16); M.wi16x8(M.add(d, 2n * i), [...lo, ...hi]); },
    i => M.wi16(M.add(d, 2n * i), toI16(M.rf(M.add(s, 4n * i)))), 8)),
};
function vecCalls(names, seed = 9090) {
  const r = rng(seed), calls = [], ri = k => BigInt(r() % k);
  const src = () => r() % 40 ? (r() % 5 ? 4n * ri(256) : ri(1024)) : [65532n, 65520n, 65536n, 0xfffffffcn, 1020n][r() % 5];
  // dst luôn chia hết cho 4: ghi NaN lệch hàng thì mẫu bit NaN tràn sang hai ô, không đưa về một mẫu được.
  // dst is always a multiple of 4: an unaligned NaN would spread its bits over two words that cannot be folded.
  const dst = () => r() % 40 ? 1024n + 4n * ri(256) : [65532n, 65520n, 65536n, 0xfffffffcn, 0n, 2044n][r() % 6];
  const len = () => r() % 20 ? ri(41) : [0n, 1n, 3n, 4n, 5n, 7n, 8n, 9n, 255n, 0x40000000n][r() % 10];
  const fsc = () => BigInt(r() % 4 ? fbits([0, -0, 1, -1, 0.5, 2, 1e-40, 3e38, Infinity, NaN, 0.3][r() % 11]) : fbits(((r() % 2001) - 1000) / 100));
  const dim = () => r() % 10 ? ri(7) : [0n, 1n, 4n, 9n][r() % 4];
  const A = {
    vec_add: () => [dst(), src(), src(), len()], vec_abs: () => [dst(), src(), len()], vec_scale: () => [dst(), src(), fsc(), len()],
    vec_axpy: () => [dst(), src(), fsc(), len()], vec_fill: () => [dst(), fsc(), len()], vec_dot: () => [src(), src(), len()], vec_sum: () => [src(), len()],
    vec_norm: () => [src(), len()], mat_mul: () => [dst(), src(), src(), dim(), dim(), dim()], mat_vec: () => [dst(), src(), src(), dim(), dim()],
    mat_transpose: () => [dst(), src(), dim(), dim()], mat_identity: () => [dst(), dim()],
    audio_mix: () => [dst(), src(), src(), len(), fsc(), fsc()], audio_clip: () => [dst(), src(), len()], audio_peak: () => [src(), len()], audio_rms: () => [src(), len()],
    audio_i16_to_f32: () => [dst(), src(), len()], audio_f32_to_i16: () => [dst(), src(), len()],
  };
  for (const k of ["vec_sub", "vec_mul", "vec_div", "vec_min", "vec_max"]) A[k] = A.vec_add;
  // Không cho dst chồng lệch lên nguồn: NaN có dấu/mẫu bit tùy máy, đọc lại một phần ô NaN đó thì ra số thường khác nhau.
  // No partial overlap of dst and a source: NaN sign/payload is up to the machine, and re-reading part of such a word gives different ordinary numbers.
  const WRITES = new Set(names.filter(n => !/dot|sum|norm|peak|rms/.test(n)));
  const PTRS = { mat_transpose: [1], vec_abs: [1], vec_scale: [1], vec_axpy: [1], vec_fill: [], mat_identity: [], audio_clip: [1], audio_i16_to_f32: [1], audio_f32_to_i16: [1] };
  const clash = (n, a) => {
    if (!WRITES.has(n)) return false;
    const dims = /^mat_/.test(n) ? a.slice(/identity/.test(n) ? 1 : /transpose/.test(n) ? 2 : 3).map(Number) : null;
    const S = dims ? Math.max(dims.reduce((x, y) => x * y, 1), Math.max(...dims) ** 2) : Number(a[n === "vec_fill" ? 2 : n === "audio_mix" ? 3 : a.length - 1]);
    const span = BigInt(Math.min(S, 1 << 20) * 4), d = a[0];
    return (PTRS[n] || [1, 2]).some(k => a[k] !== d && a[k] < d + span && d < a[k] + span);
  };
  const gen = n => { let a; do a = A[n](); while (clash(n, a)); return a; };
  for (const n of names) {
    for (let i = 0; i < 500; i++) calls.push([n, gen(n)]);
    if (!/^mat_/.test(n)) { let a; do { a = A[n](); if (a.length >= 3) a[1] = a[0]; } while (clash(n, a)); if (a.length >= 3) calls.push([n, a]); }     // dst trùng a / dst same as a
  }
  // kích thước khổng lồ: m×n×4 không vừa 32 bit phải bẫy, không được quấn chỉ số / huge sizes must trap, not wrap the index
  for (const [n, a] of [["mat_identity", [0n, 32768n]], ["mat_identity", [0n, 0xffffffffn]], ["mat_transpose", [0n, 0n, 65536n, 16384n]],
    ["mat_vec", [0n, 0n, 0n, 0x40000000n, 1n]], ["mat_mul", [0n, 0n, 0n, 70000n, 0n, 70000n]], ["mat_mul", [0n, 0n, 0n, 1n, 0x40000000n, 0n]]])
    if (names.includes(n)) calls.push([n, a]);
  return calls;
}
const VEC_NAMES = Object.keys(VEC), AUDIO_NAMES = Object.keys(AUDIO);
let VECB = null, VECCALLS = null, VECNODE = null;
const vecBuild = () => VECB || (VECB = buildWith(["vec.lenh", "audio.lenh"], sig => vecWrappers(sig, [...VEC_NAMES, ...AUDIO_NAMES])));
test("lib/vec, lib/audio: mọi hàm có trong bài thử / every function is tested", () => {
  assert.deepEqual([...sigs(LIB("vec.lenh")).keys()].filter(n => n !== "mat_check").sort(), [...VEC_NAMES].sort());   // mat_check: nội bộ / internal
  assert.deepEqual([...sigs(LIB("audio.lenh")).keys()].sort(), [...AUDIO_NAMES].sort());
});
test("lib/vec, lib/audio: Node khớp mô hình JavaScript (từng phép làm tròn f32) / Node matches the JS model", () => {
  VECCALLS = vecCalls([...VEC_NAMES, ...AUDIO_NAMES]); VECNODE = runNode(vecBuild(), VECCALLS);
  check(vecBuild(), VECCALLS, { ...VEC, ...AUDIO });
  assert.ok(VECNODE.filter(x => x === "trap oob").length > 100, "thiếu ca vượt bộ nhớ / too few out-of-bounds cases");
});
test("lib/vec, lib/audio: ARM64 ra giống hệt Node / ARM64 matches Node", { skip: LLVM ? false : "thiếu clang hoặc ld.lld / needs clang and ld.lld", timeout: 900000 }, (t) => {
  if (!VECCALLS) { VECCALLS = vecCalls([...VEC_NAMES, ...AUDIO_NAMES]); VECNODE = runNode(vecBuild(), VECCALLS); }
  ARM_CALLS = 0;
  checkArm(vecBuild(), VECCALLS, VECNODE);
  t.diagnostic(`ARM64: ${ARM_CALLS} lệnh gọi / calls`);
});
test("lib/vec, lib/audio: x86-64 ra giống hệt Node / x86-64 matches Node", { skip: X64_SKIP, timeout: 600000 }, (t) => {
  if (!VECCALLS) { VECCALLS = vecCalls([...VEC_NAMES, ...AUDIO_NAMES]); VECNODE = runNode(vecBuild(), VECCALLS); }
  checkX64(vecBuild(), VECCALLS, VECNODE, t);
});

// ================= lib/big.lenh (sinh bởi tools/tao-so-lon.js / generated by tools/tao-so-lon.js) =================
// Bộ nhớ: 0..2047 là 64 ô số 32 byte, 2048..8191 là chữ để đọc, 8192..10239 là chỗ ghi; chỗ ghi và 256 byte cuối trang (chỗ thử mép) được xoá trước mỗi lệnh gọi.
// Hàm ghi trả thêm băm FNV của vùng nó ghi, rộng thêm 8 byte mỗi bên để thấy ghi lạc.
// Memory: 0..2047 holds 64 number slots of 32 bytes, 2048..8191 strings to parse, 8192..10239 the output area; it and the last 256 bytes of the page (edge tests) are cleared before each call.
// Writing functions also return an FNV hash of the range they write, widened by 8 bytes on each side to catch stray writes.
const BIG_W = [128, 160, 256];
const BIG = (() => {
  const r = rng(160160), b = new Uint8Array(8192), slots = [];
  const put = (k, v) => { for (let i = 0; i < 32; i++) b[32 * k + i] = Number((v >> BigInt(8 * i)) & 0xffn); };
  const rnd = bytes => { let v = 0n; for (let i = 0; i < bytes; i++) v |= BigInt(r() & 255) << BigInt(8 * i); return v; };
  const vals = [0n, 1n, (1n << 256n) - 1n, 2n, 10n, 0xffffffffn, 1n << 32n, (1n << 64n) - 1n, 1n << 64n, 1000000000n, 999999999n, 10n ** 18n];
  for (const w of BIG_W) vals.push(1n << BigInt(w - 1), (1n << BigInt(w - 1)) - 1n, (1n << BigInt(w - 1)) + 1n, (1n << BigInt(w)) - 1n, (1n << BigInt(w)) - 2n,
    ((1n << BigInt(w)) - 1n) ^ 0xffffffffn, 1n << BigInt(w - 32), 10n ** BigInt(Math.floor((w - 1) * Math.log10(2))));
  while (vals.length < 64) {
    const k = r() % 5;
    vals.push(k === 0 ? rnd(32) : k === 1 ? BigInt(r()) : k === 2 ? (1n << BigInt(r() % 256)) | (1n << BigInt(r() % 256)) : k === 3 ? rnd(1 + r() % 31) : (((1n << 256n) - 1n) ^ rnd(r() % 32)));
  }
  vals.forEach((v, k) => { put(k, v); slots.push(32 * k); });
  // chữ / strings
  const toks = new Set(["", "0", "1", "-0", "+0", "+", "-", "00000000000000000000000000000000000000000000000000000000000000000000000000000000000000007",
    "12a3", " 12", "12 ", "-12", "+99", "0x10", "ff", "FF", "fFfF", "g", "deadBEEF", "1_000", "٣"]);
  for (const w of BIG_W) {
    const W = BigInt(w);
    for (const v of [(1n << W) - 1n, 1n << W, (1n << W) + 1n, (1n << (W - 1n)) - 1n, 1n << (W - 1n), (1n << (W - 1n)) + 1n, rnd(w / 8) >> 3n, 10n ** BigInt(Math.floor(w * Math.log10(2)))]) {
      toks.add(v.toString()); toks.add("-" + v.toString()); toks.add(v.toString(16)); toks.add("000" + v.toString(16));
    }
    toks.add("+" + ((1n << (W - 1n)) - 1n)); toks.add("+" + (1n << (W - 1n))); toks.add(((1n << W) - 1n).toString(16).toUpperCase());
    toks.add("1" + "0".repeat(w / 4));                                    // một chữ số hex quá dài / one hex digit too many
    toks.add("0".repeat(w / 4 + 5) + "1");
  }
  const at = []; let p = 2048;
  for (const t of toks) { const e = new TextEncoder().encode(t); assert.ok(p + e.length <= 8192, "hết chỗ chữ / out of string space"); b.set(e, p); at.push([p, e.length]); p += e.length; }
  return { fix: b, slots, at };
})();
const bigHead = () => `@0:5 1\n@0:11:1 ${Array.from(BIG.fix).join(" ")}\n` +
  `@0:1 -reset\n@65 0 @65 0 @65 8192 @252:8 0 @65 8192 @65 0 @65 2048 @252:11 @65 65280 @65 0 @65 256 @252:11\n@11\n` +
  // (p, n, h) băm FNV các byte [p-8, p+n+8) cắt trong [0, 65536) / FNV over [p-8, p+n+8) clipped to [0, 65536)
  `@0:1 -hr 127 127 127 : 127\n@0:2 127\n@32 0 @65 8 @107 @65 0 @32 0 @65 8 @79 @27 @33 3 @32 0 @32 1 @106 @65 8 @106 @33 1 @32 1 @65 65536 @32 1 @65 65536 @77 @27 @33 1\n` +
  `@2 64 @3 64 @32 3 @32 1 @79 @13 1 @32 2 @32 3 @45 0 0 @115 @65 16777619 @108 @33 2 @32 3 @65 1 @106 @33 3 @12 0 @11 @11 @32 2\n@11\n`;
// đầu ra của từng hàm: [chỉ số tham số, số byte hoặc "ret" (số byte là kết quả)] / outputs: [param index, bytes or "ret"]
function bigOuts(name, w) {
  const n = w / 32, op = name.slice(name.indexOf("_") + 1);
  if (/^(low64|is_zero|cmp|clz|ctz|popcnt|dec_core)$/.test(op)) return [];
  if (op === "divmod") return [[0, 4 * n], [1, 4 * n]];
  if (op === "mul_wide") return [[0, 8 * n]];
  if (op === "to_hex" || op === "to_dec") return [[0, "ret"]];
  return [[0, 4 * n]];
}
const BIG_NAMES = [...sigs(LIB("big.lenh")).keys()].filter(n => !/_dec_core$/.test(n));
const bigWidth = n => Number(/^[ui](\d+)_/.exec(n)[1]);
function bigWrappers(sig) {
  return bigHead() + BIG_NAMES.map(n => {
    const s = sig.get(n), outs = bigOuts(n, bigWidth(n)), get = s.params.map((_, i) => `@32 ${i}`).join(" "), P = s.params.length;
    if (!outs.length) return `@0:1 t_${n} ${s.params.join(" ")} : ${s.results.join(" ")}\n@16 reset ${get} @16 ${n}\n@11\n`;
    const keep = s.results.length ? `@33 ${P} @32 ${P} ` : "";
    const hs = outs.map(([i, sz]) => `@32 ${i} ${sz === "ret" ? `@32 ${P}` : `@65 ${sz}`} @32 ${P + 1} @16 hr @33 ${P + 1}`).join(" ");
    return `@0:1 t_${n} ${s.params.join(" ")} : ${[...s.results, 127].join(" ")}\n@0:2 ${s.results.length ? s.results[0] : 127} 127\n` +
      `@65 0x811C9DC5 @33 ${P + 1} @16 reset ${get} @16 ${n} ${keep}${hs} @32 ${P + 1}\n@11\n`;
  }).join("");
}
// mô hình JS / JS model
function bigModel(name) {
  const w = bigWidth(name), n = w / 32, W = BigInt(w), M = (1n << W) - 1n, op = name.slice(name.indexOf("_") + 1), signed = name[0] === "i";
  const outs = bigOuts(name, w);
  return (...args) => {
    const m = new Uint8Array(PAGE); m.set(BIG.fix);
    const at = a => { a = Number(a); if (a >= PAGE) throw new Oob(); return a; };   // không quấn 32 bit, như WASM / no 32-bit wrap, like WASM
    const rb = a => BigInt(m[at(a)]), wb = (a, v) => { m[at(a)] = Number(BigInt(v) & 0xffn); };
    const word = (p, k) => { const a = BigInt.asUintN(32, p) + 4n * BigInt(k); let v = 0n; for (let i = 3; i >= 0; i--) v = (v << 8n) | rb(a + BigInt(i)); return v; };
    const get = p => { let v = 0n; for (let k = 0; k < n; k++) v |= word(p, k) << BigInt(32 * k); return v; };
    const put = (p, v, words = n) => { v = BigInt.asUintN(32 * words, v); for (let i = 0; i < 4 * words; i++) wb(BigInt.asUintN(32, p) + BigInt(i), v >> BigInt(8 * i)); };
    const sv = v => BigInt.asIntN(w, v);
    const str = (p, len) => { let s = ""; for (let i = 0n; i < len; i++) s += String.fromCharCode(Number(rb(BigInt.asUintN(32, p) + i))); return s; };
    const wstr = (p, s) => { for (let i = 0; i < s.length; i++) wb(BigInt.asUintN(32, p) + BigInt(i), s.charCodeAt(i)); return BigInt(s.length); };
    const [A, B, C, D] = args.map(BigInt);
    let r;
    try {
      switch (op) {
        case "zero": put(A, 0n); break;
        case "copy": put(A, get(B)); break;
        case "from_u64": put(A, BigInt.asUintN(64, B)); break;
        case "from_i64": put(A, BigInt.asIntN(64, B)); break;
        case "low64": { let v = 0n; for (let i = 7; i >= 0; i--) v = (v << 8n) | rb(BigInt.asUintN(32, A) + BigInt(i)); r = v; break; }
        case "is_zero": r = get(A) === 0n ? 1n : 0n; break;
        case "add": { const s = get(B) + get(C); r = s >> W; put(A, s); break; }
        case "sub": { const s = get(B) - get(C); r = s < 0n ? 1n : 0n; put(A, s); break; }
        case "neg": put(A, -get(B)); break;
        case "cmp": r = 0n; for (let k = n - 1; k >= 0; k--) {
          let x = word(A, k), y = word(B, k);
          if (signed && k === n - 1) { x = BigInt.asIntN(32, x); y = BigInt.asIntN(32, y); }
          if (x !== y) { r = x > y ? 1n : -1n; break; }
        } break;
        case "and": put(A, get(B) & get(C)); break;
        case "or": put(A, get(B) | get(C)); break;
        case "xor": put(A, get(B) ^ get(C)); break;
        case "not": put(A, ~get(B)); break;
        case "shl": { const v = get(B), s = BigInt.asUintN(32, C); put(A, s >= W ? 0n : v << s); break; }
        case "shr": { const v = get(B), s = BigInt.asUintN(32, C); put(A, signed ? sv(v) >> (s >= W ? W : s) : (s >= W ? 0n : v >> s)); break; }
        case "clz": r = BigInt(w); for (let k = n - 1; k >= 0; k--) { const x = word(A, k); if (x) { r = BigInt(32 * (n - 1 - k) + Math.clz32(Number(x))); break; } } break;
        case "ctz": r = BigInt(w); for (let k = 0; k < n; k++) { const x = word(A, k); if (x) { let c = 0; while (!((x >> BigInt(c)) & 1n)) c++; r = BigInt(32 * k + c); break; } } break;
        case "popcnt": r = BigInt([...get(A).toString(2)].filter(c => c === "1").length); break;
        case "mul": put(A, get(B) * get(C)); break;
        case "mul_wide": put(A, get(B) * get(C), 2 * n); break;
        case "divmod": { const b = get(D), a = get(C); if (b === 0n) return "trap div0"; put(A, a / b); put(B, a % b); break; }
        case "to_hex": { const v = get(B); r = wstr(A, v.toString(16)); break; }
        case "to_dec": { const v = get(B); r = wstr(A, (signed ? sv(v) : v).toString()); break; }
        case "from_hex": case "from_dec": {
          const s = str(B, C), re = op === "from_hex" ? /^[0-9a-fA-F]+$/ : signed ? /^[+-]?[0-9]+$/ : /^[0-9]+$/;
          let v = re.test(s) ? BigInt((op === "from_hex" ? "0x" : "") + (s[0] === "+" ? s.slice(1) : s)) : null;
          if (v !== null && (signed ? v < -(1n << (W - 1n)) || v >= 1n << (W - 1n) : v > M)) v = null;
          put(A, v === null ? 0n : v); r = v === null ? 0n : 1n; break;
        }
        default: throw new Error("thiếu mô hình / no model: " + name);
      }
    } catch (e) { if (e instanceof Oob) return "trap oob"; throw e; }
    if (!outs.length) return r;
    let h = 0x811C9DC5n;
    for (const [i, sz] of outs) {
      const p = Number(BigInt.asUintN(32, args[i])), len = sz === "ret" ? Number(r) : sz;
      for (let a = Math.max(0, p - 8); a < Math.min(PAGE, p + len + 8); a++) h = u32((h ^ BigInt(m[a])) * 16777619n);
    }
    return r === undefined ? h : [r, h];
  };
}
function bigCalls(seed = 256160) {
  const r = rng(seed), calls = [];
  const slot = () => BigInt(BIG.slots[r() % 64]);
  for (const name of BIG_NAMES) {
    const w = bigWidth(name), n = w / 32, op = name.slice(name.indexOf("_") + 1), outB = /mul_wide|to_hex/.test(op) ? 8 * n : /to_dec/.test(op) ? 96 : 4 * n;
    const edge = sz => [BigInt(PAGE - sz), BigInt(PAGE - sz + 4), BigInt(PAGE), 0xfffffffcn][r() % 4];
    const src = () => r() % 30 ? slot() : edge(4 * n);
    const dst = () => { const k = r() % 30; return k === 0 ? edge(outB) : k < 6 ? slot() : BigInt(8192 + 32 * (r() % (64 - outB / 32))); };
    const sh = () => BigInt(r() % 3 ? r() % (w + 40) : [0, 1, 31, 32, 33, 63, 64, w - 1, w, w + 1, w + 32, 0x7fffffff, 0x80000000, 0xffffffff][r() % 14]);
    const tok = () => { const [p, len] = BIG.at[r() % BIG.at.length]; return r() % 6 ? [BigInt(p), BigInt(len)] : [BigInt(p), BigInt(r() % (len + 1))]; };
    const mk = () => {
      switch (op) {
        case "zero": return [dst()];
        case "copy": case "neg": case "not": return [dst(), src()];
        case "from_u64": case "from_i64": return [dst(), V64[r() % V64.length]];
        case "low64": case "is_zero": case "clz": case "ctz": case "popcnt": return [src()];
        case "cmp": return r() % 8 ? [src(), src()] : (s => [s, s])(src());
        case "add": case "sub": case "and": case "or": case "xor": case "mul": case "mul_wide": return [dst(), src(), src()];
        case "shl": case "shr": return [dst(), src(), sh()];
        case "divmod": { const q = dst(); let rr = dst(); if (rr === q) rr = BigInt(8192 + 32 * 62); return [q, rr, src(), src()]; }
        case "to_hex": case "to_dec": {   // out không được chồng lên a / out must not overlap a
          const a = src(); let d = dst();
          if (d + BigInt(outB) > a && d < a + BigInt(4 * n)) d = BigInt(8192 + 32 * (r() % (64 - outB / 32)));
          return [d, a];
        }
        case "from_hex": case "from_dec": return [dst(), ...tok()];
      }
    };
    const N = /from_(hex|dec)/.test(op) ? 600 : 260;
    for (let i = 0; i < N; i++) calls.push([name, mk()]);
    if (/from_(hex|dec)/.test(op)) for (const [p, len] of BIG.at) calls.push([name, [8192n, BigInt(p), BigInt(len)]]);   // mọi chữ nguyên vẹn / every whole string
    if (/^(add|sub|mul|and|xor|shl|shr|neg|not|copy|divmod)$/.test(op)) { const a = mk(); a[1] = a[0] = slot(); calls.push([name, a]); }   // dst trùng a / dst is a
  }
  return calls;
}
let BIGB = null, BIGCALLS = null, BIGNODE = null;
const bigBuild = () => BIGB || (BIGB = buildWith(["big.lenh"], sig => bigWrappers(sig)));
const BIG_REF = Object.fromEntries(BIG_NAMES.map(n => [n, bigModel(n)]));

test("lib/big: tệp đã commit khớp y đầu ra tools/tao-so-lon.js / the committed file equals the generator output", () => {
  const fresh = cp.execFileSync(process.execPath, [path.join(ROOT, "tools", "tao-so-lon.js")]).toString();
  assert.ok(fresh === LIB("big.lenh"), "lib/big.lenh khác đầu ra script, chạy lại: node tools/tao-so-lon.js > lib/big.lenh");
  assert.equal(BIG_NAMES.length, 30 * BIG_W.length);
  const r = cp.spawnSync(process.execPath, [path.join(ROOT, "tools", "tao-so-lon.js"), "100"]);
  assert.equal(r.status, 1, "số bit không phải bội 32 phải bị từ chối / a width that is not a multiple of 32 must be refused");
});
test("lib/big: mọi hàm có trong bài thử / every function is tested", () => {
  BIGCALLS = BIGCALLS || bigCalls();
  const seen = new Set(BIGCALLS.map(c => c[0]));
  assert.deepEqual(BIG_NAMES.filter(n => !seen.has(n)), []);
});
test("lib/big: Node khớp BigInt (kể cả tràn, bẫy, chữ hỏng) / Node matches BigInt, overflow, traps and bad strings included", () => {
  BIGCALLS = BIGCALLS || bigCalls();
  BIGNODE = check(bigBuild(), BIGCALLS, BIG_REF);
  const kinds = BIGNODE.filter(x => x.startsWith("trap")).reduce((o, x) => (o[x] = (o[x] || 0) + 1, o), {});
  assert.ok(kinds["trap oob"] > 100 && kinds["trap div0"] > 0, JSON.stringify(kinds));
  const one = (n, ...a) => runNode(bigBuild(), [[n, a]])[0];
  const tokAt = s => { const i = [...new Set(BIG.at.map((_, k) => k))].find(k => { const [p, l] = BIG.at[k]; return new TextDecoder().decode(BIG.fix.subarray(p, p + l)) === s; }); assert.ok(i !== undefined, s); return BIG.at[i]; };
  // 2^160 - 1 vừa, 2^160 tràn / fits, overflows
  assert.match(one("u160_from_dec", 8192, ...tokAt(((1n << 160n) - 1n).toString())), /^1,/);
  assert.match(one("u160_from_dec", 8192, ...tokAt((1n << 160n).toString())), /^0,/);
  assert.match(one("i160_from_dec", 8192, ...tokAt("-" + (1n << 159n).toString())), /^1,/);
  assert.match(one("i160_from_dec", 8192, ...tokAt((1n << 159n).toString())), /^0,/);
});
test("lib/big: ARM64 ra giống hệt Node / ARM64 matches Node", { skip: LLVM ? false : "thiếu clang hoặc ld.lld / needs clang and ld.lld", timeout: 900000 }, (t) => {
  if (!BIGNODE) { BIGCALLS = BIGCALLS || bigCalls(); BIGNODE = runNode(bigBuild(), BIGCALLS); }
  ARM_CALLS = 0;
  checkArm(bigBuild(), BIGCALLS, BIGNODE);
  t.diagnostic(`ARM64: ${ARM_CALLS} lệnh gọi / calls`);
});
test("lib/big: x86-64 ra giống hệt Node / x86-64 matches Node", { skip: X64_SKIP, timeout: 900000 }, (t) => {
  if (!BIGNODE) { BIGCALLS = BIGCALLS || bigCalls(); BIGNODE = runNode(bigBuild(), BIGCALLS); }
  checkX64(bigBuild(), BIGCALLS, BIGNODE, t);
});

// ================= thử ngẫu nhiên hàng loạt / bulk random testing =================
// Chạy lại mọi bộ sinh lệnh gọi với nhiều hạt giống khác, so Node với mô hình JavaScript/BigInt và kiểm mọi hợp đồng.
// Mỗi hạt giống cho cùng một dãy lệnh gọi, nên lỗi nào cũng lặp lại được: ATX_HAT=hạt đầu, ATX_SO_HAT=số hạt (mặc định 10).
// Reruns every call generator with other seeds, compares Node with the JavaScript/BigInt models and checks every contract.
// A seed always gives the same calls, so any failure can be replayed: ATX_HAT=first seed, ATX_SO_HAT=number of seeds (default 10).
const FUZZ_FIRST = Number(process.env.ATX_HAT || 1), FUZZ_N = Number(process.env.ATX_SO_HAT || 10);
function fuzzInput(r) {   // chữ ngẫu nhiên ghép từ mảnh dễ gây lỗi / random text from tricky pieces
  const P = ["", " ", "\t", "\n", "\r\n", "-", "+", "0", "00", "9", "42", "18446744073709551615", "18446744073709551616", "9223372036854775808",
    "-9223372036854775808", "4294967295", "4294967296", "2147483648", "abc", "Tiếng Việt", "😀", "\xff", "\v", "\f", "x".repeat(300)];
  const parts = []; const n = r() % 200;
  for (let i = 0; i < n; i++) parts.push(r() % 4 ? P[r() % P.length] : String.fromCharCode(r() % 256));
  return r() % 5 ? Buffer.from(parts.join(""), "latin1") : Buffer.from(Array.from({ length: r() % 6000 }, () => r() & 255));
}
test(`thử ngẫu nhiên: ${FUZZ_N} hạt giống từ ${FUZZ_FIRST}, mọi hàm, Node khớp mô hình và hợp đồng / bulk random: every function, Node matches the models and contracts`, { timeout: 3600000 }, (t) => {
  let calls = 0, progs = 0;
  for (let seed = FUZZ_FIRST; seed < FUZZ_FIRST + FUZZ_N; seed++) {
    const runs = [[mathBuild(), mathCalls(seed), MATH], [memBuild(), memCalls(seed), MEM], [strBuild(), strCalls(seed), STRF],
      [allocBuild(), allocCalls(seed), allocModel()], [vecBuild(), vecCalls([...VEC_NAMES, ...AUDIO_NAMES], seed), { ...VEC, ...AUDIO }],
      [bigBuild(), bigCalls(seed), BIG_REF]];
    for (const [b, cs, ref] of runs) {
      try { check(b, cs, ref); } catch (e) { e.message = `hạt giống / seed ${seed}: ${e.message}`; throw e; }
      calls += cs.length;
    }
    // io: chương trình WASI với đầu vào ngẫu nhiên / io: WASI programs on random input
    const r = rng(seed * 7919), bad = [];
    for (let i = 0; i < 4; i++) {
      const inp = fuzzInput(r), cap = 1 + r() % 50;
      for (const [name, prog, want] of [[`lines${cap}`, IO_PROGS.lines10(cap), IO_MODEL.lines10(inp, cap)], [`tokens${cap}`, IO_PROGS.tokens(cap), IO_MODEL.tokens(inp, cap).out],
        ["i64", IO_PROGS.i64(), IO_MODEL.num(inp, true)], ["u64", IO_PROGS.u64(), IO_MODEL.num(inp, false)], ["bytes", IO_PROGS.bytes(), IO_MODEL.bytes(inp)]]) {
        const got = ioNode(ioBuild(prog), inp); progs++;
        if (got.code !== 7 || !got.stdout.equals(want)) bad.push(`hạt giống / seed ${seed}, ${name}, đầu vào / input ${inp.length} byte`);
      }
    }
    assert.deepEqual(bad.slice(0, 5), [], `${bad.length} chương trình io sai / io programs wrong`);
  }
  // mọi hàm có hợp đồng đều được kiểm thật (pre đúng) / every function with a contract was really checked (pre held)
  const never = [...CONTRACTS.keys()].filter(n => CONTRACTS.get(n).src.length && !HD.EXEMPT.test(n) && !HD.EXEMPT_FILES.has(CONTRACTS.get(n).file) && !(CSTAT.get(n) || {}).held);
  assert.deepEqual(never, [], "hàm có hợp đồng mà chưa lần nào được kiểm / functions whose contract was never exercised");
  const held = [...CSTAT.values()].reduce((s, v) => s + v.held, 0);
  t.diagnostic(`${calls} lệnh gọi, ${progs} chương trình io, ${held} lần hợp đồng đạt / calls, io programs, contract checks passed`);
});


test("kiểm tĩnh: cố ý cài lỗi (chia có dấu cho -1, @12 trong khối lồng không ra khỏi vòng) đều bị bắt / static check catches planted faults", () => {
  const KT = require("../tools/kiem-tinh.js");
  const f = src => KT.scan(src, "thu.lenh").found;
  assert.match(f("@0:1 a : 127\n@32 0 @65 -1 @109\n@11").join("\n"), /chia0/);                                  // i32.div_s MIN / -1 bẫy
  assert.match(f("@0:1 a : 126\n@32 0 @66 -1 @127\n@11").join("\n"), /chia0/);                                  // i64.div_s MIN / -1 bẫy
  assert.deepEqual(f("@0:1 a : 127\n@32 0 @65 -1 @111\n@11"), []);                                            // rem_s MIN % -1 = 0, không bẫy
  assert.deepEqual(f("@0:1 a : 127\n@32 0 @65 3 @109\n@11"), []);
  assert.match(f("@0:1 a\n@3 64\n@2 64 @65 0 @40 2 0 @26 @12 1 @11\n@12 0\n@11\n@11").join("\n"), /vong/);       // @12 1 chỉ quay lại vòng
  assert.deepEqual(f("@0:1 a\n@2 64 @3 64\n@65 0 @40 2 0 @26 @12 1\n@11 @11\n@11"), []);                       // @12 1 ra khỏi vòng thật
});
