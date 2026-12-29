#!/usr/bin/env node
// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Đọc ngược một hàm trong tệp .wasm lạ ra dạng gần mã người viết: biểu thức, if, while, switch, chữ trong dữ liệu. Không chạy tệp.
// Turns a function of an unknown .wasm into something close to source: expressions, if, while, switch, strings. The file is never run.
//
//   node soi-tep/doc-nguoc.js tep.wasm           danh sách hàm / list functions
//   node soi-tep/doc-nguoc.js tep.wasm 12        đọc hàm 12 / read function 12
//   node soi-tep/doc-nguoc.js tep.wasm --het     mọi hàm / every function
//
// Tên biến, kiểu gốc, chú thích đã mất từ lúc dịch, không ai lấy lại được: a, b là tham số, v5 là biến, t1 là chỗ tạm.
// Original names and types were lost at compile time: a, b are parameters, v5 a local, t1 a temporary.
"use strict";
const { doc, lenh, May, Hong } = require("./doc.js");
const TRAN = { sau: 600, bt: 40, viec: 3e6 };                                   // tầng lồng, độ sâu biểu thức, số việc / nesting, expression depth, work

const LOAI = { [-1]: "i32", [-2]: "i64", [-3]: "f32", [-4]: "f64", [-5]: "v128", 0x7F: "i32", 0x7E: "i64", 0x7D: "f32", 0x7C: "f64", 0x7B: "v128", [-16]: "funcref", [-17]: "externref", 0x70: "funcref", 0x6F: "externref" };
const loai = t => LOAI[t] || "?";
const NGUOC = { eq: "ne", ne: "eq", lt_s: "ge_s", ge_s: "lt_s", gt_s: "le_s", le_s: "gt_s", lt_u: "ge_u", ge_u: "lt_u", gt_u: "le_u", le_u: "gt_u" };
const phu = e => { if (e.k === "va" || e.k === "hoac") return { ...e, k: e.k === "va" ? "hoac" : "va", a: e.a.map(phu) }; const m = /^(i32|i64|f32|f64)\.(\w+)$/.exec(e.o || ""); if (e.o === "i32.eqz") return dk(e.a[0]); if (m && NGUOC[m[2]] && (m[1][0] === "i" || /^(eq|ne)$/.test(m[2]))) return { ...e, o: m[1] + "." + NGUOC[m[2]] }; if (e.o === "i64.eqz") return { ...e, o: "i64.nez" }; return { ...e, k: "op", o: "i32.eqz", a: [e] }; };
const dk = e => e.o === "i32.eqz" && e.a[0].o ? phu(e.a[0]) : e;                 // trong điều kiện, !!x là x / inside a condition

// Dựng cây câu lệnh. Biểu thức được gộp lại, nhưng không bao giờ đổi thứ tự hai việc có đụng nhau (gọi hàm, đọc ghi bộ nhớ, biến).
// Builds the statement tree. Expressions are folded, but two things that touch each other are never reordered.
// Lệnh nguyên tử (luồng) có khuôn đều nên suy được từ số lệnh. / Atomics follow a regular grid.
function nguyenTu(n) {
  const K = [["i32", 4], ["i64", 8], ["i32", 1], ["i32", 2], ["i64", 1], ["i64", 2], ["i64", 4]];
  if (n === 0) return { ref: "atomic.notify", pop: ["i32", "i32"], push: ["i32"], bytes: 4 }; if (n < 3) return { ref: "atomic.wait", pop: ["i32", n === 1 ? "i32" : "i64", "i64"], push: ["i32"], bytes: 4 * n };
  const [t, by] = K[n < 0x17 ? n - 16 : (n - 0x17) % 7], v = n < 0x17 ? "load" : n < 0x1E ? "store" : ["add", "sub", "and", "or", "xor", "xchg", "cmpxchg"][Math.floor((n - 0x1E) / 7)];
  return { ref: `atomic.${v}${by * 8}`, pop: v === "load" ? ["i32"] : v === "cmpxchg" ? ["i32", t, t] : ["i32", t], push: v === "store" ? [] : [t], bytes: by };
}

