// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Bài thử soi-tep/: đúng lệnh đúng vị trí byte (so với src/tach.js và WABT), mẫu tự viết, tệp hỏng, tệp phá, bản cố ý sai phải bị bắt.
// Tests for soi-tep/: right instruction at the right byte (against src/tach.js and WABT), hand-written samples, broken and
// hostile files, and planted faults that must be caught. Tệp lạ không bao giờ được chạy. / The inspected file is never run.
"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const fs = require("fs"), os = require("os"), path = require("path"), cp = require("child_process"), Module = require("module");
const { assemble } = require("../src/ghep.js"), { disassemble } = require("../src/tach.js"), LEB = require("../src/leb.js");
const ROOT = path.join(__dirname, ".."), SOI = path.join(ROOT, "soi-tep"), read = f => fs.readFileSync(path.join(ROOT, f), "utf8");
const that = { ...require("../soi-tep/doc.js"), ...require("../soi-tep/soi.js") };
const ghep = s => Buffer.from(assemble(s).bytes), u = n => LEB.uleb(n);
const DAU_TEP = [0, 0x61, 0x73, 0x6D, 1, 0, 0, 0], phan = (id, d) => [id, ...u(d.length), ...d], tep = (...p) => Buffer.from([...DAU_TEP, ...p.flat()]);
// Một hàm không tham số với thân cho trước. / One parameterless function with the given body bytes.
const motHam = than => tep(phan(1, [1, 0x60, 0, 0]), phan(3, [1, 0]), phan(10, [1, ...u(than.length + 1), 0, ...than]));

const MAU = ["vi-du", "giai-ma", "luong-tu", "hien-thi", "soi-tep/mau"].flatMap(d => fs.readdirSync(path.join(ROOT, d)).filter(f => f.endsWith(".lenh")).map(f => d + "/" + f))
  .flatMap(f => { try { return [[f, ghep(read(f))]]; } catch { return []; } });   // tệp cần --lib thì bỏ / skip those needing --lib
const GIA_VO = MAU.find(([f]) => f.endsWith("gia-vo.lenh"))[1];
const lap = (n, s) => Array(n).fill(s).join("\n");
const BAM = ghep(`@0:1 bam 127 : 127\n${lap(40, "@32 0 @32 0 @65 13 @116 @115 @34 0 @65 17 @118 @33 0")}\n@32 0\n@11`);
const CONG = ghep(`@0:1 cong 127 : 127\n${lap(200, "@32 0 @32 0 @106 @65 3 @108 @33 0")}\n@32 0\n@11`);

const DICH_IT = ghep(`@0:1 it 127 : 127\n${lap(120, "@32 0 @65 3 @116 @33 0")}\n${lap(300, "@32 0 @65 3 @106 @33 0")}\n@32 0\n@11`);

const DAO_GIA = MAU.find(([f]) => f.endsWith("may-dao-gia.lenh"))[1], nhay = (cat, ghi, tron) => ghep(`@0:5 33\n@0:1 f 127 : 127\n@0:2 127 127 127\n@3 64\n${lap(2, `@32 0 ${cat} @34 1 @40 2 0 @34 2 ${tron} @33 0 ${ghi}`)}\n@32 0 @13 0\n@11\n@32 0\n@11`), TR = "@65 -1640531527 @108 @32 0 @115 @65 13 @119", M1 = "@65 1048560 @113", GH = "@32 1 @32 0 @54 2 0";
const HAO_HAO = {
  "bảng nhỏ 32 KiB": nhay("@65 32764 @113", GH, TR), "chỉ đọc, không ghi": nhay(M1, "", TR), "cộng thêm thứ mới đọc, chưa trộn": nhay(M1 + " @32 2 @106", GH, "@26 @32 3 @65 -1640531527 @108 @65 13 @119 @32 2 @33 3"), "ghi vào một chỗ cố định": nhay(M1, "@65 64 @32 0 @54 2 0", TR),
  "đi theo con trỏ, không trộn": nhay(M1, GH, "@65 4 @106 @32 3 @65 13 @119 @65 77 @115 @65 3 @108 @33 3"), "không dùng thứ vừa đọc": nhay(M1, GH, "@26 @32 0 @65 13 @119 @65 77 @115 @65 -1640531527 @108"),
};

