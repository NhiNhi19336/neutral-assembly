// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Tìm vòng "nhảy trong vùng lớn": đọc một chỗ, trộn, lấy kết quả làm địa chỉ kế tiếp trong vùng từ 64 KiB, đọc và ghi ở đó, lặp lại.
// Máy đào kiểu CryptoNight sống nhờ vòng này, nên đổi cỡ vùng hay giấu bảng AES cũng không bỏ được nó.
// Finds loops whose next address, inside a region of 64 KiB or more, is mixed from what was just read there, with a store as well.
// CryptoNight-style miners are built on such a loop, so a different region size or hidden AES tables do not remove it.
//
// Cách làm: đi qua thân vòng bốn lượt với giá trị trừu tượng, không rẽ nhánh. Chỉ xét trong một hàm; vòng cắt ra nhiều hàm thì sót.
// Walks each loop body four times with abstract values, ignoring branches. Within one function only.
"use strict";
const { doc } = require("./doc.js");
const TRAN = { lenh: 20e6, vong: 20000, nho: 65535, to: 2 ** 27, re: 8, thamSo: 64, o: 500, day: 0.09, thua: 0.04 }, LON = 4294967295;   // vùng nhảy từ 64 KiB tới 128 MiB / region size window

// Giá trị: d 0 sạch, 1 từ dữ liệu đọc trong vòng, 2 từ chỗ đọc đã nhảy; x đã trộn sau khi đọc; r cỡ sau khi cắt (-1 không rõ cỡ);
// max trần của số; c hằng; s tên ký hiệu của địa chỉ sạch. / d: taint level; x: mixed since loaded; r: reduced range; s: symbolic clean address.
const V = (d = 0, x = false, r = 0, max = LON, c, s) => ({ d, x, r, max, c, s }), SACH = V();
const gop = (a, b) => V(Math.max(a.d, b.d), a.d > b.d ? a.x : b.d > a.d ? b.x : a.x || b.x);
const rong = r => r === -1 || r >= TRAN.nho && r <= TRAN.to, nhay = a => a.d > 0 && a.x && rong(a.r);
// Xếp loại lệnh một lần. / Classify each opcode once.
const nhoLoai = new Map(), loai = o => { let v = nhoLoai.get(o); if (v === undefined) { const k = o.ref; nhoLoai.set(o, v = /\.load/.test(k) ? 1 : /\.store/.test(k) ? 2 : /^i(32|64)\.(and|shr_u|rem_u)$/.test(k) ? 4 : TRON.test(k) ? 8 : /^(if|br_if|br_table|call_indirect)$/.test(k) ? 16 : 0); } return v; };
const TRON = /^(i32|i64|v128)\.(xor|mul|rotl|rotr)$|^i8x16\.(shuffle|swizzle)$/, SO = /^(i32|i64|f32|f64)\.(eqz?|ne|[lg][te](_[su])?)$/;

