// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Bài thử tay-robot/: so não @_x với công thức toán viết riêng bằng JS; não cố ý làm hỏng phải bị bắt.
// Tests for tay-robot/: the @_x brain against separate JS formulas; deliberately broken brains must be caught.
//   node --test tay-robot/kiem.test.js
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { assemble } = require("../src/ghep.js");
const { join } = require("../src/noi.js");

const read = f => fs.readFileSync(path.join(__dirname, f), "utf8");
const { taoBan, CACH } = require("./the-gioi.js");
const TAY = read("tay.lenh"), DP = read("dieu-phoi.lenh"), BT = read("ban-tay.lenh");
const load = (tay = TAY, dp = DP, bt = BT) => new WebAssembly.Instance(new WebAssembly.Module(
  assemble(join({ name: "dieu-phoi.lenh", text: dp }, [{ name: "tay.lenh", text: tay }, { name: "ban-tay.lenh", text: bt }]).text).bytes)).exports;
const rng = s => () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
let G1 = Math.PI;                                                            // giới hạn vai; có bài thử hạ xuống 130° / shoulder limit; one test lowers it to 130°
const L1 = 0.3, L2 = 0.25, G2 = 145 * Math.PI / 180, V = 2;
const RMAX = L1 + L2, RMIN = Math.sqrt(L1 * L1 + L2 * L2 + 2 * L1 * L2 * Math.cos(G2));
const fk = (a, b) => [L1 * Math.cos(a) + L2 * Math.cos(a + b), L1 * Math.sin(a) + L2 * Math.sin(a + b)];
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const err = (e, x, y) => { const p = fk(e.dich1(), e.dich2()); return Math.hypot(p[0] - x, p[1] - y); };
const state = e => [e.goc1(), e.goc2(), e.dich1(), e.dich2()];

// Lời giải tham chiếu bằng acos / reference solution through acos
function ref(x, y) {
  const r = Math.hypot(x, y), near = d => Math.abs(d) < 1e-9;
  if (near(r - RMAX) || near(r - RMIN)) return { ma: -1 };                  // sát mép: thử riêng / on the edge: tested apart
  if (r > RMAX) return { ma: 2 };
  if (r < RMIN) return { ma: 3 };
  const q = Math.acos((r * r - L1 * L1 - L2 * L2) / (2 * L1 * L2));
  const b = Math.acos((r * r + L1 * L1 - L2 * L2) / (2 * L1 * r)), a = Math.atan2(y, x);
  const all = [[wrap(a - b), q], [wrap(a + b), -q]];
  if (all.some(s => near(Math.abs(s[0]) - G1))) return { ma: -1 };
  const ok = all.filter(s => Math.abs(s[0]) < G1);
  return ok.length ? { ma: 0, ok } : { ma: 4 };
}

function angles(e, n) {                                                     // -> sai số lớn nhất, mét / largest error, metres
  const r = rng(1), seen = [0, 0, 0, 0, 0];
  let worst = 0;
  for (let i = 0; i < n; i++) {
    const x = (r() * 2 - 1) * 0.6, y = (r() * 2 - 1) * 0.6, want = ref(x, y), old = state(e);
    const ma = e.thu(x, y);
    assert.deepEqual(state(e), old);
    assert.equal(e.dat(x, y), ma);
    if (want.ma >= 0) assert.equal(ma, want.ma, `(${x}, ${y})`);
    seen[ma]++;
    if (ma) { assert.deepEqual(state(e), old); continue; }
    const [, , a, b] = state(e);
    assert.ok(Math.abs(a) <= G1 && Math.abs(b) <= G2);
    const d = err(e, x, y);
    assert.ok(d < 1e-14, `(${x}, ${y}) lệch ${d}`);
    worst = Math.max(worst, d);
    if (want.ok) {                                                          // đúng thế khuỷu xoay ít nhất / least-travel elbow
      const far = s => Math.max(Math.abs(s[0] - old[0]), Math.abs(s[1] - old[1]));
      assert.ok(far([a, b]) <= Math.min(...want.ok.map(far)) + 1e-7);
    }
    if (i % 4 === 0) while (!e.buoc(0.1));
    else e.buoc(r() * 0.1);
  }
  assert.ok([0, 2, 3].every(k => seen[k] > n / 200) && seen[4] > n / 200 === G1 < Math.PI, `mỗi loại phải có mặt: ${seen}`);
  return { worst, seen };
}

