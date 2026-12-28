// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Tự dựng tệp mẫu vô hại để tập soi và để bài thử dùng. Khóa bí mật trong mẫu là chữ bịa.
// Builds harmless samples to practise on and for the tests. The secrets inside are made up.
//
//   node soi-app/mau.js <thư mục>     ghi gia-vo.apk và gia-vo-moi.apk (không cài được vào máy nào) / writes two sample APKs
"use strict";
const zlib = require("zlib"), crypto = require("crypto");
const u2 = n => { const b = Buffer.alloc(2); b.writeUInt16LE(n & 0xFFFF); return b; }, u4 = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; }, u8 = n => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
const noi = (...v) => Buffer.concat(v.flat(Infinity).map(x => Buffer.isBuffer(x) ? x : Buffer.from(typeof x === "number" ? [x] : x))), bam = (h, ...v) => crypto.createHash(h).update(noi(v)).digest(), dai = d => noi(u4(d.length), d), le = d => noi(d, Buffer.alloc(-d.length & 3));

// ---- Zip. Mục: [tên, dữ liệu, { co, nen, kieu, tenDau, lap }] để cố ý khai sai. / Options allow lying on purpose. ----
function zip(muc) {
  const than = [], cd = []; let p = 0;
  for (const [ten, d0, o = {}] of muc) {
    const d = Buffer.from(d0), kieu = o.kieu ?? (d.length > 64 ? 8 : 0), v = kieu === 8 ? zlib.deflateRawSync(d) : d, crc = zlib.crc32 ? zlib.crc32(d) : 0, t = Buffer.from(ten), t2 = Buffer.from(o.tenDau ?? ten), chung = noi(u2(20), u2(0), u2(kieu), u4(0), u4(crc), u4(o.nen ?? v.length), u4(o.co ?? d.length));
    if (!o.lap) { o.p = p; const x = noi("PK\x03\x04", chung, u2(t2.length), u2(0), t2, v); than.push(x); p += x.length; }
    cd.push(noi("PK\x01\x02", u2(20), chung, u2(t.length), u2(0), u2(0), u2(0), u2(0), u4(0), u4(o.lap ?? o.p), t));
  }
  const c = noi(cd); return noi(than, c, "PK\x05\x06", u4(0), u2(muc.length), u2(muc.length), u4(c.length), u4(p), u2(0));
}

// ---- XML nhị phân và protobuf. Cây: [tên, { thuộc tính }, ...con] ----
const ID = { name: 0x01010003, permission: 0x01010006, debuggable: 0x0101000f, exported: 0x01010010, minSdkVersion: 0x0101020c, targetSdkVersion: 0x01010270, versionCode: 0x0101021b, versionName: 0x0101021c, usesCleartextTraffic: 0x010104ec, networkSecurityConfig: 0x01010527 };
function axml(cay) {
  const id = Object.keys(ID), chu = [...id], so = s => { let i = chu.indexOf(s); if (i < 0) i = chu.push(s) - 1; return i; }, khuc = (k, dau, d) => noi(u2(k), u2(dau.length + 8), u4(8 + dau.length + d.length), dau, d);
  const nut = ([ten, tt, ...con]) => {
    const a = Object.entries(tt).map(([k, v]) => { const [t, n] = typeof v === "string" ? v[0] === "@" ? [1, parseInt(v.slice(1))] : [3, so(v)] : typeof v === "boolean" ? [0x12, v ? 0xFFFFFFFF : 0] : [0x10, v]; return noi(u4(0xFFFFFFFF), u4(so(k)), u4(t === 3 ? n : 0xFFFFFFFF), u2(8), [0, t], u4(n)); });
    return noi(khuc(0x102, noi(u4(1), u4(0xFFFFFFFF)), noi(u4(0xFFFFFFFF), u4(so(ten)), u2(20), u2(20), u2(a.length), u2(0), u2(0), u2(0), a)), con.map(nut), khuc(0x103, noi(u4(1), u4(0xFFFFFFFF)), noi(u4(0xFFFFFFFF), u4(so(ten)))));
  };
  const than = nut(cay), d = []; let p = 0; const vt = chu.map(s => { const x = noi(u2(s.length), Buffer.from(s, "utf16le"), u2(0)), q = p; d.push(x); p += x.length; return u4(q); });
  return khuc(3, Buffer.alloc(0), noi(khuc(1, noi(u4(chu.length), u4(0), u4(0), u4(28 + chu.length * 4), u4(0)), noi(vt, le(noi(d)))), khuc(0x180, Buffer.alloc(0), noi(id.map(k => u4(ID[k])))), than));
}
const leb = x => { const r = []; let n = BigInt.asUintN(64, BigInt(x)); do { r.push(Number(n & 127n) | (n > 127n ? 128 : 0)); n >>= 7n; } while (n); return Buffer.from(r); };
function proto([ten, tt, ...con]) {
  const f = (so, d) => noi(leb(so << 3 | 2), leb(d.length), d), s = (so, v) => f(so, Buffer.from(v)), v = (so, n) => noi(leb(so << 3), leb(n));
  return f(1, noi(s(3, ten), Object.entries(tt).map(([k, x]) => f(4, noi(s(2, k), s(3, String(x)), ID[k] ? v(5, ID[k]) : "", typeof x === "string" ? "" : f(6, f(7, typeof x === "boolean" ? v(8, +x) : v(6, x)))))), con.map(c => f(5, proto(c)))));
}

