// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Theo dấu dữ liệu: thứ lấy vào (tệp, biến môi trường, cookie, mạng) có đi tới chỗ gửi ra (mạng, JavaScript, tệp) không.
// Data flow: does what comes in (files, environment, cookies, network) reach a place that sends it out? The file is never run.
//
// Cách làm: chạy giả với giá trị trừu tượng. Mỗi hàm xét riêng theo từng kiểu đối số (ngữ cảnh), nên memcpy dùng chung không trộn lẫn dữ liệu.
// Abstract run; functions are analysed once per distinct argument tuple, so a shared memcpy does not mix unrelated data.
// "chắc": đi qua biến, tham số, ô nhớ và mảng biết chỗ. "yếu": có đi qua con trỏ không rõ, gọi gián tiếp, hay chỉ chung vùng nhớ, nên chỉ là "có thể".
// Bỏ sót có chủ ý: dữ liệu lộ qua rẽ nhánh (if theo từng bit), và hai con trỏ lạ trỏ cùng một chỗ. README ghi rõ.
"use strict";
const { doc, lenh, May, Hong } = require("./doc.js"), WASI = require("../src/wasi.js");

const TRAN = { lenh: 25e6, nguCanh: 24, vung: 6, lap: 40 };

// Nơi lấy vào và gửi ra. WASI theo đặc tả: ghi(v) là đối số trỏ tới chỗ nhận dữ liệu, iov là mảng {địa chỉ, độ dài}.
// Sources and sinks. WASI by spec; other imports are guessed from their names.
const W = {
  fd_read: { vao: "tệp hay bàn phím", iov: 1, n: 2 }, fd_pread: { vao: "tệp hay bàn phím", iov: 1, n: 2 }, sock_recv: { vao: "mạng", iov: 1, n: 2 },
  fd_readdir: { vao: "tên tệp trong thư mục", dem: 1, dai: 2 }, path_readlink: { vao: "tên tệp trong thư mục", dem: 4, dai: 5 },
  environ_get: { vao: "biến môi trường", dem: 1, tro: 0 }, args_get: { vao: "tham số dòng lệnh", dem: 1, tro: 0 },
  sock_send: { ra: "mạng", iov: 1, n: 2 }, fd_write: { ra: "tệp hay màn hình", iov: 1, n: 2 }, fd_pwrite: { ra: "tệp hay màn hình", iov: 1, n: 2 },
};
const VAO_TEN = [[/cookie|localstorage|sessionstorage|getitem/i, "cookie, kho của trang"], [/clipboard/i, "bảng nhớ tạm"], [/geolocation|getcurrentposition/i, "vị trí"], [/recv|onmessage|response_?text|arraybuffer/i, "mạng"], [/__wbg_value_|keyboard|keydown/i, "ô nhập, bàn phím"], [/__syscall_read|getenv/i, "tệp"]];
const RA_TEN = [[/fetch|sendbeacon|xmlhttp|websocket|sendto|sendmsg|__wbg_send|sock_send|http_?(post|send)/i, "mạng"], [/run_script|asm_const|eval|new_?no_?args/i, "JavaScript"], [/innerhtml|setattribute|document_?write/i, "trang web"]];
const CAP_PHAT = /malloc|calloc|realloc|_alloc|^alloc|operator new|_Znwm|_Znam/i;
function vaiTro(x) {
  if ((x.mo === WASI.MODULE || x.mo === "wasi_unstable") && Object.hasOwn(WASI.FUNCS, x.ten)) return W[x.ten] || {};
  const v = VAO_TEN.find(([re]) => re.test(x.ten)), r = RA_TEN.find(([re]) => re.test(x.ten));
  return { la: true, vao: v && !r ? v[1] : undefined, ra: r ? r[1] : undefined };
}

