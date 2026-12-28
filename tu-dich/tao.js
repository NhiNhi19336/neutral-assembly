// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Sinh <chip>.lenh từ các tệp .mam và khuôn câu dò từ bản JS / generates <chip>.lenh from the .mam sources and the probed templates.
//   node tu-dich/tao.js
"use strict";
const fs = require("fs"), path = require("path"), { REPO, BM, NHAP, khongKiem, bangMa } = require("./mau.js");
const { dich } = require(path.join(REPO, "tu-ghep/mam.js"));
const KIEU = { i32: 127, i64: 126, f32: 125, f64: 124, v128: 123 };
const LOAI = ["", "none", "bt", "lbl", "brt", "fn", "loc", "glb", "ci", "mem", "ml", "ln", "v16", "shf", "z", "zz", "rt", "vt", "tt", "dat", "dz", "elm", "et", "tbl", "i32", "i64", "f32", "f64"];
const so = o => o.sub === undefined ? o.code : (o.code - 251) * 256 + o.sub;
const le = (v, n) => Array.from({ length: n }, (_, i) => Number(BigInt.asUintN(64, BigInt(v)) >> BigInt(8 * i) & 255n));

const viet = s => JSON.stringify(s).replace(/\\u00([0-9a-f]{2})|\\([bfr])/g, (_, h, c) => "\\x" + (h || { b: "08", f: "0c", r: "0d" }[c]));

// Mỗi chip: nơi có khuôn, tệp .mam, thanh ghi gốc %0 %1 %2 …, chỉ thị riêng, và bảng cho trình hợp ngữ / per chip: templates, sources, base registers, directives, assembler tables
const CHIP = {
  x64: { ten: "x86-64", goc: ["x64", "hop-ngu", "x64-ma", "elf", "pe"], nen: "rspr13rdi", chiThi: ".intel_syntax:0 .short:12 .long:14", os: [["linux", ""], ["windows", "_WIN"]], bang: bangX64 },
  arm64: { ten: "ARM64", goc: ["arm64", "hop-ngu", "ma4", "elf"], nen: "sp x26x11x0 ", chiThi: ".word:14", os: [["linux", ""]], bang: bangMa4 },
  riscv64: { ten: "RISC-V", goc: ["riscv64", "hop-ngu", "ma4", "riscv64-ma", "elf"], nen: "sp ", chiThi: ".option:0 .word:14", os: [["linux", ""]], bang: bangMa4 },
};
const BO = Object.keys(CHIP);
const CHI_THI = ".globl:0 .text:1 .data:2 .bss:3 .p2align:4 .zero:5 .ascii:6 .byte:11 .quad:18";
const tu = (k, t, ...v) => [k, t.length, ...[0, 1, 2, 3].map(i => v[i] || 0), ...Buffer.from(t)];
function bangX64({ byte, hang }) {                                 // hằng 16 byte, đầu tệp DOS, bảng lệnh / 16-byte constants, the DOS stub, the instruction table
  const X = require(path.join(REPO, "src/x64-simd.js")).KONST, T = require("./x64-bang.js");
  byte("VKV", Object.values(X).flatMap(v => v.flatMap(x => le(x, 8))), "giá trị hằng 16 byte / vector constant values");
  byte("REG32", [...Buffer.from("eax edi edx r14d")], "thanh ghi 32 bit / 32-bit registers");
  byte("REG64", [...Buffer.from("raxrdirdxr14")], "thanh ghi 64 bit / 64-bit registers");
  byte("DOS", [...Buffer.from("4d5a780001000000040000000000000000000000000000004000000000000000", "hex"), ...Array(28).fill(0), 120, 0, 0, 0,
    ...Buffer.from("0e1fba0e00b409cd21b8014ccd21", "hex"), ...Buffer.from("This program cannot be run in DOS mode.$\0\0")], "đầu tệp DOS / the DOS stub");
  T.DANG.forEach((t, i) => { if (t) hang["I_" + t] = i; });
  hang.MAX_VK = 65536;
  return [...Object.entries(T.THANH_GHI).map(([t, v]) => tu(1, t, ...v)), ...Object.entries(T.LENH).map(([t, v]) => tu(3, t, ...v))];
}
function bangMa4({ byte, hang }, chip) {                           // bảng của do-ma.js, xem ma4.mam / the table from do-ma.js, see ma4.mam
  const { CHIP: C, docBang } = require("./do-ma.js"), B = docBang(chip), o = [], oSo = x => { const k = [x[0], x[1], x[2], x[3], x[4], x[8], ...le(x[5], 2), ...le(x[6], 4), ...le(x[7], 4)].join(); if (!o.includes(k)) o.push(k); return o.indexOf(k); };
  const nhan = [...new Set(B.map(t => t.nhan).filter(x => x !== "-"))].sort(), ghi = [], cho = [];
  nhan.forEach((n, i) => { hang["F_" + n] = i + 1; });
  for (const t of B) { cho.push(ghi.length); ghi.push(...le(t.goc, 4), nhan.indexOf(t.nhan) + 1, t.o.length, ...t.o.map(oSo)); while (ghi.length & 3) ghi.push(0); }
  if (o.length > 255) throw new Error("quá 255 loại ô bit");
  if (chip === "riscv64") { hang.N_ATTRS = 67; byte("ATTRS", [...Buffer.from("A\x42\0\0\0riscv\0\x01\x38\0\0\0\x05rv64i2p1_m2p0_a2p1_f2p2_d2p2_zicsr2p0_zifencei2p0\0")], "phần .riscv.attributes / the attributes section"); }
  byte("FIELDS", o.flatMap(x => x.split(",").map(Number)), "các ô bit, 16 byte mỗi ô / bit fields");
  byte("RECORDS", ghi, "mỗi dạng câu một bản ghi / one record per line shape");
  return [...Object.entries(C[chip].thanhGhi).map(([t, [c, n]]) => tu(1, t, c.charCodeAt(0), n)), ...Object.entries(C[chip].tu).map(([t, v]) => tu(4, t, v)), ...B.map((t, i) => tu(3, t.dang, ...le(hang.RECORDS + cho[i], 4)))];
}

