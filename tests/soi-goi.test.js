// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Bài thử soi-goi/: mẫu chen bị bắt, bản lành thì im, mọi dạng gói đọc như nhau, bản cố ý sai phải lộ, gói hỏng và gói phá không làm treo.
// Tests for soi-goi/: injected samples fire, clean updates stay quiet, planted faults show, hostile packages do not hang it.
"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("fs"), os = require("os"), path = require("path"), zlib = require("zlib"), Module = require("module");
const SOI = path.join(__dirname, "../soi-goi"), TEP = ["soi-goi.js", "doc-goi.js", "tach-js.js"], doc = f => fs.readFileSync(path.join(SOI, f), "utf8");
const that = { ...require("../soi-goi/soi-goi.js"), ...require("../soi-goi/tach-js.js") }, { CHEN, tar, tgz } = require("../soi-goi/mau.js"), { zip } = require("../soi-app/mau.js"), DO = require("../soi-goi/do.js");
const B = x => Buffer.isBuffer(x) ? x : Buffer.from(typeof x === "string" ? x : JSON.stringify(x)), goi = o => new Map(Object.entries(o).map(([t, d]) => [t, B(d)]));
const NEN = { "package.json": { name: "a", version: "1.0.0", main: "index.js", scripts: { postinstall: "node cai.js" }, dependencies: { cu: "1" } }, "index.js": "module.exports = (a, b) => a + b;\n", "cai.js": "console.log(1)\n", "README.md": "xem https://da-co.test/a" };
const WASM = Buffer.from([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0, 1, 4, 1, 0x60, 0, 0, 3, 2, 1, 0, 0x0a, 4, 1, 2, 0, 0x0b]), u4 = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };

function kiem({ soSanh, soNguon, baoCao, docGoi, tachJs }) {
  const so = (a, b) => soSanh({ tep: goi(a), la: [], hong: [] }, { tep: goi(b), la: [], hong: [] }), ma = (a, b) => Object.keys(so(a, b).soDau).sort().join(), doi = o => ma(NEN, { ...NEN, ...o }), js = s => doi({ "index.js": NEN["index.js"] + s }), pk = o => doi({ "package.json": { ...NEN["package.json"], ...o } });
  // Mẫu chen: đúng dấu hiệu. / Injected samples fire the right finding.
  const MONG = { "cai-tai": "chay-cai", "goi-ai": "goi-ai", "doi-vi": "lam-roi", "lay-phien": "do-phien", "tang-hinh": "lam-roi", "gyp-ngam": "chay-cai", "day-khuat": "lam-roi", "git-rieng": "phu-thuoc-la", "giau-b64": "giau-chu", "gom-moi-truong": "do-khoa", "goi-phu-moi": "phu-thuoc", "xe-chu": "may-chu-la", "ma-xor": "ma-dong", "kho-quen": "do-khoa", "nap-tep-la": "tep-gia" };
  for (const [k, m] of Object.entries(MONG)) { const t = goi(NEN); CHEN[k][2](t); assert.ok(soSanh({ tep: goi(NEN), la: [], hong: [] }, { tep: t, la: [], hong: [] }).soDau[m], k); }
  // Bản lành thì im. / Harmless changes stay quiet.
  assert.equal(ma(NEN, NEN), ""); assert.equal(js("exports.tru = (a, b) => a - b; // https://la.test eval(1) child_process\n/* .npmrc */\n"), ""); assert.equal(pk({ version: "1.0.1", dependencies: { cu: "2" }, scripts: { postinstall: "node cai.js", test: "x", prepare: "y" } }), "");
  assert.equal(js('const u = "https://da-co.test/b", x = "http://www.w3.org/2000/svg", l = "http://localhost:80";'), ""); assert.equal(doi({ "README.md": "https://la.test", "a.map": "child_process", "a.d.ts": 'declare const x: "https://la.test"' }), "");
  assert.equal(ma({ "a.js": 'require("child_process")', "b.js": "1" }, { "a.js": "1", "b.js": 'require("child_process")' }), "");              // chỉ dời chỗ / merely moved
  assert.equal(ma({ "a.js": 'x(spawn("a"))' }, { "a.js": 'y(spawn("a"))' }), ""); assert.deepEqual(so({ "a.js": 'spawn("a")\n1', "b.js": "1" }, { "a.js": 'spawn("a")\n2', "b.js": 'spawn("b")' }).dau, [{ ma: "chay-lenh", cho: "b.js", them: 'spawn("b")' }]); assert.equal(ma({ "a-1a2b3c4d.sh": "1" }, { "a-9f8e7d6c.sh": "2" }), "");
  const nodeCai = { ...NEN, "package.json": { scripts: { install: "node ./cai" } } }; assert.equal(ma(nodeCai, { ...nodeCai, "cai.js": "2" }), "cai-doi");
  // Từng dấu hiệu. / One by one.
  assert.equal(js('import("https"); fetch("https://la.test/x")'), "may-chu-la,ra-mang"); assert.deepEqual(so(NEN, { ...NEN, "index.js": 'a({ hostname: "la.test" })' }).mayChu, ["la.test"]); assert.equal(js("exports.x = eval(y)"), "ma-dong"); assert.equal(js("exports.x = a.eval(y)"), "");
  assert.equal(js("globalThis[k](1)"), "goi-an"); assert.equal(js('globalThis["x"](1)'), ""); assert.equal(js('spawn("x")'), "chay-lenh"); assert.equal(js('read(home + "/.ssh/id_rsa")'), "do-khoa"); assert.equal(js("send(process.env.HOME)"), ""); assert.equal(js("send(process.env)"), "do-khoa");
  assert.equal(js('x["ev" + "al"]; q("chi" + "ld_pro" + \'cess\')'), "chay-lenh"); assert.equal(js('q("\\x63hild_process")'), "chay-lenh"); assert.equal(js('q(["child", "_process"].join(""))'), "chay-lenh"); assert.equal(js("q(String.fromCharCode(99,104,105,108,100,95,112,114,111,99,101,115,115))"), "chay-lenh,giau-chu");
  assert.equal(js(`q("${Buffer.from("require('fs')").toString("hex")}")`), "giau-chu"); assert.equal(js(`q("${Buffer.from("https://la.test/abc").toString("base64").split("").reverse().join("")}")`), "giau-chu,may-chu-la"); assert.equal(js(`q("${Buffer.from("xin chao cac ban nha").toString("base64")}")`), "");
  assert.equal(js("q([" + [...B("require('fs').x()")].join(",") + "])"), "giau-chu"); assert.equal(js("const " + Array.from({ length: 10 }, (_, i) => "_0x12a" + i + "=1").join()), "lam-roi"); assert.equal(js("const " + Array.from({ length: 9 }, (_, i) => "_0x12a" + i + "=1").join()), ""); assert.equal(js('q("' + "\\x41".repeat(40) + '")'), "lam-roi");
  assert.equal(js("a" + " ".repeat(201) + "b"), "lam-roi"); assert.equal(js(" ".repeat(300) + "b\na" + " ".repeat(300) + "// c"), ""); assert.equal(js("// \u202e abc"), "lam-roi"); assert.equal(js("x = '\u{1F468}\u200D\u{1F469}'"), "");
  assert.equal(pk({ scripts: { postinstall: "node khac.js" } }), "chay-cai"); assert.equal(pk({ scripts: { postinstall: "node cai.js", install: "x" } }), "chay-cai"); assert.equal(doi({ "cai.js": "console.log(2)" }), "cai-doi"); assert.equal(pk({ dependencies: { cu: "1", constructor: "1" } }), "phu-thuoc"); assert.equal(pk({ dependencies: { cu: "git+https://la.test/x" } }), "phu-thuoc-la"); assert.equal(pk({ dependencies: { cu: "npm:khac@1" } }), "");
  assert.equal(pk({ activationEvents: ["onStartupFinished"] }), "quyen-them"); assert.equal(pk({ activationEvents: ["onCommand:x"] }), "");
  const mf = o => ({ "manifest.json": { manifest_version: 3, name: "t", version: "1", permissions: ["storage"], content_scripts: [{ matches: ["https://a.test/*"], js: ["index.js"] }], ...o }, "index.js": "1" }), qu = o => so(mf({}), mf(o)).dau.map(x => x.ma + " " + x.them);
  assert.deepEqual(qu({ permissions: ["storage", "cookies"], host_permissions: ["<all_urls>"] }), ["quyen-them cookies", "quyen-them <all_urls>"]); assert.deepEqual(qu({ content_scripts: [{ matches: ["https://a.test/*", "https://b.test/*"] }] }), ["quyen-them chèn mã vào https://b.test/*"]); assert.deepEqual(qu({ externally_connectable: { matches: ["*://c.test/*"] } }), ["quyen-them cho trang ngoài gọi vào: *://c.test/*"]); assert.deepEqual(qu({ version: "2" }), []);
  assert.equal(doi({ "x.node": Buffer.from("7f454c46020101", "hex") }), "tep-chay"); assert.equal(doi({ "x.sh": "echo" }), "tep-chay"); assert.equal(doi({ "lib/x.js": "1" }), "tep-la"); assert.equal(doi({ "chay": "#!/usr/bin/env node\nrequire('child_process')" }), "chay-lenh"); assert.equal(doi({ "x.dat": "require('child_process')" }), "chay-lenh"); assert.equal(js('"\0"; require("child_process")'), "chay-lenh");
  assert.equal(doi({ "a.png": "x()" }), "tep-gia"); assert.equal(doi({ "a.png": Buffer.from("89504e470d0a1a0a00", "hex") }), ""); assert.equal(doi({ "to.js": "var a=1;\n".repeat(12000) }), "phinh"); assert.equal(ma({ "a-1a2b3c4d.js": "1" }, { "a-9f8e7d6c.js": "2" }), "");
  assert.deepEqual(so(NEN, { ...NEN, "a.wasm": WASM }).wasm, [{ cho: "a.wasm", moi: true, nhapThem: [] }]);
  // Bản khai sai kiểu không làm hỏng việc soi. / Wrongly typed manifests do not break it.
  for (const x of ["null", "[]", '{"scripts":5,"dependencies":[1],"activationEvents":"*"}', '{"scripts":{"install":{}},"dependencies":{"a":null}}', "{"]) assert.ok(baoCao(so(NEN, { ...NEN, "package.json": x }), { tep: goi(NEN) }, { tep: goi({ "package.json": x }) }, null)); assert.deepEqual(so(mf({}), mf({ permissions: 5, content_scripts: [null, { matches: "x" }], externally_connectable: 1 })).soDau, {});
  // Chuẩn hóa mã. / Normalising code.
  const m = s => tachJs(s).ma; assert.equal(m('a /* x */ + b // y\n'), "a   + b  \n"); assert.equal(m("x = a / b / c; y = /[/'\"]/g; z = 'k'"), 'x = a / b / c; y = /[/\'"]/g; z = "k"'); assert.equal(m("`a${b + `c${d}`}e`"), '"a"+(b + "c"+(d)+"")+"e"'); assert.equal(m('x(["a", "b"].join(""))'), 'x("ab")'); assert.equal(m("return /'/.test('a')"), 'return /\'/.test("a")'); assert.equal(m("f(// c'\n/'/, 'a')"), 'f( \n/\'/, "a")');
  // Mọi dạng gói đọc ra cùng một bảng tệp. / Every container gives the same files.
  const t = goi(NEN), muc = [...t], cho = [...t.keys()].sort(), z = zip(muc), ten = g => [...g.tep.keys()].sort(), bocNgoai = p => zip(muc.map(([a, d]) => [p + a, d]));
  const crx = Buffer.concat([B("Cr24"), u4(3), u4(5), B("abcde"), z]), crx2 = Buffer.concat([B("Cr24"), u4(2), u4(2), u4(3), B("abcde"), z]), dai = "d/".repeat(70) + "x.js", pax = `${dai.length + 18} path=package/${dai}\n`;
  for (const b of [tgz(t), zlib.gunzipSync(tgz(t)), z, bocNgoai("extension/"), bocNgoai("goc/"), crx, crx2]) { const g = docGoi(b); assert.deepEqual(ten(g), cho); assert.deepEqual(g.la, []); assert.deepEqual(g.hong, []); assert.ok(g.tep.get("index.js").equals(t.get("index.js"))); }
  assert.deepEqual(ten(docGoi(zip([["[Content_Types].xml", B("<x/>")], ...muc.map(([a, d]) => ["extension/" + a, d])]))), ["../[Content_Types].xml", ...cho]);
  const paxTen = (() => { let n = pax.length; for (; ;) { const s = `${n} path=package/${dai}\n`; if (s.length === n) return s; n = s.length; } })(); assert.deepEqual(ten(docGoi(tar([["package/package.json", B("{}")], ["pax", B(paxTen), "x"], ["package/ngan", B("1")], ["package/sau.js", B("1")]]))), [dai, "package.json", "sau.js"].sort()); assert.deepEqual(ten(docGoi(tar([["package/package.json", B("{}")], ["././@LongLink", B("package/" + dai + "\0"), "L"], ["package/ngan", B("1")], ["package/sau.js", B("1")]]))), [dai, "package.json", "sau.js"].sort());
  const la = (...x) => docGoi(tar([["package/a.js", B("1")], ...x])).la.map(y => y[0]); assert.deepEqual(la(["package/a.js", B("2")]), ["hai mục trùng tên"]); assert.equal(docGoi(tar([["package/a.js", B("1")], ["package/a.js", B("2")]])).tep.get("a.js").toString(), "2"); assert.deepEqual(la(["package/../../x", B("2")]), ["tên muốn thoát ra ngoài thư mục"]); assert.deepEqual(la(["package/l", B(""), "2"]), ["liên kết tới tệp khác"]);
  assert.ok(soSanh(docGoi(tgz(t)), docGoi(tar([...muc.map(([a, d]) => ["package/" + a, d]), ["package/index.js", B("2")]]))).soDau["zip-la"]);
  assert.throws(() => docGoi(B("khong phai goi gi ca")), /không phải/); const sai = zlib.gunzipSync(tgz(t)); sai[0] ^= 1; assert.throws(() => docGoi(sai), /tar hỏng/);
  // So với mã nguồn. / Release against source.
  const n = soNguon({ tep: goi({ "src/a.js": "1", "b.js": "2", "thu/doc.js": "9" }) }, { tep: goi({ "a.js": "1", "b.js": "9", "m4/la.m4": "x" }) }); assert.deepEqual([n.khop, n.khac, n.them], [1, [{ ten: "b.js", loai: "js" }], [{ ten: "m4/la.m4", loai: "chu" }]]);
  // Báo cáo: đủ lời dặn, chữ lạ không lọt ra terminal. / The report keeps its caveats and escapes control characters.
  const bc = (a, b, tl) => baoCao(so(a, b), { tep: goi(a) }, { tep: goi(b) }, tl); assert.match(bc(NEN, NEN), /Không thấy gì lạ\. Không thấy không có nghĩa là an toàn/); assert.match(bc(NEN, { ...NEN, "lib/x.js": "1" }), /Chỉ có dấu hiệu nhẹ/); assert.ok(!bc(NEN, { ...NEN, "\x1b[31m.js": 'eval("\x1b[2J")' }).includes("\x1b")); assert.ok(!bc(NEN, { ...NEN, "package.json": { dependencies: { x: "^1\x1b[2J" } } }).includes("\x1b")); assert.match(bc(NEN, { ...NEN, "package.json": { name: "b" } }), /tên khác nhau/);
  assert.match(bc(NEN, { ...NEN, "index.js": "eval(x)" }, { npm: { "(cap)": { giuRieng: [100, 9] }, "ma-dong": { giuRieng: [7, 3] } } }), /Gói npm lành báo 7\/100 lần/); assert.match(bc(mf({}), mf({ permissions: ["tabs"] }), { tienIch: { "(cap)": { giuRieng: [50, 9] } } }), /Tiện ích lành báo 0\/50 lần/);
}
test("đọc đúng trên mẫu tự dựng / right answers on self-built samples", () => kiem(that));