function cay(b, r, f) {
  const [dau, het] = r.viTri[f - r.soNhapHam] || [], kh = r.kieu[r.kieuHam[f]]; if (!kh || het === undefined) throw new Hong(0, `không có thân hàm ${f}`);
  const m = May(b); m.p = dau; m.het = het; const bien = kh.vao.map(loai);
  for (let n = m.u32(); n--;) { const k = m.u32(), t = loai(m.kieu()); if (bien.length + k > 50000) m.hong("quá nhiều biến"); for (let i = 0; i < k; i++) bien.push(t); }
  let viec = 0, soT = 0, soB = 0; const ton = n => { if ((viec += n) > TRAN.viec) throw new Hong(m.p, "hàm quá rối, dừng cho khỏi treo"); };
  const nho = [], so = [];                                                      // so[id]: còn bao nhiêu chỗ nhảy tới / jumps left to that label
  const T = () => ({ k: "T", i: soT++, a: [], s: 0 }), tam = t => ({ k: "T", i: t.i, a: [], s: 0 });
  const nut = (k, a, x) => { const n = { k, a, s: 0, ...x }; for (const c of a) { if (c.s >= n.s) n.s = c.s + 1; if (c.h) n.h = true; if (c.n) n.n = true; if (c.g) n.g = true; if (c.y) n.y = true; if (c.L) n.L = n.L ? n.L.concat(c.L) : c.L; } return n; };
  const st = [], khung = []; let S = [];
  // h: có gọi hàm; n: đọc bộ nhớ; g: đọc biến toàn cục; y: có thể bẫy (chia, đổi số thực); gl, gn, gg: ghi. / call, memory read, global read, may trap, writes
  const nua = (p, x) => p.y && (x.h || x.gn || x.gg || x.het) || p.h && (x.h || x.n || x.g || x.y || x.gn || x.gg || x.het) || p.n && (x.h || x.gn) || p.g && (x.h || x.gg) || p.L && x.gl !== undefined && p.L.includes(x.gl);
  function xa(x) {                                                              // đưa ra chỗ tạm những gì không được dời qua việc x / spill what cannot move past x
    const acc = { ...x }, d = []; for (let i = st.length - 1; i >= 0; i--) { const p = st[i]; ton(1); if (p.k === "T" || p.k === "so") continue; if (acc.tat || nua(p, acc)) { d.push(i); acc.h ||= p.h; acc.n ||= p.n; acc.g ||= p.g; acc.y ||= p.y; } }
    for (const i of d.reverse()) { const t = T(); S.push({ k: "set", t, e: st[i] }); st[i] = tam(t); }
  }
  const day = n => { st.push(n); if (n.s > TRAN.bt) xa({ tat: true }); }, cao = () => khung.length ? khung[khung.length - 1].cao : 0;
  const pop = () => st.length > cao() ? st.pop() : m.hong("ngăn xếp thiếu giá trị"), popN = n => { const v = Array(n); while (n--) v[n] = pop(); return v; };
  const cau = (s, x, e = []) => { const y = { ...x }; for (const q of [].concat(e)) { y.h ||= q.h; y.n ||= q.n; y.g ||= q.g; y.y ||= q.y; } xa(y); S.push(s); };
  const gan = (ts, vs) => vs.forEach((v, i) => cau({ k: "set", t: ts[i], e: v }, {}, v));   // giá trị sau chỉ có thể đọc chỗ tạm có số lớn hơn, nên gán lần lượt là đủ / later values only read higher temporaries
  // Nhảy tới tầng d. Hàm là tầng ngoài cùng: nhảy tới đó là return. / Branch to depth d; the outermost level is a return.
  const dich = d => khung[khung.length - 1 - d] || m.hong("nhảy ra ngoài");
  const nhay = (g, vs) => { if (g.k === "ham") return cau({ k: "ret", a: vs }, { het: true }, vs); gan(g.k === "loop" ? g.tv : g.tr, vs); xa({ het: true }); so[g.id]++; S.push({ k: "br", id: g.id, lap: g.k === "loop" }); };
  const soGia = g => g.k === "loop" ? g.vao : g.ra;
  const mo = (k, id, vao, ra, x) => { const g = { k, id, vao, ra, cha: S, cao: 0, ...x }; khung.push(g); if (khung.length > TRAN.sau) m.hong(`lồng quá ${TRAN.sau} tầng`); return g; };
  mo("ham", -1, 0, kh.ra.length, {}); let chet = 0, song = true;
  const chetDi = () => { song = false; chet = 0; st.length = cao(); };
  while (khung.length) {
    const at = m.p, o0 = lenh(m), o = o0.code === 0xFE && o0.sub !== 3 && o0.sub < 0x4F && (o0.sub < 3 || o0.sub > 15) ? { ...o0, ...nguyenTu(o0.sub), nt: true } : o0, c = o.code; ton(1); if (c === 0xFE && !o.nt) continue;
    if (!song) { if (c === 2 || c === 3 || c === 4) { chet++; continue; } if (chet) { if (c === 11) chet--; continue; } if (c !== 5 && c !== 11) continue; }
    if (c === 2 || c === 3 || c === 4) {
      const t = m.a >= 0 ? r.kieu[m.a] || m.hong("kiểu không có") : null, vao = t ? t.vao.length : 0, ra = t ? t.ra.length : m.a === -64 ? 0 : 1; let e = c === 4 ? pop() : null;
      const vs = popN(vao); if (e && vs.some(v => v.h || v.y)) { st.push(...vs, e); xa({ tat: true }); e = st.pop(); vs.splice(0, vao, ...st.splice(-vao, vao)); }
      const id = so.push(0) - 1, tr = Array.from({ length: ra }, T), tv = Array.from({ length: vao }, T); if (e && vs.length) { const q = T(); cau({ k: "set", t: q, e }, {}, e); e = tam(q); }
      if (vao) gan(tv, vs); xa({ tat: true, ...(e ? { h: e.h, n: e.n, g: e.g, y: e.y } : {}) });
      const g = mo(o.ref, id, vao, ra, { tr, tv, e, songT: song }); g.cao = st.length; st.push(...tv.map(tam)); S = []; continue;
    }
    if (c === 5) { const g = khung[khung.length - 1]; if (g.k !== "if" || g.A) m.hong("else không có if"); if (song) { gan(g.tr, popN(g.ra)); xa({ het: true }); } g.A = S; S = []; st.length = g.cao; st.push(...g.tv.map(tam)); song = true; continue; }
    if (c === 11) {
      const g = khung[khung.length - 1];
      if (g.k === "ham") { if (song) { const v = popN(g.ra); if (v.length || st.some(x => x.h || x.y)) cau({ k: "ret", a: v }, { het: true }, v); } khung.pop(); break; }
      if (song) { gan(g.tr, popN(g.ra)); xa({ het: true }); }
      let A = S, B = null; if (g.k === "if") { if (g.A) { B = S; A = g.A; } else if (g.ra !== g.vao) m.hong("if thiếu else"); else if (g.ra) B = g.tr.map((t, i) => ({ k: "set", t, e: tam(g.tv[i]) })); }
      khung.pop(); S = g.cha; st.length = g.cao; S.push(g.k === "if" ? { k: "block", id: g.id, S: [{ k: "if", c: dk(g.e), A, B: B || [] }] } : { k: g.k, id: g.id, S: A }); st.push(...g.tr.map(tam)); song = true; continue;
    }
    switch (c) {
      case 0: cau({ k: "bay" }, { het: true }); chetDi(); continue;
      case 1: continue;
      case 12: { const g = dich(m.a); nhay(g, popN(soGia(g))); chetDi(); continue; }
      case 13: { const g = dich(m.a), n = soGia(g); let e = pop(); if (n) { st.push(e); xa({ tat: true }); e = st.pop(); }
        const vs = n ? st.slice(-n) : [], cu = S; xa({ het: true, h: e.h, n: e.n, g: e.g, y: e.y }); S = []; const giu = st.slice(); nhay(g, vs); st.length = 0; st.push(...giu); const A = S; S = cu; S.push({ k: "if", c: dk(e), A, B: [] }); continue; }
      case 14: { const e = pop(), gs = m.nhan.map(dich), n = soGia(gs[0]); if (n) { const t = T(); cau({ k: "set", t, e }, {}, e); const vs = popN(n).map(v => { if (v.k === "so" || v.k === "T") return v; const q = T(); cau({ k: "set", t: q, e: v }, {}, v); return tam(q); }); 
          const ds = new Map(); gs.forEach((g, i) => { if (!ds.has(g)) ds.set(g, []); ds.get(g).push(i); }); const cu = S, ca = [], ids = gs.map(() => -1); for (const [g, is] of ds) { const id = so.push(0) - 1; S = []; nhay(g, vs); ca.push({ id, S }); is.forEach(i => { ids[i] = id; so[id]++; }); } S = cu; xa({ het: true }); S.push({ k: "sw", e: tam(t), ids, ca }); }
        else { const ham = gs.some(g => g.k === "ham"), id = ham ? so.push(0) - 1 : -1, ids = gs.map(g => { const i = g.k === "ham" ? id : g.id; so[i]++; return i; }), lap = new Set(gs.filter(g => g.k === "loop").map(g => g.id)); cau({ k: "sw", e, ids, ca: ham ? [{ id, S: [{ k: "ret", a: [] }] }] : [], lap }, { het: true }, e); } chetDi(); continue; }
      case 15: { const v = popN(kh.ra.length); cau({ k: "ret", a: v }, { het: true }, v); chetDi(); continue; }
      case 16: case 17: { const t = c === 16 ? r.kieu[r.kieuHam[m.a]] : r.kieu[m.a]; if (!t) m.hong("kiểu không có"); const q = c === 17 ? [pop()] : [], a = popN(t.vao.length).concat(q), i = m.a, e = nut(c === 16 ? "goi" : "goiB", a, { i, at, h: true, t: loai(t.ra[0]) });
        if (!t.ra.length) cau({ k: "e", e }, { h: true }, e); else if (t.ra.length === 1) day(e); else { const ts = t.ra.map(T); cau({ k: "nhieu", ts, e }, { h: true }, e); st.push(...ts.map(tam)); } continue; }
      case 26: { const e = pop(); if (e.h || e.y) cau({ k: "e", e }, {}, e); continue; }
      case 27: case 28: { let v = popN(3); if (v.some(x => x.h || x.y)) { st.push(...v); xa({ tat: true }); v = popN(3); } day(nut("chon", [v[2], v[0], v[1]], {})); continue; }
      case 32: if (m.a >= bien.length) m.hong("biến không có"); day({ k: "L", i: m.a, a: [], s: 0, L: [m.a], t: bien[m.a] }); continue;
      case 33: case 34: { const e = pop(), i = m.a; if (i >= bien.length) m.hong("biến không có"); if (!(e.k === "L" && e.i === i)) cau({ k: "set", t: { k: "L", i }, e }, { gl: i }, e); if (c === 34) day({ k: "L", i, a: [], s: 0, L: [i], t: bien[i] }); continue; }
      case 35: day({ k: "G", i: m.a, a: [], s: 0, g: true }); continue;
      case 36: { const e = pop(); cau({ k: "set", t: { k: "G", i: m.a }, e }, { gg: true }, e); continue; }
      case 65: case 66: day({ k: "so", t: c === 65 ? "i32" : "i64", v: m.a, a: [], s: 0 }); continue;
      case 67: day({ k: "so", t: "f32", v: b.readFloatLE(m.p - 4), a: [], s: 0 }); continue;
      case 68: day({ k: "so", t: "f64", v: b.readDoubleLE(m.p - 8), a: [], s: 0 }); continue;
    }
    if (!o.at && !o.nt) m.hong(`lệnh sau WebAssembly 2.0 (${o.ref})`);
    const pops = o.pop || { "table.grow": [0, 0], "table.fill": [0, 0, 0], "table.set": [0, 0], "table.get": [0], "ref.is_null": [0], "ref.null": [] }[o.ref], push = o.push || { "table.fill": [], "table.set": [] }[o.ref] || [0]; if (!pops) m.hong(`chưa đọc ngược được ${o.ref}`);
    const mem = o.imm === "mem" || o.imm === "ml", a = popN(pops.length), x = { o: o.ref, at, lech: mem ? m.a2 : undefined, by: mem ? o.bytes : undefined, t: push[0] };
    if (o.imm && !mem) x.im = o.imm === "v16" || o.imm === "shf" ? b.toString("hex", m.p - 16, m.p) : [m.a, m.a2].filter(q => q !== undefined);
    if (o.imm === "ml") x.im = [b[m.p - 1]];
    if (o.nt) { const e = nut("op", a, { ...x, im: [], h: true }); if (push.length) day(e); else cau({ k: "e", e }, {}, e); continue; }
    if (push.length) { if (/\.(div|rem)_|\.trunc_f/.test(o.ref) && !(a[1] && a[1].k === "so" && Number(a[1].v) && Number(a[1].v) !== -1)) x.y = true; const doiTt = /^(memory|table)\.grow$/.test(o.ref); day(nut(mem ? "nap" : "op", a, { ...x, ...(mem || /^(memory\.size|table\.(get|size))$/.test(o.ref) ? { n: true } : {}), ...(doiTt ? { h: true } : {}) })); }
    else cau({ k: mem ? "cat" : "lenh", a, ...x }, { gn: true }, a);
  }
  const than = gon(S, so, ton);
  return { f, vao: kh.vao.map(loai), ra: kh.ra.map(loai), bien, soT, than };
}

