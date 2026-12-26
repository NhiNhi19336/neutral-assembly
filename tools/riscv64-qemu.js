// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Phần chung để chạy tệp ELF RISC-V trong bài thử. Nạp tệp này thì spawn, spawnSync của child_process nhận ra tệp ELF RISC-V và
// chạy nó qua qemu-riscv64 (máy khác RISC-V) hoặc chạy thẳng (máy RISC-V thật). Tệp khác chạy như cũ.
// Shared by the tests: once loaded, child_process spawn and spawnSync run RISC-V ELF files through qemu-riscv64 (or directly on
// a real RISC-V machine). Every other program is untouched.
//
// ATX_THAY_X64=1 (dùng với node -r): thêm việc đưa bộ dịch RISC-V vào chỗ của src/x64.js trong tiến trình đó, để chạy lại
// nguyên các bài thử cũ (tests/x64.test.js, tests/lib.test.js) trên RISC-V mà không sửa chúng.
// ATX_THAY_X64=1 (with node -r) also puts the RISC-V translator in place of src/x64.js in that process, so the existing test
// files run against RISC-V unmodified.
"use strict";
const fs = require("fs"), path = require("path"), cp = require("child_process");

const NATIVE = process.arch === "riscv64" && process.platform === "linux";
const find = names => { for (const n of names) for (const d of (process.env.PATH || "").split(path.delimiter)) { const f = path.join(d, n); if (d && fs.existsSync(f)) return f; } return null; };
const QEMU = NATIVE ? null : find(["qemu-riscv64-static", "qemu-riscv64"]);
const RUNNER = NATIVE ? "chip RISC-V" : QEMU;               // null: không chạy được / null when nothing can run RISC-V here
const isRiscv = f => {
  try { const fd = fs.openSync(f, "r"), b = Buffer.alloc(20); fs.readSync(fd, b, 0, 20, 0); fs.closeSync(fd); return b.readUInt32BE(0) === 0x7f454c46 && b.readUInt16LE(18) === 243; } catch { return false; }
};
let runs = 0;                                               // số lần chạy tệp RISC-V / how many RISC-V runs
for (const k of ["spawn", "spawnSync"]) {
  const old = cp[k];
  cp[k] = function (cmd, args, opts) {
    if (!Array.isArray(args)) { opts = args; args = []; }
    if (typeof cmd !== "string" || !cmd.includes("/") || !isRiscv(cmd)) return old.call(cp, cmd, args, opts);
    runs++;
    if (NATIVE) return old.call(cp, cmd, args, opts);
    const { argv0, ...rest } = opts || {};
    return old.call(cp, QEMU, [...(argv0 === undefined ? [] : ["-0", argv0]), cmd, ...args], rest);
  };
}

if (process.env.ATX_THAY_X64 === "1") {
  const R = require("../src/riscv64.js"), X = require.resolve("../src/x64.js");
  const real = require(X);
  require.cache[X].exports = { ...real, compile: (b, o = {}) => { if (o.os && o.os !== "linux") throw new Error("chỉ Linux"); return R.compile(b, o); }, link: (asm, os, dir, dest) => R.link(asm, dir, dest) };
  Object.defineProperty(process, "arch", { value: "x64" });  // các bài cũ chỉ chạy khi máy là x64 / those tests require an x64 host
  process.on("exit", () => { if (process.env.ATX_DEM) fs.appendFileSync(process.env.ATX_DEM, runs + "\n"); });
}

module.exports = { RUNNER, QEMU, NATIVE };