// ---- DEX: { lop: [{ ten, cha, giao: [], ham: [{ ten, ma: [u16...] hoặc goi: [[lớp, hàm]] }] }], chu: [] } ----
function dex({ lop = [], chu: them = [] }) {
  const K = new Set(["V"]), H = []; for (const l of lop) { K.add(l.ten).add(l.cha || "Ljava/lang/Object;"); for (const g of l.giao || []) K.add(g); for (const h of l.ham) { H.push([l.ten, h.ten]); for (const [a, b] of h.goi || []) { K.add(a); H.push([a, b]); } } }
  const chu = [...new Set([...K, ...H.map(h => h[1]), ...them])].sort(), kieu = chu.filter(c => K.has(c)), iC = s => chu.indexOf(s), iK = s => kieu.indexOf(s), xep = [...new Set(H.map(h => h.join("\0")))].map(h => h.split("\0")).sort((a, b) => iK(a[0]) - iK(b[0]) || iC(a[1]) - iC(b[1])), iH = (a, b) => xep.findIndex(h => h[0] === a && h[1] === b);
  const pC = 112, pK = pC + chu.length * 4, pP = pK + kieu.length * 4, pH = pP + 12, pL = pH + xep.length * 8, pD = pL + lop.length * 32, d = []; let p = pD; const dat = x => { const q = p; x = le(x); d.push(x); p += x.length; return q; };
  const vC = chu.map(s => dat(noi(leb(s.length), s, [0]))), L = [];
  for (const l of lop) {
    const giao = l.giao ? dat(noi(u4(l.giao.length), l.giao.map(g => u2(iK(g))))) : 0; let cu = 0;
    const ds = l.ham.map(h => [iH(l.ten, h.ten), h]).sort((a, b) => a[0] - b[0]).map(([i, h]) => { const ma = h.ma || [...h.goi.flatMap(([a, b]) => [0x1071, iH(a, b), 0]), 0x0e], q = dat(noi(u2(2), u2(1), u2(1), u2(0), u4(0), u4(ma.length), ma.map(u2))), r = noi(leb(i - cu), leb(1), leb(q)); cu = i; return r; });
    L.push(noi(u4(iK(l.ten)), u4(1), u4(iK(l.cha || "Ljava/lang/Object;")), u4(giao), u4(0xFFFFFFFF), u4(0), u4(dat(noi(leb(0), leb(0), leb(ds.length), leb(0), ds))), u4(0)));
  }
  return noi("dex\n035\0", Buffer.alloc(24), u4(p), u4(112), u4(0x12345678), Buffer.alloc(12), [[chu.length, pC], [kieu.length, pK], [1, pP], [0, 0], [xep.length, pH], [lop.length, pL], [p - pD, pD]].flat().map(u4), vC.map(u4), kieu.map(k => u4(iC(k))), u4(iC("V")), u4(iK("V")), u4(0), xep.map(([a, b]) => noi(u2(iK(a)), u2(0), u4(iC(b)))), L, d);
}

