#!/usr/bin/env node
// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Tự kiểm bản ARM64 trên chip ARM64 thật (Raspberry Pi, máy chủ ARM, điện thoại Android qua Termux, Linux trong máy
// ảo trên Mac Apple Silicon). Chỉ cần Node (>= 18) và clang + ld.lld của máy; không tải gì, không cần npm install.
//   node tools/thu-chip-that.js            xem máy, chạy nhanh vài bài, rồi chạy trọn tests/arm64.test.js trên chip
//   node tools/thu-chip-that.js --nhanh    chỉ xem máy và chạy nhanh (dưới một phút)
// Ghi kết quả vào bao-cao-chip-arm64.txt ở thư mục đang đứng; tệp này không ghi tên máy, tên người dùng hay đường dẫn nhà.
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const cp = require("child_process");

const ROOT = path.join(__dirname, "..");
const NHANH = process.argv.includes("--nhanh");
const HOME = os.homedir();
const lines = [];
const out = (s = "") => { console.log(s); lines.push(HOME ? String(s).split(HOME).join("~") : String(s)); };
const has = c => { try { cp.execFileSync(c, ["--version"], { stdio: "ignore" }); return true; } catch { return false; } };
const readOr = (f, d = "") => { try { return fs.readFileSync(f, "utf8"); } catch { return d; } };
function done(code) {
  const f = path.resolve("bao-cao-chip-arm64.txt");
  fs.writeFileSync(f, lines.join("\n") + "\n");
  console.log(`\nĐã ghi ${f}`);
  process.exit(code);
}

// ---------- 1. máy ----------
out("@_x: tự kiểm ARM64 trên chip thật");
out(`ngày: ${new Date().toISOString().slice(0, 10)}`);
const pkg = JSON.parse(readOr(path.join(ROOT, "package.json"), "{}"));
out(`bản @_x: ${pkg.version || "?"}`);
out(`Node: ${process.version}, hệ: ${process.platform}, kiến trúc: ${process.arch}`);
out(`nhân: ${os.type()} ${os.release()}${os.machine ? " " + os.machine() : ""}`);
const cpu = readOr("/proc/cpuinfo");
const pick = k => [...new Set(cpu.split("\n").filter(l => l.toLowerCase().startsWith(k)).map(l => l.split(":").slice(1).join(":").trim()))];
const IMPL = { "0x41": "Arm", "0x51": "Qualcomm", "0x61": "Apple", "0x48": "HiSilicon", "0x53": "Samsung", "0x4e": "NVIDIA", "0xc0": "Ampere", "0x46": "Fujitsu" };
if (cpu) {
  const impl = pick("cpu implementer"), part = pick("cpu part"), name = pick("model name").concat(pick("hardware"), pick("model"));
  out(`CPU: ${name.join(" | ") || "?"}; hãng ${impl.map(i => IMPL[i] || i).join(", ") || "?"}; mã lõi ${part.join(", ") || "?"}; ${os.cpus().length} lõi`);
  const feat = pick("features")[0] || "";
  out(`tính năng: ${feat || "?"}`);
  if (feat && !/\basimd\b/.test(feat)) out("CHÚ Ý: không thấy asimd (NEON) trong danh sách tính năng; các bài SIMD có thể hỏng");
}
// cỡ trang của nhân: đọc AT_PAGESZ (6) trong /proc/self/auxv (cặp số 64 bit)
let page = 0;
try { const a = fs.readFileSync("/proc/self/auxv"); for (let i = 0; i + 16 <= a.length; i += 16) if (a.readBigUInt64LE(i) === 6n) page = Number(a.readBigUInt64LE(i + 8)); } catch {}
out(`cỡ trang nhân: ${page ? page + " byte" : "không đọc được"}`);
const TERMUX = process.platform === "android" || /com\.termux/.test(process.env.PREFIX || "");
if (TERMUX) out("môi trường: Android (Termux)");
out("");

if (process.platform === "darwin") {
  out("macOS không chạy được tệp ELF của Linux, kể cả trên chip Apple M. Muốn thử chip Apple: chạy Linux ARM64 trong máy ảo");
  out("(UTM, Lima, Docker Desktop, OrbStack), lệnh trong máy ảo chạy thẳng trên chip, rồi chạy lại tệp này trong đó.");
  done(2);
}
// ATX_ARM=chip ép coi máy là chip ARM64 (vd. máy x86-64 đã đăng ký qemu-aarch64 qua binfmt_misc, để thử chính tệp này)
if (process.env.ATX_ARM !== "chip" && (process.arch !== "arm64" || !["linux", "android"].includes(process.platform))) {
  out(`Máy này không phải Linux ARM64 (${process.platform}/${process.arch}), nên không chạy thẳng được tệp ELF ARM64.`);
  out("Trên máy x86-64 dùng npm test: có qemu-aarch64 thì bài thử tự chạy ELF qua qemu.");
  done(2);
}

