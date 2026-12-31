// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Bộ dịch x86-64 nhanh: cùng đầu vào, cùng phần chạy (WASI, bẫy, bộ nhớ khối) với src/x64.js, chỉ thay cách dịch thân hàm:
// biến cục bộ và giá trị tạm nằm trong thanh ghi thay vì trong khung hàm. Mô-đun có v128 thì giao lại cho src/x64.js.
// Fast x86-64 translator: same input and runtime as src/x64.js; only function bodies change (values live in registers).
//
// Ba lượt cho mỗi hàm:
//   1. đọc: byte -> dãy lệnh, bỏ mã không tới được;
//   2. sống: đi ngược để biết biến nào còn dùng ở đâu, hai biến không sống cùng lúc thì chung được một thanh ghi;
//   3. sinh: đi xuôi, ngăn xếp WebAssembly chỉ là danh sách "giá trị đang ở đâu" (hằng, biến, thanh ghi, ô nhớ, cờ).
//
// Thanh ghi: r15 gốc bộ nhớ, r14 cỡ bộ nhớ. rax rcx rdx xmm0-2 cho giá trị tạm, xmm15 để chép, còn lại cho biến cục bộ.
// Hàm gọi nhau qua nhãn hn<số> (tham số trong thanh ghi); nhãn f<số> giữ cách gọi cũ cho phần chạy chung.
"use strict";
const { readUleb, readSleb } = require("./leb.js");
const X = require("./x64.js");
const { X64Error } = X;

const I32 = 0x7f, I64 = 0x7e, F32 = 0x7d, F64 = 0x7c, V128 = 0x7b;
const THUC = t => t === F32 || t === F64;
const RONG = t => (t === I32 || t === F32 ? 32 : 64);
const T32 = { rax: "eax", rcx: "ecx", rdx: "edx", rbx: "ebx", rbp: "ebp", rsi: "esi", rdi: "edi" }, T8 = { rax: "al", rcx: "cl", rdx: "dl", rbx: "bl", rbp: "bpl", rsi: "sil", rdi: "dil" };
const r32 = r => T32[r] || r + "d", r8 = r => T8[r] || r + "b", r16 = r => (T32[r] ? T32[r].slice(1) : r + "w");
const rw = (r, w) => (w === 64 ? r : w === 32 ? r32(r) : w === 16 ? r16(r) : r8(r));

// Thanh ghi cho tham số (hàm gọi nhau), cho biến cục bộ. GIU: hàm được gọi phải trả lại nguyên.
const TS_N = ["rdi", "rsi", "r8", "r9", "r10", "r11"], TS_X = Array.from({ length: 8 }, (_, i) => "xmm" + (i + 3));
const GIU = ["rbx", "rbp", "r12", "r13"], BIEN_N = [...TS_N, ...GIU], BIEN_X = Array.from({ length: 12 }, (_, i) => "xmm" + (i + 3));
const TAM_N = ["rax", "rcx", "rdx"], TAM_X = ["xmm0", "xmm1", "xmm2"];
const laX = r => r[0] === "x";
// hàm kiểu này truyền bằng thanh ghi; không thì qua ô nhớ như cách cũ
const quaThanhGhi = t => t.results.length <= 1 && t.params.filter(x => !THUC(x)).length <= TS_N.length && t.params.filter(THUC).length <= TS_X.length;
const choThamSo = ps => { let n = 0, x = 0; return ps.map(t => (THUC(t) ? TS_X[x++] : TS_N[n++])); };

const SS = { 0: "e", 1: "ne", 2: "l", 3: "b", 4: "g", 5: "a", 6: "le", 7: "be", 8: "ge", 9: "ae" };          // 70..79 và 81..90
const DAO = { e: "ne", ne: "e", l: "ge", ge: "l", b: "ae", ae: "b", g: "le", le: "g", a: "be", be: "a", feq: "fne", fne: "feq" };
const DOI_CHO = { e: "e", ne: "ne", l: "g", g: "l", le: "ge", ge: "le", b: "a", a: "b", be: "ae", ae: "be" };
const HAI = { 106: "add", 107: "sub", 108: "imul", 113: "and", 114: "or", 115: "xor", 116: "shl", 117: "sar", 118: "shr", 119: "rol", 120: "ror" };
const THUC2 = ["add", "sub", "mul", "div"];
// nạp: [lệnh, cỡ, kiểu ra]; ghi: [số bit, cỡ]
const NAP = { 40: ["mov", "dword", I32], 41: ["mov", "qword", I64], 42: ["movss", "dword", F32], 43: ["movsd", "qword", F64], 44: ["movsx", "byte", I32], 45: ["movzx", "byte", I32],
  46: ["movsx", "word", I32], 47: ["movzx", "word", I32], 48: ["movsx", "byte", I64], 49: ["movzx", "byte", I64], 50: ["movsx", "word", I64], 51: ["movzx", "word", I64], 52: ["movsxd", "dword", I64], 53: ["mov", "dword", I64] };
const GHI = { 54: 32, 55: 64, 56: 32, 57: 64, 58: 8, 59: 16, 60: 8, 61: 16, 62: 32 };
const CO = { byte: 1, word: 2, dword: 4, qword: 8 }, PTR = { 8: "byte", 16: "word", 32: "dword", 64: "qword" };

// ---------------- 1. đọc ----------------
function docHam(m, code, type) {
  const b = m.bytes, ra = [], khoi = [];
  let p = code.start, chet = 0;                          // chet: 0 sống, n > 0: đang bỏ mã chết, n - 1 khối lồng
  const u = () => { const [v, q] = readUleb(b, p); p = q; return Number(v); };
  const s = n => { const [v, q] = readSleb(b, p, n); p = q; return v; };
  const kieuKhoi = () => { const t = b[p]; if (t === 0x40) { p++; return { params: [], results: [] }; } if (t >= 0x6f && t <= 0x7f) { p++; return { params: [], results: [t] }; } return m.types[Number(s(33))]; };
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), nhay = k => khoi[khoi.length - 1 - k];
  khoi.push({ loai: "ham", params: [], results: type.results, cao: 0 });
  while (p < code.end) {
    const op = b[p++], L = { op };
    switch (op) {
      case 2: case 3: case 4: { const t = kieuKhoi(); if (chet) { chet++; continue; } L.c = { loai: op === 2 ? "khoi" : op === 3 ? "vong" : "neu", params: t.params, results: t.results }; khoi.push(L.c); break; }
      case 5: if (chet > 1) continue; chet = 0; L.c = khoi[khoi.length - 1]; L.c.coElse = true; break;
      case 11: if (chet > 1) { chet--; continue; } chet = 0; L.c = khoi.pop(); break;
      case 12: case 13: { const k = u(); if (!chet) L.c = nhay(k); break; }
      case 14: { const ds = []; for (let n = u() + 1; n--;) { const k = u(); if (!chet) ds.push(nhay(k)); } L.ds = ds; break; }
      case 15: L.op = 12; L.c = khoi[0]; break;
      case 16: L.f = u(); L.ty = m.types[m.funcTypes[L.f]]; break;
      case 17: L.k = u(); L.ty = m.types[L.k]; L.t = u(); break;
      case 28: u(); L.op = 27; p++; break;
      case 32: case 33: case 34: case 35: case 36: case 37: case 38: case 210: L.i = u(); break;
      case 63: case 64: case 208: p++; break;
      case 65: L.v = BigInt.asUintN(32, s(32)); break;
      case 66: L.v = BigInt.asUintN(64, s(64)); break;
      case 67: L.v = BigInt(dv.getUint32(p, true)); p += 4; break;
      case 68: L.v = dv.getBigUint64(p, true); p += 8; break;
      case 0xfc: {
        L.sub = u(); if (L.sub > 17) throw new X64Error(`mã @252:${L.sub} chưa hỗ trợ`);
        if (L.sub >= 8) { L.i = u(); if ([8, 10, 12, 14].includes(L.sub)) L.j = u(); }
        break;
      }
      default: if (op >= 40 && op <= 62) { u(); L.o = u(); } else if (op > 210) throw new X64Error(`mã @${op} chưa hỗ trợ ở bộ dịch nhanh`);
    }
    if (chet) continue;
    ra.push(L);
    if (op === 0 || op === 12 || op === 14 || op === 15) chet = 1;
  }
  return ra;
}