// ---- PE: { phan: [[tên, dữ liệu, cờ, cỡ ảo]], nhap: { dll: [hàm] }, duoi, lon } ----
function pe({ phan = [[".text", Buffer.alloc(4096, 0x90), 0x60000020]], nhap = {}, duoi = "", dll = false } = {}) {
  const N = Object.entries(nhap), rva0 = 0x40000 * (phan.length + 1), bang = [], than = []; let p = (N.length + 1) * 20; const dat = x => { const q = rva0 + p; than.push(x); p += x.length; return q; };
  for (const [d, h] of N) { const ten = dat(noi(d, [0])), t = h.map(x => typeof x === "number" ? noi(u4(x), u4(0x80000000)) : u8(dat(noi(u2(0), x, [0])))); bang.push(noi(u4(dat(noi(t, u8(0)))), u4(0), u4(0), u4(ten), u4(0))); }
  if (N.length) phan = [...phan, [".idata", noi(bang, Buffer.alloc(20), than), 0xC0000040]];
  let q = 1024; const S = phan.map(([ten, d, co, ao], i) => { d = noi(d, Buffer.alloc(-d.length & 511)); const x = { d, dau: noi(Buffer.from(ten.padEnd(8, "\0")), u4(ao || d.length), u4(0x40000 * (i + 1)), u4(d.length), u4(d.length ? q : 0), Buffer.alloc(12), u4(co)) }; q += d.length; return x; });
  const dd = Buffer.alloc(128); if (N.length) { dd.writeUInt32LE(0x40000 * phan.length, 8); dd.writeUInt32LE(40, 12); }
  const opt = noi(u2(0x20b), Buffer.alloc(14), u4(0x40000), u4(0), u8(0x140000000), u4(4096), u4(512), Buffer.alloc(16), u4(0x40000 * (phan.length + 1)), u4(1024), u4(0), u2(3), u2(0), Buffer.alloc(36), u4(16), dd);
  const dau = noi("MZ", Buffer.alloc(58), u4(64), "PE\0\0", u2(0x8664), u2(phan.length), Buffer.alloc(12), u2(opt.length), u2(dll ? 0x2022 : 0x22), opt, S.map(s => s.dau));
  return noi(dau, Buffer.alloc(1024 - dau.length), S.map(s => s.d), duoi);
}

// ---- Chữ ký: chứng chỉ tự ký, PKCS#7, v2, Authenticode ----
const D = (t, ...v) => { const d = noi(v), n = d.length; return noi([t], n < 128 ? [n] : n < 256 ? [0x81, n] : n < 65536 ? [0x82, n >> 8, n & 255] : [0x83, n >> 16, n >> 8 & 255, n & 255], d); }, seq = (...v) => D(0x30, ...v), O = h => D(6, Buffer.from(h, "hex")), NUL = Buffer.from([5, 0]);
const SHA256 = seq(O("608648016503040201"), NUL), RSA256 = seq(O("2a864886f70d01010b"), NUL);
function khoa(ten = "Mau Thu") {
  const k = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 }), dn = seq(D(0x31, seq(O("550403"), D(0x0c, ten)))), spki = k.publicKey.export({ format: "der", type: "spki" }), so = D(2, [7]);
  const tbs = seq(D(0xA0, D(2, [2])), so, RSA256, dn, seq(D(0x17, "250101000000Z"), D(0x17, "350101000000Z")), dn, spki);
  return { cc: seq(tbs, RSA256, D(3, [0], crypto.sign("sha256", tbs, k.privateKey))), spki, ky: d => crypto.sign("sha256", d, k.privateKey), ai: seq(dn, so) };
}
function pkcs7(k, noiDung, kieu, dinhKem) {
  const tt = noi(seq(O("2a864886f70d010903"), D(0x31, O(kieu))), seq(O("2a864886f70d010904"), D(0x31, D(4, bam("sha256", noiDung)))));
  return seq(O("2a864886f70d010702"), D(0xA0, seq(D(2, [1]), D(0x31, SHA256), seq(O(kieu), dinhKem ? D(0xA0, dinhKem) : ""), D(0xA0, k.cc), D(0x31, seq(D(2, [1]), k.ai, SHA256, D(0xA0, tt), seq(O("2a864886f70d010101"), NUL), D(4, k.ky(D(0x31, tt))))))));
}
function kyV1(muc, k) {
  const doan = (t, d) => `Name: ${t}\r\nSHA-256-Digest: ${bam("sha256", d).toString("base64")}\r\n\r\n`;
  const mf = noi("Manifest-Version: 1.0\r\n\r\n", muc.map(([t, d]) => doan(t, d))), sf = noi(`Signature-Version: 1.0\r\nSHA-256-Digest-Manifest: ${bam("sha256", mf).toString("base64")}\r\n\r\n`, muc.map(([t, d]) => doan(t, doan(t, d))));
  return [...muc, ["META-INF/MANIFEST.MF", mf], ["META-INF/MAU.SF", sf], ["META-INF/MAU.RSA", pkcs7(k, sf, "2a864886f70d010701")]];
}
function kyV2(b, k) {
  const e = b.length - 22, cd = b.readUInt32LE(e + 16), v = []; for (const d of [b.subarray(0, cd), b.subarray(cd, e), b.subarray(e)]) for (let p = 0; p < d.length; p += 1 << 20) { const c = d.subarray(p, p + (1 << 20)); v.push(bam("sha256", [0xa5], u4(c.length), c)); }
  const goc = bam("sha256", [0x5a], u4(v.length), v), sd = noi(dai(dai(noi(u4(0x103), dai(goc)))), dai(dai(k.cc)), dai(Buffer.alloc(0))), s = dai(dai(noi(dai(sd), dai(dai(noi(u4(0x103), dai(k.ky(sd))))), dai(k.spki)))), cap = noi(u8(s.length + 4), u4(0x7109871a), s), n = u8(cap.length + 24);
  const r = noi(b.subarray(0, cd), n, cap, n, "APK Sig Block 42", b.subarray(cd)); r.writeUInt32LE(cd + cap.length + 32, r.length - 6); return r;
}
function kyPe(b, k) {
  b = noi(b, Buffer.alloc(-b.length & 7)); const o = b.readUInt32LE(60) + 24, h = bam("sha256", b.subarray(0, o + 64), b.subarray(o + 68, o + 144), b.subarray(o + 152)), nd = noi(seq(O("2b06010401823702010f")), seq(SHA256, D(4, h)));
  let p = pkcs7(k, nd, "2b060104018237020104", seq(nd)); p = noi(p, Buffer.alloc(-p.length & 7)); const r = noi(b, u4(p.length + 8), u2(0x200), u2(2), p); r.writeUInt32LE(b.length, o + 144); r.writeUInt32LE(p.length + 8, o + 148); return r;
}

