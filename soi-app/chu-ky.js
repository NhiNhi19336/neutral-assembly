// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Kiểm chữ ký: APK v1, v2, v3 và Authenticode của Windows. "Đúng" nghĩa là nội dung khớp chữ ký của khóa trong chứng chỉ đi kèm,
// tức tệp không bị sửa sau khi ký. Không nói người ký là ai, cũng không kiểm chuỗi tới gốc tin cậy, thu hồi hay dấu thời gian.
// Checks signatures. "Valid" means the content matches the key in the embedded certificate, so it was not altered after signing.
// It says nothing about who that is: no chain to a trusted root, no revocation, no timestamp check.
"use strict";
const crypto = require("crypto"), { loi } = require("./doc-zip.js");
const bam = (h, ...v) => { const x = crypto.createHash(h); for (const d of v) x.update(d); return x.digest(); };

function xemCc(der) {
  try {
    const c = new crypto.X509Certificate(der), ten = s => (s || "").split("\n").join(", ");
    return { chuThe: ten(c.subject), capBoi: ten(c.issuer), tu: c.validFrom, den: c.validTo, vanTay: c.fingerprint256.replace(/:/g, "").toLowerCase(), khoa: c.publicKey };
  } catch { return { chuThe: "(chứng chỉ không đọc được)", vanTay: bam("sha256", der).toString("hex"), khoa: null }; }
}

// ---- DER và PKCS#7 / DER and PKCS#7 ----
function der(b, p, den = b.length) {
  if (p + 2 > den) throw new Error("DER bị cắt");
  let n = b[p + 1], q = p + 2;
  if (n & 0x80) { const k = n & 0x7F; if (!k || k > 4 || q + k > den) throw new Error("độ dài DER lạ"); n = b.readUIntBE(q, k); q += k; }
  if (q + n > den) throw new Error("DER bị cắt");
  return { the: b[p], dau: p, tu: q, den: q + n };
}
function conDer(b, x) { const r = []; for (let p = x.tu; p < x.den;) { const c = der(b, p, x.den); r.push(c); p = c.den; if (r.length > 5000) throw new Error("DER quá nhiều phần"); } return r; }
const oid = (b, x) => b.toString("hex", x.tu, x.den);
const BAM = { "2b0e03021a": "sha1", "608648016503040201": "sha256", "608648016503040202": "sha384", "608648016503040203": "sha512", "2a864886f70d0205": "md5" };

// noi(nd): nội dung được ký, nd là phần nội dung nằm trong PKCS#7. / noi(nd) gives the signed content.
function pkcs7(b, noi) {
  const [loai, boc] = conDer(b, der(b, 0));
  if (oid(b, loai) !== "2a864886f70d010702") throw new Error("không phải SignedData");
  const v = conDer(b, conDer(b, boc)[0]), nd = conDer(b, v[2]), cc = v.find(x => x.the === 0xA0), ds = v[v.length - 1];
  const cert = cc ? conDer(b, cc).slice(0, 20).map(x => xemCc(b.subarray(x.dau, x.den))) : [], kq = [];
  const trong = nd[1] && conDer(b, nd[1])[0], noiDung = noi(trong ? { x: trong, tt: b.subarray(trong.tu, trong.den) } : null);
  for (const s of conDer(b, ds).slice(0, 10)) {
    const w = conDer(b, s), h = BAM[oid(b, conDer(b, w[2])[0])], thuoc = w[3].the === 0xA0 ? w[3] : null, ky = w[thuoc ? 5 : 4];
    if (!h) { kq.push({ dung: null, vi: "thuật toán băm lạ" }); continue; }
    let duLieu = noiDung, khop = true;
    if (thuoc) {
      const md = conDer(b, thuoc).map(x => conDer(b, x)).find(x => oid(b, x[0]) === "2a864886f70d010904"), g = md && conDer(b, md[1])[0];
      khop = !!g && b.subarray(g.tu, g.den).equals(bam(h, noiDung));
      duLieu = Buffer.from(b.subarray(thuoc.dau, thuoc.den)); duLieu[0] = 0x31;
    }
    const ai = cert.find(c => { try { return c.khoa && crypto.verify(h, duLieu, c.khoa, b.subarray(ky.tu, ky.den)); } catch { return false; } });
    kq.push(ai ? { dung: khop, vi: khop ? "" : "nội dung không khớp chữ ký", cc: ai, bam: h } : { dung: false, vi: "không chứng chỉ nào trong tệp khớp chữ ký", cc: cert[0], bam: h });
  }
  return { kq, trong };
}

