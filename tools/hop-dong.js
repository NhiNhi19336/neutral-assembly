// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Hợp đồng hàm: đọc các dòng chú thích "#! pre:", "#! post:", "#! trap:" ngay dưới dòng "@0:1" của mỗi hàm thư viện.
// Function contracts: reads the comment lines "#! pre:", "#! post:", "#! trap:" right under each library "@0:1" line.
//
//   #! pre:  điều kiện đầu vào; sai thì bỏ qua lệnh gọi đó / input condition; calls that break it are skipped
//   #! post: kết quả phải đạt khi pre đúng và lệnh gọi không bẫy / must hold when pre holds and the call did not trap
//   #! trap: lệnh gọi bẫy khi và chỉ khi điều kiện này đúng / the call traps if and only if this holds
//
// Tên trong biểu thức / names in expressions: a b c d e f = tham số theo thứ tự / params in order; r = kết quả (một kết quả)
// hoặc r0 r1 / result, or r0 r1 for two. Mọi giá trị là số nguyên không âm theo bit (i32 0..2^32-1, i64 0..2^64-1).
// Every value is the unsigned reading of its bits. Hàm / functions: s32 s64 (đọc có dấu / signed), f32 (bit -> số thực / bits
// to float), isnan, min, max, byte(x, i). Toán tử như JavaScript; == so giá trị số, nên 0 == f32(r) đúng khi r là 0.0 / operators as in JavaScript; == compares numeric values.
// Chỉ dùng trong bài thử; chú thích không đổi byte nào của mã máy. / Used only by tests; comments change no byte of the code.
//
//   node tools/hop-dong.js     kiểm mọi hàm có kết quả đều có "#! post:" / checks every function with results has "#! post:"
"use strict";
const fs = require("fs"), path = require("path");

const ALLOWED = new Set(["a", "b", "c", "d", "e", "f", "r", "r0", "r1", "r2", "s32", "s64", "f32", "isnan", "min", "max", "byte"]);
// Tách từ và chỉ cho phép đúng các thứ trên, để biểu thức không gọi được gì khác. / Tokenize and allow only the above.
function compile(src, where) {
  const toks = src.match(/0x[0-9a-fA-F]+|\d+(?:\.\d+)?|[A-Za-z_]\w*|==|!=|<=|>=|&&|\|\||<<|>>|\*\*|[-+*\/%<>!&|^~?:(),]|\s+|./g) || [];
  const out = toks.map(t => {
    if (/^\s+$/.test(t)) return t;
    if (/^(0x[0-9a-fA-F]+|\d+)$/.test(t)) return t + "n";
    if (/^\d+\.\d+$/.test(t)) return t;
    if (t === "true" || t === "false") return t;
    if (/^[A-Za-z_]/.test(t)) { if (!ALLOWED.has(t)) throw new Error(`${where}: tên không cho phép / name not allowed: ${t}`); return t; }
    if (/^(==|!=|<=|>=|&&|\|\||<<|>>|\*\*|[-+*\/%<>!&|^~?:(),])$/.test(t)) return t;
    throw new Error(`${where}: ký tự lạ / unexpected character: ${JSON.stringify(t)}`);
  }).join("");
  // eslint-disable-next-line no-new-func
  const fn = new Function("H", "with (H) { return (" + out + "); }");
  return env => fn(Object.assign(Object.create(HELPERS), env));
}
const HELPERS = Object.freeze({
  s32: x => BigInt.asIntN(32, x), s64: x => BigInt.asIntN(64, x),
  f32: x => { const v = new DataView(new ArrayBuffer(4)); v.setUint32(0, Number(BigInt.asUintN(32, x)), true); return v.getFloat32(0, true); },
  isnan: x => Number.isNaN(x), min: (x, y) => x < y ? x : y, max: (x, y) => x > y ? x : y,
  byte: (x, i) => (x >> (8n * BigInt(i))) & 255n,
});