class Day extends Error {}                                                                 // hết ngân sách / out of budget
// Giá trị: { m: dấu chắc, w: dấu yếu, o: các chỗ có thể trỏ tới, p: mảnh 4 byte }. Mỗi chỗ là { v: vùng, k: độ lệch, x: đã cộng chỉ số không rõ }.
// v = "C" là số hay địa chỉ cố định. / A value: strong and weak labels, targets, 4-byte parts. Region "C" is a constant or a fixed address.
const RONG = [], KHONG = { m: 0, w: 0, o: RONG }, so = k => ({ m: 0, w: 0, o: [{ v: "C", k, x: false }] });
const dau = (m, w = 0) => m | w ? { m, w, o: RONG } : KHONG, yeu = v => v.m | v.w ? { ...v, m: 0, w: v.m | v.w } : v;
const laSo = v => v.o.length === 1 && v.o[0].v === "C" && !v.o[0].x, k1 = v => v.o[0].k, laTro = t => t.v !== "C" || t.k >= 1024;
const giongT = (a, b) => a.v === b.v && a.k === b.k && a.x === b.x;
const giong = (a, b) => a === b || a.m === b.m && a.w === b.w && a.o.length === b.o.length && (a.o === b.o || a.o.every((t, i) => giongT(t, b.o[i])))
  && (a.p === b.p || !!a.p && !!b.p && a.p.length === b.p.length && a.p.every((q, i) => giong(q, b.p[i])));
// 8, 16 byte thì giữ từng mảnh, vì trình dịch hay gộp {con trỏ, độ dài} vào một i64. / Wide values keep their 4-byte parts.
const manh = p => { let m = 0, w = 0; for (const q of p) { m |= q.m; w |= q.w; } return { m, w, o: RONG, p }; };
const moiT = (o, f) => { const r = []; for (const t of o) { const n = f(t); if (!r.some(q => giongT(q, n))) r.push(n); } return r; };
function cong(a, b, d = 1) {
  const m = a.m | b.m, w = a.w | b.w;
  if (laSo(b)) return { m, w, o: laSo(a) ? [{ v: "C", k: (k1(a) + d * k1(b)) | 0, x: false }] : a.o.length ? moiT(a.o, t => ({ ...t, k: t.k + d * k1(b) })) : k1(b) >= 1024 && d === 1 ? [{ ...b.o[0], x: true }] : RONG };
  if (laSo(a) && d === 1) return cong(b, a);
  const p = [...a.o, ...(d === 1 ? b.o : RONG)].filter(laTro);                               // con trỏ + chỉ số / pointer + index
  return { m, w, o: moiT(p, t => ({ ...t, x: true })) };
}