// ---- APK v2, v3 ----
const V = { 0x7109871a: "v2", 0xf05368c0: "v3", 0x1b93ad61: "v3.1" };
const TT = { 0x101: ["sha256", 32], 0x102: ["sha512", 64], 0x103: ["sha256"], 0x104: ["sha512"], 0x201: ["sha256"], 0x202: ["sha512"], 0x301: ["sha256"] };
function kyApk(b, z) {
  if (z.cd < 32 || b.toString("latin1", z.cd - 16, z.cd) !== "APK Sig Block 42") return [];
  const co = Number(b.readBigUInt64LE(z.cd - 24)), tu = z.cd - co - 8, r = [], nho = {};
  if (co < 24 || tu < 0 || Number(b.readBigUInt64LE(tu)) !== co) throw new Error("khối chữ ký có cỡ sai");
  const lat = v => { const s = []; for (let p = 0; p + 4 <= v.length;) { const n = v.readUInt32LE(p); if (p + 4 + n > v.length || s.length > 100) throw new Error("khối chữ ký bị cắt"); s.push(v.subarray(p + 4, p + 4 + n)); p += 4 + n; } return s; };
  const mot = v => { const n = v.readUInt32LE(0); if (4 + n > v.length) throw new Error("khối chữ ký bị cắt"); return [v.subarray(4, 4 + n), v.subarray(4 + n)]; };
  // Băm theo khúc 1 MB ba phần: các mục, mục lục, phần cuối (vị trí mục lục tính về chỗ khối chữ ký). / 1 MB chunk digests.
  const bamTep = h => {
    if (nho[h]) return nho[h];
    const cuoi = Buffer.from(b.subarray(z.e)); cuoi.writeUInt32LE(tu, 16); const v = [], dau = Buffer.alloc(5);
    for (const d of [b.subarray(0, tu), b.subarray(z.cd, z.e), cuoi]) for (let p = 0; p < d.length; p += 1 << 20) { const k = d.subarray(p, p + (1 << 20)); dau[0] = 0xa5; dau.writeUInt32LE(k.length, 1); v.push(bam(h, dau, k)); }
    dau[0] = 0x5a; dau.writeUInt32LE(v.length, 1); return nho[h] = bam(h, dau, ...v);
  };
  for (let p = tu + 8; p + 12 <= z.cd - 24;) {
    const n = Number(b.readBigUInt64LE(p)), ten = V[b.readUInt32LE(p + 8)]; if (n < 4 || p + 8 + n > z.cd - 24) throw new Error("khối chữ ký bị cắt");
    if (ten) for (const s of lat(mot(b.subarray(p + 12, p + 8 + n))[0]).slice(0, 10)) {
      const [sd, r1] = mot(s), [ky, r2] = mot(ten === "v2" ? r1 : r1.subarray(8)), spki = mot(r2)[0], [bams, r3] = mot(sd), cc = xemCc(lat(mot(r3)[0])[0]);
      const x = { kieu: ten, cc, dung: null, vi: "thuật toán chưa kiểm được" }; r.push(x);
      for (const k of lat(ky)) {
        const id = k.readUInt32LE(0), t = TT[id]; if (!t) continue;
        const khoa = { key: spki, format: "der", type: "spki" }; if (t[1]) Object.assign(khoa, { padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: t[1] });
        const d = lat(bams).find(v => v.readUInt32LE(0) === id), [okKy, okBam, okCc] = [crypto.verify(t[0], sd, khoa, mot(k.subarray(4))[0]), !!d && mot(d.subarray(4))[0].equals(bamTep(t[0])), !!cc.khoa && cc.khoa.export({ format: "der", type: "spki" }).equals(spki)];
        x.dung = okKy && okBam && okCc; x.vi = x.dung ? "" : !okKy ? "chữ ký không khớp khóa" : !okBam ? "nội dung đã bị sửa sau khi ký" : "khóa khác khóa trong chứng chỉ"; if (!x.dung) break;
      }
    }
    p += 8 + n;
  }
  return r;
}

