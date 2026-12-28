// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Khuôn câu của bộ dịch RISC-V, dò từ src/riscv64.js (xem mau.js) / RISC-V text templates probed from src/riscv64.js.
"use strict";
const path = require("path"), { REPO, NHAP, wasm, esc, cat, thay, hamNhap } = require("./mau.js"), R = require(path.join(REPO, "src/riscv64.js")), { DONE } = require(path.join(REPO, "src/riscv64-wasi.js"));
const HAM = NHAP.filter(([t]) => DONE.includes(t));
// ô xa hơn 2 047 byte thì tính địa chỉ qua t6; lần dò hai đặt mọi ô ở xa để thử luôn dạng này / the second probe puts every slot far away, so both forms are checked
const cau = (c, o, kep) => { const xa = o + (kep ? 4 : 0) > 2047, g = n => xa ? n - o + "(t6)" : n + "(sp)"; return (xa ? `    li t6, ${o}\n    add t6, sp, t6\n` : "") + `    ${c}${g(o)}\n` + (kep ? `    sw zero, ${g(o + 4)}\n` : ""); };
const KHUON = {
  dich: R.compile, dau: "#", hep: true, so: [[40, 40], [600, 61]], o: /(?!)/g, cau, lech: n => `    li t2, ${n}\n    add t1, t1, t2\n`,
  cap: t => t.replace("li t4, 4324\n", "li t4, " + esc(4, 1) + "\n"), tru: t => t.replace("li t3, 7\n", "li t3, " + esc(4, 7) + "\n"),
};
function phanChay() {
  const ra = {}, goi = (f, o) => R.compile(wasm(f), o).asm, nf = 1237, a = goi({ codes: Array(nf).fill([[], [11]]), mem: [3, 7919] });
  ra.DAU = "\0" + cat(a, "// Sinh bởi", "f0:\n");
  ra.VAO = "\0" + cat(a, "\n    .globl _start", "    li s10,");
  ra.SAU = "\0" + cat(a, "    la s9, __globals", ".Lloop:");
  // nhãn .Lr<số dòng> của bản JS: số dòng tính từ đầu đoạn này (mã 5 = tham số + hằng, xem load_imm trong riscv64.mam)
  // the JS translator names these labels by line number: emitted as a parameter plus a constant
  const v = cat(a, ".Lloop:", "__minit:"), k = cat(a, "__minit:", "__trap_unreachable:"), dong = a.slice(0, a.indexOf("__minit:\n")).split("\n").length - 1;
  ra.VONG = thay(v, [[`li t1, ${nf}\n`, "li t1, " + esc(4, 0) + "\n"]]);
  ra.KHOI = "\0" + k.replace(/\.Lr(\d+)/g, (_, n) => { if (n - dong < 1 || n - dong > 127) throw new Error("nhãn .Lr xa quá"); return ".Lr" + esc(5, 1, n - dong); });
  ra.BAY = "\0" + cat(a, "__trap_unreachable:", "    .quad f0\n");
  ra.TLEN = "\0" + cat(a, "    .p2align 3\n__tlen:", "__globals:");
  [ra.CHUNG, ra.WASI] = hamNhap(goi, "#", HAM);
  const cw = goi({ types: [[[], []], [[], [127]]], imports: [["wasi_snapshot_preview1", "sched_yield", 1]], codes: [[[], [11]]], exports: [["_start", 0, 1]], mem: [3, 7], datas: [[0, 65, 0, 11, 1, 9]] });
  ra.VAO_WASI = "\0" + cat(cw, "\n    .globl _start", "    li s10,");
  ra.DL_WASI = "\0" + cat(cw, "__sigign:", "__data0:");
  ra.BSS = thay(cat(a, "\n    .bss", "    .p2align 16\n__mem:"), [["__args:\n    .zero 16\n", `__args:\n    .zero ${esc(4, 0)}\n`]]);
  ra.BSS_WASI = "\0" + cat(cw, "__ts:", "    .p2align 16\n__mem:");
  return ra;
}
module.exports = { KHUON, phanChay, HAM };
