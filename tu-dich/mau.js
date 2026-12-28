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
    else if (c === 4) { r += g.par[a(1)]; i++; } else if (c === 5) { r += g.imm(a(2), g.par[a(1)]); i += 2; } else if (c === 6) r += g.them(); else if (c === 7) { r += g.ten[a(1)]; i++; } else r += t[i];
  }
  return r;
}
module.exports = { REPO, BM, khongKiem, wasm, uleb, sleb, vec, dien, esc };
