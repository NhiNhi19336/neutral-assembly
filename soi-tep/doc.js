// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Đọc tệp .wasm lạ mà không chạy nó. Coi mọi byte là do kẻ xấu viết: mọi số đọc vào đều có trần, mọi vòng lặp đều
// ăn ít nhất một byte, không đệ quy, không cấp bộ nhớ theo con số ghi trong tệp. Phần nào hỏng thì ghi lại rồi đọc phần sau.
// Reads an unknown .wasm without running it. Every byte is assumed hostile: all numbers are bounded, every loop
// consumes at least one byte, no recursion, no allocation sized by a number in the file. Broken parts are recorded
// and reading goes on with the next part.
//
// Khác src/tach.js: tach ghép lại được đúng từng byte nên dừng ở chỗ lạ đầu tiên; ở đây cần đọc tiếp và cần vị trí byte.
// Unlike src/tach.js, which must round-trip and so stops at the first unknown thing, this keeps going and keeps offsets.
"use strict";
const BM = require("../src/bang-ma.js");

// Trần: ham, muc, doan, bien lấy theo giới hạn chung của các trình duyệt (WebAssembly JS API, Implementation-defined Limits).
// Caps: ham, muc, doan, bien follow the limits browsers agreed on in the WebAssembly JS API.
const TRAN = { tep: 256 * 1024 * 1024, ham: 7654321, muc: 1000000, doan: 100000, bien: 50000, long: 100000, hong: 1000 };

class Hong { constructor(at, message) { this.at = at; this.message = message; } }   // không ghi dấu vết ngăn xếp: tệp phá ném cả triệu lần / no stack trace, a hostile file throws millions

// Lệnh sau bản 2.0 không có mã @. Chỉ ghi cách bước qua toán hạng, để kẻ giấu mã không chặn được bằng một lệnh lạ.
// Post-2.0 instructions have no @ code. Only their operand shapes, so one new instruction cannot hide a whole function.
const SAU_2 = { 0x06: "bt", 0x07: "lbl", 0x08: "lbl", 0x09: "lbl", 0x0A: null, 0x12: "fn", 0x13: "ci", 0x14: "lbl", 0x15: "lbl",
  0x18: "lbl", 0x19: null, 0x1F: "try", 0xD3: null, 0xD4: null, 0xD5: "lbl", 0xD6: "lbl" };
const MOT = [], HAI = { 0xFC: [], 0xFD: [] };
for (const o of BM.OPS) (o.sub === undefined ? MOT : HAI[o.code])[o.sub === undefined ? o.code : o.sub] = o;
for (const [k, imm] of Object.entries(SAU_2)) MOT[k] = { code: +k, key: String(+k), at: null, ref: "0x" + (+k).toString(16), imm };
const sau2 = (code, sub, imm) => ({ code, sub, key: `${code}:${sub}`, at: null, ref: `0x${code.toString(16)} ${sub}`, imm });

function May(b) {                                     // con trỏ đọc có trần / a bounded cursor
  const m = { b, p: 0, het: b.length };
  const hong = msg => { throw new Hong(m.p, msg); };
  m.hong = hong;
  m.u8 = () => m.p < m.het ? b[m.p++] : hong("hết dữ liệu");
  m.dem = tran => { const n = m.u32(); return n <= tran ? n : hong(`khai ${n} mục, quá trần ${tran}`); };
  m.buoc = n => { if (n > m.het - m.p) hong(`cần ${n} byte, chỉ còn ${m.het - m.p}`); m.p += n; };
  m.u32 = () => {
    let v = 0, k = 1, c;
    for (let i = 0; i < 5; i++, k *= 128) { c = m.u8(); v += (c & 127) * k; if (c < 128) return v < 4294967296 ? v : hong("số quá 32 bit"); }
    return hong("số LEB128 dài quá 5 byte");
  };
  m.u64 = () => { let v = 0, k = 1, c; for (let i = 0; i < 10; i++, k *= 128) { c = m.u8(); v += (c & 127) * k; if (c < 128) return v; } return hong("số LEB128 dài quá 10 byte"); };   // độ lệch, chỉ cần đúng tới 2^53
  m.sleb = bits => {                                  // số có dấu; quá 49 bit thì trả BigInt / signed, BigInt past 49 bits
    const s = m.p; let c, n = 0, v = 0;
    do { c = m.u8(); if (n < 7) v += (c & 127) * 2 ** (7 * n); n++; } while (c > 127 && n < 10);
    if (c > 127 || n > Math.ceil(bits / 7)) hong(`số LEB128 dài quá ${Math.ceil(bits / 7)} byte`);
    if (n <= 7) return c & 64 ? v - 2 ** (7 * n) : v;
    let w = 0n; for (let i = 0; i < n; i++) w |= BigInt(b[s + i] & 127) << BigInt(7 * i);
    return BigInt.asIntN(64, c & 64 ? w - (1n << BigInt(7 * n)) : w);
  };
  m.ten = () => { const n = m.u32(), s = m.p; m.buoc(n); return { at: s, n, s: Buffer.from(b.buffer, b.byteOffset + s, Math.min(n, 1000)).toString("utf8") }; };
  m.kieu = () => { const t = m.u8(); if (t === 0x63 || t === 0x64) m.sleb(33); return t; };   // kiểu có thể là tham chiếu sau 2.0
  m.gioiHan = () => { const f = m.u8(); if (f > 7) hong(`cờ giới hạn ${f} lạ`); const lon = () => f & 4 ? m.u64() : m.u32(); const min = lon(); return { min, max: f & 1 ? lon() : null, chung: !!(f & 2) }; };
  return m;
}

