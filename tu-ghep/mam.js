// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Bộ sinh mã @ dùng chung: dịch nguồn .mam thành .lenh, mỗi câu lệnh một dòng mã @, câu gốc ở chú thích cuối dòng.
// The shared @ code generator: .mam source to .lenh, one statement per line of @ codes, the original as the comment.
//
// Ngôn ngữ nguồn chỉ đủ dùng cho các công cụ viết bằng @_x / the source language is just big enough for tools written in @_x:
//   import f(kiểu…) -> kiểu;   const X = số;   var x;   fn f(a, b: i64) -> i32 { … }   export fn …
//   let x = e;  x = e;  x += e;  u8[e] = e;  if e {…} else {…}  while e {…}  break;  continue;  return e;  f(…);
//   Phép tính, so sánh không dấu; <s >s <=s >=s có dấu. "chuỗi" = hai đối số (địa chỉ, độ dài). a.b(…) = lệnh máy a.b.
//   Arithmetic and comparisons are unsigned; <s >s <=s >=s are signed. A "string" is two arguments. a.b(…) is the raw op a.b.
"use strict";
const path = require("path"), BM = require(path.join(process.env.ATX_REPO || path.join(__dirname, ".."), "src/bang-ma.js"));
const OP = new Map(BM.OPS.map(o => [o.ref, o])), KIEU = { i32: 127, i64: 126 };

