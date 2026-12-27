// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Bài thử gpu/: phần từ chối mã lạ, trang sinh khớp tệp commit, tính độc lập giữa các luồng thì máy nào cũng chạy. Phần chạy
// WGSL thật cần một bản WebGPU cho Node, repo không kèm: đặt ATX_WEBGPU là đường dẫn mô-đun "webgpu" (Dawn, có bộ kiểm WGSL
// Tint) và có một trình điều khiển Vulkan, giả lập cũng được (Mesa lavapipe); hoặc đặt ATX_TRINH_DUYET=chrome|edge|firefox|safari để chạy trong trình
// duyệt thật (tools/trinh-duyet.js). ATX_GPU_THAT=1: gặp GPU giả lập bằng CPU thì hỏng. Thiếu cả hai thì các bài đó báo bỏ qua, không báo qua.
// Tests for gpu/. Refusals, page freshness and thread independence run anywhere. Executing the WGSL needs a WebGPU build for
// Node, not shipped here: set ATX_WEBGPU to the path of the "webgpu" module (Dawn with the Tint validator) and have a Vulkan
// driver, a software one is fine (Mesa lavapipe); or set ATX_TRINH_DUYET=chrome|edge|firefox|safari to run in a real browser. ATX_GPU_THAT=1 fails on
// a software GPU. Without either those tests are reported as skipped, not passed.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const cp = require("child_process"), fs = require("fs"), path = require("path");
const { assemble } = require("../src/ghep.js");
const { translate, OPS, LOI, WgslError } = require("../gpu/dich.js");
const { moGpu, so } = require("../gpu/chay.js");

const DIR = path.join(__dirname, "..", "gpu"), read = f => fs.readFileSync(path.join(DIR, f), "utf8");
const MAU = assemble(read("cong-mang.lenh")).bytes;
const ham = body => assemble(`@0:5 1\n@0:7 2 0 memory\n@0:1 f 127 127 127 127\n${body}\n@11`).bytes;
const A = "@32 1 @32 0 @65 4 @108 @106", BB = "@32 2 @32 0 @65 4 @108 @106", C = "@32 3 @32 0 @65 4 @108 @106";   // địa chỉ a[i], b[i], c[i]
const hai = (op, f32) => ham(`${C} ${A} ${f32 ? "@42" : "@40"} 2 0 ${BB} ${f32 ? "@42" : "@40"} 2 0 @${op} ${f32 ? "@56" : "@54"} 2 0`);

// chạy hàm trên Node cho từng luồng theo thứ tự cho trước; trả { m: bộ nhớ, bay: có bẫy } / run every thread on Node in a given order
function chayNode(bytes, ten, n, p, vao, thuTu = i => i) {
  const e = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports;
  e.memory.grow(Math.ceil((vao.length * 6 + 256) / 65536) - 1);     // đủ a, b, c và 64 ô dư / room for a, b, c and 64 spare cells
  const m = new Uint32Array(e.memory.buffer); m.set(vao);
  try { for (let i = 0; i < n; i++) e[ten](thuTu(i), ...p); } catch (loi) { assert(loi instanceof WebAssembly.RuntimeError); return { m, bay: true }; }
  return { m, bay: false };
}
function xorshift(s) { return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return s >>> 0; }; }
const BIEN = [0, 1, 2, 31, 32, 33, 0x7fffffff, 0x80000000, 0x80000001, 0xffffffff, 0xffffffe0, 0x55555555];
// n cặp số: mọi cặp ở biên rồi ngẫu nhiên / every pair of edge values, then random ones
function soNguyen(n) { const r = xorshift(7), o = new Uint32Array(2 * n).map(r); BIEN.forEach((x, i) => BIEN.forEach((y, j) => { o[i * BIEN.length + j] = x; o[n + i * BIEN.length + j] = y; })); return o; }
const soThuc = n => { const r = xorshift(9); return new Uint32Array(2 * n).map(() => { const s = r(); return (s & 0x807fffff | (107 + (s >>> 23 & 255) % 40) << 23) >>> 0; }); };

