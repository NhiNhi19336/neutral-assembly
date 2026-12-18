// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Phần chung của bài thử WASI cho x86-64 (tests/x64.test.js): chạy cùng mô-đun bằng node:wasi trong tiến trình con và
// sinh dãy lệnh gọi. Dãy lệnh gọi và cách so chép theo bài ARM64 (tests/arm64.test.js, mục 3d) để hai bộ dịch được thử
// bằng cùng một bộ ca.
"use strict";
const fs = require("fs");
const path = require("path");
const cp = require("child_process");
const { rng, pick } = require("./bai-thu.js");

// fd 0, 1, 2 của tiến trình con là cặp socket hai chiều nên bài gọi trực tiếp chỉ ghi fd 2 và fd lạ, chỉ đọc fd 0 với
// iovec rỗng và fd lạ (lý do ghi ở bài ARM64)
const WASI_CHILD = `
const fs = require("fs"), { WASI } = require("node:wasi");
const [wasmF, cfgF, outF] = process.argv.slice(1);
const cfg = JSON.parse(fs.readFileSync(cfgF, "utf8"));
const w = new WASI({ version: "preview1", args: cfg.args, env: cfg.env, returnOnExit: true });
const inst = new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(wasmF)), w.getImportObject());
if (cfg.calls) {
  w.initialize(inst);
  const res = cfg.calls.map(([n, a]) => {
    try { const r = inst.exports[n](...a.map(x => typeof x === "string" ? BigInt(x) : x)); return r === undefined ? "" : String(r >>> 0); }
    catch (e) { return "bẫy " + e.message; }
  });
  fs.writeFileSync(outF, JSON.stringify(res));
} else process.exitCode = w.start(inst);`;
let nTmp = 0;
function nodeWasi(dir, bytes, cfg, stdin) {
  const d = path.join(dir, "n" + nTmp++); fs.mkdirSync(d);
  fs.writeFileSync(path.join(d, "m.wasm"), bytes); fs.writeFileSync(path.join(d, "c.json"), JSON.stringify(cfg));
  const r = cp.spawnSync(process.execPath, ["--no-warnings", "-e", WASI_CHILD, path.join(d, "m.wasm"), path.join(d, "c.json"), path.join(d, "o.json")],
    { input: stdin || Buffer.alloc(0), maxBuffer: 1 << 26 });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr, res: cfg.calls ? JSON.parse(fs.readFileSync(path.join(d, "o.json"), "utf8")) : null };
}
// chương trình WASI x86-64: đối số 0 đặt bằng argv0, biến môi trường đúng như cho (không thừa biến nào của máy)
function xWasi(elf, args, env, stdin) {
  const r = cp.spawnSync(elf, args.slice(1), { argv0: args[0], env, input: stdin || Buffer.alloc(0), maxBuffer: 1 << 26 });
  return { code: r.status, signal: r.signal, stdout: r.stdout, stderr: r.stderr };
}

