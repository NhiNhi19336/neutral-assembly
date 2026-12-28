// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Bài thử riêng cho gói ký hiệu gọn. Chạy: node --test goi-gon/goi-gon.test.js
// Tests for the compact-symbol pack only.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), path = require("path"), cp = require("child_process"), crypto = require("crypto");
const BM = require("../src/bang-ma.js");
const LEB = require("../src/leb.js");
const G = require("../src/goi.js");
const { assemble } = require("../src/ghep.js");
const { disassemble } = require("../src/tach.js");
const { join } = require("../src/noi.js");

const ROOT = path.join(__dirname, "..");
const read = f => fs.readFileSync(path.join(ROOT, f), "utf8");
const RAW = JSON.parse(read("goi-gon/gon.json"));
const P = G.loadPack(RAW);
const same = (a, b, msg) => assert.equal(Buffer.compare(Buffer.from(a), Buffer.from(b)), 0, msg);

// Khóa: tên đã khóa không đổi, không xóa, không tráo; mã mới của lõi thì chỉ nối thêm vào THEM_SAU, ví dụ { "@252:18": "từ" }.
// Lock: locked names never change, vanish or swap; new core codes are only appended to THEM_SAU.
const KHOA = "c307af9c6d6491e708f67e50685a941fbb6610ede91863561eb08426305fdede";
const THEM_SAU = {};
const vanTay = ma => crypto.createHash("sha256").update(Object.entries(ma).filter(([k]) => !(k in THEM_SAU)).map(([k, w]) => `${k} ${w}\n`).sort().join("")).digest("hex");

test("khóa: tên đã duyệt không đổi, chỉ được nối thêm", () => {
  assert.equal(vanTay(RAW.ma), KHOA, "tên đã khóa bị đổi, hoặc mã mới chưa ghi vào THEM_SAU / a locked name changed, or a new code is not in THEM_SAU");
  for (const [k, w] of Object.entries(THEM_SAU)) assert.equal(RAW.ma[k], w, k);
});
test("khóa: tráo hai từ, đổi một chữ hay xóa một ô đều làm vân tay khác đi", () => {
  const m = RAW.ma, { "@0:12": bo, ...thieu } = m;
  for (const hong of [{ ...m, "@106": m["@107"], "@107": m["@106"] }, { ...m, "@109": "n32./S" }, thieu]) assert.notEqual(vanTay(hong), vanTay(m));
});

