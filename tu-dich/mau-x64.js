// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Khuôn câu của bộ dịch x86-64, dò từ src/x64.js (xem mau.js) / x86-64 text templates probed from src/x64.js.
"use strict";
const path = require("path"), { REPO, wasm, esc, cat, thay, hamNhap } = require("./mau.js");
const X = require(path.join(REPO, "src/x64.js")), XS = require(path.join(REPO, "src/x64-simd.js")), HANG16 = Object.keys(XS.KONST), i32 = 127;
const KHUON = {
  dich: X.compile, so: [[1000, 40], [2100, 61]], o: /(?<=\[rsp \+ )\d+/g, ten: HANG16, lech: n => `    add rax, ${n}\n`,
  cap: t => t.replace(", 4324\n", ", " + esc(4, 1) + "\n"),
  lan: (t, [l, co]) => t.replace(new RegExp(`(?<=\\[rsp \\+ \\d+ )\\+ ${l * co}\\]`, "g"), "+ " + esc(4, 1) + "]"),
};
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
  [ra.CHUNG, ra.WASI] = hamNhap(goi);
  const cw = goi({ types: [[[], []]], imports: [["wasi_snapshot_preview1", "sched_yield", 1]].map(x => [x[0], x[1], 1]), codes: [[[], [11]]], exports: [["_start", 0, 1]], mem: [3, 7], types: [[[], []], [[], [i32]]] });
  ra.VAO_WASI = "\0" + cat(cw, "\n    .globl _start", "    mov eax, 1048576");
  const s2 = cat(cw, "    mov r14d, 196608\n", "    lea rdi, [rip + __args]\n    call f1\n");
  if (w) { if (!s2.endsWith("    call __wargs\n    call __winit\n")) throw new Error("mở đầu Windows đổi"); ra.WARGS = "\0" + cat(cw, "__wargs:", "__trap_unreachable:"); } else ra.SAU_WASI = "\0" + s2.slice(s2.indexOf("\n") + 1);
  ra.DL_WASI = "\0" + cat(cw, "    .p2align 3\n__nostack:", "    .p2align 4\n__globals:");
  ra.BSS_WASI = "\0" + cat(cw, "    .p2align 4\n__iov:".replace("__iov", w ? "__wts" : "__iov"), "    .p2align 12\n__mem:");
  ra.BSS = thay(cat(a, "\n    .bss", "    .p2align 12\n__mem:"), [["__args:\n    .zero 16\n", "__args:\n    .zero " + esc(4, 0) + "\n"]]);
  return ra;
}
module.exports = { KHUON, phanChay, HANG16 };
