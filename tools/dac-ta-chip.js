#!/usr/bin/env node
// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Bộ thử chính thức của WebAssembly 2.0 (tệp .wast, cả SIMD), chạy thẳng trên chip x86-64 hay ARM64. Mỗi mô-đun hợp lệ đi hết đường:
// .wasm -> chữ @ (src/tach.js) -> .wasm (src/ghep.js), phải trùng từng byte -> mã máy -> chạy. Kết quả đúng lấy từ chính bộ thử, không từ Node.
// Mọi ca đều được đếm: đúng, sai, hay bỏ kèm lý do. Có ca sai thì thoát mã 1.
// The official WebAssembly 2.0 testsuite (SIMD included) natively on x86-64 or ARM64. Every valid module goes .wasm -> @ text -> .wasm
// (byte-identical) -> machine code -> run. Expected results come from the suite, not from Node. Every case is counted; any failure exits 1.
//
//   node tools/dac-ta-chip.js <thư mục testsuite> [thư mục bản cũ hơn] [--pha] > docs/DAC-TA-CHIP.md
//
// Thư mục thứ hai cho tệp mà WABT không đọc được ở thư mục đầu. --pha: cài một lỗi vào bộ dịch, bộ thử phải bắt được (thoát 0 khi bắt được).
// The second folder is for files WABT cannot read. --pha plants a translator fault that the suite must catch (exits 0 when caught).
// Cần wast2json (WABT), clang, ld.lld. ATX_CHIP=arm64 trên máy x86-64: chạy qua qemu-aarch64, stderr ghi rõ là qemu.
"use strict";
const fs = require("fs"), os = require("os"), path = require("path"), cp = require("child_process");
const { assemble } = require("../src/ghep.js"), { disassemble } = require("../src/tach.js"), { isNaNb } = require("./kiem-x64.js");
const CHIP = process.env.ATX_CHIP || process.arch, QEMU = CHIP !== process.arch;
if (!["x64", "arm64"].includes(CHIP) || (QEMU && CHIP !== "arm64")) { console.error("cần máy x86-64 hoặc ARM64 / needs an x86-64 or ARM64 machine"); process.exit(2); }
const S = require(`../src/${CHIP}.js`), TEN = CHIP === "x64" ? "x86-64" : "ARM64";
const PHA = process.argv.includes("--pha"), [dir, older] = process.argv.slice(2).filter(a => a !== "--pha");
if (!dir) { console.error("node tools/dac-ta-chip.js <thư mục testsuite> [thư mục bản cũ hơn] [--pha]"); process.exit(2); }

const TRAP = [["integer divide by zero", "div0"], ["integer overflow", "overflow"], ["invalid conversion to integer", "conv"], ["unreachable", "unreachable"], ["out of bounds memory", "oob"],
  ["out of bounds table", "table"], ["undefined element", "table"], ["uninitialized", "null"], ["indirect call type mismatch", "sig"], ["call stack exhausted", "stack"]];
const kind = text => (TRAP.find(([t]) => text.startsWith(t)) || [])[1] || `lạ: ${text}`;
const NHAP = "mô-đun nhập từ ngoài WASI / module imports something other than WASI", LINK = "liên kết nhiều mô-đun / linking modules together";
const RONG = { i8: 8, i16: 16, i32: 32, i64: 64, f32: 32, f64: 64 }, M64 = (1n << 64n) - 1n;
// giá trị trong bộ thử -> số bit; externref n là n + 1 vì 0 là null / suite value -> bits; externref n is n + 1 because 0 is null
const bits = a => a.type === "v128" ? a.value.reduce((s, v, i) => s | BigInt(v) << BigInt(i * RONG[a.lane_type]), 0n) : /ref$/.test(a.type) ? (a.value === "null" ? 0n : BigInt(a.value) + 1n) : BigInt(a.value);
function lane(v, want, type) {
  const t = type === "f32" ? 125 : 124, q = type === "f32" ? 0x400000n : 0x8000000000000n;
  if (want === "nan:canonical") return isNaNb(v, t) && (v & (q * 2n - 1n)) === q;
  if (want === "nan:arithmetic") return isNaNb(v, t) && (v & q) !== 0n;
  return v === BigInt(want);
}
function match(v, e) {
  if (e.type === "v128") { const w = BigInt(RONG[e.lane_type]); return e.value.every((x, i) => lane(v >> (w * BigInt(i)) & ((1n << w) - 1n), x, e.lane_type)); }
  if (/ref$/.test(e.type)) return e.value === undefined ? v !== 0n : v === bits(e);     // funcref không ghi giá trị: chỉ cần khác null
  return lane(v, e.value, e.type);
}

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "atx-dac-ta-"));
const run = (elf, input) => cp.spawnSync(...(QEMU ? ["qemu-aarch64", [elf]] : [elf, []]), { input, maxBuffer: 1 << 28 });
let cur;                                                                        // số đếm của tệp đang chạy / counts of the current file
const ok = () => cur.ok++, bad = why => cur.bad.push(why), skip = why => { cur.skip[why] = (cur.skip[why] || 0) + 1; };

