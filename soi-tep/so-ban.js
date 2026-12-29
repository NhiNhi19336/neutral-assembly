// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// So hai bản của một tệp .wasm: hàm nào giữ nguyên, hàm nào đổi, thêm, bớt; quyền, dấu hiệu, dòng dữ liệu nào mới. Không chạy tệp.
// Compares two versions of a .wasm: which functions stayed, changed, appeared or went; what permissions, findings and flows are new.
//
//   node soi-tep/so-ban.js cu.wasm moi.wasm              báo cáo / report
//   node soi-tep/so-ban.js cu.wasm moi.wasm --ham 12     hàm 12 của bản mới đổi dòng @ nào / @ diff of one function
//   node soi-tep/so-ban.js cu.wasm moi.wasm --json
//
// Số hiệu hàm và địa chỉ dữ liệu thường trôi đi giữa hai bản, nên không so thẳng byte. Ghép cặp theo thứ tự: mã y hệt, mã y hệt
// sau khi bỏ số trôi, cùng chỗ trong hàm gọi nó, cùng khoảng giữa hai cặp đã ghép, rồi mới tới độ giống.
// Function numbers and data addresses drift between builds. Pairing goes from identical code to similarity, strictest first.
"use strict";
const crypto = require("crypto"), path = require("path"), { doc } = require("./doc.js"), { soi, nap, sach } = require("./soi.js"), { theo } = require("./theo.js");
const bam = s => crypto.createHash("sha1").update(s).digest("latin1").slice(0, 10);
const TRAN = { khoang: 400, giong: 0.5, lcs: 4e6 };

// Vân tay từng hàm: y = mã y hệt, n = bỏ số hàm, địa chỉ, biến toàn cục; b = tập bốn lệnh liền nhau. / Per-function fingerprints.
function vanTay(b) {
  const h = []; let F, ds;
  const r = doc(b, {
    ham(i) { F = { i, n: 0, goi: [], goiAt: [], hang: [], hangAt: [], glb: [], kg: [], b: new Set() }; ds = []; },
    lenh(o, at, m) {
      F.n++; let t = o.key; const im = o.imm;
      if (o.code === 16 || im === "fn") { F.goi.push(m.a); F.goiAt.push(at); }
      else if (im === "glb") F.glb.push(m.a); else if (o.code === 17) F.kg.push(m.a);
      else if (im === "mem" || im === "ml") { t += "," + (m.a2 >= 1024 ? (F.hang.push(m.a2), F.hangAt.push(at), "D") : m.a2); }
      else if ((im === "i32" || im === "i64") && m.a >= 1024 && m.a < 4294967296) {   // Go để địa chỉ trong i64 / Go keeps addresses in i64
        F.hang.push(m.a); F.hangAt.push(at); t += ",D"; }
      else if (im && !["bt"].includes(im)) t += "," + (["f32", "f64", "v16", "shf"].includes(im) ? b.toString("latin1", at, m.p) : im === "brt" ? m.nhan.join() : `${m.a},${m.a2}`);
      ds.push(t);
      if (o.code < 0x20 || o.code > 0x24) { F.c = [F.b2, F.b3, F.b4, o.key]; [F.b2, F.b3, F.b4] = F.c.slice(1); if (F.c[0]) F.b.add(F.c.join()); }
    },
    xong(i, s, co) { F.at = s; F.co = co; F.y = bam(b.subarray(s, s + co)); F.nn = bam(ds.join(";")); h[i] = F; },
  });
  const kieu = i => { const k = r.kieu[r.kieuHam[i]]; return k ? k.vao.join() + ">" + k.ra.join() : "?"; };
  h.forEach(f => { f.k = kieu(f.i); f.kg = f.kg.map(i => { const k = r.kieu[i]; return k ? k.vao.join() + ">" + k.ra.join() : "?"; }); });
  const seg = r.duLieu.filter(d => typeof d.dau === "number").sort((x, y) => x.dau - y.dau);
  const chu = k => { let l = 0, e = seg.length - 1; while (l < e) { const g = (l + e + 1) >> 1; if (seg[g].dau <= k) l = g; else e = g - 1; } const d = seg[l]; return d && k >= d.dau && k < d.dau + d.den - d.tu ? b.toString("latin1", d.tu + k - d.dau, Math.min(d.den, d.tu + k - d.dau + 16)) : null; };
  return { r, h, chu };
}
const giong = (a, b) => { if (!a.b.size || !b.b.size) return a.nn === b.nn ? 1 : a.n < 12 && b.n < 12 && a.n === b.n ? 0.5 : 0; const [x, y] = a.b.size < b.b.size ? [a.b, b.b] : [b.b, a.b]; let c = 0; for (const t of x) if (y.has(t)) c++; return c / (a.b.size + b.b.size - c); };

