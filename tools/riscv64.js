#!/usr/bin/env node
// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Dòng lệnh cho bộ dịch RISC-V (src/riscv64.js). Tệp vào là .lenh, hoặc .wasm ghép sẵn bằng lenh.js ghep (khi cần --goi, --lib).
// Command line for the RISC-V translator. Input is .lenh, or a .wasm built by lenh.js ghep (when --goi or --lib is needed).
//
//   node tools/riscv64.js dich tep.lenh [-o tep.s] [--elf tep]    ra hợp ngữ, và ELF tĩnh / assembly, and a static ELF
//   node tools/riscv64.js chay tep.lenh <hàm> [số...]             gọi một hàm đã xuất / call one exported function
//   node tools/riscv64.js wasi tep.lenh [đối số...]               chạy chương trình WASI / run a WASI program
//
// chay, wasi cần clang, ld.lld và qemu-riscv64 (hoặc máy RISC-V thật). / chay and wasi need clang, ld.lld and qemu-riscv64.
"use strict";
const fs = require("fs"), os = require("os"), path = require("path"), cp = require("child_process");
const R = require("../src/riscv64.js"), K = require("./kiem-x64.js"), { RUNNER } = require("./riscv64-qemu.js");

const argv = process.argv.slice(2);
const opt = f => { const i = argv.indexOf(f); return i < 0 ? null : argv.splice(i, 2)[1]; };
// bit -> số in ra, có dấu như lenh.js chay / result bits to printed value, signed like lenh.js chay
const show = (v, t) => t === 125 ? new Float32Array(new BigUint64Array([v]).buffer)[0] : t === 124 ? new Float64Array(new BigUint64Array([v]).buffer)[0] : t === 127 ? BigInt.asIntN(32, v) : t === 126 ? BigInt.asIntN(64, v) : v;
const inTmp = f => { const d = fs.mkdtempSync(path.join(os.tmpdir(), "riscv64-")); try { return f(d); } finally { fs.rmSync(d, { recursive: true, force: true }); } };
try {
  const cmd = argv.shift(), out = cmd === "dich" && opt("-o"), elfOut = cmd === "dich" && opt("--elf"), [file, ...rest] = argv;
  if (!["dich", "chay", "wasi"].includes(cmd) || !file) { console.log(fs.readFileSync(__filename, "utf8").split("\n").filter(l => l.startsWith("//   node")).map(l => l.slice(5)).join("\n")); process.exit(cmd ? 1 : 0); }
  const bytes = /\.wasm$/.test(file) ? fs.readFileSync(file) : require("../src/ghep.js").assemble(fs.readFileSync(file, "utf8")).bytes;
  const r = R.compile(bytes, cmd === "dich" ? {} : { mode: cmd === "wasi" ? "wasi" : "goi" });
  if (cmd !== "dich" && !RUNNER) throw new Error("cần qemu-riscv64 hoặc máy RISC-V / needs qemu-riscv64 or a RISC-V machine");
  if (cmd === "dich") {
    const dest = out || file.replace(/\.(lenh|wasm)$/, "") + ".s";
    fs.writeFileSync(dest, r.asm);
    console.log(`${dest}: ${r.asm.split("\n").length} dòng hợp ngữ RISC-V; hàm: ${r.funcs.map(f => f.index + "=" + (f.name || (f.import ? "nhập " + f.import : "?"))).join(" ")}`);
    if (elfOut) console.log(`${inTmp(d => R.link(r.asm, d, path.resolve(elfOut)))}: ELF tĩnh RISC-V 64 bit`);
  } else if (cmd === "wasi") {
    process.exitCode = inTmp(d => cp.spawnSync(R.link(r.asm, d), rest, { argv0: file, stdio: "inherit" })).status;
  } else {
    const [fn, ...nums] = rest, f = r.funcs.find(x => x.name === fn);
    if (!f) throw new Error(`không có hàm xuất "${fn}" (có: ${r.funcs.filter(x => x.name).map(x => x.name).join(", ")})`);
    const args = f.params.map((t, i) => t === 125 ? K.f32bits(Number(nums[i] ?? 0)) : t === 124 ? K.f64bits(Number(nums[i] ?? 0)) : BigInt(nums[i] ?? 0));
    const [x] = inTmp(d => K.runX({ elf: R.link(r.asm, d), funcs: r.funcs }, [[fn, args]]));
    if (x.trap) { console.error(`wasm trap: ${R.TRAP_MSG[R.TRAPS[x.trap]]}`); process.exitCode = 100 + R.TRAPS[x.trap]; }
    else if (x.vals.length) console.log(x.vals.map((v, i) => String(show(v, f.results[i]))).join(" "));
  }
} catch (e) { console.error("Lỗi: " + e.message); process.exit(1); }
