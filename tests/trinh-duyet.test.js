// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Trang demo/atx-demo.html trong trình duyệt thật: chọn từng bài mẫu, bấm Chạy, so byte và kết quả với Node; rồi ghép và chạy ngay trong trang các
// mô-đun thử lớn (số nguyên, số thực, SIMD, bộ nhớ, bảng, rẽ nhánh). Cần ATX_TRINH_DUYET=chrome|edge|firefox|safari, thiếu thì báo bỏ qua.
// demo/atx-demo.html in a real browser: pick every sample, press Run, compare bytes and results with Node; then assemble and run the large
// test modules inside the page. Set ATX_TRINH_DUYET; without it everything is reported as skipped.
"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), cp = require("child_process"), fs = require("fs"), path = require("path");
const { assemble } = require("../src/ghep.js"), { mo } = require("../tools/trinh-duyet.js"), K = require("../tools/kiem-x64.js"), B = require("./x64/bai-thu.js"), SD = require("./simd-du.js");
const ROOT = path.join(__dirname, ".."), TEN = process.env.ATX_TRINH_DUYET;
const hex = b => Buffer.from(b).toString("hex");

// Chạy trong trang (và trong Node để lấy mẫu so): ghép, rồi gọi từng hàm. Bẫy thì mở bản mới. Số trả về ở dạng bit.
// Runs in the page, and in Node for the reference: assemble, then call. A trap starts a fresh instance. Results are bits.
function chayBai({ src, calls, funcs }, assemble) {
  const { bytes } = assemble(src), u64 = v => BigInt.asUintN(64, BigInt(v)), H = new Map(), N = new Map();
  const obj = k => { if (!H.has(k)) { const o = {}; H.set(k, o); N.set(o, k); } return H.get(k); };
  const vao = (a, t) => t === 126 ? BigInt.asIntN(64, BigInt(a)) : t === 111 ? (u64(a) ? obj(u64(a)) : null) : Number(BigInt.asIntN(32, BigInt(a)));
  const ra = (v, t) => String(t === 111 ? (v === null ? 0n : N.get(v)) : t === 127 ? v >>> 0 : u64(v));
  let e = null; const mod = new WebAssembly.Module(bytes);
  const kq = calls.map(([ten, doi]) => {
    e ||= new WebAssembly.Instance(mod, {}).exports; const f = funcs[ten];
    try { const r = e[ten](...doi.map((a, i) => vao(a, f.params[i]))); return (f.results.length === 1 ? [r] : r || []).map((v, i) => ra(v, f.results[i])).join(","); }
    catch (x) { if (!(x instanceof WebAssembly.RuntimeError) && !(x instanceof RangeError)) throw x; e = null; return "bẫy"; }
  });
  return { hex: Array.from(bytes, x => x.toString(16).padStart(2, "0")).join(""), kq };
}
const BAI = [
  ["số nguyên", B.opModule(), B.opCalls()], ["số thực", B.fopsSrc(B.FOPS), B.FOPS.flatMap(B.fcalls)], ["SIMD số nguyên", SD.VEC.src, SD.vecCalls(7, 6).concat(SD.vecEdgeCalls())],
  ["bộ nhớ khối", B.BULK(), [].concat(...[1, 2, 3, 4, 5].map(s => B.bulkCalls(s * 104729, 60)))], ["bảng hàm", B.TBL(), [].concat(...[1, 2, 3, 4, 5].map(s => B.tableCalls(s * 7919, 80)))],
  ["externref", B.XREF(), [].concat(...[1, 2, 3].map(s => B.xrefCalls(s * 6151, 80)))],
  ["rẽ nhánh", B.CTRL, [["chon", [5, 6, 0x80000000]], ["nhanh", [2]], ["nhanh", [0xffffffff]], ["neu", [7]], ["dem", [1000]], ["de_quy", [100]], ["khong_den", []], ["hai_kq", [41]], ["goi_hai", [9]], ["toan_cuc", [5]]]],
].map(([ten, src, calls]) => {
  const m = require("../src/arm64.js").parse(assemble(src).bytes), funcs = Object.fromEntries(m.exports.filter(e => e.kind === 0).map(e => [e.name, m.types[m.funcTypes[e.index]]]));
  return { ten, p: { src, funcs, calls: calls.map(([t, a]) => [t, a.map(String)]) } };
});
const NAN = Object.fromEntries(B.FOPS.map(o => [B.fname(o), o.out]));
// Đặc tả để ngỏ bit của NaN, nên hai bên cùng ra NaN là khớp; mọi thứ khác phải trùng từng bit. / NaN bits are left open by the spec; all else is exact.
const khop = (ten, a, b) => a === b || (a !== "bẫy" && b !== "bẫy" && [124, 125].includes(NAN[ten]) && K.isNaNb(BigInt(a), NAN[ten]) && K.isNaNb(BigInt(b), NAN[ten]));

