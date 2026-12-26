// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// luong-tu/, giai-ma/, hien-thi/ dịch ra mã máy: cùng dãy lệnh gọi phải ra từng bit như WebAssembly của Node, trên x86-64
// (chạy thẳng) và ARM64 (chạy thẳng trên chip, hay qemu nếu có, không thì bộ giả lập). giai-ma/ còn chạy trên lõi Verilog.
// The side projects compiled to machine code: the same calls must match Node bit for bit on x86-64 (native) and ARM64
// (native on a chip, qemu if present, else the emulator). giai-ma/ also runs on the Verilog core.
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
const X = require("../src/x64.js");
const G = require("../tools/gia-lap-arm64.js");
const { Rng } = require("../luong-tu/tham-chieu.js");
const V = require("../verilog/chay.js");

const read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const has = c => { try { cp.execFileSync(c, ["--version"], { stdio: "ignore" }); return true; } catch { return false; } };
const LINUX = process.platform === "linux", CHIP = LINUX && process.arch === "arm64";
const QEMU = CHIP ? null : ["qemu-aarch64-static", "qemu-aarch64"].find(has) || null;
const HOW = CHIP ? "chip ARM64 thật / real ARM64 chip" : QEMU ? "qemu" : "bộ giả lập / emulator";
const LLVM = has("clang") && has("ld.lld");
const SKIP_ARM = LLVM ? false : "thiếu clang hoặc ld.lld / needs clang and ld.lld";
const SKIP_X64 = SKIP_ARM || (LINUX && process.arch === "x64" ? false : "cần Linux x86-64 / needs Linux x86-64");
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "atx-phu-")); let nTmp = 0;
test.after(() => fs.rmSync(TMP, { recursive: true, force: true }));

function linkArm(asm) {
  const p = path.join(TMP, "a" + nTmp++); fs.writeFileSync(p + ".s", asm);
  cp.execFileSync("clang", ["--target=aarch64-linux-gnu", "-c", p + ".s", "-o", p + ".o"]);
  cp.execFileSync("ld.lld", ["-static", "-e", "_start", p + ".o", "-o", p]);
  return p;
}
const done = q => { assert.ok(!q.error && !q.signal, `không chạy được / failed to run: ${q.error || q.signal}`); return { code: q.status, out: q.stdout }; };
const native = (f, args, input) => done(cp.spawnSync(f, args, { input, env: {}, maxBuffer: 1 << 28 }));
const TARGETS = {
  "x86-64": { skip: SKIP_X64, how: "chạy thẳng / native", build: (b, mode) => { const c = X.compile(b, { mode }), d = path.join(TMP, "x" + nTmp++); fs.mkdirSync(d); return [c, X.link(c.asm, "linux", d)]; }, run: native },
  "ARM64": {
    skip: SKIP_ARM, how: HOW, build: (b, mode) => { const c = A.compile(b, { mode }); return [c, linkArm(c.asm)]; },
    run: (f, args, input) => CHIP ? native(f, args, input) : QEMU ? native(QEMU, [f, ...args], input)
      : (r => ({ code: r.code, out: Buffer.from(r.stdout) }))(G.run(fs.readFileSync(f), { args: [f, ...args], stdin: input, maxSteps: 4e9 })),
  },
};
const dv = new DataView(new ArrayBuffer(8));
const toBits = (v, t) => t === 124 ? (dv.setFloat64(0, v), dv.getBigUint64(0)) : BigInt.asUintN(t === 126 ? 64 : 32, BigInt(v));

// Mọi lệnh gọi chạy trong một tiến trình, giữ trạng thái giữa các lệnh. / All calls share one process, so state is kept.
function callsMatch(bytes, calls, T) {
  const [c, exe] = T.build(bytes, "goi"), S = c.wide ? 16 : 8, e = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports;
  const fn = new Map(c.funcs.filter(f => f.name).map(f => [f.name, f])), want = [], input = [];
  for (const [name, ...args] of calls) {
    const f = fn.get(name), buf = Buffer.alloc(8 + S * args.length);
    buf.writeBigUInt64LE(BigInt(f.index), 0);
    args.forEach((a, i) => buf.writeBigUInt64LE(toBits(a, f.params[i]), 8 + S * i));
    input.push(buf);
    const r = e[name](...args); want.push(f.results.length ? toBits(r, f.results[0]) : null);
  }
  const r = T.run(exe, [], Buffer.concat(input));
  assert.equal(r.code, 0);
  let pos = 0; const bad = [];
  calls.forEach((call, i) => {
    const t = fn.get(call[0]).results[0]; pos += 8;
    if (want[i] === null) return;
    const got = BigInt.asUintN(t === 127 ? 32 : 64, r.out.readBigUInt64LE(pos)); pos += S;
    if (got !== want[i]) bad.push(`#${i} ${call.join(" ")}: ${got} ≠ Node ${want[i]}`);
  });
  assert.equal(pos, r.out.length);
  assert.deepEqual(bad.slice(0, 5), [], `${bad.length} khác / differ`);
}
function quantumCalls(seed, circuits, gates) {
  const g = new Rng(seed), k = n => Math.floor(g.next() * n), out = [];
  for (let c = 0; c < circuits; c++) {
    const n = 2 + k(4);
    out.push(["q_init", n], ["noise_seed", k(1e9)]);
    for (let i = 0; i < gates; i++) {
      const q = k(n), b = (q + 1 + k(n - 1)) % n, p = g.next(), p2 = g.next(), T1 = 1 + 50 * p2;
      out.push([["h", q], ["x", q], ["y", q], ["z", q], ["s", q], ["t", q], ["rz", q, 40 * p - 20], ["cnot", q, b], ["noise", q, p * 0.3, p2 * 0.3], ["noise_pauli", q, p / 4, p2 / 4, 0.1],
        ["noise_idle", q, 20 * p, T1, T1], ["measure", q], ["measure_noisy", q, p, p2], ["noise2", q, b, p], ["damp", q, p], ["noise_t1t2", q, 20 * p, T1, 1.5 * T1]][k(16)]);
    }
    for (let i = 0; i < 2 ** n; i++) out.push(["prob", i]);
    for (let q = 0; q < n; q++) out.push(["prob1", q]);
    out.push(["total_prob"], ["rand"], ["thermal_p1", 5e9, 0.01 + g.next()], ["q_sin", 1e3 * g.next()], ["q_exp", -5 * g.next()]);
  }
  return out;
}
const SURF = [0b000011011, 0b110110000, 0b001001000, 0b000000110];          // vài hàng bất kỳ, chỉ để so máy / arbitrary rows, only to compare machines
function decoderCalls(seed, count) {
  const g = new Rng(seed), out = SURF.map((r, i) => ["mw_row", i, r]);
  const big = bits => { let v = 0n; for (let i = 0; i < bits; i++) v |= BigInt(g.next() < 0.3 ? 1 : 0) << BigInt(i); return v; };
  for (let i = 0; i < count; i++) {
    const d = 3 + 2 * Math.floor(g.next() * 31);
    out.push(["rep_decode", d, BigInt.asIntN(64, big(d - 1))], ["mw_syndrome", 4, Math.floor(g.next() * 512)]);
    if (i % 10 === 0) out.push(["mw_decode", 9, 4, Math.floor(g.next() * 16)]);
  }
  return out;
}