// ---- APK v1, cũng là cách ký của AAB / JAR signing, also used by AAB ----
// lay(ten) trả nội dung một mục; trả về muc: tên -> [thuật toán, băm] để người gọi so khi đọc từng tệp.
function kyJar(ten, lay) {
  const mf = ten.find(t => /^META-INF\/MANIFEST\.MF$/i.test(t)), khoi = ten.filter(t => /^META-INF\/[^/]+\.(RSA|DSA|EC)$/i.test(t)).slice(0, 10);
  if (!mf || !khoi.length) return null;
  const doan = s => s.replace(/\r\n|\r/g, "\n").replace(/\n /g, "").split(/\n\n+/).map(d => new Map(d.split("\n").filter(Boolean).map(l => { const i = l.indexOf(": "); return [l.slice(0, i), l.slice(i + 2)]; })));
  const M = lay(mf), muc = new Map(), ky = [], che = new Set();
  for (const d of doan(M.toString("utf8")).slice(1)) if (d.has("Name")) for (const h of ["SHA-512", "SHA-256", "SHA1", "SHA-1"]) if (d.has(h + "-Digest")) { muc.set(d.get("Name"), [h.replace("-", "").toLowerCase(), d.get(h + "-Digest")]); break; }
  for (const k of khoi) try {
    const sfTen = ten.find(t => t === k.replace(/\.[^.]+$/, ".SF")), sf = sfTen && lay(sfTen); if (!sf) throw new Error("thiếu tệp .SF");
    const x = pkcs7(lay(k), () => sf).kq[0], [d0, ...rieng] = doan(sf.toString("utf8")); if (!x) throw new Error("không có người ký");
    const [h, g] = ["SHA-512", "SHA-256", "SHA1", "SHA-1"].map(h => [h, d0.get(h + "-Digest-Manifest")]).find(y => y[1]) || [];
    if (x.dung && !(h && bam(h.replace("-", "").toLowerCase(), M).toString("base64") === g)) { x.dung = false; x.vi = "MANIFEST.MF không khớp chữ ký"; }
    if (x.dung) for (const d of rieng) che.add(d.get("Name"));
    ky.push({ kieu: "v1", ...x, daKy: d0.get("X-Android-APK-Signed") });
  } catch (e) { ky.push({ kieu: "v1", dung: null, vi: loi(e) }); }
  if (ky.some(k => k.dung)) for (const t of muc.keys()) if (!che.has(t)) muc.delete(t);        // Android đòi từng tệp có tên trong .SF / Android needs each file named in the .SF
  return { ky, muc };
}

// ---- Authenticode ----
function kyPe(b, pe) {
  const { off, co } = pe.cc; if (!co) return null;
  if (off + 8 > b.length || off + co > b.length) throw new Error("bảng chứng chỉ nằm ngoài tệp");
  if (!b.readUInt32LE(off)) throw new Error("chỗ chữ ký bị để trống: từng ký, sau đó tệp bị sửa");
  const n = b.readUInt32LE(off), p7 = b.subarray(off + 8, Math.min(off + n, off + co)), goc = der(p7, 0);
  const { kq } = pkcs7(p7, x => {
    if (!x) throw new Error("không có nội dung ký");
    const g = conDer(p7, conDer(p7, x.x)[1]), h = BAM[oid(p7, conDer(p7, g[0])[0])]; if (!h) throw new Error("thuật toán băm lạ");
    const that = bam(h, b.subarray(0, pe.oTong), b.subarray(pe.oTong + 4, pe.oCc), b.subarray(pe.oCc + 8, off));
    if (!that.equals(p7.subarray(g[1].tu, g[1].den))) throw new Error("nội dung tệp không khớp chữ ký, tệp đã bị sửa sau khi ký");
    return x.tt;
  });
  if (!kq[0]) throw new Error("không có người ký");
  return { kieu: "Authenticode", ...kq[0], thua: p7.subarray(goc.den).findIndex(x => x !== 0) >= 0 ? p7.length - goc.den : 0, sauBang: b.length - off - co };
}
module.exports = { kyApk, kyJar, kyPe, bam };
