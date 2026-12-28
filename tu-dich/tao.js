// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Sinh x64.lenh từ các tệp .mam và khuôn câu dò từ bản JS / generates x64.lenh from the .mam sources and the probed templates.
//   node tu-dich/tao.js
"use strict";
const fs = require("fs"), path = require("path"), { REPO, BM, khongKiem } = require("./mau.js");
const { dich } = require(path.join(REPO, "tu-ghep/mam.js")), WASI = require(path.join(REPO, "src/wasi.js"));
const KIEU = { i32: 127, i64: 126, f32: 125, f64: 124, v128: 123 };
const LOAI = ["", "none", "bt", "lbl", "brt", "fn", "loc", "glb", "ci", "mem", "ml", "ln", "v16", "shf", "z", "zz", "rt", "vt", "tt", "dat", "dz", "elm", "et", "tbl", "i32", "i64", "f32", "f64"];
const so = o => o.sub === undefined ? o.code : (o.code - 251) * 256 + o.sub;
const le = (v, n) => Array.from({ length: n }, (_, i) => Number(BigInt.asUintN(64, BigInt(v)) >> BigInt(8 * i) & 255n));

const viet = s => JSON.stringify(s).replace(/\\u00([0-9a-f]{2})|\\([bfr])/g, (_, h, c) => "\\x" + (h || { b: "08", f: "0c", r: "0d" }[c]));

const BO = ["x64"];
function tao(chip) {
  const M = require("./mau-x64.js"), XS = require(path.join(REPO, "src/x64-simd.js"));
  const hang = { MAX_VK: 65536 }, dat = [], dem = new Map(), chu = [];
  let d = 1024;
  const byte = (ten, b, y) => { d = d + 7 & ~7; hang[ten] = d; dat.push("", `# ${ten}: ${y}`); for (let i = 0; i < b.length; i += 32) dat.push(`@0:11 ${d + i} ${b.slice(i, i + 32).join(" ")}`); d += b.length; };
  const cau = s => { if (!dem.has(s)) { dem.set(s, d); chu.push(`@0:11 ${d} ${viet(s + "\0")}`); d += Buffer.byteLength(s) + 1; } return dem.get(s); };
  LOAI.forEach((l, i) => { if (l) hang["K_" + l] = i; });
  const sig = Array(768 * 8).fill(0), opt = Array(768).fill(0), khuon = khongKiem(M.bangMa);
  for (const o of BM.OPS) {
    const loai = LOAI.indexOf(o.imm || "none"); if (loai < 1) throw new Error("loại toán hạng lạ: " + o.imm);
    const pop = (o.pop || []).map(t => KIEU[t]), lan = o.lanes ? Math.log2(16 / o.lanes) : 0;
    sig.splice(8 * so(o), 8, pop.length, ...[0, 1, 2].map(i => pop[i] || 0), KIEU[(o.push || [])[0]] || 0, loai, (o.align || 0) | lan << 4, 1);
    const k = khuon[o.key];
    if (k && k[0] && k[0] !== k[1]) throw new Error("khuôn ô hẹp khác ô rộng: @" + o.key);
    opt[so(o)] = cau(k ? k[1] : `\0    // @${o.code}${o.sub === undefined ? ` (${o.ref})` : ""}\n` + (o.code === 253 ? `    // ${o.ref}\n` : ""));
  }
  const W = {};
  for (const [os, hau] of [["linux", ""], ["windows", "_WIN"]]) {
    const p = khongKiem(() => M.phanChay(os));
    for (const [k, v] of Object.entries(p)) if (typeof v === "string" && v[0] === "\0") hang["T_" + k + hau] = cau(v);
    W["NHAP" + hau] = p.WASI.map(([, s]) => cau(s));
  }
  const ten = M.HANG16.map(s => cau(s).toString() && dem.get(s));
  byte("OPT", opt.flatMap(x => le(x, 4)), "khuôn từng mã / template per opcode");
  byte("SIG", sig, "8 byte mỗi mã: số lấy ra, 3 kiểu, kiểu đẩy vào, loại số đi kèm, căn lề | log2 làn << 4, có / per opcode");
  for (const k in W) byte(k, W[k].flatMap(x => le(x, 4)), "khuôn hàm nhập WASI / WASI import templates");
  byte("VKN", ten.flatMap(x => le(x, 4)), "tên hằng 16 byte / vector constant names");
  byte("VKV", M.HANG16.flatMap(k => XS.KONST[k].flatMap(v => le(v, 8))), "giá trị hằng 16 byte / vector constant values");
  byte("SIGS", [...Object.entries(WASI.FUNCS).flatMap(([t, [p, r]]) => { const c = [96, p.length, ...p, r.length, ...r]; return [t.length, c.length, ...Buffer.from(t), ...c]; }), 0], "46 chữ ký WASI / WASI signatures");
  byte("BASES", [...Buffer.from("rspr13rdi")], "thanh ghi gốc / base registers");
  byte("REG32", [...Buffer.from("eax edi edx r14d")], "thanh ghi 32 bit / 32-bit registers");
  byte("REG64", [...Buffer.from("raxrdirdxr14")], "thanh ghi 64 bit / 64-bit registers");
  byte("DOS", [...Buffer.from("4d5a780001000000040000000000000000000000000000004000000000000000", "hex"), ...Array(28).fill(0), 120, 0, 0, 0,
    ...Buffer.from("0e1fba0e00b409cd21b8014ccd21", "hex"), ...Buffer.from("This program cannot be run in DOS mode.$\0\0")], "đầu tệp DOS / the DOS stub");
  const T = require("./x64-bang.js");
  byte("WORDLIST", T.bang, "từ của trình hợp ngữ / the assembler's words");
  T.DANG.forEach((t, i) => { if (t) hang["I_" + t] = i; });
  hang.HEAP = Math.ceil((d + 16384) / 1024) * 1024;
  const goc = [["../tu-ghep/", "chung"], ["", "doc"], ["", "kiem"], ["", "cau"], ["", "di"], ["", "x64"], ["", "hop-ngu"], ["", "x64-ma"], ["", "elf"], ["", "pe"], ["", "chinh"]];
  const r = dich(goc.map(([t, ten]) => ({ ten: ten + ".mam", chu: fs.readFileSync(path.join(__dirname, t, ten + ".mam"), "utf8") })), { hang, chuoi: d, het: hang.HEAP - 1024 });
  return ["# @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi", "# SPDX-License-Identifier: Apache-2.0", "#",
    "# Bộ dịch x86-64 của @_x viết bằng @_x: đọc .wasm ở đầu vào chuẩn, ghi chương trình ra đầu ra chuẩn. Tệp này sinh bởi tao.js, đừng sửa tay.",
    "# The x86-64 translator of @_x written in @_x: .wasm on standard input, a program on standard output. Generated by tao.js; do not edit.", "",
    ...r.nhap, `@0:5 ${Math.ceil(hang.HEAP / 65536)} 4096`, "@0:7 2 0 memory", ...r.khai, ...r.ma, "", "# Chuỗi / strings", ...r.chuoi, "", "# Khuôn câu / text templates", ...chu, ...dat, ""].map(s => s.trimEnd()).join("\n");
}
module.exports = { tao, BO };
if (require.main === module) for (const c of BO) fs.writeFileSync(path.join(__dirname, c + ".lenh"), tao(c));
