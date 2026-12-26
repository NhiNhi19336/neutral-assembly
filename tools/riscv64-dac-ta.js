#!/usr/bin/env node
// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Chạy bộ thử chính thức của WebAssembly (tệp .wast) qua bộ dịch RISC-V. Kết quả đúng lấy từ chính bộ thử, không phải từ Node.
// Mọi ca đều được đếm: đúng, sai, hay bỏ kèm lý do. Có ca sai thì thoát mã 1.
// Runs the official WebAssembly testsuite (.wast) through the RISC-V translator. Expected results come from the suite itself, not
// from Node. Every case is counted: pass, fail, or skipped with a reason. Any failure exits with code 1.
//
//   node tools/riscv64-dac-ta.js <thư mục testsuite> [thư mục bản cũ hơn]  > docs/RISCV64-DAC-TA.md
//
// Thư mục thứ hai chỉ dùng cho tệp mà WABT không đọc được ở thư mục đầu. / The second folder is only for files WABT cannot read.
// Cần wast2json (WABT), clang, ld.lld, qemu-riscv64 (hoặc máy RISC-V).
"use strict";
const fs = require("fs"), os = require("os"), path = require("path"), cp = require("child_process");
const { RUNNER } = require("./riscv64-qemu.js"), R = require("../src/riscv64.js"), K = require("./kiem-x64.js");

// câu báo bẫy trong đặc tả -> loại bẫy của bộ dịch / trap text in the suite -> trap kind of the translator
const TRAP = [["integer divide by zero", "div0"], ["integer overflow", "overflow"], ["invalid conversion to integer", "conv"], ["unreachable", "unreachable"], ["out of bounds memory", "oob"],
  ["out of bounds table", "table"], ["undefined element", "table"], ["uninitialized", "null"], ["indirect call type mismatch", "sig"], ["call stack exhausted", "stack"]];
const kind = text => (TRAP.find(([t]) => text.startsWith(t)) || [])[1] || `lạ: ${text}`;
// thứ bộ dịch cố ý chưa nhận; lỗi dịch nào khác đều tính là sai / what the translator refuses on purpose; any other error is a failure
const REFUSED = [[/SIMD/, "mô-đun có SIMD, chưa dịch / module uses SIMD"], [/^(chỉ nhập được hàm|hàm nhập )/, "mô-đun nhập từ ngoài WASI / module imports something other than WASI"]];
const LINK = "liên kết nhiều mô-đun / linking modules together", REF = { externref: 1, funcref: 1 };
const bits = a => REF[a.type] ? (a.value === "null" ? 0n : BigInt(a.value) + 1n) : BigInt(a.value);     // externref n là n + 1, vì 0 là null
function match(v, e) {
  const t = e.type === "f32" ? 125 : 124, q = e.type === "f32" ? 0x400000n : 0x8000000000000n;
  if (e.value === "nan:canonical") return K.isNaNb(v, t) && (v & (q * 2n - 1n)) === q;
  if (e.value === "nan:arithmetic") return K.isNaNb(v, t) && (v & q) !== 0n;
  return e.value === undefined ? v !== 0n : v === bits(e);                      // funcref không ghi giá trị: chỉ cần khác null
}

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "atx-dac-ta-"));
const total = { ok: 0, tuChoi: 0, bad: [], skip: {} };
let cur;                                                                        // số đếm của tệp đang chạy / counts of the current file
const ok = () => { total.ok++; cur.ok++; }, bad = why => { total.bad.push(`${cur.file}: ${why}`); cur.bad++; };
const skip = why => { total.skip[why] = (total.skip[why] || 0) + 1; cur.skip++; };

function build(bytes) {
  const r = R.compile(bytes, { mode: "goi", maxPages: 1024 }), d = fs.mkdtempSync(path.join(TMP, "m"));
  return { elf: R.link(r.asm, d), funcs: r.module.exports.filter(e => e.kind === 0).map(e => ({ ...r.funcs[e.index], name: e.name })) };
}
const start = b => cp.spawnSync(b.elf, [], { input: "" }).status;               // chỉ khởi động, không gọi hàm nào / instantiate only
// Bẫy làm tiến trình thoát, còn đặc tả giữ nguyên trạng thái. Nên mỗi lần có bẫy thì chạy lại từ đầu, gọi lại các lệnh trước đó.
// A trap ends the process while the suite keeps the instance alive, so after each trap the earlier calls are replayed.
function finish(m) {
  if (!m || m.why) return;
  let done = [], wait = [];
  const flush = () => {
    if (!wait.length) return;
    const res = K.runX(m.b, [...done, ...wait].map(c => c.call)).slice(done.length);
    wait.forEach((c, i) => {
      const x = res[i], good = c.trap ? x.trap === c.trap : !x.trap && (!c.want || (x.vals.length === c.want.length && c.want.every((e, k) => match(x.vals[k], e))));
      if (good) ok(); else bad(`dòng ${c.line} ${c.call[0]}(${c.call[1].join(", ")}): ra ${K.show(x)}, phải ${c.trap ? "bẫy " + c.trap : JSON.stringify(c.want)}`);
    });
    done = done.concat(wait.filter(c => !c.trap)); wait = [];
  };
  for (const c of m.calls) { wait.push(c); if (c.trap) flush(); }
  flush(); fs.rmSync(path.dirname(m.b.elf), { recursive: true });
}

