// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Các đích để so: bản JS dịch ra hợp ngữ (dich), LLVM ghép và nối thành tệp chạy (noi), và cách chạy tệp đó trên máy này (chay).
// The targets to compare: the JS translator (dich), LLVM assembling and linking (noi), and how to run the result here (chay).
"use strict";
const fs = require("fs"), path = require("path"), cp = require("child_process"), { REPO } = require("./mau.js"), { CHIP } = require("./do-ma.js"), nap = f => require(path.join(REPO, f));
const chay = (c, ...a) => cp.execFileSync(c, a, { stdio: ["ignore", "pipe", "pipe"] });
const co = c => { try { cp.execFileSync(c, ["--version"], { stdio: "ignore" }); return true; } catch { return false; } };

// ELF của ld.lld, bỏ bảng phần, bảng nhãn, .comment: đúng phần nhân Linux nạp / ld.lld's ELF without the section table: what the kernel loads
const elf = (...dich) => (asm, d) => {
  const f = path.join(d, "p"); fs.writeFileSync(f + ".s", asm);
  chay("clang", ...dich, "-c", f + ".s", "-o", f + ".o"); chay("ld.lld", "-static", "-e", "_start", f + ".o", "-o", f); chay("llvm-objcopy", "--strip-sections", f, f + ".tran");
  return fs.readFileSync(f + ".tran");
};
// PE của lld-link như src/x64.js, thêm /timestamp:0 vì giờ dựng tệp thì lần nào cũng khác / as src/x64.js links it, plus /timestamp:0
const X = nap("src/x64.js"), libs = {};
const pe = (asm, d) => {
  const f = path.join(d, "p");
  if (!libs[d]) libs[d] = [["kernel32", X.K32], ["bcrypt", nap("src/x64-wasi.js").BCRYPT]].map(([dll, ten]) => {
    const g = path.join(d, dll); fs.writeFileSync(g + ".def", `LIBRARY ${dll}.dll\nEXPORTS\n${ten.join("\n")}\n`);
    chay("llvm-dlltool", "-m", "i386:x86-64", "-d", g + ".def", "-l", g + ".lib"); return g + ".lib";
  });
  fs.writeFileSync(f + ".s", asm); chay("clang", "--target=x86_64-pc-windows-msvc", "-c", f + ".s", "-o", f + ".obj");
  chay("lld-link", "/nologo", "/subsystem:console", "/entry:_start", "/nodefaultlib", "/stack:0x800000,0x800000", "/timestamp:0", f + ".obj", ...libs[d], "/out:" + f + ".exe");
  return fs.readFileSync(f + ".exe");
};
// chạy trên chip thật khi máy cùng loại, không thì qemu nếu có / on the real chip when it matches, else qemu if present
const LINUX = process.platform === "linux", tren = (arch, qemu) => !LINUX ? null : process.arch === arch ? f => [f, []] : qemu && co(qemu) ? f => [qemu, [f]] : null;
const DICH = [
  { chip: "x64", ten: "x86-64 Linux", doi: [], dich: b => X.compile(b).asm, noi: elf("--target=x86_64-linux-gnu"), chay: tren("x64") },
  { chip: "x64", ten: "x86-64 Windows", doi: ["-w"], dich: b => X.compile(b, { os: "windows" }).asm, noi: pe, chay: null },
  { chip: "arm64", ten: "ARM64 Linux", doi: [], dich: b => nap("src/arm64.js").compile(b).asm, noi: elf("--target=aarch64-linux-gnu"), chay: tren("arm64", "qemu-aarch64") },
  { chip: "riscv64", ten: "RISC-V Linux", doi: [], bai: CHIP.riscv64.bai, dich: b => nap("src/riscv64.js").compile(b).asm, noi: elf("--target=riscv64-linux-gnu", "-march=rv64g", "-mabi=lp64d"), chay: tren("riscv64", "qemu-riscv64") },
];
module.exports = { DICH };