function edges(e) {
  let worst = 0;
  const hit = (x, y) => { assert.equal(e.dat(x, y), 0, `(${x}, ${y})`); worst = Math.max(worst, err(e, x, y)); };
  for (let i = -1000; i <= 1000; i++) {
    const a = i / 1000 * (G1 < Math.PI ? 2.2 : Math.PI), c = Math.cos(a), s = Math.sin(a);
    for (const k of [1, 1 - 1e-9, 1 - 1e-15]) hit(RMAX * k * c, RMAX * k * s);
    assert.equal(e.dat(RMAX * (1 + 1e-9) * c, RMAX * (1 + 1e-9) * s), 2);
    const b = i / 1000 * (G1 < Math.PI ? 1.2 : Math.PI), u = Math.cos(b), v = Math.sin(b);
    for (const k of [1, 1 + 1e-9]) hit(RMIN * k * u, RMIN * k * v);
    assert.equal(e.dat(RMIN * (1 - 1e-9) * u, RMIN * (1 - 1e-9) * v), 3);
    const q = i / 1000 * G2;                                                // vai đúng ở giới hạn / shoulder exactly at its limit
    for (const g of [G1, -G1]) hit(...fk(g, q));
  }
  assert.ok(worst < 2e-12, `mép lệch ${worst}`);
  return worst;
}

function invalid(e) {
  e.dat(0.3, 0.2); e.buoc(0.05);
  const old = state(e);
  const bad = [NaN, Infinity, -Infinity];
  for (const b of bad) for (const o of [0.3, 0, NaN, Infinity, 1e308]) { assert.equal(e.dat(b, o), 1); assert.equal(e.dat(o, b), 1); }
  for (const h of [1e308, -1e308, 1e154, 1e9, 0.56]) { assert.equal(e.dat(h, 0), 2); assert.equal(e.dat(0, h), 2); assert.equal(e.dat(h, h), 2); }
  for (const z of [0, -0, 5e-324, 1e-200, 0.1]) { assert.equal(e.dat(z, 0), 3); assert.equal(e.dat(-z, z), 3); }
  for (const t of [NaN, 0, -0, -1, -Infinity]) assert.equal(e.buoc(t), 0);
  assert.deepEqual(state(e), old);
}

function motion(e, n) {
  const r = rng(2);
  for (let i = 0; i < n; i++) {
    if (e.dat((r() * 2 - 1) * 0.55, (r() * 2 - 1) * 0.55)) continue;
    const [a0, b0, a1, b1] = state(e), need = Math.max(Math.abs(a1 - a0), Math.abs(b1 - b0)) / V, dt = [0.004, 1 / 60, 0.1, 5][i % 4], h = Math.min(dt, 0.1);
    let k = 0, done = 0;
    while (!done) {
      const [a, b] = state(e);
      done = e.buoc(dt); k++;
      const [c, d] = state(e);
      assert.ok(Math.abs(c) <= G1 && Math.abs(d) <= G2);
      assert.ok(Math.abs(c - a) <= V * h + 1e-15 && Math.abs(d - b) <= V * h + 1e-15, "quá tốc độ");
      assert.ok(Math.abs((c - a0) * (b1 - b0) - (d - b0) * (a1 - a0)) < 1e-12, "hai khớp không đi cùng nhịp");
      assert.ok(k <= Math.ceil(need / h) + 1, "không tới đích");
    }
    assert.deepEqual(state(e).slice(0, 2), [a1, b1]);
    const p = fk(a1, b1);
    assert.ok(Math.hypot(e.tay_x() - p[0], e.tay_y() - p[1]) < 1e-15 && Math.hypot(e.khuyu_x() - L1 * Math.cos(a1), e.khuyu_y() - L1 * Math.sin(a1)) < 1e-15);
  }
}

