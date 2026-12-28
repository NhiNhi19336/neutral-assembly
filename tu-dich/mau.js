// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Rút khuôn câu từ bộ dịch JS: cho nó dịch bài dò có số đánh dấu, cắt đoạn hợp ngữ ra, thay số đánh dấu bằng mã thay thế.
// Mỗi khuôn dò hai lần với số khác nhau; điền lại không trùng từng chữ thì dừng, nên khuôn không thể chép sai.
// Text templates taken from the JS translator: it translates probe modules holding marker numbers, and the markers become escapes.
// Every template is probed twice with different numbers and refilled; anything but an exact match stops the generator.
//
// Khuôn = 1 byte số nhãn mới + chữ + byte 0. Mã thay thế / a template is 1 byte (new labels) + text + a 0 byte. Escapes:
//   1 k      độ lệch ô ngăn xếp h-k / stack slot h-k          2 k c    như trên cộng c byte / plus c bytes
//   3 k      nhãn mới thứ k / new label k                     4 i      tham số i, thập phân / parameter i in decimal
//   5 i r    nạp tham số i vào thanh ghi r / load parameter i  6        cộng độ lệch bộ nhớ (tham số 0) / add the memory offset
//   7 i      tên hằng 16 byte thứ i / name of 16-byte constant i
//   8 k …\n  cả câu nạp ghi ô h-k, chừa địa chỉ ở cuối (RISC-V: ô xa phải tính qua t6); k + 64: ghi thêm "sw zero" ở 4 byte sau
//            a whole load/store of slot h-k with its address left out (RISC-V far slots go through t6); k + 64 adds "sw zero" 4 bytes on
"use strict";
const path = require("path");
const REPO = process.env.ATX_REPO || path.join(__dirname, "..");
const { uleb, sleb } = require(path.join(REPO, "src/leb.js")), BM = require(path.join(REPO, "src/bang-ma.js"));
// bài dò không cần đúng kiểu, nên tắt bước WebAssembly.validate của bản JS trong lúc dò / probes need not type-check
const khongKiem = f => { const w = globalThis.WebAssembly; globalThis.WebAssembly = undefined; try { return f(); } finally { globalThis.WebAssembly = w; } };

const vec = a => [...uleb(a.length), ...a.flat()], str = s => { const b = [...Buffer.from(s)]; return [...uleb(b.length), ...b]; };
const sec = (id, b) => b.length ? [id, ...uleb(b.length), ...b] : [];
// m: { types: [[params, results]], imports: [[mod, tên, kiểu]], funcs: [kiểu], tables: [[kiểu, min, max]], mem: [min, max], globals: [byte], exports: [[tên, loại, số]], start, elems, demDoan, codes: [[kiểu biến cục bộ, byte]], datas }
const wasm = m => Uint8Array.from([0, 97, 115, 109, 1, 0, 0, 0,
  ...sec(1, vec((m.types || [[[], []]]).map(([p, r]) => [96, ...vec(p), ...vec(r)]))),
  ...sec(2, m.imports ? vec(m.imports.map(([a, b, t]) => [...str(a), ...str(b), 0, ...uleb(t)])) : []),
  ...sec(3, vec((m.codes || []).map((c, i) => uleb((m.funcs || [])[i] || 0)))),
  ...sec(4, m.tables ? vec(m.tables.map(([t, a, b]) => [t, b === undefined ? 0 : 1, ...uleb(a), ...(b === undefined ? [] : uleb(b))])) : []),
  ...sec(5, m.mem ? [1, 1, ...uleb(m.mem[0]), ...uleb(m.mem[1])] : []),
  ...sec(6, m.globals ? vec(m.globals) : []),
  ...sec(7, m.exports ? vec(m.exports.map(([s, k, i]) => [...str(s), k, ...uleb(i)])) : []),
  ...sec(8, m.start === undefined ? [] : uleb(m.start)),
  ...sec(9, m.elems ? vec(m.elems) : []),
  ...sec(12, m.demDoan ? uleb(m.demDoan) : []),
  ...sec(10, vec((m.codes || []).map(([l, b]) => { const x = [...vec(l.map(([n, t]) => [...uleb(n), t])), ...b]; return [...uleb(x.length), ...x]; }))),
  ...sec(11, m.datas ? vec(m.datas) : [])]);

