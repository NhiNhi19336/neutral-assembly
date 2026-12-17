// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// So tệp chạy được do bộ dịch x86-64 sinh ra (ELF trên Linux, .exe trên Windows) với cùng mô-đun chạy bằng WebAssembly
// trên Node. Tệp này đứng riêng, chỉ cần Node (không cần LLVM, không cần phần còn lại của kho), để chép sang máy Windows.
//
//   node kiem-x64.js <thư mục gói thử>
//
// Thư mục gói có goi.json (do tools/goi-thu-windows.js tạo), các tệp .exe và .wasm. In từng bài khớp hay không, thoát 0
// nếu mọi bài khớp, 1 nếu có chỗ khác. Bài thử tests/x64.test.js dùng chung các hàm so ở đây.
"use strict";
const fs = require("fs");
const path = require("path");
const cp = require("child_process");

const TRAPS = { unreachable: 1, div0: 2, overflow: 3, oob: 4, stack: 5, conv: 6, table: 7, null: 8, sig: 9 };
const TRAP_MSG = { 1: "unreachable", 2: "integer divide by zero", 3: "integer overflow", 4: "out of bounds memory access", 5: "call stack exhausted",
  6: "invalid conversion to integer", 7: "out of bounds table access", 8: "uninitialized element", 9: "indirect call type mismatch" };
const KIND_BY_CODE = Object.fromEntries(Object.entries(TRAPS).map(([k, n]) => [100 + n, k]));

const u64 = v => BigInt.asUintN(64, BigInt(v));
const fdv = new DataView(new ArrayBuffer(8));
const f32bits = x => { fdv.setFloat32(0, x); return BigInt(fdv.getUint32(0)); };
const f64bits = x => { fdv.setFloat64(0, x); return fdv.getBigUint64(0); };
const bitsF32 = b => { fdv.setUint32(0, Number(b & 0xffffffffn)); return fdv.getFloat32(0); };
const bitsF64 = b => { fdv.setBigUint64(0, u64(b)); return fdv.getFloat64(0); };
// externref: bên x86-64 là số 64 bit (0 = null); bên Node mỗi số k khác 0 ứng với một đối tượng riêng H(k)
const HOBJ = new Map(), HNUM = new Map();
const H = k => { if (!HOBJ.has(k)) { const o = { k }; HOBJ.set(k, o); HNUM.set(o, k); } return HOBJ.get(k); };
const extNorm = v => v === null ? 0n : HNUM.has(v) ? HNUM.get(v) : "?";
// giá trị Node trả về -> số 64 bit như bên x86-64 ghi ra (i32 nới không dấu, số thực ở dạng bit)
const norm = (v, t) => t === 127 ? BigInt(v >>> 0) : t === 125 ? f32bits(v) : t === 124 ? f64bits(v) : t === 111 ? extNorm(v) : u64(v);
const arg = (a, t) => t === 126 ? BigInt.asIntN(64, BigInt(a)) : t === 125 ? bitsF32(BigInt(a)) : t === 124 ? bitsF64(BigInt(a))
  : t === 111 ? (u64(a) === 0n ? null : H(u64(a))) : Number(BigInt.asIntN(32, BigInt(a)));

// Phân loại lỗi bẫy của Node theo các loại bên x86-64 dùng
function kindOf(e) {
  if (e instanceof RangeError && /call stack/i.test(e.message)) return "stack";
  const s = e && e.message || "";
  if (/by zero/i.test(s)) return "div0";
  if (/float unrepresentable/i.test(s)) return "unrepr";        // V8 dùng một câu cho cả NaN lẫn ngoài khoảng
  if (/unrepresentable|overflow/i.test(s)) return "overflow";
  if (/table index is out of bounds|element segment out of bounds/i.test(s)) return "table";
  if (/null function or function signature mismatch/i.test(s)) return "nullsig";   // V8 gộp ô rỗng và sai chữ ký
  if (/out of bounds/i.test(s)) return "oob";
  if (/unreachable/i.test(s)) return "unreachable";
  return "khác: " + s;
}
const need = (ok, msg) => { if (!ok) throw new Error(msg); };

