// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// So khớp từng byte: sinh mọi dạng trong bảng với nhiều toán hạng biên, ghép bằng chip/ghep.js và bằng trình hợp ngữ chuẩn
// (GNU as nếu có cho đúng chip, không thì LLVM: llvm-mc hoặc clang), rồi so hai dãy byte.
// Byte-for-byte check against a standard assembler (GNU as when available for that chip, otherwise LLVM).
//
//   node chip/kiem.js            (cả hai chip / both chips)
"use strict";
const fs = require("fs"), os = require("os"), path = require("path"), cp = require("child_process");
const { CHIP, ghep } = require("./ghep.js");

const co = c => { try { cp.execFileSync("sh", ["-c", `command -v ${c}`], { stdio: "pipe" }); return true; } catch { return false; } };
const mayLa = os.arch() === "x64" ? "x86-64" : os.arch() === "arm64" ? "arm64" : "";
// Chọn trình hợp ngữ: trả { ten, dich(tệp .s, tệp .o) } hoặc null.
function congCu(chipTen) {
  const gnu = chipTen === "x86-64" ? "x86_64-linux-gnu-as" : "aarch64-linux-gnu-as";
  const triple = chipTen === "x86-64" ? "x86_64-linux-gnu" : "aarch64-linux-gnu";
  if (co(gnu)) return { ten: "GNU as (" + gnu + ")", dich: (s, o) => cp.execFileSync(gnu, ["-o", o, s], { stdio: "pipe" }) };
  if (mayLa === chipTen && co("as") && /GNU/.test(cp.execFileSync("as", ["--version"]).toString())) return { ten: "GNU as", dich: (s, o) => cp.execFileSync("as", ["-o", o, s], { stdio: "pipe" }) };
  if (chipTen === "x86-64") return null;   // x86-64 chỉ so với GNU as: bài dùng tiền tố {load} mà LLVM không có
  for (const m of ["llvm-mc", ...[22, 21, 20, 19, 18, 17, 16, 15, 14].map(v => "llvm-mc-" + v)])
    if (co(m)) return { ten: m, dich: (s, o) => cp.execFileSync(m, ["-triple=" + triple, "-filetype=obj", "-o", o, s], { stdio: "pipe" }) };
  if (co("clang")) return { ten: "clang", dich: (s, o) => cp.execFileSync("clang", ["--target=" + triple, "-c", "-x", "assembler", "-o", o, s], { stdio: "pipe" }) };
  return null;
}
const objcopy = () => ["llvm-objcopy", ...[22, 21, 20, 19, 18, 17, 16, 15, 14].map(v => "llvm-objcopy-" + v), "objcopy"].find(co);

// Bộ toán hạng biên cho mỗi loại. / Edge operands per operand kind.
function mau(chipTen) {
  const x86 = chipTen === "x86-64";
  const reg = x86 ? [0, 1, 4, 5, 7, 8, 12, 13, 15] : [0, 1, 15, 29, 30, 31];
  const nho = x86 ? [...reg.flatMap(r => [0, 8, -8, 0x12345, -2147483648].map(d => `[${r}${d < 0 ? d : "+" + d}]`)),
      "[0+1*1]", "[4+5*8+8]", "[13+12*2-8]", "[12+13*4+74565]", "[5+15*8-2147483648]", "[15+8*1+2147483647]", "[7+0*2]", "[dau]", "[dau-129]", "[cuoi+8]", "[cuoi-2]"]
    : [0, 1, 15, 30, 31].flatMap(r => [`[${r}]`, `[${r}+8]`, `[${r}+504]`, `[${r}-512]`, `[${r}+4088]`, `[${r}+32760]`,
      `[${r}+1]`, `[${r}+2]`, `[${r}+4]`, `[${r}+255]`, `[${r}-256]`, `[${r}+8190]`, `[${r}+16380]`]);
  return {
    r: reg.map(String), m: nho, rm: [...reg.map(String), ...nho], x: reg.map(String), xm: [...reg.map(String), ...nho],
    i8: ["0", "1", "-1", "127", "-128"], i6: ["0", "2", "31", "63"], i16: ["128", "-129", "4096", "32767", "-32768"], i32: ["128", "-129", "4096", "2147483647", "-2147483648"], i32u: ["0", "1", "-1", "2147483648", "4294967295"],
    i64: ["0", "1", "-1", "4294967296", "9223372036854775807", "18446744073709551615"],
    u12: ["0", "1", "4095"], u16: ["0", "1", "65535", "4660"], dich: ["0", "16", "32", "48"], dk: Array.from({ length: 16 }, (_, i) => String(i)),
    nhan: ["dau", "cuoi"],
  };
}

