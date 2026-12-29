// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Đọc zip trong bộ nhớ, không ghi gì ra đĩa. Mọi số trong tệp đều coi là có thể nói dối.
// Reads a zip in memory, writes nothing to disk. Every number in the file may be a lie.
"use strict";
const zlib = require("zlib");
const MB = 1 << 20;
// Trần: cả tệp, một mục giải nén, tổng giải nén. / Caps: the file, one inflated entry, all inflated entries.
const TRAN = { tep: 500 * MB, muc: 192 * MB, tong: 1024 * MB };

// Quỹ công việc: tệp phá có thể trỏ nhiều mục vào cùng một chỗ để bắt đọc lại mãi. / A work budget against files that make a reader loop.
class Quy { constructor(n, viec) { this.con = n; this.viec = viec; } dung(n) { if ((this.con -= n) < 0) throw new Error(`quá trần ${this.viec}, dừng`); } }

function docZip(b) {
  let e = -1;
  for (let i = b.length - 22, day = Math.max(0, b.length - 65557); i >= day; i--) if (b.readUInt32LE(i) === 0x06054b50 && i + 22 + b.readUInt16LE(i + 20) <= b.length) { e = i; break; }
  if (e < 0) throw new Error("không thấy phần cuối của zip");
  const n = b.readUInt16LE(e + 10), cdCo = b.readUInt32LE(e + 12), cd = b.readUInt32LE(e + 16);
  if (n === 0xFFFF || cd === 0xFFFFFFFF) throw new Error("zip64, chưa đọc được");
  if (cd + cdCo > e) throw new Error("mục lục zip nằm ngoài tệp");
  const muc = [], la = new Map(), thay = new Set(), ghi = (loai, ten) => { const v = la.get(loai) || la.set(loai, []).get(loai); v.push(ten); };
  const quy = new Quy(16 * MB, "tên tệp trong zip");
  let p = cd;
  for (let k = 0; k < n; k++) {
    if (p + 46 > e || b.readUInt32LE(p) !== 0x02014b50) { ghi("mục lục đứt giữa chừng", `mục ${k}/${n}`); break; }
    const dai = b.readUInt16LE(p + 28), ten = b.toString("utf8", p + 46, Math.min(p + 46 + dai, e)), co = { ten, co: b.readUInt32LE(p + 24), nen: b.readUInt32LE(p + 20), kieu: b.readUInt16LE(p + 10), tu: -1, co_: b.readUInt16LE(p + 8) };
    quy.dung(dai);
    const lh = b.readUInt32LE(p + 42);
    p += 46 + dai + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32);
    if (thay.has(ten)) ghi("hai mục trùng tên", ten); thay.add(ten);
    if (/(^|[/\\])\.\.([/\\]|$)|^[/\\]|^[A-Za-z]:|\0/.test(ten)) ghi("tên muốn thoát ra ngoài thư mục", ten);
    if (dai > 255) ghi("tên dài hơn 255 byte, quá mức Android", `${ten.slice(0, 40)}…`);
    muc.push(co);
    if (lh + 30 > b.length || b.readUInt32LE(lh) !== 0x04034b50) { ghi("mục không có phần đầu", ten); continue; }
    const d2 = b.readUInt16LE(lh + 26); co.tu = lh + 30 + d2 + b.readUInt16LE(lh + 28);
    if (b.toString("utf8", lh + 30, lh + 30 + d2) !== ten) ghi("tên ở phần đầu khác tên trong mục lục", ten);
    if ((b.readUInt16LE(lh + 6) | co.co_) & 1) ghi("mục đánh dấu là mã hóa", ten);
    if (co.kieu !== 0 && co.kieu !== 8) ghi("kiểu nén lạ", ten);
    else if (b.readUInt16LE(lh + 8) !== co.kieu) ghi("kiểu nén ghi hai nơi khác nhau", ten);
  }
  // Mục chồng lên nhau: kiểu bom zip của Fifield. / Overlapping entries, as in Fifield's zip bomb.
  const xep = muc.filter(m => m.tu >= 0).sort((x, y) => x.tu - y.tu);
  for (let i = 1; i < xep.length; i++) if (xep[i - 1].tu + xep[i - 1].nen > xep[i].tu) ghi("mục chồng lên nhau", xep[i].ten);
  return { muc, la: [...la].map(([loai, v]) => ({ loai, so: v.length, viDu: v.slice(0, 3) })), cd, e, quy: new Quy(TRAN.tong, "tổng dữ liệu giải nén") };
}

function giai(b, z, m) {
  if (m.tu < 0) throw new Error("không có phần đầu");
  // Kiểu nén bịa là mẹo làm công cụ soi bỏ cuộc, trong khi Android vẫn cài: thử giải nén, không được thì coi như chưa nén.
  // A made-up method stops inspection tools while Android still installs the app: try inflate, else read as stored.
  if (m.kieu !== 0 && m.kieu !== 8) { try { return giai(b, z, { ...m, kieu: 8 }); } catch (e) { if (/quá trần/.test(e.message)) throw e; return giai(b, z, { ...m, kieu: 0 }); } }
  const nen = m.kieu === 0 ? m.co : m.nen;
  if (m.tu + nen > b.length) throw new Error("dữ liệu bị cắt");
  if (m.co > TRAN.muc) throw new Error("mục quá lớn");
  z.quy.dung(m.co);
  const v = b.subarray(m.tu, m.tu + nen);
  if (m.kieu === 0) return v;
  let r; try { r = zlib.inflateRawSync(v, { maxOutputLength: Math.max(1, m.co) }); }                       // không bao giờ ra quá cỡ đã khai / never more than declared
  catch { throw new Error("không giải nén được: dữ liệu hỏng hoặc khai sai cỡ"); }
  if (r.length !== m.co) throw new Error("cỡ giải nén khác cỡ đã khai");
  return r;
}
// Lỗi của Node đổi ra lời thường. / Node errors in plain words.
const loi = e => !(e instanceof RangeError) ? e.message : /call stack/.test(e.message) ? "lồng quá sâu, dừng" : "số trong tệp chỉ ra ngoài tệp";
module.exports = { docZip, giai, loi, Quy, TRAN };
