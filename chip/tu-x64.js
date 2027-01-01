#!/usr/bin/env node
// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Cầu nối: chương trình @_x -> bộ dịch nhanh (src/x64-nhanh.js) -> tệp .lenh toàn số của chip/ -> ELF ghép bằng chip/ghep.js.
// Không qua clang hay ld. Mỗi lệnh hợp ngữ thành đúng một số trong bảng x86-64; lệnh không có trong bảng thì báo lỗi, không đoán.
// Bridge: an @_x program through the fast translator into an all-numbers chip/ file, then an ELF, with no external assembler.
//
//   node chip/tu-x64.js vào.lenh ra.lenh [ra.elf]
"use strict";
const { CHIP, GOC, tach, ghep, elf } = require("./ghep.js");
const chip = CHIP["x86-64"], M = chip.TEN_THANH_GHI;

const REG = new Map();                                                   // tên thanh ghi -> [loại, số]
M.forEach((t, i) => {
  const c = i < 8 ? t.slice(1) : t, bon = i < 4;
  REG.set(t, [64, i]); REG.set(i < 8 ? "e" + c : c + "d", [32, i]); REG.set(i < 8 ? c : c + "w", [16, i]);
  REG.set(i < 8 ? (bon ? c[0] + "l" : c + "l") : c + "b", [8, i]); REG.set("xmm" + i, ["x", i]);
});
const CO = { byte: 8, word: 16, dword: 32, qword: 64 };

function toanHang(s, bss) {
  if (REG.has(s)) { const [w, r] = REG.get(s); return { w, r, chu: String(r) }; }
  if (/^-?(0x[0-9a-f]+|\d+)$/i.test(s)) return { so: s[0] === "-" ? -BigInt(s.slice(1)) : BigInt(s) };
  const m = /^(?:(byte|word|dword|qword|xmmword) ptr )?\[(.*)\]$/.exec(s);
  if (!m) return { nhan: s };
  let goc, chiSo, d = 0, nhan, rip = false;
  for (const [, dau, v] of m[2].replace(/\s/g, "").replace(/\+-/g, "-").matchAll(/([+-]?)([^+-]+)/g)) {
    const c = /^(\w+)\*(\d)$/.exec(v);
    if (v === "rip") rip = true;
    else if (c) chiSo = `${REG.get(c[1])[1]}*${c[2]}`;
    else if (/^\d+$/.test(v)) d += dau === "-" ? -Number(v) : Number(v);
    else if (!REG.has(v)) nhan = v;
    else if (goc === undefined) goc = REG.get(v)[1];
    else chiSo = `${REG.get(v)[1]}*1`;
  }
  if (goc === undefined && chiSo && !rip && !d) return { o: true, chiSo: chiSo.split("*").map(Number) };
  if (rip !== (nhan !== undefined) || rip === (goc !== undefined)) throw new Error("ô nhớ lạ: " + s);
  if (nhan !== undefined && bss.has(nhan)) { d += bss.get(nhan); nhan = "het"; }
  const g = rip ? nhan : goc + (chiSo ? "+" + chiSo : "");
  return { o: true, w: CO[m[1]], chu: `[${g}${d ? (d < 0 ? "" : "+") + d : ""}]` };
}

// Tra bảng: (tên, kiểu, bề rộng) -> số @.
const BANG = new Map(chip.bang.map(e => [`${e.ten} ${e.kieu} ${e.w32 ? 32 : e.w16 ? 16 : 64} ${e.kieu === "r_rmx" ? e.w : ""}`, e.so]));
const tra = (ten, kieu, w = 64, nguon = "") => BANG.get(`${ten} ${kieu} ${w} ${nguon}`);
const DOI = { z: "e", nz: "ne", c: "b", nc: "ae" };                      // tên khác của cùng điều kiện
const vua = (v, n) => v >= -(1n << BigInt(n - 1)) && v < 1n << BigInt(n - 1);