// tep: [{ ten, chu }]; bang: { hang: {tên: số}, chuoi: địa chỉ đầu vùng chuỗi, het: địa chỉ cuối }
function dich(tep, bang) {
  const nguon = tep.map(t => t.chu).join("\n");
  const RE = /\s+|\/\/[^\n]*|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)'|0x[0-9a-fA-F]+|\d+|[A-Za-z_][\w.]*|[<>]=?s\b|<<|>>|->|[<>=!]=|&&|\|\||\+=|-=|\|=|[^\s]/gy;
  const T = [...nguon.matchAll(RE)].filter(m => !/^(\s|\/\/)/.test(m[0])).map(m => ({ s: m[0], i: m.index }));
  let k = 0;
  const loi = m => { let n = nguon.slice(0, (T[k] || T[T.length - 1]).i).split("\n").length, i = 0, d;
    while (n > (d = tep[i].chu.split("\n").length)) { n -= d; i++; }
    throw new Error(`${tep[i].ten} dòng ${n}: ${m} (gặp ${(T[k] || {}).s})`); };
  const la = s => T[k] && T[k].s === s, an = s => la(s) && ++k, can = s => an(s) || loi("cần " + s), chu1 = () => { const s = T[k].s; if (!/^[A-Za-z_]/.test(s)) loi("cần tên"); k++; return s; };
  const kieu = () => { const t = chu1(); if (!KIEU[t]) loi("kiểu lạ"); return t; };
  const HANG = { ...bang.hang }, TOAN = {}, HAM = {}, chuoi = new Map(), ra = [];
  let vung = bang.chuoi, bien, vong;

  const BAC = [["||"], ["&&"], ["|"], ["^"], ["&"], ["==", "!="], ["<", ">", "<=", ">=", "<s", ">s", "<=s", ">=s"], ["<<", ">>"], ["+", "-"], ["*", "/", "%"]];
  const TEN = { "|": "or", "^": "xor", "&": "and", "==": "eq", "!=": "ne", "<": "lt_u", ">": "gt_u", "<=": "le_u", ">=": "ge_u", "<s": "lt_s", ">s": "gt_s", "<=s": "le_s", ">=s": "ge_s", "<<": "shl", ">>": "shr_u", "+": "add", "-": "sub", "*": "mul", "/": "div_u", "%": "rem_u" };
  const O = { u8: "i32.load8_u", u32: "i32.load", u64: "i64.load" }, GHI = { u8: "i32.store8", u32: "i32.store", u64: "i64.store" };
  const so = v => ({ n: BigInt(v) });
  const cap = b => {
    if (b === BAC.length) return don();
    let a = cap(b + 1);
    while (T[k] && BAC[b].includes(T[k].s)) { const op = T[k++].s, c = cap(b + 1); a = a.n !== undefined && c.n !== undefined && "+-*|".includes(op) ? so(op === "+" ? a.n + c.n : op === "-" ? a.n - c.n : op === "*" ? a.n * c.n : a.n | c.n) : { op, a, b: c }; }
    return a;
  };
  const bt = () => cap(0);
  function don() {
    let e;
    if (an("!")) return { khong: don() };
    if (an("(")) { e = bt(); can(")"); }
    else {
      const s = T[k++].s;
      if (/^\d/.test(s)) e = so(s);
      else if (s[0] === "'") e = so(JSON.parse(`"${s === "'\"'" ? '\\"' : s.slice(1, -1)}"`).codePointAt(0));
      else if (s[0] === '"') e = { chuoi: s };
      else if (O[s]) { can("["); e = { o: s, a: bt() }; can("]"); }
      else if (an("(")) { const a = []; while (!an(")")) { a.push(bt()); if (!la(")")) can(","); } e = { goi: s, a }; }
      else if (HANG[s] !== undefined) e = so(HANG[s]);
      else if (/^[A-Za-z_]/.test(s)) e = { ten: s }; else { k--; loi("biểu thức"); }
    }
    while (an("as")) e = { sang: kieu(), a: e };
    return e;
  }
  const bienCua = s => bien[s] || TOAN[s] || loi("chưa khai " + s);
  const kieuCua = e => e.n !== undefined || e.chuoi ? null : e.ten ? bienCua(e.ten).k : e.o ? (e.o === "u64" ? "i64" : "i32") : e.sang || (e.khong ? "i32"
    : e.goi ? (e.goi.includes(".") ? (OP.get(e.goi).push || ["i32"])[0] : (HAM[e.goi] || loi("chưa khai " + e.goi)).kq)
      : /^([<>]|[=!]=)/.test(e.op) && !/<<|>>/.test(e.op) || /^(&&|\|\|)$/.test(e.op) ? "i32" : kieuCua(e.a) || kieuCua(e.b) || "i32");
  const L = (ref, ...a) => [(OP.get(ref) || loi("không có lệnh " + ref)).at, ...a].join(" ");
  // e -> mã @, kiểu muốn có / codes for e with the wanted type
  function ma(e, muon) {
    const t = kieuCua(e) || muon || "i32";
    if (muon && t !== muon) loi(`cần ${muon}, có ${t}`);
    if (e.n !== undefined) return L(t + ".const", BigInt.asIntN(t === "i64" ? 64 : 32, e.n));
    if (e.chuoi) { if (!chuoi.has(e.chuoi)) { const n = Buffer.byteLength(JSON.parse(e.chuoi)); chuoi.set(e.chuoi, [vung, n]); vung += n; } return chuoi.get(e.chuoi).map(x => L("i32.const", x)).join(" "); }
    if (e.ten) return bien[e.ten] ? L("local.get", bien[e.ten].i) : L("global.get", e.ten);
    if (e.o) return diaChi(e.a, O[e.o]).join(" ");
    if (e.khong) return ma(e.khong) + " " + L((kieuCua(e.khong) || "i32") + ".eqz");
    if (e.sang) { const tu = kieuCua(e.a) || e.sang; return ma(e.a, tu) + (tu === e.sang ? "" : " " + L(e.sang === "i64" ? "i64.extend_i32_u" : "i32.wrap_i64")); }
    if (e.goi) return goi(e);
    if (e.op === "&&") return `${ma(e.a, "i32")} ${L("if", 127)} ${ma(e.b, "i32")} ${L("else")} ${L("i32.const", 0)} ${L("end")}`;
    if (e.op === "||") return `${ma(e.a, "i32")} ${L("if", 127)} ${L("i32.const", 1)} ${L("else")} ${ma(e.b, "i32")} ${L("end")}`;
    const v = kieuCua(e.a) || kieuCua(e.b) || (/^([<>]|[=!]=)/.test(e.op) && !/<<|>>/.test(e.op) ? "i32" : t);
    return `${ma(e.a, v)} ${ma(e.b, v)} ${L(v + "." + TEN[e.op])}`;
  }
  // địa chỉ + số cố định thì đưa số vào độ lệch của lệnh / a constant offset goes into the memarg
  const diaChi = (a, ref) => a.op === "+" && a.b.n !== undefined ? [ma(a.a, "i32"), L(ref, OP.get(ref).align, a.b.n)] : [ma(a, "i32"), L(ref)];
  function goi(e) {
    const may = e.goi.includes(".") || OP.has(e.goi) && !HAM[e.goi], h = may ? OP.get(e.goi) : HAM[e.goi];
    if (!h) loi("chưa khai " + e.goi);
    const ts = may ? h.pop || ({ "memory.copy": ["i32", "i32", "i32"] })[e.goi] || [] : h.ts, a = e.a.flatMap(x => x.chuoi ? [x, null] : [x]);
    if (a.length !== ts.length) loi(`${e.goi} cần ${ts.length} đối số, có ${a.length}`);
    return [...a.map((x, i) => x ? ma(x, ts[i]) : ""), may ? h.at : L("call", e.goi)].filter(Boolean).join(" ");
  }

  const dong = (muc, m, i, j) => ra.push(("  ".repeat(muc) + m).padEnd(46) + (j ? "  # " + nguon.slice(i, j).replace(/\s*\/\/[^\n]*/g, "").replace(/\s+/g, " ").trim() : ""));
  function khoi(muc) { can("{"); while (!an("}")) cau(muc); }
  function cau(muc) {
    const i = T[k].i, het = () => T[k - 1].i + T[k - 1].s.length, xong = m => { can(";"); dong(muc, m, i, het()); };
    const day = (ten, op, e) => { const b = bienCua(ten); return `${ma(op ? { op, a: { ten }, b: e } : e, b.k)} ${bien[ten] ? L("local.set", b.i) : L("global.set", ten)}`; };
    if (an("let")) {
      const ten = chu1(), k0 = an(":") && kieu(); can("="); const e = bt(), t = k0 || kieuCua(e) || "i32";
      if (bien[ten] && bien[ten].k !== t) loi("đổi kiểu " + ten);
      bien[ten] = bien[ten] || { k: t, i: Object.keys(bien).length };
      return xong(day(ten, null, e));
    }
    if (an("if")) {
      const vao = (j, dau) => { const m = ma(bt(), "i32"); dong(muc, `${dau}${m} ${L("if", 64)}`, j, T[k].i); vong++; khoi(muc + 1); };
      let n = 1;
      for (vao(i, ""); an("else");) {
        const j = T[k - 1].i;
        if (an("if")) { vao(j, L("else") + " "); n++; } else { dong(muc, L("else"), j, T[k].i); khoi(muc + 1); break; }
      }
      vong -= n; return dong(muc, Array(n).fill(L("end")).join(" "));
    }
    if (an("while")) {
      const e = bt(), cu = vong;
      dong(muc, `${L("block", 64)} ${L("loop", 64)}` + (e.n === 1n ? "" : ` ${ma(e, "i32")} ${L("i32.eqz")} ${L("br_if", 1)}`), i, T[k].i);
      vong = 0; khoi(muc + 1); vong = cu;
      return dong(muc, `${L("br", 0)} ${L("end")} ${L("end")}`);
    }
    if (an("break")) return xong(L("br", vong + 1));
    if (an("continue")) return xong(L("br", vong));
    if (an("return")) { const m = la(";") ? "" : ma(bt(), bien[""].k) + " "; return xong(m + (T[k + 1].s === "}" && muc === 1 ? "" : L("return"))); }
    if (O[T[k].s]) { const o = T[k++].s; can("["); const a = bt(); can("]"); can("="); const e = bt(), [d, l] = diaChi(a, GHI[o]); return xong(`${d} ${ma(e, o === "u64" ? "i64" : "i32")} ${l}`); }
    const ten = chu1();
    if (la("(")) { k--; const e = don(); if (!e.goi.includes(".") && HAM[e.goi] && HAM[e.goi].kq) loi("bỏ quên kết quả của " + ten); return xong(goi(e)); }
    const op = T[k++].s; if (!["=", "+=", "-=", "|="].includes(op)) loi("cần phép gán");
    return xong(day(ten, op.length > 1 && op[0], bt()));
  }
  const dauHam = () => { const ten = chu1(), ts = [], tt = []; can("("); while (!an(")")) { const a = chu1(); if (KIEU[a]) ts.push(a); else { tt.push(a); ts.push(an(":") ? kieu() : "i32"); } if (!la(")")) can(","); } return { ten, ts, tt, kq: an("->") ? kieu() : null }; };
  const chuKy = h => [...h.ts.map(t => KIEU[t]), ":", ...(h.kq ? [KIEU[h.kq]] : [])].join(" ");
  // lượt đầu: đầu hàm, hằng, biến; lượt sau: thân hàm / first pass: headers, constants, globals; second pass: bodies
  const nhap = [], khai = [];
  const khaiBao = () => {
    if (an("const")) { const ten = chu1(); can("="); const e = bt(); if (e.n === undefined) loi("cần hằng số"); HANG[ten] = e.n; }
    else if (an("var")) do { const ten = chu1(), t = an(":") ? kieu() : "i32"; if (!TOAN[ten]) khai.push(`@0:6 ${KIEU[t]} 1 0 ${ten}`); TOAN[ten] = { k: t }; } while (an(","));
    else if (an("import")) { const h = dauHam(); if (!HAM[h.ten]) nhap.push(`@0:3 ${h.ten} wasi_snapshot_preview1 ${h.ten} ${chuKy(h)}`); HAM[h.ten] = h; }
    else return false;
    return an(";") || loi("cần ;");
  };
  for (k = 0; k < T.length;) if (an("fn")) { const h = dauHam(); if (HAM[h.ten]) loi("trùng tên " + h.ten); HAM[h.ten] = h; } else if (!khaiBao()) k++;
  for (k = 0; k < T.length;) {
    const dau = nguon.slice(k ? T[k - 1].i + T[k - 1].s.length : 0, T[k].i).split("\n").map(s => s.trim()).filter(s => s.startsWith("//")).map(s => "#" + s.slice(2));   // chú thích trước hàm
    if (!khaiBao()) {
      const xuat = an("export"); can("fn"); const h = dauHam();
      ra.push("", ...dau, `@0:1 ${xuat ? "" : "-"}${h.ten} ${chuKy(h)}` + (h.tt.length ? "   # " + h.tt.join(", ") : ""));
      const cho = ra.length; bien = Object.fromEntries(h.tt.map((t, i) => [t, { k: h.ts[i], i }])); vong = 0;
      Object.defineProperty(bien, "", { value: { k: h.kq }, enumerable: false });
      khoi(1);
      const cb = Object.keys(bien).slice(h.tt.length);
      if (cb.length) ra.splice(cho, 0, `@0:2 ${cb.map(t => KIEU[bien[t].k]).join(" ")}   # ${cb.join(", ")}`);
      ra.push("@11");
    }
  }
  if (vung > bang.het) throw new Error("vùng chuỗi tràn: " + vung);
  return { nhap, khai, ma: ra, chuoi: [...chuoi].map(([s, [d]]) => `@0:11 ${d} ${s}`) };
}

module.exports = { dich };