const W_ADDR = [0, 4, 100, 108, 65528, 65531, 65532, 65533, 65535, 65536, 65537, 0x7fffffff, 0xfffffffc, 0xffffffff];
const W_BUFS = [[100, 10], [100, 0], [65530, 6], [65530, 7], [65536, 0], [65535, 1], [0xfffffff0, 16], [0, 0], [100, 11]];
const wIn = (a, n) => a < 65536 && a + n <= 65536;
// mở đầu bằng các ca biên cố định, rồi giả ngẫu nhiên; vùng nhận số đổi mỗi lần (đồng hồ, số ngẫu nhiên) xoá lại về 0
function wasiCalls(seed, n) {
  const r = rng(seed), c = [];
  const zero = (a, len) => { for (let k = 0; k < len; k += 4) c.push(["ghi32", [a + k, 0]]); };
  const read32 = a => { if (wIn(a, 4)) c.push(["doc32", [a]]); };
  c.push(["w_rand", [65536, 0]], ["w_rand", [65535, 1]], ["ghi32", [65532, 0]], ["w_rand", [60000, 16]], ["w_rand", [0xffffffff, 0]]);
  zero(60000, 16);
  c.push(["w_write", [2, 20000, 1025, 32]], ["doc32", [32]], ["w_read", [0, 20000, 1500, 36]], ["doc32", [36]]);
  c.push(["w_clock", [4, "0", 0]], ["w_clock", [0xffffffff, "0", 0]], ["w_res", [4, 8]]);
  c.push(["ghi32", [200, 100]], ["ghi32", [204, 5]], ["w_write", [7, 200, 1, 40]], ["doc32", [40]], ["w_write", [2, 200, 1, 40]], ["doc32", [40]]);
  for (let k = 0; k < n; k++) {
    const op = r() % 8, a = pick(r, W_ADDR), b2 = pick(r, W_ADDR);
    if (op <= 1) {
      const iovs = r() % 4 === 0 ? 200 : a, nIov = pick(r, [0, 1, 2, 3, 3, 1025]), pout = b2;
      if (nIov <= 3 && wIn(iovs, 8 * nIov)) for (let j = 0; j < nIov; j++) { const [bp, bl] = pick(r, W_BUFS); c.push(["ghi32", [iovs + 8 * j, bp]], ["ghi32", [iovs + 8 * j + 4, bl]]); }
      c.push(op === 0 ? ["w_write", [pick(r, [2, 2, 3, 7, 0xffffffff]), iovs, nIov, pout]] : ["w_read", [pick(r, [3, 4, 0xffffffff]), iovs, nIov, pout]]);
      read32(pout);
    } else if (op === 2) { c.push([pick(r, ["w_asz", "w_esz"]), [a, b2]]); read32(a); read32(b2); }
    else if (op === 3) c.push([pick(r, ["w_aget", "w_eget"]), [a, b2]]);
    else if (op === 4) {
      const id = pick(r, [0, 1, 2, 3, 4, 9, 0xffffffff]), clock = r() % 2 === 0;
      c.push(clock ? ["w_clock", [id, pick(r, ["0", "1", "18446744073709551615"]), a]] : ["w_res", [id, a]]);
      if (id <= 3 && wIn(a, 8)) zero(a, 8);
    } else if (op === 5) {
      const [bp, bl] = pick(r, [[60000, 16], [60000, 0], [65530, 6], [65535, 1], [65536, 0], [65537, 0], [0, 0xffffffff], [65530, 7], [0xffffffff, 1]]);
      c.push(["w_rand", [bp, bl]]); if (bl && wIn(bp, bl)) bp === 60000 ? zero(60000, 16) : zero(65528, 8);
    } else if (op === 6) c.push(["w_yield", []]);
    else read32(pick(r, [0, 4, 32, 100, 200, 204, 65528, 65532]));
  }
  return c;
}
const u64 = x => BigInt.asUintN(64, BigInt(x));
// gọi trực tiếp trên tệp ELF chế độ gọi: giữ cả stderr (hàm WASI ghi fd 2)
function xCalls(b, calls) {
  const parts = calls.map(([name, args]) => {
    const f = b.funcs.find(f => f.name === name), buf = Buffer.alloc(8 * (1 + args.length));
    buf.writeBigUInt64LE(BigInt(f.index), 0); args.forEach((x, j) => buf.writeBigUInt64LE(u64(x), 8 + 8 * j)); return buf;
  });
  const r = cp.spawnSync(b.elf, [], { input: Buffer.concat(parts), env: {}, maxBuffer: 1 << 28 }), so = r.stdout, res = [];
  let pos = 0;
  for (const [name] of calls) {
    const f = b.funcs.find(f => f.name === name);
    if (pos + 8 > so.length) break;
    pos += 8; res.push(f.results.length ? String(so.readBigUInt64LE(pos)) : ""); pos += 8 * f.results.length;
  }
  return { code: r.status, signal: r.signal, res, stderr: r.stderr };
}
// so với Node; khác biệt đã biết (như ARM64): args_get/environ_get danh sách rỗng Node trả 28, x86-64 trả 0
function wasiCompare(dir, b, calls) {
  const a = xCalls(b, calls), n = nodeWasi(dir, b.bytes, { args: [], env: {}, calls });
  const bad = [];
  if (a.code !== 0) bad.push(`x86-64 thoát mã ${a.code} ${a.signal || ""}: ${a.stderr}`);
  let known = 0;
  calls.forEach((c, k) => {
    if ((c[0] === "w_aget" || c[0] === "w_eget") && a.res[k] === "0" && n.res[k] === "28") { known++; return; }
    if (a.res[k] !== n.res[k]) bad.push(`${c[0]}(${c[1].join(", ")}): x86-64 ${a.res[k]}, Node ${n.res[k]}`);
  });
  if (Buffer.compare(a.stderr, n.stderr) !== 0) bad.push(`stderr khác: x86-64 ${JSON.stringify(a.stderr.toString())}, Node ${JSON.stringify(n.stderr.toString())}`);
  return { bad, res: a.res, known };
}

