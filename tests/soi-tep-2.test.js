// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Bài thử đợt hai của soi-tep/: theo dấu dữ liệu (theo.js), so hai bản (so-ban.js), đọc ngược (doc-nguoc.js).
// Second batch for soi-tep/: data flow, two-version compare, decompiler. Chỉ chạy chương trình do chính bài thử sinh ra. / Runs only programs made here.
"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const fs = require("fs"), path = require("path"), Module = require("module");
const { assemble } = require("../src/ghep.js"), { dungJs, sinhMoDun } = require("./soi-tep-du.js");
const SOI = path.join(__dirname, "../soi-tep"), read = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8"), ghep = s => Buffer.from(assemble(s).bytes);
const that = { ...require("../soi-tep/doc.js"), ...require("../soi-tep/soi.js"), ...require("../soi-tep/theo.js"), ...require("../soi-tep/so-ban.js"), nguoc: require("../soi-tep/doc-nguoc.js"), dungJs };
that.baoCaoBan = that.baoCao; that.baoCaoTep = b => require("../soi-tep/soi.js").baoCao(b, "x", null).chu;
const CU = ghep(read("soi-tep/mau/ban-cu.lenh")), MOI = ghep(read("soi-tep/mau/ban-moi.lenh")), GIA_VO = ghep(read("soi-tep/mau/gia-vo.lenh"));

const I = "127", W = "wasi_snapshot_preview1", NHAP = `@0:3 env ${W} environ_get ${I} ${I} : ${I}\n@0:3 gui ${W} sock_send ${I} ${I} ${I} ${I} ${I} : ${I}\n@0:5 1\n@0:6 ${I} 1 60000\n@0:7 2 0 "memory"`;
// env đổ vào 2048; gửi n byte ở a. / the environment lands at 2048; sends n bytes at a
const LAY = "@65 1024 @65 2048 @16 0 @26", gui = (a, n) => `@65 512 @65 ${a} @54 2 0 @65 516 @65 ${n} @54 2 0 @65 4 @65 512 @65 1 @65 0 @65 520 @16 1 @26`;
const CHEP = `@0:1 - ${I} ${I} ${I}\n@0:2 ${I}\n@3 64\n@32 0 @32 3 @106 @32 1 @32 3 @106 @45 0 0 @65 90 @115 @58 0 0\n@32 3 @65 1 @106 @34 3 @32 2 @72 @13 0\n@11\n@11`;
const DONG = {                                                                  // [mã, chắc?]; false: nhiều nhất chỉ được báo "có thể" / at most a weak finding
  "gửi thẳng": [`${NHAP}\n@0:1 f\n${LAY} ${gui(2048, 64)}\n@11`, true],
  "chép qua vòng lặp có xor": [`${NHAP}\n${CHEP}\n@0:1 f\n${LAY} @65 4096 @65 2048 @65 64 @16 2 ${gui(4096, 64)}\n@11`, true],
  "memory.copy": [`${NHAP}\n@0:1 f\n${LAY} @65 8192 @65 2048 @65 64 @252:10 ${gui(8192, 64)}\n@11`, true],
  "địa chỉ gói trong i64": [`${NHAP}\n@0:1 f\n${LAY} @65 512 @66 ${2048n + (64n << 32n)} @55 3 0 @65 4 @65 512 @65 1 @65 0 @65 520 @16 1 @26\n@11`, true],
  "gọi qua bảng": [`${NHAP}\n@0:4 1\n${CHEP}\n@0:1 f\n${LAY} @65 4096 @65 2048 @65 64 @65 0 @17 ${I} ${I} ${I} ${gui(4096, 64)}\n@11\n@0:9 0 2`, true],
  "chỉ gửi chuỗi cố định": [`${NHAP}\n@0:1 f\n${LAY} ${gui(1600, 8)}\n@11\n@0:11 1600 1 2 3 4 5 6 7 8`, false],
  "đọc lố khỏi mảng nhận": [`${NHAP}\n${CHEP}\n@0:1 f\n${LAY} @65 5000 @65 3000 @65 8 @16 2 ${gui(3000, 8)}\n@11`, "yếu"],
  "chép thứ khác": [`${NHAP}\n${CHEP}\n@0:1 f\n${LAY} @65 4096 @65 1600 @65 8 @16 2 ${gui(4096, 8)}\n@11`, false],
};

