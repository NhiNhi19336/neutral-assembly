#!/usr/bin/env node
// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Bộ ghép của dự án phụ chip/: tệp lệnh chip (số @ theo bảng của từng chip) ra mã máy thô hoặc tệp ELF Linux chạy được.
// Assembler of the chip/ side project: chip instruction numbers to raw machine code or a runnable Linux ELF file.
//
//   node chip/ghep.js x86-64 vào.lenh ra.elf        (ELF tĩnh, chạy thẳng trên Linux x86-64)
//   node chip/ghep.js arm64 vào.lenh ra.elf --tho  (--tho: chỉ mã máy thô, không vỏ ELF / raw bytes only)
//
// Chương trình viết cho chip nào chỉ chạy trên chip đó. / A program written for one chip runs only on that chip.
"use strict";
const CHIP = { "x86-64": require("./x86-64.js"), arm64: require("./arm64.js") };
const GOC = 0x400078;                 // địa chỉ byte mã đầu tiên trong ELF: 0x400000 + 64 (đầu ELF) + 56 (một đoạn nạp)

// Đọc một toán hạng theo loại: r (thanh ghi), m ([r+d]), rm, số nguyên có giới hạn, nhãn.
function doc(tok, loai, chip, nhan) {
  const so = s => { if (!/^-?\d+$/.test(s)) throw new Error(`"${s}" không phải số thập phân`); return BigInt(s); };
  const tg = s => { const v = Number(so(s)); if (v < 0 || v >= chip.so_thanh_ghi) throw new Error(`thanh ghi ${s} ngoài 0..${chip.so_thanh_ghi - 1}`); return { r: v }; };
  // Ô nhớ: [r], [r+d], [r-d]; chip có chỉ số (x86-64) nhận thêm [r+i*s], [r+i*s+d], [r+i*s-d] với s = 1, 2, 4, 8.
  // [nhãn], [nhãn+d], [nhãn-d] (x86-64): ô nhớ tại nhãn, mã hóa theo khoảng cách từ cuối lệnh. / Label-relative (RIP) operand.
  const nho = s => { const n = chip.chi_so && /^\[([^\d\-@\[\]#+][^\[\]]*?)(?:([+-]\d+))?\]$/.exec(s);
    if (n) { const d = Number(n[2] || 0); if (Math.abs(d) >= 2 ** 31) throw new Error("độ dời quá 32 bit"); return { nhan: n[1], d }; }
    const m = /^\[(\d+)(?:\+(\d+)\*(\d+))?(?:([+-])(\d+))?\]$/.exec(s);
    if (!m) throw new Error(`ô nhớ phải viết [r], [r+d], [r-d]${chip.chi_so ? " hay [r+i*s+d]" : ""}: "${s}"`);
    const d = m[5] ? Number(m[5]) * (m[4] === "-" ? -1 : 1) : 0; if (d < -(2 ** 31) || d >= 2 ** 31) throw new Error("độ dời quá 32 bit");
    if (m[2] === undefined) return { m: tg(m[1]).r, d };
    if (!chip.chi_so) throw new Error(`chip ${chip.ten} không có ô nhớ [r+i*s] (ARM64 dùng dạng nạp/lưu có thanh ghi chỉ số riêng)`);
    const i = tg(m[2]).r, sc = Number(m[3]);
    if (![1, 2, 4, 8].includes(sc)) throw new Error(`hệ số chỉ số phải là 1, 2, 4 hay 8: "${s}"`);
    if (i === 4) throw new Error("chỉ số không được là rsp (4)");
    return { m: tg(m[1]).r, i, s: sc, d }; };
  const khoang = (lo, hi) => { const v = so(tok); if (v < lo || v > hi) throw new Error(`${tok} ngoài ${lo}..${hi}`); return v; };
  switch (loai) {
    case "r": return tg(tok);
    case "m": return nho(tok);
    case "rm": return tok.startsWith("[") ? nho(tok) : tg(tok);
    case "x": return tg(tok);                                   // thanh ghi số thực xmm (x86-64)
    case "xm": return tok.startsWith("[") ? nho(tok) : tg(tok);
    case "i8": return Number(khoang(-128n, 127n));
    case "i16": return Number(khoang(-32768n, 65535n));                   // 16 bit, viết có dấu hay không dấu đều được
    case "i6": return Number(khoang(0n, 63n));
    case "i32": return Number(khoang(-(2n ** 31n), 2n ** 31n - 1n));
    case "i32u": return Number(khoang(-(2n ** 31n), 2n ** 32n - 1n));    // 32 bit, viết có dấu hay không dấu đều được
    case "i64": return /^[^\d-]/.test(tok) ? { nhan: tok } : khoang(-(2n ** 63n), 2n ** 64n - 1n);
    case "u12": return Number(khoang(0n, 4095n));
    case "u16": return Number(khoang(0n, 65535n));
    case "dich": return Number(khoang(0n, 48n));
    case "dk": return Number(khoang(0n, 15n));
    case "nhan": if (!/^[^\d\-@\[#]/.test(tok)) throw new Error(`"${tok}" không phải tên nhãn`); return tok;
  }
  throw new Error("loại lạ " + loai);
}

// Tách tệp thành các mục: lệnh {e, ops, dong}, nhãn @0:1 tên, dữ liệu thô @0:2 byte...
const layChip = c => { const chip = typeof c === "string" ? CHIP[c] : c; if (!chip) throw new Error(`chip lạ "${c}" (có: ${Object.keys(CHIP).join(", ")})`); return chip; };

function tach(chipTen, src) {
  const chip = layChip(chipTen);
  const theoSo = new Map(chip.bang.map(e => [e.so, e]));
  const muc = [];
  src.split("\n").forEach((dong, i) => {
    const tk = dong.replace(/#.*/, "").trim().split(/\s+/).filter(Boolean);
    let cur = null;
    const xong = () => { if (cur) muc.push(cur); cur = null; };
    for (const t of tk) {
      if (t.startsWith("@")) { xong(); cur = { so: t, tk: [], dong: i + 1 }; }
      else if (!cur) throw new Error(`dòng ${i + 1}: "${t}" đứng ngoài lệnh`);
      else cur.tk.push(t);
    }
    xong();
  });
  return muc.map(m => {
    const viTri = `dòng ${m.dong} ${m.so}`;
    try {
      if (m.so === "@0:1") { if (m.tk.length !== 1) throw new Error("@0:1 cần đúng một tên nhãn"); return { nhan: doc(m.tk[0], "nhan"), dong: m.dong }; }
      if (m.so === "@0:2") return { du_lieu: m.tk.map(t => { const v = Number(doc(t, "u16", chip)); if (v > 255) throw new Error(`byte ${t} ngoài 0..255`); return v; }), dong: m.dong };
      if (/^@0(:|$)/.test(m.so)) throw new Error("chỉ thị lạ (có @0:1 nhãn, @0:2 dữ liệu)");
      const e = theoSo.get(m.so); if (!e) throw new Error(`không có trong bảng ${chip.ten} (xem chip/BANG-MA.md)`);
      const loai = chip.toanHang(e);
      if (m.tk.length !== loai.length) throw new Error(`cần ${loai.length} toán hạng (${loai.join(", ") || "không có"}), có ${m.tk.length}`);
      return { e, ops: m.tk.map((t, j) => doc(t, loai[j], chip)), dong: m.dong };
    } catch (err) { throw new Error(`${viTri}: ${err.message}`); }
  });
}

// Ghép: hai lượt (lượt 1 tính địa chỉ nhãn; cỡ mỗi lệnh cố định theo dạng). Trả { ma: Uint8Array, nhan: Map, dong: [[vị trí, dòng]] }.
function ghep(chipTen, src, goc = GOC) {
  const chip = layChip(chipTen), muc = tach(chipTen, src);
  const nhan = new Map();
  const lam = (luot2) => {
    const out = [], dong = [];
    for (const m of muc) {
      if (m.nhan !== undefined) { if (!luot2) { if (nhan.has(m.nhan)) throw new Error(`dòng ${m.dong}: nhãn "${m.nhan}" trùng`); nhan.set(m.nhan, out.length); } continue; }
      if (m.du_lieu) { out.push(...m.du_lieu); continue; }
      if (out.length % chip.canh) throw new Error(`dòng ${m.dong}: lệnh không thẳng hàng ${chip.canh} byte`);
      const pc = out.length;
      const tim = t => { if (!nhan.has(t)) { if (luot2) throw new Error(`dòng ${m.dong}: không có nhãn "${t}"`); return 0; } return nhan.get(t); };
      const cuoi = (n, t) => tim(t) - (pc + n);
      let ops = m.ops.map(o => o && o.nhan && o.d === undefined ? BigInt(goc + tim(o.nhan)) : o);
      dong.push([pc, m.dong]);
      try {
        if (ops.some(o => o && o.nhan)) { const n = chip.ma(m.e, ops, cuoi).length; ops = ops.map(o => o && o.nhan ? { ...o, d: cuoi(n, o.nhan) + o.d } : o); }
        out.push(...chip.ma(m.e, ops, cuoi));
      } catch (err) { if (luot2) throw new Error(`dòng ${m.dong}: ${err.message}`); out.push(0, 0, 0, 0); }
    }
    return { ma: Uint8Array.from(out), dong };
  };
  lam(false);
  return { ...lam(true), nhan };
}

// Vỏ ELF64 tĩnh tối thiểu: một đoạn nạp đọc-ghi-chạy chứa cả mã và dữ liệu, điểm vào là byte mã đầu tiên.
function elf(chipTen, ma) {
  const h = Buffer.alloc(120), n = 120 + ma.length;
  h.set([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1]);
  h.writeUInt16LE(2, 16); h.writeUInt16LE(layChip(chipTen).may, 18); h.writeUInt32LE(1, 20);
  h.writeBigUInt64LE(BigInt(GOC), 24); h.writeBigUInt64LE(64n, 32);
  h.writeUInt16LE(64, 52); h.writeUInt16LE(56, 54); h.writeUInt16LE(1, 56);
  h.writeUInt32LE(1, 64); h.writeUInt32LE(7, 68);                       // PT_LOAD, R|W|X
  h.writeBigUInt64LE(0x400000n, 80); h.writeBigUInt64LE(0x400000n, 88);
  h.writeBigUInt64LE(BigInt(n), 96); h.writeBigUInt64LE(BigInt(n), 104); h.writeBigUInt64LE(0x10000n, 112);
  return Buffer.concat([h, Buffer.from(ma)]);
}

module.exports = { CHIP, GOC, tach, ghep, elf };

if (require.main === module) {
  const fs = require("fs");
  const [chipTen, vao, ra] = process.argv.slice(2);
  if (!chipTen || !vao || !ra) { console.error("Dùng: node chip/ghep.js <x86-64|arm64> vào.lenh ra [--tho]"); process.exit(2); }
  try {
    const { ma } = ghep(chipTen, fs.readFileSync(vao, "utf8"));
    fs.writeFileSync(ra, process.argv.includes("--tho") ? ma : elf(chipTen, ma), { mode: 0o755 });
  } catch (e) { console.error(e.message); process.exit(1); }
}