// Nạp lại ba tệp với một chỗ bị sửa sai. / Reload the three files with one spot broken.
function nap(tep, tu, den) {
  const kho = {}; for (const f of [...TEP].reverse()) { let s = doc(f); if (f === tep) { assert.ok(s.includes(tu), `${tep}: ${tu}`); s = s.replace(tu, () => den); } const m = new Module(path.join(SOI, f)); m.filename = path.join(SOI, f); m.paths = []; const goc = Module.createRequire(m.filename); m.require = x => kho[x] || goc(x); new Function("module", "exports", "require", "__dirname", s.replace(/^#!.*/, "").replace("require.main === module", "false"))(m, m.exports, m.require, SOI); kho["./" + f] = m.exports; }
  return { ...kho["./soi-goi.js"], ...kho["./tach-js.js"] };
}
const HONG = [
  ["soi-goi.js", "ten0x: 10", "ten0x: 11"], ["soi-goi.js", "thoat: 40", "thoat: 41"], ["soi-goi.js", "vungTrang: 200", "vungTrang: 202"], ["soi-goi.js", "phinhByte: 100000", "phinhByte: 1000000"], ["soi-goi.js", '"tep-la", "phu-thuoc"', '"phu-thuoc"'],
  ["soi-goi.js", "> (demCu[k]?.get(x) || 0)", "> 0"], ["soi-goi.js", "x && !maCu.has(x)", "x"], ["soi-goi.js", 'if (x.includes(h)) la.delete(h)', ""], ["soi-goi.js", "(?<![\\w$.])eval", "eval"], ["soi-goi.js", "m !== c)", "!c)"], ["soi-goi.js", "?? ngam(B, q)", ""], ["soi-goi.js", ' + ".js" === t', ' + ".jsx" === t && 0'],
  ["soi-goi.js", "if (rieng(v) && !rieng(c))", "if (0)"], ["soi-goi.js", 'Object.assign(Object.create(null), x) : Object.create(null)', "x : {}"], ["soi-goi.js", "|^onStartupFinished$", ""], ["soi-goi.js", "...M(x.host_permissions), ", ""], ["soi-goi.js", '"chèn mã vào " + z', '""'], ["soi-goi.js", "(m[1] || m[2])", "(m[1] || 'x')"], ["soi-goi.js", "BO_QUA.test(h)", "0"],
  ["soi-goi.js", 'if (LA_JS.test(ten)) return "js"; if (LA_LENH', 'if (nhiPhan(d)) return "khac"; if (LA_JS.test(ten)) return "js"; if (LA_LENH'], ["soi-goi.js", ': "lenh"; return "chu"', ': "lenh"; return "khac"'], ["soi-goi.js", "la && duoi && d.length && !duoi", "la && duoi && d.length && duoi"], ["soi-goi.js", "goc.has(tenGoc(t))", "0"], ["soi-goi.js", "nguon.tep.has(t) ? nguon.tep.get(t).equals(d) : co", "co"], ["soi-goi.js", "|[\\u202a-\\u202e\\u2066-\\u2069]", ""], ["soi-goi.js", "[^\\\\s/*]", "."],
  ["soi-goi.js", "sach(d.them, 160)", "d.them"], ["soi-goi.js", "!cu.la.some(y => y[0] === k)", "0"], ["soi-goi.js", '? "tienIch" : "npm"', '? "npm" : "npm"'], ["soi-goi.js", "goi-an\": /\\b(?:globalThis", "goi-an\": /\\b(?:globalThiz"], ["soi-goi.js", "\\bin process\\.env\\b|[=(,]\\s*process", "[=]\\s*process"], ["soi-goi.js", "MANG.test(s));", "0);"],
  ["doc-goi.js", "? 16 +", "? 12 +"], ["doc-goi.js", "!== tong", "=== -1"], ["doc-goi.js", 'if (kieu === "L")', "if (0)"], ["doc-goi.js", 'if (kieu === "x")', "if (0)"], ["doc-goi.js", "100); dai = null;", "100);"], ["doc-goi.js", 'tep.has("extension/package.json") ? "extension/" : ', ""], ["doc-goi.js", 'if (tep.has(ten)) la', "if (0) la"], ["doc-goi.js", 'if (kieu === "1" || kieu === "2")', "if (0)"], ["doc-goi.js", "Math.ceil(co / 512)", "Math.floor(co / 512)"],
  ["tach-js.js", 'if (loai === "c") { o.push(" "); continue; }', ""], ["tach-js.js", "t = boThoat(", "t = ("], ["tach-js.js", '[s, [...s].reverse().join("")]', "[s]"], ["tach-js.js", '"hex").toString', '"base64").toString'], ["tach-js.js", "if (c === 93) lop = false; else if (c === 47 && !lop)", "if (c === 47)"], ["tach-js.js", "return|", ""], ["tach-js.js", "{11,4000}", "{40,4000}"], ["tach-js.js", 'if (t[0] === "c") continue;', ""], ["tach-js.js", 'return trich(JSON.parse', "return (JSON.parse"], ["tach-js.js", "ngoac.push(0)", "0"], ["tach-js.js", '{ giau.push(t); return trich(t); }', "return m;"],
];
test("bản cố ý sai đều bị bắt / planted faults are all caught", () => {
  kiem(nap()); const lot = [], la = HONG.filter(([f, a]) => !doc(f).includes(a)); assert.deepEqual(la, []); for (const [f, a, b] of HONG) { const x = nap(f, a, b); try { kiem(x); lot.push(`${f}: ${a}`); } catch { } } assert.deepEqual(lot, []);
});

test("gói hỏng: chỉ báo lỗi thường / broken packages: ordinary errors only", () => {
  const t = goi(NEN); CHEN["cai-tai"][2](t); const mau = [tgz(t), zlib.gunzipSync(tgz(t)), zip([...t])], cu = that.docGoi(tgz(goi(NEN))); let h = 7; const ng = n => (h = Math.imul(h, 1103515245) + 12345 >>> 0) % n; let n = 0;
  for (const b of mau) for (let i = 0; i < 1000; i++) { let x = Buffer.from(b); if (i % 3) for (let k = 0; k <= ng(4); k++) x[ng(x.length)] = ng(256); else x = x.subarray(0, ng(x.length)); let g; try { g = that.docGoi(x); } catch (e) { assert.ok(!(e instanceof TypeError || e instanceof ReferenceError), e.stack); n++; continue; } that.baoCao(that.soSanh(cu, g), cu, g, null); }
  const s = 'a`${b}`/x/["c"]+"d"//\n/*'; for (let i = 0; i < 3000; i++) that.tachJs(Array.from({ length: 40 }, () => s[ng(s.length)]).join("")); assert.ok(n > 500);
});

test("gói cố ý phá: không treo / hostile packages: no hang", () => {
  const cu = that.docGoi(tgz(goi(NEN))), N = 3e5, luc = Date.now();
  for (const [k, s] of Object.entries({ "nháy": '"'.repeat(N), "mẫu lồng": "`${".repeat(N / 3), "chính quy hở": "=/[".repeat(N), "chính quy 1 dòng": "=/[ ".repeat(4 * N), "khoảng trắng": " ".repeat(4 * N) + "/", "chú thích": "/**/".repeat(N) + "/a/", "ngoặc": "[".repeat(N) + '"a"' + ',"a"'.repeat(N), "số": "[" + "1,".repeat(N), "cộng": '"a" + '.repeat(N), "dấu chéo": "\\".repeat(N), "môi trường": "process.env ".repeat(N / 4), "máy chủ": "https://" + "a.".repeat(N), "tên _0x": "_0x1234 ".repeat(N / 4), "tab": ("a" + "\t".repeat(199)).repeat(N / 200) })) {
    const m = Date.now(), r = that.soSanh(cu, { tep: goi({ ...NEN, "a.js": s }), la: [], hong: [] }); assert.ok(Date.now() - m < 15000, `${k}: ${Date.now() - m} ms`); if (k === "chính quy 1 dòng") assert.match(r.hong.join(), /chạy mãi/);
  }
  assert.throws(() => that.docGoi(zlib.gzipSync(Buffer.alloc(2 ** 30 + 1024))), /quá trần/); assert.throws(() => that.docGoi(tar([["pax", B(`5011 path=${"a".repeat(5000)}\n`), "x"], ["b", B("1")]])), /quá dài/); assert.ok(Date.now() - luc < 100000);
});

test("thư mục đã cài đọc được, không đi theo liên kết / installed folders, symlinks not followed", () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "soi-goi-")); try { fs.mkdirSync(path.join(d, "a/con"), { recursive: true }); fs.writeFileSync(path.join(d, "a/package.json"), "{}"); fs.writeFileSync(path.join(d, "a/con/x.js"), "1"); fs.writeFileSync(path.join(d, "kin.js"), "2"); fs.symlinkSync(path.join(d, "kin.js"), path.join(d, "a/lk.js")); const g = that.docGoi(path.join(d, "a")); assert.deepEqual([...g.tep.keys()].sort(), ["con/x.js", "package.json"]); assert.equal(g.la.length, 1); } finally { fs.rmSync(d, { recursive: true }); }
});

