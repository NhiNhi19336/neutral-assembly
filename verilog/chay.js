// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Chạy cùng bộ bài trên lõi Verilog (Icarus Verilog) và trên WebAssembly của Node, so từng lời gọi.
// Run the same tests on the Verilog core (Icarus Verilog) and on Node's WebAssembly, compare every call.
//
//   node verilog/chay.js                 chạy hết, in tóm tắt / run everything, print a summary
//   node verilog/chay.js -D LOI_CAI_SUB  dựng lõi với một lỗi cài cố ý (xem loi.v) / build the core with a planted fault
//   node verilog/chay.js --nhip          đo số nhịp vài chương trình (hàm nhip) / clock counts of a few programs (function nhip)
//
// Kết quả của một lời gọi / one call's outcome: { kq: số u32 | null (không kết quả / no result) } hoặc / or { bay: mã / code }.
"use strict";
const fs = require("fs"), os = require("os"), path = require("path"), cp = require("child_process");
const { assemble } = require("../src/ghep.js");
const { load, writeHex } = require("./nap.js");
const HERE = __dirname, ROOT = path.join(HERE, "..");

// Mã bẫy, khớp loi.v / trap codes, same as loi.v
const BAY = { 1: "unreachable", 2: "chia 0", 3: "tràn khi chia", 4: "ngoài bộ nhớ", 5: "hết ngăn xếp", 6: "mã ngoài tập", 7: "ngăn xếp tụt", 8: "ngoài bảng", 9: "quá số nhịp", 10: "ô rỗng hoặc sai kiểu" };
function nodeTrap(e) {
  const m = String(e && e.message);
  if (e instanceof RangeError || /call stack/i.test(m)) return 5;
  if (/unreachable/.test(m)) return 1;
  if (/table index is out of bounds/.test(m)) return 8;
  if (/null function or function signature mismatch/.test(m)) return 10;
  if (/divide by zero|remainder by zero/.test(m)) return 2;
  if (/unrepresentable|overflow/.test(m)) return 3;
  if (/out of bounds/.test(m)) return 4;
  throw new Error("Node bẫy lạ / unknown Node trap: " + m);
}
// Ca .wast: một bản chạy cho cả nhóm, gọi đúng thứ tự trong tệp (bộ nhớ giữ giữa các lời gọi, như đặc tả chạy .wast).
// Giá trị viết bằng chuỗi số không dấu. / .wast cases: one instance per group, calls in file order (memory kept between
// calls, as the spec runs a .wast). Values as unsigned decimal strings.
function runNodeSeq(bytes, calls) {
  const ex = new WebAssembly.Instance(new WebAssembly.Module(bytes), {}).exports;
  return calls.map(c => {
    const args = c.wargs.map(v => { const [t, x] = v.split(":"); return t === "i64" ? BigInt.asIntN(64, BigInt(x)) : Number(x) | 0; });
    try {
      const r = ex[c.ham](...args);
      return { kq: r === undefined ? null : typeof r === "bigint" ? BigInt.asUintN(64, r).toString() : String(r >>> 0) };
    } catch (e) { return { bay: nodeTrap(e) }; }
  });
}
// Node: mỗi lời gọi một bản mới, như lõi nạp lại bộ nhớ / a fresh instance per call, like the core reloading memory
// Đối số đổi theo kiểu tham số (pt: mã kiểu, 0x7E = i64); kết quả là chuỗi số không dấu.
// Args converted by parameter type (pt: type codes, 0x7E = i64); results as unsigned decimal strings.
function runNode(bytes, name, args, pt = []) {
  const mod = new WebAssembly.Module(bytes);
  const f = new WebAssembly.Instance(mod, {}).exports[name];
  const a = args.map((x, i) => pt[i] === 0x7e ? BigInt.asIntN(64, BigInt(x)) : Number(x) | 0);
  try { const r = f(...a); return { kq: r === undefined ? null : typeof r === "bigint" ? BigInt.asUintN(64, r).toString() : String(r >>> 0) }; }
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
// Lõi Verilog: một lần vvp cho mỗi mô-đun, các mô-đun chạy song song. jobs: [{ mod, calls, limit, giu }]
// The Verilog core: one vvp run per module, all modules in parallel
function runChips(vvp, jobs) {
  const top = fs.mkdtempSync(path.join(os.tmpdir(), "atx-m-"));
  try {
    const lenh = jobs.map(({ mod, calls, limit = 2000000, giu = false }, i) => {
      const d = path.join(top, String(i)); fs.mkdirSync(d); writeHex(d, mod, calls);
      return `(vvp -n "$0" "+dir=${d}" +limit=${limit} +giu=${giu ? 1 : 0} > "${d}/ra" 2>&1 || echo HONG >> "${d}/ra") &`;
    });
    cp.spawnSync("sh", ["-c", lenh.join("\n") + "\nwait", vvp]);
    return jobs.map(({ calls }, i) => {
      const ra = fs.readFileSync(path.join(top, String(i), "ra"), "utf8"), res = [];
      for (const l of ra.split("\n")) {
        const m = l.match(/^(KQ|BAY|HET|NHIP) (\d+)(?: (\S+))?$/); if (!m) continue;
        if (m[1] === "NHIP") { res[+m[2]].nhip = +m[3]; continue; }
        res[+m[2]] = m[1] === "KQ" ? { kq: m[3] === "-" ? null : m[3] } : { bay: m[1] === "HET" ? 9 : +m[3] };
      }
      if (/^HONG$/m.test(ra) || res.length !== calls.length || res.includes(undefined)) throw new Error("vvp lỗi hoặc thiếu kết quả / failed or missing results\n" + ra.slice(-500));
      return res;
    });
  } finally { fs.rmSync(top, { recursive: true, force: true }); }
}
const same = (a, b) => (a.bay ?? -1) === (b.bay ?? -1) && (a.kq ?? null) === (b.kq ?? null);
const show = x => x.bay ? `bẫy ${x.bay} (${BAY[x.bay]})` : x.kq === null ? "không kết quả" : String(x.kq);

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
// Bộ tính i64: mỗi lệnh một hàm, tên như trong i64.wast; so sánh trả i32; đổi kiểu i32 <-> i64.
// The i64 unit: one function per op, named as in i64.wast; comparisons return i32; i32 <-> i64 conversions.
const BIN64 = { add: 124, sub: 125, mul: 126, div_s: 127, div_u: 128, rem_s: 129, rem_u: 130, and: 131, or: 132, xor: 133, shl: 134,
  shr_s: 135, shr_u: 136, rotl: 137, rotr: 138 };
const CMP64 = { eq: 81, ne: 82, lt_s: 83, lt_u: 84, gt_s: 85, gt_u: 86, le_s: 87, le_u: 88, ge_s: 89, ge_u: 90 };
const UN64 = { clz: [121, 126, 126], ctz: [122, 126, 126], popcnt: [123, 126, 126], extend8_s: [194, 126, 126], extend16_s: [195, 126, 126],
  extend32_s: [196, 126, 126], eqz: [80, 126, 127], wrap_i64: [167, 126, 127], extend_i32_s: [172, 127, 126], extend_i32_u: [173, 127, 126] };
const ALU64_SRC = Object.entries(BIN64).map(([n, o]) => `@0:1 ${n} 126 126 : 126\n@32 0 @32 1 @${o}\n@11`)
  .concat(Object.entries(CMP64).map(([n, o]) => `@0:1 ${n} 126 126 : 127\n@32 0 @32 1 @${o}\n@11`))
  .concat(Object.entries(UN64).map(([n, [o, p, k]]) => `@0:1 ${n} ${p} : ${k}\n@32 0 @${o}\n@11`)).join("\n") + "\n";
function alu64Calls(seed = 54321n) {
  const M = (1n << 64n) - 1n;
  const E = [0n, 1n, 2n, 3n, M, M - 1n, (1n << 63n) - 1n, 1n << 63n, (1n << 63n) + 1n, 31n, 32n, 33n, 63n, 64n, 65n,
    0x5555555555555555n, 0xaaaaaaaaaaaaaaaan, 0xffffffffn, 0x100000000n, 0x80000000n, 0x7fffffffn, 0xffn, 0x8000n];
  let x = seed; const rnd = () => (x = (x * 6364136223846793005n + 1442695040888963407n) & M);
  const c = [];
  for (const n of Object.keys(BIN64).concat(Object.keys(CMP64))) {
    for (const a of E) for (const b of E) c.push({ ham: n, args: [a, b] });
    for (let i = 0; i < 40; i++) c.push({ ham: n, args: [rnd(), i % 4 ? rnd() : rnd() & 127n] });
  }
  for (const [n, [, p]] of Object.entries(UN64)) {
    const mask = p === 127 ? 0xffffffffn : M;
    for (const a of E) c.push({ ham: n, args: [a & mask] });
    for (let i = 0; i < 40; i++) c.push({ ham: n, args: [(rnd() >> BigInt(i % 64)) & mask] });
  }
  return c.map(k => ({ ...k, args: k.args.map(String) }));
}
// Tệp .lenh có dòng "# goi: hàm đối-số..." / .lenh files with "# goi: fn args..." lines (verilog/bai), vi-du có "# Chạy:"
function fileTests() {
  const out = [];
  const bai = path.join(HERE, "bai");
  for (const f of fs.readdirSync(bai).filter(f => f.endsWith(".lenh")).sort()) {
    const src = fs.readFileSync(path.join(bai, f), "utf8");
    const calls = [...src.matchAll(/^# goi: (\S+)(.*)$/gm)].map(m => ({ ham: m[1], args: m[2].trim().split(/\s+/).filter(Boolean) }));
    if (!calls.length) throw new Error(`bai/${f}: không có dòng "# goi:" / no "# goi:" lines`);
    out.push({ ten: "bai/" + f, src, calls });
  }
  const vd = path.join(ROOT, "vi-du");
  for (const f of fs.readdirSync(vd).filter(f => f.endsWith(".lenh")).sort()) {
    const src = fs.readFileSync(path.join(vd, f), "utf8");
    const m = src.match(/^# Chạy: node lenh\.js chay \S+ (\S+)((?: -?\d+)*)\s*$/m);
    if (m) out.push({ ten: "vi-du/" + f, src, calls: [{ ham: m[1], args: m[2].trim().split(/\s+/).filter(Boolean) }], neuCo: true });
  }
  return out;
}
// Ca từ br_table.wast, call_indirect.wast... (verilog/ca-wast.json, sinh bằng tao-ca-wast.js). Mô-đun nạp kiểu "lỏng tay":
// hàm ngoài tập được đánh dấu, ca gọi tới nó bỏ qua và đếm theo lý do. / Cases from the other .wast files; modules are
// loaded leniently: calls into functions outside the subset are skipped and counted by reason.
const WAST_T = { i32: 1, i64: 1 };              // kiểu giá trị lõi chạy được / value types the core runs
function wastTests() {
  const w = JSON.parse(fs.readFileSync(path.join(HERE, "ca-wast.json"), "utf8"));
  return w.nhom.map(g => ({
    ten: `${g.tep} #${g.stt} (bộ thử chính thức / official testsuite)`, bytes: Buffer.from(g.wasm, "hex"), longTay: true,
    calls: g.ca.map(c => {
      const vals = c.args.concat(c.kq ? [c.kq] : []);
      const kieu = vals.find(v => !WAST_T[v.split(":")[0]]);
      const args = c.args.map(v => v.split(":")[1]);
      const dacTa = c.bay ? { bay: c.bay } : { kq: c.kq ? c.kq.split(":")[1] : null };
      return { ham: c.ham, args, wargs: c.args, dacTa, boQua: kieu ? `giá trị ${kieu.split(":")[0]} (lõi chưa chạy / not in the core yet)` : null };
    }),
  }));
}
function allTests() {
  const t = [{ ten: "bộ tính i32 / i32 unit", src: ALU_SRC, calls: aluCalls() }, { ten: "bộ tính i64 / i64 unit", src: ALU64_SRC, calls: alu64Calls() }];
  const spec = JSON.parse(fs.readFileSync(path.join(HERE, "ca-dac-ta.json"), "utf8"));
  t.push({ ten: "i32.wast (bộ thử chính thức / official testsuite)", src: ALU_SRC, calls: spec.ca.map(c => ({ ham: c.ham, args: c.args, dacTa: c })) });
  return t.concat(wastTests(), fileTests());
}

// So mọi bài / compare everything. Trả / returns { tong, khop, lech: [...], boQua: [...], dacTa: số ca khớp đặc tả }
// opts.chiI32: lõi dịch với ATX_CHI_I32; hàm dùng i64 tính là ngoài tập. / core built with ATX_CHI_I32; i64 functions count as outside.
function compareAll(vvp, tests = allTests(), opts = {}) {
  const r = { tong: 0, khop: 0, lech: [], boQua: [], dacTa: 0, bai: 0, boQuaCa: {}, dacTaWast: 0 };
  const chay = [];
  for (const t of tests) {
    const bytes = t.bytes || assemble(t.src).bytes;
    if (!WebAssembly.validate(bytes)) { new WebAssembly.Module(bytes); }   // ném lỗi có chỗ hỏng / throws with the location
    let mod;
    try { mod = load(bytes, { longTay: !!t.longTay || !!opts.chiI32, chiI32: !!opts.chiI32 }); } catch (e) {
      if (t.longTay || opts.chiI32) { const k = `cả mô-đun / whole module: ${e.message.replace(/^.*?subset: /, "")}`; r.boQuaCa[k] = (r.boQuaCa[k] || 0) + t.calls.length; continue; }
      if (t.neuCo) { r.boQua.push(`${t.ten}: ${e.message}`); continue; } throw new Error(`${t.ten}: ${e.message}`); }
    const run = [];
    for (const c of t.calls) {
      const fn = mod.exports[c.ham];
      if (fn === undefined) throw new Error(`${t.ten}: không có hàm ${c.ham}`);
      const why = c.boQua || (mod.fns[fn].ngoai && `hàm ngoài tập / function outside: ${mod.fns[fn].ngoai.split(" / ")[0]}`);
      if (why) { r.boQuaCa[why] = (r.boQuaCa[why] || 0) + 1; continue; }
      run.push({ c, fn });
    }
    if (!run.length) continue;
    // Đối số vào lõi theo kiểu tham số: i32 cắt về 32 bit (32 bit cao = 0), i64 đủ 64 bit / args by parameter type
    const norm = (fn, args) => args.map((x, i) => BigInt.asUintN(mod.fns[fn].pt[i] === 0x7e ? 64 : 32, BigInt(x)));
    chay.push({ t, bytes, run, mod, calls: run.map(x => ({ fn: x.fn, args: norm(x.fn, x.c.args) })), giu: !!t.longTay });
  }
  const ra = runChips(vvp, chay);
  chay.forEach(({ t, bytes, run, mod }, ci) => {
    const chip = ra[ci];
    let seq = null;
    if (t.longTay) {                                 // so bằng chuỗi; Node chạy cả nhóm theo thứ tự / compare as strings
      const all = runNodeSeq(bytes, t.calls), at = new Map(t.calls.map((c, i) => [c, i]));
      seq = c => all[at.get(c)];
    }
    r.bai++;
    const coNgoai = mod.fns.some(f => f.ngoai);
    run.map(x => x.c).forEach((c, i) => {
      if (coNgoai && chip[i].bay === 6) {          // gọi qua bảng tới hàm ngoài tập / indirect call into an outside function
        const k = "gọi qua bảng tới hàm ngoài tập, biết lúc chạy / indirect call into a function outside, seen at run time";
        r.boQuaCa[k] = (r.boQuaCa[k] || 0) + 1; return;
      }
      const node = seq ? seq(c) : runNode(bytes, c.ham, c.args, mod.fns[run[i].fn].pt);
      r.tong++;
      let ok = same(node, chip[i]);
      if (c.dacTa) {                                // ca đặc tả: so cả với kết quả ghi trong đặc tả / spec case: also against the spec
        const want = c.dacTa.bay ? { bay: c.dacTa.bay } : { kq: c.dacTa.kq == null ? null : String(c.dacTa.kq) };
        if (!same(want, node)) throw new Error(`Node lệch đặc tả / Node differs from the spec: ${c.ham}(${c.args}) ${show(node)} ≠ ${show(want)}`);
        if (same(want, chip[i])) { if (t.longTay) r.dacTaWast++; else r.dacTa++; } else ok = false;
      }
      if (ok) r.khop++; else r.lech.push(`${t.ten}: ${c.ham}(${c.args.join(", ")}) Node ${show(node)}, chip ${show(chip[i])}`);
    });
  });
  return r;
}
// Số nhịp của vài chương trình: gọi hàm, bộ nhớ, nhân và dư i64, dư i32, dời và xoay i64.
// Clock counts of a few programs: calls, memory, i64 multiply and remainder, i32 remainder, i64 shifts and rotates.
const DO_NHIP = [["goi-ham", "fib", "20"], ["bo-nho", "sap_xep", "50"], ["do-nhip", "mu_du", "123456 1000003 2147483647"],
  ["do-nhip", "ucln", "1836311903 1134903170"], ["do-nhip", "bam", "200"]];
function nhip(vvp) {
  const jobs = DO_NHIP.map(([tep, ham, args]) => {
    const mod = load(assemble(fs.readFileSync(path.join(HERE, "bai", tep + ".lenh"), "utf8")).bytes);
    return { mod, calls: [{ fn: mod.exports[ham], args: args.split(" ").map(BigInt) }], limit: 9000000 };
  });
  return runChips(vvp, jobs).map(([r], i) => ({ ten: `${DO_NHIP[i][1]}(${DO_NHIP[i][2].split(" ").join(", ")})`, nhip: r.nhip }));
}
module.exports = { build, runChips, runNode, compareAll, allTests, nhip, hasTool, ALU_SRC };

if (require.main === module) {
  if (!hasTool("iverilog") || !hasTool("vvp")) { console.error("cần Icarus Verilog (iverilog, vvp) / needs Icarus Verilog"); process.exit(2); }
  if (process.argv[2] === "--nhip") { for (const x of nhip(build())) console.log(`${x.ten}: ${x.nhip} nhịp / clocks`); process.exit(0); }
  const defs = []; for (let i = 2; i < process.argv.length; i++) if (process.argv[i] === "-D") defs.push(process.argv[++i]);
  const r = compareAll(build(defs), allTests(), { chiI32: defs.includes("ATX_CHI_I32") });
  for (const l of r.lech.slice(0, 20)) console.log("✗ " + l);
  for (const l of r.boQua) console.log("- bỏ qua / skipped " + l);
  for (const [k, n] of Object.entries(r.boQuaCa)) console.log(`- bỏ ${n} ca .wast / skipped ${n} .wast cases: ${k}`);
  console.log(`${r.dacTaWast} ca từ br_table.wast, call_indirect.wast, i64.wast khớp kết quả ghi trong đặc tả / cases match the spec`);
  console.log(`${r.bai} mô-đun, ${r.tong} lời gọi: ${r.khop} khớp Node, ${r.lech.length} lệch; ${r.dacTa} ca khớp kết quả ghi trong i32.wast` +
    ` / ${r.bai} modules, ${r.tong} calls: ${r.khop} match Node, ${r.lech.length} differ; ${r.dacTa} cases match i32.wast`);
  process.exit(r.lech.length ? 1 : 0);
}
