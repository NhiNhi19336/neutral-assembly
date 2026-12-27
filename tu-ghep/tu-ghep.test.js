// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Kiểm trình ghép viết bằng @_x: phải ra trùng từng byte với src/ghep.js, và tự ghép lại chính nó.
// Checks the assembler written in @_x: byte-identical to src/ghep.js, and able to reproduce itself.
//   node --test tu-ghep/tu-ghep.test.js
//   ATX_SO=60000 ATX_HAT=2 …      số bài ngẫu nhiên, hạt giống / number of random sources, seed
//   ATX_RUST=<atx>                so thêm với bản Rust / also compare with the Rust assembler
"use strict";
const test = require("node:test"), assert = require("node:assert"), fs = require("fs"), os = require("os"), path = require("path"), cp = require("child_process");
const REPO = process.env.ATX_REPO || path.join(__dirname, ".."), nap = f => require(path.join(REPO, f));
const { assemble } = nap("src/ghep.js"), { disassemble } = nap("src/tach.js"), { join } = nap("src/noi.js"), G = nap("src/goi.js"), BM = nap("src/bang-ma.js");
const mo = require("./chay.js"), { tao } = require("./tao.js");
const NGUON = fs.readFileSync(process.env.ATX_LENH || path.join(__dirname, "atx.lenh")), G1 = Buffer.from(assemble(NGUON.toString()).bytes), atx = mo(G1);
const N = Number(process.env.ATX_SO || 6000);

let hat = Number(process.env.ATX_HAT || 1) >>> 0;
const rnd = n => { hat = hat + 0x6D2B79F5 >>> 0; let t = Math.imul(hat ^ hat >>> 15, hat | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) % n; };
const lay = a => a[rnd(a.length)], day = (n, f, noi = " ") => Array.from({ length: n }, (_, i) => f(i)).join(noi);

// So một bài với bản JS. "som" = JS ghép ra tệp mà chính WebAssembly từ chối (chỉ số ngoài khoảng), bản này báo ngay.
// Compare one source. "som": JS wrote a file that WebAssembly itself rejects (an index out of range); this one reports it at once.
function so(ten, bai, dem = {}, goi) {
  let js, loi;
  try { js = Buffer.from(assemble(goi ? G.toNeutral(bai, goi.js) : bai).bytes); } catch (e) { loi = e; }
  const r = atx(Buffer.concat([goi ? goi.chu : Buffer.alloc(0), Buffer.from(bai)])), kq = r.ma ? "lỗi" : "ghép";
  if (js && !r.ma) { assert.ok(js.equals(r.ra), `${ten}: khác byte\n${bai.slice(0, 2000)}`); dem.trung = (dem.trung || 0) + 1; }
  else if (loi && r.ma === 1) {
    assert.equal(r.ra.length, 0, ten + ": báo lỗi mà vẫn ghi ra");
    dem.cungLoi = (dem.cungLoi || 0) + 1;
    if (loi.line && !r.loi.startsWith(`Dòng ${loi.line}: `)) dem.khacDong = (dem.khacDong || 0) + 1;
  }
  else if (js && r.ma === 1 && /ngoài khoảng/.test(r.loi) && !WebAssembly.validate(js)) dem.som = (dem.som || 0) + 1;
  else assert.fail(`${ten}: JS ${js ? "ghép được" : loi.message} | @_x ${kq} ${r.loi}\n${bai.slice(0, 2000)}`);
  return dem;
}

// ---- Tệp trong repo / sources in the repo ----
const doc = f => fs.readFileSync(path.join(REPO, f), "utf8");
const liet = d => fs.readdirSync(path.join(REPO, d), { withFileTypes: true }).flatMap(e => { const f = path.join(d, e.name); return e.isDirectory() ? (/^(\.git|node_modules|chip)$/.test(f) ? [] : liet(f)) : f.endsWith(".lenh") ? [f] : []; });
const LIB = ["mem", "math", "vec", "str", "alloc", "io", "audio", "big"].map(n => ({ name: `lib/${n}.lenh`, text: doc(`lib/${n}.lenh`) })), LOI = { name: "", text: doc("hien-thi/life-loi.lenh") };
const TEP = liet("").map(f => f.startsWith("lib") ? [f, join({ name: f, text: "@0:5 1\n@0:7 2 0 memory\n" + doc(f) }, LIB.filter(l => l.name !== f)).text] : [f, /life-(khung|tty)/.test(f) ? join({ name: f, text: doc(f) }, [LOI]).text : doc(f)]);