// ---------------- 2. sống, chia thanh ghi ----------------
// Mỗi tập biến là một dãy bit. Trả cho: biến -> thanh ghi hoặc { nha: số ô }, và danh sách biến phải xoá 0 lúc vào hàm.
const laGoi = L => L.op === 16 || L.op === 17 || L.op === 64 || (L.op === 0xfc && L.sub >= 8 && ![9, 13, 16].includes(L.sub));
function chia(ds, locals, nts, cho) {
  const N = locals.length, W = (N + 31) >> 5, moi = () => new Uint32Array(W);
  const hop = (a, c) => { let d = false; for (let i = 0; i < W; i++) { const v = a[i] | c[i]; if (v !== a[i]) { a[i] = v; d = true; } } return d; };
  const co = (a, i) => a[i >> 5] >>> (i & 31) & 1;
  const nang = new Float64Array(N), giaGoi = new Float64Array(N), qua = new Uint8Array(N), ke = locals.map(moi);
  let doi = true, cuoi = false, cur;
  const mocNhay = c => (c.loai === "vong" ? c.dau || (c.dau = moi()) : c.cuoi);
  for (;;) {
    doi = false; cur = moi(); let sau = 0;
    const gan = (L, i) => {                              // ghi vào biến i: đụng mọi biến đang sống sau đó
      if (cuoi) { L.bo = !co(cur, i); if (!L.bo) { nang[i] += 8 ** Math.min(sau, 6); for (let w = 0; w < W; w++) ke[i][w] |= cur[w]; } }
      cur[i >> 5] &= ~(1 << (i & 31));
    };
    for (let k = ds.length - 1; k >= 0; k--) {
      const L = ds[k];
      switch (L.op) {
        case 11: L.c.cuoi = cur.slice(); if (L.c.loai === "vong") sau++; break;
        case 5: L.c.nguoc = cur; cur = L.c.cuoi.slice(); break;
        case 4: hop(cur, L.c.coElse ? L.c.nguoc : L.c.cuoi); break;
        case 3: if (hop(mocNhay(L.c), cur)) doi = true; sau--; break;
        case 0: cur = moi(); break;
        case 12: cur = mocNhay(L.c).slice(); break;
        case 13: hop(cur, mocNhay(L.c)); break;
        case 14: cur = moi(); L.ds.forEach(c => hop(cur, mocNhay(c))); break;
        case 32: if (cuoi) nang[L.i] += 8 ** Math.min(sau, 6); cur[L.i >> 5] |= 1 << (L.i & 31); break;
        case 33: case 34: gan(L, L.i); break;
        default: if (cuoi && laGoi(L)) { L.song = []; for (let i = 0; i < N; i++) if (co(cur, i)) { L.song.push(i); qua[i] = 1; giaGoi[i] += 2 * 8 ** Math.min(sau, 6); } }
      }
    }
    if (cuoi) break;
    if (!doi) cuoi = true;
  }
  // lúc vào hàm: tham số và biến còn sống (đang mang số 0) đụng nhau
  const dau = []; for (let i = 0; i < N; i++) if (co(cur, i)) dau.push(i);
  for (const i of dau) { hop(ke[i], cur); nang[i] += 1; }
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) if (co(ke[i], j)) ke[j][i >> 5] |= 1 << (i & 31);
  const cua = new Array(N).fill(null), daGiu = new Set(); let nha = 0;
  for (const i of [...nang.keys()].filter(i => nang[i] > 0).sort((a, c) => nang[c] - nang[a])) {
    const ban = new Set(); for (let j = 0; j < N; j++) if (j !== i && co(ke[i], j) && typeof cua[j] === "string") ban.add(cua[j]);
    let tot = null, re = nang[i];                        // để ở ô nhớ thì mỗi lần dùng tốn một lần đọc hay ghi
    for (const r of THUC(locals[i]) ? BIEN_X : BIEN_N) {
      if (ban.has(r)) continue;
      const g = GIU.includes(r) ? (daGiu.has(r) ? 0 : 2) : giaGoi[i];
      const uu = i < nts && cho && cho[i] === r ? g - 0.5 : g;   // tham số ở yên chỗ cũ thì đỡ một lần chép
      if (uu < re) { re = uu; tot = r; }
    }
    if (tot) { cua[i] = tot; if (GIU.includes(tot)) daGiu.add(tot); } else cua[i] = { nha: nha++ };
  }
  const oNha = cua.map((c, i) => (c && c.nha !== undefined ? c.nha : c && qua[i] && !GIU.includes(c) ? nha++ : null));
  return { cua, oNha, nha, dau, giu: [...daGiu] };
}