function atan(e, n) {
  const r = rng(3);
  let worst = 0;
  for (let i = 0; i < n; i++) {
    const a = (r() * 2 - 1) * Math.PI, k = 10 ** (r() * 6 - 3), y = k * Math.sin(a), x = k * Math.cos(a);
    worst = Math.max(worst, Math.abs(e.atan2(y, x) - Math.atan2(y, x)));
  }
  for (const [y, x] of [[0, 1], [1, 0], [-1, 0], [0, -1], [1, 1], [-1, -1], [1, -1], [-0, 1], [1e-9, 1]]) worst = Math.max(worst, Math.abs(e.atan2(y, x) - Math.atan2(y, x)));
  assert.equal(e.atan2(0, 0), 0);
  assert.ok(worst < 2e-15, `atan2 lệch ${worst}`);
  return worst;
}

const DO = [[0.36, 0.3], [0.02, -0.42], [0.42, -0.16], [0.1, 0.45], [-0.3, 0.02], [-0.25, -0.3]];
// Mỗi lượt một bộ đồ: mềm, cứng, nhỏ, trơn; món cuối cần lực quá mức cho phép / a new set per run: soft, hard, small, slippery; the last needs more force than allowed
const boDo = r => DO.map(([x, y], i) => {
  const w = 0.005 + r() * 0.07, cung = 10 ** (1 + r() * 2.8), can = i === 5 ? 4 + 1 + r() * 9 : 0.05 + r() * 3;
  return { x, y, g: r() * 6, w, dai: 0.03, cung, can, vo: Math.max(can, 0.3) + cung * 0.00055 };  // chỉ chịu lún thêm hơn 0.5 mm / survives just over 0.5 mm of extra squeeze
});
const DAY = { 1: [1, 8, 2, 4, 7, 1], 2: [1, 6, 2, 4, 5, 9, 1, 3, 4, 6, 1], 3: [1, 6, 2, 4, 5, 9, 3, 4, 6, 1] };   // dãy động tác phải thấy / the expected moves