// parse(text, file) -> Map tên / name -> { pre: [fn], post: [fn], trap: [fn], results: số kết quả / result count, line }
function parse(text, file = "?") {
  const map = new Map(); let cur = null;
  text.split("\n").forEach((line, i) => {
    const f = line.match(/^@0:1\s+-?([A-Za-z_]\w*)\s*([^#]*)/);
    if (f) { const rs = f[2].includes(":") ? f[2].split(":")[1].trim().split(/\s+/).filter(Boolean).length : 0; cur = { pre: [], post: [], trap: [], results: rs, line: i + 1, src: [] }; map.set(f[1], cur); return; }
    const c = line.match(/^\s*#!\s*(pre|post|trap)\s*:\s*(.+?)\s*$/);
    if (c) {
      if (!cur) throw new Error(`${file}:${i + 1}: hợp đồng không nằm dưới hàm nào / contract outside a function`);
      cur[c[1]].push(compile(c[2], `${file}:${i + 1}`)); cur.src.push(`${c[1]}: ${c[2]}`);
      return;
    }
    if (/^@/.test(line) && !/^@0:2\b/.test(line)) cur = cur && cur.locked ? cur : (cur ? Object.assign(cur, { locked: true }) : null);
    if (cur && cur.locked && /^\s*#!/.test(line)) throw new Error(`${file}:${i + 1}: hợp đồng phải ngay dưới @0:1 / a contract must sit right under @0:1`);
  });
  return map;
}

// check(c, args, results) -> null nếu đạt, hoặc chuỗi mô tả chỗ sai / null if it holds, or a description of the failure.
// args, results: mảng BigInt không dấu; results = "trap" nếu lệnh gọi bẫy / unsigned BigInts; "trap" if the call trapped.
function check(c, args, results) {
  const env = {}; "abcdef".split("").forEach((k, i) => { if (i < args.length) env[k] = args[i]; });
  const pre = c.pre.every(p => p(env));
  if (c.trap.length) {
    const want = c.trap.some(p => p(env)), got = results === "trap";
    if (want !== got) return got ? "bẫy mà hợp đồng không cho / trapped against the contract" : "không bẫy mà hợp đồng bảo bẫy / did not trap though the contract says it should";
  }
  if (!pre || results === "trap") return pre ? null : "skip";
  if (c.results === 1) env.r = results[0];
  results.slice(0, c.results).forEach((v, i) => { env["r" + i] = v; });
  for (let i = 0; i < c.post.length; i++) if (!c.post[i](env)) return `post sai / post fails: ${c.src.filter(s => s.startsWith("post"))[i]}`;
  return null;
}

// Hàm không cần hợp đồng: io (thử bằng cả chương trình WASI) và hàm nội bộ. / Exempt: io (tested as whole WASI programs), internals.
const EXEMPT_FILES = new Set(["io.lenh"]);
const EXEMPT = /_dec_core$/;
function loadAll(root = path.join(__dirname, "..")) {
  const all = new Map();
  for (const f of fs.readdirSync(path.join(root, "lib")).filter(f => f.endsWith(".lenh")).sort())
    for (const [n, c] of parse(fs.readFileSync(path.join(root, "lib", f), "utf8"), "lib/" + f)) all.set(n, Object.assign(c, { file: f }));
  return all;
}
module.exports = { compile, parse, check, loadAll, EXEMPT_FILES, EXEMPT };

if (require.main === module) {
  let all; try { all = loadAll(); } catch (e) { console.error("✗ " + e.message); process.exit(1); }
  const missing = [], trivial = [];
  let withResults = 0, withContract = 0;
  for (const [n, c] of all) {
    if (EXEMPT_FILES.has(c.file) || EXEMPT.test(n)) continue;
    if (c.results) { withResults++; if (!c.post.length) missing.push(`lib/${c.file}:${c.line} ${n}`); }
    if (c.src.length) withContract++;
    if (c.src.length && c.src.every(s => /^post:\s*true\b/.test(s))) trivial.push(n);
  }
  console.log(`hợp đồng / contracts: ${withContract} hàm có / functions have one; ${withResults - missing.length}/${withResults} hàm có kết quả có post / functions with results have a post` +
    (trivial.length ? `; ${trivial.length} chỉ ghi "true" (không có tính chất đơn giản) / only "true": ${trivial.join(", ")}` : ""));
  if (missing.length) { console.error("✗ thiếu #! post: / missing #! post:\n  " + missing.join("\n  ")); process.exit(1); }
}