// Chạy dãy lệnh gọi trên tệp chạy được b.elf. Gặp bẫy thì chương trình dừng: ghi bẫy cho lệnh gọi đó rồi chạy lại từ đầu
// cho các lệnh gọi sau, giống bên Node tạo phiên bản mới.
function runX(b, calls) {
  const out = [], S = b.wide ? 16 : 8;                // mô-đun có v128: ô 16 byte cho mỗi đối số và kết quả (số hàm, số kết quả vẫn 8)
  let i = 0;
  while (i < calls.length) {
    const parts = [];
    for (let k = i; k < calls.length; k++) {
      const [name, args] = calls[k], f = b.funcs.find(f => f.name === name);
      const buf = Buffer.alloc(8 + S * args.length);
      buf.writeBigUInt64LE(BigInt(f.index), 0);
      args.forEach((a, j) => buf.writeBigUInt64LE(u64(a), 8 + S * j));
      parts.push(buf);
    }
    const r = cp.spawnSync(b.elf, [], { input: Buffer.concat(parts), maxBuffer: 1 << 28 });
    // EPIPE: chương trình dừng vì bẫy trước khi đọc hết đầu vào, chuyện bình thường; lỗi khác là không chạy được
    need(!r.error || r.error.code === "EPIPE" || r.error.code === "EOF", `không chạy được ${b.elf}: ${r.error && r.error.message}`);
    need(!r.signal, `chương trình chết vì tín hiệu ${r.signal}`);
    const so = r.stdout;
    let pos = 0;
    for (; i < calls.length; i++) {
      const f = b.funcs.find(f => f.name === calls[i][0]);
      if (pos + 8 + S * f.results.length > so.length) break;
      need(so.readBigUInt64LE(pos) === BigInt(f.results.length), "ô số kết quả sai"); pos += 8;
      const vals = [];
      for (let k = 0; k < f.results.length; k++, pos += S) {
        vals.push(so.readBigUInt64LE(pos));
        if (S === 16) need(f.results[k] === 0x7b || so.readBigUInt64LE(pos + 8) === 0n, "8 byte cao của kết quả vô hướng khác 0");
      }
      out.push({ vals });
    }
    if (r.status === 0) { need(i === calls.length, "chương trình thoát sớm"); need(pos === so.length, "thừa byte ra"); break; }
    need(pos === so.length, "kết quả dở dang trước bẫy");
    const kind = KIND_BY_CODE[r.status];
    need(kind, `mã thoát lạ ${r.status}: ${r.stderr}`);
    // Windows đổi \n thành \r\n chỉ khi ghi qua thư viện C; bộ dịch gọi thẳng WriteFile nên phải đúng từng byte
    need(r.stderr.toString() === `wasm trap: ${TRAP_MSG[TRAPS[kind]]}\n`, `câu báo bẫy sai: ${JSON.stringify(r.stderr.toString())}`);
    out.push({ trap: kind }); i++;
  }
  return out;
}
function runNode(b, calls) {
  let inst = null;
  return calls.map(([name, args]) => {
    if (!inst) inst = new WebAssembly.Instance(new WebAssembly.Module(b.bytes), {}).exports;
    const f = b.funcs.find(f => f.name === name);
    try {
      const r = inst[name](...args.map((a, j) => arg(a, f.params[j])));
      const arr = f.results.length === 0 ? [] : f.results.length === 1 ? [r] : r;
      return { vals: arr.map((v, k) => norm(v, f.results[k])) };
    } catch (e) { inst = null; return { trap: kindOf(e) }; }
  });
}
const show = r => r.trap ? "bẫy " + r.trap : r.vals.join(",");
function compare(b, calls) {
  const a = runX(b, calls), n = runNode(b, calls), bad = [];
  const same = (x, y) => show(x) === show(y) || (y.trap === "nullsig" && (x.trap === "null" || x.trap === "sig"));
  calls.forEach((c, k) => { if (!same(a[k], n[k])) bad.push(`${c[0]}(${c[1].join(", ")}): x86-64 ${show(a[k])}, Node ${show(n[k])}`); });
  return { bad, n: calls.length, x: a };
}