// Gọn cây: bỏ nhãn thừa, dựng lại else, while, do-while, switch. Mỗi phép đổi giữ nguyên nghĩa.
// Tidies the tree: drops needless labels, rebuilds else, while, do-while, switch. Every rewrite preserves meaning.
const cuoi = S => S[S.length - 1], dung = S => { const c = cuoi(S); return !!c && (c.k === "br" || c.k === "ret" || c.k === "bay" || c.k === "if" && dung(c.A) && dung(c.B) || c.k === "w" && !c.c && !c.ra || c.k === "sw" && !c.ca.length && !c.ra && !c.ids.includes(c.id)); };
function gon(S, so, ton) {
  const bo = S => { for (const s of S) { ton(1); if (s.k === "br" && !s.ra) so[s.id]--; else if (s.k === "if") { bo(s.A); bo(s.B); } else if (s.k === "sw") { for (const i of s.ids) if (i !== s.id) so[i]--; for (const c of s.ca) bo(c.S); } if (s.S) bo(s.S); } };
  const gonDs = (S, cha) => { const o = []; for (let i = 0; i < S.length; i++) { const doi = i + 1 < S.length && (cha !== undefined || dung(S)); let x = mot(S[i], doi);
    if (x.length === 1 && x[0].k === "block" && ngan(S[i + 1])) { thay(x[0].S, x[0].id, S[i + 1]); x = mot(x[0], doi); }
    o.push(...x);
    const k = cuoi(o); let con;                                                 // chỉ một chỗ nhảy ra khối, mà khối không rơi xuống: dời hẳn phần sau tới chỗ nhảy / one exit and no fall-through: move what follows to the exit
    if (k && k.k === "block" && so[k.id] === 1 && doi && dung(k.S) && coCho(k.S, k.id)) { con = gonDs(S.slice(i + 1)); if (!dung(con)) { if (cha === undefined) { o.push(...con); return o; } con.push({ k: "br", id: cha }); so[cha]++; } dat(k.S, k.id, con); so[k.id]--; o.pop(); o.push(...k.S); break; }
    for (let p, q; (p = motNhay(o[o.length - 2])) && (q = motNhay(cuoi(o))) && p.id === q.id && !p.ra === !q.ra;) { const y = o.pop(), x = cuoi(o); if (x.c.s + y.c.s > 20) { o.push(y); break; } if (!q.ra) so[q.id]--; x.c = { k: "hoac", a: [x.c, y.c], s: Math.max(x.c.s, y.c.s) + 1, h: x.c.h || y.c.h, y: x.c.y || y.c.y }; }
    if (dung(o)) { bo(S.slice(i + 1)); break; } } return o; };   // sau chỗ dừng là mã chết / dead code after a stop
  // Nhảy tới id ở cuối đường thì khỏi nhảy. / A jump to where control falls anyway is dropped.
  const duoi = (S, id) => { ton(1); const c = cuoi(S); if (!c) return; if (c.k === "br" && c.id === id && !c.ra) { S.pop(); so[id]--; duoi(S, id); } else if (c.k === "if") { duoi(c.A, id); duoi(c.B, id); ifGon(S); } else if (c.k === "block") duoi(c.S, id); };
  const ifGon = S => { const c = cuoi(S); if (c && c.k === "if" && !c.A.length) { if (c.B.length) { c.c = phu(c.c); c.A = c.B; c.B = []; } else if (!c.c.h && !c.c.y) S.pop(); else S[S.length - 1] = { k: "e", e: c.c }; } };
  const doiNhay = (S, id, moi) => { let n = 0; for (const s of S) { ton(1); if (s.k === "br") { if (s.id === id) { s.id = moi; s.ra = true; n++; } } else if (s.k === "if") n += doiNhay(s.A, id, moi) + doiNhay(s.B, id, moi); else if (s.S) n += doiNhay(s.S, id, moi); else if (s.k === "sw") { for (const c of s.ca) n += doiNhay(c.S, id, moi); } } return n; };
  // Sau khối chỉ là return hay một lần nhảy: chép nó vào chỗ nhảy ra, đỡ một nhãn. / If only a return or a jump follows, copy it to each exit.
  const thay = (S, id, moi) => { S.forEach((s, i) => { ton(1); if (s.k === "br" && s.id === id && !s.ra) { so[id]--; if (moi.k === "br" && !moi.ra) so[moi.id]++; S[i] = { ...moi }; } else if (s.k === "if") { thay(s.A, id, moi); thay(s.B, id, moi); } else if (s.k === "sw") for (const c of s.ca) thay(c.S, id, moi); if (s.S) thay(s.S, id, moi); }); };
  const demDuoi = (S, id) => { let n = 0; S.forEach((s, i) => { ton(1); const cuoiCung = i === S.length - 1; if (s.k === "br") n += s.id === id && !s.ra; else if (s.k === "if") { if (cuoiCung) n += demDuoi(s.A, id) + demDuoi(s.B, id); else if (!s.B.length && dung(s.A)) n += demDuoi(s.A, id); } else if (s.k === "block" && cuoiCung) n += demDuoi(s.S, id); }); return n; };
  const elseHoa = (S, id) => { for (let i = 0; i < S.length; i++) { const s = S[i]; if (s.k === "if") { if (i < S.length - 1 && !s.B.length && dung(s.A) && demDuoi(s.A, id)) s.B = S.splice(i + 1); if (i === S.length - 1) { elseHoa(s.A, id); elseHoa(s.B, id); } } else if (s.k === "block" && i === S.length - 1) elseHoa(s.S, id); } };
  const dem = (S, id) => { let n = 0; for (const s of S) { ton(1); if (s.k === "br") n += s.id === id && !s.ra; else if (s.k === "if") n += dem(s.A, id) + dem(s.B, id); else if (s.k === "sw") { n += s.ids.filter(x => x === id).length; for (const c of s.ca) n += dem(c.S, id); } if (s.S) n += dem(s.S, id); } return n; };   // số chỗ nhảy tới id / jumps to id
  const coCho = (S, id) => S.some(s => { ton(1); return s.k === "br" ? s.id === id : s.k === "if" ? coCho(s.A, id) || coCho(s.B, id) : s.k === "block" && coCho(s.S, id); });   // không dời vào trong vòng lặp hay switch / never into a loop or switch
  const dat = (S, id, con) => { for (let i = 0; i < S.length; i++) { const s = S[i]; if (s.k === "br" && s.id === id) { S.splice(i, S.length - i, ...con); return true; } if (s.k === "if" ? dat(s.A, id, con) || dat(s.B, id, con) : s.k === "block" && dat(s.S, id, con)) return true; } return false; };
  const ngan = s => s && (s.k === "bay" || s.k === "br" || s.k === "ret" && s.a.every(e => e.s < 3 && !e.h && !e.y));
  const veKhoi = (S, w, id) => { for (const s of S) { ton(1); if (s.k === "br" && s.id === w && s.ra) { s.id = id; s.ra = false; so[id]++; } else if (s.k === "if") { veKhoi(s.A, w, id); veKhoi(s.B, w, id); } else if (s.k === "sw") for (const c of s.ca) veKhoi(c.S, w, id); if (s.S) veKhoi(s.S, w, id); } };   // break của vòng w thành nhảy ra khối id / a break of w becomes a jump out of block id
  const motNhay = s => s && s.k === "if" && !s.B.length && s.A.length === 1 && s.A[0].k === "br" ? s.A[0] : null;
  function mot(s, doi) {
    ton(1);
    if (s.k === "if") {
      s.A = gonDs(s.A); s.B = gonDs(s.B); const S = [s]; ifGon(S); const [x, y] = [s.A[0], s.B[0]];
      if (S[0] === s && s.A.length === 1 && s.B.length === 1 && x.k === "set" && y.k === "set" && x.t.k === y.t.k && x.t.i === y.t.i && !x.e.h && !y.e.h && x.e.s + y.e.s < 8) return [{ k: "set", t: x.t, e: { k: "chon", a: [s.c, x.e, y.e], s: Math.max(s.c.s, x.e.s, y.e.s) + 1, h: s.c.h, y: s.c.y || x.e.y || y.e.y } }];
      if (S[0] === s && !s.B.length && s.A.length === 1 && s.A[0].k === "if" && !s.A[0].B.length && s.c.s + s.A[0].c.s < 20) { const q = s.A[0]; return [{ ...s, c: { k: "va", a: [s.c, q.c], s: Math.max(s.c.s, q.c.s) + 1, h: s.c.h || q.c.h, y: s.c.y || q.c.y }, A: q.A }]; }
      if (S[0] === s && s.B.length && dung(s.A)) { const B = s.B; s.B = []; return [s, ...B]; }
      return S;
    }
    if (s.k === "sw") { for (const c of s.ca) c.S = gonDs(c.S); return [s]; }
    if (s.k === "set" && s.t.k === "L" && s.e.k === "chon") { const [c, x, y] = s.e.a, la = z => z.k === "L" && z.i === s.t.i; if (la(y) && !la(x)) return [{ k: "if", c: dk(c), A: [{ ...s, e: x }], B: [] }]; if (la(x) && !la(y)) return [{ k: "if", c: phu(c), A: [{ ...s, e: y }], B: [] }]; }
    if (s.k === "loop") {
      const S = gonDs(s.S), id = s.id, w = { k: "w", id, S, c: null, ra: 0 }; let c = cuoi(S);
      while (so[id] && c && c.k === "block") { const n = so[c.id]; thay(c.S, c.id, { k: "br", id, ra: true }); w.ra += n - so[c.id]; if (so[c.id]) break; S.pop(); S.push(...c.S); c = cuoi(S); }   // khối cuối thân vòng: ra khỏi khối là ra khỏi vòng / leaving the last block leaves the loop
      const x = c && c.k === "if" && !c.B.length && c.A.length > 1 && cuoi(c.A);
      if (x && x.k === "br" && x.id === id && !x.ra) { S.pop(); so[id]--; c.A.pop(); S.push({ k: "if", c: phu(c.c), A: [{ k: "br", id, ra: true }], B: [] }, ...c.A); if (!dung(S)) { S.push({ k: "br", id }); so[id]++; } w.ra++; c = cuoi(S); }   // if (c) { ...; continue } break  ->  if (!c) break; ...
      if (c && c.k === "if" && c.A.length === 1 && c.A[0].k === "br" && c.A[0].id === id && !c.B.length && so[id] === 1) { S.pop(); so[id]--; return [{ k: "dw", id, S, c: c.c, ra: w.ra }]; }
      if (dung(S)) { if (c.k === "br" && c.id === id) { S.pop(); so[id]--; } else duoi2(S, id); }
      else if (c && c.k === "if" && c.B.length === 0 && dung(c.A)) { S.push({ k: "br", id, ra: true }); w.ra++; }   // rơi ra khỏi thân là hết vòng / falling out ends the loop
      else if (!so[id] && !w.ra) return S; else { S.push({ k: "br", id, ra: true }); w.ra++; }
      return [w];
    }
    if (s.k === "block") {
      const id = s.id; let S = gonDs(s.S, id);
      for (;;) {
        duoi(S, id); if (!so[id]) return S;
        // if (c) { ...; ra khỏi khối } phần còn lại  ->  if (c) {...} else { phần còn lại }, khi làm vậy thì bỏ hẳn được nhãn / when that removes the label
        if (doi && so[id] === 1 && dung(S) && coCho(S, id)) return [{ k: "block", id, S }];
        if (demDuoi(S, id) === so[id]) { elseHoa(S, id); continue; }
        const c = cuoi(S);
        if (c && (c.k === "w" || c.k === "dw" || c.k === "sw" && c.id !== undefined)) { const n = doiNhay(c.k === "sw" ? [c] : c.S, id, c.id); if (n) { c.ra += n; so[id] -= n; if (c.k === "w") dauW(c); if (!so[id]) return S; } }
        return [{ k: "block", id, S }];
      }
    }
    return [s];
  }
  const duoi2 = (S, id) => { const c = cuoi(S); if (c && c.k === "if" && c.B.length) { for (const X of [c.A, c.B]) { const d = cuoi(X); if (d && d.k === "br" && d.id === id && !d.ra) { X.pop(); so[id]--; } } ifGon(S); } };
  // while (true) { if (c) break; ... }  ->  while (!c) { ... }
  const dauW = w => { const c = w.S[0]; if (!w.c && c && c.k === "if" && !c.B.length && c.A.length === 1 && c.A[0].k === "br" && c.A[0].ra && c.A[0].id === w.id) { w.S.shift(); w.c = phu(c.c); w.ra--; } };
  // Các khối lồng nhau quanh một bảng nhảy là switch. / Nested blocks around a jump table are a switch.
  const swGon = S => {
    for (let i = 0; i < S.length; i++) {
      const s = S[i]; ton(1);
      if (s.k === "if") { s.A = swGon(s.A); s.B = swGon(s.B); } else if (s.k === "sw") for (const c of s.ca) c.S = swGon(c.S);
      if (!s.S) continue; s.S = swGon(s.S); if (s.k !== "block") continue;
      const c = cuoi(s.S), id = s.id, con = S.slice(i + 1); if (!c) continue;
      // Vòng lặp chỉ bọc bảng nhảy: đưa các case vào trong vòng, như for (;;) switch. / a loop holding only the jump table takes the cases in
      if (c.k === "w" && !c.c && con.length && (cuoi(c.S) || {}).k === "sw" && cuoi(c.S).ids.includes(id) && dem(c.S, id) === so[id]) { veKhoi(c.S, c.id, id); c.ra = 0; c.S = [{ k: "block", id, S: c.S }, ...con]; if (!dung(con)) { c.S.push({ k: "br", id: c.id, ra: true }); c.ra++; } c.S = swGon(c.S); S.splice(i, S.length - i, ...s.S); i--; continue; }
      if (c.k !== "sw") continue; if (c.id === undefined) { c.id = so.push(0) - 1; c.ra = 0; }
      const bang = c.ids.filter(x => x === id).length, l = c.ca[c.ca.length - 1], moi = !c.ra && !c.ids.includes(c.id); if (l) duoi(l.S, id);
      if (con.length && so[id] === bang && moi && bang) { c.ca.push({ id, S: con }); S.splice(i, S.length - i, ...s.S); i--; continue; }   // phần sau khối thành một case / what follows the block becomes a case
      if (moi || !con.length) { const n = doiNhay([c], id, c.id); c.ra += n; so[id] -= n; c.ids = c.ids.map(x => x === id ? c.id : x); so[id] -= bang; }   // hết switch là tới phần sau / the end of the switch is what follows
      if (!so[id]) { S.splice(i, 1, ...s.S); i += s.S.length - 1; }
    }
    return S;
  };
  return swGon(gonDs(S));
}