function tao(chip) {
  const C = CHIP[chip], M = require(`./mau-${chip}.js`), hang = {}, dat = [], dem = new Map(), chu = [];
  let d = 1024;
  const byte = (ten, b, y) => { d = d + 7 & ~7; hang[ten] = d; dat.push("", `# ${ten}: ${y}`); for (let i = 0; i < b.length; i += 32) dat.push(`@0:11 ${d + i} ${b.slice(i, i + 32).join(" ")}`); d += b.length; };
  const cau = s => { if (!dem.has(s)) { dem.set(s, d); chu.push(`@0:11 ${d} ${viet(s + "\0")}`); d += Buffer.byteLength(s) + 1; } return dem.get(s); };
  LOAI.forEach((l, i) => { if (l) hang["K_" + l] = i; });
  const sig = Array(768 * 8).fill(0), opt = Array(768).fill(0), khuon = khongKiem(() => bangMa(M.KHUON));
  for (const o of BM.OPS) {
    if (M.KHUON.hep && o.code === 253) continue;                  // chip chưa có SIMD / no SIMD on this chip
    const loai = LOAI.indexOf(o.imm || "none"); if (loai < 1) throw new Error("loại toán hạng lạ: " + o.imm);
    const pop = (o.pop || []).map(t => KIEU[t]), lan = o.lanes ? Math.log2(16 / o.lanes) : 0;
    sig.splice(8 * so(o), 8, pop.length, ...[0, 1, 2].map(i => pop[i] || 0), KIEU[(o.push || [])[0]] || 0, loai, (o.align || 0) | lan << 4, 1);
    const k = khuon[o.key];
    if (k && k[0] && k[0] !== k[1]) throw new Error("khuôn ô hẹp khác ô rộng: @" + o.key);
    opt[so(o)] = cau(k ? k[1] : `\0    ${M.KHUON.dau || "//"} @${o.code}${o.sub === undefined ? ` (${o.ref})` : ""}\n` + (o.code === 253 ? `    // ${o.ref}\n` : ""));
  }
  const W = {};
  for (const [os, hau] of C.os) {
    const p = khongKiem(() => M.phanChay(os));
    for (const [k, v] of Object.entries(p)) if (typeof v === "string" && v[0] === "\0") hang["T_" + k + hau] = cau(v);
    W["NHAP" + hau] = p.WASI.map(([, s]) => cau(s));
  }
  const ten = (M.HANG16 || []).map(s => cau(s).toString() && dem.get(s));
  byte("OPT", opt.flatMap(x => le(x, 4)), "khuôn từng mã / template per opcode");
  byte("SIG", sig, "8 byte mỗi mã: số lấy ra, 3 kiểu, kiểu đẩy vào, loại số đi kèm, căn lề | log2 làn << 4, có / per opcode");
  for (const k in W) byte(k, W[k].flatMap(x => le(x, 4)), "khuôn hàm nhập WASI / WASI import templates");
  if (ten.length) byte("VKN", ten.flatMap(x => le(x, 4)), "tên hằng 16 byte / vector constant names");
  byte("SIGS", [...(M.HAM || NHAP).flatMap(([t, [p, r]]) => { const c = [96, p.length, ...p, r.length, ...r]; return [t.length, c.length, ...Buffer.from(t), ...c]; }), 0], "chữ ký các hàm WASI / WASI signatures");
  byte("BASES", [...Buffer.from(C.nen)], "thanh ghi gốc / base registers");
  const rieng = C.bang({ byte, hang }, chip), chung = `${CHI_THI} ${C.chiThi}`.split(" ").map(x => x.split(":")).map(([t, n]) => tu(2, t, +n));
  byte("WORDLIST", [...rieng, ...chung].flat().concat(0), "từ của trình hợp ngữ / the assembler's words");
  hang.HEAP = Math.ceil((d + 16384) / 1024) * 1024;
  const goc = ["../tu-ghep/chung", "doc", "kiem", "cau", "di", "du-lieu", ...C.goc, "chinh"];
  const r = dich(goc.map(t => ({ ten: path.basename(t) + ".mam", chu: fs.readFileSync(path.join(__dirname, t + ".mam"), "utf8") })), { hang, chuoi: d, het: hang.HEAP - 1024 });
  return ["# @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi", "# SPDX-License-Identifier: Apache-2.0", "#",
    `# Bộ dịch ${C.ten} của @_x viết bằng @_x: đọc .wasm ở đầu vào chuẩn, ghi chương trình ra đầu ra chuẩn. Tệp này sinh bởi tao.js, đừng sửa tay.`,
    `# The ${C.ten} translator of @_x written in @_x: .wasm on standard input, a program on standard output. Generated by tao.js; do not edit.`, "",
    ...r.nhap, `@0:5 ${Math.ceil(hang.HEAP / 65536)} 4096`, "@0:7 2 0 memory", ...r.khai, ...r.ma, "", "# Chuỗi / strings", ...r.chuoi, "", "# Khuôn câu / text templates", ...chu, ...dat, ""].map(s => s.trimEnd()).join("\n");
}
module.exports = { tao, BO };
if (require.main === module) for (const c of BO) fs.writeFileSync(path.join(__dirname, c + ".lenh"), tao(c));
