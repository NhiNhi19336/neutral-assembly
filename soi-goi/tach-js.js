// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Đưa mã JavaScript về một dạng dễ so: bỏ chú thích, giải \x41, nối "a" + "b" và ["a", "b"].join(""), đổi x["y"] thành x.y. Chỉ là chữ, không chạy.
// Normalises JavaScript for comparing: drops comments, decodes escapes, joins "a" + "b", turns x["y"] into x.y. Text only, never run.
"use strict";
const TRUOC = /(?:^|[(,=:[!&|?{};+\-*%~^<>]|\b(?:return|typeof|case|in|of|do|else|void|delete|throw|new|yield|await))\s*$/;
const THOAT = { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f", v: "\v", 0: "\0" };
const boThoat = s => s.indexOf("\\") < 0 ? s : s.replace(/\\(?:x([0-9a-fA-F]{2})|u([0-9a-fA-F]{4})|u\{([0-9a-fA-F]{1,6})\}|(\r\n|[^]))/g, (m, x, u, w, c) => x || u ? String.fromCharCode(parseInt(x || u, 16)) : w ? (parseInt(w, 16) < 0x110000 ? String.fromCodePoint(parseInt(w, 16)) : "") : THOAT[c] ?? (/[\r\n]/.test(c) ? "" : c));

// Trả các mảnh [loại, từ, đến]: c chú thích, s chuỗi, r biểu thức chính quy, m mã. / Pieces: comment, string, regex, code.
function manh(s) {
  const ra = [], n = s.length, ngoac = []; let p = 0, dau = 0, phi = 0;
  const day = (loai, tu, den) => { if (tu > dau) ra.push(["m", dau, tu]); if (den > tu) ra.push([loai, tu, den]); dau = p = den; };
  const mau = tu => { let i = tu; for (; i < n; i++) { const c = s.charCodeAt(i); if (c === 92) i++; else if (c === 96) return [i, false]; else if (c === 36 && s.charCodeAt(i + 1) === 123) return [i, true]; } return [n, false]; };
  if (s.startsWith("#!")) { const e = s.indexOf("\n"); day("c", 0, e < 0 ? n : e); }
  while (p < n) {
    const c = s.charCodeAt(p);
    if (c === 34 || c === 39) { let i = p + 1; for (; i < n; i++) { const k = s.charCodeAt(i); if (k === 92) i++; else if (k === c || k === 10) break; } day("s", p, Math.min(n, i + 1)); }
    else if (c === 96 || (c === 125 && ngoac.length && ngoac.at(-1) === 0)) { if (c === 125) ngoac.pop(); const [e, mo] = mau(p + 1); day("s", p, Math.min(n, e + (mo ? 2 : 1))); if (mo) ngoac.push(0); }
    else if (c === 47) {
      const k = s.charCodeAt(p + 1); let laRe = true;
      if (k === 47) { let e = p; while (e < n && s.charCodeAt(e) !== 10 && s.charCodeAt(e) !== 13) e++; day("c", p, e); }
      else if (k === 42) { const e = s.indexOf("*/", p + 2); day("c", p, e < 0 ? n : e + 2); }
      else {
        let q = p - 1, j = ra.length - 1; for (;;) { while (q >= dau && /\s/.test(s[q])) q--; if (q >= dau) break; const t = ra[j--]; if (!t) break; if (t[0] === "c") continue; if (t[0] === "m") { dau = t[1]; q = t[2] - 1; } else { q = -2; dau = t[2]; laRe = s.slice(t[1], t[2]).endsWith("${"); break; } }
        dau = ra.length ? ra.at(-1)[2] : 0; if (q !== -2) laRe = TRUOC.test(s.slice(Math.max(0, q - 11), q + 1));
        let i = p + 1, lop = false; if (laRe) for (; i < n; i++) { const c = s.charCodeAt(i); if (c === 92) i++; else if (c === 10) { laRe = false; break; } else if (c === 91) lop = true; else if (c === 93) lop = false; else if (c === 47 && !lop) break; }
        if (laRe && i < n) { i++; while (i < n && /[a-z]/.test(s[i])) i++; day("r", p, i); } else { if ((phi += i - p) > 5e7) throw new Error("mã xếp kiểu làm bộ đọc chạy mãi, dừng"); p++; }
      }
    }
    else { if (ngoac.length) { if (c === 123) ngoac[ngoac.length - 1]++; else if (c === 125) ngoac[ngoac.length - 1]--; } p++; }
  }
  day("m", n, n); return ra;
}

const inDuoc = s => s.length >= 6 && /^[\x20-\x7e\s]+$/.test(s), trich = s => JSON.stringify(s);
// Chuỗi giấu trong base64, hex, mã ký tự. Mở được thì trả chữ bên trong. / Text hidden in base64, hex or character codes.
function moGiau(s) {
  if (/^(?:[0-9a-fA-F]{2}){8,}$/.test(s)) { const t = Buffer.from(s, "hex").toString("latin1"); if (inDuoc(t)) return t; }
  if (s.length <= 1e6 && /^={0,2}[A-Za-z0-9+/_-]{12,}={0,2}$/.test(s)) for (const x of [s, [...s].reverse().join("")]) { const t = Buffer.from(x, "base64").toString("latin1"); if (inDuoc(t)) return t; }
  return null;
}

// { ma: mã đã chuẩn hóa, giau: chữ giấu mở được }.
function tachJs(s) {
  const o = [], giau = [];
  for (const [loai, tu, den] of manh(s)) {
    if (loai === "c") { o.push(" "); continue; }
    if (loai !== "s") { o.push(s.slice(tu, den)); continue; }
    const a = s[tu], cuoi = s.slice(tu, den), mo = cuoi.endsWith("${") && a !== '"' && a !== "'", dong = !mo && den - tu > 1 && s[den - 1] === (a === "}" ? "`" : a), t = boThoat(s.slice(tu + 1, den - (mo ? 2 : dong ? 1 : 0)));
    // `a${b}c` thành "a"+b+"c" / template pieces become plain strings
    o.push(a === "}" ? ")+" + trich(t) : trich(t), mo ? "+(" : ""); const g = moGiau(t); if (g) giau.push(g);
  }
  const SO = "(?:\\d{1,5}|0x[0-9a-fA-F]{1,4})", dayS = v => String.fromCharCode(...v.split(",").filter(x => x.trim()).map(Number)), mot = '"(?:[^"\\\\\\n]|\\\\.){0,200}"';
  const ma = o.join("").replace(new RegExp(`String\\.fromCharCode\\(\\s*(${SO}(?:\\s*,\\s*${SO}){3,4000})\\s*\\)`, "g"), (m, v) => { const t = dayS(v); if (inDuoc(t)) { giau.push(t); return trich(t); } return m; })
    .replace(new RegExp(`\\[\\s*(${mot}(?:\\s*,\\s*${mot}){1,400})\\s*,?\\s*\\]\\.join\\(""\\)`, "g"), (m, v) => { try { return trich(JSON.parse(`[${v}]`).join("")); } catch { return m; } })
    .replace(/(?<=[^\\])"\s*\+\s*"/g, "").replace(/(?<=[\w$)\]])\s*(?:\?\.)?\[\s*"([A-Za-z_$][\w$]*)"\s*\]/g, ".$1");
  for (const m of ma.matchAll(new RegExp(`\\[\\s*(${SO}(?:\\s*,\\s*${SO}){11,4000})\\s*,?\\s*\\]`, "g"))) { const t = dayS(m[1]); if (inDuoc(t)) giau.push(t); }
  return { ma, giau };
}
module.exports = { tachJs, manh, moGiau };
