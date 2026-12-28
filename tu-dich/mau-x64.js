// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Khuôn câu của bộ dịch x86-64, dò từ src/x64.js (xem mau.js) / x86-64 text templates probed from src/x64.js.
"use strict";
const path = require("path"), { REPO, BM, wasm, uleb, vec, dien, esc } = require("./mau.js");
const X = require(path.join(REPO, "src/x64.js")), XS = require(path.join(REPO, "src/x64-simd.js")), WASI = require(path.join(REPO, "src/wasi.js"));
const i32 = 127, i64 = 126, v128 = 123, fref = 112, xref = 111;
const HANG16 = Object.keys(XS.KONST);

// Dò một mã: thân hàm = H lần local.get, block end, MÃ, block end, unreachable / probe one opcode
function doMa(ma, rong, so, off) {
  const [NL, H] = so, S = rong ? 16 : 8;
  const code = [...Array(H).fill([32, 0]).flat(), 2, 64, 11, ...ma, 2, 64, 11, 0, 11];
  const r = X.compile(wasm({ types: [[[], []]], tables: Array.from({ length: 5 }, (_, i) => [fref, 5, 4321 + i]), mem: [1, 7], globals: [[i32, 1, 65, 0, 11]],
    elems: Array(5).fill([1, 0, 0]), datas: Array(5).fill([1, 0]), codes: [[[[NL, rong ? v128 : i64]], code]] }));
  if (r.wide !== !!rong) throw new Error("sai bề rộng ô");
  const m = r.asm.match(/ {4}\/\/ @2 \(block\)\n {4}\/\/ @11 \(end\)\n\.L(\d+):\n([^]*?) {4}\/\/ @2 \(block\)\n {4}\/\/ @11 \(end\)\n\.L(\d+):\n {4}\/\/ @0 /);
  return { chu: m[2], lab: +m[1] + 1, nl: +m[3] - m[1] - 1, slot: k => S * (NL + H - k), off };
}
// par: số đánh dấu -> chỉ số tham số / marker numbers that become parameters
function khuonMa(ma, rong, { mem, lan, chiSo } = {}) {
  const lam = (so, off, i, j, l) => doMa(mem ? [...ma, 0, ...uleb(off), ...(lan ? [l] : [])] : lan ? [...ma, l] : chiSo ? [...ma, ...chiSo(i, j)] : ma, rong, so, off);
  const a = lam([1000, 40], 54321, 3, 2, lan && lan[0]), b = lam([2100, 61], 3333333, 1, 4, lan && lan[0] - 1);
  let t = a.chu;
  if (chiSo) t = t.replace(/(?<=__(?:tab|tsz|elem|elen|data|dlen))[32]/g, n => esc(4, n === "3" ? 0 : 1)).replace(", 4324\n", ", " + esc(4, 1) + "\n");
  if (mem) t = t.replace("    add rax, 54321\n", esc(6));
  if (lan) t = t.replace(new RegExp(`(?<=\\[rsp \\+ \\d+ )\\+ ${lan[0] * lan[1]}\\]`, "g"), "+ " + esc(4, 1) + "]");
  t = t.replace(/\.L(\d+)/g, (_, n) => esc(3, n - a.lab));
  t = t.replace(/(?<=\[rsp \+ )\d+/g, n => { for (let k = 0; k < 8; k++) { const c = n - a.slot(k); if (c === 0) return esc(1, k); if (c > 0 && c < 8) return esc(2, k, c); } throw new Error("độ lệch lạ " + n); });
  t = t.replace(/__vk_(\w+)/g, (_, n) => "__vk_" + esc(7, HANG16.indexOf(n)));
  t = S1(a.nl) + t;
  const g = { slot: b.slot, lab: b.lab, par: chiSo ? [1, chiSo.length > 1 ? 4 : 4322] : [3333333, lan && (lan[0] - 1) * lan[1]], them: () => "    add rax, 3333333\n", ten: HANG16 };
  if (dien(t, g) !== b.chu) throw new Error(`khuôn @${ma} không khớp lần dò hai:\n${dien(t, g)}\n--\n${b.chu}`);
  return t;
}
const S1 = n => String.fromCharCode(n);

// Khuôn từng mã: [ô hẹp, ô rộng]; mã có số riêng (nhảy, gọi, biến, hằng) viết ở x64.mam / opcodes with their own numbers are written in x64.mam
const RIENG = new Set(["bt", "lbl", "brt", "fn", "ci", "loc", "glb", "i32", "i64", "f32", "f64", "v16", "shf", "vt", "rt"]);
const CHI_SO = { tbl: i => [i], dat: i => [i], elm: i => [i], dz: i => [i, 0], et: (i, j) => [i, j], tt: (i, j) => [i, j] };
function bangMa() {
  const ra = {};
  for (const o of BM.OPS) {
    if (RIENG.has(o.imm) || [0, 5, 11, 15, 27].includes(o.code)) continue;
    const ma = o.sub === undefined ? [o.code] : [o.code, ...uleb(o.sub)], z = o.imm === "z" ? [0] : o.imm === "zz" ? [0, 0] : [];
    const them = { mem: o.imm === "mem" || o.imm === "ml", lan: /^(ln|ml)$/.test(o.imm) ? [o.lanes - 1, 16 / o.lanes] : null, chiSo: CHI_SO[o.imm] };
    const r = khuonMa([...ma, ...z], true, them);
    ra[o.key] = [o.code === 253 ? null : khuonMa([...ma, ...z], false, them), r];
  }
  return ra;
}

// ---- Phần chạy: cắt theo mốc, thay số đánh dấu / the runtime: cut at landmarks, replace markers ----
const cat = (s, tu, den) => { const i = s.indexOf(tu); if (i < 0) throw new Error("không thấy mốc " + tu); const j = den === null ? s.length : s.indexOf(den, i + tu.length); if (j < 0) throw new Error("không thấy mốc " + den); return s.slice(i, j); };
const thay = (t, m) => { for (const [a, b] of m) { if (!t.includes(a)) throw new Error("không thấy số " + a); t = t.split(a).join(b); } return "\0" + t; };
function phanChay(os) {
  const w = os === "windows", ra = {};
  const goi = (f, o) => X.compile(wasm(f), { os, ...o }).asm;
  const nf = 1237, cap = 7919, thuong = n => ({ codes: Array(n).fill([[], [11]]), mem: [3, cap] });
  const a = goi(thuong(nf));
  ra.DAU = "\0" + cat(a, "// Sinh bởi", "\nf0:");
  ra.VAO = "\0" + cat(a, "\n    .globl _start", "    mov eax, 1048576");
  ra.NGAN_XEP = "\0" + cat(a, "    mov eax, 1048576", "    mov r14d,");
  const sau = cat(a, "    mov r14d, 196608\n", ".Lloop:").replace(/^.*\n/, "");
  if (!w) ra.SAU = "\0" + sau;
  else {                                                          // tay nắm vào ra; giữ chỗ bộ nhớ; xin trang đầu / standard handles; reserve memory; commit the first pages
    const m = sau.match(/^([^]*__h2\], rax\n)([^]*)    mov edx, 518979584\n([^]*mov r15, rax\n)([^]*)$/);
    ["TAY_NAM", "GIU1", "GIU2", "XIN"].forEach((k, i) => { ra[k] = "\0" + m[i + 1]; });
  }
  ra.VONG = thay(cat(a, ".Lloop:", "__trap_unreachable:"), [[`mov eax, ${nf}\n`, "mov eax, " + esc(4, 0) + "\n"], [`cmp rdx, ${cap}\n`, "cmp rdx, " + esc(4, 1) + "\n"], ["shl rsi, 3", "shl rsi, " + esc(4, 2)], ["shl rdx, 3", "shl rdx, " + esc(4, 2)]]);
  ra.BAY = "\0" + cat(a, "__trap_unreachable:", "    .quad f0\n");
  ra.TLEN = "\0" + cat(a, "    .p2align 3\n__tlen:", "    .p2align 4\n__globals:");
  // hàm nhập WASI / imported WASI functions
  const nhap = Object.entries(WASI.FUNCS), sig = nhap.map(([, s]) => s);
  const lay = (thuTu) => goi({ types: [[[], []], ...thuTu.map(i => sig[i])], imports: thuTu.map((i, j) => ["wasi_snapshot_preview1", nhap[i][0], j + 1]), codes: [[[], [11]]], mem: [1, 7] }, { mode: "goi" });
  const xuoi = nhap.map((_, i) => i), nguoc = [...xuoi].reverse(), A = lay(xuoi), Bn = lay(nguoc);
  // đoạn chung sau các hàm nhập = phần đuôi giống nhau của hai thứ tự, tính từ nhãn __ đầu tiên / shared helpers = the common tail of both orders, from its first __ label
  const [cA, cB] = [A, Bn].map(s => cat(s, "\nf0:\n    // nhập ", "\n__trap_unreachable:\n"));
  let n = 0; while (cA[cA.length - 1 - n] === cB[cB.length - 1 - n]) n++;
  let duoi = cA.slice(cA.length - n); duoi = duoi.slice(duoi.search(/^__\w+:/m)) + "\n";
  ra.CHUNG = "\0" + duoi;
  const khoi = (s, i) => { const x = s.indexOf(`\nf${i}:\n    // nhập `) + 1, y = s.indexOf(`\nf${i + 1}:\n    // nhập `); return s.slice(x, y < 0 ? s.indexOf("\n" + duoi) + 1 : y + 1); };
  ra.WASI = nhap.map(([ten], i) => {
    const doi = (s, j) => s.replace(new RegExp(`(?<=^|\\.Lw)f?${j}(?=[_:])`, "gm"), x => (x[0] === "f" ? "f" : "") + esc(4, 0));
    const x = "\0" + doi(khoi(A, i), i), y = "\0" + doi(khoi(Bn, nhap.length - 1 - i), nhap.length - 1 - i);
    if (x !== y || !x.includes("." + ten)) throw new Error("hàm nhập không khớp: " + ten);
    return [ten, x];
  });
  const cw = goi({ types: [[[], []]], imports: [["wasi_snapshot_preview1", "sched_yield", 1]].map(x => [x[0], x[1], 1]), codes: [[[], [11]]], exports: [["_start", 0, 1]], mem: [3, 7], types: [[[], []], [[], [i32]]] });
  ra.VAO_WASI = "\0" + cat(cw, "\n    .globl _start", "    mov eax, 1048576");
  const s2 = cat(cw, "    mov r14d, 196608\n", "    lea rdi, [rip + __args]\n    call f1\n");
  if (w) { if (!s2.endsWith("    call __wargs\n    call __winit\n")) throw new Error("mở đầu Windows đổi"); ra.WARGS = "\0" + cat(cw, "__wargs:", "__trap_unreachable:"); } else ra.SAU_WASI = "\0" + s2.slice(s2.indexOf("\n") + 1);
  ra.DL_WASI = "\0" + cat(cw, "    .p2align 3\n__nostack:", "    .p2align 4\n__globals:");
  ra.BSS_WASI = "\0" + cat(cw, "    .p2align 4\n__iov:".replace("__iov", w ? "__wts" : "__iov"), "    .p2align 12\n__mem:");
  ra.BSS = thay(cat(a, "\n    .bss", "    .p2align 12\n__mem:"), [["__args:\n    .zero 16\n", "__args:\n    .zero " + esc(4, 0) + "\n"]]);
  return ra;
}
module.exports = { bangMa, phanChay, HANG16 };