// Thao tác và điều phối: so với mô hình chỉ giữ danh sách, soi từng nhịp / operations and scheduler: a list model, checked at every tick
function schedule(e, seed, ticks) {
  const r = rng(seed), w = taoBan(e, boDo(r)), cho = [], done = [], n = { xong: 0, hut: 0, nang: 0, chen: 0, 1: 0, 2: 0, 3: 0, vong: 0 }, no = {};
  let row = 0, stop = 0, cur = null, khoa = false, day = [], g0 = 0, khep = 0;
  const pose = () => [e.tay_x(), e.tay_y(), e.tay_z(), e.goc1(), e.goc2(), e.tay_goc(), e.do_mo()];
  const near = (a, b, t = 1e-12) => Math.abs(a - b) <= t;
  const pick = () => { const t = cho.find(j => !j.gap), g = cho.find(j => j.gap); return (row >= 3 && t) || g || t; };
  const tick = () => {
    const dt = [0.05, 0.016, 0.1][Math.floor(r() * 3)], p = pose(), want = khoa ? cur : pick();
    const { id, v } = w.nhip(dt), q = pose();
    if (stop) { assert.equal(id, 0); assert.deepEqual(q, p, "đã dừng mà tay còn chạy"); return; }
    // an toàn từng nhịp / safety at every tick
    assert.ok(Math.abs(q[3]) <= G1 && Math.abs(q[4]) <= G2 && q[2] >= 0 && q[2] <= 0.12 && q[6] >= 0 && q[6] <= 0.08);
    assert.ok([[2, 0.25], [3, V], [4, V], [6, 0.2]].every(([i, s]) => Math.abs(q[i] - p[i]) <= s * dt + 1e-12), "quá tốc độ");
    assert.ok(Math.abs(q[5] - q[3] - q[4]) <= 2 * Math.PI + 1e-12, "cổ tay quá ±360°");
    if (!near(q[0], p[0]) || !near(q[1], p[1])) assert.ok(p[2] === 0.12 && q[2] === 0.12, "đi ngang khi chưa nhấc lên");
    if (p[2] < 0.12 && !near(q[5], p[5])) assert.ok(want.tt === 3 && e.dang_cam() && p[2] === 0.001, "xoay khi đang hạ");
    for (const d of w.do) {
      if (d.tra && q[2] === 0.12) d.mat = d.tra = false;
      assert.ok(!d.hong, "bóp hỏng đồ"); assert.ok(!d.roi, "rơi đồ"); assert.ok(d.z === 0 || d === w.giu());
      for (const b of w.do) if (d !== b && !d.z && !b.z) assert.ok(Math.hypot(d.x - b.x, d.y - b.y) >= CACH - 1e-9, "hai món chồng nhau");
    }
    assert.ok(w.luc() <= 4 + 0.0001 * 6400, "quá lực cho phép");
    if (!want) { assert.equal(id, 0); assert.equal(e.dang_lam(), 0); return; }
    if (cur !== want) { if (cur && cho.includes(cur)) n.chen++; cur = want; day = []; khep = 0; g0 = want.d ? want.d.g : 0; }
    if (id) {
      assert.equal(Math.abs(id), want.id, "phải xong đúng việc này"); assert.equal(v.id, want.id);
      const d = want.d, why = want.tt === 1 ? 0 : d.mat ? 1 : d.can > 4 || d.cung * d.w < d.can ? 2 : 0;
      assert.equal(id < 0, why > 0, "hỏng phải báo, gắp được phải xong");
      assert.equal(e.vi_sao(), why);
      if (why === 1) { d.tra = true; n.hut++; }                              // trả lại chỗ cũ khi tay đã nhấc lên / put back once the hand is up
      else if (why === 2) { assert.ok(d.z === 0 && !w.giu() && near(d.g, g0, 1e-9)); n.nang++; }
      else { n.xong++; n[want.tt]++; assert.deepEqual(day, DAY[want.tt]); }
      if (want.tt > 1 && !why) {                                            // đúng chỗ, đúng góc; vặn thì đúng cả số vòng / right place and angle; a twist also makes the full turn
        assert.ok(d.z === 0 && near(d.x, want.x) && near(d.y, want.y), "thả sai chỗ");
        assert.ok(want.tt === 3 ? near(d.g, want.g, 2e-9) : w.lech(d.g - want.g, 2 * Math.PI) < 2e-9, `sai góc ${d.g - want.g}`);
        if (want.tt === 3 && Math.abs(want.g - g0) > 6) n.vong++;
      }
      cho.splice(cho.indexOf(want), 1); done.push(want.id); cur = null; khoa = false;
      row = want.gap && cho.some(k => !k.gap) ? row + 1 : 0;
      return;
    }
    assert.equal(e.dang_lam(), want.id, "làm sai việc");
    const m = e.thao_tac();
    if (day.length === 0) day.push(1);
    if (day.at(-1) !== m) day.push(m);
    if (m === 5) khep++;
    khoa = khep > 1 || day.includes(9) || want.tt === 1 && day.includes(7) && m === 1;
  };
  const add = () => {
    const tt = 1 + Math.floor(r() * 3), d = w.do[Math.floor(r() * 6)], x = (r() * 2 - 1) * 0.6, y = (r() * 2 - 1) * 0.6, gap = r() < 0.5 ? 1 : 0;
    const g = r() < 0.05 ? [NaN, Infinity, 101, d.g + 6.4][Math.floor(r() * 4)] : tt === 3 ? d.g + [1, -1, r() * 2 - 1][Math.floor(r() * 3)] * 2 * Math.PI : (r() * 2 - 1) * 10;
    const id = w.giao(tt, d, x, y, g, gap);
    if (id < 0) { no[id] = (no[id] || 0) + 1; return; }
    assert.ok(id > 0 && !cho.some(j => j.id === id) && !done.includes(id));
    cho.push(w.viec.get(id));
    if (tt > 1 && r() < 0.1) d.mat = true;                                   // có người lấy mất món đồ / somebody takes the object away
  };
  const rate = seed % 2 ? 0.1 : 0.01;
  for (let i = 0; i < ticks; i++) {
    if (r() < rate) add();
    if (r() < (stop ? 0.2 : 0.01)) e.dung(stop = stop ? 0 : 1);
    tick();
  }
  e.dung(stop = 0);
  for (let i = 0; cho.length; i++) { assert.ok(i < 20000, "có việc không bao giờ xong"); tick(); }
  for (let k = 0; k < 16; k++) assert.equal(e.xem(k)[1], 0);
  assert.equal(new Set(done).size, done.length);
  assert.equal(Math.max(0, ...done), done.length, "mỗi việc đã nhận được làm đúng một lần");
  return { ...n, no };
}