// In cây ra chữ. K lo phần biểu thức, nên cùng một cây in được ra dạng đọc và (trong bài thử) ra JavaScript chạy được để đối chiếu.
// Prints the tree. K renders expressions, so one tree gives both the readable form and, in the tests, runnable JavaScript to check it.
function viet(c, K) {
  const o = [], ra = (d, s) => { o.push("  ".repeat(d) + s); if (o.length > 500000) throw new Hong(0, "hàm in ra quá dài"); };
  const e = n => K.bieu(n, n.a.map(e)), x = n => e(n)[0], cho = t => t.k === "G" ? K.G(t.i) : t.k === "T" ? "t" + t.i : K.L(t.i);
  const tim = (S, id) => S.some(s => s.k === "br" && s.id === id || s.k === "if" && (tim(s.A, id) || tim(s.B, id)) || s.S && tim(s.S, id) || s.k === "sw" && (s.ids.includes(id) || s.ca.some(q => tim(q.S, id))));
  // trong: vòng lặp hay switch gần nhất, để biết khi nào break, continue khỏi cần nhãn. / nearest breakable, to know when a label is needed
  const nhan = new Set();
  function nhay(s, t) { const ten = s.ra || !s.lap ? "break" : "continue", gan = ten === "break" ? t.br : t.co; if (gan === s.id) return ten + ";"; nhan.add(s.id); return `${ten} L${s.id};`; }
  function in1(S, d, t) {
    for (const s of S) {
      if (s.k === "set") ra(d, `${K.bang(cho(s.t), e(s.e))};`);
      else if (s.k === "nhieu") ra(d, `[${s.ts.map(cho).join(", ")}] = ${x(s.e)};`);
      else if (s.k === "e") ra(d, x(s.e) + ";");
      else if (s.k === "cat" || s.k === "lenh") ra(d, K.lenh(s, s.a.map(e)) + ";");
      else if (s.k === "ret") ra(d, s.a.length ? `return ${s.a.length > 1 ? `[${s.a.map(x).join(", ")}]` : x(s.a[0])};` : "return;");
      else if (s.k === "bay") ra(d, K.bay + ";");
      else if (s.k === "br") ra(d, nhay(s, t));
      else if (s.k === "if") {
        let q = s, dau = "if"; for (;;) { ra(d, `${dau} (${x(q.c)}) {`); in1(q.A, d + 1, t); if (q.B.length === 1 && q.B[0].k === "if") { q = q.B[0]; dau = "} else if"; continue; } if (q.B.length) { ra(d, "} else {"); in1(q.B, d + 1, t); } ra(d, "}"); break; }
      } else if (s.k === "w" || s.k === "dw") { const i = o.length; ra(d, s.k === "dw" ? "do {" : `while (${s.c ? x(s.c) : "true"}) {`); in1(s.S, d + 1, { br: s.id, co: s.id }); ra(d, s.k === "dw" ? `} while (${x(s.c)});` : "}"); if (nhan.has(s.id)) o[i] = o[i].replace(/^ */, k => `${k}L${s.id}: `); }
      else if (s.k === "block") { ra(d, `L${s.id}: {`); in1(s.S, d + 1, t); ra(d, "}"); }
      else if (s.k === "sw") {
        const i = o.length, trong = { br: s.id === undefined ? -2 : s.id, co: t.co }, theo = new Map(); s.ids.forEach((q, j) => { if (!theo.has(q)) theo.set(q, []); theo.get(q).push(j === s.ids.length - 1 ? "default" : "case " + j); });
        ra(d, `switch (${x(s.e)}) {`); const ca = q => { const c = theo.get(q) || [], v = c.includes("default") ? ["default"] : c; for (let j = 0; j < v.length; j += 12) ra(d + 1, v.slice(j, j + 12).map(z => z + ":").join(" ")); };
        for (const q of theo.keys()) if (!s.ca.some(z => z.id === q)) { ca(q); ra(d + 2, nhay({ id: q, ra: q === s.id, lap: s.lap && s.lap.has(q) }, trong)); }
        s.ca.forEach(z => { ca(z.id); in1(z.S, d + 2, trong); }); ra(d, "}"); if (nhan.has(s.id)) o[i] = o[i].replace(/^ */, k => `${k}L${s.id}: `);
      }
    }
  }
  in1(c.than, 1, { br: -2, co: -2 }); return o;
}