// Hai bản của một app giả vờ. / Two versions of a pretend app.
const KHOA_BIA = "ghp_" + "KhongPhaiKhoaThatChiLaMauDeTapSoi000";
function appMau(moi = false) {
  const q = ["INTERNET", ...(moi ? ["READ_SMS"] : [])], ung = ["application", { debuggable: moi, usesCleartextTraffic: moi }, ["activity", { name: "mau.Chinh", exported: true }, ["intent-filter", {}, ["category", { name: "android.intent.category.LAUNCHER" }]]], ["activity", { name: "mau.NoiBo", exported: false }], ["service", { name: "mau.CoQuyen", exported: true, permission: "mau.QUYEN" }], ...(moi ? [["receiver", { name: "mau.MoNgoai", exported: true }]] : [])];
  const mf = ["manifest", { package: "vn.mau.giavo", versionCode: moi ? 2 : 1, versionName: moi ? "2.0" : "1.0" }, ["uses-sdk", { minSdkVersion: 24, targetSdkVersion: 35 }], ...q.map(x => ["uses-permission", { name: "android.permission." + x }]), ung];
  const d = dex({ lop: [{ ten: "Lmau/Chinh;", ham: [{ ten: "chay", goi: moi ? [["Ljava/lang/Runtime;", "exec"]] : [["Lmau/Chinh;", "chay"]] }] }, ...(moi ? [{ ten: "Lmau/Tin;", giao: ["Ljavax/net/ssl/X509TrustManager;"], ham: [{ ten: "checkServerTrusted", ma: [0x0e] }] }] : [])], chu: ["https://may-chu.example.com/api", ...(moi ? [KHOA_BIA] : [])] });
  return { mf, muc: [["AndroidManifest.xml", axml(mf)], ["classes.dex", d], ["assets/doc.txt", Buffer.from("xin chao")], ...(moi ? [["assets/them.bin", d]] : [])] };
}
module.exports = { zip, axml, proto, dex, pe, khoa, kyV1, kyV2, kyPe, appMau, KHOA_BIA, noi, u2, u4, u8 };

if (require.main === module) {
  const fs = require("fs"), path = require("path"), thu = process.argv[2], k = khoa(); if (!thu) { console.error("Dùng: node soi-app/mau.js <thư mục>"); process.exit(1); }
  for (const [t, m] of [["gia-vo.apk", false], ["gia-vo-moi.apk", true]]) { fs.writeFileSync(path.join(thu, t), kyV2(zip(appMau(m).muc), k), { flag: "wx" }); console.log(path.join(thu, t)); }
}
