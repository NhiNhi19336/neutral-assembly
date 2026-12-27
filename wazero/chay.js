// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Cùng tệp .wasm ghép từ @_x, cùng dãy lệnh gọi, chạy trên Node và trên wazero (Go); phải giống từng bit.
// The same .wasm built from @_x and the same calls, on Node and on wazero (Go); every bit must match.
//   node wazero/chay.js [hạt giống]      cần Go 1.25+ / needs Go 1.25+
// So: kết quả, loại bẫy, bộ nhớ và biến toàn cục lúc cuối, stdout, stderr, mã thoát. Thoát 1 nếu có chỗ lệch.
// Compared: results, trap kinds, final memory and globals, stdout, stderr, exit code. Exits 1 on any difference.
"use strict";
const fs = require("fs"), os = require("os"), path = require("path"), cp = require("child_process"), crypto = require("crypto");
const { assemble } = require("../src/ghep.js");
const { disassemble } = require("../src/tach.js");
const { join } = require("../src/noi.js");
const { WASI } = require("node:wasi");

const ROOT = path.join(__dirname, "..");
const read = f => fs.readFileSync(path.join(ROOT, f), "utf8");
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "atx-wazero-"));
process.on("exit", () => fs.rmSync(TMP, { recursive: true, force: true }));

// ---- Node ----------------------------------------------------------------------------------------------------
const dv = new DataView(new ArrayBuffer(8));
const toJs = (s, t) => {
  const v = BigInt(s);
  if (t === "i32") return Number(BigInt.asIntN(32, v));
  if (t === "i64") return BigInt.asIntN(64, v);
  if (t === "f32") return dv.setUint32(0, Number(v)), dv.getFloat32(0);
  if (t === "f64") return dv.setBigUint64(0, v), dv.getFloat64(0);
  return v ? Number(v) : null;                               // externref: số thay cho vật / a number stands for the object
};
const toBits = (v, t) => {
  if (v !== v) return "nan";                                 // đặc tả cho máy chọn bit của NaN / the spec leaves NaN bits open
  if (t === "f32") return dv.setFloat32(0, v), String(dv.getUint32(0));
  if (t === "f64") return dv.setFloat64(0, v), String(dv.getBigUint64(0));
  return String(BigInt.asUintN(t === "i32" ? 32 : 64, BigInt(v ?? 0)));
};
const TRAPS = [[/divide by zero|remainder by zero/, "div0"], [/unrepresentable|divide result/, "overflow"], [/memory access out of bounds/, "oob"],
  [/unreachable/, "unreachable"], [/table index|element segment out of bounds/, "table"], [/signature mismatch/, "signature"], [/call stack/, "stack"]];
const trap = e => { const t = TRAPS.find(([re]) => re.test(e.message)); return t ? "trap " + t[1] : "LỖI: " + e.message; };

function hash(mem, nan) {                                    // như hash trong main.go / same as hash in main.go
  const b = Buffer.from(mem.buffer.slice(0)), w = new Uint32Array(b.buffer);
  if (nan) for (let i = 0; i < w.length; i++) if ((w[i] & 0x7fffffff) > 0x7f800000) w[i] = 0x7fc00000;
  return crypto.createHash("sha256").update(b).digest("hex");
}

function runNode(j) {
  const [i, o, e] = ["in", "out", "err"].map(x => path.join(TMP, x)), host = [];
  fs.writeFileSync(i, Buffer.from(j.Stdin || "", "base64"));
  const fds = [fs.openSync(i, "r"), fs.openSync(o, "w"), fs.openSync(e, "w")];
  const w = new WASI({ version: "preview1", args: j.Args || [], env: {}, stdin: fds[0], stdout: fds[1], stderr: fds[2], returnOnExit: true });
  const code = new WebAssembly.Module(Buffer.from(j.Wasm, "base64")), fresh = () => new WebAssembly.Instance(code, { ...w.getImportObject(), moi: { in_so: x => void host.push(String(x)) } });
  const out = { name: j.Name, calls: [], globals: {}, memory: "", host, exit: 0, error: "" };
  let inst = fresh();
  if (j.Start) { try { out.exit = w.start(inst); } catch (err) { out.error = trap(err); } }
  else {
    w.initialize(inst);
    j.Calls.forEach(([f, ...a], i) => {
      if (j.Fresh && i) inst = fresh();
      const s = j.sig.get(f); let v;
      try {
        const r = inst.exports[f](...a.map((v, k) => toJs(v, s.params[k])));
        v = (s.results.length > 1 ? r : s.results.length ? [r] : []).map((v, k) => toBits(v, s.results[k])).join(",");
      } catch (err) { v = trap(err); }
      out.calls.push(j.Fresh ? v + " " + hash(inst.exports.memory, !j.Exact || !f.includes(j.Exact)) : v);
    });
    for (const g of j.Globals) out.globals[g] = toBits(inst.exports[g].value, j.gtype[g]);
    out.memory = hash(inst.exports.memory, j.Fresh);
  }
  fds.forEach(f => fs.closeSync(f));
  out.stdout = fs.readFileSync(o, "base64"); out.stderr = fs.readFileSync(e, "base64");
  return out;
}