function compile(bytes) {
  const r = S.compile(bytes, { mode: "goi", maxPages: 1024 });
  if (PHA) r.asm = CHIP === "x64" ? r.asm.replace(/\bsete\b/g, "setne") : r.asm.replace(/(\bcset .*), eq\b/g, "$1, ne");
  return r;
}
function build(bytes) {
  let lai;
  try { lai = Buffer.from(assemble(disassemble(bytes, { comments: false })).bytes); if (lai.equals(bytes)) cur.trung++; else cur.lech++; }   // lệch: LEB dài, phần tùy biến / long LEB, custom sections
  catch (e) { cur.chu[e.message] = (cur.chu[e.message] || 0) + 1; lai = bytes; }  // chữ @ không viết được thì dịch tệp gốc, và ghi vào báo cáo / not expressible in @ text: reported, original bytes used
  const r = compile(lai), d = fs.mkdtempSync(path.join(TMP, "m")), s = path.join(d, "p.s"), elf = path.join(d, "p");
  if (CHIP === "x64") S.link(r.asm, "linux", d, elf);
  else { fs.writeFileSync(s, r.asm); cp.execFileSync("clang", ["--target=aarch64-linux-gnu", "-c", s, "-o", s + ".o"]); cp.execFileSync("ld.lld", ["-static", "-e", "_start", s + ".o", "-o", elf]); }
  return { elf, wide: r.wide, funcs: r.module ? r.module.exports.filter(e => e.kind === 0).map(e => ({ ...r.funcs[e.index], name: e.name })) : r.funcs };
}
// Gọi một dãy hàm; dừng ở bẫy đầu tiên. Ô 16 byte khi mô-đun có v128. / Calls in order, stopping at the first trap; 16-byte slots with v128.
function goi(b, calls) {
  const W = b.wide ? 16 : 8, f = calls.map(c => b.funcs.find(f => f.name === c.ten)), so64 = n => { const o = Buffer.alloc(8); o.writeBigUInt64LE(n); return o; };
  const vao = Buffer.concat(calls.flatMap((c, i) => [so64(BigInt(f[i].index)), ...c.doi.flatMap(a => W === 16 ? [so64(a & M64), so64(a >> 64n)] : [so64(a)])]));
  const r = run(b.elf, vao), out = []; let p = 0;
  while (out.length < calls.length && p + 8 + W * f[out.length].results.length <= r.stdout.length) {
    const vals = []; p += 8;
    for (const _ of f[out.length].results) { vals.push(r.stdout.readBigUInt64LE(p) | (W === 16 ? r.stdout.readBigUInt64LE(p + 8) << 64n : 0n)); p += W; }
    out.push({ vals });
  }
  if (out.length < calls.length) out.push({ trap: (Object.entries(S.TRAPS).find(([, n]) => 100 + n === r.status) || [`mã thoát ${r.status} ${r.signal || ""}`])[0] });
  return out;
}
// Bẫy làm tiến trình thoát, còn đặc tả giữ nguyên trạng thái: chạy lại từ đầu, gọi lại các lệnh trước đó.
// A trap ends the process while the suite keeps the instance alive, so the earlier calls are replayed.
function finish(m) {
  if (m.why) return;
  let done = [], wait = m.calls;
  while (wait.length) {
    const k = wait.findIndex(c => c.trap), lo = k < 0 ? wait : wait.slice(0, k + 1), res = goi(m.b, [...done, ...lo]).slice(done.length);
    lo.forEach((c, i) => {
      const x = res[i] || { trap: "không chạy tới" }, good = c.trap ? x.trap === c.trap : !x.trap && (!c.want || (x.vals.length === c.want.length && c.want.every((e, j) => match(x.vals[j], e))));
      if (good) ok(); else bad(`dòng ${c.line} ${c.ten}(${c.doi.join(", ")}): ra ${x.trap ? "bẫy " + x.trap : x.vals.join(",")}, phải ${c.trap ? "bẫy " + c.trap : JSON.stringify(c.want)}`);
    });
    done = done.concat(lo.filter(c => !c.trap)); wait = wait.slice(lo.length);
  }
  fs.rmSync(path.dirname(m.b.elf), { recursive: true });
}