// Sinh bài: mỗi dòng một lệnh. Tích các bộ mẫu, cắt bớt cho gọn nhưng vẫn qua mọi giá trị biên của từng toán hạng.
function sinhBai(chipTen, chip = CHIP[chipTen]) {
  const M = mau(chipTen), dong = [];
  for (const e of chip.bang) {
    let loai = chip.toanHang(e).map(l => M[l]);
    // Những ca trình hợp ngữ chuẩn tự đổi sang dạng ngắn hơn (cùng nghĩa, khác byte): bỏ khỏi bài so, ghi trong chip/README.md.
    if (e.kieu === "rm_i32" && (e.op[0] === 0x81 || e.op[0] === 0xf7)) loai = [loai[0].filter(t => t !== "0"), loai[1]];   // rax có dạng tích lũy 05/0D/.../A9
    if (e.kieu === "rm8_i8") loai = [loai[0].filter(t => t !== "0"), loai[1]];                   // al có dạng tích lũy 3C
    if (e.kieu === "rm_sh") loai = [loai[0], loai[1].filter(t => t !== "1")];                     // dịch 1 có dạng D1
    if (e.kieu === "rm_i32" && e.op[0] === 0xc7) loai = [loai[0], [...loai[1], "0", "-1"]];
    if (e.kieu === "rm_i32" && e.op[0] === 0xc7 && (e.w32 || e.w16)) loai = [loai[0].filter(t => t.startsWith("[")), loai[1]];   // movl $i, %r32 có dạng B8+r
    if (e.ten === "xchg") loai = loai.map(l => l.filter(t => t !== "0"));                        // xchg với rax có dạng 90+r
    const n = Math.max(...loai.map(l => l.length), 1);
    for (let i = 0; i < n; i++) for (let j = 0; j < (loai.length > 1 ? 3 : 1); j++) {
      const ops = loai.map((l, k) => l[(i + j * (k + 1) * 3) % l.length]);
      dong.push({ e, ops });
    }
  }
  return dong;
}