// Đọc một lệnh tại m.p. Trả bảng mã; toán hạng để ở m.a (và m.a2). / Reads one instruction; operands left in m.a, m.a2.
function lenh(m) {
  const at = m.p, c = m.u8(); let o = MOT[c];
  m.a = m.a2 = undefined;
  if (!o) {
    if (c !== 0xFC && c !== 0xFD && c !== 0xFE) { m.p = at; m.hong(`byte lệnh 0x${c.toString(16)} không có trong bảng mã`); }
    const k = m.u32();
    o = c === 0xFE ? (k <= 0x4E ? sau2(c, k, k === 3 ? "z" : "mem") : null) : HAI[c][k] || (c === 0xFD && k >= 256 && k < 512 ? sau2(c, k, null) : null);
    if (!o) { m.p = at; m.hong(`lệnh 0x${c.toString(16)} ${k} không có trong bảng mã`); }
  }
  switch (o.imm) {
    case null: break;
    case "bt": { const t = m.b[m.p]; if (t === 0x63 || t === 0x64) m.kieu(); else m.a = m.sleb(33); break; }
    case "brt": { const n = m.u32(); if (n > m.het - m.p) m.hong(`bảng nhảy ${n} nhãn dài hơn thân hàm`); m.a = n; m.nhan = []; for (let i = 0; i <= n; i++) m.nhan.push(m.u32()); break; }
    case "mem": case "ml": { const al = m.u32(); m.a = al & 63; if (al & 64) m.u32(); m.a2 = m.u64(); if (o.imm === "ml") m.u8(); break; }
    case "zz": case "ci": case "et": case "tt": case "dz": m.a = m.u32(); m.a2 = m.u32(); break;
    case "vt": for (let n = m.u32(); n--;) m.kieu(); break;
    case "rt": m.a = m.sleb(33); break;
    case "try": m.a = m.sleb(33); for (let n = m.u32(); n--;) { const k = m.u8(); if (k > 3) m.hong("try_table lạ"); if (k < 2) m.u32(); m.u32(); } break;
    case "i32": m.a = m.sleb(32); break;
    case "i64": m.a = m.sleb(64); break;
    case "f32": m.buoc(4); break;
    case "f64": m.buoc(8); break;
    case "v16": case "shf": m.buoc(16); break;
    case "ln": m.a = m.u8(); break;
    default: m.a = m.u32();                            // lbl fn loc glb z tbl dat elm
  }
  return o;
}