const LT = assemble(read("luong-tu/luong-tu.lenh")).bytes, GM = assemble(read("giai-ma/giai-ma.lenh")).bytes;
for (const [name, T] of Object.entries(TARGETS)) {
  test(`luong-tu/ trên ${name} khớp Node từng bit / matches Node bit for bit`, { skip: T.skip }, t => {
    const calls = quantumCalls(2026, 60, 60); callsMatch(LT, calls, T); t.diagnostic(`${T.how}: ${calls.length} lệnh gọi / calls`);
  });
  test(`giai-ma/ trên ${name} khớp Node / matches Node`, { skip: T.skip }, t => {
    const calls = decoderCalls(7, 400); callsMatch(GM, calls, T); t.diagnostic(`${T.how}: ${calls.length} lệnh gọi / calls`);
  });
  test(`hien-thi/ đường 2 trên ${name}: từng byte như Node / path 2 output byte for byte`, { skip: T.skip }, t => {
    const bytes = assemble(join({ name: "life-tty", text: read("hien-thi/life-tty.lenh") }, [{ name: "life-loi", text: read("hien-thi/life-loi.lenh") }]).text).bytes;
    const [, exe] = T.build(bytes, "wasi"), f = path.join(TMP, "node-out"), { WASI } = require("node:wasi");
    for (const args of [["12", "0", "7"], ["3", "1", "1"], ["x"]]) {
      const fd = fs.openSync(f, "w"), w = new WASI({ version: "preview1", args: ["life-tty", ...args], env: {}, stdout: fd, stderr: fd, returnOnExit: true });
      const code = w.start(new WebAssembly.Instance(new WebAssembly.Module(bytes), w.getImportObject())); fs.closeSync(fd);
      const r = T.run(exe, args, Buffer.alloc(0));
      assert.equal(r.code, code);
      if (code === 0) assert.equal(Buffer.compare(r.out, fs.readFileSync(f)), 0, args.join(" "));
    }
    t.diagnostic(T.how);
  });
  test(`${name}: bài so bắt được bản hỏng / the comparison catches a broken build`, { skip: T.skip }, () => {
    const src = read("giai-ma/giai-ma.lenh"), from = "@32 4 @32 5 @133 @33 4"; assert.equal(src.split(from).length, 2);
    const broken = assemble(src.replace(from, "@32 4 @32 5 @131 @33 4")).bytes;
    assert.throws(() => callsMatch(GM, decoderCalls(7, 40), { ...T, build: (_, m) => T.build(broken, m) }), /khác \/ differ/);
  });
}

test("giai-ma/ trên lõi Verilog khớp Node / on the Verilog core matches Node", { skip: V.hasTool("iverilog") && V.hasTool("vvp") ? false : "chưa cài Icarus Verilog / Icarus Verilog not installed" }, t => {
  const T = { rep_decode: ["i32", "i64"], mw_row: ["i32", "i32"], mw_syndrome: ["i32", "i32"], mw_decode: ["i32", "i32", "i32"] };
  // mw_decode vét cạn 2^n nên chỉ lấy n = 5 cho mô phỏng nhịp / brute force over 2^n, so n = 5 for clocked simulation
  const calls = decoderCalls(3, 60).map(c => c[0] === "mw_decode" ? ["mw_decode", 5, 4, c[3]] : c).map(([ham, ...a]) => ({ ham, args: a.map(String), wargs: a.map((v, i) => `${T[ham][i]}:${v}`) }));
  const r = V.compareAll(V.build(), [{ ten: "giai-ma", bytes: GM, longTay: true, calls }]);
  assert.deepEqual(r.lech, []); assert.deepEqual(r.boQuaCa, {}); assert.equal(r.khop, calls.length);
  t.diagnostic(`${r.khop} lệnh gọi / calls`);
});
