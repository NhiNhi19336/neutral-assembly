// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Đối chiếu bảng hàm WASI trong src/wasi.js với tệp đặc tả witx của WASI preview1
// (nhánh wasi-0.1 của github.com/WebAssembly/WASI, thư mục preview1/witx).
// Đọc witx, hạ mỗi hàm xuống chữ ký WebAssembly lõi theo quy tắc hạ của witx, rồi so từng hàm.
// Chạy: node tools/doi-chieu-wasi.js <thư-mục-witx> [--ghi tests/wasi-preview1.txt] [--cau-truc] [--bang]
//       (--bang in bảng Markdown 46 hàm cho docs/WASI.md, tên tham số lấy từ witx)
//       node tools/doi-chieu-wasi.js --libc __wasilibc_real.c   (so với khai báo C trong wasi-libc)
//       node tools/doi-chieu-wasi.js            (so với bản trích tests/wasi-preview1.txt)
"use strict";
const fs = require("fs");
const path = require("path");
const W = require("../src/wasi.js");

// ---------- Đọc biểu thức S (witx) ----------
function sexpr(text) {
  const toks = text.replace(/;;[^\n]*/g, " ").match(/\(|\)|"[^"]*"|[^\s()]+/g) || [];
  let i = 0;
  const read = () => {
    const t = toks[i++];
    if (t === "(") { const l = []; while (toks[i] !== ")") { if (i >= toks.length) throw new Error("thiếu )"); l.push(read()); } i++; return l; }
    if (t === ")") throw new Error("thừa )");
    return t;
  };
  const out = []; while (i < toks.length) out.push(read()); return out;
}

// ---------- Kiểu: hạ xuống i32 (127) hay i64 (126), tính kích thước và căn lề ----------
const I32 = 127, I64 = 126, F32 = 125, F64 = 124;
const PRIM = { u8: [1, I32], s8: [1, I32], u16: [2, I32], s16: [2, I32], u32: [4, I32], s32: [4, I32], char: [4, I32],
  u64: [8, I64], s64: [8, I64], f32: [4, F32], f64: [8, F64] };