function ghepCap(A, B, dungTen = true) {
  const ab = new Map(), ba = new Map(), noi = (x, y) => { if (ab.has(x) || ba.has(y)) return false; ab.set(x, y); ba.set(y, x); return true; };
  const nhap = r => r.nhap.filter(x => x.loai === 0).map(x => x.mo + "." + x.ten), na = nhap(A.r), nb = new Map(nhap(B.r).map((t, i) => [t, i]));
  na.forEach((t, i) => { if (nb.has(t)) noi(i, nb.get(t)); });
  const nhom = (V, da, f) => { const g = new Map(); for (const x of V.h) if (x && !da.has(x.i)) { const k = f(x); if (k !== null) { const s = g.get(k); if (s) s.push(x); else g.set(k, [x]); } } return g; };
  const duy = f => { const g = nhom(B, ba, f), k = nhom(A, ab, f); for (const [t, x] of k) { const y = g.get(t); if (y && x.length === 1 && y.length === 1) noi(x[0].i, y[0].i); } };
  if (dungTen) { for (const x of A.r.xuat) if (x.loai === 0) { const y = B.r.xuat.find(z => z.loai === 0 && z.ten === x.ten); if (y && x.i >= na.length && y.i >= nb.size) noi(x.i, y.i); }
    const t = V => f => V.r.tenHam.get(f.i) ?? null; { const g = nhom(B, ba, t(B)); for (const [k, x] of nhom(A, ab, t(A))) { const y = g.get(k); if (y && x.length === 1 && y.length === 1) noi(x[0].i, y[0].i); } } }
  duy(f => f.y + f.k + f.n); duy(f => f.nn + f.k);
  // Lan từ cặp đã biết: hàm được gọi thứ i ở hai bên. / Spread: the i-th callee on both sides.
  const lan = () => { const q = [...ab]; let doi = false; while (q.length) { const [x, y] = q.pop(), f = A.h[x], g = B.h[y]; if (!f || !g || f.goi.length !== g.goi.length) continue;
    f.goi.forEach((c, i) => { const d = g.goi[i], u = A.h[c], v = B.h[d]; if (u && v && u.k === v.k && !ab.has(c) && !ba.has(d) && (u.nn === v.nn || giong(u, v) >= (u.n < 40 ? 0.15 : TRAN.giong)) && noi(c, d)) { doi = true; q.push([c, d]); } }); } return doi; };
  // Trình dịch giữ thứ tự hàm, nên tìm trong khoảng giữa hai cặp liền nhau. / Compilers keep function order: search the gaps.
  const khoang = () => { let doi = false; const moc = [[na.length - 1, nb.size - 1], ...[...ab].filter(([x, y]) => x >= na.length && y >= nb.size).sort((p, q) => p[0] - q[0]), [A.h.length, B.h.length]];
    for (let i = 1; i < moc.length; i++) { const [a0, b0] = moc[i - 1], [a1, b1] = moc[i]; if (b1 <= b0 || a1 - a0 < 2 || b1 - b0 < 2 || a1 - a0 > TRAN.khoang || b1 - b0 > TRAN.khoang) continue;
      const u = [], v = []; for (let x = a0 + 1; x < a1; x++) if (A.h[x] && !ab.has(x)) u.push(A.h[x]); for (let y = b0 + 1; y < b1; y++) if (B.h[y] && !ba.has(y)) v.push(B.h[y]);
      const c = []; u.forEach((x, p) => v.forEach((y, q) => { if (x.k !== y.k) return; const g = x.nn === y.nn ? 2 : giong(x, y); if (g >= TRAN.giong) c.push([g, Math.abs(p - q), x.i, y.i]); }));
      c.sort((s, t) => t[0] - s[0] || s[1] - t[1]); for (const [, , x, y] of c) if (noi(x, y)) doi = true; }
    return doi; };
  for (let i = 0; i < 6 && [lan(), khoang(), (duy(f => f.nn + f.k), false)].some(Boolean); i++);
  // Phần còn lại: cùng kiểu, giống nhất, bất kể chỗ. / What is left: same type, most similar, anywhere.
  const con = nhom(B, ba, f => f.k), c = []; for (const [k, x] of nhom(A, ab, f => f.k)) { const y = con.get(k); if (!y || x.length * y.length > 250000) continue; for (const p of x) if (p.n >= 20) for (const q of y) if (q.n >= 20) { const g = giong(p, q); if (g >= 0.6) c.push([g, p.i, q.i]); } }
  c.sort((s, t) => t[0] - s[0]); for (const [, x, y] of c) noi(x, y); lan();
  return ab;
}