// ---------- 2. công cụ ----------
const need = ["clang", "ld.lld"].filter(c => !has(c));
if (need.length) {
  out(`Thiếu ${need.join(" và ")}. Cài rồi chạy lại:`);
  out(TERMUX ? "  pkg install clang lld" : "  Debian, Ubuntu, Raspberry Pi OS: sudo apt install clang lld\n  Fedora: sudo dnf install clang lld\n  Arch: sudo pacman -S clang lld");
  done(2);
}
out(`clang: ${cp.execFileSync("clang", ["--version"]).toString().split("\n")[0]}`);

const { assemble } = require("../src/ghep.js");
const A = require("../src/arm64.js");

// thư mục tạm phải cho chạy chương trình; /tmp gắn noexec thì chuyển sang ~/.cache
let TMP = fs.mkdtempSync(path.join(os.tmpdir(), "atx-chip-"));
function link(asm, dir) {
  fs.writeFileSync(path.join(dir, "p.s"), asm);
  cp.execFileSync("clang", ["--target=aarch64-linux-gnu", "-c", path.join(dir, "p.s"), "-o", path.join(dir, "p.o")]);
  cp.execFileSync("ld.lld", ["-static", "-e", "_start", path.join(dir, "p.o"), "-o", path.join(dir, "p")]);
  return path.join(dir, "p");
}
let nDir = 0;
const build = (src, opts) => {
  const bytes = assemble(src).bytes, r = A.compile(bytes, opts), d = path.join(TMP, String(nDir++)); fs.mkdirSync(d);
  return { bytes, funcs: r.funcs, file: link(r.asm, d) };
};
const XIN = fs.readFileSync(path.join(ROOT, "vi-du", "xin-chao-wasi.lenh"), "utf8");
let hello = build(XIN), r = cp.spawnSync(hello.file, [], { encoding: "utf8" });
if (r.error && r.error.code === "EACCES") {
  out(`Thư mục tạm ${os.tmpdir()} không cho chạy chương trình (noexec); chuyển sang ~/.cache/atx-chip`);
  const c = path.join(HOME, ".cache"); fs.mkdirSync(c, { recursive: true });
  TMP = fs.mkdtempSync(path.join(c, "atx-chip-"));
  hello = build(XIN); r = cp.spawnSync(hello.file, [], { encoding: "utf8" });
}
if (r.error) {
  out(`Không chạy được tệp ELF: ${r.error.code}.`);
  if (TERMUX) out("Trên Android: để repo trong thư mục nhà của Termux (~), không để trong bộ nhớ chung /sdcard (không cho chạy). Termux bản Google Play có thể bị Android chặn chạy tệp tự dịch; dùng bản F-Droid hoặc GitHub.");
  done(1);
}
// đoạn LOAD phải canh theo bội của cỡ trang nhân (nhân 16K, 64K)
const elf = fs.readFileSync(hello.file), phoff = Number(elf.readBigUInt64LE(32)), phn = elf.readUInt16LE(56);
const aligns = [];
for (let i = 0; i < phn; i++) { const o = phoff + 56 * i; if (elf.readUInt32LE(o) === 1) aligns.push(Number(elf.readBigUInt64LE(o + 48))); }
out(`canh đoạn ELF: ${Math.min(...aligns)} byte${page ? (Math.min(...aligns) >= page ? " (đủ cho trang " + page + ")" : " (NHỎ HƠN trang " + page + ", nhân có thể từ chối)") : ""}`);
out("");

