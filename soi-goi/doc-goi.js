// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Đọc một gói thành bảng "tên tệp → byte": .tgz, .tar, .zip, .vsix, .xpi, .crx, hoặc thư mục đã cài. Không ghi gì ra đĩa.
// Reads a package into a "file name → bytes" table: archives or an installed folder. Writes nothing to disk.
"use strict";
const fs = require("fs"), path = require("path"), zlib = require("zlib"), { docZip, giai, loi, Quy, TRAN } = require("../soi-app/doc-zip.js");
const chuoi = (b, p, n) => { const e = b.indexOf(0, p); return b.toString("utf8", p, e < 0 || e > p + n ? p + n : e); };

// tar: mỗi tệp một khối đầu 512 byte. Tên dài nằm ở mục phụ kiểu "x" (pax) hoặc "L" (GNU). / Long names live in helper entries.
function docTar(b, dat, la) {
  let p = 0, dai = null;
  while (p + 512 <= b.length) {
    if (!b[p]) { p += 512; continue; }
    const o = chuoi(b, p + 124, 12).trim(), co = b[p + 124] & 0x80 ? Number(b.readBigUInt64BE(p + 128)) : parseInt(o || "0", 8), kieu = String.fromCharCode(b[p + 156] || 48), tu = p + 512;
    let tong = 256; for (let i = 0; i < 512; i++) if (i < 148 || i > 155) tong += b[p + i];
    if (parseInt(chuoi(b, p + 148, 8), 8) !== tong || !(co >= 0) || tu + co > b.length) throw new Error(`tar hỏng ở byte ${p}`);
    const d = b.subarray(tu, tu + co); p = tu + Math.ceil(co / 512) * 512;
    if (kieu === "x") { for (let i = 0; i < d.length;) { const n = parseInt(chuoi(d, i, 20), 10); if (!(n > 0)) break; const m = /^\d+ path=([^]*)\n$/.exec(d.toString("utf8", i, i + n)); if (m) dai = m[1]; i += n; } continue; }
    if (kieu === "L") { dai = chuoi(d, 0, d.length); continue; }
    if (kieu === "g") continue;
    const dau = b.toString("latin1", tu - 512 + 257, tu - 512 + 263) === "ustar\0" ? chuoi(b, tu - 512 + 345, 155) : "", ten = dai ?? (dau ? dau + "/" : "") + chuoi(b, tu - 512, 100); dai = null;
    if (kieu === "1" || kieu === "2") la.push(["liên kết tới tệp khác", `${ten} tới ${chuoi(b, tu - 512 + 157, 100)}`]); else if ("07".includes(kieu)) dat(ten, d);
  }
}

function docThuMuc(goc, dat, la) {
  const quy = new Quy(TRAN.tong, "tổng dữ liệu"), di = t => { for (const e of fs.readdirSync(path.join(goc, t), { withFileTypes: true })) { const u = t ? t + "/" + e.name : e.name;
    if (e.isSymbolicLink()) la.push(["liên kết tới tệp khác", u]); else if (e.isDirectory()) { if (e.name !== ".git") di(u); } else if (e.isFile()) { const f = path.join(goc, u); quy.dung(fs.statSync(f).size); dat(u, fs.readFileSync(f)); } } };
  di("");
}

function docGoi(f) {
  const tep = new Map(), la = [], hong = [], dat = (ten, d) => { if (ten.length > 4096) throw new Error("tên tệp quá dài"); ten = ten.replace(/^(\.\/)+/, ""); if (/(^|[/\\])\.\.([/\\]|$)|^[/\\]|^[A-Za-z]:/.test(ten)) la.push(["tên muốn thoát ra ngoài thư mục", ten]); if (tep.has(ten)) la.push(["hai mục trùng tên", ten]); tep.set(ten, d); };
  let thu = false;
  if (!Buffer.isBuffer(f) && fs.statSync(f).isDirectory()) { docThuMuc(f, dat, la); thu = true; }
  else {
    let b = Buffer.isBuffer(f) ? f : fs.statSync(f).size > TRAN.tep ? (() => { throw new Error("tệp quá lớn"); })() : fs.readFileSync(f);
    if (b.toString("latin1", 0, 4) === "Cr24") b = b.subarray(b.readUInt32LE(4) === 2 ? 16 + b.readUInt32LE(8) + b.readUInt32LE(12) : 12 + b.readUInt32LE(8));      // vỏ .crx của Chrome
    if (b[0] === 0x1f && b[1] === 0x8b) { try { b = zlib.gunzipSync(b, { maxOutputLength: TRAN.tong }); } catch (e) { throw new Error(e.code === "ERR_BUFFER_TOO_LARGE" ? "giải nén quá trần, dừng" : "gzip hỏng"); } docTar(b, dat, la); }
    else if (b.readUInt32LE(0) === 0x04034b50) { const z = docZip(b); for (const x of z.la) la.push([x.loai, x.viDu.join(", ")]); for (const m of z.muc) if (!m.ten.endsWith("/")) try { dat(m.ten, giai(b, z, m)); } catch (e) { if (/quá trần/.test(e.message)) throw e; hong.push(`${m.ten}: ${loi(e)}`); } }
    else if (b.length >= 512 && b.toString("latin1", 257, 262) === "ustar") docTar(b, dat, la);
    else throw new Error("không phải .tgz, .tar, .zip, .vsix, .xpi, .crx hay thư mục");
  }
  // Bỏ thư mục bọc ngoài: npm luôn bỏ tầng đầu, .vsix để mã trong extension/. / Drop the wrapping folder.
  const ten = [...tep.keys()], dau = ten[0]?.split("/")[0] + "/", boc = thu ? "" : tep.has("extension/package.json") ? "extension/" : ten.length && !tep.has("package.json") && !tep.has("manifest.json") && ten.every(t => t.startsWith(dau)) ? dau : "";
  return { tep: boc ? new Map([...tep].map(([t, d]) => [t.startsWith(boc) ? t.slice(boc.length) : "../" + t, d])) : tep, la, hong };
}
module.exports = { docGoi };