// Bỏ số trôi mà giống nhau chưa chắc là không đổi: có thể gọi hàm khác, dùng biến khác, trỏ sang dữ liệu khác, hay một con số đã bị sửa.
// Địa chỉ trôi thì trôi theo cả cụm: cùng một khoảng dời ở từ 3 hàm. Số nào đổi mà lẻ loi thì báo.
// Same shape is not yet "unchanged". Real address drift moves in groups (same shift in 3+ functions); a lone changed number is reported.
function lech(A, B, ab, cung) {
  const doi = new Map(), gl = new Map(), bo = (m, k, f) => { let s = m.get(k); if (!s) m.set(k, s = new Set()); if (s.size < 3) s.add(f); };
  for (const [f, g] of cung) { f.hang.forEach((k, i) => bo(doi, g.hang[i] - k, f.i)); f.glb.forEach((k, i) => bo(gl, k + ">" + g.glb[i], f.i)); }
  const chinh = new Map(); for (const [k, s] of gl) { const [x, y] = k.split(">").map(Number); if (!chinh.has(x) || gl.get(x + ">" + chinh.get(x)).size < s.size) chinh.set(x, y); }
  const dc = new Map(), phieu = new Map(); for (const [f, g] of cung) f.hang.forEach((k, i) => { const t = k + ">" + g.hang[i], n = (phieu.get(t) || 0) + 1; phieu.set(t, n); if (n >= (phieu.get(k + ">" + dc.get(k)) || 0)) dc.set(k, g.hang[i]); });
  const f = (f, g) => {
    const v = [];
    f.goi.forEach((c, i) => { const d = g.goi[i]; if (ab.get(c) !== d && !(A.h[c] && B.h[d] && A.h[c].y === B.h[d].y)) v.push({ at: g.goiAt[i], cu: `gọi hàm ${c} (nay là ${ab.get(c) ?? "đã bớt"})`, moi: `gọi hàm ${d}` }); });
    f.glb.forEach((c, i) => { const d = g.glb[i]; if (chinh.get(c) !== d || c !== d && gl.get(c + ">" + d).size < 3) v.push({ at: g.at, cu: `biến toàn cục ${c}`, moi: `biến toàn cục ${g.glb[i]}` }); });
    f.kg.forEach((c, i) => { if (c !== g.kg[i]) v.push({ at: g.at, cu: `gọi gián tiếp kiểu ${c}`, moi: `kiểu ${g.kg[i]}` }); });
    f.hang.forEach((k, i) => { const l = g.hang[i]; if (k === l) return; const s = A.chu(k), t = B.chu(l); if (s !== null && s === t && !/^([^])\1*$/.test(s) || doi.get(l - k).size >= 3) return; v.push({ at: g.hangAt[i], cu: `số ${k}`, moi: `số ${l}` }); });
    return v;
  };
  f.dc = dc; return f;
}