function sensor(e) {                                                        // cảm biến báo số vô lý: dừng ngay / a nonsense reading stops everything
  for (const x of [NaN, -1, Infinity, 1001]) {
    e.dung(0); e.cam_bien(0, 0); e.viec(1, 0.3, 0.2, 0, 0, 0, 0, 0);
    for (let i = 0; i < 20; i++) e.dieu_phoi(0.05);
    const old = state(e); e.cam_bien(x, 0);
    for (let i = 0; i < 20; i++) assert.equal(e.dieu_phoi(0.05), 0);
    assert.deepEqual(state(e), old);
  }
}

function starve(e) {                                                        // việc gấp tới không ngừng / endless urgent jobs
  const id = e.viec(1, 0.3, 0.3, 0, 0.3, 0.3, 0, 0), points = [[0.4, 0], [0.2, -0.3], [0.3, 0.1]];
  let urgent = 0;
  for (let i = 0; ; i++) {
    assert.ok(i < 5000, "việc thường bị bỏ quên");
    e.viec(1, ...points[i % 3], 0, ...points[i % 3], 0, 1);
    const f = e.dieu_phoi(0.05);
    if (f === id) break;
    if (f) urgent++;
  }
  assert.equal(urgent, 3);
}

function full(e) {
  assert.equal(e.viec(0, 0.3, 0.2, 0, 0.3, 0.2, 0, 0), -5); assert.equal(e.viec(4, 0.3, 0.2, 0, 0.3, 0.2, 0, 0), -5);
  assert.equal(e.viec(2, NaN, 0.2, 0, 0.3, 0.2, 0, 0), -1); assert.equal(e.viec(2, 0.3, 0.2, 0, 0.9, 0.2, 0, 0), -2);
  for (let i = 1; i <= 16; i++) assert.equal(e.viec(1, 0.3, 0.2, 0, 0, 0, 0, 0), i);
  assert.equal(e.viec(1, 0.3, 0.2, 0, 0, 0, 0, 0), -6);
}