const HAI = { add: ["+", 11], sub: ["-", 11], mul: ["*", 12], div: ["/", 12], div_s: ["/", 12], div_u: ["/u", 12], rem_s: ["%", 12], rem_u: ["%u", 12], and: ["&", 7], or: ["|", 5], xor: ["^", 6], shl: ["<<", 10], shr_s: [">>", 10], shr_u: [">>>", 10],
  eq: ["==", 8], ne: ["!=", 8], lt: ["<", 9], gt: [">", 9], le: ["<=", 9], ge: [">=", 9], lt_s: ["<", 9], gt_s: [">", 9], le_s: ["<=", 9], ge_s: [">=", 9], lt_u: ["<u", 9], gt_u: [">u", 9], le_u: ["<=u", 9], ge_u: [">=u", 9] };
const O_NHO = t => { const m = /^(\w+)\.(?:load|store)(\d+)?(?:_([su]))?$/.exec(t); return m ? m[2] ? (m[3] === "s" ? "i" : "u") + m[2] : m[1] : t; };

// Chữ ở địa chỉ k trong dữ liệu tĩnh, nếu đọc được từ 3 ký tự. / The text at address k of the static data, if printable.
function docChu(b, r) {
  const d = r.duLieu.filter(x => typeof x.dau === "number").sort((p, q) => p.dau - q.dau);
  return k => { let l = 0, h = d.length - 1; while (l < h) { const g = (l + h + 1) >> 1; if (d[g].dau <= k) l = g; else h = g - 1; } const x = d[l]; if (!x || k < Math.max(x.dau, 1) || k >= x.dau + x.den - x.tu) return null;
    const s = x.tu + k - x.dau, t = b.toString("utf8", s, Math.min(x.den, s + 160)), m = /^[\p{L}\p{N}\p{P}\p{S} \n\r\t]+/u.exec(t); if (k < 1024 && s > x.tu && b[s - 1] >= 32) return null;   // số nhỏ thì phải trúng đầu chữ / small numbers must hit the start of a string
    return m && [...m[0]].length >= 3 && !/^\uFFFD/.test(m[0]) ? m[0].split("\uFFFD")[0].slice(0, 48) + (m[0].length > 48 ? "…" : "") : null; };
}

