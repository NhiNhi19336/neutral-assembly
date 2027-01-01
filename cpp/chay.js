// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// C, C++ -> .wasm -> mã @ -> .wasm. Bản ghép lại phải cùng từng lệnh với bản gốc (WABT đọc, không phải @_x tự khen) và chạy ra
// y như chính chương trình đó biên dịch thẳng cho máy này, trên Node và trên wazero.
// C, C++ -> .wasm -> @ codes -> .wasm. The rebuilt file must hold the same instructions as the original (as read by WABT, not
// by @_x itself) and behave exactly like the same program compiled natively, on Node and on wazero.
//   node cpp/chay.js [clang++-20]     cần clang, lld, wabt, wasi-libc, libc++ cho wasm32, Go / needs these installed
"use strict";
const fs = require("fs"), os = require("os"), path = require("path"), cp = require("child_process"), { promisify } = require("util");
const { assemble } = require("../src/ghep.js");
const { disassemble } = require("../src/tach.js");
const { runNode, runGo, diff } = require("../wazero/chay.js");

const CXX = process.argv[2] || "clang++", exec = promisify(cp.execFile);
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "atx-cpp-"));
process.on("exit", () => fs.rmSync(TMP, { recursive: true, force: true }));
const src = f => path.join(__dirname, f), tmp = f => path.join(TMP, f);

const ARGS = ["một", "hai ba", "-4"], STDIN = "Xin chào @_x\nxin chào  Việt Nam ✓ @_x\n\n" + "0123456789 ".repeat(50) + "\nkhông xuống dòng cuối";
const BASE = ["-Wall", "-Wextra", "-Werror", "-ffp-contract=off"];
const isC = p => p.endsWith(".c");
const tool = p => isC(p) ? [CXX.replace("clang++", "clang"), "-std=c17", ...BASE] : [CXX, "-std=c++20", ...BASE];
const LEVELS = [["-O0"], ["-Os"], ["-O2"], ["-O3", "-msimd128"]];
const PROGS = fs.readdirSync(__dirname).filter(f => /\.(c|cpp)$/.test(f) && f !== "khong-ngoai-le.cpp");