test("hợp lệ, phần sin cos giống hệt luong-tu/ / valid; sin, cos identical to luong-tu/", () => {
  const cut = (s, end) => { const a = s.indexOf("# ---------------- sin, cos"), b = end ? s.indexOf(end) : s.length; assert.ok(a > 0 && b > a); return s.slice(a, b).trim(); };
  assert.equal(cut(TAY), cut(fs.readFileSync(path.join(__dirname, "../luong-tu/luong-tu.lenh"), "utf8"), "# ---------------- nhiễu / noise"));
  const e = load();
  assert.deepEqual([e.dai1.value, e.dai2.value, e.gh1.value, e.gh2.value, e.toc.value], [L1, L2, G1, G2, V]);
});
test("góc khớp so với công thức / joint angles", t => { const { worst, seen } = angles(load(), 1e6); t.diagnostic(`lệch lớn nhất ${worst} m; mã 0..4: ${seen}`); });
test("vai chỉ xoay ±130°: phía sau bị từ chối / a ±130° shoulder refuses the back", () => {
  const e = () => load(TAY.replace("0 3.141592653589793 gh1", "0 2.2689280275926285 gh1"));
  G1 = 130 * Math.PI / 180;
  try { assert.equal(e().dat(-0.5, 0), 4); angles(e(), 1e5); edges(e()); motion(e(), 2000); } finally { G1 = Math.PI; }
});
test("mép tầm với, mép giới hạn khớp / edges", t => t.diagnostic(`lệch lớn nhất ở mép ${edges(load())} m`));
test("đầu vào hỏng bị từ chối, không đổi trạng thái / invalid input", () => invalid(load()));
test("chuyển động: giới hạn khớp, tốc độ, tới đích / motion", () => motion(load(), 20000));
test("atan2 so với Math.atan2", t => t.diagnostic(`lệch lớn nhất ${atan(load(), 1e6)} rad`));
test("thao tác, điều phối: không rơi đồ, không mất việc / operations and scheduler", t => {
  const n = {}, no = {}, cong = (a, b) => { for (const k in b) if (k !== "no") a[k] = (a[k] || 0) + b[k]; };
  for (let s = 0; s < 300; s++) { const o = schedule(load(), 100 + s, 5000); cong(n, o); cong(no, o.no); }
  t.diagnostic(`${n.xong} việc xong (nhấn ${n[1]}, dời ${n[2]}, vặn ${n[3]}, trong đó ${n.vong} lần trọn vòng; ${n.hut} lần không thấy đồ, ${n.nang} lần quá nặng, đều báo); ${n.chen} lần bị chen rồi làm lại, từ chối theo mã ${JSON.stringify(no)}`);
  assert.ok(n.chen > 500 && n.hut > 100 && n.nang > 100 && n.vong > 100 && [1, 2, 3].every(k => n[k] > 500) && [-2, -3, -5, -7, -8].every(k => no[k] > 0));
});
// Cảm biến báo trễ 1 tới 5 nhịp ở 50 Hz: vẫn cầm chắc, không bỏ sót / readings 1 to 5 ticks late at 50 Hz: still held, nothing left behind
function late(mk) {
  for (const tre of [1, 2, 3, 5]) for (const [cung, can, vo] of [[1500, 0.8, 4], [400, 0.2, 1.2], [2500, 1.5, 20], [300, 1.5, 10]]) {
    const that = mk(), q = Array(tre).fill([0, 0]), e = { ...that, cam_bien: (...a) => { q.push(a); that.cam_bien(...q.shift()); } };
    const w = taoBan(e, [{ x: 0.3, y: 0.2, g: 0, w: 0.04, dai: 0.04, cung, can, vo }]), d = w.do[0];
    assert.equal(w.giao(2, d, -0.3, 0.1, 1, 0), 1);
    let id = 0;
    for (let i = 0; !id && i < 5000; i++) id = w.nhip(0.02).id;
    assert.ok(id === 1 && Math.hypot(d.x + 0.3, d.y - 0.1) < 1e-12 && !d.hong && !d.roi, `trễ ${tre} nhịp: để quên, vỡ hay rơi`);
  }
}
test("cảm biến báo trễ vẫn cầm chắc / late sensors", () => late(load));
test("cảm biến hỏng thì dừng / a broken sensor stops the arm", () => sensor(load()));
test("hết ô, thao tác sai / full, bad operation", () => full(load()));
test("điều phối: việc thường không bị bỏ quên / no starvation", () => starve(load()));