const chuCai = i => i < 26 ? String.fromCharCode(97 + i) : "p" + i;
function bangDoc(b, r, c, tenHam) {
  const chu = docChu(b, r), n = c.vao.length, g = (v, p) => v[1] < p ? `(${v[0]})` : v[0], so = k => k > -1e7 && k < 1e7 ? String(k) : "0x" + (k < 0 ? k + 4294967296 : k).toString(16);
  const K = {
    bay: "trap()", L: i => i < n ? chuCai(i) : "v" + i, G: i => i === K.sp ? "sp" : "g" + i, sp: r.toanCuc.findIndex(t => t.doi && t.t === 0x7F),
    dc(a, lech) { let [s] = a; if (lech) { const m = /^(.*) ([+-]) (\d+)$/.exec(s), t = a[1] === 11 && m ? (m[2] === "-" ? -m[3] : +m[3]) + lech : null; s = a[2] !== undefined ? so(a[2] + lech) : t !== null ? t ? `${m[1]} ${t < 0 ? "-" : "+"} ${Math.abs(t)}` : m[1] : `${a[1] < 11 ? `(${s})` : s} + ${lech}`; } return s; },
    bieu(q, v) {
      if (q.k === "so") { if (q.t[0] === "f") return [Number.isInteger(q.v) && !Object.is(q.v, -0) ? q.v.toFixed(1) : Object.is(q.v, -0) ? "-0.0" : String(q.v), q.v < 0 ? 13 : 20]; if (q.t === "i64") return [String(q.v), q.v < 0 ? 13 : 20];
        const t = q.v >= 1024 || r.boNho.length && q.v > 7 ? chu(q.v) : null; return [so(q.v) + (t ? ` /* ${JSON.stringify(t)} */` : ""), q.v < 0 ? 13 : 20, q.v]; }
      if (q.k === "L") return [K.L(q.i), 20]; if (q.k === "T") return ["t" + q.i, 20]; if (q.k === "G") return [K.G(q.i), 20];
      if (q.k === "goi") return [`${tenHam(q.i)}(${v.map(z => z[0]).join(", ")})`, 20]; if (q.k === "goiB") return [`bang[${v.pop()[0]}](${v.map(z => z[0]).join(", ")})`, 20];
      if (q.k === "va") return [`${g(v[0], 5)} && ${g(v[1], 5)}`, 4];
      if (q.k === "hoac") return [`${g(v[0], 4)} || ${g(v[1], 4)}`, 3];
      if (q.k === "chon") return [`${g(v[0], 4)} ? ${g(v[1], 3)} : ${g(v[2], 2)}`, 2];
      if (q.k === "nap" && !q.im) return [`${O_NHO(q.o)}[${K.dc(v[0], q.lech)}]`, 20];
      const [t, op] = q.o.split(/\.(.*)/s), h = /^[if]\d\d$/.test(t) && HAI[op];
      if (op !== "add") q.a.forEach((z, i) => { if (z.k === "so" && z.t === "i32") v[i] = [so(z.v), z.v < 0 ? 13 : 20]; });
      if (q.o === "i32.eqz" || q.o === "i64.eqz") return ["!" + g(v[0], 14), 13]; if (q.o === "i64.nez") return [`${g(v[0], 8)} != 0`, 8];
      if (h) { let [x, y] = v, [d, p] = h; if (op === "add" && q.a[1].k === "so" && t[0] === "i" && q.a[1].v < 0 && q.a[1].v > -2147483648) { d = "-"; y = [so(-Number(q.a[1].v)), 20]; } else if (/^(and|or|xor)$/.test(op) && q.a[1].k === "so" && q.a[1].v > 255) y = ["0x" + q.a[1].v.toString(16), 20];
        if (op === "xor" && q.a[1].v === -1) return ["~" + g(v[0], 14), 13]; const bit = p < 8 || p === 10, bo = (z, w, ph) => z[1] === 20 || z[1] === p && !ph ? z[0] : bit && w.o ? `(${z[0]})` : g(z, ph ? p + 1 : p); const l = bo(x, q.a[0]), z = bo(y, q.a[1], !/^(add|mul|and|or|xor)$/.test(op) || t[0] === "f" || y[1] === 13); return [`${l} ${d} ${z}`, p, undefined, p > 9 || p < 8 ? [l, d, z] : null]; }
      const doi = { wrap_i64: "i32", extend_i32_s: "i64", extend_i32_u: "u64", promote_f32: "f64", demote_f64: "f32", neg: "-" }[op]; if (doi === "-" && t[0] === "f") return ["-" + g(v[0], 14), 13];
      const ten = doi || (/^[if]\d\d$/.test(t) ? op.replace(/^convert_i(\d\d)_([su])$/, (_, w, k) => t + (k === "u" ? "_tu_u" : "_tu_i") + w).replace(/^trunc_(sat_)?f\d\d_([su])$/, (_, s, k) => (k === "u" ? "u" : "i") + t.slice(1) + (s ? "_kep" : "")).replace(/^reinterpret_.*/, t + "_bit").replace(/^extend(\d+)_s$/, "i$1") : q.o.replace(/\./g, "_"));
      return [`${ten}(${v.map(z => z[0]).concat(q.lech ? [`+${q.lech}`] : [], q.im ? [].concat(q.im).map(String) : []).join(", ")})`, 20];
    },
    bang: (t, v) => v[3] && v[3][0] === t ? `${t} ${v[3][1]}= ${v[3][2]}` : `${t} = ${v[0]}`,
    lenh(s, v) { if (s.k === "cat" && !s.im) return K.bang(`${O_NHO(s.o)}[${K.dc(v[0], s.lech)}]`, v[1]); return `${s.o.replace(/\./g, "_")}(${v.map(z => z[0]).concat(s.lech ? [`+${s.lech}`] : [], s.im ? [].concat(s.im).filter(z => z !== 0).map(String) : []).join(", ")})`; },
  };
  return K;
}

