// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Khuôn câu của bộ dịch ARM64, dò từ src/arm64.js (xem mau.js) / ARM64 text templates probed from src/arm64.js.
"use strict";
const path = require("path"), { REPO, wasm, esc, cat, thay, hamNhap } = require("./mau.js"), A = require(path.join(REPO, "src/arm64.js"));
const nap = (r, v) => { let o = "", s = 0; for (; v || !o; v = Math.floor(v / 65536), s += 16) if (v % 65536 || !v) o += `    mov${o ? "k" : "z"} x${r}, #${v % 65536}, lsl #${v ? s : 48}\n`; return o; };
const KHUON = {
  dich: A.compile, so: [[700, 40], [900, 61]], o: /(?<=\[sp, #)\d+/g, nap, lech: n => nap(12, n) + "    add x10, x10, x12\n",
  cap: t => t.replace(nap(14, 4324), esc(5, 1, 14)), tru: t => t.replace(nap(12, 7), esc(5, 7, 12)),
  lan: (t, [l]) => t.replace(new RegExp(`(?<=v0\\.[bhsd]\\[)${l}\\]`, "g"), esc(4, 2) + "]"),
};
function phanChay() {
  const ra = {}, goi = (f, o) => A.compile(wasm(f), o).asm, nf = 1237, a = goi({ codes: Array(nf).fill([[], [11]]), mem: [3, 7919] });
  ra.DAU = "\0" + cat(a, "// Sinh bởi", "f0:\n");
  ra.VAO = "\0" + cat(a, "\n    .globl _start", "    movz x27,");
  ra.SAU = "\0" + cat(a, "    adrp x26, __globals", ".Lloop:");
  ra.VONG = thay(cat(a, ".Lloop:", "__trap_unreachable:"), [[nap(9, nf), esc(5, 0, 9)], ["lsl x1, x22, #3", "lsl x1, x22, #" + esc(4, 2)], ["lsl x2, x2, #3", "lsl x2, x2, #" + esc(4, 2)]]);
  ra.BAY = "\0" + cat(a, "__trap_unreachable:", "    .quad f0\n");
  ra.TLEN = "\0" + cat(a, "    .p2align 3\n__tlen:", "__globals:");
  [ra.CHUNG, ra.WASI] = hamNhap(goi);
  const cw = goi({ types: [[[], []], [[], [127]]], imports: [["wasi_snapshot_preview1", "sched_yield", 1]], codes: [[[], [11]]], exports: [["_start", 0, 1]], mem: [3, 7] });
  ra.VAO_WASI = "\0" + cat(cw, "\n    .globl _start", "    movz x27,");
  ra.DL_WASI = "\0" + cat(cw, "__sigign:", "__globals:");
  ra.BSS = thay(cat(a, "\n    .bss", "    .p2align 16\n__mem:"), [["__iov:\n    .zero 16\n", `__iov:\n    .zero ${esc(4, 1)}\n`], ["__args:\n    .zero 16\n", `__args:\n    .zero ${esc(4, 0)}\n`]]);
  ra.BSS_WASI = "\0" + cat(cw, "    .p2align 4\n__fdt:", "    .p2align 16\n__mem:");
  return ra;
}
module.exports = { KHUON, phanChay };