test("trang demo và mô-đun thử trong trình duyệt thật / in a real browser", { skip: TEN ? false : "thiếu ATX_TRINH_DUYET, chưa mở trình duyệt nào / no browser was opened" }, async t => {
  const td = await mo(TEN, { "/": path.join(ROOT, "demo", "atx-demo.html") }); t.after(() => td.dong());
  t.diagnostic(`${td.ten}: ${await td.chay("return navigator.userAgent")}`);
  await td.toi("/");

  await t.test("từng bài mẫu: chọn, bấm Chạy, so với lenh.js trên Node / every sample", async () => {
    const ds = fs.readdirSync(path.join(ROOT, "vi-du")).filter(f => f.endsWith(".lenh"));
    let chay = 0;
    for (const f of ds) {
      const tep = path.join(ROOT, "vi-du", f);
      await td.bam(`#sample option[value="${f}"]`); await td.bam("#run");
      const [h, tt, ham, so, ra] = await td.chay('return ["tab-hex", "status", "fn", "args", "tab-out"].map(i => { const e = document.getElementById(i); return e.value ?? e.textContent; })');
      assert.equal(h.replace(/ /g, ""), hex(assemble(fs.readFileSync(tep, "utf8")).bytes), f); assert.match(tt, /xác nhận hợp lệ/, f);
      const wasi = ham === "_start", doi = so.split(", ").filter(Boolean);
      const n = cp.spawnSync(process.execPath, [path.join(ROOT, "lenh.js"), wasi ? "wasi" : "chay", tep, ...(wasi ? [] : [ham]), ...doi], { encoding: "utf8" }), mong = n.stdout.replace(/\n$/, "");
      if (wasi) assert.equal(ra, `${mong.replace(tep, "chuong-trinh")}\n(WASI) _start kết thúc, mã thoát ${n.status}`, f);
      else if (/^# Chạy: .* chay \S+ \S+/m.test(fs.readFileSync(tep, "utf8"))) { assert.equal(ra.replace(/^.* = \(?(.*?)\)?$/, "$1").replace(/, /g, " "), mong, f); chay++; }
    }
    assert(chay >= 7); t.diagnostic(`${ds.length} bài mẫu trùng byte, ${chay} bài có lệnh chạy khớp kết quả`);
  });

  const soBai = async (p, hong = p) => {
    const mau = chayBai(p, assemble), { hex: h, kq } = await td.gui(`(p, _) => { const r = (${chayBai})(p, AtxGhep.assemble); return { hex: r.hex, kq: r.kq }; }`, hong).then(r => r.kq);
    return { byte: h === mau.hex, sai: p.calls.filter((c, i) => !khop(c[0], kq[i], mau.kq[i])).length + Math.abs(kq.length - mau.kq.length), n: kq.length };
  };
  await t.test("mô-đun thử lớn: ghép và chạy trong trang, khớp Node / large modules", async () => {
    for (const { ten, p } of BAI) { const r = await soBai(p); assert.deepEqual([r.byte, r.sai], [true, 0], ten); t.diagnostic(`${ten}: ${r.n} lệnh gọi khớp`); }
  });
  await t.test("lỗi cố ý phải bị bắt / planted faults must be caught", async () => {
    for (const [i, a, b] of [[0, "@106", "@107"], [1, "@146", "@147"], [2, "@253:174", "@253:177"]]) {
      const { ten, p } = BAI[i], src = p.src.replace(new RegExp(a + "\\b"), b); assert.notEqual(src, p.src, "chưa cài được lỗi " + ten);
      const r = await soBai(p, { ...p, src }); assert(!r.byte && r.sai > 0, "không bắt được / missed: " + ten);
    }
  });
});