function theo(b, r = doc(b)) {
  const kq = { chay: false, dong: [], boDo: 0, het: true, nguon: [], dich: [] };
  const vai = r.nhap.filter(x => x.loai === 0).map(vaiTro);
  for (const [i, v] of vai.entries()) { const x = r.nhap.filter(y => y.loai === 0)[i]; if (v.vao) kq.nguon.push(x.ten); if (v.ra) kq.dich.push(x.ten); }
  if (!kq.nguon.length || !kq.dich.length) return kq;
  kq.chay = true;

  // Con trỏ ngăn xếp: biến toàn cục i32 đổi được, khởi đầu là hằng, được đọc ghi nhiều nhất (cách của Lehmann 2020).
  const NH = r.soNhapHam, lanG = new Map(), m = May(b), dung = r.toanCuc.map(g => g.t === 127 && g.doi && (g.dau === null || g.dau >= 1024));
  doc(b, { lenh(o, at, mm) { if (o.code === 0x23 || o.code === 0x24) lanG.set(mm.a, (lanG.get(mm.a) || 0) + 1); } });
  let SP = -1; for (const [g, n] of lanG) if (dung[g] && (SP < 0 || n > lanG.get(SP))) SP = g;

  // Bộ nhớ: mỗi vùng có ô 4 byte biết chỗ, và đoạn [từ, đến). Vùng "?" gom mọi lần ghi qua con trỏ không rõ.
  // Memory: per region, exact 4-byte cells plus ranges. "?" collects every store through an unknown pointer.
  const vung = new Map(), nho = new Map(), moc = new Map();                                  // moc: các địa chỉ gốc của mảng / array bases
  let mocMoi = false;                                                                       // mốc tăng dần, tìm nhị phân / sorted, binary search
  const cho1 = (v, k) => { let l = 0, h = v.length; while (l < h) { const g = (l + h) >> 1; if (v[g] < k) l = g + 1; else h = g; } return l; };
  const themMoc = a => { for (const { v, k, x } of a.o) if (!x && (v !== "C" || k >= 1024)) { let s = moc.get(v); if (!s) moc.set(v, s = []); const i = cho1(s, k); if (s[i] !== k) { s.splice(i, 0, k); mocMoi = true; } } };
  const mang = (v, k) => { const s = moc.get(v), i = s ? cho1(s, k + 1) : 0; return s ? [i ? s[i - 1] : -Infinity, s[i] ?? Infinity] : [-Infinity, Infinity]; };
  // Gốc của các mảng tĩnh được đọc ghi có chỉ số, cách nhau từ 64 byte. Trong đó thì dấu chắc, quá đó thành yếu.
  // Bases of indexed static arrays, 64+ bytes apart: labels are strong inside, weak beyond.
  const goc1 = [], thayGoc = (a, lech, ca) => { for (const t of a.o) if (t.v === "C" && (t.x || ca) && t.k + lech >= 1024) { const k = t.k + lech, i = cho1(goc1, k); if (goc1[i] !== k) { goc1.splice(i, 0, k); mocMoi = true; } } };
  const hep = (v, k, [tu, den]) => {
    if (v !== "C") return [tu, den]; let i = cho1(goc1, k + 1), j = i; if (i && goc1[i - 1] <= k) { i--; while (i && goc1[i] - goc1[i - 1] < 64) i--; if (goc1[i] > tu) tu = goc1[i]; }
    while (j < goc1.length && goc1[j] - (j ? Math.max(goc1[j - 1], k) : k) < 64) j++; return [tu, j < goc1.length && goc1[j] < den ? goc1[j] : den];
  };
  // Hai nhánh gặp nhau. Hai độ lệch khác nhau trong cùng một mảng là một con trỏ đang chạy: giữ gốc cũ. / Join; two offsets in one array are a moving pointer.
  function gop(a, b) {
    if (a === b || !b) return a; if (!a) return b;
    let o = a.o; for (const t of a.o.length ? b.o : RONG) { if (o.some(q => giongT(q, t))) continue;
      const i = o.findIndex(q => q.v === t.v && (q.k === t.k || mang(q.v, q.k)[0] === mang(t.v, t.k)[0])); if (i >= 0) { if (!o[i].x) { o = o.slice(); o[i] = { ...o[i], x: true }; } } else { o = [...o, t]; } }
    if (!a.o.length && b.o.length) o = b.o; if (o.length > TRAN.vung) o = RONG;
    const p = a.p && b.p && a.p.length === b.p.length ? a.p.map((q, i) => gop(q, b.p[i])) : undefined, n = { m: a.m | b.m, w: a.w | b.w, o, p };
    return giong(n, a) ? a : n;
  }
  const lay = o => { let v = vung.get(o); if (!v) vung.set(o, v = { o: new Map(), d: [], doc: new Set() }); return v; };
  const viec = [], trong = new Set(), xep = c => { if (!trong.has(c)) { trong.add(c); viec.push(c); } };
  let nay = null, blob = 0, tong = 0, tranNC = TRAN.nguCanh;
  const tieu = n => { if ((tong += n) > TRAN.lenh) throw new Day(); }, daGhi = v => { for (const c of v.doc) xep(c); };
  function ghiVung(o, tu, den, v) {
    if (!(v.m | v.w) && !v.o.length) return;
    const g = lay(o);
    if (g.o.size > 200000) throw new Day();
    if (den - tu <= 16) { for (let i = tu >> 2; i <= (den - 1) >> 2; i++) { const c = g.o.get(i), n = c ? gop(c, v) : v; if (!c || !giong(n, c)) { g.o.set(i, n); daGhi(g); } } return; }
    tieu(g.d.length); const c = g.d.find(d => d.tu === tu && d.den === den);
    if (!c) { g.d.push({ tu, den, v }); daGhi(g); } else { const n = gop(c.v, v); if (!giong(n, c.v)) { c.v = n; daGhi(g); } }
  }
  function docVung(o, tu, den) {
    const g = lay(o); g.doc.add(nay); let v = null; tieu(2 * g.d.length + (den - tu > 16 ? 4 * g.o.size : 0));
    if (den - tu <= 16) for (let i = tu >> 2; i <= (den - 1) >> 2; i++) { const c = g.o.get(i); if (c) v = gop(c, v); }
    else for (const [i, c] of g.o) if (i * 4 + 3 >= tu && i * 4 < den) v = gop(c, v);
    for (const d of g.d) if (d.tu < den && d.den > tu) v = gop(d.v, v);
    return v;
  }
  // Khoảng mà một chỗ trỏ có thể chạm tới: đúng ô nếu biết độ lệch, cả mảng nếu không. / Exact cell, or the whole array when indexed.
  const khoang = (t, lech, dai) => { const k = t.k + lech; return t.x ? hep(t.v, k, mang(t.v, k)) : [k, dai === null ? hep(t.v, k, mang(t.v, k))[1] : k + dai]; };
  const chinh = (a, lech) => !a.o.some(laTro) && !laSo(a) ? lech >= 1024 ? { ...a, o: [{ v: "C", k: 0, x: true }] } : dau(a.m, a.w) : a;   // chỉ số + độ lệch cố định / index plus a fixed offset
  function ghi(a, lech, dai, v) {
    if (v.p && laMot(a) && v.p.length * 4 === dai) return v.p.forEach((q, i) => ghi(a, lech + 4 * i, 4, q));
    a = chinh(a, lech); thayGoc(a, lech); const tat = v.m | v.w;
    if (!a.o.length) { if (tat & ~blob) { blob |= tat; daGhi(lay("?")); } if (v.o.length) ghiVung("?", -Infinity, Infinity, { ...v, m: 0, w: 0 }); return; }
    for (const t of a.o) { ghiVung(t.v, ...khoang(t, lech, dai), v); if ((t.x || dai === null) && tat) ghiVung(t.v, -Infinity, Infinity, dau(0, tat)); }   // mốc mảng chỉ là đoán: ngoài mảng thì ghi dấu yếu / array bounds are guesses: weak outside
  }
  const laMot = a => a.o.length === 1 && !a.o[0].x;
  function docNho(a, lech, dai) {
    if (laMot(a) && dai >= 8 && dai <= 64 && dai % 4 === 0) return manh(Array.from({ length: dai / 4 }, (_, i) => docNho(a, lech + 4 * i, 4)));
    a = chinh(a, lech); thayGoc(a, lech); if (!a.o.length) { lay("?").doc.add(nay); return dau(0, blob); }
    let v = null;
    for (const t of a.o) { const [tu, den] = khoang(t, lech, dai); v = gop(docVung(t.v, tu, den) || v, v); if (t.x || dai === null || dai > 16) { const n = docVung(t.v, -Infinity, Infinity); if (n && n.m | n.w) v = gop(v || KHONG, dau(0, n.m | n.w)); } }
    if (laSo(a)) { const k = duLieu(k1(a) + lech); if (k !== null) v = gop(so(k), v); }
    return v || KHONG;
  }
  const doan = r.duLieu.filter(d => d.dau !== null && d.dau !== undefined).map(d => ({ k: d.dau, tu: d.tu, n: d.den - d.tu })).sort((x, y) => x.k - y.k);
  function duLieu(k) { let l = 0, h = doan.length - 1; while (l < h) { const g = (l + h + 1) >> 1; if (doan[g].k <= k) l = g; else h = g - 1; } const d = doan[l]; return d && k >= d.k && k + 4 <= d.k + d.n ? b.readInt32LE(d.tu + k - d.k) : null; }

  // Mỗi chỗ gọi nơi lấy vào có một dấu riêng, tới 30 chỗ; từ đó dùng chung dấu cuối. / One label per source call site, up to 30.
  const dauO = new Map(), tenDau = []; const layDau = (at, loai, ham) => { if (!dauO.has(at)) { const i = Math.min(tenDau.length, 30); dauO.set(at, 1 << i); if (i < 30) tenDau.push({ at, loai, ham }); else tenDau[30] = { at, loai: "nhiều nơi", ham }; } return dauO.get(at); };
  const toi = new Map();                                                                    // chỗ gửi ra -> dấu / sink -> labels
  function goiNgoai(i, d, at) {
    d = d.concat(Array(8).fill(KHONG));                                                     // tệp phá có thể khai fd_read thiếu tham số / a hostile file may under-declare parameters
    const v = vai[i], x = nhapH[i], ra = r.kieu[r.kieuHam[i]].ra.length;
    const iov = f => { const p = d[v.iov], n = laSo(d[v.n]) ? Math.min(k1(d[v.n]), 16) : laMot(p) ? 2 : 1; for (let j = 0; j < Math.max(n, 1); j++) { const q = docNho(p, 8 * j, 4); thayGoc(q, 0, true); f(q, docNho(p, 8 * j + 4, 4)); } };
    let gui = 0, guiY = 0; const an = q => { gui |= q.m; guiY |= q.w; };
    const l = v.vao ? layDau(at, v.vao, nay.f) : 0;
    if (!v.la) {
      if (v.vao && v.iov) iov((p, n) => ghi(p, 0, laSo(n) && k1(n) > 0 ? k1(n) : null, dau(l)));
      if (v.vao && v.dem !== undefined) { ghi(d[v.dem], 0, null, dau(l)); if (v.tro !== undefined) ghi(d[v.tro], 0, null, { ...d[v.dem], m: l }); }
      if (v.ra) iov((p, n) => { an(docNho(p, 0, laSo(n) && k1(n) > 0 ? k1(n) : null)); });
    } else {                                                                                // hàm lạ: đọc hết những gì được trỏ tới, trả ra và ghi lại / unknown import: reads all it is given
      let tat = 0, tatY = 0; for (const q of d) { const n = q.o.some(laTro) ? docNho(q, 0, null) : KHONG; tat |= q.m | n.m; tatY |= q.w | n.w; }
      if (v.ra) { gui = tat; guiY = tatY; }
      if (l || tat | tatY) for (const q of d) if (q.o.some(t => t.v !== "C") && !v.ra) ghi(q, 0, null, dau(tat | l, tatY));
      if (ra) { nay.ra0 = dau(tat | l, tatY); }
    }
    if (v.ra) { const loai = x.ten === "fd_write" && laSo(d[0]) && (k1(d[0]) === 1 || k1(d[0]) === 2) ? "màn hình" : v.ra, c = toi.get(at) || { at, ham: nay.f, ten: x.ten, loai, m: 0, w: 0, nc: [] }; for (let i = 0; i < 31; i++) if (gui & ~c.m & 1 << i || guiY & ~c.w & ~c.m & 1 << i) c.nc[i] = nay; c.m |= gui; c.w |= guiY; toi.set(at, c); }
    const kqv = v.la && ra ? nay.ra0 : KHONG; return Array(ra).fill(kqv);
  }
  const nhapH = r.nhap.filter(x => x.loai === 0);

  // Ngữ cảnh: một hàm với một bộ đối số. Quá TRAN.nguCanh bộ thì gộp chung. / A context is a function plus an argument tuple.
  const nc = new Map(), khoaV = v => `${v.m},${v.w},${v.o.map(t => t.v + (t.x ? "~" : "+") + t.k).join()}${v.p ? `[${v.p.map(khoaV).join()}]` : ""}`;
  function moNC(f, d, cha, at) {
    let ds = nc.get(f); if (!ds) nc.set(f, ds = new Map());
    let key = d.map(khoaV).join("|"); tieu(20);
    if (!ds.has(key) && ds.size >= tranNC) { key = "chung"; const c = ds.get(key); if (c) { let doi = false; d.forEach((v, i) => { const n = gop(c.d[i], v); if (!giong(n, c.d[i])) { c.d[i] = n; doi = true; } }); if (doi) xep(c); return c; } }
    let c = ds.get(key); if (!c) { ds.set(key, c = { f, d: d.slice(), ra: null, goi: new Set(), id: `F${f}.${ds.size}`, cha, tai: at, dauVong: new Map() }); xep(c); } return c;
  }
  const goiHam = (f, d, at) => { d.forEach(themMoc); if (f < NH) return goiNgoai(f, d, at); if (f - NH >= r.viTri.length) return [];
    const k = r.kieu[r.kieuHam[f]]; if (!k) throw new Hong(at, "thiếu kiểu"); const c = moNC(f, d, nay, at); c.goi.add(nay);
    const t = r.tenHam.get(f); if (t && CAP_PHAT.test(t) && k.ra.length === 1) return [{ m: 0, w: 0, o: [{ v: `H${at}`, k: 0, x: false }] }];   // vùng cấp phát riêng cho từng chỗ gọi / one heap region per call site
    return c.ra || k.ra.map(() => KHONG); };
  const theoKieu = new Map(); for (const p of r.phanTu) for (const f of p.ham) if (f !== null && f < r.kieuHam.length) { const k = khoaK(r.kieuHam[f]); let s = theoKieu.get(k); if (!s) theoKieu.set(k, s = new Set()); s.add(f); }
  function khoaK(i) { const k = r.kieu[i]; return k ? k.vao.join() + ">" + k.ra.join() : "?"; }
  const bang = new Map(); for (const p of r.phanTu) if (p.dau !== null && p.bang === 0) p.ham.forEach((f, i) => bang.set(p.dau + i, f));

  function chayHam(c) {                                                                     // một lượt qua thân hàm; trả true nếu đầu vòng lặp còn đổi / one pass; true if a loop head changed
    const [s, e] = r.viTri[c.f - NH], kh = r.kieu[r.kieuHam[c.f]]; m.p = s; m.het = e;
    const loc = c.d.slice(); for (let n = m.u32(); n--;) { const k = m.u32(); m.kieu(); if (loc.length + k > 50000) m.hong("quá nhiều biến"); for (let i = 0; i < k; i++) loc.push(so(0)); }
    let L = loc, st = [], song = true, doi = false;
    const khung = [{ loai: "ham", cao: 0, vao: 0, ra: kh.ra.length, L: null, v: null, song: true }];
    const pop = () => { const g = khung[khung.length - 1]; return st.length > g.cao ? st.pop() : KHONG; }, popN = n => { const v = Array(n); while (n--) v[n] = pop(); return v; };
    const gopL = (A, B) => A ? A.map((v, i) => gop(v, B[i])) : B.slice();
    const nhay = d => { if (!song) return; const g = khung[khung.length - 1 - d]; if (!g) m.hong("nhảy ra ngoài"); tieu(L.length);
      if (g.loai === "loop") { const v = g.vao ? st.slice(-g.vao) : [], cu = c.dauVong.get(g.at); const nL = gopL(cu.L, L), nv = cu.v.map((q, i) => gop(q, v[i])); if (nL.some((q, i) => !giong(q, cu.L[i])) || nv.some((q, i) => !giong(q, cu.v[i]))) { cu.L = nL; cu.v = nv; doi = true; } return; }
      g.L = gopL(g.L, L); const v = g.ra ? st.slice(-g.ra) : []; while (v.length < g.ra) v.unshift(KHONG); g.v = g.v ? g.v.map((q, i) => gop(q, v[i])) : v; };
    const chet = () => { song = false; st.length = khung[khung.length - 1].cao; };
    while (khung.length) {
      const at = m.p, o = lenh(m), k = o.code; tieu(1);
      if (k === 2 || k === 3 || k === 4) {
        if (k === 4) pop(); const t = m.a >= 0 ? r.kieu[m.a] : null, vao = t ? t.vao.length : 0, ra = t ? t.ra.length : m.a === -64 ? 0 : 1;
        const g = { loai: o.ref, at, cao: Math.max(st.length - vao, khung[khung.length - 1].cao), vao, ra, L: null, v: null, song, L0: k === 4 ? L.slice() : null, v0: vao ? st.slice(-vao) : [] };
        if (k === 3) { let cu = c.dauVong.get(at); const v = vao ? st.slice(-vao) : []; if (!cu) c.dauVong.set(at, cu = { L: L.slice(), v }); else if (song) { cu.L = gopL(cu.L, L); cu.v = cu.v.map((q, i) => gop(q, v[i])); } L = cu.L.slice(); if (vao) st.splice(-vao, vao, ...cu.v); }
        tieu(L.length); khung.push(g); continue;
      }
      if (k === 5) { const g = khung[khung.length - 1]; if (!g.L0) m.hong("else không có if"); nhay(0); L = g.L0; st.length = g.cao; st.push(...g.v0); song = g.song; g.L0 = null; continue; }
      if (k === 11) {
        const g = khung[khung.length - 1]; if (g.loai === "loop") { const v = song ? popN(g.ra) : Array(g.ra).fill(KHONG); st.length = g.cao; st.push(...v); khung.pop(); song = song && g.song; continue; }
        nhay(0); if (g.L0 && g.song) { L = g.L0; st.length = g.cao; st.push(...g.v0); song = true; nhay(0); }
        khung.pop(); if (g.loai === "ham") { if (g.v) { const n = c.ra ? c.ra.map((q, i) => gop(q, g.v[i])) : g.v; if (!c.ra || n.some((q, i) => !giong(q, c.ra[i]))) { c.ra = n; for (const p of c.goi) xep(p); } } break; }
        st.length = g.cao; if (g.L) { L = g.L; song = true; st.push(...g.v); } else { song = false; st.push(...Array(g.ra).fill(KHONG)); } continue;
      }
      if (!song) { st.length = khung[khung.length - 1].cao; continue; }
      switch (k) {
        case 0: chet(); break; case 1: break;
        case 12: nhay(m.a); chet(); break; case 13: pop(); nhay(m.a); break;
        case 14: pop(); for (const d of new Set(m.nhan)) nhay(d); chet(); break;
        case 15: nhay(khung.length - 1); chet(); break;
        case 16: { const f = m.a, t = r.kieu[r.kieuHam[f]]; if (!t) m.hong("gọi hàm không có"); st.push(...goiHam(f, popN(t.vao.length), at)); break; }
        case 17: { const t = r.kieu[m.a]; if (!t) m.hong("kiểu không có"); const q = pop(), d = popN(t.vao.length); const f = laSo(q) ? bang.get(k1(q)) : undefined;
          if (f !== undefined && khoaK(r.kieuHam[f]) === khoaK(m.a)) { st.push(...goiHam(f, d, at)); break; }
          const ds = theoKieu.get(khoaK(m.a)) || RONG; if (ds.size > 12) kq.boDo++; let ra = null; for (const g of ds.size > 12 ? [] : ds) { const v = goiHam(g, d.map(yeu), at).map(yeu); ra = ra ? ra.map((x, i) => gop(x, v[i])) : v; }
          const tat = d.reduce((x, y) => x | y.m | y.w, 0); st.push(...(ra || t.ra.map(() => dau(0, tat)))); break; }
        case 26: pop(); break; case 27: case 28: { pop(); const y = pop(), x = pop(); st.push(gop(x, y)); break; }
        case 32: st.push(L[m.a] || KHONG); break; case 33: L[m.a] = pop(); break; case 34: L[m.a] = st[st.length - 1] || KHONG; break;
        case 35: if (m.a === SP) st.push(c.sp || { m: 0, w: 0, o: [{ v: c.id, k: 0, x: false }] }); else { const g = lay("G" + m.a); g.doc.add(c); const d0 = r.toanCuc[m.a]; st.push(gop(g.v || (d0 && d0.dau !== null && !d0.doi ? so(d0.dau) : KHONG), null)); } break;
        case 36: { const v = pop(); if (m.a === SP) break; const g = lay("G" + m.a), n = g.v ? gop(g.v, v) : v; if (!g.v || !giong(n, g.v)) { g.v = n; daGhi(g); } break; }
        case 65: st.push(so(m.a)); break; case 66: { const v = BigInt(m.a); st.push(manh([so(Number(BigInt.asIntN(32, v))), so(Number(BigInt.asIntN(32, v >> 32n)))])); break; } case 106: { const y = pop(), x = pop(); st.push(cong(x, y)); break; } case 107: { const y = pop(), x = pop(); st.push(cong(x, y, -1)); break; }
        case 113: { const y = pop(), x = pop(), p = laSo(y) ? x : laSo(x) ? y : KHONG, q = p.o.filter(t => t.v !== "C"); st.push({ m: x.m | y.m, w: x.w | y.w, o: moiT(q, t => ({ ...t, x: true })) }); break; }
        case 114: { const y = pop(), x = pop(), [p, c] = laSo(y) ? [x, y] : [y, x]; st.push(laSo(c) && p.o.some(t => t.v !== "C") && k1(c) >= 0 && k1(c) < 4096 ? cong(p, c) : dau(x.m | y.m, x.w | y.w)); break; }   // địa chỉ căn lề | lệch = cộng / aligned base | offset
        case 0xD0: case 0xD2: st.push(KHONG); break; case 0xD1: { const x = pop(); st.push(dau(x.m, x.w)); break; }
        case 0x25: { const x = pop(); st.push(dau(x.m, x.w)); break; } case 0x26: pop(); pop(); break;
        default: {
          const im = o.imm;
          if (!o.at) m.hong("lệnh sau 2.0");
          if (im === "mem" || im === "ml") { const lech = m.a2 || 0;
            if (!o.push.length) { const v = pop(), a = pop(); ghi(a, lech, o.bytes, o.ref === "i32.store" || v.p && o.bytes === v.p.length * 4 ? v : dau(v.m, v.w)); }
            else { const cu = im === "ml" ? pop() : KHONG, a = pop(), v = docNho(a, lech, o.bytes); st.push(o.ref === "i32.load" || v.p && o.push[0] !== "i32" ? (a.m | a.w ? { ...v, m: v.m | a.m, w: v.w | a.w } : v) : dau(v.m | a.m | cu.m, v.w | a.w | cu.w)); } break; }
          if (o.ref === "memory.copy") { const n = pop(), s = pop(), d = pop(), dai = laSo(n) && k1(n) > 0 ? k1(n) : null; const v = docNho(s, 0, dai); themMoc(s); themMoc(d); ghi(d, 0, dai, dai === 4 || v.p ? v : { ...v, o: moiT(v.o, t => ({ ...t, x: true })) }); break; }
          if (o.ref === "memory.fill") { const n = pop(), v = pop(), d = pop(); ghi(d, 0, laSo(n) && k1(n) > 0 ? k1(n) : null, dau(v.m, v.w)); break; }
          const vao = o.pop ? o.pop.length : { "table.grow": 2, "table.fill": 3 }[o.ref] || 0, ra = o.push ? o.push.length : o.ref === "table.grow" || o.ref === "table.size" ? 1 : 0;
          let a = 0, w = 0; for (let i = 0; i < vao; i++) { const x = pop(); a |= x.m; w |= x.w; } for (let i = 0; i < ra; i++) st.push(dau(a, w));
        }
      }
    }
    return doi;
  }
  const hongHam = new Set();
  function vongChinh() {
    while (viec.length) {
      const c = viec.pop(); trong.delete(c); if (hongHam.has(c.f)) continue; nay = c;
      try { for (let i = 0; chayHam(c); i++) if (i > TRAN.lap) { for (const v of c.dauVong.values()) v.L = v.L.map(q => ({ ...q, o: RONG, p: undefined })); chayHam(c); break; } }
      catch (e) { if (e instanceof Day) { kq.het = false; return; } if (!(e instanceof Hong)) throw e; hongHam.add(c.f); }
    }
  }
  // Chỉ xét hàm có đường gọi tới nơi lấy vào hay nơi gửi ra, cùng những hàm chúng gọi. / Only functions that can reach a source or a sink, and their callees.
  const cha = new Map(), them = (tu, den) => { let s = cha.get(den); if (!s) cha.set(den, s = new Set()); s.add(tu); };
  { let F = 0; doc(b, { ham(i) { F = i; }, lenh(o, at, mm) { if (o.code === 16) them(F, mm.a); else if (o.code === 17) them(F, "k" + khoaK(mm.a)); } }); }
  const lien = new Set(), cho = []; vai.forEach((v, i) => { if (v.vao || v.ra) cho.push(i); });
  while (cho.length) { const f = cho.pop(); for (const g of cha.get(f) || []) if (!lien.has(g)) { lien.add(g); cho.push(g); }
    if (f < r.kieuHam.length) { const k = khoaK(r.kieuHam[f]), s = theoKieu.get(k); if (s && s.has(f) && s.size <= 12) for (const g of cha.get("k" + k) || []) if (!lien.has(g)) { lien.add(g); cho.push(g); } } }
  kq.lien = lien.size;
  const goc = new Set(r.xuat.filter(x => x.loai === 0).map(x => x.i)); if (r.khoiDong) goc.add(r.khoiDong.i); for (const p of r.phanTu) for (const f of p.ham) if (f !== null) goc.add(f);
  const batDau = () => { for (const f of goc) if (lien.has(f) && f >= NH && f - NH < r.viTri.length && r.kieu[r.kieuHam[f]]) moNC(f, r.kieu[r.kieuHam[f]].vao.map(() => KHONG), null, null); };
  // Hết ngân sách với 24 ngữ cảnh mỗi hàm thì làm lại với 1, thô hơn. / Out of budget: retry with one context per function.
  for (let i = 0; i < 3; i++) { mocMoi = false; vung.clear(); nc.clear(); viec.length = 0; trong.clear(); toi.clear(); blob = 0; if (!i) tong = 0; kq.boDo = 0; kq.het = true; batDau(); vongChinh(); if (!kq.het && tranNC > 1) { tranNC = 1; i = -1; continue; } if (!mocMoi || !kq.het) break; }
  kq.tho = tranNC === 1;

  const chuoi = c => { const l = []; for (let i = 0; c && i < 12; c = c.cha, i++) l.unshift(c.f); return l; };
  for (const t of toi.values()) for (let i = 0; i < tenDau.length; i++) { const bit = 1 << i, chac = !!(t.m & bit); if (chac || t.w & bit) kq.dong.push({ tu: tenDau[i].loai, tuAt: tenDau[i].at, tuHam: tenDau[i].ham, toi: t.loai, toiAt: t.at, toiHam: t.ham, ten: t.ten, chac, duong: chuoi(t.nc[i]) }); }
  kq.dong.sort((x, y) => y.chac - x.chac || x.toiAt - y.toiAt || x.tuAt - y.tuAt); kq.khongTheo = hongHam.size;
  return kq;
}

module.exports = { theo, vaiTro };
if (require.main === module) { const { nap } = require("./soi.js"), b = nap(process.argv[2]), t = Date.now(), k = theo(b); console.log(JSON.stringify(k, null, 1), Date.now() - t + " ms"); }
