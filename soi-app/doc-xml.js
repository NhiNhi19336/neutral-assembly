// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// XML đã biên dịch của Android: dạng nhị phân trong APK, dạng protobuf trong AAB. Cả hai ra cùng một cây { ten, tt, con }.
// Android compiled XML: binary in an APK, protobuf in an AAB. Both become the same tree { ten, tt, con }.
"use strict";
const { Quy } = require("./doc-zip.js");
// Android nhận thuộc tính theo số hiệu, không theo chữ; tệp cố ý phá hay ghi chữ sai. / Android goes by attribute id, not by its text.
const SO_HIEU = {
  0x01010003: "name", 0x01010006: "permission", 0x01010007: "readPermission", 0x01010008: "writePermission", 0x01010009: "protectionLevel", 0x0101000b: "sharedUserId", 0x0101000e: "enabled", 0x0101000f: "debuggable",
  0x01010010: "exported", 0x01010018: "authorities", 0x01010027: "scheme", 0x01010028: "host", 0x01010202: "targetActivity", 0x0101020c: "minSdkVersion", 0x0101021b: "versionCode", 0x0101021c: "versionName",
  0x01010270: "targetSdkVersion", 0x01010271: "maxSdkVersion", 0x01010272: "testOnly", 0x01010280: "allowBackup", 0x010104ec: "usesCleartextTraffic", 0x01010527: "networkSecurityConfig",
};

function docAxml(b) {
  if (b.length < 8 || b.readUInt16LE(0) !== 3) throw new Error("không phải XML nhị phân của Android");
  let p = b.readUInt16LE(2), pool = null, soHieu = [], goc = null; const ngan = [], quy = new Quy(b.length * 4 + 1e6, "chữ trong XML");
  const chu = i => {
    if (i === 0xFFFFFFFF || !pool || i >= pool.n) return "";
    let q = pool.tu + b.readUInt32LE(pool.bang + i * 4), n;
    if (pool.utf8) { q += b[q] & 0x80 ? 2 : 1; n = b[q++]; if (n & 0x80) n = (n & 0x7F) << 8 | b[q++]; quy.dung(n + 1); return b.toString("utf8", q, q + n); }
    n = b.readUInt16LE(q); q += 2; if (n & 0x8000) { n = (n & 0x7FFF) << 16 | b.readUInt16LE(q); q += 2; }
    quy.dung(n * 2 + 1); return b.toString("utf16le", q, q + n * 2);
  };
  while (p + 8 <= b.length) {
    const k = b.readUInt16LE(p), dau = b.readUInt16LE(p + 2), co = b.readUInt32LE(p + 4);
    if (co < 8 || p + co > b.length) throw new Error(`khúc XML ở byte ${p} có cỡ sai`);
    if (k === 1 && !pool) pool = { n: b.readUInt32LE(p + 8), utf8: !!(b.readUInt32LE(p + 16) & 0x100), tu: p + b.readUInt32LE(p + 20), bang: p + dau };
    else if (k === 0x180) for (let q = p + dau; q + 4 <= p + co; q += 4) soHieu.push(b.readUInt32LE(q));
    else if (k === 0x102) {
      const q = p + dau, x = { ten: chu(b.readUInt32LE(q + 4)), tt: {}, con: [] }, tu = q + b.readUInt16LE(q + 8), buoc = b.readUInt16LE(q + 10), n = b.readUInt16LE(q + 12);
      if (n && buoc < 20) throw new Error("bước thuộc tính sai"); quy.dung(n);
      for (let i = 0; i < n; i++) {
        const a = tu + i * buoc, it = b.readUInt32LE(a + 4), kieu = b[a + 15], v = b.readUInt32LE(a + 16);
        x.tt[SO_HIEU[soHieu[it]] || chu(it)] = kieu === 3 ? chu(v) : kieu === 0x12 ? v !== 0 : kieu === 0x10 ? v | 0 : kieu === 1 ? "@0x" + v.toString(16) : kieu === 0x11 ? v : chu(b.readUInt32LE(a + 8)) || `(${kieu}) ${v}`;
      }
      if (ngan.length) ngan[ngan.length - 1].con.push(x); else goc = goc || x;
      ngan.push(x);
    } else if (k === 0x103) ngan.pop();
    p += co;
  }
  if (!goc) throw new Error("XML không có phần tử nào");
  return goc;
}

// Protobuf: số trường lấy từ Resources.proto của AAPT2. / Field numbers from AAPT2's Resources.proto.
function truong(b, tu, den, f) {
  const v = () => { let r = 0n; for (let i = 0n; i < 70n; i += 7n) { if (tu >= den) throw new Error("protobuf bị cắt"); const x = b[tu++]; r |= BigInt(x & 0x7F) << i; if (x < 128) return Number(BigInt.asIntN(64, r)); } throw new Error("số protobuf quá dài"); };
  while (tu < den) {
    const t = v(), k = t & 7, so = Math.floor(t / 8);
    if (k === 0) f(so, v());
    else if (k === 2) { const n = v(); if (n < 0 || tu + n > den) throw new Error("protobuf bị cắt"); f(so, null, tu, tu + n); tu += n; }
    else if (k === 5) tu += 4; else if (k === 1) tu += 8; else throw new Error("protobuf kiểu lạ");
  }
}
function docProto(b) {
  const chu = (a, z) => b.toString("utf8", a, z);
  const nut = (a, z, sau) => {
    if (sau > 100) throw new Error("XML lồng quá sâu");
    let kq = null;
    truong(b, a, z, (so, _, a1, z1) => { if (so !== 1 || a1 === undefined) return;
      kq = { ten: "", tt: {}, con: [] };
      truong(b, a1, z1, (s, _, a2, z2) => {
        if (a2 === undefined) return;
        if (s === 3) kq.ten = chu(a2, z2);
        else if (s === 5) { const c = nut(a2, z2, sau + 1); if (c) kq.con.push(c); }
        else if (s === 4) {
          let ten = "", gt = "", id = 0, bien;
          truong(b, a2, z2, (t, v, a3, z3) => {
            if (t === 2 && a3) ten = chu(a3, z3); else if (t === 3 && a3) gt = chu(a3, z3); else if (t === 5) id = v;
            else if (t === 6 && a3) truong(b, a3, z3, (u, _, a4, z4) => { if (u === 1 && a4) { bien = "@"; truong(b, a4, z4, (w, v, a5, z5) => { if (w === 3 && a5) bien = "@" + chu(a5, z5); else if (w === 2 && bien === "@") bien = "@0x" + v.toString(16); }); }
              else if (u === 7 && a4) truong(b, a4, z4, (w, v) => { if (w === 8) bien = !!v; else if (w === 6 || w === 7) bien = v; }); });
          });
          kq.tt[SO_HIEU[id] || ten] = bien !== undefined ? bien : gt === "true" ? true : gt === "false" ? false : gt;
        }
      });
      // proto3 bỏ trường bằng 0, nên "false" chỉ còn trong chữ gốc. / proto3 drops zero fields; "false" survives in the raw text.
    });
    return kq;
  };
  const g = nut(0, b.length, 0); if (!g) throw new Error("không phải XML protobuf"); return g;
}
const docXml = b => b.length > 4 && b.readUInt16LE(0) === 3 && b.readUInt16LE(2) === 8 ? docAxml(b) : docProto(b);
const tim = (x, ten, r = []) => { for (const c of x.con) { if (c.ten === ten) r.push(c); tim(c, ten, r); } return r; };
module.exports = { docXml, docAxml, docProto, tim };