function lenh(ten, ops) {
  ten = ten.replace(/^(j|set|cmov)(z|nz|c|nc)$/, (_, a, c) => a + DOI[c]);
  if (ten === "lea" && ops[1].chiSo) {                                    // [i*s] không gốc: cộng đôi bằng lea, không đụng cờ
    const [i, s] = ops[1].chiSo, r = ops[0].chu, gap = x => lenh("lea", [ops[0], { o: true, chu: `[${x}+${x}*1]` }]);
    return [gap(i), ...Array(Math.log2(s) - 1).fill(gap(r))].join("\n");
  }
  const [a, b, c] = ops, w = a && (a.w === undefined ? b && b.w : a.w), dung = [];
  const thu = (kieu, o, ...x) => { const so = tra(ten, kieu, ...x); if (so) dung.push([so, ...o].join(" ")); };
  if (!a) thu("khong", []), thu("khong", [], 32);
  else if (a.nhan) thu("rel32", [a.nhan]);
  else if (a.w === "x" || (b && b.w === "x")) {                         // số thực
    if (/^cvtsi2s/.test(ten)) { ten += b.w === 64 ? "q" : "l"; thu("x_rm", [a.chu, b.chu], b.w); }
    else if (/^cvtt/.test(ten)) thu("r_xm", [a.chu, b.chu], a.w);
    else if (c) thu("x_xm_i8", [a.chu, b.chu, c.so]);
    else if (a.w === "x" && typeof b.w === "number" && !b.o) thu("x_r", [a.chu, b.chu], b.w);
    else if (b.w === "x" && typeof a.w === "number" && !a.o) thu("r_x", [a.chu, b.chu], a.w);
    else thu(a.w === "x" ? "x_xm" : "xm_x", [a.chu, b.chu]);
  }
  else if (!b) { if (w === 8) thu("rm8", [a.chu]); else { thu("rm", [a.chu], w); if (w === 64) { thu("rm_n", [a.chu]); if (!a.o) thu("r_cong", [a.chu]); } } }
  else if (/^mov[sz]x/.test(ten)) thu("r_rmx", [a.chu, b.chu], w, b.w);
  else if (c) { const v = BigInt.asIntN(w, c.so); if (vua(v, 8)) thu("r_rm_i8", [a.chu, b.chu, v], w); thu("r_rm_i32", [a.chu, b.chu, v], w); }
  else if (b.so !== undefined) {
    const v = b.so >= 1n << BigInt(w - 1) ? BigInt.asIntN(w, b.so) : b.so;
    if (w === 8) { thu("m_i8", [a.chu, v]); thu("rm8_i8", [a.chu, v]); }
    else if (ten === "movabs" || (ten === "mov" && !a.o && w === 64 && !vua(v, 32))) { ten = "movabs"; thu("r_i64", [a.chu, b.so]); }
    else if (ten === "mov" && !a.o && w === 32) thu("r_i32", [a.chu, BigInt.asUintN(32, v)], 32);
    else { thu("rm_sh", [a.chu, v], w); if (vua(v, 8)) thu("rm_i8", [a.chu, v], w); if (vua(v, 32)) thu("rm_i32", [a.chu, v], w); }
  }
  else if (/^(sh|sa|ro)[lr]$/.test(ten)) { if (b.w === 8 && b.r === 1) thu("rm_cl", [a.chu], w); }
  else if (w === 8) { if (!b.o) thu("rm8_r8", [a.chu, b.chu]); }
  else if (ten === "lea") thu("r_m", [a.chu, b.chu], w);
  else if (b.w === w) { if (!b.o) thu("rm_r", [a.chu, b.chu], w); if (!a.o) thu("r_rm", [a.chu, b.chu], w); }
  if (!dung.length) throw new Error("không có số cho lệnh này");
  return "@" + dung[0].slice(1);
}

