// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Sinh tu-ghep/atx.lenh từ chung.mam, atx.mam (bằng mam.js) và các bảng tính ở đây.
// Generates tu-ghep/atx.lenh from chung.mam and atx.mam (through mam.js) plus the tables computed here.
//   node tu-ghep/tao.js [-o tệp]        (không có -o thì ghi atx.lenh / writes atx.lenh by default)
"use strict";
const fs = require("fs"), path = require("path");
const REPO = process.env.ATX_REPO || path.join(__dirname, "..");
const BM = require(path.join(REPO, "src/bang-ma.js")), WASI = require(path.join(REPO, "src/wasi.js"));
const { dich } = require("./mam.js");

// ---- Bảng / tables ----
const u = n => { const r = []; do { r.push(n % 128 + (n > 127 ? 128 : 0)); n = Math.floor(n / 128); } while (n); return r; };   // LEB128
const chu = s => [...Buffer.from(s)];
// Mỗi mã một byte: loại toán hạng + 32 × (căn lề, hay log2 cỡ làn) / one byte per opcode: operand kind + 32 × (alignment or log2 lane size)
const LOAI = ["", "none", "bt", "u", "brt", "fn", "glb", "ci", "mem", "ml", "ln", "v16", "shf", "z", "zz", "rt", "vt", "tt", "dat", "dz", "elm", "et", "i32", "i64", "f32", "f64"];
const bangLenh = () => {
  const b = Array(768).fill(0);
  for (const o of BM.OPS) {
    const loai = { null: "none", lbl: "u", loc: "u", tbl: "u" }[o.imm] || o.imm, k = LOAI.indexOf(loai);
    if (k < 1) throw new Error("loại toán hạng lạ: " + o.imm);
    b[o.sub === undefined ? o.code : (o.code - 251) * 256 + o.sub] = k + 32 * (loai === "ln" ? 4 - Math.log2(o.lanes) : o.align || 0);
  }
  return b;
};
const bangWasi = () => [...Object.entries(WASI.FUNCS).flatMap(([t, [p, r]]) => { const c = [96, p.length, ...p, r.length, ...r]; return [t.length, c.length, ...chu(t), ...c]; }), 0];
// NFC tính bằng String.normalize của Node / derived from Node's own String.normalize:
//   DAU: (khoảng cách, số kí tự, hạng) cho kí tự cần xét; hạng 1.. xếp theo thứ tự dấu, 255 = không phải dấu nhưng có thể đổi
//   CAP: (khoảng cách × 2 + ghép lại được, a, b) nghĩa là kí tự = a + b; b = 0 là đổi một thành một
function bangNfc() {
  const S = String.fromCodePoint, max = 0x30000, cp = s => Array.from(s, c => c.codePointAt(0)), cap = [], hang = new Map(), dau = [], nfd = new Map();
  for (let c = 0; c < max; c++) {
    if (c >= 0xD800 && c < 0xE000 || c >= 0xAC00 && c < 0xD7A4) continue;
    const s = S(c), d = s.normalize("NFD");
    if (d !== s) { cap.push([c, cp(d), s.normalize("NFC") === s]); if (!nfd.has(d) || cap[cap.length - 1][2]) nfd.set(d, c); }
    else if ((s + "\u0334").normalize("NFD") !== s + "\u0334" || ("\u0345" + s).normalize("NFD") !== "\u0345" + s) dau.push(c);
  }
  const sau = (a, b) => (S(a) + S(b)).normalize("NFD") !== S(a) + S(b), lop = [];           // hạng(a) > hạng(b)?
  for (const c of dau) { let i = 0; while (i < lop.length && sau(c, lop[i][0])) i++; if (i < lop.length && !sau(lop[i][0], c)) lop[i].push(c); else lop.splice(i, 0, [c]); }
  lop.forEach((l, i) => l.forEach(c => hang.set(c, i + 1)));
  const doi = c => { if (!hang.has(c)) hang.set(c, 255); }, ra = { DAU: [], CAP: [] };
  for (let c = 0x1161; c <= 0x1175; c++) doi(c);
  for (let c = 0x11A8; c <= 0x11C2; c++) doi(c);
  let truoc = 0;
  for (const [c, d, ghep] of cap) {
    const b = d.length > 1 ? d.pop() : 0, a = d.length > 1 ? nfd.get(S(...d)) : d[0];
    if (!a) throw new Error("không tách được " + c.toString(16));
    ra.CAP.push(...u((c - truoc) * 2 + ghep), ...u(a), ...u(b)); truoc = c;
    if (ghep) doi(b); else doi(c);
  }
  const ds = [...hang].sort((x, y) => x[0] - y[0]);
  truoc = 0;
  for (let i = 0, j; i < ds.length; i = j) {
    for (j = i + 1; j < ds.length && ds[j][0] === ds[j - 1][0] + 1 && ds[j][1] === ds[i][1];) j++;
    ra.DAU.push(...u(ds[i][0] - truoc), ...u(j - i), ds[i][1]); truoc = ds[j - 1][0];
  }
  return { DAU: [...ra.DAU, 0, 0], CAP: [...ra.CAP, 0] };
}

// ---- Ghép thành tệp .lenh / the whole file ----
const day16 = b => { const r = []; for (let i = 0; i < b.length; i += 32) r.push(b.slice(i, i + 32).join(" ")); return r; };
function tao() {
  const N = bangNfc(), dat = [["OPS", bangLenh(), "bảng mã / opcode table"], ["SIGS", bangWasi(), "46 chữ ký WASI / WASI signatures"], ["DAU", N.DAU, "NFC: hạng dấu / mark order"], ["CAP", N.CAP, "NFC: cặp tách ghép / decomposition pairs"]];
  const hang = {}, bang = [];
  let d = 1024;
  for (const [ten, b, y] of dat) { hang[ten] = d; bang.push("", `# ${ten}: ${y}`, ...day16(b).map((s, i) => `@0:11 ${d + 32 * i} ${s}`)); d += b.length; }
  LOAI.forEach((l, i) => { if (l) hang["K_" + l] = i; });
  hang.HEAP = Math.ceil((d + 4096) / 1024) * 1024;
  const r = dich(["chung.mam", "atx.mam"].map(ten => ({ ten, chu: fs.readFileSync(path.join(__dirname, ten), "utf8") })), { hang, chuoi: d, het: hang.HEAP - 1024 });
  return ["# @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi", "# SPDX-License-Identifier: Apache-2.0", "#",
    "# Trình ghép @_x viết bằng @_x: đọc .lenh ở đầu vào chuẩn, ghi .wasm ra đầu ra chuẩn. Tệp này sinh bởi tao.js từ chung.mam và atx.mam, đừng sửa tay.",
    "# The @_x assembler written in @_x: .lenh on standard input, .wasm on standard output. Generated by tao.js from chung.mam and atx.mam; do not edit.",
    `# Bảng NFC theo Unicode ${process.versions.unicode} / NFC tables from Unicode ${process.versions.unicode}`, "",
    ...r.nhap, `@0:5 ${Math.ceil(hang.HEAP / 65536)} 4096`, "@0:7 2 0 memory", ...r.khai, ...r.ma, "", "# Chuỗi / strings", ...r.chuoi, ...bang, ""].map(s => s.trimEnd()).join("\n");
}
module.exports = { tao, LOAI };
if (require.main === module) { const i = process.argv.indexOf("-o"); fs.writeFileSync(i < 0 ? path.join(__dirname, "atx.lenh") : process.argv[i + 1], tao()); }