test("không chạy gói, không ra mạng, không ghi gì; mẫu tập nằm im / nothing is run, sent or written; samples are inert", () => {
  for (const f of TEP) { const m = that.tachJs(doc(f)).ma, r = [...m.matchAll(/\brequire\("([^"]+)"\)/g)].map(x => x[1]); for (const x of r) assert.ok(["fs", "path", "crypto", "zlib"].includes(x) || x.startsWith("."), x); assert.ok(!/\bfs\.(?:write|append|mkdir|rm|unlink|chmod)|\beval\(|new Function/.test(m.replace(/"(?:[^"\\]|\\.)*"/g, '""').replace(/\/(?:[^/\\\n]|\\.)+\/g/g, "")), f); }
  for (const [k, [, , chen]] of Object.entries(CHEN)) { const t = goi(NEN); chen(t); for (const [f, d] of t) if (/\.js$/.test(f)) { const s = d.toString().replace(NEN[f] || "", ""); if (s && !["doi-logic"].includes(k)) assert.match(s, /if \(false\) \{/, k); for (const h of s.match(/https?:\/\/[^/"'` \\$]+/g) || []) assert.ok(/\.invalid$|api\.github\.com$/.test(h), h); } }
});

test("tỉ lệ trong ti-le.json và README khớp danh sách đo / rates match the measured list", () => {
  const kq = DO.tomTat(DO.docKho(path.join(SOI, "kho-lanh.tsv"))); assert.deepEqual(JSON.parse(doc("ti-le.json")), kq); const rd = doc("README.md");
  for (const ma of Object.keys(that.DAU)) { const h = rd.split("\n").find(l => l.startsWith(`| \`${ma}\` |`)); assert.ok(h, ma); assert.deepEqual(h.split("|").slice(2, 5).map(x => x.trim()), [kq.npm[ma]?.hieuChinh[0] ?? 0, kq.npm[ma]?.giuRieng[0] ?? 0, (kq.tienIch[ma]?.hieuChinh[0] ?? 0) + (kq.tienIch[ma]?.giuRieng[0] ?? 0)].map(String), ma); }
});