function loadTypes(dir) {
  const T = new Map();
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith(".witx")))
    for (const e of sexpr(fs.readFileSync(path.join(dir, f), "utf8")))
      if (Array.isArray(e) && e[0] === "typename") T.set(e[1], e[2]);
  return T;
}
function makeKit(T) {
  const resolve = t => { let k = 0; while (typeof t === "string" && t.startsWith("$")) { if (!T.has(t)) throw new Error("không thấy kiểu " + t); t = T.get(t); if (++k > 50) throw new Error("vòng kiểu"); } return t; };
  const isPtr = t => Array.isArray(t) && t[0] === "@witx" && (t[1] === "pointer" || t[1] === "const_pointer");
  const tagOf = t => {   // (@witx tag X) hoặc (@witx repr X) ở đầu enum, flags, union, variant
    const a = t.find(x => Array.isArray(x) && x[0] === "@witx" && (x[1] === "tag" || x[1] === "repr"));
    return a ? a[2] : null;
  };
  // kích thước, căn lề trong bộ nhớ (để kiểm vị trí trường trong bài thử)
  function layout(t0) {
    const t = resolve(t0);
    if (typeof t === "string") { if (t === "string") return { size: 8, align: 4 }; const p = PRIM[t]; if (!p) throw new Error("kiểu lạ " + t); return { size: p[0], align: p[0] }; }
    if (isPtr(t)) return { size: 4, align: 4 };
    switch (t[0]) {
      case "handle": return { size: 4, align: 4 };
      case "list": return { size: 8, align: 4 };
      case "enum": case "flags": return layout(tagOf(t) || "u32");
      case "record": {
        let off = 0, al = 1; const fields = [];
        for (const f of t.slice(1).filter(x => Array.isArray(x) && x[0] === "field")) {
          const L = layout(f[2]); off = Math.ceil(off / L.align) * L.align; fields.push([f[1], off, L.size]); off += L.size; al = Math.max(al, L.align);
        }
        return { size: Math.ceil(off / al) * al, align: al, fields };
      }
      case "union": case "variant": {
        const tag = layout(tagOf(t)); let size = 0, al = tag.align;
        const cases = t.slice(1).filter(x => !(Array.isArray(x) && x[0] === "@witx")).map(c => Array.isArray(c) && c[0] === "case" ? c[2] : c).filter(Boolean);
        for (const c of cases) { const L = layout(c); size = Math.max(size, L.size); al = Math.max(al, L.align); }
        const payload = Math.ceil(tag.size / al) * al;
        return { size: Math.ceil((payload + size) / al) * al, align: al, payload };
      }
    }
    throw new Error("kiểu lạ " + JSON.stringify(t));
  }
  // hạ một tham số: số nguyên ≤ 32 bit, con trỏ, handle -> i32; 64 bit -> i64; chuỗi, danh sách -> hai i32 (địa chỉ, độ dài)
  function lowerParam(t0) {
    const t = resolve(t0);
    if (typeof t === "string") { if (t === "string") return [I32, I32]; const p = PRIM[t]; if (!p) throw new Error("kiểu lạ " + t); return [p[1]]; }
    if (isPtr(t)) return [I32];
    switch (t[0]) {
      case "handle": return [I32];
      case "list": return [I32, I32];
      case "enum": case "flags": return lowerParam(tagOf(t) || "u32");
    }
    throw new Error("không hạ được tham số kiểu " + JSON.stringify(t) + " theo giá trị");
  }
  return { resolve, layout, lowerParam };
}
// Một hàm: (@interface func (export "tên") (param $x T)… (result $error (expected [T] (error $errno))) [(@witx noreturn)])
// Kết quả expected: hàm trả i32 (mã lỗi errno); giá trị trả về T thành tham số con trỏ thêm vào cuối (tuple: mỗi phần một con trỏ).
function lowerFuncs(dir) {
  const T = loadTypes(dir), K = makeKit(T);
  const file = fs.readdirSync(dir).find(f => /preview1\.witx$/.test(f));
  const mod = sexpr(fs.readFileSync(path.join(dir, file), "utf8")).find(e => Array.isArray(e) && e[0] === "module");
  const out = [];
  for (const e of mod.filter(x => Array.isArray(x) && x[0] === "@interface" && x[1] === "func")) {
    const name = e[2][1].replace(/"/g, "");
    const params = [], results = [], names = [];
    for (const p of e.slice(3)) {
      if (!Array.isArray(p)) continue;
      if (p[0] === "param") {
        const lo = K.lowerParam(p[2]), n = p[1].replace(/^\$/, "");
        params.push(...lo);
        names.push(...(lo.length === 2 ? [n + "_ptr", n + "_len"] : [n]));
      }
      else if (p[0] === "result") {
        const ex = p[2];
        if (!Array.isArray(ex) || ex[0] !== "expected") throw new Error(name + ": kết quả không phải expected");
        const err = ex.find(x => Array.isArray(x) && x[0] === "error");
        if (!err || err[1] !== "$errno") throw new Error(name + ": lỗi không phải $errno");
        const ok = ex.slice(1).filter(x => x !== err);
        for (const v of ok) {
          if (Array.isArray(v) && v[0] === "tuple") v.slice(1).forEach((_, i) => { params.push(I32); names.push(`ra${i + 1}`); });
          else { params.push(I32); names.push("ra"); }
        }
        results.push(K.layout("$errno").size <= 4 ? I32 : I64);
      }
    }
    out.push({ name, params, results, names });
  }
  return { funcs: out, kit: K, mod: mod[1] };
}

// Nguồn thứ hai, độc lập với bộ hạ witx ở trên: khai báo hàm nhập viết bằng C trong wasi-libc
// (libc-bottom-half/sources/__wasilibc_real.c), mỗi hàm có __import_name__ và kiểu int32_t / int64_t.
function fromLibc(file) {
  const src = fs.readFileSync(file, "utf8"), out = new Map();
  const re = /(int32_t|void)\s+__imported_wasi_snapshot_preview1_(\w+)\s*\(([^)]*)\)\s*__attribute__\(\(__import_module__\("wasi_snapshot_preview1"\),\s*__import_name__\("(\w+)"\)\)\)/g;
  let m;
  while ((m = re.exec(src))) {
    if (m[2] !== m[4]) throw new Error(`tên C ${m[2]} khác tên nhập ${m[4]}`);
    const ps = m[3].trim() === "void" || !m[3].trim() ? [] : m[3].split(",").map(x => x.trim().split(/\s+/)[0]);
    out.set(m[4], { name: m[4], params: ps.map(t => ({ int32_t: I32, int64_t: I64 })[t] ?? (() => { throw new Error("kiểu C lạ " + t); })()), results: m[1] === "void" ? [] : [I32] });
  }
  return [...out.values()];
}
const line = f => `${f.name} ${f.params.join(" ")} : ${f.results.join(" ")}`.replace(/  +/g, " ");
const args = process.argv.slice(2);
const FIX = path.join(__dirname, "..", "tests", "wasi-preview1.txt");
let spec;
if (args[0] && !args[0].startsWith("--")) {
  const r = lowerFuncs(args[0]);
  if (r.mod !== "$" + W.MODULE) throw new Error("tên mô-đun trong witx là " + r.mod);
  spec = r.funcs.map(line);
  // mã lỗi errno: thứ tự trong enum là giá trị số
  const en = r.kit.resolve("$errno").filter(x => typeof x === "string" && x.startsWith("$")).map(x => x.slice(1));
  if (en.join(" ") !== W.ERRNO.join(" ")) { console.log("Bảng errno khác đặc tả"); process.exit(1); }
  console.log(`Khớp: ${en.length} mã lỗi errno, đúng thứ tự`);
  if (args.includes("--ghi")) fs.writeFileSync(args[args.indexOf("--ghi") + 1] || FIX,
    "# Trích từ preview1/witx/wasi_snapshot_preview1.witx (nhánh wasi-0.1 của WebAssembly/WASI) bằng tools/doi-chieu-wasi.js.\n" +
    "# Mỗi dòng: tên tham-số… : kết-quả… (127 i32, 126 i64), đã hạ theo quy tắc của witx.\n" + spec.join("\n") + "\n");
  if (args.includes("--bang")) {
    const T = { 127: "i32", 126: "i64" };
    console.log("| Hàm | Dòng `@0:3` (chữ ký) | Tham số theo thứ tự |\n|---|---|---|");
    for (const f of r.funcs) console.log(`| \`${f.name}\` | \`${f.params.join(" ")} : ${f.results.join(" ")}\` | ${f.names.map((n, i) => `${n} ${T[f.params[i]]}`).join(", ") || "(không)"} |`);
  }
  if (args.includes("--cau-truc")) for (const t of ["$iovec", "$ciovec", "$fdstat", "$filestat", "$prestat", "$prestat_dir", "$event", "$subscription", "$subscription_u", "$subscription_clock", "$dirent"]) {
    const L = r.kit.layout(t); console.log(t, "kích thước", L.size, "căn lề", L.align, L.fields ? L.fields.map(f => `${f[0]}@${f[1]}`).join(" ") : "");
  }
} else if (args.includes("--libc")) {
  spec = fromLibc(args[args.indexOf("--libc") + 1]).map(line);
  console.log(`Đọc ${spec.length} khai báo nhập trong wasi-libc`);
} else spec = fs.readFileSync(FIX, "utf8").split("\n").filter(l => l && !l.startsWith("#"));
let ours = Object.entries(W.FUNCS).map(([name, [params, results]]) => line({ name, params, results }));
// wasi-libc không khai báo proc_raise (đặc tả preview1 vẫn có); so 45 hàm còn lại
if (args.includes("--libc")) { ours = ours.filter(l => !l.startsWith("proc_raise ")); console.log("Bỏ qua proc_raise: wasi-libc không khai báo hàm này"); }
const miss = spec.filter(l => !ours.includes(l)), extra = ours.filter(l => !spec.includes(l));
if (miss.length || extra.length) {
  if (miss.length) console.log("THIẾU hoặc SAI (đặc tả có, bảng không):\n  " + miss.join("\n  "));
  if (extra.length) console.log("THỪA hoặc SAI (bảng có, đặc tả không):\n  " + extra.join("\n  "));
  process.exit(1);
}
if (spec.length !== ours.length) { console.log("số hàm khác nhau"); process.exit(1); }
console.log(`Khớp: ${spec.length} hàm WASI preview1, đúng tên và đúng chữ ký`);