function xetVong(L, tu, den, r, quy) {
  const bien = new Map(), nho = new Map(), goc = new Map(); let S = [], doi = 0, kq = null; const sau1 = new Map(), LUOT = 4;
  const lay = () => S.pop() || SACH, day = v => { S.push(v); }, ten = k => bien.get(k) || V(0, false, 0, LON, undefined, k);
  const dat = (k, v, trongIf) => { const c = bien.get(k); bien.set(k, trongIf && c && c.d > v.d ? c : v.d || v.s || v.c !== undefined ? v : V(0, false, 0, v.max, undefined, "#" + ++doi)); };
  for (let luot = 0; luot < LUOT; luot++) {
    const khung = []; let soIf = 0; const docN = new Map(), ghiN = new Map(), them = (m, c, at) => { (m.get(c) || m.set(c, new Set()).get(c)).add(at); }; S = [];
    const nhayDen = (m, p, at) => { if (luot === LUOT - 1 && sau1.has(at) && p.d > sau1.get(at)) them(m, p.r, at); sau1.set(at, p.d); };   // dấu phải sâu thêm sau mỗi lượt / the chain must deepen each pass
    for (let i = tu; i < den; i++) {
      const { o, at, a, a2 } = L[i], k = o.ref;
      if (o.imm === "bt" || o.imm === "try") {
        if (k === "if") { lay(); soIf++; }
        const t = a >= 0 ? r.kieu[a] : null; khung.push({ h: Math.max(0, S.length - (t ? t.vao.length : 0)), n: t ? Math.min(t.ra.length, TRAN.thamSo) : a === -64 || a === undefined ? 0 : 1, if: k === "if" });
      } else if (k === "else") { const f = khung[khung.length - 1]; if (f) S.length = Math.min(S.length, f.h); }
      else if (k === "end") { const f = khung.pop(); if (f) { const v = f.n ? S.slice(-f.n) : []; S.length = Math.min(S.length, f.h); while (v.length < f.n) v.push(SACH); S.push(...v); if (f.if) soIf--; } }
      else if (k === "local.get") day(ten("L" + a)); else if (k === "global.get") day(ten("G" + a));
      else if (k === "local.set" || k === "global.set") dat((k[0] === "l" ? "L" : "G") + a, lay(), soIf);
      else if (k === "local.tee") { const v = lay(); dat("L" + a, v, soIf); day(v.d ? v : ten("L" + a)); }
      else if (o.imm === "i32" || o.imm === "i64") { const c = Number(a); day(V(0, false, 0, c >= 0 ? c : LON, c, "C" + c)); }
      else if (k === "drop" || k === "br_if" || k === "br_table") lay();
      else if (k === "br" || k === "return" || k === "unreachable") S.length = khung.length ? Math.min(S.length, khung[khung.length - 1].h) : 0;
      else if (k === "select" || o.imm === "vt") { lay(); const b = lay(), c = lay(), v = gop(b, c); v.r = b.r && c.r ? Math.max(b.r, c.r) : 0; day(v); }
      else if (loai(o) === 1) {
        if (/lane$/.test(k)) lay();
        const p = lay(), max = /load8/.test(k) ? 255 : /load16/.test(k) ? 65535 : LON;
        if (nhay(p)) { nhayDen(docN, p, at); day(V(p.d + 1, false, 0, max)); }
        else if (p.d) day(V(p.d, p.x || p.r > 0, 0, max));                                  // bảng nhỏ kiểu S-box: cũng là trộn / a small table lookup mixes too
        else day(p.s !== undefined && (nho.get(`${p.s}+${a2}`) || goc.get(p.s.split("+")[0])) || V(1, false, 0, max));
      } else if (loai(o) === 2) {
        const v = lay(), p = lay();
        if (nhay(p)) { nhayDen(ghiN, p, at); } else if (!p.d && p.s !== undefined && nho.size < TRAN.o) nho.set(`${p.s}+${a2}`, v);
      } else if (k === "call" || k === "call_indirect") {
        const t = r.kieu[k === "call" ? r.kieuHam[a] : a]; if (k !== "call") lay();
        if ((quy.con -= 4 * Math.min(t ? t.vao.length + t.ra.length : 0, 2 * TRAN.thamSo) + 4 * nho.size) < 0) return null;   // hàm nhiều tham số tốn công hơn một lệnh / wide calls cost more
        const vao = []; for (let j = t ? Math.min(t.vao.length, TRAN.thamSo) : 0; j--;) vao.push(lay());
        let g = vao.reduce(gop, SACH); const tro = new Set(vao.filter(v => v.s).map(v => v.s.split("+")[0]));
        for (const [c, v] of nho) if (tro.has(c.split("+")[0])) g = gop(g, v);               // hàm kia có thể trộn thứ nằm sau con trỏ / the callee may mix what a pointer leads to
        if (g.d) { g = V(g.d, true); for (const c of tro) if (c[0] !== "C") goc.set(c, g); for (const c of [...nho.keys()]) if (tro.has(c.split("+")[0])) nho.set(c, g); }
        for (let j = t ? Math.min(t.ra.length, TRAN.thamSo) : 0; j--;) day(g);
      } else if (SO.test(k)) { lay(); if (!/eqz$/.test(k)) lay(); day(V(0, false, 0, 1)); }
      else if (o.pop && o.pop.length === 2 && o.push.length === 1) {
        const b = lay(), c = lay(), v = gop(b, c), h = b.c !== undefined ? b : c.c !== undefined ? c : null, w = h === b ? c : b, phep = k.split(".")[1], ban = !b.d || !c.d, giu = Math.max(b.r, c.r) || Math.min(b.r, c.r);
        if (phep === "and" && ban && v.d) { v.max = h && h.c >= 0 ? Math.min(h.c, w.max) : LON; v.r = v.x || giu ? (h ? h.c >= 0 ? v.max : giu : -1) : 0; }
        else if ((phep === "shr_u" || phep === "rem_u") && h === b && b.c > 0) { v.max = phep === "rem_u" ? Math.min(c.max, b.c - 1) : Math.floor(c.max / 2 ** (b.c & 63)); if (v.d && v.x && v.max < LON) v.r = v.max; }
        else if (phep === "rem_u" && v.d && v.x && ban) v.r = -1;
        else if (phep === "shl" && h === b) { const z = 2 ** (b.c & 63); v.max = Math.min(LON, c.max * z); v.r = c.r > 0 ? c.r * z : c.r; }
        else if (phep === "add" || phep === "sub" || phep === "or") {
          v.max = phep === "sub" ? LON : Math.min(LON, b.max + c.max); v.r = giu;
          if (!v.d && h && phep === "add") { if (w.c !== undefined) { v.c = w.c + h.c; v.s = "C" + v.c; } else if (w.s) v.s = w.s + "+" + h.c; }
        } else if (loai(o) === 8) { if (giu && ban && phep === "xor") v.r = giu; else if (v.d) v.x = true; }
        day(v);
      } else if (o.pop) { let v = SACH; for (let j = o.pop.length; j--;) v = gop(v, lay()); if (o.pop.length === 1 && /wrap|extend/.test(k)) { S.push(v); continue; } for (let j = o.push.length; j--;) day(v); }
      else S = [];
    }
    // CryptoNight đọc hai lần, ghi hai lần mỗi vòng; bớt đi thì ra số sai, nên kẻ giấu không bỏ được. / Two reads and two writes per round are part of the hash itself.
    if (luot === LUOT - 1) for (const [c, v] of docN) if (v.size >= 2 && (ghiN.get(c)?.size ?? 0) >= 2) kq = { at: Math.min(...v), co: c, doc: v.size, ghi: ghiN.get(c).size };
  }
  return kq;
}

