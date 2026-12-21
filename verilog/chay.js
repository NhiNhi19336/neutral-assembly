// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Chạy cùng bộ bài trên lõi Verilog (Icarus Verilog) và trên WebAssembly của Node, so từng lời gọi.
// Run the same tests on the Verilog core (Icarus Verilog) and on Node's WebAssembly, compare every call.
//
//   node verilog/chay.js                 chạy hết, in tóm tắt / run everything, print a summary
//   node verilog/chay.js -D LOI_CAI_SUB  dựng lõi với một lỗi cài cố ý (xem loi.v) / build the core with a planted fault
//
// Kết quả của một lời gọi / one call's outcome: { kq: số u32 | null (không kết quả / no result) } hoặc / or { bay: mã / code }.
"use strict";
const fs = require("fs"), os = require("os"), path = require("path"), cp = require("child_process");
const { assemble } = require("../src/ghep.js");
const { load, writeHex } = require("./nap.js");
const HERE = __dirname, ROOT = path.join(HERE, "..");

// Mã bẫy, khớp loi.v / trap codes, same as loi.v
const BAY = { 1: "unreachable", 2: "chia 0", 3: "tràn khi chia", 4: "ngoài bộ nhớ", 5: "hết ngăn xếp", 6: "mã ngoài tập", 7: "ngăn xếp tụt", 9: "quá số nhịp" };
function nodeTrap(e) {
  const m = String(e && e.message);
  if (e instanceof RangeError || /call stack/i.test(m)) return 5;
  if (/unreachable/.test(m)) return 1;
  if (/divide by zero|remainder by zero/.test(m)) return 2;
  if (/unrepresentable|overflow/.test(m)) return 3;
  if (/out of bounds/.test(m)) return 4;
  throw new Error("Node bẫy lạ / unknown Node trap: " + m);
}
// Node: mỗi lời gọi một bản mới, như lõi nạp lại bộ nhớ / a fresh instance per call, like the core reloading memory
function runNode(bytes, name, args) {
  const mod = new WebAssembly.Module(bytes);
  const f = new WebAssembly.Instance(mod, {}).exports[name];
  try { const r = f(...args.map(x => x | 0)); return { kq: r === undefined ? null : r >>> 0 }; }
  catch (e) { return { bay: nodeTrap(e) }; }
}