function soBan(cu, moi, dungTen = true) {
  const A = vanTay(cu), B = vanTay(moi), ab = ghepCap(A, B, dungTen), ba = new Set(ab.values()), kq = { ab, giu: 0, troi: 0, doi: [], them: [], bot: [] };
  const xet = lech(A, B, ab, [...ab].map(([x, y]) => [A.h[x], B.h[y]]).filter(([f, g]) => f && g && f.nn === g.nn));
  for (const f of A.h) {
    if (!f) continue; const y = ab.get(f.i); if (y === undefined) { kq.bot.push({ i: f.i, at: f.at, n: f.n }); continue; }
    const g = B.h[y]; if (!g) continue; const hinh = f.nn === g.nn, v = hinh ? xet(f, g) : [];
    if (!hinh || v.length) kq.doi.push({ cu: f.i, moi: g.i, atCu: f.at, at: g.at, n0: f.n, n: g.n, giong: hinh ? 1 : giong(f, g), vi: v }); else if (f.y === g.y) kq.giu++; else kq.troi++;
  }
  for (const g of B.h) if (g && !ba.has(g.i)) kq.them.push({ i: g.i, at: g.at, n: g.n });
  return { ...kq, A, B, dc: xet.dc };
}

// Khác nhau từng dòng @ của một cặp hàm (dãy con chung dài nhất). / Line diff of one function pair, by longest common subsequence.
function khacDong(a, b) {
  let d = 0, c = 0; while (d < a.length && d < b.length && a[d].t === b[d].t) d++; while (c < a.length - d && c < b.length - d && a[a.length - 1 - c].t === b[b.length - 1 - c].t) c++;
  const x = a.slice(d, a.length - c), y = b.slice(d, b.length - c), dau = b.slice(0, d).map(l => [" ", l]), duoi = b.slice(b.length - c).map(l => [" ", l]); if (x.length * y.length > TRAN.lcs) return [...dau, ...x.map(l => ["-", l]), ...y.map(l => ["+", l]), ...duoi];
  const L = Array.from({ length: x.length + 1 }, () => new Uint16Array(y.length + 1)); for (let i = x.length; i--;) for (let j = y.length; j--;) L[i][j] = x[i].t === y[j].t ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const o = []; let i = 0, j = 0; while (i < x.length || j < y.length) if (i < x.length && j < y.length && x[i].t === y[j].t) { o.push([" ", y[j]]); i++; j++; } else if (j >= y.length || i < x.length && L[i + 1][j] >= L[i][j + 1]) o.push(["-", x[i++]]); else o.push(["+", y[j++]]);
  return [...dau, ...o, ...duoi];
}