// ---- wazero ---------------------------------------------------------------------------------------------------
let exe = null;
function runGo(engine, jobs) {
  if (!exe) cp.execFileSync("go", ["build", "-trimpath", "-o", exe = path.join(TMP, "wazero-atx"), "."], { cwd: __dirname, stdio: "inherit" });
  const r = cp.spawnSync(exe, [engine], { input: JSON.stringify(jobs), maxBuffer: 1 << 30, timeout: 600000 });
  if (r.status !== 0) throw new Error(`wazero ${engine}: ${r.error || r.signal || r.stderr}`);
  return r.stdout.toString().trim().split("\n").map(l => { const o = JSON.parse(l); o.stdout ??= ""; o.stderr ??= ""; return o; });
}

// ---- mô-đun và lệnh gọi / modules and calls --------------------------------------------------------------------
const NAME = { 127: "i32", 126: "i64", 125: "f32", 124: "f64", 123: "v128" };
let seed = 1;
const rnd = n => { seed ^= seed << 13; seed >>>= 0; seed ^= seed >>> 17; seed ^= seed << 5; seed >>>= 0; return Math.floor((Math.imul(seed, 0x9E3779B1) >>> 0) / 2 ** 32 * n); };
const pick = a => a[rnd(a.length)];
const EDGE = [0n, 1n, 2n, 7n, 8n, 31n, 32n, 63n, 64n, 127n, 128n, 255n, 65535n, 65536n, 0x7fffffffn, 0x80000000n, 0xffffffffn];
const EDGE64 = [...EDGE, 1n << 32n, (1n << 63n) - 1n, 1n << 63n, (1n << 64n) - 1n];
const REAL = [0, -0, 1, -1, 0.5, 1.5, -2.5, 3.25, 0.1, 100, 1e-40, 1e10, 2 ** 31, -(2 ** 31), 1e38, Infinity, -Infinity, NaN];
const GEN = {                                                // o.max: số nguyên nhỏ, cho hàm lặp theo đối số; o.near: không có con trỏ ngoài bộ nhớ; o.align: địa chỉ chia hết cho 4; o.wide: số 32 bit bất kỳ
                                                             // o.max: small integers, for functions looping by argument; o.near: no out-of-memory pointers; o.align: addresses divisible by 4; o.wide: any 32-bit number
  i32: o => String(o.max ? rnd(o.max) : o.wide && rnd(4) ? rnd(2 ** 32) >>> rnd(32) : rnd(4) ? rnd(48) * (o.align || 1) : rnd(4) || o.near ? rnd(2048 / (o.align || 1)) * (o.align || 1) : BigInt(pick(EDGE)) & (o.align ? ~3n : ~0n)),
  i64: o => String(o.max64 ? rnd(o.max64) : rnd(3) ? ((BigInt(rnd(2 ** 32)) << 32n) | BigInt(rnd(2 ** 32))) >> BigInt(rnd(64)) : pick(EDGE64)),
  f32: () => toBits(Math.fround(rnd(3) ? (rnd(2 ** 20) - 2 ** 19) / 1024 : pick(REAL)), "f32").replace("nan", "2143289344"),
  f64: o => toBits(rnd(3) || o.near ? rnd(2 ** 32) / 2 ** 32 : pick(REAL), "f64").replace("nan", "9221120237041090560"),
  externref: () => String(rnd(5)),
};