// ---------------- 3. sinh ----------------
function dichHam(m, ci, code, out, newLabel) {
  const fi = m.nimp + ci, type = m.types[m.funcTypes[fi]], rao = m.rao, S = 8;
  const locals = [...type.params, ...code.locals], reg = quaThanhGhi(type), cho = reg ? choThamSo(type.params) : null;
  if ([...locals, ...type.results].includes(V128)) throw new X64Error("v128 chưa có ở bộ dịch nhanh");
  const ds = docHam(m, code, type), { cua, oNha, nha, dau, giu } = chia(ds, locals, type.params.length, cho);
  const O_ARGP = nha, GOC_NX = nha + (reg ? 0 : 1);
  const dong = [], E = s => dong.push("    " + s), Lb = l => dong.push(l + ":");
  const oRsp = k => `[rsp + ${S * k}]`;
  const nx = []; let cao = 0, giuCo = false, coGoi = false, i = 0;     // nx: ngăn xếp giá trị; giuCo: đang giữ cờ, chỉ được dùng mov
  const khoa = new Set();                                // thanh ghi của toán hạng vừa lấy ra, chưa dùng xong
  let kiem = new Map();                                  // biến -> số byte đã kiểm mép tính từ giá trị của nó
  const sach = new Set();                                // biến mà ô nhà đang giữ đúng giá trị
  const tamN = [...TAM_N, ...TS_N.filter(r => !cua.includes(r) && !(cho || []).includes(r))], tamX = [...TAM_X, ...BIEN_X.filter(r => !cua.includes(r))];
  const bay = k => `__trap_${k}`;

  // giá trị: { k, t } với k: i (hằng nguyên v), f (hằng thực, bit v), l (biến i), r (thanh ghi r), m (ô o trong khung), c (cờ), s (r << s)
  const day = e => { nx.push(e); if (nx.length > cao) cao = nx.length; return e; };
  const tg = e => (e.k === "r" || e.k === "s" ? e.r : e.k === "l" && typeof cua[e.i] === "string" ? cua[e.i] : null);
  const oNho = e => (e.k === "m" ? oRsp(e.o) : oRsp(cua[e.i].nha));
  const hang = (v, t) => { const n = `${RONG(t) === 32 ? "s" : "d"}${v.toString(16)}`; m.vk.set(n, [v, 0n]); return `[rip + __vk_${n}]`; };
  const co32 = (v, w) => { v = BigInt.asIntN(w, v); return v >= -0x80000000n && v < 0x80000000n; };
  // toán hạng dạng chữ, rộng w bit
  const th = (e, w = RONG(e.t)) => { const r = tg(e); if (r) return laX(r) ? r : rw(r, w); if (e.k === "i") return String(BigInt.asIntN(w, e.v)); if (e.k === "f") return `${PTR[w]} ptr ${hang(e.v, e.t)}`; return `${PTR[w]} ptr ${oNho(e)}`; };
  const laHang = e => e.k === "i" || e.k === "f";
  const chep = (d, e) => {                               // đưa giá trị e vào thanh ghi d
    const r = tg(e);
    if (laX(d)) {
      if (r === d) return;
      if (r) E(`movaps ${d}, ${r}`); else if (e.k === "f" && e.v === 0n) E(`xorps ${d}, ${d}`); else E(`${e.t === F32 ? "movss" : "movsd"} ${d}, ${th(e)}`);
    } else if (e.k === "i") {
      const v = e.v;
      if (v === 0n && !giuCo) E(`xor ${r32(d)}, ${r32(d)}`); else if (v < 0x100000000n) E(`mov ${r32(d)}, ${v}`); else if (co32(v, 64)) E(`mov ${d}, ${BigInt.asIntN(64, v)}`); else E(`movabs ${d}, ${v}`);
    } else if (r !== d) { const w = RONG(e.t); E(`mov ${rw(d, w)}, ${th(e, w)}`); }
  };
  const ban = r => nx.some(e => (e.k === "r" || e.k === "s") && e.r === r);
  const xuongO = (e, o) => {                             // cất giá trị e xuống ô o của khung, đủ 8 byte (32 bit thì phần cao bằng 0)
    if (e.k === "m" && e.o === o) return;
    const r = tg(e), d = `qword ptr ${oRsp(o)}`;
    if (r) { if (e.t === F32) { E(`movss dword ptr ${oRsp(o)}, ${r}`); E(`mov dword ptr [rsp + ${S * o + 4}], 0`); } else E(`${laX(r) ? "movsd" : "mov"} ${d}, ${r}`); }
    else if (laHang(e) && co32(e.v, 64)) E(`mov ${d}, ${BigInt.asIntN(64, e.v)}`);
    else { E(laHang(e) ? `movsd xmm15, qword ptr ${hang(e.v, F64)}` : RONG(e.t) === 32 ? `movss xmm15, dword ptr ${oNho(e)}` : `movsd xmm15, qword ptr ${oNho(e)}`); E(`movsd ${d}, xmm15`); }
  };
  const cat = k => { const e = nx[k]; if (e.k === "m" && e.o === GOC_NX + k) return; xuongO(e, GOC_NX + k); nx[k] = { k: "m", o: GOC_NX + k, t: e.t }; };
  const xin = x => {                         // xin một thanh ghi tạm; hết thì cất giá trị nằm sâu nhất
    const bo = x ? tamX : tamN, r = bo.find(r => !khoa.has(r) && !ban(r)); if (r) return r;
    const k = nx.findIndex(e => e.k === "r" && bo.includes(e.r) && !khoa.has(e.r)); if (k < 0) throw new X64Error("hết thanh ghi tạm");
    const c = nx[k].r; cat(k); return c;
  };
  const nha1 = (r, cam = []) => {                        // dọn thanh ghi r: dời giá trị đang ở đó sang chỗ trống khác, không có thì cất xuống khung
    const k = nx.findIndex(e => e.k === "r" && e.r === r); if (k < 0) return;
    const c = (laX(r) ? tamX : tamN).find(c => c !== r && !cam.includes(c) && !khoa.has(c) && !ban(c)); if (c) { chep(c, nx[k]); nx[k] = { ...nx[k], r: c }; } else cat(k);
  };
  const lay = () => { const e = nx.pop(), r = e.k === "r" || e.k === "s" ? e.r : null; if (r) khoa.add(r); return e; };
  const vaoTg = e => { const r = tg(e); if (r) return r; const d = xin(THUC(e.t)); chep(d, e); khoa.add(d); return d; };
  const coNho = (e, w = RONG(e.t)) => (e.k === "i" && !co32(e.v, w) ? rw(vaoTg(e), w) : th(e, w));       // hằng quá 32 bit thì qua thanh ghi
  // sắp ghi vào chỗ c (thanh ghi hay ô nhà): giá trị nào trên ngăn xếp còn trỏ tới chỗ đó thì chép ra trước
  const giaiPhong = c => nx.forEach((e, k) => { if (e.k === "l" && (cua[e.i] === c || (c.nha !== undefined && cua[e.i].nha === c.nha))) { const d = xin(THUC(e.t)); if (nx[k].k === "l") { chep(d, e); nx[k] = { k: "r", r: d, t: e.t }; } } });
  // nơi nên để kết quả: lệnh sau là "gán vào biến" thì để thẳng vào thanh ghi của biến
  const dichDen = () => { const L = ds[i + 1]; if (L && (L.op === 33 || L.op === 34) && !L.bo && typeof cua[L.i] === "string") { giaiPhong(cua[L.i]); return cua[L.i]; } return null; };
  const ketQua = (r, t) => { khoa.clear(); day({ k: "r", r, t }); };
  const duocDungCo = () => { const L = ds[i + 1]; return L && (L.op === 13 || L.op === 4 || L.op === 27 || L.op === 69); };
  const raCo = cc => {                                   // kết quả so sánh: để nguyên trong cờ nếu lệnh sau dùng ngay
    khoa.clear();
    if (duocDungCo()) { day({ k: "c", cc, t: I32 }); return; }
    const d = dichDen() || xin(false);
    if (cc === "feq" || cc === "fne") { khoa.add(d); const c = xin(false); E(`set${cc === "feq" ? "np" : "p"} ${r8(c)}`); E(`set${cc === "feq" ? "e" : "ne"} ${r8(d)}`); E(`${cc === "feq" ? "and" : "or"} ${r8(d)}, ${r8(c)}`); }
    else E(`set${cc} ${r8(d)}`);
    E(`movzx ${r32(d)}, ${r8(d)}`); ketQua(d, I32);
  };
  const dieuKien = () => { const e = lay(); if (e.k === "c") return e.cc; const r = tg(e); if (r) E(`test ${r32(r)}, ${r32(r)}`); else if (e.k === "i") { const d = vaoTg(e); E(`test ${r32(d)}, ${r32(d)}`); } else E(`cmp ${th(e)}, 0`); khoa.clear(); return "ne"; };
  const nhayNeu = (cc, l) => { if (cc === "feq") { const q = newLabel(); E(`jne ${q}`); E(`jnp ${l}`); Lb(q); } else if (cc === "fne") { E(`jne ${l}`); E(`jp ${l}`); } else E(`j${cc} ${l}`); };

  // chép nhiều giá trị vào nhiều thanh ghi cùng lúc: [[thanh ghi, giá trị]]
  const chepNhieu = ds => {
    let c = ds.filter(([d, e]) => tg(e) !== d || e.k === "s");
    while (c.length) {
      const k = c.findIndex(([d], j) => !c.some(([, e], q) => q !== j && tg(e) === d));
      if (k >= 0) { chep(c[k][0], c[k][1]); c.splice(k, 1); continue; }
      const [d, e] = c[0], s = tg(e), t = laX(d) ? "xmm15" : null;          // vòng tròn: đổi chỗ
      if (t) { E(`movaps ${t}, ${d}`); c = c.map(([a, x]) => (tg(x) === d ? [a, { k: "r", r: t, t: x.t }] : [a, x])); }
      else { E(`xchg ${d}, ${s}`); c = c.slice(1).map(([a, x]) => (tg(x) === d ? [a, { k: "r", r: s, t: x.t }] : tg(x) === s ? [a, { k: "r", r: d, t: x.t }] : [a, x])); }
      c = c.filter(([a, x]) => tg(x) !== a);
    }
  };
  // chỗ mang kết quả của một khối: đúng một giá trị (không phải đầu vòng) thì rax hoặc xmm0, không thì các ô trong khung
  const mang = c => (c.loai === "vong" ? c.params : c.results);
  const quaRax = c => c.loai !== "vong" && c.results.length === 1;
  const khoiCan = c => mang(c).length > 0;
  const chuyenDen = c => { const n = mang(c).length, g = nx.slice(nx.length - n); if (quaRax(c)) chep(THUC(g[0].t) ? "xmm0" : "rax", g[0]); else g.forEach((e, j) => xuongO(e, GOC_NX + c.cao + j)); };
  const nhanCua = c => (c.loai === "vong" ? c.nDau : c.nCuoi || (c.nCuoi = newLabel()));
  const moKhoi = c => {                                  // vào khối: mọi giá trị còn lại phải nằm yên một chỗ
    c.cao = nx.length - c.params.length;
    nx.forEach((e, k) => { if (k >= c.cao || !laHang(e)) cat(k); });
    c.vao = nx.slice(c.cao);
  };
  const quen = () => { kiem = new Map(); sach.clear(); };
  const sauKhoi = c => { nx.length = c.cao; if (quaRax(c)) day({ k: "r", r: THUC(c.results[0]) ? "xmm0" : "rax", t: c.results[0] }); else c.results.forEach((t, j) => day({ k: "m", o: GOC_NX + c.cao + j, t })); };

  // địa chỉ e + o, đọc hoặc ghi n byte: kiểm mép (trừ khi đã chắc) rồi trả chữ "[...]"
  const diaChi = (e, o, n) => {
    if (e.k === "i" && Number(e.v) + o + n <= m.memory.min * 65536 && Number(e.v) + o < 2 ** 31) return `[r15 + ${Number(e.v) + o}]`;
    let r = vaoTg(e);
    if (o + n >= 2 ** 31) { const d = xin(false); E(`mov ${r32(d)}, ${o}`); E(`add ${d}, ${r}`); khoa.delete(r); khoa.add(d); r = d; o = 0; e = { k: "r" }; }
    if (!rao && !(e.k === "l" && kiem.get(e.i) >= o + n)) { const d = xin(false); E(`lea ${d}, [${r} + ${o + n}]`); E(`cmp ${d}, r14`); E(`ja ${bay("oob")}`); if (e.k === "l") kiem.set(e.i, o + n); }
    return o ? `[r15 + ${r} + ${o}]` : `[r15 + ${r}]`;
  };
  // trước lệnh gọi: cất mọi thứ nằm trong thanh ghi mà hàm được gọi có thể phá; g: các giá trị đã lấy ra làm đối số
  const truocGoi = L => {
    coGoi = true;
    nx.forEach((e, k) => { if (e.k === "r" || (e.k === "l" && typeof cua[e.i] === "string" && !GIU.includes(cua[e.i]))) cat(k); });
    for (const v of L.song) if (typeof cua[v] === "string" && !GIU.includes(cua[v]) && !sach.has(v)) { xuongO({ k: "l", i: v, t: locals[v] }, oNha[v]); sach.add(v); }
  };
  const sauGoi = L => { khoa.clear(); for (const v of L.song) if (typeof cua[v] === "string" && !GIU.includes(cua[v])) chep(cua[v], { k: "m", o: oNha[v], t: locals[v] }); };
  const layNhieu = n => { const g = []; while (n--) g.unshift(lay()); return g; };
  const goi = (L, g, them, cach, lenh) => {              // cach true: tham số trong thanh ghi; false: trong khung, rdi trỏ tới
    truocGoi(L);
    if (cach) chepNhieu([...choThamSo(L.ty.params).map((r, j) => [r, g[j]]), ...them]);
    else { const c = nx.length; g.forEach((e, j) => xuongO(e, GOC_NX + c + j)); cao = Math.max(cao, c + Math.max(g.length, L.ty.results.length)); chepNhieu(them); E(`lea rdi, ${oRsp(GOC_NX + c)}`); }
    lenh(); sauGoi(L);
    if (cach) L.ty.results.forEach(t => day({ k: "r", r: THUC(t) ? "xmm0" : "rax", t })); else L.ty.results.forEach(t => day({ k: "m", o: GOC_NX + nx.length, t }));
  };
  const goiChung = (L, g, dich, lenh) => { truocGoi(L); chepNhieu(g.map((e, j) => [dich[j], e])); lenh(); sauGoi(L); };
  // khuôn cố định: toán hạng vào đúng các thanh ghi, các thanh ghi trong pha được dùng tự do
  const khuon = (n, dich, pha) => { const g = layNhieu(n); pha.forEach(r => nha1(r, pha)); chepNhieu(g.map((e, j) => [dich[j], e])); khoa.clear(); };
  const hangX = (d, x, t) => { const dv = new DataView(new ArrayBuffer(8)); let v; if (t === "ss") { dv.setFloat32(0, x); v = BigInt(dv.getUint32(0)); } else { dv.setFloat64(0, x); v = dv.getBigUint64(0); } chep(d, { k: "f", v, t: t === "ss" ? F32 : F64 }); };
  const mep = (ss, w, dau) => (!dau ? [-1, false, 2 ** w] : ss === "sd" && w === 32 ? [-(2 ** 31) - 1, false, 2 ** 31] : [-(2 ** (w - 1)), true, 2 ** (w - 1)]);
  const doiVao = (ss, w, dau) => {                       // xmm0 (chắc chắn trong khoảng) -> rax
    if (dau && w === 32) return E(`cvtt${ss}2si eax, xmm0`);
    if (dau || w === 32) { E(`cvtt${ss}2si rax, xmm0`); if (w === 32) E("mov eax, eax"); return; }
    const to = newLabel(), xong = newLabel();
    hangX("xmm1", 2 ** 63, ss); E(`ucomi${ss} xmm0, xmm1`); E(`jae ${to}`); E(`cvtt${ss}2si rax, xmm0`); E(`jmp ${xong}`);
    Lb(to); E(`sub${ss} xmm0, xmm1`); E(`cvtt${ss}2si rax, xmm0`); E("btc rax, 63"); Lb(xong);
  };
  const HET = ["rax", "rcx", "rdx", "xmm0", "xmm1"];

  // a op b, kết quả ở thanh ghi; hv: đổi chỗ được
  const haiNgoi = (lenh, a, b, w, hv, t) => {
    let d = dichDen();
    if (lenh === "add" && b.k === "s") { const x = vaoTg(a); d = d || (a.k === "r" ? x : b.tam ? b.r : xin(false)); E(`lea ${rw(d, w)}, [${x} + ${b.r}*${1 << b.s}]`); return ketQua(d, t); }
    if (hv && laHang(a) && !laHang(b)) [a, b] = [b, a];
    if (lenh === "imul" && b.k === "i" && co32(b.v, w)) { d = d || (a.k === "r" ? a.r : xin(false)); E(`imul ${rw(d, w)}, ${laHang(a) ? rw(vaoTg(a), w) : th(a, w)}, ${BigInt.asIntN(w, b.v)}`); return ketQua(d, t); }
    if (lenh === "sub" && b.k === "i" && co32(-BigInt.asIntN(w, b.v), w)) { lenh = "add"; b = { ...b, v: BigInt.asUintN(w, -b.v) }; }
    let ra = tg(a), rb = tg(b);
    if (!d) d = a.k === "r" ? ra : hv && b.k === "r" ? rb : xin(THUC(t));
    if (d === rb && d !== ra) { if (hv) { [a, b] = [b, a]; [ra, rb] = [rb, ra]; } else { khoa.add(d); d = xin(THUC(t)); } }
    if (lenh === "add" && !THUC(t) && ra && ra !== d && (rb || (b.k === "i" && co32(b.v, w)))) { E(`lea ${rw(d, w)}, [${ra} + ${rb || BigInt.asIntN(w, b.v)}]`); return ketQua(d, t); }
    khoa.add(d); const o = coNho(b, w);
    chep(d, a); E(`${lenh} ${laX(d) ? d : rw(d, w)}, ${o}`); ketQua(d, t);
  };
  const dichBit = (lenh, a, b, w, t) => {
    let d = dichDen();
    if (b.k === "i") {
      const s = Number(b.v & BigInt(w - 1)), L = ds[i + 1];
      if (lenh === "shl" && s >= 1 && s <= 3 && L && L.op === (w === 32 ? 106 : 124) && nx.length) { const r = vaoTg(a); khoa.clear(); day({ k: "s", r, s, t, tam: a.k !== "l" || r !== tg(a) }); return; }
      d = d || (a.k === "r" ? a.r : xin(false)); chep(d, a); if (s) E(`${lenh} ${rw(d, w)}, ${s}`); return ketQua(d, t);
    }
    if (tg(b) !== "rcx") { if (a.k === "r" && a.r === "rcx") { khoa.add("rcx"); const c = xin(false); chep(c, a); a = { k: "r", r: c, t: a.t }; khoa.add(c); khoa.delete("rcx"); } else nha1("rcx"); chep("rcx", b); }
    khoa.add("rcx"); d = d && d !== tg(b) ? d : a.k === "r" ? a.r : xin(false); chep(d, a); E(`${lenh} ${rw(d, w)}, cl`); ketQua(d, t);
  };
  const soSanh = (cc, a, b, w) => {
    if (laHang(a)) { [a, b] = [b, a]; cc = DOI_CHO[cc]; }
    if (laHang(a)) { a = { k: "r", r: vaoTg(a), t: a.t }; }
    if (b.k === "i" && b.v === 0n && tg(a) && (cc === "e" || cc === "ne")) E(`test ${th(a, w)}, ${th(a, w)}`);
    else { const o = coNho(b, w); E(`cmp ${tg(a) || !o.includes("[") ? th(a, w) : rw(vaoTg(a), w)}, ${o}`); }
    raCo(cc);
  };
  const motX = (lenh, t, duoi = "") => { const e = lay(), d = dichDen() || (e.k === "r" ? e.r : xin(true)); if (tg(e) !== d && lenh !== "round") E(`xorps ${d}, ${d}`); E(`${lenh} ${d}, ${th(e)}${duoi}`); ketQua(d, t); };

  const thanN = (op, w, t) => {                          // lệnh số nguyên có cả bản 32 và 64 bit, op theo bản 32 bit
    switch (op) {
      case 103: khuon(1, ["rax"], ["rax", "rcx"]); { const [r, c] = [rw("rax", w), rw("rcx", w)]; E(`mov ${c}, -1`); E(`bsr ${r}, ${r}`); E(`cmovz ${r}, ${c}`); E(`neg ${r}`); E(`add ${r}, ${w - 1}`); } return ketQua("rax", t);
      case 104: khuon(1, ["rax"], ["rax", "rcx"]); { const [r, c] = [rw("rax", w), rw("rcx", w)]; E(`mov ecx, ${w}`); E(`bsf ${r}, ${r}`); E(`cmovz ${r}, ${c}`); } return ketQua("rax", t);
      case 105: { const e = lay(), d = dichDen() || (e.k === "r" ? e.r : xin(false)); E(`popcnt ${rw(d, w)}, ${e.k === "i" ? rw(vaoTg(e), w) : th(e, w)}`); return ketQua(d, t); }
      case 109: case 110: case 111: case 112: {
        const [, b] = nx.slice(-2), dau = op === 109 || op === 111, du = op >= 111, [a, c, dx] = ["rax", "rcx", "rdx"].map(r => rw(r, w)), xong = newLabel(), k = b.k === "i" ? BigInt.asIntN(w, b.v) : null;
        khuon(2, ["rax", "rcx"], ["rax", "rcx", "rdx"]);
        if (k === null || k === 0n) { E(`test ${c}, ${c}`); E(`jz ${bay("div0")}`); }
        if (dau) {
          if (k === null || k === -1n) {                 // chia cho -1: idiv lỗi ở số nhỏ nhất nên xử riêng
            const ok = newLabel(); E(`cmp ${c}, -1`); E(`jne ${ok}`);
            if (du) E("xor edx, edx"); else { if (w === 32) E("cmp eax, 0x80000000"); else { E("movabs rdx, 0x8000000000000000"); E("cmp rax, rdx"); } E(`je ${bay("overflow")}`); E(`neg ${a}`); }
            E(`jmp ${xong}`); Lb(ok);
          }
          E(w === 32 ? "cdq" : "cqo"); E(`idiv ${c}`);
        } else { E("xor edx, edx"); E(`div ${c}`); }
        Lb(xong); return ketQua(du ? "rdx" : "rax", t);
      }
    }
    const [a, b] = layNhieu(2), lenh = HAI[op], L = ds[i + 1];
    if (lenh === "and" && !laHang(a) && L && (L.op === (w === 32 ? 69 : 80) || (w === 32 && (L.op === 13 || L.op === 4)))) { const o = coNho(b, w); E(`test ${b.k === "i" || tg(b) ? th(a, w) : rw(vaoTg(a), w)}, ${o}`); if (L.op === 80) { i++; return raCo("e"); } return raCo("ne"); }
    return op >= 116 ? dichBit(lenh, a, b, w, t) : haiNgoi(lenh, a, b, w, lenh !== "sub", t);
  };
  const thanX = (op, w, t) => {                          // số thực, op theo bản f32 (139..152)
    const ss = w === 32 ? "ss" : "sd", ps = w === 32 ? "ps" : "pd", M = w === 32 ? 0x80000000n : 1n << 63n;
    const matNa = (n, v) => { m.vk.set(n + w, w === 32 ? Array(2).fill(v << 32n | v) : [v, v]); return `xmmword ptr [rip + __vk_${n + w}]`; };
    if (op <= 140) { const e = lay(), d = dichDen() || (e.k === "r" ? e.r : xin(true)); chep(d, e); E(op === 139 ? `and${ps} ${d}, ${matNa("tri", M - 1n)}` : `xor${ps} ${d}, ${matNa("dau", M)}`); return ketQua(d, t); }
    if (op <= 144) return motX("round" + ss, t, ", " + [2, 1, 3, 0][op - 141]);
    if (op === 145) return motX("sqrt" + ss, t);
    if (op <= 149) { const [a, b] = layNhieu(2); return haiNgoi(THUC2[op - 146] + ss, a, b, w, op === 146 || op === 148, t); }
    khuon(2, ["xmm0", "xmm1"], ["xmm0", "xmm1"]);
    if (op === 152) { E(`and${ps} xmm0, ${matNa("tri", M - 1n)}`); E(`and${ps} xmm1, ${matNa("dau", M)}`); E(`or${ps} xmm0, xmm1`); }
    else {                                               // min, max: SSE không theo IEEE với NaN và ±0
      const nan = newLabel(), bang = newLabel(), xong = newLabel(), l = op === 150 ? "min" : "max";
      E(`ucomi${ss} xmm0, xmm1`); E(`jp ${nan}`); E(`je ${bang}`); E(`${l}${ss} xmm0, xmm1`); E(`jmp ${xong}`);
      Lb(bang); E(`${l === "min" ? "or" : "and"}${ps} xmm0, xmm1`); E(`jmp ${xong}`); Lb(nan); E(`add${ss} xmm0, xmm1`); Lb(xong);
    }
    ketQua("xmm0", t);
  };
  const catSo = (ss, w, dau, t) => {                     // cắt số thực ra số nguyên, sai khoảng thì bẫy
    khuon(1, ["xmm0"], HET); const [lo, lay1, hi] = mep(ss, w, dau);
    E(`ucomi${ss} xmm0, xmm0`); E(`jp ${bay("conv")}`); hangX("xmm1", lo, ss); E(`ucomi${ss} xmm0, xmm1`); E(`${lay1 ? "jb" : "jbe"} ${bay("overflow")}`);
    hangX("xmm1", hi, ss); E(`ucomi${ss} xmm0, xmm1`); E(`jae ${bay("overflow")}`); doiVao(ss, w, dau); ketQua("rax", t);
  };
  const catBaoHoa = (ss, w, dau, t) => {
    khuon(1, ["xmm0"], HET); const [lo, lay1, hi] = mep(ss, w, dau), [k0, n, x, xong] = [0, 0, 0, 0].map(newLabel), dat = v => chep("rax", { k: "i", v: BigInt.asUintN(w, v), t });
    E(`ucomi${ss} xmm0, xmm0`); E(`jp ${k0}`); hangX("xmm1", lo, ss); E(`ucomi${ss} xmm0, xmm1`); E(`${lay1 ? "jb" : "jbe"} ${n}`); hangX("xmm1", hi, ss); E(`ucomi${ss} xmm0, xmm1`); E(`jae ${x}`);
    doiVao(ss, w, dau); E(`jmp ${xong}`); Lb(k0); E("xor eax, eax"); E(`jmp ${xong}`); Lb(n); dat(dau ? -(1n << BigInt(w - 1)) : 0n); E(`jmp ${xong}`); Lb(x); dat(dau ? (1n << BigInt(w - 1)) - 1n : (1n << BigInt(w)) - 1n); Lb(xong);
    ketQua("rax", t);
  };
  const chiSoBang = (r, t) => { E(`cmp ${r}, qword ptr [rip + __tsz${t}]`); E(`jae ${bay("table")}`); };

  // vào hàm: tham số tới chỗ của nó, biến còn sống thì bằng 0
  const vaoHam = () => {
    const ts = dau.filter(v => v < type.params.length), khong = dau.filter(v => v >= type.params.length);
    if (reg) { ts.forEach(v => { if (cua[v].nha !== undefined) xuongO({ k: "r", r: cho[v], t: locals[v] }, cua[v].nha); }); chepNhieu(ts.filter(v => typeof cua[v] === "string").map(v => [cua[v], { k: "r", r: cho[v], t: locals[v] }])); }
    else { E(`mov qword ptr ${oRsp(O_ARGP)}, rdi`); E("mov rax, rdi"); ts.forEach(v => { const x = THUC(locals[v]), c = cua[v], d = typeof c === "string" ? c : "rcx", w = RONG(locals[v]); E(`${laX(d) ? (w === 32 ? "movss" : "movsd") : "mov"} ${laX(d) ? d : rw(d, w)}, ${PTR[w]} ptr [rax + ${8 * v}]`); if (c.nha !== undefined) E(`mov qword ptr ${oRsp(c.nha)}, rcx`); }); }
    khong.forEach(v => (typeof cua[v] === "string" ? chep(cua[v], THUC(locals[v]) ? { k: "f", v: 0n, t: locals[v] } : { k: "i", v: 0n, t: I64 }) : E(`mov qword ptr ${oRsp(cua[v].nha)}, 0`)));
  };
  vaoHam();
  let chet = false;
  for (i = 0; i < ds.length; i++) {
    const L = ds[i], op = L.op;
    if (chet && op !== 5 && op !== 11) throw new X64Error("mã chết còn sót");
    switch (op) {
      case 0: E(`jmp ${bay("unreachable")}`); chet = true; break;
      case 1: break;
      case 2: moKhoi(L.c); break;
      case 3: moKhoi(L.c); quen(); L.c.nDau = newLabel(); E(".p2align 4"); Lb(L.c.nDau); break;
      case 4: { const cc = dieuKien(); giuCo = true; moKhoi(L.c); giuCo = false; L.c.nElse = newLabel(); nhayNeu(DAO[cc], L.c.nElse); break; }
      case 5: { const c = L.c; if (!chet) { chuyenDen(c); E(`jmp ${nhanCua(c)}`); } chet = false; Lb(c.nElse); quen(); nx.length = c.cao; c.vao.forEach(day); break; }
      case 11: {
        const c = L.c;
        if (!chet && c.loai !== "vong") chuyenDen(c);
        if (c.loai === "vong") { if (chet) { nx.length = c.cao; c.results.forEach((t, j) => day({ k: "m", o: GOC_NX + c.cao + j, t })); } chet = false; break; }
        if (c.loai === "neu" && !c.coElse) { if (c.params.length) { const ra = nhanCua(c); E(`jmp ${ra}`); Lb(c.nElse); nx.length = c.cao; c.vao.forEach(day); chuyenDen(c); } else Lb(c.nElse); }
        if (c.nCuoi) Lb(c.nCuoi);
        chet = false; quen(); sauKhoi(c); break;
      }
      case 12: chuyenDen(L.c); E(`jmp ${nhanCua(L.c)}`); chet = true; break;
      case 13: { const cc = dieuKien(), l = nhanCua(L.c); if (!khoiCan(L.c)) { nhayNeu(cc, l); break; } const q = newLabel(); nhayNeu(DAO[cc], q); chuyenDen(L.c); E(`jmp ${l}`); Lb(q); break; }
      case 14: {
        const e = lay(), n = L.ds.length - 1, md = L.ds[n];
        const cau = new Map(), toi = c => { if (!khoiCan(c)) return nhanCua(c); if (!cau.has(c)) cau.set(c, newLabel()); return cau.get(c); };
        if (n) { const r = vaoTg(e), b = xin(false), bang = newLabel(); E(`cmp ${r32(r)}, ${n}`); E(`jae ${toi(md)}`); E(`lea ${b}, [rip + ${bang}]`); E(`jmp qword ptr [${b} + ${r}*8]`); m.bangNhay.push(`${bang}:`, ...L.ds.slice(0, n).map(c => `    .quad ${toi(c)}`)); }
        else E(`jmp ${toi(md)}`);
        khoa.clear(); for (const [c, l] of cau) { Lb(l); chuyenDen(c); E(`jmp ${nhanCua(c)}`); }
        chet = true; break;
      }
      case 16: { const cach = quaThanhGhi(L.ty) && L.f >= m.nimp; goi(L, layNhieu(L.ty.params.length), [], cach, () => E(`call ${cach ? "hn" : "f"}${L.f}`)); break; }
      case 17: {
        const e = lay(), cach = quaThanhGhi(L.ty);
        goi(L, layNhieu(L.ty.params.length), [["rax", e]], cach, () => {
          chiSoBang("rax", L.t); E(`lea rcx, [rip + __tab${L.t}]`); E("mov rax, qword ptr [rcx + rax*8]"); E("test rax, rax"); E(`jz ${bay("null")}`);
          E("lea rcx, [rip + __fsig]"); E(`cmp dword ptr [rcx + rax*4 - 4], ${m.canon[L.k]}`); E(`jne ${bay("sig")}`);
          if (cach) { E("lea rcx, [rip + __rtab]"); E("call qword ptr [rcx + rax*8 - 8]"); } else { E("lea rcx, [rip + __ftab]"); E("add rax, rax"); E("call qword ptr [rcx + rax*8 - 16]"); }
        }); break;
      }
      case 26: lay(); khoa.clear(); break;
      case 27: {
        const c = nx[nx.length - 1]; let cc;
        if (c.k === "c" && (c.cc === "feq" || c.cc === "fne")) { nx.pop(); const g = ds[i + 1]; ds[i + 1] = { op: 1 }; raCo(c.cc); ds[i + 1] = g; cc = dieuKien(); } else cc = dieuKien();
        giuCo = true; let [a, b] = layNhieu(2); const t = a.t, w = RONG(t); let d = dichDen();
        if (THUC(t)) {
          if (d && d === tg(b) && d !== tg(a)) { [a, b] = [b, a]; cc = DAO[cc]; }
          d = d || (a.k === "r" ? a.r : xin(true)); khoa.add(d); chep(d, a); const q = newLabel(); nhayNeu(cc, q); chep(d, b); Lb(q);
        } else {
          if (!d ? a.k !== "r" && b.k === "r" : d === tg(b) && d !== tg(a)) { [a, b] = [b, a]; cc = DAO[cc]; }
          d = d || (a.k === "r" ? a.r : xin(false)); khoa.add(d); if (laHang(b)) b = { k: "r", r: vaoTg(b), t }; chep(d, a); E(`cmov${DAO[cc]} ${rw(d, w)}, ${th(b, w)}`);
        }
        giuCo = false; ketQua(d, t); break;
      }
      case 32: day({ k: "l", i: L.i, t: locals[L.i] }); break;
      case 33: case 34: {
        const v = L.i, c = cua[v]; if (L.bo) { if (op === 33) { lay(); khoa.clear(); } break; }
        const e = lay();
        if (!(e.k === "l" && e.i === v)) {
          giaiPhong(c);
          if (typeof c === "string") chep(c, e); else xuongO(e, c.nha);
          kiem.delete(v); sach.delete(v); if (e.k === "l" && kiem.has(e.i)) kiem.set(v, kiem.get(e.i));
        }
        khoa.clear(); if (op === 34) day({ k: "l", i: v, t: locals[v] }); break;
      }
      case 35: { const t = m.globals[L.i].type, d = dichDen() || xin(THUC(t)); E(`${THUC(t) ? (t === F32 ? "movss" : "movsd") : "mov"} ${laX(d) ? d : rw(d, RONG(t))}, ${PTR[RONG(t)]} ptr [rip + __globals + ${8 * L.i}]`); ketQua(d, t); break; }
      case 36: { const e = lay(), w = RONG(e.t), x = THUC(e.t), g = `${PTR[w]} ptr [rip + __globals + ${8 * L.i}]`; if (e.k === "i" && co32(e.v, w)) E(`mov ${g}, ${th(e, w)}`); else { const r = vaoTg(e); E(`${x ? (w === 32 ? "movss" : "movsd") : "mov"} ${g}, ${x ? r : rw(r, w)}`); } khoa.clear(); break; }
      case 37: { const e = lay(), r = e.k === "r" ? e.r : xin(false); chep(r, e); khoa.add(r); chiSoBang(r, L.i); const b = xin(false); E(`lea ${b}, [rip + __tab${L.i}]`); E(`mov ${r}, qword ptr [${b} + ${r}*8]`); ketQua(r, m.tables[L.i].type); break; }
      case 38: { const [e, v] = layNhieu(2), r = vaoTg(e), x = vaoTg(v); chiSoBang(r, L.i); const b = xin(false); E(`lea ${b}, [rip + __tab${L.i}]`); E(`mov qword ptr [${b} + ${r}*8], ${x}`); khoa.clear(); break; }
      case 63: { const d = dichDen() || xin(false); E(`mov ${d}, r14`); E(`shr ${d}, 16`); ketQua(d, I32); break; }
      case 64: goiChung(L, layNhieu(1), ["rax"], () => E("call __grow")); day({ k: "r", r: "rax", t: I32 }); break;
      case 65: day({ k: "i", v: L.v, t: I32 }); break;
      case 66: day({ k: "i", v: L.v, t: I64 }); break;
      case 67: day({ k: "f", v: L.v, t: F32 }); break;
      case 68: day({ k: "f", v: L.v, t: F64 }); break;
      case 69: if (nx[nx.length - 1].k === "c") { raCo(DAO[nx.pop().cc]); break; } soSanh("e", lay(), { k: "i", v: 0n, t: I32 }, 32); break;
      case 80: soSanh("e", lay(), { k: "i", v: 0n, t: I64 }, 64); break;
      case 167: { const e = lay(); if (e.k === "i") { khoa.clear(); day({ k: "i", v: BigInt.asUintN(32, e.v), t: I32 }); break; } const d = dichDen() || (e.k === "r" ? e.r : xin(false)); E(`mov ${r32(d)}, ${th(e, 32)}`); ketQua(d, I32); break; }
      case 173: { const e = nx.pop(); if (e.k === "i") day({ ...e, t: I64 }); else if (tg(e) && e.k === "r") day({ ...e, t: I64 }); else { const d = dichDen() || xin(false); E(`mov ${r32(d)}, ${th(e, 32)}`); ketQua(d, I64); } break; }
      case 172: case 192: case 193: case 194: case 195: case 196: {
        const e = lay(), [n, w, t] = { 172: [32, 64, I64], 192: [8, 32, I32], 193: [16, 32, I32], 194: [8, 64, I64], 195: [16, 64, I64], 196: [32, 64, I64] }[op], d = dichDen() || (e.k === "r" ? e.r : xin(false));
        E(`movsx${n === 32 ? "d" : ""} ${rw(d, w)}, ${e.k === "i" ? rw(vaoTg(e), n) : th(e, n)}`); ketQua(d, t); break;
      }
      case 182: motX("cvtsd2ss", F32); break;
      case 187: motX("cvtss2sd", F64); break;
      case 188: case 189: case 190: case 191: {         // bit giữ nguyên, chỉ đổi loại thanh ghi
        const e = lay(), t = { 188: I32, 189: I64, 190: F32, 191: F64 }[op], w = RONG(t); if (laHang(e)) { khoa.clear(); day({ k: THUC(t) ? "f" : "i", v: e.v, t }); break; }
        const d = dichDen() || xin(THUC(t)), r = tg(e); if (r) E(`mov${w === 32 ? "d" : "q"} ${laX(d) ? d : rw(d, w)}, ${laX(r) ? r : rw(r, w)}`); else E(`${laX(d) ? (w === 32 ? "movss" : "movsd") : "mov"} ${laX(d) ? d : rw(d, w)}, ${th(e, w)}`); ketQua(d, t); break;
      }
      case 208: day({ k: "i", v: 0n, t: I64 }); break;
      case 209: soSanh("e", lay(), { k: "i", v: 0n, t: I64 }, 64); break;
      case 210: day({ k: "i", v: BigInt(L.i + 1), t: I64 }); break;
      case 0xfc: {
        const s = L.sub, dl = n => E(`mov r8, qword ptr [rip + ${n}]`), ba = lenh => goiChung(L, layNhieu(3), ["rdi", "rsi", "rdx"], lenh);
        if (s < 8) catBaoHoa(s & 2 ? "sd" : "ss", s < 4 ? 32 : 64, !(s & 1), s < 4 ? I32 : I64);
        else if (s === 8) ba(() => { E(`lea rcx, [rip + __data${L.i}]`); dl(`__dlen${L.i}`); E("call __minit"); });
        else if (s === 9) E(`mov qword ptr [rip + __dlen${L.i}], 0`);
        else if (s === 10) ba(() => E("call __mcopy"));
        else if (s === 11) ba(() => E("call __mfill"));
        else if (s === 12) ba(() => { E(`lea rcx, [rip + __elem${L.i}]`); dl(`__elen${L.i}`); E(`lea r9, [rip + __tab${L.j}]`); E(`mov r10, qword ptr [rip + __tsz${L.j}]`); E("call __tinit"); });
        else if (s === 13) E(`mov qword ptr [rip + __elen${L.i}], 0`);
        else if (s === 14) ba(() => { E(`lea rcx, [rip + __tab${L.i}]`); dl(`__tsz${L.i}`); E(`lea r9, [rip + __tab${L.j}]`); E(`mov r10, qword ptr [rip + __tsz${L.j}]`); E("call __tcopy"); });
        else if (s === 15) { goiChung(L, layNhieu(2), ["rdx", "rcx"], () => { const [sai, lap, du, xong] = [0, 0, 0, 0].map(newLabel); dl(`__tsz${L.i}`); E("mov rax, r8"); E("add r8, rcx"); E(`cmp r8, ${m.tables[L.i].cap}`); E(`ja ${sai}`); E(`lea r10, [rip + __tab${L.i}]`); E("mov r9, rax"); Lb(lap); E("cmp r9, r8"); E(`jae ${du}`); E("mov qword ptr [r10 + r9*8], rdx"); E("inc r9"); E(`jmp ${lap}`); Lb(sai); E("mov eax, 0xffffffff"); E(`jmp ${xong}`); Lb(du); E(`mov qword ptr [rip + __tsz${L.i}], r8`); Lb(xong); }); day({ k: "r", r: "rax", t: I32 }); }
        else if (s === 16) { const d = xin(false); E(`mov ${d}, qword ptr [rip + __tsz${L.i}]`); ketQua(d, I32); }
        else ba(() => { E(`lea rcx, [rip + __tab${L.i}]`); dl(`__tsz${L.i}`); E("call __tfill"); });
        break;
      }
      default:
        if (NAP[op]) { const [l, c, t] = NAP[op], a = diaChi(lay(), L.o, CO[c]), d = dichDen() || (khoa.clear(), xin(THUC(t))); E(`${l} ${laX(d) ? d : rw(d, op === 53 || (l === "movzx") ? 32 : RONG(t))}, ${c} ptr ${a}`); ketQua(d, t); }
        else if (GHI[op]) { const w = GHI[op], [e, v] = layNhieu(2), s = v.k === "i" && co32(v.v, w) ? th(v, w) : v.k === "f" && co32(v.v, w) ? String(BigInt.asIntN(w, v.v)) : (r => (laX(r) ? r : rw(r, w)))(vaoTg(v)), a = diaChi(e, L.o, w / 8); E(`${laX(s) ? (w === 32 ? "movss" : "movsd") : "mov"} ${PTR[w]} ptr ${a}, ${s}`); khoa.clear(); }
        else if (op >= 70 && op <= 90) { const [a, b] = layNhieu(2), w = op < 80 ? 32 : 64; soSanh(SS[op - (w === 32 ? 70 : 81)], a, b, w); }
        else if (op >= 91 && op <= 102) {                // ucomis: NaN đặt CF = ZF = PF = 1 nên lt, le đổi chỗ rồi dùng a, ae
          let [a, b] = layNhieu(2); const w = op < 97 ? 32 : 64, k = (op - 91) % 6; if (k === 2 || k === 4) [a, b] = [b, a];
          const r = vaoTg(a); E(`ucomi${w === 32 ? "ss" : "sd"} ${r}, ${th(b)}`); raCo(["feq", "fne", "a", "a", "ae", "ae"][k]);
        }
        else if (op >= 103 && op <= 120) thanN(op, 32, I32);
        else if (op >= 121 && op <= 138) thanN(op - 18, 64, I64);
        else if (op >= 139 && op <= 152) thanX(op, 32, F32);
        else if (op >= 153 && op <= 166) thanX(op - 14, 64, F64);
        else if (op >= 168 && op <= 177) { const k = op < 172 ? op - 168 : op - 170; catSo(k & 2 ? "sd" : "ss", k < 4 ? 32 : 64, !(k & 1), k < 4 ? I32 : I64); }
        else if (op >= 178 && op <= 186) {
          const t = op < 183 ? F32 : F64, k = op < 183 ? op - 178 : op - 183, ss = t === F32 ? "ss" : "sd";
          if (k === 3) {                                 // u64 từ 2^63: chia đôi, giữ bit thấp (làm tròn lẻ), rồi nhân đôi
            khuon(1, ["rax"], HET); const to = newLabel(), xong = newLabel(); E("xorps xmm0, xmm0"); E("test rax, rax"); E(`js ${to}`); E(`cvtsi2${ss} xmm0, rax`); E(`jmp ${xong}`);
            Lb(to); E("mov rcx, rax"); E("shr rcx, 1"); E("and eax, 1"); E("or rcx, rax"); E(`cvtsi2${ss} xmm0, rcx`); E(`add${ss} xmm0, xmm0`); Lb(xong); ketQua("xmm0", t);
          } else { const e = lay(), w = k === 0 ? 32 : 64, s = laHang(e) || (k === 1 && !tg(e)) ? rw(vaoTg(e), w) : th(e, w), d = dichDen() || xin(true); E(`xorps ${d}, ${d}`); E(`cvtsi2${ss} ${d}, ${s}`); ketQua(d, t); }
        }
        else throw new X64Error(`mã @${op} chưa hỗ trợ ở bộ dịch nhanh`);
    }
  }
  // khung hàm, vào và ra
  const khung = S * (GOC_NX + cao), P = s => out.push("    " + s);
  out.push("", "    .p2align 4");
  if (reg) {                                             // cách gọi cũ: rdi trỏ tới tham số, kết quả ghi đè lên đó
    out.push(`f${fi}:`); P("push rdi");
    for (let j = type.params.length - 1; j >= 0; j--) { const t = type.params[j], r = cho[j], w = RONG(t); if (r !== "rdi") P(`${laX(r) ? (w === 32 ? "movss" : "movsd") : "mov"} ${laX(r) ? r : rw(r, w)}, ${PTR[w]} ptr [rdi + ${8 * j}]`); }
    const j = cho.indexOf("rdi"); if (j >= 0) P(`mov ${rw("rdi", RONG(type.params[j]))}, ${PTR[RONG(type.params[j])]} ptr [rdi + ${8 * j}]`);
    P(`call hn${fi}`); P("pop rdi");
    if (type.results.length) { const t = type.results[0]; if (t === F32) P("movd eax, xmm0"); P(t === F64 ? "movsd qword ptr [rdi], xmm0" : "mov qword ptr [rdi], rax"); }
    P("ret"); P(".p2align 4"); out.push(`hn${fi}:`);
  } else out.push(`f${fi}:`);
  giu.forEach(r => P(`push ${r}`));
  if (khung) P(`sub rsp, ${khung}`);
  if (coGoi || khung > 4096) { P("cmp rsp, qword ptr [rip + __slim]"); P("jb __trap_stack"); }
  for (const d of dong) out.push(d);
  if (!reg && type.results.length) { P(`mov rdi, qword ptr ${oRsp(O_ARGP)}`); if (type.results.length === 1) { const t = type.results[0]; if (t === F32) P("movd eax, xmm0"); P(t === F64 ? "movsd qword ptr [rdi], xmm0" : "mov qword ptr [rdi], rax"); } else type.results.forEach((t, j) => { P(`mov rax, qword ptr ${oRsp(GOC_NX + j)}`); P(`mov qword ptr [rdi + ${8 * j}], rax`); }); }
  if (khung) P(`add rsp, ${khung}`);
  [...giu].reverse().forEach(r => P(`pop ${r}`)); P("ret");
}