const ten = (r, i) => `hàm ${i}${r.tenHam.has(i) ? ` (${sach(r.tenHam.get(i), 60)})` : ""}`;
function chuMoi(cu, moi) {                                                   // chữ có trong dữ liệu bản mới mà bản cũ không có / new text in the data
  const nhat = (b, r) => { const s = new Map(); for (const d of r.duLieu) for (const m of b.toString("latin1", d.tu, d.den).matchAll(/[\x20-\x7e]{6,400}/g)) if (!s.has(m[0])) s.set(m[0], d.tu + m.index); return s; };
  const a = nhat(...cu), lien = cu[1].duLieu.map(d => cu[0].toString("latin1", d.tu, d.den)).join("\0"), kq = []; for (const [t, at] of nhat(...moi)) if (!a.has(t) && !lien.includes(t)) kq.push({ t, at });
  const nang = t => /:\/\/|www\.|\.(onion|com|net|io|xyz|ru|cn)\b|<script|eval\(|\/etc\/|passw|token|secret|wallet|\.ssh/i.test(t) ? 0 : 1; return kq.sort((x, y) => nang(x.t) - nang(y.t) || x.at - y.at);
}

function soSanh(cu, moi) {
  const k = soBan(cu, moi), { ab, A, B } = k, ba = new Map([...ab].map(([x, y]) => [y, x])), x = soi(cu), y = soi(moi), hieu = (p, q, f) => { const s = new Set(q.map(f)); return p.filter(t => !s.has(f(t))); };
  const quyen = t => `${t.mo}.${t.ten}`, xuat = t => t.loai + t.ten, cua = f => f === undefined || f === null ? "" : ab.get(f) ?? "cũ" + f;
  const nhap = B.r.nhap.filter(t => t.loai === 0), nhapA = A.r.nhap.filter(t => t.loai === 0), goiQuyen = (h, ds) => new Set(h ? h.goi.filter(c => c < ds.length).map(c => quyen(ds[c])) : []);
  const themGoi = (g, f) => { const c = goiQuyen(f, nhapA); return [...goiQuyen(g, nhap)].filter(t => !c.has(t)); };
  const d1 = new Set(x.dau.map(d => d.ma + "|" + (d.ham === undefined ? d.them : cua(d.ham)))), dau = y.dau.filter(d => !d1.has(d.ma + "|" + (d.ham === undefined ? d.them : d.ham)));
  const t0 = theo(cu, A.r), t1 = theo(moi, B.r), khoa = (d, f) => [d.tu, d.toi, f(d.tuHam), f(d.toiHam)].join("|"), c0 = new Set(t0.dong.filter(d => d.chac).map(d => khoa(d, cua))), y0 = new Set(t0.dong.map(d => khoa(d, cua)));
  const dong = t1.dong.filter(d => !(d.chac ? c0 : y0).has(khoa(d, f => f ?? "")));
  // Bảng gọi gián tiếp: ô nào trỏ sang hàm khác. / Indirect-call table: slots now pointing elsewhere.
  const o = r => { const m = new Map(); r.phanTu.forEach((p, i) => p.ham.forEach((f, j) => m.set(p.dau === null ? `đoạn ${i}:${j}` : p.bang + ":" + (p.dau + j), f))); return m; }, oa = o(A.r), ob = o(B.r), bang = [];
  if (oa.size === ob.size) for (const [t, f] of oa) if (ob.has(t) && ab.get(f) !== ob.get(t)) bang.push({ o: t, cu: f, moi: ob.get(t) });
  for (const d of k.doi) d.goiThem = themGoi(B.h[d.moi], A.h[d.cu]); for (const d of k.them) d.goiThem = themGoi(B.h[d.i], null);
  const nang = (p, q) => q.goiThem.length - p.goiThem.length || q.n - p.n; k.them.sort(nang); const lon = d => d.vi.length ? 0 : (1 - d.giong) * Math.max(d.n, d.n0) + Math.abs(d.n - d.n0); k.doi.sort((p, q) => q.goiThem.length - p.goiThem.length || lon(q) - lon(p) || q.vi.length - p.vi.length);
  return { giongHet: cu.equals(moi), giu: k.giu, troi: k.troi, doi: k.doi, them: k.them, bot: k.bot, quyenThem: hieu(y.nhap, x.nhap, quyen), quyenBot: hieu(x.nhap, y.nhap, quyen), xuatThem: hieu(B.r.xuat, A.r.xuat, xuat), xuatBot: hieu(A.r.xuat, B.r.xuat, xuat),
    khoiDong: (A.r.khoiDong ? ab.get(A.r.khoiDong.i) : null) === (B.r.khoiDong ? B.r.khoiDong.i : null) ? null : { cu: A.r.khoiDong && A.r.khoiDong.i, moi: B.r.khoiDong && B.r.khoiDong.i },
    dau, dong, theoHet: t0.het && t1.het, bang, soO: [oa.size, ob.size], boNho: [A.r.boNho[0] || null, B.r.boNho[0] || null], chu: chuMoi([cu, A.r], [moi, B.r]), hong: [A.r.soHong, B.r.soHong], k };
}

function baoCao(cu, moi, tenCu, tenMoi) {
  const r = soSanh(cu, moi), { A, B } = r.k, o = [], p = s => o.push(s), muc = (t, v, f, n = 12) => { if (!v.length) return; p(`\n${t} (${v.length}):`); v.slice(0, n).forEach(x => p("  " + f(x))); if (v.length > n) p(`  và ${v.length - n} chỗ nữa (--json để xem hết)`); };
  p(`Cũ: ${sach(tenCu)}, ${cu.length} byte. Mới: ${sach(tenMoi)}, ${moi.length} byte.`); if (r.giongHet) { p("Hai tệp trùng nhau từng byte."); return { chu: o.join("\n"), r }; }
  r.hong.forEach((n, i) => { if (n) p(`Bản ${i ? "mới" : "cũ"} có ${n} chỗ không đọc được: phần đó chưa so.`); });
  p(`Hàm: ${r.giu + r.troi} giữ nguyên (${r.troi} chỉ trôi số hiệu, địa chỉ), ${r.doi.length} đổi${r.doi.some(d => d.vi.length) ? ` (${r.doi.filter(d => d.vi.length).length} chỉ đổi vài con số hay chỗ gọi)` : ""}, ${r.them.length} thêm, ${r.bot.length} bớt.`);
  if (r.them.length + r.bot.length > (A.r.than + B.r.than) / 2) p("Quá nửa số hàm không ghép được: có lẽ đổi trình dịch hay cách dịch. Danh sách đổi, thêm, bớt dưới đây không đáng tin mấy.");
  muc("QUYỀN MỚI ĐÒI", r.quyenThem, x => `${sach(x.mo, 40)}.${sach(x.ten)}: ${x.nhom}${x.chac ? "" : " (đoán)"}`, 20); muc("Quyền không còn đòi", r.quyenBot, x => `${sach(x.mo, 40)}.${sach(x.ten)}`);
  if (r.khoiDong) p(`\nHÀM TỰ CHẠY KHI NẠP đổi: ${r.khoiDong.cu ?? "không có"} thành ${r.khoiDong.moi ?? "không có"}`);
  const di = d => `${sach(d.tu)} (byte ${d.tuAt}) tới ${sach(d.toi)} (${sach(d.ten)}, byte ${d.toiAt})`;
  muc("DÒNG DỮ LIỆU MỚI, chắc", r.dong.filter(d => d.chac), di); muc("Dòng dữ liệu mới, chỉ là có thể", r.dong.filter(d => !d.chac), di, 5); if (!r.theoHet) p("  (chưa theo hết dữ liệu ở ít nhất một bản, nên có thể sót)");
  muc("Dấu hiệu mới", r.dau, x => `[${x.ma}] byte ${x.at}${x.ham !== undefined ? ", " + ten(B.r, x.ham) : ""}: ${sach(x.them)}`);
  muc("Ô bảng gọi gián tiếp trỏ sang hàm khác", r.bang, x => `ô ${x.o}: hàm ${x.cu} thành ${x.moi}`, 8); if (r.soO[0] !== r.soO[1]) p(`\nBảng gọi gián tiếp: ${r.soO[0]} ô thành ${r.soO[1]} ô, không so từng ô.`);
  muc("Chữ mới trong dữ liệu", r.chu, x => `byte ${x.at}: "${sach(x.t, 100)}"`);
  const goi = d => d.goiThem.length ? `; gọi thẳng ${d.goiThem.slice(0, 4).map(t => sach(t, 60)).join(", ")}` : "";
  muc("Hàm thêm", r.them, d => `${ten(B.r, d.i)}, byte ${d.at}, ${d.n} lệnh${goi(d)}`);
  muc("Hàm đổi", r.doi, d => `${ten(B.r, d.moi)}, bản cũ là ${d.cu}, byte ${d.at}, ${d.n0} thành ${d.n} lệnh, giống ${Math.min(99, Math.floor(d.giong * 100))}%${goi(d)}${d.vi.length ? `; byte ${d.vi[0].at}: ${d.vi[0].cu} thành ${d.vi[0].moi}${d.vi.length > 1 ? ` và ${d.vi.length - 1} chỗ nữa` : ""}` : ""}`);
  muc("Hàm bớt", r.bot, d => `${ten(A.r, d.i)}, ${d.n} lệnh`, 5); muc("Tên xuất thêm", r.xuatThem, x => sach(x.ten)); muc("Tên xuất bớt", r.xuatBot, x => sach(x.ten));
  const bn = m => m ? `${m.min} tới ${m.max ?? "không trần"}` : "không có"; if (bn(r.boNho[0]) !== bn(r.boNho[1])) p(`\nBộ nhớ (trang 64 KiB): ${bn(r.boNho[0])} thành ${bn(r.boNho[1])}`);
  if (r.doi.length) p("\nXem hàm đổi dòng nào: thêm --ham <số hiệu ở bản mới>");
  return { chu: o.join("\n"), r };
}

function xemHam(cu, moi, i) {
  const k = soBan(cu, moi), ba = new Map([...k.ab].map(([x, y]) => [y, x])), j = ba.get(i); if (!k.B.h[i]) return `Bản mới không có thân hàm ${i}.`;
  const dong = (V, b, n, f) => { const v = []; let F; doc(b, { ham(q) { F = q; }, lenh(o, at, m, sau) { if (F !== n) return; const c = o.code === 16 ? f(m.a) : o.imm === "i32" ? (m.a >= 1024 ? k.dc.get(m.a) ?? m.a : m.a) : m.a, a2 = m.a2 >= 1024 ? k.dc.get(m.a2) ?? m.a2 : m.a2, chu = (o.at || o.ref) + (m.a === undefined ? "" : " " + String(V === k.A ? c : m.a)) + (m.a2 === undefined ? "" : "," + (V === k.A ? a2 : m.a2)) + (/^(f32|f64|v16|shf)$/.test(o.imm) ? " 0x" + b.toString("hex", at + 1, m.p) : o.imm === "brt" ? " " + m.nhan.join(" ") : "");
    v.push({ t: chu, at, chu: "  ".repeat(Math.max(0, Math.min(sau - 1, 12))) + chu }); } }); return v; };
  const ds = khacDong(j === undefined ? [] : dong(k.A, cu, j, c => k.ab.get(c) ?? "cũ" + c), dong(k.B, moi, i, c => c)), gan = new Set(); ds.forEach(([d], q) => { if (d !== " ") for (let e = q - 3; e <= q + 3; e++) gan.add(e); });
  const o = [`${ten(k.B.r, i)}${j === undefined ? ": không có ở bản cũ" : `, bản cũ là hàm ${j}`}. Dòng - là bản cũ, + là bản mới; số hiệu và địa chỉ trôi đã đổi sang bản mới.`]; let nghi = false;
  ds.forEach(([d, l], q) => { if (gan.has(q)) { o.push(`${d} ${String(l.at).padStart(8)}  ${l.chu}`); nghi = false; } else if (!nghi) { o.push("  ..."); nghi = true; } }); return gan.size ? o.join("\n") : o[0] + "\nKhông khác dòng nào.";
}

module.exports = { soBan, soSanh, baoCao, xemHam, vanTay, khacDong };

if (require.main === module) {
  const av = process.argv.slice(2), i = av.indexOf("--ham"), h = i >= 0 ? Number(av.splice(i, 2)[1]) : null, json = av.includes("--json"), [x, y] = av.filter(t => t !== "--json");
  if (!y || h !== null && !Number.isSafeInteger(h)) { console.error("Dùng: node soi-tep/so-ban.js cu.wasm moi.wasm [--ham số] [--json]"); process.exit(1); }
  try { const a = nap(x), b = nap(y); if (h !== null) console.log(xemHam(a, b, h)); else { const { chu, r } = baoCao(a, b, path.basename(x), path.basename(y)); console.log(json ? JSON.stringify({ ...r, k: undefined }, null, 1) : chu); process.exitCode = r.hong && (r.hong[0] || r.hong[1]) ? 1 : 0; } }
  catch (e) { console.error("Lỗi: " + sach(e.message, 200)); process.exitCode = 1; }
}