// So lệnh số thực. Mỗi hàm bọc một lệnh, nhận và trả BIT (meta[tên hàm] = { ins, out, code }: kiểu vào, kiểu ra, mã lệnh).
// Đặc tả WebAssembly để NaN ra là "không tất định": khi Node ra NaN, chỉ đòi (a) x86-64 cũng ra NaN, (b) nếu mọi NaN vào
// đều chuẩn (hoặc không có NaN vào) thì NaN ra chuẩn, (c) NaN ra có bit yên. abs, neg, copysign thì khớp từng bit.
const isNaNb = (v, t) => t === 125 ? ((v >> 23n) & 0xffn) === 0xffn && (v & 0x7fffffn) !== 0n : ((v >> 52n) & 0x7ffn) === 0x7ffn && (v & 0xfffffffffffffn) !== 0n;
const QUIET = { 125: 0x400000n, 124: 0x8000000000000n }, FRAC = { 125: 0x7fffffn, 124: 0xfffffffffffffn };
const SIGNOPS = new Set([139, 140, 152, 153, 154, 166]);
function fcompare(b, calls, meta) {
  const a = runX(b, calls), n = runNode(b, calls), bad = [], st = { nan: 0, conv: 0, overflow: 0 };
  calls.forEach(([name, args], k) => {
    const o = meta[name], A_ = a[k], N_ = n[k], tag = `${name}(${args.map(x => "0x" + BigInt(x).toString(16)).join(", ")})`;
    if (N_.trap) {
      const want = N_.trap === "unrepr" ? (isNaNb(BigInt(args[0]), o.ins[0]) ? "conv" : "overflow") : N_.trap;
      if (A_.trap !== want) bad.push(`${tag}: x86-64 ${show(A_)}, Node bẫy ${N_.trap} (đòi ${want})`); else st[want] = (st[want] || 0) + 1;
      return;
    }
    if (A_.trap) { bad.push(`${tag}: x86-64 ${show(A_)}, Node ${show(N_)}`); return; }
    const av = A_.vals[0], nv = N_.vals[0], t = o.out;
    if ((t === 125 || t === 124) && !SIGNOPS.has(o.code) && isNaNb(nv, t)) {
      st.nan++;
      if (!isNaNb(av, t)) { bad.push(`${tag}: Node ra NaN, x86-64 0x${av.toString(16)}`); return; }
      const nanIn = args.map((x, j) => [BigInt(x), o.ins[j]]).filter(([x, ti]) => (ti === 125 || ti === 124) && isNaNb(x, ti));
      const allCanon = nanIn.every(([x, ti]) => (x & FRAC[ti]) === QUIET[ti]);
      if (allCanon && (av & FRAC[t]) !== QUIET[t]) bad.push(`${tag}: NaN ra phải chuẩn, x86-64 0x${av.toString(16)}`);
      if ((av & QUIET[t]) === 0n) bad.push(`${tag}: NaN ra thiếu bit yên, x86-64 0x${av.toString(16)}`);
      return;
    }
    if (av !== nv) bad.push(`${tag}: x86-64 0x${av.toString(16)}, Node 0x${nv.toString(16)}`);
  });
  return { bad, n: calls.length, st, x: a };
}

// Chạy cả gói: goi.json = { bai: [{ ten, exe, wasm, funcs, calls, meta?, mong?, chi_mong? }] }. Số trong calls ghi dạng chuỗi.
// mong (nếu có): kết quả ghi tay cho vài lệnh gọi [chỉ số, chuỗi như show()], kiểm thêm ngoài việc khớp Node.
function runPackage(dir) {
  const g = JSON.parse(fs.readFileSync(path.join(dir, "goi.json"), "utf8"));
  let ok = true, total = 0;
  for (const t of g.bai) {
    const b = { elf: path.join(dir, t.exe), bytes: fs.readFileSync(path.join(dir, t.wasm)), funcs: t.funcs };
    const calls = t.calls.map(([name, args]) => [name, args.map(BigInt)]);
    let r;
    try {
      // chi_mong: chỉ so với kết quả ghi tay (chỗ Node khác có chủ ý, ví dụ trần bộ nhớ 256 trang)
      r = t.chi_mong ? { bad: [], n: calls.length, x: runX(b, calls) } : t.meta ? fcompare(b, calls, t.meta) : compare(b, calls);
    } catch (e) { r = { bad: ["lỗi khi chạy: " + e.message], n: calls.length, x: [] }; }
    for (const [k, want] of t.mong || []) if (!r.x[k] || show(r.x[k]) !== want) r.bad.push(`lệnh gọi ${k}: x86-64 ${show(r.x[k])}, ghi tay ${want}`);
    total += r.n;
    console.log(`${r.bad.length ? "KHÁC" : "khớp"}  ${t.ten}: ${r.n} lệnh gọi${r.bad.length ? ", " + r.bad.length + " chỗ khác" : ""}`);
    r.bad.slice(0, 5).forEach(s => console.log("      " + s));
    if (r.bad.length) ok = false;
  }
  console.log(ok ? `Tất cả khớp Node (${total} lệnh gọi, Node ${process.version}, ${process.platform} ${process.arch}).` : "Có chỗ khác Node, xem các dòng KHÁC ở trên.");
  return ok;
}

module.exports = { TRAPS, TRAP_MSG, u64, f32bits, f64bits, kindOf, runX, runNode, show, compare, fcompare, isNaNb, runPackage };
if (require.main === module) {
  if (!process.argv[2]) { console.error("cách dùng: node kiem-x64.js <thư mục gói thử>"); process.exit(2); }
  process.exit(runPackage(process.argv[2]) ? 0 : 1);
}