function runFile(json) {
  const read = c => fs.readFileSync(path.join(path.dirname(json), c.filename)), mods = [], named = {}, shared = {};
  let last = null;
  // Mô-đun bị bỏ có thể ghi vào bảng, bộ nhớ của mô-đun đã đăng ký; từ đó trạng thái mô-đun kia không còn so được.
  // A skipped module may write to a registered module's table or memory; from then on that module cannot be compared.
  const refused = (c, e) => {
    const im = WebAssembly.Module.imports(new WebAssembly.Module(read(c)));
    if (!im.length || im.every(i => i.module === "wasi_snapshot_preview1")) { bad(`dòng ${c.line}: ${e.message}`); return "mô-đun không dịch được"; }
    skip(NHAP); for (const i of im) if (shared[i.module]) shared[i.module].linked = true;
    return NHAP;
  };
  for (const c of JSON.parse(fs.readFileSync(json, "utf8")).commands) {
    if (c.type === "module") {
      last = { calls: [] }; mods.push(last); if (c.name) named[c.name] = last;
      try { last.b = build(read(c)); const s = run(last.b.elf, "").status; if (s === 0) ok(); else { bad(`dòng ${c.line}: khởi động ra mã ${s}`); last.why = "mô-đun hỏng"; } }
      catch (e) { last.why = refused(c, e); }
    } else if (c.action) {
      const m = c.action.module ? named[c.action.module] : last;
      if (c.action.type !== "invoke") skip("đọc biến toàn cục đã xuất, giao thức gọi không có / reads an exported global");
      else if (m && m.linked) skip(LINK);
      else if (!m || m.why) skip(m ? m.why : "gọi mô-đun của tệp khác / calls a module from another file");
      else if (!m.b.funcs.some(f => f.name === c.action.field)) bad(`dòng ${c.line}: không thấy hàm xuất ${JSON.stringify(c.action.field)}`);
      else m.calls.push({ line: c.line, ten: c.action.field, doi: c.action.args.map(bits), want: c.type === "assert_return" ? c.expected : null, trap: /trap|exhaustion/.test(c.type) ? kind(c.text) : null });
    } else if (c.type === "assert_uninstantiable") {                            // phải bẫy lúc khởi động, hay bị từ chối vì đoạn vượt biên
      try { const s = run(build(read(c)).elf, "").status; if (s === 100 + S.TRAPS[kind(c.text)]) ok(); else bad(`dòng ${c.line}: khởi động ra mã ${s}, phải bẫy ${c.text}`); }
      catch (e) { if (/vượt b(ộ nhớ|ảng) ban đầu/.test(e.message)) ok(); else refused(c, e); }
    } else if (/^assert_(invalid|malformed)$/.test(c.type) && c.module_type === "binary") {
      try { S.compile(read(c)); bad(`dòng ${c.line}: nhận mô-đun sai (${c.text})`); } catch { ok(); cur.tuChoi++; }
    } else if (c.type === "register") shared[c.as] = c.name ? named[c.name] : last;
    else skip(/^assert_(invalid|malformed)$/.test(c.type) ? "mô-đun sai viết dạng chữ, không phải việc của bộ dịch / malformed text modules" : LINK);
  }
  mods.forEach(finish);
}