// dãy lệnh gọi 35 hàm bảng fd trên stdio (fd 2 là thiết bị ký tự, tệp, FIFO, ổ cắm); kind quyết định lệnh nào chạy được
// mà không chặn. Dùng cho bài Windows (tests/x64.test.js) và gói thử Windows (tools/goi-thu-windows.js)
function stdioDuCalls(kind) {
  const b = new (require("../wasi-du.js").DuGoi)(), S = s => b.str(s), data = kind === "null" || kind === "file";
  const [px, pxl] = S("x"), [py, pyl] = S("y"), [pab, pabl] = S("a/b"), [pabs, pabsl] = S("/y"), [pt, ptl] = S("x/");
  b.w32(700, 800); b.w32(704, 4); b.bytes(800, Buffer.from("abcd")); b.w32(710, 1000); b.w32(714, 10);
  for (const fd of [0, 1, 2, 3, 9]) {
    b.call("fd_fdstat_get", fd, 300); b.r8(300); b.r8(302); b.r64(308); b.r64(316);
    b.call("fd_filestat_get", fd, 400); b.r8(416); b.r64(424);
    b.call("fd_prestat_get", fd, 500); b.call("fd_prestat_dir_name", fd, 500, 10);
    b.call("fd_seek", fd, 0, 1, 600); b.call("fd_seek", fd, 0, 7, 600); b.call("fd_tell", fd, 600);
    b.call("fd_advise", fd, 0, 0, 0); b.call("fd_advise", fd, 0, 0, 9); b.call("fd_allocate", fd, 0, 0);
    b.call("fd_datasync", fd); b.call("fd_sync", fd); b.call("fd_fdstat_set_flags", fd, 0);
    b.call("fd_filestat_set_times", fd, 0, 0, 0); b.call("fd_filestat_set_times", fd, 0, 0, 3);
    b.call("fd_pread", fd, 700, 1, 0, 900); b.call("fd_readdir", fd, 1000, 64, 0, 900); b.call("fd_readdir", fd, 70000, 64, 0, 900);
    b.call("path_open", fd, 0, px, pxl, 0, 0, 0, 0, 950); b.call("path_create_directory", fd, px, pxl);
    b.call("path_filestat_get", fd, 0, px, pxl, 400); b.call("path_unlink_file", fd, px, pxl); b.call("path_remove_directory", fd, px, pxl);
    b.call("path_readlink", fd, px, pxl, 1000, 32, 900); b.call("path_symlink", py, pyl, fd, px, pxl); b.call("path_symlink", pabs, pabsl, fd, px, pxl);
    b.call("path_link", fd, 0, px, pxl, fd, py, pyl); b.call("path_rename", fd, px, pxl, fd, py, pyl);
    b.call("path_link", fd, 0, pab, pabl, fd, pabs, pabsl); b.call("path_link", fd, 1, px, pxl, fd, pabs, pabsl); b.call("path_link", fd, 0, pt, ptl, fd, pabs, pabsl);
    b.call("path_rename", fd, pab, pabl, fd, pabs, pabsl); b.call("path_rename", fd, pt, ptl, fd, pabs, pabsl); b.call("path_rename", fd, px, 0, fd, py, pyl);
    b.call("path_filestat_set_times", fd, 0, px, pxl, 0, 0, 0); b.call("path_open", fd, 0, pabs, pabsl, 0, 0, 0, 0, 950);
  }
  // fd 2: ghi, ghi và đọc ở vị trí (không dời vị trí), dời, cỡ, giờ
  b.call("fd_write", 2, 700, 1, 900); b.r32(900);
  b.call("fd_pwrite", 2, 700, 1, 6, 900); b.r32(900); b.call("fd_tell", 2, 600); b.r64(600);
  b.zero(1000, 12); b.call("fd_pread", 2, 710, 1, 1, 900); b.r32(900); b.rd(1000, 10); b.call("fd_tell", 2, 600); b.r64(600);
  b.call("fd_pread", 2, 710, 1, 100, 900); b.r32(900); b.call("fd_pread", 2, 710, 1, "-1", 900); b.call("fd_pwrite", 2, 700, 1, "-1", 900);
  if (data) { b.call("fd_seek", 2, 1, 0, 600); b.zero(1000, 12); b.call("fd_read", 2, 710, 1, 900); b.r32(900); b.rd(1000, 10); b.call("fd_tell", 2, 600); b.r64(600); }
  b.call("fd_seek", 2, "-5", 0, 600); b.call("fd_seek", 2, 3, 0, 600); b.r64(600); b.call("fd_seek", 2, 0, 2, 600); b.r64(600);
  b.call("fd_fdstat_set_flags", 2, 1); b.call("fd_fdstat_set_flags", 2, 0); b.call("fd_fdstat_set_flags", 2, 64);
  b.call("fd_filestat_set_size", 2, 3); b.call("fd_filestat_set_size", 2, "-1"); b.call("fd_allocate", 2, 0, 10); b.call("fd_filestat_get", 2, 400); b.r64(432);
  b.call("fd_allocate", 2, 4, 26); b.call("fd_filestat_get", 2, 400); b.r64(432); b.call("fd_allocate", 2, "-1", 2);
  if (kind === "file") {                                  // mốc giờ là bội của 100 ns (Windows lưu theo 100 ns)
    b.call("fd_filestat_set_times", 2, "1700000000123456700", "1600000000000000100", 5); b.call("fd_filestat_get", 2, 400); b.r64(440); b.r64(448);
    b.call("fd_filestat_set_times", 2, 0, "1500000000000000000", 4); b.call("fd_filestat_get", 2, 400); b.r64(440); b.r64(448);
    b.call("fd_filestat_set_times", 2, 0, 0, 10); b.call("fd_filestat_get", 2, 400); b.r64(424); b.r8(416);
  }
  // poll_oneoff: ghi fd 2, đồng hồ đơn điệu 1 ms, đọc fd 2, đọc fd 9 (sai); rồi đồng hồ một mình, mốc tuyệt đối đã qua, ca lỗi
  const sub = (a, ud, tag, x, timeout, flags) => { b.zero(a, 48); b.w64(a, ud); b.w32(a + 8, tag); b.w32(a + 16, x); b.w64(a + 24, timeout || 0); b.w32(a + 40, flags || 0); };
  const ev = n => { b.r32(3500); for (let i = 0; i < n; i++) { b.r64(3000 + 32 * i); b.r32(3008 + 32 * i); b.r64(3016 + 32 * i); b.r32(3024 + 32 * i); } };
  const clr = () => b.zero(3000, 160);
  const rd2 = kind === "sock" ? 2 : 1;                     // ổ cắm: Windows không hỏi được (lỗi 58, bài sau), nên ở đây chỉ đăng ký ghi
  sub(2000, 11, 2, 2); sub(2048, 22, 0, 1, 1000000); sub(2096, 33, rd2, 2); sub(2144, 44, 1, 9);
  clr(); b.call("poll_oneoff", 2000, 3000, 4, 3500); ev(4);
  sub(2000, 55, 0, 1, 2000000); clr(); b.call("poll_oneoff", 2000, 3000, 1, 3500); ev(2);
  sub(2000, 66, 0, 0, 1, 1); clr(); b.call("poll_oneoff", 2000, 3000, 1, 3500); ev(1);
  sub(2000, 77, rd2 === 1 ? 1 : 0, rd2 === 1 ? 2 : 1, 1000000000); sub(2048, 88, 0, 1, 5000000); clr(); b.call("poll_oneoff", 2000, 3000, 2, 3500); ev(2);
  b.call("poll_oneoff", 2000, 3000, 0, 3500);
  sub(2000, 1, 0, 9, 1); b.call("poll_oneoff", 2000, 3000, 1, 3500);
  sub(2000, 1, 3, 2); b.call("poll_oneoff", 2000, 3000, 1, 3500);
  b.call("poll_oneoff", 65530, 3000, 1, 3500);
  // quyền, đổi số, đóng
  b.call("fd_fdstat_set_rights", 2, "0", "0"); b.call("fd_write", 2, 700, 1, 900); b.call("fd_fdstat_get", 2, 300); b.r64(308);
  b.call("fd_renumber", 2, 2); b.call("fd_renumber", 2, 7); b.call("fd_renumber", 7, 2); b.call("fd_renumber", 9, 2);
  return b;
}

module.exports = { WASI_CHILD, nodeWasi, xWasi, wasiCalls, xCalls, wasiCompare, u64, stdioDuCalls };