// Vùng cỡ 2^k chia ô 16, 32 hay 64 byte, đúng kiểu vùng nháp; khi đó cần ít lệnh trộn hơn. / A power-of-two region of 16, 32 or 64-byte cells needs less mixing to count.
const oDeu = co => [16, 32, 64].some(o => co > 0 && Number.isInteger(Math.log2(co + o)));

// Trả { vong: [{ ham, at, doc, ghi, co }], het }. dem: số lệnh trộn và tổng số lệnh của từng hàm, vì phần trộn có thể nằm ở hàm được gọi.
// het is false when the work budget ran out. dem: mixing and total instruction counts per function, since the mixing may sit in a callee.
function vongNhay(b, r = doc(b), dem) {
  const kq = { vong: [], het: true }; const quy = { con: TRAN.lenh }; let F, D;
  if (!dem) { dem = new Map(); doc(b, { ham(i) { dem.set(i, D = { tron: 0, n: 0, vong: false }); }, lenh(o) { D.n++; if (loai(o) === 8) D.tron++; else if (o.ref === "loop") D.vong = true; } }); }
  if (![...dem.values()].some(d => d.vong)) return kq;
  doc(b, {
    ham(i) { F = { i, L: [], mo: [], vong: [], c: { 0: 0, 1: 0, 2: 0, 4: 0, 8: 0, 16: 0, tron: 0, dai: 0 } }; },
    lenh(o, at, m, sau) {
      if (!dem.get(F.i).vong) return;
      F.L.push({ o, at, a: m.a, a2: m.a2 }); F.c[loai(o)]++; F.c.dai++;
      if (o.ref === "call") { const d = dem.get(m.a); if (d) { F.c.tron += d.tron; F.c.dai += d.n; } }
      if (o.ref === "loop") F.mo.push({ sau, tu: F.L.length, c: { ...F.c } });
      else if (o.ref === "end" && F.mo.length && F.mo[F.mo.length - 1].sau > sau) {
        const { tu, c } = F.mo.pop(), hieu = k => F.c[k] - c[k], tron = hieu(8) + hieu("tron"), dai = hieu("dai") - 1;
        if (hieu(1) && hieu(2) && hieu(4) && hieu(16) <= TRAN.re && tron >= TRAN.thua * dai) F.vong.push([tu, F.L.length - 1, tron >= TRAN.day * dai]);
      }
    },
    xong(i) {
      for (const [tu, den, day] of F.vong) {
        if (den - tu > TRAN.vong || (quy.con -= (den - tu) * 4) < 0) { kq.het = false; continue; }
        const v = xetVong(F.L, tu, den, r, quy); if (quy.con < 0) kq.het = false; if (v && (day || oDeu(v.co))) { kq.vong.push({ ham: i, ...v }); return; }
      }
    },
  });
  return kq;
}
module.exports = { vongNhay, loai };