// Làm hỏng từng chỗ rồi chạy lại các bài trên / break one spot at a time and rerun the checks
test("não cố ý hỏng bị bắt / broken brains are caught", t => {
  const bad = [
    ["tay", "@68 0 @98 @4 64 @65 1", "@68 0 @97 @4 64 @65 1"], ["tay", "@35 bu @160 @100 @4 64 @65 2", "@35 bu @161 @100 @4 64 @65 2"],
    ["tay", "0 2.5307274153917776", "0 2.6"], ["tay", "@32 2 @154 @16 vai", "@32 2 @16 vai"], ["tay", "@32 5 @32 6 @101 @27 @35 gh1", "@32 5 @32 6 @102 @27 @35 gh1"],
    ["tay", "@35 toc @32 0 @68 0.1 @164", "@35 toc @32 0 @68 0.1 @165"], ["tay", "@16 xa @33 1", "@16 xa @68 0.5 @162 @33 1"], ["tay", "@68 0.2 @160", "@68 0.2001 @160"],
    ["tay", "0 1e-12 bu", "0 1e-6 bu"],
    ["dp", "@32 3 @72 @4", "@32 3 @74 @4"], ["dp", "@65 1024 @72", "@65 960 @72"], ["dp", "@65 3 @78", "@65 4 @78"], ["dp", "@35 nghi @32 0", "@65 0 @32 0"],
    ["dp", "@35 khoa @4", "@65 0 @4"], ["dp", "5 9 1 3 4 6 1 0", "5 9 3 4 6 1 0"], ["dp", "5 9 1 3 4 6 1 0", "5 9 1 3 6 1 0"], ["dp", "@78 @113 @27 @36 lien", "@78 @114 @27 @36 lien"],
    ["dp", "@43 3 40 @35 lech", "@43 3 16 @35 lech"], ["dp", "@65 0 @36 ct", "@65 1 @36 ct"], ["dp", "@32 1 @33 4", "@32 2 @33 4"], ["dp", "@65 1 @36 nghi @15", "@15"],
    ["dp", "1 6 2 4 5 9 3 4 6 1 0", "1 6 2 4 5 3 4 6 1 0"], ["dp", "@35 truot @4", "@65 0 @4"], ["dp", "@68 0.2 @102", "@68 0 @102"], ["dp", "@68 3.141592653589793 @32 1 @166", "@68 0 @32 1 @166"], ["dp", "@65 5 @70 @4 64 @65 1 @36 khoa", "@65 9 @70 @4 64 @65 1 @36 khoa"],
    ["dp", "@65 10 @35 o", "@65 9 @35 o"], ["dp", "124 0 4 luc_max", "124 0 9 luc_max"],
    ["dp", "@102 @35 k @68 0 @97 @114 @4", "@102 @4"], ["dp", "@102 @35 k @68 0 @97 @114 @113", "@102 @113"],
    ["bt", "@68 0.25 @162", "@68 0.3 @162"], ["bt", "@68 0.0005 @35 luc", "@68 0.01 @35 luc"], ["bt", "@68 0.0001 @68", "@68 0.002 @68"], ["bt", "@153 @32 2 @101", "@153 @32 2 @102"],
  ];
  const all = mk => { angles(mk(), 5000); edges(mk()); invalid(mk()); motion(mk(), 300); atan(mk(), 1000); for (let s = 0; s < 8; s++) schedule(mk(), 100 + s, 2500); starve(mk()); full(mk()); sensor(mk()); late(mk); };
  all(() => load());                                                        // não nguyên vẹn phải qua / the intact brain must pass
  for (const [f, a, b] of bad) {
    const src = { tay: TAY, dp: DP, bt: BT }[f];
    assert.equal(src.split(a).length, 2, `không thấy đúng một chỗ: ${a}`);
    const mk = () => load(...["tay", "dp", "bt"].map(k => k === f ? src.replace(a, b) : undefined));
    try { all(mk); } catch (x) { t.diagnostic(`${b.split("\n")[0]} -> ${String(x.message).split("\n")[0]}`); continue; }
    assert.fail(`không bắt được: ${a}`);
  }
  t.diagnostic(`${bad.length}/${bad.length} chỗ làm hỏng bị bắt`);
});