function runFile(json) {
  const dir = path.dirname(json), read = c => fs.readFileSync(path.join(dir, c.filename)), mods = [], named = {}, shared = {};
  let last = null;
  // Mô-đun bị bỏ có thể ghi vào bảng, bộ nhớ của mô-đun đã đăng ký; từ đó trạng thái mô-đun kia không còn so được.
  // A skipped module may write to a registered module's table or memory; from then on that module's state cannot be compared.
  const refused = (c, e) => {
    const known = REFUSED.find(([re]) => re.test(e.message)); if (!known) { bad(`dòng ${c.line}: ${e.message}`); return "mô-đun không dịch được"; }
    skip(known[1]); for (const i of WebAssembly.Module.imports(new WebAssembly.Module(read(c)))) if (shared[i.module]) shared[i.module].linked = true;
    return known[1];
  };
  for (const c of JSON.parse(fs.readFileSync(json, "utf8")).commands) {
    if (c.type === "module") {
      last = { calls: [] }; mods.push(last); if (c.name) named[c.name] = last;
      try { last.b = build(read(c)); if (start(last.b) === 0) ok(); else { bad(`dòng ${c.line}: mô-đun không khởi động được`); last.why = "mô-đun hỏng"; } }
      catch (e) { last.why = refused(c, e); }
    } else if (c.action) {
      const m = c.action.module ? named[c.action.module] : last;
      if (c.action.type !== "invoke") skip("đọc biến toàn cục đã xuất, giao thức gọi không có / reads an exported global");
      else if (m && m.linked) skip(LINK);
      else if (!m || m.why) skip(m ? m.why : "gọi mô-đun của tệp khác / calls a module from another file");
      else if (!m.b.funcs.some(f => f.name === c.action.field)) bad(`dòng ${c.line}: không thấy hàm xuất ${JSON.stringify(c.action.field)}`);
      else m.calls.push({ line: c.line, call: [c.action.field, c.action.args.map(bits)], want: c.type === "assert_return" ? c.expected : null, trap: /trap|exhaustion/.test(c.type) ? kind(c.text) : null });
    } else if (c.type === "assert_uninstantiable") {                            // phải bẫy lúc khởi động, hay bị từ chối vì đoạn vượt biên
      try { const s = start(build(read(c))); if (s === 100 + R.TRAPS[kind(c.text)]) ok(); else bad(`dòng ${c.line}: khởi động ra mã ${s}, phải bẫy ${c.text}`); }
      catch (e) { if (/vượt b(ộ nhớ|ảng) ban đầu/.test(e.message)) ok(); else refused(c, e); }
    } else if (/^assert_(invalid|malformed)$/.test(c.type) && c.module_type === "binary") {
      try { R.compile(read(c)); bad(`dòng ${c.line}: nhận mô-đun sai (${c.text})`); } catch { ok(); total.tuChoi++; }
    } else if (c.type === "register") shared[c.as] = c.name ? named[c.name] : last;
    else skip(/^assert_(invalid|malformed)$/.test(c.type) ? "mô-đun sai viết dạng chữ, không phải việc của bộ dịch / malformed text modules" : LINK);
  }
  mods.forEach(finish);
}

const [dir, older] = process.argv.slice(2), rows = [];
if (!dir || !RUNNER) { console.error(dir ? "cần qemu-riscv64 hoặc máy RISC-V" : "node tools/riscv64-dac-ta.js <thư mục testsuite> [thư mục bản cũ hơn]"); process.exit(2); }
try {
  for (const file of fs.readdirSync(dir).filter(f => f.endsWith(".wast")).sort()) {
    const out = path.join(TMP, "j", "a.json"), conv = d => { fs.rmSync(path.dirname(out), { recursive: true, force: true }); fs.mkdirSync(path.dirname(out)); return cp.spawnSync("wast2json", [path.join(d, file), "-o", out]).status === 0; };
    cur = { file, ok: 0, bad: 0, skip: 0, note: "" }; rows.push(cur);
    if (!conv(dir)) { cur.note = "bản cũ hơn / older version"; if (!older || !conv(older)) { cur.note = "WABT không đọc được / WABT cannot read it"; skip("tệp WABT không đọc được / file WABT cannot read"); continue; } }
    runFile(out);
  }
} finally { fs.rmSync(TMP, { recursive: true, force: true }); }
const nSkip = Object.values(total.skip).reduce((a, b) => a + b, 0);
console.log(`# Bộ thử chính thức của WebAssembly trên RISC-V / The official WebAssembly testsuite on RISC-V

Tệp này do \`tools/riscv64-dac-ta.js\` in ra, đừng sửa tay. / Generated by \`tools/riscv64-dac-ta.js\`, do not edit.

- Đúng / passed: ${total.ok}, trong đó ${total.tuChoi} ca là mô-đun sai phải bị từ chối (phần này nhờ \`WebAssembly.validate\` của Node) / of which ${total.tuChoi} are invalid modules that must be refused (checked by Node's \`WebAssembly.validate\`)
- Sai / failed: ${total.bad.length}
- Bỏ / skipped: ${nSkip}

## Lý do bỏ / Why cases are skipped

| Số ca / Cases | Lý do / Reason |
|---|---|
${Object.entries(total.skip).sort((a, b) => b[1] - a[1]).map(([k, n]) => `| ${n} | ${k} |`).join("\n")}

## Từng tệp / Per file

| Tệp / File | Đúng / Passed | Sai / Failed | Bỏ / Skipped | Ghi chú / Note |
|---|---|---|---|---|
${rows.map(r => `| ${r.file} | ${r.ok} | ${r.bad} | ${r.skip} | ${r.note} |`).join("\n")}`);
if (total.bad.length) { console.error(total.bad.slice(0, 50).join("\n")); process.exitCode = 1; }