test("đủ mọi ô, khớp đầu ra script, không ô nào trùng", () => {
  assert.deepEqual(Object.keys(RAW.ma), Object.keys(G.packSkeleton().ma));
  assert.equal(P.toCode.size, Object.keys(RAW.ma).length);
  for (const [f, ...a] of [["gon.json"], ["BANG.md", "bang"]])
    assert.equal(cp.execFileSync(process.execPath, [path.join(__dirname, "tao-goi.js"), ...a]).toString(), read("goi-gon/" + f), f);
  for (const [k, w] of Object.entries({ "@0:1": "f", "@32": "l.g", "@33": "l.s", "@65": "n32.c", "@106": "n32.+", "@107": "n32.-", "@108": "n32.*" })) assert.equal(RAW.ma[k], w, k);
});
// So với tên trong đặc tả, không dùng lại quy tắc của tao-goi.js / checked against the spec names, not the generator's rules
test("có dấu/không dấu, kiểu số và kiểu nguồn khớp tên đặc tả ở mọi lệnh", () => {
  const kieu = (chu, so) => (chu === "i" ? "n" : "f") + so;
  for (const o of BM.OPS) {
    const w = RAW.ma[o.at], msg = `${o.at} ${o.ref} ${w}`;
    assert.equal((w.match(/[^a-z.]([su])$/) || [])[1], (o.ref.match(/_([su])(_zero)?$/) || [])[1], msg);
    const t = o.ref.match(/^([if])(\d+(?:x\d+)?)\./), src = o.ref.match(/_([if])(\d+(?:x\d+)?)(_|$)/);
    assert.equal((w.match(/^([nf]\d+(?:x\d+)?|v)\./) || [])[1], t ? kieu(t[1], t[2]) : o.ref.startsWith("v128.") ? "v" : undefined, msg);
    if (src) assert.ok(w.includes("." + kieu(src[1], src[2])), msg);
  }
});
test("không lẫn với dạng số: từ nào cũng mở đầu bằng chữ cái a-z, không đọc được thành số, viết dính số không thành từ khác", () => {
  for (const w of P.toCode.keys()) {
    assert.match(w, /^[a-z][\x21-\x7e]*$/);
    assert.ok(!/@|\.[+-]?\d+$/.test(w) && Number.isNaN(Number(w)), w);
  }
});
test("viết sai thì báo lỗi, đúng số dòng, không lặng lẽ ra lệnh khác", () => {
  const ghep = (dong, goi = P) => () => assemble(goi ? G.toNeutral(`f a 2\nl.g 0\n${dong}\nend`, goi) : `@0:1 a 2\n@32 0\n${dong}\n@11`);
  for (const d of ["@l.x 0", "@", "@-", "@@l.g 0", "@6", "@1:1", "@2:1", "@l.g 0 @l.g 1", "l.x 0", "n32./", "n32.<", "N32.+", "32 0", "l.g 0 l.g 1", "n32.c 5 n32.+", "drop drop", "l.g $a", "l.g @32", "+"]) assert.throws(ghep(d), /Dòng 3\b/, d);
  for (const w of P.toCode.keys()) for (const d of [w, "@" + w]) assert.throws(ghep(d, null), /Dòng 3\b/, d);      // quên --goi / forgot --goi
});
test("có @ ở đầu hay không đều là một lệnh; @ rồi chữ số luôn là mã", () => {
  for (const [w, k] of P.toCode) for (const d of [w, "@" + w, k]) assert.equal(G.toNeutral(`  ${d}.1 2  # @x`, P), `  ${k}.1 2  # @x`);
  const vi = G.loadPack(read("goi/vi-mau.json"));
  assert.equal(G.toNeutral("@hàm a 2".normalize("NFD"), vi), "@0:1 a 2");
  assert.equal(G.fromNeutral("@32 0", vi), "lấy 0");      // gói khác in ra như cũ / other packs print as before
});

// ---- Từng ô một / every cell ----
const ARG = { bt: "127", lbl: "0", brt: "0 0", fn: "0", ci: "127 : 127", loc: "0", glb: "0", mem: "0 3", i32: "-5", i64: "-5", f32: "2.5", f64: "2.5",
  rt: "111", vt: "126", tbl: "0", tt: "0 0", dat: "0", dz: "0", elm: "0", et: "0 0", ln: "1", ml: "0 3 1",
  v16: "0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 255", shf: "0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 31" };
test("từng lệnh: viết bằng từ gọn ghép ra đúng byte lệnh và cả mô-đun giống dạng số", () => {
  const head = ["@0:5 1", "@0:4 1", "@0:6 127 1 0 g", "@0:1 a", "@11", "@0:9 0 a", "@0:11:1 \"ab\"", "@0:1 b 127 : 127"];
  for (const o of BM.OPS) {
    const line = o.at + (o.imm && ARG[o.imm] ? " " + ARG[o.imm] : "");
    assert.ok(!o.imm || ARG[o.imm] || o.imm === "z" || o.imm === "zz", `thiếu toán hạng mẫu cho ${o.at} (${o.imm})`);
    const body = o.imm === "bt" ? [line, "@11"] : o.ref === "else" ? ["@4 64", line, "@11"] : o.ref === "end" ? ["@2 64", line] : [line];
    const neutral = [...head, ...body, "@11"].join("\n"), gon = G.fromNeutral(neutral, P);
    assert.doesNotMatch(gon, /@\d/);
    assert.equal(G.toNeutral(gon, P), neutral);
    const r = assemble(G.toNeutral(gon, P)), at = head.length + body.indexOf(line) + 1;
    same(r.bytes, assemble(neutral).bytes, o.at);
    const want = o.sub === undefined ? [o.code] : [o.code, ...LEB.uleb(o.sub)];
    assert.deepEqual([...r.listing.find(l => l.line === at).bytes].slice(0, want.length), want, `${o.at} ${RAW.ma[o.at]}`);
  }
});
test("từng khai báo: đổi qua đổi về không mất chữ nào", () => {
  for (const k of G.DIRECTIVE_KEYS) {
    assert.equal(G.fromNeutral(k + " 1 2", P), "@" + RAW.ma[k] + " 1 2");
    assert.equal(G.toNeutral(RAW.ma[k] + " 1 2", P), k + " 1 2");
  }
});