function motTep(file) {
  const out = path.join(TMP, "j", "a.json"), conv = d => { fs.rmSync(path.dirname(out), { recursive: true, force: true }); fs.mkdirSync(path.dirname(out)); return cp.spawnSync("wast2json", [path.join(d, file), "-o", out]).status === 0; };
  cur = { file, ok: 0, bad: [], skip: {}, trung: 0, lech: 0, chu: {}, tuChoi: 0, note: "" };
  if (!conv(dir)) { cur.note = "bản cũ hơn / older version"; if (!older || !conv(older)) { cur.note = "WABT không đọc được / WABT cannot read it"; skip("tệp WABT không đọc được / file WABT cannot read"); return cur; } }
  runFile(out); return cur;
}
const { Worker, isMainThread, parentPort } = require("worker_threads");
if (!isMainThread) {
  parentPort.on("message", f => { if (f) parentPort.postMessage(motTep(f)); else { fs.rmSync(TMP, { recursive: true, force: true }); parentPort.close(); } });
  parentPort.postMessage(null);
} else {
  fs.rmSync(TMP, { recursive: true });
  const cho = fs.readdirSync(dir).filter(f => f.endsWith(".wast")).sort((a, b) => fs.statSync(path.join(dir, b)).size - fs.statSync(path.join(dir, a)).size), rows = [];
  const tho = () => new Promise((xong, hong) => {                               // mỗi lõi một luồng, lấy tệp to trước / one thread per core, big files first
    const w = new Worker(__filename, { argv: process.argv.slice(2) });
    w.on("message", r => { if (r) rows.push(r); w.postMessage(cho.shift()); }).on("error", hong).on("exit", xong);
  });
  Promise.all(Array.from({ length: os.availableParallelism() }, tho)).then(() => baoCao(rows.sort((a, b) => a.file < b.file ? -1 : 1)));
}

function baoCao(rows) {
  const tong = f => rows.reduce((n, r) => n + f(r), 0), sai = rows.flatMap(r => r.bad.map(b => `${r.file}: ${b}`)), bo = {}, chu = {};
  for (const r of rows) for (const [k, n] of Object.entries(r.skip)) bo[k] = (bo[k] || 0) + n;
  for (const r of rows) for (const [k, n] of Object.entries(r.chu)) { const c = k.replace(/^(Byte|Dòng) \d+: /, ""); chu[c] = (chu[c] || 0) + n; }
  const soBo = r => Object.values(r.skip).reduce((a, b) => a + b, 0);
  console.error(`${TEN}${QEMU ? " (qemu, không phải chip thật / not real hardware)" : ""}: ${tong(r => r.ok)} đúng, ${sai.length} sai, ${tong(soBo)} bỏ`);
  if (PHA) { console.log(`lỗi cài vào bộ dịch ${TEN}: ${sai.length} ca báo sai / planted fault: ${sai.length} cases fail`); process.exitCode = sai.length ? 0 : 1; return; }
  console.log(`# Bộ thử chính thức của WebAssembly 2.0, chạy thẳng trên chip / The official WebAssembly 2.0 testsuite, run natively

Tệp này do \`tools/dac-ta-chip.js\` in ra, đừng sửa tay. x86-64 và ARM64 phải cho ra đúng tệp này, workflow \`dac-ta-chip.yml\` so từng dòng.
Generated by \`tools/dac-ta-chip.js\`, do not edit. x86-64 and ARM64 must both produce exactly this file; \`dac-ta-chip.yml\` compares every line.

- Đúng / passed: ${tong(r => r.ok)}, trong đó ${tong(r => r.tuChoi)} ca là mô-đun sai phải bị từ chối (nhờ \`WebAssembly.validate\` của Node) / of which ${tong(r => r.tuChoi)} are invalid modules that must be refused (checked by Node's \`WebAssembly.validate\`)
- Sai / failed: ${sai.length}
- Bỏ / skipped: ${tong(soBo)}
- Mô-đun đi qua chữ @ rồi về .wasm: ${tong(r => r.trung)} trùng từng byte; ${tong(r => r.lech)} khác byte vì số LEB dài hay phần tùy biến; ${Object.values(chu).reduce((a, b) => a + b, 0)} chữ @ không viết được nên dịch tệp gốc / modules through @ text and back: byte-identical; different bytes (long LEB numbers, custom sections); not expressible in @ text, original bytes used
${Object.entries(chu).map(([k, n]) => `  - ${n}: ${k}`).join("\n")}

## Lý do bỏ / Why cases are skipped

| Số ca / Cases | Lý do / Reason |
|---|---|
${Object.entries(bo).sort((a, b) => b[1] - a[1]).map(([k, n]) => `| ${n} | ${k} |`).join("\n")}

## Từng tệp / Per file

| Tệp / File | Đúng / Passed | Sai / Failed | Bỏ / Skipped | Ghi chú / Note |
|---|---|---|---|---|
${rows.map(r => `| ${r.file} | ${r.ok} | ${r.bad.length} | ${soBo(r)} | ${r.note} |`).join("\n")}`);
  if (sai.length) { console.error(sai.slice(0, 50).join("\n")); process.exitCode = 1; }
}