function hasTool(t) { return cp.spawnSync("sh", ["-c", `command -v ${t}`]).status === 0; }
function build(defines = []) {                    // dịch lõi một lần / compile the core once
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "atx-v-")), "loi.vvp");
  const r = cp.spawnSync("iverilog", ["-g2005", "-Wall", "-o", out, ...defines.flatMap(d => ["-D", d]),
    path.join(HERE, "chia.v"), path.join(HERE, "alu.v"), path.join(HERE, "loi.v"), path.join(HERE, "tb.v")], { encoding: "utf8" });
  if (r.status !== 0) throw new Error("iverilog lỗi / failed:\n" + r.stderr);
  return out;
}
// Lõi Verilog: một lần vvp cho cả mô-đun / the Verilog core: one vvp run per module
function runChip(vvp, mod, calls, limit = 2000000) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "atx-m-"));
  try {
    writeHex(dir, mod, calls);
    const r = cp.spawnSync("vvp", ["-n", vvp, "+dir=" + dir, "+limit=" + limit], { encoding: "utf8", maxBuffer: 1 << 28 });
    if (r.status !== 0) throw new Error("vvp lỗi / failed: " + r.stderr);
    const res = [];
    for (const l of r.stdout.split("\n")) {
      const m = l.match(/^(KQ|BAY|HET) (\d+)(?: (\S+))?$/); if (!m) continue;
      res[+m[2]] = m[1] === "KQ" ? { kq: m[3] === "-" ? null : Number(m[3]) >>> 0 } : { bay: m[1] === "HET" ? 9 : +m[3] };
    }
    if (res.length !== calls.length || res.includes(undefined)) throw new Error("vvp thiếu kết quả / missing results\n" + r.stdout.slice(-500));
    return res;
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
const same = (a, b) => (a.bay ?? -1) === (b.bay ?? -1) && (a.kq ?? null) === (b.kq ?? null);
const show = x => x.bay ? `bẫy ${x.bay} (${BAY[x.bay]})` : x.kq === null ? "không kết quả" : String(x.kq | 0);

// ---- Bộ bài / the tests ---------------------------------------------------------------------------------------
// Bộ tính i32: mỗi lệnh một hàm, tên như trong i32.wast của bộ thử chính thức / one function per op, named as in i32.wast
const BIN = { add: 106, sub: 107, mul: 108, div_s: 109, div_u: 110, rem_s: 111, rem_u: 112, and: 113, or: 114, xor: 115, shl: 116,
  shr_s: 117, shr_u: 118, rotl: 119, rotr: 120, eq: 70, ne: 71, lt_s: 72, lt_u: 73, gt_s: 74, gt_u: 75, le_s: 76, le_u: 77, ge_s: 78, ge_u: 79 };
const UN = { eqz: 69, clz: 103, ctz: 104, popcnt: 105, extend8_s: 192, extend16_s: 193 };
const ALU_SRC = Object.entries(BIN).map(([n, o]) => `@0:1 ${n} 127 127 : 127\n@32 0 @32 1 @${o}\n@11`)
  .concat(Object.entries(UN).map(([n, o]) => `@0:1 ${n} 127 : 127\n@32 0 @${o}\n@11`)).join("\n") + "\n";
function aluCalls(seed = 12345) {
  const E = [0, 1, 2, 3, 0xffffffff, 0xfffffffe, 0x7fffffff, 0x80000000, 0x80000001, 31, 32, 33, 0x55555555, 0xaaaaaaaa, 0xff, 0x80, 0x8000, 0xffff];
  let s = seed >>> 0; const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0);
  const c = [];
  for (const n of Object.keys(BIN)) {
    for (const a of E) for (const b of E) c.push({ ham: n, args: [a, b] });
    for (let i = 0; i < 40; i++) c.push({ ham: n, args: [rnd(), i % 4 ? rnd() : rnd() & 63] });
  }
  for (const n of Object.keys(UN)) { for (const a of E) c.push({ ham: n, args: [a] }); for (let i = 0; i < 40; i++) c.push({ ham: n, args: [rnd() >>> (i % 32)] }); }
  return c;
}
// Tệp .lenh có dòng "# goi: hàm đối-số..." / .lenh files with "# goi: fn args..." lines (verilog/bai), vi-du có "# Chạy:"
function fileTests() {
  const out = [];
  const bai = path.join(HERE, "bai");
  for (const f of fs.readdirSync(bai).filter(f => f.endsWith(".lenh")).sort()) {
    const src = fs.readFileSync(path.join(bai, f), "utf8");
    const calls = [...src.matchAll(/^# goi: (\S+)(.*)$/gm)].map(m => ({ ham: m[1], args: m[2].trim().split(/\s+/).filter(Boolean).map(x => Number(x) >>> 0) }));
    if (!calls.length) throw new Error(`bai/${f}: không có dòng "# goi:" / no "# goi:" lines`);
    out.push({ ten: "bai/" + f, src, calls });
  }
  const vd = path.join(ROOT, "vi-du");
  for (const f of fs.readdirSync(vd).filter(f => f.endsWith(".lenh")).sort()) {
    const src = fs.readFileSync(path.join(vd, f), "utf8");
    const m = src.match(/^# Chạy: node lenh\.js chay \S+ (\S+)((?: -?\d+)*)\s*$/m);
    if (m) out.push({ ten: "vi-du/" + f, src, calls: [{ ham: m[1], args: m[2].trim().split(/\s+/).filter(Boolean).map(x => Number(x) >>> 0) }], neuCo: true });
  }
  return out;
}
function allTests() {
  const t = [{ ten: "bộ tính i32 / i32 unit", src: ALU_SRC, calls: aluCalls() }];
  const spec = JSON.parse(fs.readFileSync(path.join(HERE, "ca-dac-ta.json"), "utf8"));
  t.push({ ten: "i32.wast (bộ thử chính thức / official testsuite)", src: ALU_SRC, calls: spec.ca.map(c => ({ ham: c.ham, args: c.args, dacTa: c })) });
  return t.concat(fileTests());
}

// So mọi bài / compare everything. Trả / returns { tong, khop, lech: [...], boQua: [...], dacTa: số ca khớp đặc tả }
function compareAll(vvp, tests = allTests()) {
  const r = { tong: 0, khop: 0, lech: [], boQua: [], dacTa: 0, bai: 0 };
  for (const t of tests) {
    const bytes = assemble(t.src).bytes;
    if (!WebAssembly.validate(bytes)) { new WebAssembly.Module(bytes); }   // ném lỗi có chỗ hỏng / throws with the location
    let mod;
    try { mod = load(bytes); } catch (e) { if (t.neuCo) { r.boQua.push(`${t.ten}: ${e.message}`); continue; } throw new Error(`${t.ten}: ${e.message}`); }
    const calls = t.calls.map(c => { const fn = mod.exports[c.ham]; if (fn === undefined) throw new Error(`${t.ten}: không có hàm ${c.ham}`); return { fn, args: c.args }; });
    const chip = runChip(vvp, mod, calls);
    r.bai++;
    t.calls.forEach((c, i) => {
      const node = runNode(bytes, c.ham, c.args);
      r.tong++;
      let ok = same(node, chip[i]);
      if (c.dacTa) {                                // ca đặc tả: so cả với kết quả ghi trong đặc tả / spec case: also against the spec
        const want = c.dacTa.bay ? { bay: c.dacTa.bay } : { kq: c.dacTa.kq };
        if (!same(want, node)) throw new Error(`Node lệch đặc tả / Node differs from the spec: ${c.ham}(${c.args}) ${show(node)} ≠ ${show(want)}`);
        if (same(want, chip[i])) r.dacTa++; else ok = false;
      }
      if (ok) r.khop++; else r.lech.push(`${t.ten}: ${c.ham}(${c.args.map(x => x | 0).join(", ")}) Node ${show(node)}, chip ${show(chip[i])}`);
    });
  }
  return r;
}
module.exports = { build, runChip, runNode, compareAll, allTests, hasTool, ALU_SRC };

if (require.main === module) {
  if (!hasTool("iverilog") || !hasTool("vvp")) { console.error("cần Icarus Verilog (iverilog, vvp) / needs Icarus Verilog"); process.exit(2); }
  const defs = []; for (let i = 2; i < process.argv.length; i++) if (process.argv[i] === "-D") defs.push(process.argv[++i]);
  const r = compareAll(build(defs));
  for (const l of r.lech.slice(0, 20)) console.log("✗ " + l);
  for (const l of r.boQua) console.log("- bỏ qua / skipped " + l);
  console.log(`${r.bai} mô-đun, ${r.tong} lời gọi: ${r.khop} khớp Node, ${r.lech.length} lệch; ${r.dacTa} ca khớp kết quả ghi trong i32.wast` +
    ` / ${r.bai} modules, ${r.tong} calls: ${r.khop} match Node, ${r.lech.length} differ; ${r.dacTa} cases match i32.wast`);
  process.exit(r.lech.length ? 1 : 0);
}