const an = t => String(t).replace(/[^\p{L}\p{N}_$:<>~.]/gu, "_").slice(0, 80);
function datTen(r) { const xuat = new Map(r.xuat.filter(x => x.loai === 0).map(x => [x.i, x.ten])), nhap = r.nhap.filter(x => x.loai === 0); return i => i < nhap.length ? an(nhap[i].ten) || "n" + i : r.tenHam.has(i) ? an(r.tenHam.get(i)) : xuat.has(i) && xuat.get(i).length > 2 ? an(xuat.get(i)) : "f" + i; }

function docNguoc(b, r, f) {
  const ten = datTen(r), dau = `hàm ${f}, byte ${(r.viTri[f - r.soNhapHam] || [0])[0]}`;
  try { const c = cay(b, r, f), K = bangDoc(b, r, c, ten); return [`// ${dau}`, `${ten(f)}(${c.vao.map((t, i) => `${t} ${chuCai(i)}`).join(", ")})${c.ra.length ? ` -> ${c.ra.join(", ")}` : ""} {`, ...viet(c, K), "}"].join("\n"); }
  catch (e) { if (!(e instanceof Hong)) throw e; return `// ${dau}: chưa đọc ngược được, ${e.message}`; }
}

module.exports = { cay, viet, docNguoc, TRAN };