// doc(byte, { ham(i, at), lenh(o, at, m, sâu), xong(i, at, m) }) -> mô-đun; ba hàm khách đều tùy chọn / visitors optional
function doc(b, khach = {}) {
  const m = May(b), r = { co: b.length, hong: [], soHong: 0, phan: [], kieu: [], kieuHam: [], toanCuc: [], phanTu: [], viTri: [], nhap: [], xuat: [], boNho: [], duLieu: [], tenHam: new Map(), khoiDong: null, soHam: 0, soNhapHam: 0, than: 0, docTron: 0, soLenh: 0, sau2: 0 };
  const ghi = (at, msg) => { if (r.soHong++ < TRAN.hong) r.hong.push({ at, msg }); };
  if (b.length < 8 || b.readUInt32LE(0) !== 0x6D736100) { ghi(0, "không phải tệp WebAssembly"); return r; }
  if (b.readUInt32LE(4) !== 1) { ghi(4, "không phải mô-đun phiên bản 1 (có thể là component)"); return r; }
  const thu = f => { try { f(); return true; } catch (e) { if (!(e instanceof Hong)) throw e; ghi(e.at, e.message); return false; } };
  const bieuThuc = (ma = 0x41) => { let o, dau; do { o = lenh(m); if (dau === undefined) dau = o.code === ma ? m.a : null; } while (o.key !== "11"); return dau; };
  const PHAN = {
    0: ph => { const t = m.ten(); ph.ten = t.s; ph.noiDung = m.p; if (t.s === "name") thu(() => { while (m.p < ph.het) { const id = m.u8(), n = m.u32(), s = m.p; m.buoc(n); if (id !== 1) continue; const e = m.p, h = m.het; m.p = s; m.het = e; for (let k = m.dem(TRAN.muc); k--;) { const i = m.u32(); r.tenHam.set(i, m.ten().s); } m.p = e; m.het = h; } }); },
    1: () => { for (let n = m.dem(TRAN.muc); n--;) { if (m.u8() !== 0x60) { m.p--; m.hong("kiểu không phải hàm (sau 2.0)"); } const k = () => { const v = []; for (let j = m.dem(1000); j--;) v.push(m.kieu()); return v; }; r.kieu.push({ vao: k(), ra: k() }); } },
    2: () => { for (let n = m.dem(TRAN.muc); n--;) { const at = m.p, mo = m.ten().s, ten = m.ten().s, loai = m.u8(); const x = { at, mo, ten, loai };
      if (loai === 0) { r.kieuHam.push(m.u32()); x.i = r.soNhapHam++; } else if (loai === 1) { m.kieu(); m.gioiHan(); } else if (loai === 2) r.boNho.push(m.gioiHan()); else if (loai === 3) { r.toanCuc.push({ t: m.kieu(), doi: m.u8(), dau: null }); } else if (loai === 4) { m.u8(); m.u32(); } else m.hong(`loại nhập ${loai} lạ`);
      r.nhap.push(x); } },
    3: () => { const n = m.dem(TRAN.muc); for (let i = 0; i < n; i++) r.kieuHam.push(m.u32()); r.soHam = n; },
    5: () => { for (let n = m.dem(100); n--;) r.boNho.push(m.gioiHan()); },
    6: () => { for (let n = m.dem(TRAN.muc); n--;) r.toanCuc.push({ t: m.kieu(), doi: m.u8(), dau: bieuThuc() }); },
    7: () => { for (let n = m.dem(TRAN.muc); n--;) { const ten = m.ten().s, loai = m.u8(); r.xuat.push({ ten, loai, i: m.u32() }); } },
    8: () => { const at = m.p; r.khoiDong = { at, i: m.u32() }; },
    9: () => { for (let n = m.dem(TRAN.muc); n--;) { const f = m.u32(); if (f > 7) m.hong(`đoạn phần tử dạng ${f} lạ`); const d = { bang: 0, dau: null, ham: [] };
      if (!(f & 1)) { if (f & 2) d.bang = m.u32(); d.dau = bieuThuc(); }
      if (f & 3) f & 4 ? m.kieu() : m.u8();
      for (let k = m.dem(m.het - m.p); k--;) d.ham.push(f & 4 ? bieuThuc(0xD2) : m.u32()); r.phanTu.push(d); } },
    10: () => { const n = m.dem(TRAN.muc); r.than = n; if (n !== r.soHam) ghi(m.p, `${n} thân hàm nhưng khai ${r.soHam} hàm`);
      for (let i = 0; i < n; i++) { const co = m.u32(), s = m.p; m.buoc(co); const e = m.p, h = m.het; m.p = s; m.het = e; r.viTri.push([s, e]);
        if (thu(() => than(i + r.soNhapHam, s, co))) r.docTron++;
        m.p = e; m.het = h; } },
    11: () => { for (let n = m.dem(TRAN.doan); n--;) { const at = m.p, f = m.u32(); if (f > 2) m.hong(`đoạn dữ liệu dạng ${f} lạ`); if (f === 2) m.u32(); const dau = f === 1 ? null : bieuThuc(); const co = m.u32(), s = m.p; m.buoc(co); r.duLieu.push({ at, dau, tu: s, den: m.p }); } },
  };
  function than(i, s, co) {
    if (co > TRAN.ham) m.hong(`thân hàm ${co} byte, quá trần ${TRAN.ham} của máy chạy`);
    if (khach.ham) khach.ham(i, s);
    for (let n = m.dem(TRAN.bien); n--;) { m.u32(); m.kieu(); }
    let sau = 1;
    while (sau) {
      const at = m.p, o = lenh(m), k = o.code;
      r.soLenh++; if (!o.at) r.sau2++;
      if (k === 2 || k === 3 || k === 4 || k === 6 || k === 0x1F) { if (++sau > TRAN.long) m.hong(`lồng quá ${TRAN.long} tầng`); }
      else if (k === 11 || k === 0x18) sau--;
      if (khach.lenh) khach.lenh(o, at, m, sau);
    }
    if (m.p !== m.het) m.hong("còn byte thừa sau lệnh kết của hàm");
    if (khach.xong) khach.xong(i, s, co);
  }
  m.p = 8;
  while (m.p < b.length) {
    const at = m.p; let id, co; m.het = b.length;
    if (!thu(() => { id = m.u8(); co = m.u32(); })) break;
    const ph = { id, at, tu: m.p, co, het: Math.min(m.p + co, b.length) }; r.phan.push(ph);
    if (r.phan.length > TRAN.doan) { ghi(at, `quá ${TRAN.doan} phần`); break; }
    if (id > 13) ghi(at, `phần số ${id} không có trong đặc tả`);
    if (m.p + co > b.length) ghi(at, `phần ${id} khai ${co} byte, tệp chỉ còn ${b.length - m.p}`);
    m.het = ph.het;
    if (PHAN[id] && thu(() => PHAN[id](ph)) && id && m.p !== ph.het) ghi(m.p, `phần ${id} thừa ${ph.het - m.p} byte`);
    m.p = ph.het;
  }
  if (!r.phan.some(p => p.id === 10) && r.soHam) ghi(b.length, `khai ${r.soHam} hàm nhưng không có phần mã`);
  return r;
}

module.exports = { doc, lenh, May, Hong, TRAN };