test("atx.lenh đúng là đầu ra của tao.js / the committed file is the generator's output", t => {
  const bo = s => s.replace(/# DAU:[^]*$/, "").replace(/^# Bảng NFC.*$/m, "");       // Node mang bản Unicode khác thì bỏ qua hai bảng NFC / skip the NFC tables on another Unicode version
  const moi = tao(), cu = NGUON.toString(), cung = cu.includes(`Unicode ${process.versions.unicode} /`);
  if (process.env.ATX_LENH) return t.skip("đang thử tệp khác / testing another file");
  assert.ok(cung ? moi === cu : bo(moi).replace(/\d+/g, "") === bo(cu).replace(/\d+/g, ""));
});

test("tự ghép lại chính nó, ba đời trùng byte / reproduces itself", () => {
  const g2 = atx(NGUON); assert.equal(g2.loi, ""); assert.ok(G1.equals(g2.ra));
  const g3 = mo(g2.ra)(NGUON); assert.ok(g2.ra.equals(g3.ra));
});

test("mọi tệp .lenh trong repo / every .lenh file in the repo", t => {
  const d = {}; for (const [f, s] of TEP) so(f, s, d);
  assert.equal(d.trung, TEP.length); t.diagnostic(`${TEP.length} tệp trùng byte`);
});

test("đủ 437 lệnh, đủ toán hạng / all opcodes and operand forms", t => {
  const TH = { bt: ["", "64", "127", "111", "127 : 126 125"], lbl: ["0"], brt: ["0", "0 1 300"], fn: ["0", "h"], ci: [":", "127 : 124", "127 : 124 : 5", ": : 0"], loc: ["200"], glb: ["g", "0"], mem: ["", "0", "0 4294967295"], i32: ["-2147483648", "4294967295", "0x7f", "-2147483649", "4294967296", "0x10000000000000001"],
    i64: ["-9223372036854775808", "18446744073709551615", "-9223372036854775809", "18446744073709551616", "36893488147419103233", "0x10000000000000000"], f32: ["1.5"], f64: ["-0.1e-3"], rt: ["112", "111"], vt: ["127", "127 126", ""], tbl: ["0"], tt: ["1 0"], dat: ["0"], dz: ["0"], elm: ["0"], et: ["0 1"], ln: ["0", "1"], ml: ["0", "0 1", "0 5 1"], v16: [day(16, i => String(i * 24 - 128))], shf: [day(16, i => String(i * 2))] };
  const d = {};
  for (const o of BM.OPS) {
    const dong = o.key === "11" ? "" : /^[234]$/.test(o.key) ? "\n@11 @11" : "\n@11", truoc = d.trung || 0;
    for (const h of [...TH[o.imm] || [""], ...(o.lanes ? [String(o.lanes - 1), String(o.lanes)] : [])]) for (const l of [`${o.at} ${h}`, ...(h && !h.includes(":") && !(o.imm[0] === "f" && h.includes(".")) ? [`${o.at}.${h.replace(/ /g, ".")}`] : []), `${o.at} ${h} 1`, `${o.at} "1"`, `${o.at} -1`])
      so(l, `@0:6 127 1 0 g\n@0:11 0 1\n@0:9:3 h\n@0:4 1\n@0:4 1\n@0:1 h :\n${l}${dong}`, d);
    assert.ok(d.trung > truoc, o.at + ": chưa có bài nào ghép được");
  }
  t.diagnostic(JSON.stringify(d));
});

test("số thực làm tròn đúng / floats are correctly rounded", t => {
  const F = new Float64Array(1), U = new BigUint64Array(F.buffer), f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer);
  // số thập phân đúng tuyệt đối của m × 2^q / the exact decimal of m × 2^q
  const dung = (m, q) => q >= 0 ? String(m << BigInt(q)) : (() => { const d = String(m * 5n ** BigInt(-q)).padStart(1 - q, "0"); return d.slice(0, d.length + q) + "." + d.slice(d.length + q); })();
  const so32 = [], so64 = [];
  for (let i = 0; i < N / 8; i++) {
    U[0] = (BigInt(rnd(2 ** 32)) << 32n | BigInt(rnd(2 ** 32))) & 0x7FFFFFFFFFFFFFFFn; u32[0] = rnd(0x7F800000);
    if (i % 5 === 0) { U[0] &= 0xFFFFFFFFFFFFFn >> BigInt(rnd(52)); u32[0] &= 0x7FFFFF >> rnd(23); }           // dưới chuẩn / subnormal
    const e = Number(U[0] >> 52n), m = U[0] & 0xFFFFFFFFFFFFFn | (e ? 1n << 52n : 0n), e3 = u32[0] >>> 23, m3 = BigInt(u32[0] & 0x7FFFFF | (e3 ? 0x800000 : 0));
    // đúng điểm giữa hai số kề nhau, rồi lệch một chút về hai phía / the exact midpoint of two neighbours, then a hair to each side
    for (const [ds, mm, q] of [[so64, m, (e || 1) - 1075], [so32, m3, (e3 || 1) - 150]]) {
      if (ds === so64 && e === 2047) continue;
      const g = dung(mm * 2n + 1n, q - 1), cham = g.includes(".") ? g : g + ".";
      const co = g.replace(".", "").replace(/^0+/, "").length;                      // chữ số khác 0 cuối cùng rơi quanh mốc 800 / the last nonzero digit lands around the 800 limit
      ds.push(g, cham + "0".repeat(i % 2 ? Math.max(0, 799 - co - rnd(20)) : rnd(900)) + "1", g.replace(/[1-9](?=[^1-9]*$)/, c => String(c - 1)) + (g.includes(".") ? "9".repeat(rnd(30)) : ""));
    }
    if (Number.isFinite(F[0])) so64.push(String(F[0]), F[0].toExponential(rnd(21)));
    so32.push(String(f32[0]), f32[0].toPrecision(1 + rnd(12)));
    const bua = `${rnd(2) ? "-" : "+"}${day(rnd(30), () => String(rnd(10)), "")}.${day(1 + rnd(30), () => String(rnd(10)), "")}e${rnd(800) - 400}`; so64.push(bua); so32.push(bua);
  }
  so64.push("1e400", "-1e400", "1e-400", "0e999999999999", "1e999999999999", "1e-999999999999", "-0", "0.0", "00012.500", "1.7976931348623157e308", "1.7976931348623159e308", "5e-324", "2.4703282292062327e-324", "2.4703282292062328e-324", "0." + "0".repeat(2000) + "1e2001", "1" + "0".repeat(2000) + "e-2000");
  so32.push("1.000000059604644775390626", "1.000000059604644775390625", "3.4028235677973366e38", "3.4028235677973365e38", "7.006492321624085e-46", "7.006492321624086e-46", "-0.0", "1e39");
  const dem = {};
  for (const [ma, ds] of [["@68", so64], ["@67", so32]]) for (let i = 0; i < ds.length; i += 50) so("số thực", `@0:1 a :\n${ds.slice(i, i + 50).map(s => `${ma} ${s} @26`).join("\n")}\n@11`, dem);
  // f32 còn được kiểm bằng định nghĩa: không số f32 nào gần hơn / f32 is also checked against the definition, without the JS assembler
  for (const s of so32.filter((_, i) => i % 7 === 0)) {
    const m = s.match(/^([+-]?)(\d*)\.?(\d*)(?:[eE](.+))?$/), p = BigInt(m[4] || 0) - BigInt(m[3].length); if (p > 400n || p < -4000n) continue;
    const r = atx(Buffer.from(`@0:1 a :\n@67 ${s} @26\n@11`)).ra, b = r.readUInt32LE(r.length - 6) & 0x7FFFFFFF; if (b >= 0x7F800000) continue;
    const [tu, mau] = p >= 0n ? [BigInt(m[2] + m[3]) * 10n ** p, 1n] : [BigInt(m[2] + m[3]), 10n ** -p], cach = x => { const e = x >>> 23, k = BigInt(x & 0x7FFFFF | (e ? 0x800000 : 0)) << BigInt(e || 1), d = k * mau - (tu << 150n); return d < 0n ? -d : d; };
    assert.ok(cach(b) <= cach(b + 1) && (!b || cach(b) <= cach(b - 1)), s); if (cach(b) === cach(b + 1) || b && cach(b) === cach(b - 1)) assert.equal(b & 1, 0, s);
  }
  t.diagnostic(`${so64.length} số f64, ${so32.length} số f32`);
});