// Kiểm lõi, dùng lại cho bản đúng và bản hỏng. / Core checks, reused on the real and the broken versions.
function kiem({ doc, soi, sach, xem }) {
  for (const [f, b] of MAU) {
    const l = []; let truoc = 0;
    const r = doc(b, { lenh(o, at) { assert.ok(at > truoc, f); truoc = at; assert.equal(b[at], o.code, `${f} byte ${at}`); l.push(o.at); } });
    const t = disassemble(b, { comments: false }).split("\n").map(x => x.trim().split(" ")[0]).filter(x => x.startsWith("@") && !x.startsWith("@0:"));
    assert.deepEqual(l, t, f); assert.equal(r.soHong, 0, f); assert.equal(r.docTron, r.than, f);
  }
  const g = soi(GIA_VO), co = r => [...new Set(r.dau.map(x => x.ma))];
  assert.deepEqual(co(g), ["chay-js", "mat-na-2mb", "xor-tai-cho", "chuoi-dao", "web-giau"]);
  for (const x of soi(DAO_GIA).dau) assert.equal(DAO_GIA[x.at], +x.lenh.slice(1));
  for (const x of g.dau) if (/^@\d+$/.test(x.lenh)) assert.equal(GIA_VO[x.at], +x.lenh.slice(1), x.ma);
  assert.equal(GIA_VO.toString("latin1", g.dau.find(x => x.ma === "chuoi-dao").at).startsWith("stratum+tcp"), true);
  assert.deepEqual(g.nhap.map(x => [x.nhom, x.chac]), [["chạy JavaScript", false], ["mở, sửa, xóa tệp trong thư mục được cấp", true]]);
  assert.equal(g.khoiDong.i, 2);
  // Biến 1 không phải biến 12; mẩu web chép thêm vào đoạn nhỏ phía trước không che được đoạn lớn. / Local 1 is not local 12; a small decoy segment hides nothing.
  assert.deepEqual(co(soi(ghep(`@0:5 1\n@0:1 f\n@0:2 ${Array(13).fill(127).join(" ")}\n@3 64\n@32 12 @32 1 @65 1 @106 @33 1 @32 12 @45 0 0 @65 5 @115 @58 0 0\n@11\n@11`))), ["xor-tai-cho"]);
  const moi = "<script>", che = tep(phan(5, [1, 0, 1]), phan(11, [2, 0, 0x41, 0, 0x0B, 8, ...Buffer.from(moi), 0, 0x41, 0, 0x0B, ...u(90), ...Buffer.from((moi + "var a = 1;</script>").padEnd(90))])), wg = soi(che).dau;
  assert.deepEqual(wg.map(x => [x.ma, che.toString("latin1", x.at, x.at + 8), x.ref]), [["web-giau", moi, "đoạn dữ liệu 1"]]);
  // Sáu cách giấu của máy đào giả đều phải ra; việc trông hao hao thì không. / All six hidden pretend miners fire; look-alikes do not.
  const md = soi(DAO_GIA); assert.deepEqual(co(md), ["vong-nhay"]); assert.deepEqual(md.dau.map(x => [x.ham, x.them.split(",")[0]]), [[0, "vùng khoảng 1 024 KiB"], [1, "vùng khoảng 2 048 KiB"], [2, "vùng khoảng 977 KiB"], [3, "không rõ cỡ vùng"], [5, "vùng khoảng 1 024 KiB"], [6, "vùng khoảng 1 024 KiB"]]);
  for (const [ten, b] of Object.entries(HAO_HAO)) assert.deepEqual(co(soi(b)), [], ten);
  // Mã thật trộn thưa hơn mẫu: vùng chia ô đều thì vẫn ra, cỡ lẻ thì cần dày hơn. / Real miners mix less densely: even cells still fire, odd sizes need more.
  const thua = c => co(soi(nhay(c, GH, `${lap(6, "@32 3 @65 1 @106 @33 3")} ${TR}`))).join(); assert.deepEqual([thua(M1), thua("@65 999999 @112")], ["vong-nhay", ""]);
  assert.deepEqual(co(soi(BAM)), ["tron-bit"]); assert.deepEqual(co(soi(CONG)), []); assert.deepEqual(co(soi(DICH_IT)), []);
  const so = []; doc(ghep("@0:1 f\n@65 -5 @26 @65 -2147483648 @26 @66 -9223372036854775808 @26 @66 300 @26\n@11"), { lenh(o, at, m) { if (m.a !== undefined) so.push(m.a); } });
  assert.deepEqual(so, [-5, -2147483648, -(2n ** 63n), 300]);
  // Ghi sang chỗ khác, hay không có vòng lặp, hay vòng quá dài, thì không phải giải mã tại chỗ. / Another address, no loop or a long loop: not reported.
  const xor = (ghi, vong, dem = 0) => ghep(`@0:5 1\n@0:1 f 127\n${vong ? "@3 64" : ""}\n@32 0 @32 0 @45 0 0 @65 5 @115 @58 0 ${ghi}\n${lap(dem, "@1")}\n${vong ? "@11" : ""}\n@11`);
  assert.deepEqual([xor(0, 1), xor(1, 1), xor(0, 0), xor(0, 1, 40)].map(b => co(soi(b)).length), [1, 0, 0, 0]);
  // Hai khối ngẫu nhiên 60 KiB và 64 KiB; phần tùy biến lạ. / Random blocks below and at the limit; an unknown custom section.
  let h = 1; const nhieu = n => Array.from({ length: n }, () => (h = Math.imul(h ^ h >>> 15, 0x2C1B3C6D) + 0x9E3779B9 | 0) >>> 24);
  const khoi = n => tep(phan(5, [1, 0, 2]), phan(11, [1, 0, 0x41, 0, 0x0B, ...u(n), ...nhieu(n)]));
  assert.deepEqual([61440, 65536].map(n => co(soi(khoi(n))).join()), ["", "khoi-mo"]);
  assert.deepEqual(co(soi(tep(phan(0, [2, 0x71, 0x71, 1]), phan(0, [4, ...Buffer.from("name")])))).concat(soi(tep(phan(0, [4, ...Buffer.from("name")]))).dau.length), ["phan-la", 0]);
  // Tệp chỉ để chở một đoạn trang thì một mẩu là đủ; mẩu lẻ trong tệp lớn thì không. / A file that only carries a page needs one snippet.
  const trang = (dem) => tep(phan(5, [1, 0, 1]), phan(11, [2, 0, 0x41, 0, 0x0B, ...u(60), ...Buffer.from("<script>var a = 1;</script>".padEnd(60)), 0, 0x41, 0, 0x0B, ...u(dem), ...Array(dem).fill(65)]));
  assert.deepEqual([10, 200].map(n => co(soi(trang(n))).join()), ["web-giau", ""]);
  assert.ok(soi(motHam([0x0B, 0x01])).soHong);
  // SHA-256 qua hằng số, cả khi trình dịch gộp hai hằng vào một i64. / SHA-256 by constants, merged into i64 or not.
  assert.deepEqual(soi(ghep(`@0:1 f\n@65 1116352408 @26 @65 1899447441 @26 @66 ${BigInt.asIntN(64, 0xe9b5dba5b5c0fbcfn)} @26\n@11`)).quen.map(x => x.ten), ["SHA-256"]);
  // Lệnh sau 2.0 chỉ bước qua, lệnh phía sau vẫn đúng chỗ. / Post-2.0 instructions are stepped over, later offsets stay right.
  const a = soi(motHam([0x41, 0, 0xFE, 0x10, 2, 0, 0x1A, 0x06, 0x40, 0x19, 0x0B, 0x0B])); assert.deepEqual([a.soHong, a.soLenh, a.sau2, a.docTron], [0, 7, 3, 1]);
  // Hàm hỏng không che hàm sau. / A broken function does not hide the next one.
  const hai = soi(tep(phan(1, [1, 0x60, 0, 0]), phan(3, [2, 0, 0]), phan(10, [2, 3, 0, 0xFF, 0x0B, 2, 0, 0x0B]))); assert.deepEqual([hai.docTron, hai.than, hai.hong.map(x => x.at)], [1, 2, [hai.phan[2].tu + 3]]);
  // Mọi chỗ cắt cụt đều phải bị báo. / Every truncation must be reported.
  const bien = new Set(doc(GIA_VO).phan.map(p => p.at));   // cắt đúng ranh giới phần thì có thể còn hợp lệ / a cut at a section boundary may still be valid
  for (let i = 0; i < GIA_VO.length; i++) if (!bien.has(i)) assert.ok(doc(GIA_VO.subarray(0, i)).soHong, `cắt ở ${i}`);
  assert.equal(sach("a\x1b[2J\u202Eb"), "a\\u{1b}[2J\\u{202e}b");
  assert.match(xem(GIA_VO, 162), /^hàm 2\n +\d+ +@3 64 /);
  assert.match(xem(GIA_VO, g.dau.find(x => x.ma === "xor-tai-cho").at), /^> +\d+ +@115 {2}# i32\.xor$/m);
}

test("đúng lệnh, đúng byte, đúng dấu hiệu trên mẫu tự viết / right instruction, byte and finding on hand-written samples", t => {
  kiem(that); t.diagnostic(`${MAU.length} chương trình / programs`);
});

test("bản cố ý sai đều bị bắt / planted faults are all caught", () => {
  const LOI = [
    ["doc.js", "(c & 127) * k", "(c & 63) * k"], ["doc.js", "c & 64 ? v - 2 ** (7 * n) : v", "v"], ["doc.js", 'const at = m.p, o = lenh(m), k', 'const o = lenh(m), at = m.p, k'],
    ["doc.js", "if (n > m.het - m.p) hong", "if (false) hong"], ["doc.js", "m.p = e; m.het = h; } },\n    11", "m.het = h; } },\n    11"], ["doc.js", "k === 3 ? \"z\" : \"mem\"", "\"z\""],
    ["doc.js", "0x19: null", "0x19: \"lbl\""], ["doc.js", "if (m.p !== m.het) m.hong", "if (false) m.hong"], ["doc.js", "x.i = r.soNhapHam++", "x.i = r.soNhapHam"],
    ["soi.js", 'concat("v128.xor"', 'map(x => x + "?").concat("v128.xor"'], ["soi.js", "F.tron / F.that >=", "0 <="], ["soi.js", "tiLeTron: 0.3", "tiLeTron: 0.9"],
    ["soi.js", "`^[${a}@${m.a2}]`", "v.replace(/@.*/, \"@\" + (m.a2 - 1) + \"]\")"], ["soi.js", "F.n - v.tu <= NGUONG.vongXor", "true"], ["soi.js", "web.length >= 2", "web.length >= 3"], ["soi.js", "v.length * 2 > b.length", "true"], ["soi.js", "|| web.some(w => w.tron)", ""],
    ["soi.js", "at: d.tu + i, them", "at: i, them"], ["soi.js", "khoiMo: 65536", "khoiMo: 61440"], ["soi.js", "!PHAN_QUEN.test", "PHAN_QUEN.test"], ["soi.js", "<< 32n | ", "<< 31n | "],
    ["soi.js", "Object.hasOwn(WASI.FUNCS, x.ten)", "false"], ["soi.js", "[^\\p{L}\\p{N}\\p{P}\\p{S} ]", "[\\x00]"], ["soi.js", "mat >= NGUONG.matNa", "mat > NGUONG.matNa"],
    ["vong-nhay.js", "r >= TRAN.nho", "r >= 1000"], ["vong-nhay.js", "oDeu(v.co)", "true"], ["vong-nhay.js", "|| oDeu(v.co)", ""], ["vong-nhay.js", "v.size >= 2", "v.size >= 3"], ["vong-nhay.js", "?? 0) >= 2", "?? 0) >= 0"], ["vong-nhay.js", "a.d > 0 && a.x && rong", "a.d > 0 && rong"], ["vong-nhay.js", "LUOT = 4", "LUOT = 1"],
    ["vong-nhay.js", "(h ? h.c >= 0 ? v.max : giu : -1)", "(h ? v.max : 0)"], ["vong-nhay.js", 'phep === "rem_u" ? Math.min(c.max, b.c - 1)', "false ? 0"], ["vong-nhay.js", "nho.get(`${p.s}+${a2}`) ||", ""], ["vong-nhay.js", "F.c.tron += d.tron;", ""], ["soi.js", "if (!(c >= 48 && c <= 57)) return true", "return true"], ["soi.js", "|| tron && !cu.tron", ""], ["vong-nhay.js", "g = V(g.d, true)", "g = V(0, true)"],
  ];
  const nap = (ten, ma) => { const m = new Module(path.join(SOI, ten)); m.filename = path.join(SOI, ten); m.paths = []; m._compile(ma, m.filename); return m.exports; };
  const goc = Object.fromEntries(["doc.js", "vong-nhay.js", "soi.js"].map(f => [f, fs.readFileSync(path.join(SOI, f), "utf8")])), khoa = require.resolve("../soi-tep/doc.js"), cu = require.cache[khoa], khoaV = require.resolve("../soi-tep/vong-nhay.js"), cuV = require.cache[khoaV];
  const lot = []; kiem(that);                              // bản đúng phải qua trước / the real version must pass first
  for (const [f, tu, den] of LOI) {
    assert.ok(goc[f].includes(tu), `không còn đoạn để làm sai / nothing to break: ${tu}`);
    const ma = { ...goc, [f]: goc[f].replace(tu, () => den) };
    try { const d = nap("doc.js", ma["doc.js"]); require.cache[khoa] = { ...cu, exports: d }; require.cache[khoaV] = { ...cuV, exports: nap("vong-nhay.js", ma["vong-nhay.js"]) }; kiem({ ...d, ...nap("soi.js", ma["soi.js"]) }); lot.push(tu); } catch (e) { if (e instanceof SyntaxError) throw e; } finally { require.cache[khoa] = cu; require.cache[khoaV] = cuV; }
  }
  assert.deepEqual(lot, [], "lỗi cố ý lọt qua / faults not caught");
});

test("tệp hỏng, tệp phá: không ném lỗi, không treo / broken and hostile files: no throw, no hang", t => {
  const soi = (b, ten) => { const s = process.hrtime.bigint(), r = that.baoCao(b, "x", null).r, ms = Number(process.hrtime.bigint() - s) / 1e6; assert.ok(ms < 5000, `${ten}: ${ms} ms`); return r; };
  let n = 0, h = 7; const nn = k => (h = Math.imul(h ^ h >>> 15, 0x2C1B3C6D) + 0x9E3779B9 | 0, (h >>> 8) % k);
  for (let i = 8; i < GIA_VO.length; i++) for (const v of [0, 0x7F, 0x80, 0xFF, 0xFC, 0xFE, GIA_VO[i] ^ 1]) { const b = Buffer.from(GIA_VO); b[i] = v; soi(b, `đổi byte ${i}`); n++; }
  for (let k = 0; k < 3000; k++) { const b = Buffer.from(MAU[nn(MAU.length)][1]); for (let j = 1 + nn(8); j--;) b[8 + nn(b.length - 8)] = nn(256); soi(b, "đổi ngẫu nhiên"); n++; }
  for (let k = 0; k < 500; k++) { soi(Buffer.from([...DAU_TEP, ...Array.from({ length: nn(200) }, () => nn(256))]), "rác"); n++; }
  const to = [0xFF, 0xFF, 0xFF, 0xFF, 0x0F], M = 1 << 20;
  const VIEC = [0x20, 0, 0x28, 2, 0, 0x41, 7, 0x71, 0x1A, 0x20, 0, 0x41, 1, 0x36, 2, 0], XOR = Array(2000).fill([0x20, 0, 0x41, 1, 0x73, 0x1A]).flat();   // đủ nạp, ghi, cắt để vòng được xét / enough for a loop to be examined
  const PHA = {
    "tệp rỗng": Buffer.alloc(0), "không phải wasm": Buffer.from("MZ khong phai wasm"), "component": Buffer.from([0, 0x61, 0x73, 0x6D, 0x0D, 0, 1, 0]),
    "LEB không dứt": Buffer.concat([tep(), Buffer.alloc(M, 0x80)]), "phần khai 4 GiB": tep([10, ...to]),
    ...Object.fromEntries([2, 3, 5, 7, 10, 11].map(id => [`phần ${id} khai 4 tỉ mục`, tep(phan(3, [0]), phan(id, to))])),
    "4 tỉ biến cục bộ": motHam([0x0B]).fill(0), "bảng nhảy 4 tỉ nhãn": motHam([0x0E, ...to, 0x0B]), "select 4 tỉ kiểu": motHam([0x1C, ...to, 0x0B]),
    "lồng 1 triệu khối": motHam(Buffer.concat([Buffer.alloc(2 * M).fill(Buffer.from([2, 0x40])), Buffer.alloc(M, 0x0B)]).toJSON().data),
    "1 triệu phần rỗng": Buffer.concat([tep(), Buffer.alloc(2 * M).fill(Buffer.from([1, 0]))]),
    "tên nhập 1 MB": tep(phan(2, [1, ...u(M), ...Buffer.alloc(M, 0x1B), 0, 0, 0])),
    "400 000 lệnh nạp nối nhau": motHam([0x20, 0, ...Array(4e5).fill([0x2D, 0, 0]).flat(), 0x1A, 0x0B]),
    "lồng 99 999 vòng": motHam([...Array(99999).fill([3, 0x40]).flat(), ...VIEC, ...Array(100000).fill(0x0B)]),
    "gọi hàm 1 000 tham số": tep(phan(1, [2, 0x60, 0, 0, 0x60, ...u(1000), ...Array(1000).fill(0x7F), 0]), phan(3, [2, 0, 1]), phan(10, [2, ...(t => [...u(t.length + 1), 0, ...t])(Array(12).fill([3, 0x40, ...VIEC, ...Array(9000).fill([0x10, 1]).flat(), ...XOR, 0x0B]).flat().concat(0x0B)), 2, 0, 0x0B])),
    "ghi 9 000 ô rồi gọi 9 000 lần": motHam([3, 0x40, ...VIEC, ...Array.from({ length: 4500 }, (_, i) => [0x20, 0, 0x41, 1, 0x36, 2, ...u(i * 4)]).flat(), ...Array(4500).fill([0x20, 0, 0x10, 0]).flat(), ...XOR, 0x0B, 0x0B]),
    "chuỗi giống nhau dài": tep(phan(11, [1, 1, ...u(M), ...Buffer.alloc(M, 0x65)])),
  };
  for (const [ten, b] of Object.entries(PHA)) { const r = soi(b, ten); n++; if (!/^(tên nhập|chuỗi|400|lồng 99|gọi|ghi)/.test(ten)) assert.ok(r.soHong, `${ten}: phải báo hỏng / must be reported`); }
  t.diagnostic(`${n} tệp hỏng / broken files`);
});

test("không chạy tệp, không ra mạng, chỉ nhận tệp thường / never runs the file, no network, regular files only", () => {
  for (const f of ["doc.js", "vong-nhay.js", "soi.js"]) assert.doesNotMatch(fs.readFileSync(path.join(SOI, f), "utf8"), /WebAssembly\.\w|\beval\s*\(\s*[^)"]|new Function|child_process|https?["']|["'](net|dns|vm|tls|dgram|worker_threads)["']|writeFile/);
  const cu = globalThis.WebAssembly; try { globalThis.WebAssembly = new Proxy({}, { get() { throw new Error("đụng tới WebAssembly"); } }); that.baoCao(GIA_VO, "x", null); } finally { globalThis.WebAssembly = cu; }
  assert.throws(() => that.nap(os.tmpdir()), /tệp thường/);
  if (fs.existsSync("/dev/zero")) assert.throws(() => that.nap("/dev/zero"), /tệp thường/);
});

test("tỉ lệ trong ti-le.json và README khớp danh sách đo / rates match the measured list", () => {
  const D = require("../soi-tep/do.js"), kq = D.tomTat(D.docKho(path.join(SOI, "kho-lanh.tsv"))), rm = read("soi-tep/README.md");
  assert.deepEqual(JSON.parse(read("soi-tep/ti-le.json")), kq);
  for (const m of Object.keys(that.DAU)) assert.ok(rm.includes(`| \`${m}\` | ${kq[m].hieuChinh.join("/")} | ${kq[m].giuRieng.join("/")} |`), m);
});

// WABT viết độc lập, có in vị trí byte từng lệnh. Không có thì bỏ qua. / WABT is independent and prints byte offsets. Skipped if missing.
test("vị trí byte khớp wasm-objdump của WABT / byte offsets match WABT's wasm-objdump", t => {
  if (cp.spawnSync("wasm-objdump", ["--version"]).status !== 0) return t.skip("chưa cài WABT / WABT not installed");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "soi-tep-")); let n = 0;
  try { for (const [f, b] of MAU) {
    const w = path.join(dir, "a.wasm"); fs.writeFileSync(w, b);
    const ho = cp.spawnSync("wasm-objdump", ["-d", w], { encoding: "utf8", maxBuffer: 1 << 28 }).stdout.split("\n").map(l => l.match(/^ ([0-9a-f]+): (?:[0-9a-f]{2} )+ *\| *(\S.*)?$/)).filter(m => m && m[2] && !m[2].startsWith("local[")).map(m => parseInt(m[1], 16));
    const ta = []; that.doc(b, { lenh(o, at) { ta.push(at); } }); assert.deepEqual(ta, ho, f); n += ta.length;
  } } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  t.diagnostic(`${n} lệnh / instructions`);
});