if (require.main === module) {
  const { nap, sach } = require("./soi.js"), [tep, so] = process.argv.slice(2);
  if (!tep || so !== undefined && so !== "--het" && !/^\d+$/.test(so)) { console.error("Dùng: node soi-tep/doc-nguoc.js tep.wasm [số hàm | --het]"); process.exit(1); }
  try {
    const b = nap(tep), r = doc(b), ten = datTen(r), nh = r.soNhapHam, ds = Array.from({ length: r.viTri.length }, (_, i) => i + nh);
    const in1 = s => require("fs").writeSync(1, s + "\n");
    if (so === undefined) for (const i of ds) in1(`${i}  ${ten(i)}  ${r.viTri[i - nh][1] - r.viTri[i - nh][0]} byte${r.xuat.some(x => x.loai === 0 && x.i === i) ? "  (xuất)" : ""}`);
    else { in1("// Gần mã người viết, không phải mã gốc. <u >u /u %u là phép không dấu; u8[p] là byte ở địa chỉ p; sp là đỉnh ngăn xếp; biến chưa gán là 0."); for (const i of so === "--het" ? ds : [+so]) in1(docNguoc(b, r, i)); }
  } catch (e) { if (e.code !== "EPIPE") { console.error("Lỗi: " + sach(e.message, 200)); process.exitCode = 1; } }
}