// ---------- 3. chạy nhanh: so chip với WebAssembly của Node ----------
let ok = 0, bad = 0;
const check = (name, pass, detail) => { if (pass) ok++; else bad++; out(`${pass ? "đạt " : "HỎNG"}  ${name}${pass ? "" : ": " + detail}`); };
const sig = q => q.signal ? `bị tín hiệu ${q.signal}${q.signal === "SIGSYS" ? " (Android/seccomp chặn lời gọi hệ thống)" : q.signal === "SIGILL" ? " (chip không có lệnh này)" : ""}` : `mã thoát ${q.status}`;
const u64 = v => BigInt.asUintN(64, BigInt(v));
const dv = new DataView(new ArrayBuffer(8));
const F64 = x => { dv.setFloat64(0, x); return dv.getBigUint64(0); }, F32 = x => { dv.setFloat32(0, x); return BigInt(dv.getUint32(0)); };
const toJs = (b, t) => t === 126 ? BigInt.asIntN(64, b) : t === 124 ? (dv.setBigUint64(0, b), dv.getFloat64(0)) : t === 125 ? (dv.setUint32(0, Number(b & 0xffffffffn)), dv.getFloat32(0)) : Number(BigInt.asIntN(32, b));
const fromJs = (v, t) => t === 127 ? BigInt(v >>> 0) : t === 124 ? F64(v) : t === 125 ? F32(v) : u64(v);
// chế độ gọi: mỗi lệnh gọi một lần chạy (bẫy so theo mã thoát 100 + loại)
function callCase(name, src, calls) {
  let b; try { b = build(src); } catch (e) { return check(name, false, "dịch lỗi " + e.message.split("\n")[0]); }
  const inst = () => new WebAssembly.Instance(new WebAssembly.Module(b.bytes), {}).exports;
  for (const [fn, args] of calls) {
    const f = b.funcs.find(x => x.name === fn), buf = Buffer.alloc(8 + 8 * args.length);
    buf.writeBigUInt64LE(BigInt(f.index), 0); args.forEach((a, j) => buf.writeBigUInt64LE(u64(a), 8 + 8 * j));
    const q = cp.spawnSync(b.file, [], { input: buf });
    let want, got;
    try { const v = inst()[fn](...args.map((a, j) => toJs(u64(a), f.params[j]))); want = f.results.length ? String(fromJs(v, f.results[0])) : ""; }
    catch (e) { want = "bẫy"; }
    if (q.status === 0 && q.stdout.length >= 8) got = q.stdout.readBigUInt64LE(0) ? String(q.stdout.readBigUInt64LE(8)) : "";
    else got = q.status > 100 && q.status < 110 ? "bẫy" : sig(q);
    if (got !== want) return check(name, false, `${fn}(${args.join(", ")}): chip ${got}, Node ${want}`);
  }
  check(name, true);
}
const read = f => fs.readFileSync(path.join(ROOT, "vi-du", f), "utf8");
callCase("số nguyên i64 (giai thừa, tràn quay vòng)", read("giai-thua.lenh"), [["giai_thua", [0]], ["giai_thua", [20]], ["giai_thua", [21]]]);
callCase("vòng lặp", read("fibonacci.lenh"), [["fib", [0]], ["fib", [30]], ["fib", [47]]]);
callCase("số thực f32, f64 (cả NaN, vô cực, số dưới chuẩn)", read("so-thuc.lenh"), [["canh_huyen", [F64(3), F64(4)]], ["canh_huyen", [F64(1e200), F64(1e200)]],
  ["canh_huyen", [F64(NaN), F64(1)]], ["canh_huyen", [F64(5e-324), F64(0)]], ["nhan_doi", [F32(1.25)]], ["nhan_doi", [F32(3e38)]], ["nhan_doi", [F32(1e-45)]]]);