// Mọi hàm "-tên" đều xuất ra để gọi thẳng; thêm bộ nhớ có sẵn dữ liệu và xuất biến toàn cục. Thân hàm không đổi.
// Every "-name" function is exported so it can be called directly; adds memory with data and exports globals. Bodies are unchanged.
function build(name, files, { bytes = 0 } = {}) {
  const src = files.map(f => ({ name: f, text: read(f).replace(/^@0:1 -/gm, "@0:1 ") })), all = src.map(f => f.text).join("\n");
  const glob = [...all.matchAll(/^@0:6 (\d+)/gm)].map((m, i) => [`g${i}`, NAME[m[1]]]);
  const head = (/^@0:5/m.test(all) ? "" : "@0:5 1 200\n") + (/^@0:7 2 0 memory/m.test(all) ? "" : "@0:7 2 0 memory\n") + glob.map(([g], i) => `@0:7 3 ${i} ${g}\n`).join("") +
    (bytes ? `@0:11 0 ${Array.from({ length: bytes }, () => rnd(3) ? 32 + rnd(96) : rnd(256)).join(" ")}\n` : "");
  const r = assemble(join(src[0], [...src.slice(1), { name: "thêm", text: head }]).text);
  const fn = new Map(r.functions.map(f => [f.index, f]));
  return { Name: name, Wasm: Buffer.from(r.bytes).toString("base64"), Globals: glob.map(g => g[0]), gtype: Object.fromEntries(glob),
    sig: new Map(r.exports.filter(e => e.kind === 0 && fn.has(e.index)).map(e => [e.name, fn.get(e.index)])), Calls: [] };
}
function fuzz(j, count, { skip = [], fix = {}, first = [], every, ...o } = {}) {
  const names = [...j.sig].filter(([n, s]) => !skip.includes(n) && ![...s.params, ...s.results].includes("v128")).map(([n]) => n);
  j.Calls.push(...first);
  for (let i = 0; i < count; i++) {
    if (every && i % 40 === 0) j.Calls.push(every());
    const n = i < 3 * names.length ? names[i % names.length] : pick(names);      // mỗi hàm ít nhất 3 lần / each function at least 3 times
    const a = j.sig.get(n).params.map((t, k) => k === 0 && fix[n] !== undefined ? fix[n] : GEN[t](o));
    // ma trận 4 tỉ hàng x 0 cột chạy vòng rỗng 4 tỉ lần: tránh số 0 đi với số rất lớn / avoid 0 next to a huge size, which loops 4 billion times for nothing
    j.Calls.push([n, ...(o.align && a.some(v => v > 1e6) ? a.map(v => v === "0" ? "4" : v) : a)]);
  }
  return Object.assign(j, { Fresh: !!o.align, Exact: o.exact });
}
function jobs() {
  const L = f => `lib/${f}.lenh`, out = [];
  const cases = JSON.parse(read("tools/chay-o-dau/bai.json")).bai, wasi = new Set(cases.filter(b => b.kieu === "wasi").map(b => b.tep));
  for (const f of fs.readdirSync(path.join(ROOT, "vi-du")).filter(f => f.endsWith(".lenh"))) {
    const t = f.slice(0, -5), j = build("vi-du/" + t, ["vi-du/" + f]), own = cases.filter(b => b.tep === t);
    if (wasi.has(t)) { out.push({ ...j, Start: true, Args: [t, ...own[0].doi] }); continue; }
    const code = (v, ty) => v && v.ref ? "1" : toBits(ty === "i64" ? BigInt(v) : v, ty);
    const first = own.flatMap(b => b.kieu === "goi" ? [[b.ham, ...b.doi]] : b.buoc).map(([h, ...a]) => [h, ...a.map((v, k) => code(v, j.sig.get(h).params[k]))]);
    out.push(fuzz(j, 200, { max: 20, max64: 40, first }));
  }
  for (const [n, count, opt] of [["math", 6000, { wide: true }], ["mem", 4000], ["big", 20000], ["alloc", 400], ["vec", 4000, { align: 4 }], ["audio", 2000, { align: 4, exact: "i16" }], ["str", 6000]])
    out.push(fuzz(build("lib/" + n, [L(n), ...({ vec: [], audio: [L("vec")], str: [L("mem")] }[n] || [])], { bytes: 2048 }), count, opt));
  const io = build("lib/io", ["io", "alloc", "str", "mem"].map(L), { bytes: 2048 });
  io.Stdin = Buffer.from(Array.from({ length: 400 }, () => pick(["42", "-7", "+9", "Tiếng Việt ✓", "18446744073709551616", "x".repeat(70), "\t", ""]) + pick([" ", "\n"])).join("")).toString("base64");
  out.push(fuzz(io, 3000, { skip: ["io_exit", ...[...io.sig.keys()].filter(n => !n.startsWith("io_"))], fix: { io_write: "1" }, near: true }));
  out.push(fuzz(build("luong-tu", ["luong-tu/luong-tu.lenh"]), 6000, { max: 9, near: true, every: () => ["q_init", String(1 + rnd(9))], skip: ["q_init", "gate1"] }));
  out.push(fuzz(build("giai-ma", ["giai-ma/giai-ma.lenh"]), 3000, { max: 10 }));
  out.push(fuzz(build("hien-thi/life", ["hien-thi/life-khung.lenh", "hien-thi/life-loi.lenh"]), 600));
  for (const a of [["12", "0", "7"], ["3", "1", "1"], ["x"]])
    out.push({ ...build("hien-thi/life-tty " + a, ["hien-thi/life-tty.lenh", "hien-thi/life-loi.lenh"]), Start: true, Args: ["life-tty", ...a] });
  return out;
}