// Ghép cả bài bằng hai cách và so. Trả { cong_cu, so_lenh, loi: [mô tả], bo: số lệnh bị bộ ghép từ chối (ràng buộc của chip) }.
// tuy.cc: trình hợp ngữ khác (dùng cho so chéo); tuy.boLoad: bỏ dòng có {load} (LLVM không có tiền tố này) và xchg hai thanh ghi (LLVM đổi chỗ hai ô).
function soKhop(chipTen, chip = CHIP[chipTen], tuy = {}) {
  const cc = tuy.cc !== undefined ? tuy.cc : congCu(chipTen), oc = objcopy();
  if (!cc || !oc) return { bo_qua: `thiếu trình hợp ngữ hoặc objcopy cho ${chipTen}` };
  const bai = [];
  for (const d of sinhBai(chipTen, chip)) {
    const src = `${d.e.so} ${d.ops.join(" ")}`;
    try { ghep(chip, `@0:1 dau\n${src}\n@0:1 cuoi\n`); bai.push({ ...d, src }); } catch { /* bộ ghép từ chối (vd ldp hai đích trùng): không đưa vào bài so */ }
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "atx-chip-"));
  try {
    const opsChuan = d => chip.toanHang(d.e).map((l, k) => {
      const t = d.ops[k];
      if (l === "r" || l === "x" || ((l === "rm" || l === "xm") && !t.startsWith("["))) return { r: Number(t) };
      if (l === "m" || l === "rm" || l === "xm") {
        const n = /^\[([a-z]+)([+-]\d+)?\]$/.exec(t); if (n) return { nhan: n[1], d: Number(n[2] || 0) };
        const m = /^\[(\d+)(?:\+(\d+)\*(\d+))?(?:([+-])(\d+))?\]$/.exec(t);
        const o = { m: Number(m[1]), d: m[5] ? Number(m[5]) * (m[4] === "-" ? -1 : 1) : 0 };
        if (m[2] !== undefined) { o.i = Number(m[2]); o.s = Number(m[3]); }
        return o;
      }
      return l === "nhan" ? t : l === "i64" ? t : Number(t);
    });
    const viet = d => chipTen === "x86-64" ? chip.att(d.e, opsChuan(d)) : chip.asm(d.e, opsChuan(d));
    if (tuy.boLoad) for (let i = bai.length - 1; i >= 0; i--) if (/\{load\}|\{store\}|^xchg\w %\w+, %/.test(viet(bai[i]))) bai.splice(i, 1);
    const s = ["dau:", ...bai.map(viet), "cuoi:", ""].join("\n");
    fs.writeFileSync(path.join(tmp, "a.s"), (chipTen === "x86-64" ? "\t.text\n" : "\t.text\n") + s);
    try { cc.dich(path.join(tmp, "a.s"), path.join(tmp, "a.o")); }
    catch (e) { return { cong_cu: cc.ten, so_lenh: bai.length, loi: ["trình hợp ngữ báo lỗi: " + String(e.stderr || e.message).split("\n").slice(0, 6).join(" | ")] }; }
    cp.execFileSync(oc, ["-O", "binary", "--only-section=.text", path.join(tmp, "a.o"), path.join(tmp, "a.bin")]);
    const chuan = fs.readFileSync(path.join(tmp, "a.bin"));
    const ta = ghep(chip, ["@0:1 dau", ...bai.map(d => d.src), "@0:1 cuoi", ""].join("\n"));
    const hong = [];
    // so từng lệnh theo vị trí bộ ghép tính ra / compare instruction by instruction
    ta.dong.forEach(([pc], i) => {
      const het = i + 1 < ta.dong.length ? ta.dong[i + 1][0] : ta.ma.length;
      const a = Buffer.from(ta.ma.subarray(pc, het)), b = chuan.subarray(pc, het);
      if (!a.equals(b)) hong.push({ nhan: chip.toanHang(bai[i].e).includes("nhan") || / \[[a-z]/.test(bai[i].src), s: `${bai[i].src}  (${viet(bai[i])}): ta ${a.toString("hex")} / chuẩn ${b.toString("hex")}` });
    });
    // Lệnh nhảy tới nhãn lệch theo khi một lệnh khác dài ngắn sai: báo lệnh không có nhãn trước cho thấy chỗ gốc.
    const loi = [...hong.filter(h => !h.nhan), ...hong.filter(h => h.nhan)].slice(0, 10).map(h => h.s);
    if (chuan.length !== ta.ma.length) loi.push(`độ dài khác: ta ${ta.ma.length} byte, chuẩn ${chuan.length} byte`);
    return { cong_cu: cc.ten, so_lenh: bai.length, so_dang: new Set(bai.map(d => d.e.so)).size, loi };
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

// So chéo với LLVM (llvm-mc) cho cả hai chip, độc lập với GNU as. x86-64 bỏ các dòng {load} (thanh ghi với thanh ghi ở dạng r, r/m);
// mỗi dạng đó vẫn được so qua các dòng có ô nhớ.
function llvmMc(chipTen) {
  const triple = chipTen === "x86-64" ? "x86_64-linux-gnu" : "aarch64-linux-gnu";
  for (const m of ["llvm-mc", ...[22, 21, 20, 19, 18, 17, 16, 15, 14].map(v => "llvm-mc-" + v)])
    if (co(m)) return { ten: m, dich: (s, o) => cp.execFileSync(m, ["-triple=" + triple, "-filetype=obj", "-o", o, s], { stdio: "pipe" }) };
  return null;
}
const soCheo = (chipTen, chip = CHIP[chipTen]) => soKhop(chipTen, chip, { cc: llvmMc(chipTen), boLoad: chipTen === "x86-64" });

module.exports = { sinhBai, soKhop, soCheo, congCu };

if (require.main === module) {
  let hong = false;
  for (const c of Object.keys(CHIP)) {
    const r = soKhop(c);
    if (r.bo_qua) { console.log(`${c}: bỏ qua, ${r.bo_qua}`); continue; }
    if (r.so_dang !== CHIP[c].bang.length) r.loi.push(`chỉ ${r.so_dang}/${CHIP[c].bang.length} dạng vào bài so (bộ ghép từ chối mọi mẫu của dạng còn lại)`);
    console.log(`${c}: ${r.so_lenh} lệnh, ${r.so_dang} dạng, so với ${r.cong_cu}: ${r.loi.length ? "HỎNG" : "khớp từng byte"}`);
    r.loi.forEach(l => console.log("   " + l));
    if (r.loi.length) hong = true;
    const r2 = soCheo(c);
    if (r2.bo_qua) { console.log(`${c}: so chéo bỏ qua, ${r2.bo_qua}`); continue; }
    if (r2.so_dang !== CHIP[c].bang.length) r2.loi.push(`chỉ ${r2.so_dang}/${CHIP[c].bang.length} dạng vào bài so chéo`);
    console.log(`${c}: so chéo ${r2.so_lenh} lệnh, ${r2.so_dang} dạng, với ${r2.cong_cu}: ${r2.loi.length ? "HỎNG" : "khớp từng byte"}`);
    r2.loi.forEach(l => console.log("   " + l));
    if (r2.loi.length) hong = true;
  }
  process.exitCode = hong ? 1 : 0;
}