// ---- Mọi tệp .lenh thật trong repo (trừ chip/: đó là hợp ngữ CPU, bảng mã khác) / every real .lenh file except chip/ ----
const NEED = { "lib/str.lenh": ["lib/mem.lenh"], "lib/audio.lenh": ["lib/vec.lenh", "lib/math.lenh"], "lib/io.lenh": ["lib/mem.lenh", "lib/str.lenh", "lib/alloc.lenh"],
  "hien-thi/life-khung.lenh": ["hien-thi/life-loi.lenh"], "hien-thi/life-tty.lenh": ["hien-thi/life-loi.lenh"],
  "tay-robot/ban-tay.lenh": ["tay-robot/tay.lenh"], "tay-robot/dieu-phoi.lenh": ["tay-robot/tay.lenh", "tay-robot/ban-tay.lenh"] };
const STUB = { "lib/io.lenh": "@0:5 1\n@0:7 2 0 memory\n" };
const list = d => fs.readdirSync(path.join(ROOT, d), { withFileTypes: true }).flatMap(e => {
  const f = d ? `${d}/${e.name}` : e.name;
  return e.isDirectory() ? (/^(\.git|node_modules|chip)$/.test(f) ? [] : list(f)) : f.endsWith(".lenh") ? [f] : [];
});
// Giới hạn có sẵn của lõi: giá trị đầu viết bằng lệnh dính (@208.111…) chỉ hiện được ở dạng số, nên dòng đó để nguyên.
// Existing core limit: initial values written as glued opcodes only exist in number form, so those lines stay as they are.
const KEEP = /^\s*@0:(6|9:[4-7]) .*@(208|210|253:12)\./;
test("mọi bài mẫu, thư viện và bài thử .lenh: đổi sang gọn, đổi về, ghép ra đúng từng byte", t => {
  const files = list("").sort(); let bytes = 0, kept = 0;
  for (const d of ["vi-du/", "lib/", "luong-tu/", "giai-ma/", "hien-thi/", "verilog/", "tests/"]) assert.ok(files.some(f => f.startsWith(d)), d);
  for (const f of files) {
    const src = NEED[f] ? join({ name: f, text: (STUB[f] || "") + read(f) }, NEED[f].map(n => ({ name: n, text: read(n) }))).text : read(f);
    const want = assemble(src).bytes, neutral = disassemble(want);
    const gon = neutral.split("\n").map(l => KEEP.test(l) ? (kept++, l) : G.fromNeutral(l, P)).join("\n");
    for (const l of gon.split("\n")) assert.ok(!/^\s*@\d/.test(l) || KEEP.test(l), `${f}: ${l}`);
    same(assemble(G.toNeutral(gon, P)).bytes, want, f);
    bytes += want.length;
  }
  t.diagnostic(`${files.length} tệp, ${bytes} byte khớp; ${kept} dòng giữ dạng số`);
});
test("bài cộng viết tay bằng ký hiệu gọn ra đúng 44 byte và chạy 2 + 3 = 5", () => {
  const b = assemble(G.toNeutral("@f cộng 2\n@l.g 0\n@l.g 1\n@n32.+\n@end\n", P)).bytes;
  assert.equal(b.length, 44);
  same(b, assemble(read("vi-du/cong.lenh")).bytes);
  assert.equal(new WebAssembly.Instance(new WebAssembly.Module(b)).exports["cộng"](2, 3), 5);
});