// ---- so / compare ----------------------------------------------------------------------------------------------
function diff(j, a, b) {                                     // chỗ lệch đầu tiên, hay null / the first difference, or null
  if (a.error || b.error) return `không chạy được / failed to run: ${a.error || b.error}`;
  const i = a.calls.findIndex((v, k) => v !== b.calls[k]);
  if (i >= 0) return `#${i} ${j.Calls[i].join(" ")}: ${b.calls[i]} ≠ Node ${a.calls[i]}`;
  for (const k of ["calls", "globals", "memory", "host", "stdout", "stderr", "exit"])
    if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) return `${k}: ${JSON.stringify(b[k]).slice(0, 80)} ≠ Node ${JSON.stringify(a[k]).slice(0, 80)}`;
  return null;
}

module.exports = { runNode, runGo, diff };
if (require.main !== module) return;

seed = Number(process.argv[2] || 2712) >>> 0 || 1;
console.log(`hạt giống / seed ${seed}`);
const list = jobs(), node = list.map(runNode);
let bad = 0;
for (const engine of ["compiler", "interpreter"]) {
  const got = runGo(engine, list), wrong = list.map((j, i) => [j.Name, diff(j, node[i], got[i])]).filter(x => x[1]);
  wrong.forEach(([n, d]) => console.log(`✗ ${engine} ${n}: ${d}`));
  bad += wrong.length;
  console.log(`wazero ${engine}: ${list.length - wrong.length}/${list.length} tệp .wasm khớp Node / files match Node`);
}
// Cài lỗi: đổi một lệnh @ trong bản đưa cho wazero, bài so phải báo. / Plant faults: change one @ op in wazero's copy; the comparison must notice.
const FAULT = [["lib/math", "@106", "@107"], ["lib/mem", "@45 0 0", "@44 0 0"], ["lib/big", "@124", "@125"], ["lib/str", "@73", "@75"], ["lib/alloc", "@124", "@125"],
  ["lib/vec", "@253:228", "@253:229"], ["lib/io", "@106", "@107"], ["luong-tu", "@253:240", "@253:241"], ["giai-ma", "@133", "@131"], ["hien-thi/life", "@106", "@107"]];
const broken = FAULT.map(([n, a, b]) => {
  const j = list.find(x => x.Name === n), text = disassemble(Buffer.from(j.Wasm, "base64"), { comments: false }), t = text.replace(new RegExp(a.replace(".", "\\.") + "(?![\\d:])"), b);
  if (t === text) throw new Error(`không cài được lỗi vào / could not plant a fault in ${n}`);
  return { ...j, Wasm: Buffer.from(assemble(t).bytes).toString("base64") };
});
const missed = runGo("compiler", broken).map((r, i) => diff(broken[i], node[list.findIndex(x => x.Name === r.name)], r) ? null : r.name).filter(Boolean);
console.log(`lỗi cài bị bắt / planted faults caught: ${broken.length - missed.length}/${broken.length}${missed.length ? ", sót / missed: " + missed.join(", ") : ""}`);
const calls = node.flatMap(r => r.calls), funcs = list.reduce((n, j) => n + new Set(j.Calls.map(c => c[0])).size, 0);
console.log(`${calls.length} lệnh gọi, ${funcs} hàm, ${calls.filter(c => c.startsWith("trap")).length} lần bẫy / calls, functions, traps`);
process.exit(bad || missed.length ? 1 : 0);