callCase("bẫy chia cho 0 và tràn", "@0:1 chia 127 127 : 127\n@32 0 @32 1 @109\n@11", [["chia", [7, 2]], ["chia", [7, 0]], ["chia", [0x80000000, 0xffffffff]]]);
// SIMD: ghi 10 số rồi cộng bằng i32x4.add, trong một lần chạy (trạng thái bộ nhớ giữ giữa các lệnh gọi)
(() => {
  const name = "SIMD sang NEON (cộng mảng 4 làn)";
  let b; try { b = build(read("tong-vecto.lenh")); } catch (e) { return check(name, false, "dịch lỗi " + e.message.split("\n")[0]); }
  const S = 16, parts = [];
  const call = (fn, args) => { const f = b.funcs.find(x => x.name === fn), buf = Buffer.alloc(8 + S * args.length); buf.writeBigUInt64LE(BigInt(f.index), 0); args.forEach((a, j) => buf.writeBigUInt64LE(u64(a), 8 + S * j)); parts.push(buf); };
  for (let i = 0; i < 10; i++) call("ghi", [i, i + 1]);
  call("tong", [10]); call("tong", [7]);
  const q = cp.spawnSync(b.file, [], { input: Buffer.concat(parts) });
  if (q.status !== 0) return check(name, false, sig(q));
  const so = q.stdout, res = [];
  for (let p = 0; p < so.length;) { const k = Number(so.readBigUInt64LE(p)); p += 8; for (let j = 0; j < k; j++, p += S) res.push(String(so.readBigUInt64LE(p))); }
  const e = new WebAssembly.Instance(new WebAssembly.Module(b.bytes), {}).exports;
  for (let i = 0; i < 10; i++) e.ghi(i, i + 1);
  const want = [e.tong(10), e.tong(7)].map(String);
  check(name, res.join(",") === want.join(","), `chip ${res.join(",")}, Node ${want.join(",")}`);
})();
// WASI: chương trình chạy thẳng, so stdout, stderr, mã thoát với node:wasi
(() => {
  for (const [f, args] of [["xin-chao-wasi.lenh", []], ["doi-so-wasi.lenh", ["mot", "xin chào", "@_x"]]]) {
    const name = `WASI ${f.replace(".lenh", "")}`;
    let b; try { b = build(read(f)); } catch (e) { check(name, false, "dịch lỗi " + e.message.split("\n")[0]); continue; }
    const q = cp.spawnSync(b.file, args, { argv0: f, env: {} });
    const wf = path.join(TMP, "m" + nDir++ + ".wasm"); fs.writeFileSync(wf, b.bytes);
    const child = `const fs=require("fs"),{WASI}=require("node:wasi");const w=new WASI({version:"preview1",args:JSON.parse(process.argv[2]),env:{},returnOnExit:true});
const i=new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(process.argv[1])),w.getImportObject());process.exitCode=w.start(i);`;
    const n = cp.spawnSync(process.execPath, ["--no-warnings", "-e", child, wf, JSON.stringify([f, ...args])]);
    const same = q.status === n.status && Buffer.compare(q.stdout, n.stdout) === 0 && Buffer.compare(q.stderr, n.stderr) === 0;
    check(name, same, `chip ${sig(q)} "${String(q.stdout).trim()}", Node mã ${n.status} "${String(n.stdout).trim()}"`);
  }
})();
out(`\nchạy nhanh: ${ok} đạt, ${bad} hỏng`);
if (NHANH) done(bad ? 1 : 0);

// ---------- 4. trọn bài thử ARM64, chạy thẳng trên chip ----------
out("\nChạy trọn tests/arm64.test.js trên chip (mọi tệp ELF chạy cả trên chip lẫn bộ giả lập, so với Node).");
out("Máy chậm có thể mất 10 đến 30 phút. Mỗi dòng là một bài:");
const t0 = Date.now();
const ch = cp.spawn(process.execPath, ["--test", "--test-reporter=tap", path.join(ROOT, "tests", "arm64.test.js")],
  { env: { ...process.env, ATX_ARM: "chip", TMPDIR: path.dirname(TMP) }, cwd: ROOT });
let buf = "", tap = "", err = "";
ch.stderr.on("data", d => { err += d; });
ch.stdout.on("data", d => {
  buf += d; tap += d;
  let k; while ((k = buf.indexOf("\n")) >= 0) {
    const l = buf.slice(0, k); buf = buf.slice(k + 1);
    const m = /^(not ok|ok) \d+ - (.*)$/.exec(l);
    if (m) out(`${m[1] === "ok" ? (/# SKIP/.test(m[2]) ? "bỏ  " : "đạt ") : "HỎNG"}  ${m[2]}`);
  }
});
ch.on("close", code => {
  const n = k => { const m = new RegExp(`^# ${k} (\\d+)`, "m").exec(tap); return m ? +m[1] : 0; };
  out(`\ntrọn bài: ${n("pass")} đạt, ${n("fail")} hỏng, ${n("skipped")} bỏ qua, ${Math.round((Date.now() - t0) / 1000)} giây`);
  const runs = /# số lần chạy trên chip ARM64: (\d+)/.exec(tap);
  if (runs) out(`số lần chạy tệp ELF trên chip: ${runs[1]}`);
  // chép chi tiết các bài hỏng (tối đa 60 dòng mỗi bài) để gửi lại
  const fails = tap.split(/^(?=not ok \d+ - )/m).slice(1);
  for (const f of fails) out("\n" + f.split("\n").slice(0, 60).join("\n"));
  if (err.trim()) out("\nstderr:\n" + err.trim().split("\n").slice(0, 40).join("\n"));
  done(code || bad ? 1 : 0);
});