function kiem(m) {
  // Độ lệch là số không dấu: 87 có bit 6 bật, từng bị in sai. / The offset is unsigned; 87 used to print wrong.
  const l87 = ghep(`@0:5 1\n@0:1 f : ${I}\n@65 0 @45 0 87\n@11`); let lech; m.doc(l87, { lenh(o, at, q) { if (o.code === 45) lech = q.a2; } }); assert.equal(lech, 87);
  for (const [ten, [ma, chac]] of Object.entries(DONG)) {
    const k = m.theo(ghep(ma)), d = k.dong.filter(x => x.toi === "mạng"); assert.ok(k.chay && k.het, ten);
    if (chac === true) { assert.equal(d.length, 1, ten); assert.equal(d[0].chac, true, ten); assert.equal(d[0].tu, "biến môi trường"); } else assert.ok(!d.some(x => x.chac) && (!chac || d.length), ten);
  }
  const t = m.theo(MOI); assert.deepEqual(t.dong.map(x => [x.toi, x.chac]), [["mạng", true], ["màn hình", false]]); assert.equal(MOI[t.dong[0].tuAt], 16); assert.equal(MOI[t.dong[0].toiAt], 16);
  assert.equal(m.theo(CU).chay, false); assert.match(m.baoCaoTep(MOI), /Chắc, 1 đường:\n +biến môi trường \(byte \d+, hàm 6\) tới mạng \(sock_send/);

  // So hai bản: chen một hàm. / Two versions: one function slipped in.
  const s = m.soSanh(CU, MOI); assert.deepEqual([s.giu, s.troi, s.doi.length, s.them.map(x => x.i), s.bot.length], [1, 2, 3, [6], 0]); assert.deepEqual([7, 8].map(i => s.doi.find(x => x.moi === i).vi.map(x => x.moi).join()), ["số 5136", "số 5136"]);
  assert.deepEqual(s.quyenThem.map(x => x.ten), ["environ_sizes_get", "environ_get", "sock_send"]); assert.deepEqual(s.dong.map(x => x.toi), ["mạng", "màn hình"]); assert.equal(s.them[0].goiThem.length, 3);
  assert.deepEqual(m.soSanh(CU, CU).giongHet, true); assert.match(m.xemHam(CU, MOI, 10), /^\+ +\d+ +@16 6$/m);
  const nap = k => ghep(`@0:5 1\n@0:1 f ${I} : ${I}\n@32 0 @40 2 ${k} @32 0 @106\n@11`); assert.deepEqual(m.soBan(nap(2000), nap(3000)).doi.map(d => d.vi.map(x => x.cu + ">" + x.moi)), [["số 2000>số 3000"]]);
  // Sửa lén đúng một chỗ: phải chỉ đúng hàm đó, và chỉ hàm đó. / One silent edit: exactly that function is reported.
  const cho = []; { let F; m.doc(MOI, { ham(i) { F = i; }, lenh(o, at, q) { if (o.code === 65 && q.p - at === 3) cho.push([F, at + 1, 1]); if (o.imm === "mem" && q.p - at === 3) cho.push([F, at + 2, 4]); if (o.code === 106) cho.push([F, at, 1]); if (o.code === 16 && q.a === 8) cho.push([F, at + 1, 15]); } }); }
  assert.ok(cho.length > 40); for (const [f, at, x] of cho) { const b = Buffer.from(MOI); b[at] ^= x; const k = m.soBan(MOI, b); assert.deepEqual(k.doi.map(d => d.moi).concat(k.them.map(d => d.i)), [f], `byte ${at}`); }
  const du = Buffer.from(MOI); du[du.indexOf("chao ban")] = 67; assert.deepEqual(m.soSanh(MOI, du).chu.map(x => x.t), ["Chao ban"]); du[du.indexOf("Chao ban")] = 1; assert.deepEqual(m.soSanh(MOI, du).chu, []);

  // Đọc ngược: chữ in ra. / Decompiled text.
  const r = m.doc(MOI); assert.equal(m.nguoc.docNguoc(MOI, r, 6).split("\n").slice(1).join("\n"), `f6() {
  v0 = sp - 288;
  sp = v0;
  environ_sizes_get(v0 + 28, v0 + 24);
  if (i32[v0 + 28] <=u 64 && i32[v0 + 24] <=u 4000) {
    environ_get(v0 + 32, 1040);
    i32[v0 + 12] = 1040;
    i32[v0 + 16] = i32[v0 + 24];
    sock_send(4, v0 + 12, 1, 0, v0 + 20);
  }
  sp = v0 + 288;
}`);
  const in1 = (vao, ma) => { const b = ghep(`@0:3 g m g : ${I}\n@0:5 1\n@0:1 f ${vao}\n${ma}\n@11`); return m.nguoc.docNguoc(b, m.doc(b), 1).split("\n").slice(2, -1).join("\n"); }, HAI = `${I} ${I} : ${I}`;
  for (const [ma, mong] of [["110", "a /u b"], ["109", "a / b"], ["73", "a <u b"], ["72", "a < b"], ["119", "rotl(a, b)"], ["116", "a << b"], ["118", "a >>> b"], ["117", "a >> b"], ["112", "a %u b"]]) assert.equal(in1(HAI, `@32 0 @32 1 @${ma}`), `  return ${mong};`);
  assert.equal(in1(HAI, "@32 0 @32 1 @107 @65 3 @107 @32 0 @32 1 @65 3 @107 @107 @108"), "  return (a - b - 3) * (a - (b - 3));");
  assert.equal(in1(HAI, "@32 0 @45 0 5 @32 0 @44 0 5 @115"), "  return u8[a + 5] ^ i8[a + 5];");
  for (const [ma, mong] of [["72", "a >= b"], ["78", "a < b"], ["73", "a >=u b"], ["70", "a != b"], ["71", "a == b"]]) assert.equal(in1(HAI, `@2 64 @32 0 @32 1 @${ma} @13 0 @65 7 @33 0 @11 @32 0`), `  if (${mong}) {\n    a = 7;\n  }\n  return a;`);
  // Giữ đúng thứ tự: nạp trước khi ghi, gọi trước khi nạp. / Order is kept: load before store, call before load.
  assert.equal(in1(HAI, "@32 0 @40 2 0 @32 0 @32 1 @54 2 0"), "  t0 = i32[a];\n  i32[a] = b;\n  return t0;");
  assert.equal(in1(HAI, "@16 0 @32 0 @40 2 0 @33 1 @32 1 @106"), "  t0 = g();\n  b = i32[a];\n  return t0 + b;");
  // Đọc ngược: nghĩa. Dựng lại bằng JavaScript rồi chạy song song. / Decompiled meaning: rebuilt as JavaScript and run side by side.
  doiChieu(m, 1, 600);
}
const chu = v => v === undefined ? "" : Array.isArray(v) ? v.map(chu).join() : typeof v + (Object.is(v, -0) ? "-0" : String(v));
function chay(lam, ham) {
  const log = [], x = lam({ m: { ghi: (...a) => { log.push(a.map(chu).join()); } } });
  const kq = ham.map((f, i) => { try { return chu(x["h" + i](...f.v.map((t, j) => t === 0x7E ? BigInt(j * 3 - 1) : t === 0x7F ? j * 5 - 3 : j + 0.5))); } catch (e) { if (e instanceof WebAssembly.RuntimeError || e instanceof RangeError) return "bẫy"; throw e; } });
  return [kq.join(";"), log.join("|"), Buffer.from((x.mem || x.memory).buffer).toString("hex", 0, 2000)];
}
function doiChieu(m, tu, den) { for (let i = tu; i < den; i++) { const { b, ham } = sinhMoDun(i); assert.deepEqual(chay(w => m.dungJs(b, w, m.nguoc).exports, ham), chay(w => new WebAssembly.Instance(new WebAssembly.Module(b), w).exports, ham), `hạt giống / seed ${i}`); } }

test("theo dấu, so hai bản, đọc ngược trên mẫu tự viết / data flow, compare, decompile on our own samples", () => kiem(that));

test("đọc ngược chạy khớp trên 1 500 chương trình ngẫu nhiên / decompiled code matches on 1 500 random programs", () => doiChieu(that, 1000, 2500));

test("bản cố ý sai đều bị bắt / planted faults are all caught", t => {
  const LOI = [
    ["doc.js", "m.a2 = m.u64()", "m.a2 = m.sleb(33)"],
    ["theo.js", "if ((t.x || dai === null) && tat)", "if (false)"], ["theo.js", "a = chinh(a, lech); thayGoc(a, lech); const tat = v.m | v.w;", "return;"], ["theo.js", 'if (o.ref === "memory.copy") {', 'if (o.ref === "memory.copy") { pop(); pop(); pop(); break; }\n{'],
    ["theo.js", "p.length * 4 === dai", "false"], ["theo.js", "hep(t.v, k, mang(t.v, k)) :", "mang(t.v, k) :"], ["theo.js", "gui |= q.m", "gui |= 0"], ["theo.js", "=== 1 || k1(d[0]) === 2", "=== 9 || k1(d[0]) === 9"],
    ["so-ban.js", "f.nn === g.nn, v = hinh ? xet(f, g) : []", "f.nn === g.nn, v = []"], ["so-ban.js", "|| doi.get(l - k).size >= 3", "|| true"], ["so-ban.js", 'F.hangAt.push(at), "D")', 'F.hangAt.push(at), m.a2)'], ["so-ban.js", "!lien.includes(t)", "true"],
    ["so-ban.js", 'if (ab.get(c) !== d && ', "if (false && "], ["so-ban.js", "[...goiQuyen(g, nhap)].filter(t => !c.has(t))", "[]"],
    ["doc-nguoc.js", "|| p.n && (x.h || x.gn)", ""], ["doc-nguoc.js", "|| p.L && x.gl !== undefined && p.L.includes(x.gl)", ""], ["doc-nguoc.js", "p.h && (x.h || x.n || x.g ||", "p.h && (x.h ||"], ["doc-nguoc.js", "|| p.g && (x.h || x.gg)", ""], ["doc-nguoc.js", 'lt_s: "ge_s"', 'lt_s: "gt_s"'],
    ["doc-nguoc.js", "veKhoi(c.S, c.id, id); c.ra = 0;", ""], ["doc-nguoc.js", "&& !c.ra || c.k === \"sw\"", "|| c.k === \"sw\""], ["doc-nguoc.js", "so[id] === bang && moi && bang", "so[id] === bang && bang"],
    ["doc-nguoc.js", "ph ? p + 1 : p", "p"], ["doc-nguoc.js", 'm[3] === "s" ? "i" : "u"', '"u"'], ["doc-nguoc.js", 'lt_u: ["<u", 9]', 'lt_u: ["<", 9]'], ["doc-nguoc.js", "if (v.some(x => x.h || x.y))", "if (false)"], ["doc-nguoc.js", "e.a.map(phu) }", "e.a }"],
    ["doc-nguoc.js", "&& so[id] === 1) { S.pop(); so[id]--; return", "&& true) { S.pop(); so[id]--; return"], ["doc-nguoc.js", "if (e.h || e.y) cau", "if (false) cau"], ["doc-nguoc.js", "s.B = S.splice(i + 1)", "S.splice(i + 1)"], ["doc-nguoc.js", "o.ref) && !(a[1]", "o.ref) && false && !(a[1]"],
  ];
  kiem(that);                                                                  // bản đúng phải qua trước / the real version must pass first
  const TEN = ["doc.js", "theo.js", "soi.js", "so-ban.js", "doc-nguoc.js"], duong = f => path.join(SOI, f), goc = Object.fromEntries(TEN.map(f => [f, fs.readFileSync(duong(f), "utf8")])), giu = TEN.map(f => require.cache[duong(f)]), lot = [];
  const nap = (ten, ma) => { const x = new Module(duong(ten)); x.filename = duong(ten); x.paths = []; x._compile(ma, x.filename); return x.exports; };
  for (const [f, tu, den] of LOI) {
    assert.ok(goc[f].includes(tu), `không còn đoạn để làm sai / nothing to break: ${f} ${tu}`);
    try {
      const ma = { ...goc, [f]: goc[f].replace(tu, () => den) }, x = {}; for (const [i, k] of TEN.entries()) { x[k] = nap(k, ma[k]); require.cache[duong(k)] = { ...giu[i], exports: x[k] }; }
      kiem({ ...x["doc.js"], ...x["theo.js"], ...x["so-ban.js"], nguoc: x["doc-nguoc.js"], dungJs, baoCaoTep: b => x["soi.js"].baoCao(b, "x", null).chu }); lot.push(f + ": " + tu);
    } catch (e) { if (e instanceof SyntaxError) throw new Error(`${f} ${tu}: ${e.message}`); } finally { TEN.forEach((k, i) => { require.cache[duong(k)] = giu[i]; }); }
  }
  assert.deepEqual(lot, [], "lỗi cố ý lọt qua / faults not caught"); t.diagnostic(`${LOI.length} lỗi / faults`);
});

test("tệp hỏng: không ném lỗi, không treo / broken files: no throw, no hang", t => {
  let h = 11, n = 0, lau = 0; const nn = k => (h = Math.imul(h ^ h >>> 15, 0x2C1B3C6D) + 0x9E3779B9 | 0, (h >>> 8) % k), LENH = [2, 3, 4, 5, 11, 12, 13, 14, 16, 17, 65, 0x7F, 0x80];
  const F = [CU, MOI, GIA_VO, sinhMoDun(5).b, sinhMoDun(6).b];
  for (let k = 0; k < 1200; k++) {
    const a = F[nn(F.length)], b = Buffer.from(a); for (let j = 1 + nn(6); j--;) b[8 + nn(b.length - 8)] = nn(3) ? nn(256) : LENH[nn(LENH.length)];
    const s = process.hrtime.bigint(), r = that.doc(b); that.baoCaoTep(b); that.baoCaoBan(a, b, "a", "b"); that.baoCaoBan(b, a, "a", "b"); that.xemHam(a, b, 6); for (let i = 0; i < r.viTri.length; i++) that.nguoc.docNguoc(b, r, i + r.soNhapHam);
    const ms = Number(process.hrtime.bigint() - s) / 1e6; lau = Math.max(lau, ms); n++; assert.ok(ms < 20000, `${ms} ms`);
  }
  t.diagnostic(`${n} tệp hỏng, lâu nhất ${Math.round(lau)} ms / broken files, slowest`);
});

test("ba công cụ mới cũng không chạy tệp, không ra mạng / the new tools never run the file either", () => {
  for (const f of ["theo.js", "so-ban.js", "doc-nguoc.js"]) assert.doesNotMatch(fs.readFileSync(path.join(SOI, f), "utf8"), /WebAssembly\.\w|\beval\s*\(\s*[^)"]|new Function|child_process|https?["']|["'](net|dns|vm|tls|dgram|worker_threads)["']|writeFile/);
  const cu = globalThis.WebAssembly; try { globalThis.WebAssembly = new Proxy({}, { get() { throw new Error("đụng tới WebAssembly"); } }); that.baoCaoTep(MOI); that.baoCaoBan(CU, MOI, "a", "b"); that.nguoc.docNguoc(MOI, that.doc(MOI), 6); } finally { globalThis.WebAssembly = cu; }
});