// ---------------- mô-đun ----------------
// opts như src/x64.js, thêm rao: true (chỉ Linux) = giữ chỗ 8 GiB địa chỉ quanh bộ nhớ, chỗ chưa cấp thì chip tự báo lỗi,
// nên khỏi kiểm mép từng lần đọc ghi. Bẫy vẫn ra đúng mã và đúng câu như cũ.
function compile(bytes, opts = {}) {
  let mm = null;
  const rao = !!opts.rao && (opts.os || "linux") === "linux";
  let r;
  try {
    r = X.compile(bytes, { ...opts, dichHam: (m, ci, code, out, nl) => { if (m.wide) throw new X64Error("v128 chưa có ở bộ dịch nhanh"); if (!mm) { mm = m; m.rao = rao; m.bangNhay = []; } dichHam(m, ci, code, out, nl); } });
  } catch (e) { if (e instanceof X64Error && /ở bộ dịch nhanh/.test(e.message)) return { ...X.compile(bytes, opts), nhanh: false }; throw e; }
  if (!mm) return { ...r, nhanh: false };
  let asm = r.asm; const sua = (a, b) => { if (asm.split(a).length !== 2) throw new X64Error("phần chạy đã đổi, không thấy chỗ: " + a.trim()); asm = asm.replace(a, () => b); };
  sua("    sub r12, rax\n", "    sub r12, rax\n    mov qword ptr [rip + __slim], r12\n");
  const cau = mm.imports.map((im, i) => {                // hàm nhập gọi qua bảng: dồn thanh ghi xuống khung rồi gọi cách cũ
    const t = mm.types[mm.funcTypes[i]]; if (!quaThanhGhi(t)) return `hn${i}: ud2`;
    const n = 8 * Math.max(1, t.params.length), c = choThamSo(t.params);
    return [`hn${i}:`, `    sub rsp, ${n}`, ...c.map((g, j) => (t.params[j] === F32 ? `    movd eax, ${g}\n    mov qword ptr [rsp + ${8 * j}], rax` : `    ${laX(g) ? "movsd" : "mov"} qword ptr [rsp + ${8 * j}], ${g}`)), "    mov rdi, rsp", `    call f${i}`,
      ...(t.results.length ? [THUC(t.results[0]) ? `    movsd xmm0, qword ptr [rsp]` : "    mov rax, qword ptr [rsp]"] : []), `    add rsp, ${n}`, "    ret"].join("\n");
  });
  asm += ["    .text", ...cau, "    .data", "    .p2align 3", "__slim:", "    .quad 0", "__rtab:", ...mm.funcTypes.map((t, i) => `    .quad ${i < mm.nimp || quaThanhGhi(mm.types[t]) ? "hn" : "f"}${i}`), ...mm.bangNhay].join("\n") + "\n";
  if (rao && mm.memory) {
    const GIU_CHO = 2n ** 33n + 65536n;
    sua("    lea r15, [rip + __mem]\n", "    call __rao\n");
    sua("    shl rdx, 16\n    mov r14, rdx\n    mov rax, rcx\n    ret\n", "    push rcx\n    shl rdx, 16\n    push rdx\n    push rsi\n    push rdi\n    push r11\n    mov rsi, rdx\n    call __raocap\n    pop r11\n    pop rdi\n    pop rsi\n    pop r14\n    pop rcx\n    mov rax, rcx\n    ret\n");
    asm = asm.replace(/(__mem:\n    \.zero )\d+/, "$116");
    asm += ["    .text", "__rao:",                       // mmap giữ chỗ, mở phần đầu, đặt chỗ bắt SIGSEGV
      "    xor edi, edi", `    movabs rsi, ${GIU_CHO}`, "    xor edx, edx", "    mov r10d, 0x4022", "    mov r8, -1", "    xor r9d, r9d", "    mov eax, 9", "    syscall", "    cmp rax, -4096", "    ja __raohong", "    mov r15, rax",
      "    mov rsi, r14", "    call __raocap", "    mov edi, 11", "    lea rsi, [rip + __raosa]", "    xor edx, edx", "    mov r10d, 8", "    mov eax, 13", "    syscall", "    ret",
      "__raocap:", "    mov rdi, r15", "    mov edx, 3", "    mov eax, 10", "    syscall", "    test rax, rax", "    jnz __raohong", "    ret",
      "__raohong:", "    lea rsi, [rip + __raocau]", "    mov edx, 25", "    mov edi, 2", "    call __write", "    mov edi, 97", "    jmp __exit",
      "__raobat:", "    mov rax, qword ptr [rsi + 16]", "    sub rax, r15", `    movabs rcx, ${GIU_CHO}`, "    cmp rax, rcx", "    jb __trap_oob", "    mov edi, 98", "    jmp __exit",
      "__raove:", "    mov eax, 15", "    syscall",
      "    .data", "    .p2align 3", "__raosa:", "    .quad __raobat, 0x44000004, __raove, 0", "__raocau:", "    .ascii \"wasm: khong xin duoc cho\\n\""].join("\n") + "\n";
  }
  return { ...r, asm, nhanh: true };
}
module.exports = { ...X, compile, RAO: true };