test("mã ngoài danh sách đều bị từ chối, không dịch đại / every other opcode is refused", () => {
  const goc = ham("@1"), k = goc.lastIndexOf(1, goc.length - 2);          // byte của @1 (nop) trong thân hàm / the nop byte in the body
  assert.deepEqual([...goc.slice(k)], [1, 11]);
  for (let c = 0; c < 256; c++) if (!OPS.includes(c)) { const b = goc.slice(); b[k] = c; assert.throws(() => translate(b, "f"), e => e instanceof WgslError && e.message.includes(`@${c}`), `@${c}`); }
  assert.equal(OPS.length, 24);
});

test("hàm sai dạng bị từ chối / functions of the wrong shape are refused", () => {
  const sai = (src, re) => assert.throws(() => translate(assemble(src).bytes, "f"), e => e instanceof WgslError && re.test(e.message), src);
  sai("@0:1 f 127\n@11", /bộ nhớ/);
  sai("@0:5 1\n@0:1 f 127 : 127\n@32 0\n@11", /trả giá trị/);
  sai("@0:5 1\n@0:1 f\n@11", /tham số/);
  sai("@0:5 1\n@0:1 f 127 125\n@11", /tham số/);
  sai("@0:5 1\n@0:1 f 127\n@0:2 126\n@11", /i64/);
  sai("@0:5 1\n@0:1 g 127\n@11", /không có hàm/);
  sai("@0:5 1\n@0:1 f 127\n@65 0 @67 1 @67 2 @146 @67 3 @148 @56 2 0\n@11", /một phép tính f32/);
  sai("@0:5 1\n@0:1 f 127\n@67 0x7FC00000 @26\n@11", /NaN/);
});