const S = String.fromCharCode, esc = (...a) => S(...a);
// điền khuôn, để kiểm lại / fill a template, for checking. g: { slot(k), lab(k), par[i], them(), imm(r, i) , ten(i) }
function dien(t, g) {
  let r = "";
  for (let i = 1; i < t.length; i++) {
    const c = t.charCodeAt(i), a = j => t.charCodeAt(i + j);
    if (c === 1) { r += g.slot(a(1)); i++; } else if (c === 2) { r += g.slot(a(1)) + a(2); i += 2; } else if (c === 3) { r += ".L" + (g.lab + a(1)); i++; }
    else if (c === 4) { r += g.par[a(1)]; i++; } else if (c === 5) { r += g.imm(a(2), g.par[a(1)]); i += 2; } else if (c === 6) r += g.them(); else if (c === 7) { r += g.ten[a(1)]; i++; }
    else if (c === 8) { const k = a(1), j = t.indexOf("\n", i + 2); r += g.cau(t.slice(i + 2, j), g.slot(k & 63), k > 63); i = j; } else r += t[i];
  }
  return r;
}
// ---- Khuôn từng mã / one template per opcode ----
// C: { dich(byte) -> { asm, wide }, dau: dấu ghi chú, hep: chỉ có ô 8 byte, cau(ô xa?, câu, độ lệch, kép): câu nạp ghi ô (mã 8), so: hai cặp [số biến, số ô], o: chỗ có độ lệch ô ngăn xếp, lech(n): câu cộng độ lệch bộ nhớ, lan(chữ, làn): thay số làn, cap, tru: sức chứa bảng và trần bộ nhớ, nap(r, v): câu nạp số, ten: tên hằng }
// C describes a chip: how to translate, two probe layouts, where slot offsets stand, the memory-offset lines, lane numbers, the table capacity, constant loads, constant names
const FR = 112, I32 = 127, I64 = 126, V128 = 123;
function khuonMa(C, ma, rong, { mem, lan, chiSo } = {}) {
  // thân hàm = H lần local.get, block end, MÃ, block end, unreachable / the probe body
  const doMa = (ma, [NL, H]) => {
    const code = [...Array(H).fill([32, 0]).flat(), 2, 64, 11, ...ma, 2, 64, 11, 0, 11];
    const r = C.dich(wasm({ types: [[[], []]], tables: Array.from({ length: 5 }, (_, i) => [FR, 5, 4321 + i]), mem: [1, 7], globals: [[I32, 1, 65, 0, 11]],
      elems: Array(5).fill([1, 0, 0]), datas: Array(5).fill([1, 0]), codes: [[[[NL, rong ? V128 : I64]], code]] }));
    if (r.wide !== !!rong) throw new Error("sai bề rộng ô");
    const moc = `    ${C.dau || "//"} @2 (block)\n    ${C.dau || "//"} @11 (end)\n.L`, x = r.asm.indexOf(moc), y = r.asm.indexOf(moc, x + 9), m = [r.asm.slice(x + moc.length).match(/^(\d+):\n/), r.asm.slice(y + moc.length).match(/^(\d+):\n    \S+ @0 /)];
    return { chu: r.asm.slice(x + moc.length + m[0][0].length, y), lab: +m[0][1] + 1, nl: +m[1][1] - m[0][1] - 1, slot: k => (rong ? 16 : 8) * (NL + H - k) };
  };
  const lam = (so, off, i, j, l) => doMa(mem ? [...ma, 0, ...uleb(off), ...(lan ? [l] : [])] : lan ? [...ma, l] : chiSo ? [...ma, ...chiSo(i, j)] : ma, so);
  const a = lam(C.so[0], 54321, 3, 2, lan && lan[0]), b = lam(C.so[1], 3333333, 1, 4, lan && lan[0] - 1);
  let t = a.chu;
  if (chiSo) t = C.cap(t.replace(/(?<=__(?:tab|tsz|elem|elen|data|dlen))[32]/g, n => esc(4, n === "3" ? 0 : 1)));
  if (mem) t = t.replace(C.lech(54321), esc(6));
  if (lan) t = C.lan(t, lan);
  if (C.tru) t = C.tru(t);
  t = t.replace(/\.L(\d+)/g, (_, n) => esc(3, n - a.lab));
  if (C.cau) t = t.replace(/^ {4}((\w+) \w+, )(\d+)\(sp\)\n(?: {4}sw zero, (\d+)\(sp\)\n)?/gm, (_, c, l, n, z) => { const k = (a.slot(0) - n) / 8; if (z !== undefined ? +z !== +n + 4 : /^f?sw/.test(l)) throw new Error("câu ghi ô lạ " + c); return esc(8, k + (z ? 64 : 0)) + c + "\n"; });
  t = t.replace(C.o, n => { for (let k = 0; k < 8; k++) { const c = n - a.slot(k); if (c === 0) return esc(1, k); if (c > 0 && c < 8) return esc(2, k, c); if (c === 8 && rong) return esc(2, k, c); } throw new Error("độ lệch lạ " + n); });
  if (C.ten) t = t.replace(/__vk_(\w+)/g, (_, n) => "__vk_" + esc(7, C.ten.indexOf(n)));
  t = S(a.nl) + t;
  const g = { slot: b.slot, lab: b.lab, par: chiSo ? [1, chiSo.length > 1 ? 4 : 4322] : [3333333, lan && (lan[0] - 1) * lan[1], lan && lan[0] - 1], them: () => C.lech(3333333), imm: C.nap, cau: C.cau, ten: C.ten };
  g.par[7] = 7;
  if (dien(t, g) !== b.chu) throw new Error(`khuôn @${ma} không khớp lần dò hai:\n${dien(t, g)}\n--\n${b.chu}`);
  return t;
}
// Khuôn từng mã: [ô hẹp, ô rộng]; mã có số riêng (nhảy, gọi, biến, hằng) viết ở tệp .mam của chip / opcodes with their own numbers are written in the chip's .mam file
const RIENG = new Set(["bt", "lbl", "brt", "fn", "ci", "loc", "glb", "i32", "i64", "f32", "f64", "v16", "shf", "vt", "rt"]);
const CHI_SO = { tbl: i => [i], dat: i => [i], elm: i => [i], dz: i => [i, 0], et: (i, j) => [i, j], tt: (i, j) => [i, j] };
function bangMa(C) {
  const ra = {};
  for (const o of BM.OPS) {
    if (RIENG.has(o.imm) || [0, 5, 11, 15, 27].includes(o.code)) continue;
    const ma = o.sub === undefined ? [o.code] : [o.code, ...uleb(o.sub)], z = o.imm === "z" ? [0] : o.imm === "zz" ? [0, 0] : [];
    const them = { mem: o.imm === "mem" || o.imm === "ml", lan: /^(ln|ml)$/.test(o.imm) ? [o.lanes - 1, 16 / o.lanes] : null, chiSo: CHI_SO[o.imm] };
    const lam = rong => khuonMa(C, [...ma, ...z], rong, them), hep = o.code === 253 ? null : lam(false);
    if (!C.hep) ra[o.key] = [hep, lam(true)]; else if (hep) ra[o.key] = [hep, hep];
  }
  return ra;
}

