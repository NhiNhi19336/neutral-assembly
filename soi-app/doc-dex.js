// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Đọc tệp DEX: chữ, và hàm nào gọi hàm nào, kèm vị trí byte. Không dịch ngược ra Java.
// Reads a DEX file: strings, and which method calls which, with byte offsets. Not a decompiler.
"use strict";
const { Quy, loi } = require("./doc-zip.js");
// Độ dài lệnh theo mã, đơn vị 16 bit (bảng "Dalvik bytecode format"). / Instruction length by opcode, in 16-bit units.
const DAI = new Uint8Array(256).fill(1);
for (const [n, s] of [[2, "02 05 08 13 15 16 19 1a 1c 1f 20 22 23 29 2d-3d 44-6d 90-af d0-e2 fe ff"], [3, "03 06 09 14 17 1b 24-26 2a-2c 6e-72 74-78 fc fd"], [4, "fa fb"], [5, "18"]])
  for (const k of s.split(" ")) { const [a, z = a] = k.split("-").map(x => parseInt(x, 16)); DAI.fill(n, a, z + 1); }

// xet(lop, ten) trả nhãn nếu lời gọi hàm đó đáng ghi. cb.lenh(at, op, dai) chỉ dùng để kiểm. / xet labels calls worth recording.
function docDex(b, xet = () => null, cb = {}) {
  if (b.length < 112 || b.toString("latin1", 0, 4) !== "dex\n") throw new Error("không phải DEX");
  const u4 = p => b.readUInt32LE(p), u2 = p => b.readUInt16LE(p), quy = new Quy(b.length * 4 + 1e6, "công việc trong DEX");
  const [nChu, pChu, nKieu, pKieu, , , , , nHam, pHam, nLop, pLop] = Array.from({ length: 12 }, (_, i) => u4(56 + i * 4));
  if (pChu + nChu * 4 > b.length || pKieu + nKieu * 4 > b.length || pHam + nHam * 8 > b.length || pLop + nLop * 32 > b.length) throw new Error("bảng của DEX nằm ngoài tệp");
  let vt = 0; const leb = () => { let r = 0; for (let i = 0; i < 5; i++) { const x = b[vt++]; if (x === undefined) throw new Error("DEX bị cắt"); r |= (x & 0x7F) << 7 * i; if (x < 128) break; } return r >>> 0; };
  const nho = [], chu = i => {
    if (nho[i] !== undefined) return nho[i]; if (i >= nChu) throw new Error("số chữ sai");
    vt = u4(pChu + i * 4); leb(); const z = b.indexOf(0, vt); if (z < 0) throw new Error("chữ không có điểm cuối");
    quy.dung(z - vt + 1); return nho[i] = b.toString("utf8", vt, z);
  };
  const kieu = i => i >= nKieu ? "?" : chu(u4(pKieu + i * 4)), ham = i => i >= nHam ? ["?", "?"] : [kieu(u2(pHam + i * 8)), chu(u4(pHam + i * 8 + 4))];
  const nhan = new Map(); for (let i = 0; i < nHam; i++) { const m = xet(...ham(i)); if (m) nhan.set(i, m); }
  const goi = [], hong = [], daQua = new Set(); let soHam = 0, soLenh = 0;
  for (let c = 0; c < nLop; c++) {
    const q = pLop + c * 32, lop = kieu(u4(q)), dl = u4(q + 24); if (!dl) continue;
    try {
      const cha = u4(q + 8) === 0xFFFFFFFF ? "" : kieu(u4(q + 8)), pg = u4(q + 12), giao = [], ng = pg ? Math.min(u4(pg), 1000) : 0; quy.dung(ng); for (let i = 0; i < ng; i++) giao.push(kieu(u2(pg + 4 + i * 2)));
      vt = dl; const [a, z, d, v] = [leb(), leb(), leb(), leb()]; quy.dung(a + z + d + v); for (let i = 0; i < 2 * (a + z); i++) leb();
      for (let i = 0, h = 0; i < d + v; i++) {
        if (i === d) h = 0; h += leb(); leb(); const ma = leb(), giu = vt; if (!ma || daQua.has(ma)) continue; daQua.add(ma);
        const n = u4(ma + 12), tu = ma + 16, den = tu + n * 2; if (den > b.length) throw new Error("mã nằm ngoài tệp"); quy.dung(n); soHam++;
        const ten = ham(h)[1], day = [];                                                  // mấy lệnh đầu, để nhận hàm rỗng / first few, to spot stub bodies
        for (let p = tu; p < den;) {
          const op = b[p], cao = b[p + 1]; let dai = DAI[op];
          if (op === 0 && cao >= 1 && cao <= 3) { if (p + 8 > den) throw new Error("bảng trong mã bị cắt"); dai = cao === 1 ? u2(p + 2) * 2 + 4 : cao === 2 ? u2(p + 2) * 4 + 2 : (u2(p + 2) * u4(p + 4) + 1 >>> 1) + 4; }
          else if (p + dai * 2 > den) throw new Error("lệnh bị cắt");
          if (cb.lenh) cb.lenh(p, op, dai); soLenh++; if (day.length < 4) day.push(b.readUInt16LE(p));
          if (op >= 0x6e && op <= 0x78 && op !== 0x73) { const m = nhan.get(u2(p + 2)); if (m) { const [l, t] = ham(u2(p + 2)); goi.push({ ma: m, at: p, trong: `${lop}->${ten}`, toi: `${l}->${t}` }); } }
          p += dai * 2;
        }
        if (cb.than) cb.than({ lop, cha, giao, ten, at: tu, n, day });
        vt = giu;
      }
    } catch (e) { hong.push(`${lop}: ${loi(e)}`); if (/quá trần/.test(e.message)) break; }
  }
  const tatCa = []; for (let i = 0; i < nChu; i++) try { tatCa.push(chu(i)); } catch (e) { hong.push(`chữ ${i}: ${loi(e)}`); if (/quá trần/.test(e.message)) break; }
  return { chu: tatCa, goi, hong, soHam, soLenh, soLop: nLop, ban: b.toString("latin1", 4, 7) };
}
module.exports = { docDex };