// Hợp ngữ (cú pháp Intel, do src/x64-nhanh.js sinh) -> chữ số chip/.
function doi(asm) {
  const muc = { ma: [], tinh: [], bss: [] };
  let cho = muc.ma;
  asm.replace(/^([.\w]+:) +(?=\S)/gm, "$1\n").split("\n").forEach((l, i) => {
    const s = l.trim(), chi = /^\.(\w+)\s*(.*)$/.exec(s);
    if (!s || s.startsWith("//") || s.startsWith("#")) return;
    const nhan = /^([.\w]+):$/.exec(s);
    if (nhan) return cho.push({ nhan: nhan[1] });
    if (!chi) return cho.push({ lenh: s, dong: i + 1 });
    const [, t, v] = chi, ds = () => v.split(",").map(x => x.trim());
    if (t === "text") cho = muc.ma;
    else if (t === "data" || (t === "section" && /^\.rodata/.test(v))) cho = muc.tinh;
    else if (t === "bss") cho = muc.bss;
    else if (t === "p2align") cho.push({ canh: 1 << Number(v) });
    else if (t === "zero") cho.push({ byte: null, dai: Number(v) });
    else if (t === "byte") cho.push({ byte: ds().map(Number), dai: ds().length });
    else if (t === "ascii") { const b = [...Buffer.from(JSON.parse(v))]; cho.push({ byte: b, dai: b.length }); }
    else if (t === "long" || t === "quad") cho.push({ tu: ds(), co: t === "quad" ? 8 : 4, dai: ds().length * (t === "quad" ? 8 : 4) });
    else if (t !== "globl" && t !== "intel_syntax") throw new Error(`dòng ${i + 1}: chỉ thị lạ .${t}`);
  });
  // Vùng trống (.bss): xin nhân một vùng ngay sau tệp lúc khởi động, nên tệp không phải chứa số 0.
  const bss = new Map(); let cBss = 0;
  for (const m of muc.bss) if (m.nhan) bss.set(m.nhan, cBss); else if (m.canh) cBss = Math.ceil(cBss / m.canh) * m.canh; else if (m.byte === null) cBss += m.dai; else throw new Error(".bss có dữ liệu khác 0");
  // Độ dài lệnh chỉ tùy dạng, không tùy địa chỉ: tính vị trí một lần rồi mới điền địa chỉ.
  const dai = src => tach("x86-64", src).reduce((n, { e, ops }) => n + chip.ma(e, ops, () => 0).length, 0);
  const TRANG = 4096, ra = [], viTri = new Map(); let p = 0;
  const day = (src, n) => { ra.push(src); p += n; };
  const chen = (c, lap) => { const n = (c - (GOC + p) % c) % c; if (n) day(lap ? Array(n).fill("@144").join(" ") : "@0:2 " + Array(n).fill(0).join(" "), n); };
  const dau = ["@256:184 0 9", "@141 7 [het+K]", `@184 6 ${cBss}`, "@256:184 2 3", "@256:184 10 16434", "@199:0 8 -1", "@256:49 9 9", "@15:5", "@233 _start"];   // mmap cố định, riêng, không giữ chỗ trước
  for (const d of dau) day(d, dai(d.replace("+K", "+0")));
  const nhan = t => { viTri.set(t, p); ra.push("@0:1 " + t); };
  for (const m of muc.ma) {
    if (m.nhan) nhan(m.nhan); else if (m.canh) chen(m.canh, true);
    else if (!m.lenh) { day(m, m.dai); }
    else try {
      const [, ten, sau] = /^((?:rep )?\w+)\s*(.*)$/.exec(m.lenh);
      const s = lenh(ten, sau ? sau.split(/,\s*/).map(x => toanHang(x, { has: t => bss.has(t), get: t => bss.get(t) + 2 ** 28 })) : []);
      day(s, dai(s));
    } catch (e) { throw new Error(`dòng ${m.dong} "${m.lenh}": ${e.message}`); }
  }
  for (const m of muc.tinh) if (m.nhan) nhan(m.nhan); else if (m.canh) chen(m.canh, false); else day(m, m.dai);
  nhan("het");
  const bu = (TRANG - (GOC + p) % TRANG) % TRANG;                        // từ hết tệp tới đầu trang kế
  const gt = (t, co) => { if (/^-?(0x[\da-f]+|\d+)$/i.test(t)) return BigInt(t);
    const v = viTri.has(t) ? GOC + viTri.get(t) : bss.has(t) ? GOC + p + bu + bss.get(t) : NaN; if (Number.isNaN(v) || co !== 8) throw new Error(`không có nhãn "${t}"`); return BigInt(v); };
  const byteTu = m => m.byte === null ? Array(m.dai).fill(0) : m.byte || m.tu.flatMap(t => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt.asUintN(64, gt(t, m.co))); return [...b.subarray(0, m.co)]; });
  return ["# @_x -> chip/ x86-64, sinh bởi chip/tu-x64.js", ...ra.map(x => typeof x === "string"
    ? x.replace(/\[het\+(K|\d+)\]/, (_, k) => `[het+${k === "K" ? bu : Number(k) - 2 ** 28 + bu}]`) : "@0:2 " + byteTu(x).join(" ")), ""].join("\n");
}

module.exports = { doi };

if (require.main === module) {
  const fs = require("fs"), [vao, ra, tep] = process.argv.slice(2);
  if (!vao || !ra) { console.error("Dùng: node chip/tu-x64.js vào.lenh ra.lenh [ra.elf]"); process.exit(2); }
  try {
    const src = doi(require("../src/x64-nhanh.js").compile(require("../src/ghep.js").assemble(fs.readFileSync(vao, "utf8")).bytes).asm);
    fs.writeFileSync(ra, src);
    if (tep) fs.writeFileSync(tep, elf("x86-64", ghep("x86-64", src).ma), { mode: 0o755 });
  } catch (e) { console.error(e.message); process.exit(1); }
}