// ---- Phần chạy: cắt theo mốc, thay số đánh dấu / the runtime: cut at landmarks, replace markers ----
const cat = (s, tu, den) => { const i = s.indexOf(tu); if (i < 0) throw new Error("không thấy mốc " + tu); const j = den === null ? s.length : s.indexOf(den, i + tu.length); if (j < 0) throw new Error("không thấy mốc " + den); return s.slice(i, j); };
const thay = (t, m) => { for (const [a, b] of m) { if (!t.includes(a)) throw new Error("không thấy số " + a); t = t.split(a).join(b); } return "\0" + t; };
const WASI = require(path.join(REPO, "src/wasi.js")), TAT_CA = Object.entries(WASI.FUNCS), W1 = "wasi_snapshot_preview1";
// hàm nhập WASI (dau: dấu ghi chú; NHAP: các hàm chip làm được) dò ở hai thứ tự; trả [đoạn dùng chung, [[tên, khuôn]]] / imported WASI functions probed in two orders: [shared helpers, templates]
function hamNhap(goi, dau = "//", NHAP = TAT_CA) {
  const lay = thuTu => goi({ types: [[[], []], ...thuTu.map(i => NHAP[i][1])], imports: thuTu.map((i, j) => [W1, NHAP[i][0], j + 1]), codes: [[[], [11]]], mem: [1, 7] }, { mode: "goi" });
  const xuoi = NHAP.map((_, i) => i), A = lay(xuoi), B = lay([...xuoi].reverse());
  // đoạn chung = phần đuôi giống nhau của hai thứ tự, tính từ nhãn __ đầu tiên / the common tail of both orders, from its first __ label
  const [cA, cB] = [A, B].map(s => cat(s, `\nf0:\n    ${dau} nhập `, "\n__trap_unreachable:\n"));
  let n = 0; while (cA[cA.length - 1 - n] === cB[cB.length - 1 - n]) n++;
  let duoi = cA.slice(cA.length - n); duoi = duoi.slice(duoi.search(/^__\w+:/m)) + "\n";
  const khoi = (s, i) => { const x = s.indexOf(`\nf${i}:\n    ${dau} nhập `) + 1, y = s.indexOf(`\nf${i + 1}:\n    ${dau} nhập `); return s.slice(x, y < 0 ? s.indexOf("\n" + duoi) + 1 : y + 1); };
  const doi = (s, j) => "\0" + khoi(s, j).replace(new RegExp(`^f${j}(?=:)|(?<=\\.Lw)${j}(?=_)`, "gm"), x => (x[0] === "f" ? "f" : "") + esc(4, 0));
  return ["\0" + duoi, NHAP.map(([ten], i) => { const x = doi(A, i); if (x !== doi(B, NHAP.length - 1 - i) || !x.includes("." + ten)) throw new Error("hàm nhập không khớp: " + ten); return [ten, x]; })];
}
module.exports = { REPO, BM, NHAP: TAT_CA, khongKiem, wasm, uleb, sleb, vec, dien, esc, bangMa, cat, thay, hamNhap };