test("cong-mang.html khớp tao-trang.js, không tải gì từ ngoài / the page is fresh and loads nothing", () => {
  const html = read("cong-mang.html");
  assert.equal(html, cp.execFileSync(process.execPath, [path.join(DIR, "tao-trang.js")]).toString());
  assert.doesNotMatch(html, /https?:|\bsrc=|<link|\bimport\b|fetch\(|XMLHttp|WebSocket/);
  assert.doesNotMatch(html, /\{\{/);
});

test("đổi thứ tự luồng không đổi kết quả; bài cộng dồn thì bị bắt / thread order must not matter; a running sum is caught", () => {
  const n = 1000, p = [0, 4 * n, 8 * n], nguoc = i => n - 1 - i, xao = i => i * 377 % n;   // 377 và 1000 nguyên tố cùng nhau
  const giong = (b, ten, vao) => [nguoc, xao].every(t => Buffer.from(chayNode(b, ten, n, p, vao).m.buffer).equals(Buffer.from(chayNode(b, ten, n, p, vao, t).m.buffer)));
  assert(giong(MAU, "cong_i", soNguyen(n))); assert(giong(MAU, "cong_f", soThuc(n)));
  assert(!giong(ham(`${C} @32 3 @32 0 @65 4 @108 @106 @65 4 @107 @40 2 0 ${A} @40 2 0 @106 @54 2 0`), "f", soNguyen(n)));
});

test("phép so f32: 1 ULP qua, 2 ULP hỏng, +0 = -0 / the f32 comparison", () => {
  const s = (x, y) => so(Uint32Array.of(x), Uint32Array.of(y), true).dat;
  assert(s(0x3f800001, 0x3f800000)); assert(!s(0x3f800002, 0x3f800000)); assert(s(0, 0x80000000)); assert(!s(0xbf800000, 0x3f800000));
  assert(!so(Uint32Array.of(1), Uint32Array.of(0), false).dat); assert(!so(new Uint32Array(0), Uint32Array.of(0), false).dat);
});

// ---- Chạy WGSL thật / run the WGSL for real ----
let gpu, device, td;                                       // giữ gpu sống: thu rác nó thì Dawn sập / keep gpu alive, Dawn crashes if it is collected
const TEN = process.env.ATX_TRINH_DUYET, THIEU = process.env.ATX_WEBGPU || TEN ? false : "thiếu ATX_WEBGPU hay ATX_TRINH_DUYET, WGSL chưa được chạy / neither is set, the WGSL was not run";
async function chayGpu(wgsl, n, p, vao, soTu, tuRa, dai) {
  if (td) { const { kq, ra } = await td.gui("async (o, vao) => { const g = await moGpu(window.gpuThu, o.wgsl, o.soTu); try { return await g.chay(o.n, o.p, vao, o.tuRa, o.dai); } finally { g.dong(); } }", { wgsl, n, p, soTu, tuRa, dai }, vao); return { ...kq, ra }; }
  const g = await moGpu(device, wgsl, soTu); try { return await g.chay(n, p, vao, tuRa, dai); } finally { g.dong(); }
}
// so GPU với Node, kể cả 64 ô sau ô cuối (không luồng nào được ghi) / also compares 64 cells past the end, which must stay untouched
async function doi(bytes, ten, n, vao, { f32 = false, sua = null, off = 8 * n } = {}) {
  const p = [0, 4 * n, off], { m, bay } = chayNode(bytes, ten, n, p, vao), goc = translate(bytes, ten).wgsl, wgsl = sua ? sua(goc) : goc;
  if (sua) assert.notEqual(wgsl, goc, "chưa cài được lỗi / the fault was not planted");
  const r = await chayGpu(wgsl, n, p, vao, m.length, 2 * n, n + 64);
  return { bay, loi: r.loi, ...so(r.ra, m.subarray(2 * n, 3 * n + 64), f32) };
}

test("WGSL trên WebGPU", { skip: THIEU }, async t => {
  let info;
  if (TEN) {
    td = await require("../tools/trinh-duyet.js").mo(TEN, { "/": path.join(DIR, "cong-mang.html") }); t.after(() => td.dong()); await td.toi("/");
    info = (await td.gui(`async () => {
      const a = navigator.gpu && await navigator.gpu.requestAdapter({ powerPreference: "high-performance" }); if (!a) throw new Error(navigator.gpu ? "không có adapter" : "trình duyệt không có WebGPU");
      window.gpuThu = await a.requestDevice(); const { vendor, architecture, device, description, isFallbackAdapter } = a.info; return { vendor, architecture, device, description, isFallbackAdapter };
    }`)).kq; t.diagnostic(td.ten);
  } else {
    const W = require(path.resolve(process.env.ATX_WEBGPU));
    gpu = W.create([]); const ad = await gpu.requestAdapter(); assert(ad, "không có adapter");
    device = await ad.requestDevice(); const { vendor, architecture, device: d, description, isFallbackAdapter } = ad.info; info = { vendor, architecture, device: d, description, isFallbackAdapter };
  }
  t.diagnostic(`GPU: ${JSON.stringify(info)}`);
  if (process.env.ATX_GPU_THAT) assert(info.vendor && !info.isFallbackAdapter && !/swiftshader|llvmpipe|lavapipe|basic render|warp|software/i.test(JSON.stringify(info)), "GPU giả lập bằng CPU hoặc không rõ tên / a software or unnamed GPU");
  if (td) await t.test("trang cong-mang.html tự chạy và báo khớp / the page itself reports a match", async () => {
    for (let i = 0; i < 300 && !/khớp|Hỏng/i.test(await td.chay('return document.getElementById("ket").textContent')); i++) await new Promise(r => setTimeout(r, 200));
    const [bang, ket, lop] = await td.chay('const k = document.getElementById("ket"); return [document.getElementById("bang").innerText, k.textContent, k.className]');
    assert.equal(lop, "dung", ket); t.diagnostic(ket); t.diagnostic(bang.replace(/\s*\n\s*/g, " | "));
  });

  await t.test("i32: từng phép khớp Node từng bit, cả ở biên / every i32 operation matches Node bit for bit", async () => {
    for (const op of [106, 107, 108, 113, 114, 115, 116, 117, 118]) {
      const r = await doi(hai(op), "f", 5000, soNguyen(5000)); assert.deepEqual([r.khac, r.loi, r.bay], [0, 0, false], `@${op}`);
    }
  });
  await t.test("f32: cộng, trừ, nhân lệch nhiều nhất 1 ULP / within 1 ULP", async () => {
    for (const op of [146, 147, 148]) { const r = await doi(hai(op, true), "f", 50000, soThuc(50000), { f32: true }); assert(r.dat && !r.loi, `@${op}: ${r.xa} ULP`); t.diagnostic(`@${op}: ${r.khac} ô khác bit / cells differ`); }
  });
  await t.test("biến, hằng, độ lệch, @1 @26 @33 @34 / locals, constants, offsets", async () => {
    const b = ham(`@0:2 127 125\n@1 ${C} @34 4 @26 @32 4 ${A} @40 2 0 @65 -2147483648 @115 @33 4 @32 4 @65 7 @26 @54 2 0`);
    assert.equal((await doi(b, "f", 3000, soNguyen(3000))).khac, 0);
    const c = ham(`${C} @67 -1.5 @56 2 0`); assert.equal((await doi(c, "f", 100, soNguyen(200))).khac, 0);
    const d = ham(`${C} @65 400 @107 ${A} @40 2 4 @54 2 400`); assert.equal((await doi(d, "f", 1000, soNguyen(1000))).khac, 0);
  });
  await t.test("bài mẫu ở nhiều cỡ, kể cả quá 65535 nhóm / the sample at several sizes, past 65535 workgroups too", async () => {
    for (const n of [1, 63, 64, 65, 1000, 65535 * 64 + 100]) {
      const x = new Uint32Array(2 * n).map(xorshift(3)), y = soThuc(n);
      assert.equal((await doi(MAU, "cong_i", n, x)).khac, 0, `i32 n=${n}`); assert((await doi(MAU, "cong_f", n, y, { f32: true })).dat, `f32 n=${n}`);
    }
  });
  await t.test("địa chỉ sai: Node bẫy thì GPU phải báo cờ / bad addresses raise the flag", async () => {
    const v = soNguyen(1000);
    for (const off of [65536 * 4, 65536 - 400, -4, -2147483648]) { const r = await doi(MAU, "cong_i", 1000, v, { off }); assert(r.bay && r.loi & 1, `off ${off}: ${LOI[1]}`); }
    const cuoi = ham(`@65 -4 @65 1 @54 2 8`); { const m = await chayGpu(translate(cuoi, "f").wgsl, 1, [0, 0, 0], v, 16384, 0, 1); assert(m.loi & 1, "địa chỉ cộng quá 2^32"); }
    assert((await doi(MAU, "cong_i", 100, v, { off: 802 })).loi & 2, LOI[2]);
  });
  await t.test("lỗi cố ý phải bị bắt / planted faults must be caught", async () => {
    const thay = (a, b) => w => w.replace(a, b), v = soNguyen(1000), n2 = 65535 * 64 + 100, bat = [];
    const lech = ham(`${C} @65 400 @107 ${A} @40 2 4 @54 2 400`);
    for (const [ten, r] of [
      ["cộng thành trừ", await doi(MAU, "cong_i", 1000, v, { sua: thay("t11 + t18", "t11 - t18") })],
      ["đổi chỗ hai số hạng của phép trừ", await doi(hai(107), "f", 1000, v, { sua: w => w.replace(/(t\d+) - (t\d+)/, "$2 - $1") })],
      ["dịch phải không dấu thành có dấu", await doi(hai(118), "f", 1000, v, { sua: w => w.replace(/bitcast<i32>\(bitcast<u32>\((t\d+)\) >>/, "bitcast<i32>($1 >>") })],
      ["bỏ kiểm luồng thừa", await doi(MAU, "cong_i", 1000, v, { sua: thay("if (luong >= so.n) { return; }", "") })],
      ["bỏ độ lệch", await doi(lech, "f", 1000, v, { sua: thay("g + lech", "g") })],
      ["bỏ chiều y", await doi(MAU, "cong_i", n2, new Uint32Array(2 * n2).map(xorshift(3)), { sua: thay("id.x + id.y * nhom.x * 64u", "id.x") })],
      ["không làm gì", await doi(MAU, "cong_i", 1000, v, { sua: thay(/nho\[k20\] = .*/, "") })],
    ]) if (!r.dat && !r.loi) bat.push(ten); else assert.fail("không bắt được / missed: " + ten);
    const ngoai = await doi(MAU, "cong_i", 1000, v, { off: 65536 * 4, sua: thay("|| (d >> 2u) >= arrayLength(&nho)", "") }); assert(ngoai.bay && !ngoai.loi, "bỏ kiểm mép: Node bẫy mà GPU im"); bat.push("bỏ kiểm mép");
    const thang = await doi(MAU, "cong_i", 100, v, { off: 802, sua: thay("(d & 3u) != 0u", "false") }); assert(!thang.dat && !thang.loi); bat.push("bỏ kiểm chia hết 4");
    await assert.rejects(doi(MAU, "cong_i", 10, v, { sua: thay("t11 + t18", "t11 + 1.5f") }), /bị từ chối/); bat.push("WGSL sai kiểu, bộ kiểm chặn");
    t.diagnostic(`${bat.length} lỗi cố ý đều bị bắt / planted faults caught`);
  });
  if (device) device.destroy();
});