test("tên Unicode, NFC / Unicode names", t => {
  const kiTu = Array.from({ length: 0x110000 }, (_, c) => c).filter(c => (c < 0xD800 || c > 0xDFFF) && !/[\s#"]/.test(String.fromCodePoint(c))), dau = kiTu.filter(c => /\p{M}/u.test(String.fromCodePoint(c)));
  if (!NGUON.includes(`Unicode ${process.versions.unicode} /`)) return t.skip("Node mang bản Unicode khác / different Unicode version");
  const d = {}, ten = [];
  for (let i = 0; i < kiTu.length; i += 2000) { const w = String.fromCodePoint(...kiTu.slice(i, i + 2000)); ten.push(w, w.normalize("NFD")); }
  for (let i = 0; i < N / 4; i++) ten.push(day(12, () => String.fromCodePoint(rnd(3) ? lay(dau) : lay(kiTu.slice(0, 0x2000))), ""));
  for (const w of ten) so("tên", `@0:1 x${w} :\n@11`, d);
  so("gọi tên dựng sẵn bằng tên tổ hợp", `@0:1 cộng :\n@16 ${"cộng".normalize("NFD")}\n@11`, d);
  for (const c of [..."\t\v\f\r \u00a0\u1680\u2000\u200a\u200b\u2028\u2029\u202f\u205f\u3000\ufeff\u180e\u0085"]) so("khoảng trắng", `${c}@0:1${c}a${c}:\n${c}@11${c}#x`, d);
  t.diagnostic(JSON.stringify(d));
});

// Sửa hỏng bài thật: xóa, chép, thay từ hay kí tự / corrupt real sources
const LA = ["@", ":", ".", "#", "\"", "\\", "-", "+", "0", "x", "9", " ", "\n", "@0:1 z", "@11", "@2", "@0:9:3", "@210", "@17 : :", "4294967296", "-1", "64", "é", "\"\\x4\"", "@0:7 0", "-"];
const hong = s => { const t = s.split(/(\s+)/); for (let n = 1 + rnd(3); n--;) { const i = rnd(t.length), c = t[i], j = rnd(c.length + 1); lay([() => { t[i] = ""; }, () => { t[i] += " " + lay(t); }, () => { t[i] = lay(t); }, () => { t[i] = lay(LA); }, () => { t[i] = c.slice(0, j) + lay(LA) + c.slice(j + rnd(2)); }])(); } return t.join(""); };
const GOI = ["goi-gon/gon.json", "goi/tham-chieu.json"].map(f => ({ ten: f, js: G.loadPack(doc(f)), chu: Buffer.from(doc(f).trimEnd() + "\n") }));
const GIU = /^\s*@0:(6|9:[4-7]) .*@(208|210|253:12)\./;            // giá trị đầu viết dính chỉ có ở dạng số / glued initial values exist only in number form
const doi = (s, g) => disassemble(assemble(s).bytes).split("\n").map(l => GIU.test(l) ? l : G.fromNeutral(l, g)).join("\n");

test("bài thật bị sửa hỏng / corrupted sources", t => {
  const goc = TEP.map(b => b[1]).filter(s => s.length < 6000), d = {};
  for (let i = 0; i < N; i++) so("bài hỏng #" + i, hong(lay(goc)), d);
  assert.ok(d.trung > N / 10 && d.cungLoi > N / 10); assert.ok((d.khacDong || 0) <= d.cungLoi / 50, JSON.stringify(d)); t.diagnostic(JSON.stringify(d));
});

test("gói tên đặt trước bài / a name pack in front of the source", t => {
  const d = {};
  for (const g of GOI) {
    const bai = TEP.map(([f, s]) => [f, doi(s, g.js)]);
    for (const [f, s] of bai) so(g.ten + " " + f, s, d, g);
    assert.equal(d.trung, bai.length * (GOI.indexOf(g) + 1));
  }
  const ngan = TEP.filter(b => b[1].length < 3000).map(b => doi(b[1], GOI[0].js));
  for (let i = 0; i < N / 6; i++) so("gói, bài hỏng #" + i, hong(lay(ngan)), d, GOI[0]);
  const thu = (ma, loi) => { let js; try { G.loadPack(JSON.stringify({ ten: "t", ma })); } catch (e) { js = e; } const r = atx(Buffer.from(JSON.stringify({ ten: "t\u0001", ma }, null, 1) + "\n@0:1 a :\n@11")); assert.equal(!!js, !!r.ma, JSON.stringify(ma) + r.loi); };
  for (const ma of [{ "@106": "cộng" }, { "@106": "" }, { "@106": null }, { "@4.127": "nếu" }, { "@106.1": "a" }, { "@0:1": "a", "@1": "a" }, { "@0:9:0": "a" }, { "@0:10": "a" }, { "@0:0": "a" }, { "@0:12": "a" }, { "@0:13": "a" }, { "@0:9:7": "a" }, { "@0:9:8": "a" },
    { "@0:11:2": "a" }, { "@0:11:3": "a" }, { "@0:1:1": "a" }, { "@0:1.1": "a" }, { "@0106": "a" }, { "@252": "a" }, { "@252:10": "a" }, { "@255": "a" }, { "@4.a": "b" }, { "@4.-1": "b" }, { "@4.1+": "b" }, { "@1": "a b" }, { "@1": "a#" }, { "@1": "@a" }, { "@1": "1a" }, { "@1": "-a" }, { "@1": ":" }, { "@1": "\ud83d\ude00\n" }, { "@1": "\ud83d\ude00/\"" }, { "@1": "a.b" }, { x: "a" }, { "1": "a" }]) thu(ma);
  t.diagnostic(JSON.stringify(d));
});

test("bài dày đặc, bài lớn / dense and large sources", t => {
  const K = 4000, H = "@0:1 h :\n@11\n", d = {};
  const mau = ["@0:1\n@11".replace("\n", " - :\n"), "@0:1 -\n@11", "@0:1 a$ 63\n@11", "@0:1 $a\n@11".replace("$a", "a$"), "@0:4 0", "@0:6 126 0 -1", "@0:9 0", "@0:9:3 0 0 0 0", "@0:9:7 112 @208.112", "@0:11:1 \"\"", "@0:11:1 \"\\xff\\xff\" 1 2 3", "@0:7 1 0 $", "@0:7 0 h a$"];
  for (const m of mau) so(m, H + day(K, i => m.replace("$", i), "\n"), d);
  for (const m of ["@1", "@40", "@210 h", "@210.0", "@253:255", "@252:10", "@2 @11", "@17 :", "@66 -1", "@253:12" + ".1".repeat(16)]) so(m, `@0:1 h :\n${day(K, () => m)}\n@11`, d);
  so("nhiều biến", `@0:1 h :\n${day(K, i => "@0:2 " + (127 - i % 5), "\n")}\n@0:2 5\n@0:2 0\n@0:2 6\n@11`, d);
  so("một chữ ký dài", `@0:1 h ${day(K, () => "127")} :\n@11`, d); so("nhiều chữ ký", day(K, i => `@0:3 a${i} "" "" ${day(12, k => i >> k & 1 ? "127" : "126")} :`, "\n"), d);
  so("chuỗi NFD", `@0:1 ${"ộ".normalize("NFD").repeat(K)} :\n@11`, d); so("U+0390", `@0:1 ${"\u0390\u0344\ufb2c".repeat(K)}\u0301 :\n@11`, d);
  for (const s of ["", "\n", "\ufeff", "#", "\"", "@0:11:1 \"a", "@0:11:1 \"\\", "@0:11:1 \"\\x", "@0:11:1 \"\\x4", "@", "@0", "@0:", "@0:1", "@0:12\n@0:12", "@0:5 1\n@0:5 1", "@0:8 0", "@0:1 a :", "@0:5 65537", "@0:5 2 1", "@0:4 1 - 111", "@0:1 a :\n@11\n@0:3 b c d :", "@0:1 -a :\n@210 a @26\n@11", "@0:1 -a :\n@210 a @26\n@11\n@0:9:3 a", "@0:1 -a :\n@210 0 @26\n@11\n@0:7 0 a", "@0:6 112 0 @210.a\n@0:1 -a :\n@210 a @26\n@11", "@0:1 a :\n@11\n@0:1 a :\n@11", "@0:6 127 0 0 a\n@0:1 a :\n@11"]) so(JSON.stringify(s), s, d);
  const lon = H + day(300000, i => "@32 0 @26", "\n").replace(/^/, "@0:1 b 127 :\n") + "\n@11"; const r = atx(Buffer.from(lon)); assert.equal(r.loi, ""); assert.ok(WebAssembly.validate(r.ra));
  assert.match(atx(Buffer.alloc(40 << 20, 35)).loi, /hết bộ nhớ/);
  for (const b of [[0x80], [0xC0, 0x80], [0xC1, 0xBF], [0xE0, 0x9F, 0xBF], [0xED, 0xA0, 0x80], [0xF0, 0x8F, 0xBF, 0xBF], [0xF4, 0x90, 0x80, 0x80], [0xF5, 0x80, 0x80, 0x80], [0xC3], [0xE2, 0x82], [0xFF]]) assert.match(atx(Buffer.from([35, 10, 35, ...b])).loi, /^Dòng 2: không phải UTF-8/);
  t.diagnostic(JSON.stringify(d));
});

// ---- Không có Node trong vòng / no Node in the loop ----
// ATX_NHANH=1 bỏ phần này / skips this part
const may = [], T = fs.mkdtempSync(path.join(os.tmpdir(), "tu-ghep-")), co = (l, a) => { try { cp.execFileSync(l, a, { stdio: "ignore" }); return true; } catch { return false; } };
process.on("exit", () => fs.rmSync(T, { recursive: true, force: true }));
const WT = process.env.ATX_WASMTIME || "wasmtime", CLANG = co("clang", ["--version"]) && co("ld.lld", ["--version"]);
const elf = (ten, lenh) => { cp.execFileSync(process.execPath, lenh, { cwd: REPO, stdio: "ignore" }); return path.join(T, ten); };
const A = path.join(T, "a.lenh"); fs.writeFileSync(A, NGUON); fs.writeFileSync(path.join(T, "g1.wasm"), G1);
may.push(["Wasmtime", co(WT, ["--version"]) && (() => w => [WT, ["run", w]])]);
may.push(["x86-64", CLANG && process.platform === "linux" && process.arch === "x64" && (() => { const f = elf("x64", ["lenh.js", "x64", A, "-o", path.join(T, "x.s"), "--exe", path.join(T, "x64")]); return () => [f, []]; })]);
for (const [ten, m, lenh] of [["ARM64", "aarch64", ["lenh.js", "arm64", A, "-o", path.join(T, "r.s"), "--elf", path.join(T, "arm64")]], ["RISC-V", "riscv64", ["tools/riscv64.js", "dich", A, "-o", path.join(T, "v.s"), "--elf", path.join(T, "riscv64")]]]) {
  const q = [`qemu-${m}`, `qemu-${m}-static`].find(x => co(x, ["--version"])), day = process.platform === "linux" && process.arch === (m === "aarch64" ? "arm64" : m);
  may.push([ten, CLANG && (q || day) && (() => { const f = elf(ten === "ARM64" ? "arm64" : "riscv64", lenh); return () => day ? [f, []] : [q, [f]]; })]);
}
for (const [ten, lam] of may) test(`không Node: ${ten} tự ghép lại, và ghép mọi tệp trong repo / without Node`, { skip: (process.env.ATX_NHANH || !lam) && "máy này không có / not available here" }, () => {
  const dung = lam(), chay = (w, vao) => { const [l, a] = dung(w); return cp.spawnSync(l, a, { input: vao, env: {}, maxBuffer: 1 << 26 }); };        // env rỗng: không có PATH nên không gọi được Node / empty environment, so Node cannot be found
  const g2 = chay(path.join(T, "g1.wasm"), NGUON).stdout; assert.ok(G1.equals(g2));
  fs.writeFileSync(path.join(T, "g2.wasm"), g2); assert.ok(g2.equals(chay(path.join(T, "g2.wasm"), NGUON).stdout));
  for (const [f, s] of TEP) assert.ok(chay(path.join(T, "g2.wasm"), s).stdout.equals(Buffer.from(assemble(s).bytes)), f);
  const r = chay(path.join(T, "g2.wasm"), "@0:1 a :\n@300\n"); assert.equal(r.status, 1); assert.equal(r.stdout.length, 0); assert.match(r.stderr.toString(), /^Dòng 2: /);
});

test("bản Rust ghép chính tệp này ra trùng byte / the Rust assembler agrees on this file", { skip: !process.env.ATX_RUST && "đặt ATX_RUST để chạy / set ATX_RUST" }, () => {
  cp.execFileSync(process.env.ATX_RUST, [A]); assert.ok(G1.equals(fs.readFileSync(path.join(T, "a.wasm"))));
});
