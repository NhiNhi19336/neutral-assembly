// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Đọc .exe, .dll của Windows (dạng PE): đầu tệp, các phần, hàm nhập, phần đuôi. Không dịch ngược mã máy.
// Reads Windows PE files: headers, sections, imports, overlay. Does not disassemble.
"use strict";
const { Quy, loi } = require("./doc-zip.js");
const MAY = { 0x14c: "x86 32 bit", 0x8664: "x86-64", 0xaa64: "ARM64", 0x1c4: "ARM 32 bit" };

function docPe(b) {
  if (b.length < 64 || b.toString("latin1", 0, 2) !== "MZ") throw new Error("không phải tệp MZ");
  const pe = b.readUInt32LE(60); if (pe + 24 > b.length || b.readUInt32LE(pe) !== 0x4550) throw new Error("không có phần đầu PE (tệp DOS cũ hoặc bị cắt)");
  const u2 = p => b.readUInt16LE(p), u4 = p => b.readUInt32LE(p), opt = pe + 24, lon = u2(opt) === 0x20b; if (!lon && u2(opt) !== 0x10b) throw new Error("kiểu PE lạ");
  const hong = [], quy = new Quy(4e6, "công việc trong PE"), dd = opt + (lon ? 112 : 96), nDd = Math.min(u4(dd - 4), 16), muc = i => i < nDd ? [u4(dd + i * 8), u4(dd + i * 8 + 4)] : [0, 0];
  const nPhan = u2(pe + 6), phan = [], bang = opt + u2(pe + 20), dacTinh = u2(pe + 22);
  if (nPhan > 1000) hong.push(`khai ${nPhan} phần, chỉ đọc 1000`);
  for (let i = 0; i < Math.min(nPhan, 1000); i++) {
    const p = bang + i * 40; if (p + 40 > b.length) { hong.push(`bảng phần bị cắt ở ${i}/${nPhan}`); break; }
    const x = { ten: b.toString("latin1", p, p + 8).replace(/\0+$/, ""), rva: u4(p + 12), ao: u4(p + 8), tu: u4(p + 20), co: u4(p + 16), co_: u4(p + 36) };
    x.chay = !!(x.co_ & 0x20000000); x.ghi = !!(x.co_ & 0x80000000); if (x.co && x.tu + x.co > b.length) { hong.push(`phần ${i} dài quá tệp`); x.co = Math.max(0, b.length - x.tu); } phan.push(x);
  }
  const cho = rva => { for (const x of phan) if (rva >= x.rva && rva < x.rva + Math.max(x.co, x.ao)) { const p = rva - x.rva; return p < x.co ? x.tu + p : -1; } return rva < u4(opt + 60) && rva < b.length ? rva : -1; };
  const chu = p => { if (p < 0) return "?"; const z = b.indexOf(0, p), n = Math.min(z < 0 ? b.length - p : z - p, 512); quy.dung(n + 1); return b.toString("latin1", p, p + n); };

  // Hàm nhập thường và nhập muộn. / Normal and delay-load imports.
  const nhap = [], goc = lon ? b.readBigUInt64LE(opt + 24) : BigInt(u4(opt + 28));
  const docNhap = (i, buoc, oTen, oBang, muon) => {
    const [rva] = muc(i); let p = rva ? cho(rva) : -1; if (rva && p < 0) hong.push("bảng nhập nằm ngoài tệp");
    for (; p >= 0 && p + buoc <= b.length; p += buoc) {
      quy.dung(buoc); if (!u4(p + oTen)) break;
      const tru = muon && !(u4(p) & 1) ? Number(goc & 0xFFFFFFFFn) : 0, dll = chu(cho(u4(p + oTen) - tru)), ham = [];                                             // DLL muộn kiểu cũ ghi địa chỉ tuyệt đối / old delay-load uses absolute addresses
      for (let q = cho((u4(p + oBang[0]) || u4(p + oBang[1])) - tru), n = lon ? 8 : 4; q >= 0 && q + n <= b.length; q += n) {
        quy.dung(n); const thap = u4(q), so = (lon ? u4(q + 4) : thap) >>> 31; if (!thap && !so) break;
        if (so) ham.push("#" + (thap & 0xFFFF)); else { const t = cho((thap & 0x7FFFFFFF) - tru); ham.push(t < 0 ? "?" : chu(t + 2)); }
      }
      nhap.push({ dll, ham, muon });
    }
  };
  for (const a of [[1, 20, 12, [0, 16], false], [13, 32, 4, [16, 12], true]]) try { docNhap(...a); } catch (e) { hong.push("hàm nhập: " + loi(e)); }

  const xuat = (() => { const p = muc(0)[0] ? cho(muc(0)[0]) : -1; return p >= 0 && p + 40 <= b.length ? u4(p + 24) : 0; })();
  let tls = 0; try { const p = muc(9)[0] ? cho(muc(9)[0]) : -1, w = lon ? 8 : 4; if (p >= 0) { const doc = q => lon ? b.readBigUInt64LE(q) : BigInt(u4(q)), a = doc(p + 3 * w); let q = a ? cho(Number(a - goc)) : -1; while (q >= 0 && q + w <= b.length && doc(q) && tls < 100) { tls++; q += w; } } } catch { hong.push("bảng TLS đọc không được"); }
  let pdb = ""; const [dg, dgCo] = muc(6); for (let p = dg ? cho(dg) : -1, i = 0; p >= 0 && i < Math.min(dgCo / 28 | 0, 20) && p + 28 <= b.length; i++, p += 28) { const q = u4(p + 24); if (u4(p + 12) === 2 && q + 25 < b.length && b.toString("latin1", q, q + 4) === "RSDS") pdb = chu(q + 24); }

  const cc = { off: muc(4)[0], co: muc(4)[1] }, cuoi = Math.max(u4(opt + 60), ...phan.map(x => x.co ? x.tu + x.co : 0)), het = cc.co && cc.off >= cuoi && cc.off <= b.length ? cc.off : b.length;
  const vao = u4(opt + 16);
  return { may: MAY[u2(pe + 4)] || "0x" + u2(pe + 4).toString(16), loai: dacTinh & 0x2000 ? "DLL" : "EXE", manHinh: { 1: "driver", 2: "cửa sổ", 3: "dòng lệnh" }[u2(opt + 68)] || "khác", net: !!muc(14)[0], phan, nhap, xuat, tls, pdb, hong,
    cc, oTong: opt + 64, oCc: dd + 32, duoi: { tu: Math.min(cuoi, b.length), co: Math.max(0, het - cuoi) }, vao: { rva: vao, phan: phan.findIndex(x => vao >= x.rva && vao < x.rva + Math.max(x.ao, x.co)) } };
}
module.exports = { docPe };