// Văn bản WAT của WABT, thay chỉ số kiểu bằng chính chữ ký (hai bên đánh số kiểu khác thứ tự).
// WABT's text with type indices replaced by the signatures themselves (the two files number their types differently).
function wat(bytes) {
  const f = tmp(`w${process.hrtime.bigint()}.wasm`); fs.writeFileSync(f, bytes);
  const r = cp.spawnSync("wasm2wat", ["--no-debug-names", f], { maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error("wasm2wat: " + r.stderr);
  const types = new Map(), t = r.stdout.toString();
  for (const m of t.matchAll(/^  \(type \(;(\d+);\) (.*)\)$/gm)) types.set(m[1], m[2]);
  return t.replace(/^  \(type \(;.*\n/gm, "").replace(/\(type (\d+)\)/g, (_, i) => types.get(i)).replace(/\(import .*/g, s => s.replace(/\(;\d+;\) /, ""));
}
const sameOps = (a, b) => { const x = wat(a).split("\n"), y = wat(b).split("\n"), i = x.findIndex((l, k) => l !== y[k]); return x.length === y.length && i < 0 ? x.length : -1; };

async function pool(items, f, n = Math.max(2, os.cpus().length)) {
  const out = []; let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await f(items[k]); } }));
  return out;
}

// Tính năng ngoài WebAssembly 2.0: @_x phải từ chối kèm lý do, không được đọc sai. / Beyond WebAssembly 2.0: @_x must refuse with a reason, never misread.
const BEYOND = [
  ["gọi đuôi / tail call", ["-mtail-call"], "int g(int); int f(int x) { [[clang::musttail]] return g(x + 1); } __attribute__((noinline)) int g(int x) { return x * 2; }"],
  ["ngoại lệ / exceptions", ["-fwasm-exceptions", "-Wl,--allow-undefined"], "void g(); int f() { try { g(); } catch (...) { return 1; } return 0; }"],
  ["nguyên tử / atomics", ["-matomics", "-mbulk-memory"], "int f(int* p) { return __atomic_fetch_add(p, 1, __ATOMIC_SEQ_CST); }"],
  ["SIMD nới lỏng / relaxed SIMD", ["-mrelaxed-simd"], "typedef float v __attribute__((vector_size(16))); v f(v a, v b, v c) { return __builtin_wasm_relaxed_madd_f32x4(a, b, c); }"],
  ["bộ nhớ 64 bit / 64-bit memory", ["--target=wasm64"], "int f(int* p) { return *p; }"],
];

(async () => {
  const native = Object.fromEntries(await pool(PROGS, async p => {
    const exe = tmp(p + ".exe"); const [cc, ...std] = tool(p); await exec(cc, [...std, "-O2", src(p), "-o", exe]);
    const r = cp.spawnSync(exe, ARGS, { input: STDIN });
    return [p, { calls: [], globals: {}, memory: "", host: [], exit: r.status, stdout: r.stdout.toString("base64"), stderr: r.stderr.toString("base64") }];
  }));
  const jobs = await pool(PROGS.flatMap(p => LEVELS.map(l => [p, l])), async ([p, l]) => {
    const out = tmp(p + l.join("") + ".wasm");
    const [cc, ...std] = tool(p);
    await exec(cc, ["--target=wasm32-wasi", ...std, ...l, src(p), ...(isC(p) ? [] : ["-fno-exceptions", src("khong-ngoai-le.cpp")]), "-o", out]);
    const orig = fs.readFileSync(out), text = disassemble(orig, { comments: false });
    return { Name: `${p} ${l.join(" ")}`, orig, text, Start: true, Args: [tmp(p + ".exe"), ...ARGS], Stdin: Buffer.from(STDIN).toString("base64"), Calls: [], Globals: [], native: native[p] };
  });
  let bad = 0;
  const fail = (n, why) => { bad++; console.log(`✗ ${n}: ${why}`); };
  const withWasm = (j, bytes) => ({ ...j, orig: undefined, text: undefined, Wasm: Buffer.from(bytes).toString("base64") });
  const rebuilt = [];
  for (const j of jobs) {
    const b = assemble(j.text).bytes; j.back = withWasm(j, b); rebuilt.push(j.back);
    const lines = sameOps(j.orig, b), twice = Buffer.from(assemble(disassemble(b, { comments: false })).bytes).equals(Buffer.from(b));
    if (lines < 0) fail(j.Name, "lệnh khác bản gốc / instructions differ from the original");
    if (!twice) fail(j.Name, "đọc và ghép lần hai ra byte khác / a second round trip changes bytes");
    for (const [what, w] of [["bản gốc / original", withWasm(j, j.orig)], ["qua @_x / through @_x", j.back]]) {
      const d = diff(j, j.native, runNode(w)); if (d) fail(j.Name, `${what}, Node: ${d.replace("Node", "máy thật / native")}`);
    }
    console.log(`  ${j.Name}: ${b.length} byte, ${lines} dòng WAT giống / equal WAT lines`);
  }
  runGo("compiler", rebuilt).forEach((r, i) => { const d = diff(rebuilt[i], jobs[i].native, r); if (d) fail(rebuilt[i].Name, `qua @_x, wazero: ${d}`); });

  // Cài lỗi: đổi một lệnh @ trong mỗi bản, cách so theo lệnh phải thấy. / Plant faults: change one @ op in each file; the instruction check must see it.
  const caught = jobs.filter(j => { const t = j.text.replace(/@106(?![\d:])/, "@107"); return t !== j.text && sameOps(j.orig, assemble(t).bytes) < 0; }).length;
  if (caught !== jobs.length) fail("lỗi cài / planted faults", `${caught}/${jobs.length}`);
  // Đổi nghĩa phép tính: bài so kết quả phải thấy. / Change what the arithmetic means: the output check must see it.
  for (const [p, from, to] of [["sha256.cpp", "@119", "@120"], ["so-thuc.cpp", "@160", "@161"], ["da-hinh.cpp", "@126", "@124"], ["ham-con-tro.c", "@117", "@118"]]) {
    const j = jobs.find(x => x.Name === p + " -O2"), t = j.text.replace(new RegExp(from + "(?![\\d:])", "g"), to);
    if (t === j.text || !diff(j, j.native, runNode(withWasm(j, assemble(t).bytes)))) fail(p, `đổi ${from} thành ${to} mà không bị bắt / not caught`);
  }
  for (const [name, flags, code] of BEYOND) {
    const f = tmp("beyond.cpp"), o = tmp("beyond.wasm"); fs.writeFileSync(f, code);
    await exec(CXX, ["--target=wasm32", "-O1", "-nostdlib", "-Wl,--no-entry", "-Wl,--export-all", ...flags, f, "-o", o]);
    let why = null; try { disassemble(fs.readFileSync(o)); } catch (e) { why = e.message; }
    if (why) console.log(`  từ chối / refused: ${name}: ${why}`); else fail(name, "không bị từ chối / was not refused");
  }
  console.log(`${PROGS.filter(isC).length} chương trình C, ${PROGS.filter(p => !isC(p)).length} C++ x ${LEVELS.length} mức tối ưu = ${jobs.length} bản; ${bad} chỗ hỏng; lỗi cài bị bắt ${caught}/${jobs.length} / C and C++ programs x optimisation levels, failures, planted faults caught`);
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e.stderr || e); process.exit(1); });
