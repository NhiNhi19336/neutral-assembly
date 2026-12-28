// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Thử cầu nối bằng servo giả lập: có quán tính, trễ, rơ, nhiễu, gói tin thật. Không thay được tay thật.
// Tests the bridge with simulated servos: lag, backlash, noise, real packets. No substitute for a real arm.
//   node --test tay-robot/that/noi-tay.test.js
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const T = require("./noi-tay.js");
const { taoBan } = require("../the-gioi.js");
const rng = s => () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
const [CAO, MO] = [0.12, 0.06], WASM = T.nao(), HE = 2e-5, KHONG = 84000;

// 5 servo trên một đường dây: nhận gói ghi 0x83, trả gói đọc 0x82 / five servos on one bus
function taoServo(r, { tre = 0.05, ro = 0.25 } = {}) {
  const s = T.TRUC.map(t => ({ x: t.tam + 60, v: 0, dich: null, ro: 0, bat: false, ket: false }));
  return {
    s, loi: 0, ap: 118, nhiet: 40,
    gui(b) {
      assert.equal(b[0] & b[1], 255); let t = 0; for (let i = 2; i < b.length - 1; i++) t += b[i]; assert.equal(~t & 255, b[b.length - 1]); assert.equal(b[3], b.length - 4);
      if (b[4] === 0x82) return Uint8Array.from([0xff, 7, ...s.flatMap((q, i) => { const p = Math.round(q.x); return [...T.goi(i + 1, 0, [...T.hai(p), 0, 0, 0, 0, this.ap, this.nhiet, 0, this.loi])]; })]);   // có rác ở đầu / leading junk
      assert.equal(b[4], 0x83);
      for (let i = 7, n = b[6]; i < b.length - 1; i += n + 1) { const q = s[b[i] - 1]; if (b[5] === 42) q.dich = T.so(b[i + 1], b[i + 2]); if (b[5] === 40) q.bat = b[i + 1] === 1; }
    },
    troi(dt) {                                                               // tối đa 45 vòng/phút, đuổi theo đích với độ trễ / 45 rpm at most, first-order lag
      for (const q of s) {
        if (!q.bat || q.ket || q.dich === null) continue;
        const v = Math.max(-3072, Math.min(3072, (q.dich - q.x) / tre)), d = Math.abs(q.dich - q.x) < 1.2 ? 0 : v * dt;
        q.x += d; if (d) q.ro = Math.sign(d) * ro * 4096 / 360 * (0.5 + r() / 2);   // trục ra lệch so với số đọc trong khoảng rơ / output lags the reading by the backlash
      }
    },
    that: i => { const t = T.TRUC[i], ro_ = i === 0 || i === 1 || i === 3 ? s[i].ro : 0; return (s[i].x - ro_ - t.tam) * t.dau / t.he; },
  };
}

// Bàn giả lập nhìn thấy tay thật (theo servo), não chỉ thấy số đo / the table sees the servo-driven arm, the brain only measurements
function dung(seed, dat, { tre = 2, servo = {}, chen = () => {} } = {}) {
  const r = rng(seed), sv = taoServo(r, servo), noi = T.taoNoi({ wasm: WASM, luc: { khong: KHONG, he: HE } }), hang = Array(tre).fill(0);
  let N = 0, kq = { lenh: null, xong: 0, dung: "" }, n = 0;
  const g = sv.that, q = () => [g(0), g(1)];
  const e = {
    thu: noi.e.thu, viec: (tt, ...a) => noi.giao({ loai: ["", "nhan", "doi", "van"][tt], tu: a.slice(0, 3), den: a.slice(3, 6), gap: !!a[6], nang: e.nang }), nang: 0,
    cam_bien: l => { N = l; },
    dieu_phoi: () => {
      hang.push(Math.round(KHONG + N / HE + (r() - 0.5) * 0.03 / HE));       // nhiễu ±0,015 N và trễ / noise and delay
      const so = { ...T.gopServo(T.tachGoi(sv.gui(T.docHet(T.IDS)))), tho: hang.shift(), tuoi: 0.013, khan: false, nguoi: false };
      chen(so, n++, sv);
      kq = noi.nhip(so);
      if (kq.lenh) { sv.gui(T.ghiHet(42, T.IDS.map((i, j) => [i, T.hai(kq.lenh[j])]))); sv.gui(T.ghiHet(40, T.IDS.map(i => [i, [1]]))); }
      for (let i = 0; i < 4; i++) sv.troi(T.DT / 4);
      return kq.xong;
    },
    tay_z: () => { const z = g(2); return z < 0.0006 ? 0 : z; }, do_mo: () => g(4), tay_goc: () => g(0) + g(1) + g(3),
    tay_x: () => { const [a, b] = q(); return 0.15 * Math.cos(a) + 0.125 * Math.cos(a + b); },
    tay_y: () => { const [a, b] = q(); return 0.15 * Math.sin(a) + 0.125 * Math.sin(a + b); },
  };
  return { noi, sv, e, ban: taoBan(e, dat), kq: () => kq };
}
const MON = [["trứng", .042, 1500, .06, 6], ["nho", .02, 400, .008, 1.2], ["ốc", .008, 5000, .015, 50], ["hộp", .045, 2500, .15, 20]];   // tên, rộng m, cứng N/m, nặng kg, sức chịu N
const cho = (r, e) => { for (;;) { const x = (r() - .5) * .55, y = (r() - .5) * .55; if (!e.thu(x, y)) return [x, y]; } };

test("gói tin đúng ví dụ tính tay, gói hỏng bị bỏ", () => {
  assert.deepEqual([...T.goi(1, 1, [])], [255, 255, 1, 2, 1, 251]);          // PING số 1 / ping id 1
  assert.deepEqual([...T.ghiHet(42, [[1, T.hai(2048)], [2, T.hai(-5)]])], [255, 255, 254, 10, 0x83, 42, 2, 1, 0, 8, 2, 5, 128, 184]);
  for (const n of [0, 1, -1, 4095, -4095, 6156]) assert.equal(T.so(...T.hai(n)), n);
  const b = [...T.goi(3, 0, [1, 2, 3])], x = [...b]; x[6] ^= 1;
  assert.equal(T.tachGoi(Uint8Array.from([9, 255, ...b])).length, 1);
  assert.equal(T.tachGoi(Uint8Array.from(x)).length, 0);
  assert.equal(T.tachGoi(Uint8Array.from(b.slice(0, -1))).length, 0);
});

test("đặt số: chỉ đổi đúng số, giới hạn lực, và nhiều vòng cho cổ tay", () => {
  for (const moi of [1, 2, 3, 4, 5]) {
    const o = new Uint8Array(80).fill(7); o[5] = 1; o[55] = 1;
    for (const g of T.goiDat(1, moi)) { assert.equal(g[2], o[5]); assert.equal(g[4], 3); if (g[5] !== 55) assert.equal(o[55], 0); o.set(g.slice(6, -1), g[5]); }
    assert.deepEqual([o[5], o[55], o[16] | o[17] << 8, o[9], o[11]], [moi, 1, T.TRUC[moi - 1].luc, moi === 4 ? 0 : 7, moi === 4 ? 0 : 7]);
  }
});

test("cân chỉnh sai thì không chạy", () => {
  const c = () => ({ truc: T.TRUC.map(({ tam, dau }) => ({ tam, dau })), luc: { khong: 1, he: 1e-5 } });
  assert.equal(T.kiemCan(c()).truc[2].he, T.TRUC[2].he);
  for (const f of [x => { x.truc[0].tam = 3000; }, x => { x.truc[2].dau = 1; }, x => { x.truc[1].dau = 0; }, x => { x.truc[4].tam = 1.5; }, x => { x.luc.he = 0; }, x => { delete x.luc.khong; }]) { const x = c(); f(x); assert.throws(() => T.kiemCan(x), /cân chỉnh/); }
});

test("dời đồ bằng servo có trễ, có rơ: tới nơi, không vỡ, không rơi", t => {
  let xong = 0, lech = 0, gio = 0; const max = {};
  for (let i = 0; i < 120; i++) {
    const r = rng(100 + i), [ten, w, cung, nang, vo] = MON[i % 4], d = { x: 0, y: 0, g: (r() - .5) * 3, w, dai: w, cung, can: nang * 9.81 / (2 * 0.5), vo };
    const s = dung(i, [d], { tre: 1 + i % 3 }); s.e.nang = nang;
    [d.x, d.y] = cho(r, s.e); s.ban.do[0].x = d.x; s.ban.do[0].y = d.y;
    let X, Y; do [X, Y] = cho(r, s.e); while (Math.hypot(X - d.x, Y - d.y) < .11);
    assert.ok(s.ban.giao(2, s.ban.do[0], X, Y, d.g + (r() - .5), 0) > 0);
    let id = 0, n = 0; for (; !id && n < 6000 && !s.kq().dung; n++) id = s.ban.nhip(T.DT).id;
    const o = s.ban.do[0]; max[ten] = Math.max(max[ten] || 0, o.maxLuc || 0); gio += n * T.DT;
    assert.ok(id > 0, `${ten} lượt ${i}: id ${id}, dừng "${s.kq().dung}", lý do ${s.noi.e.vi_sao()}`);
    assert.ok(!o.hong && !o.roi && o.z === 0, `${ten} lượt ${i} hỏng ${o.hong} rơi ${o.roi} z ${o.z}`);
    lech = Math.max(lech, Math.hypot(o.x - X, o.y - Y)); xong++;
  }
  t.diagnostic(`${xong} món tới nơi, lệch nhiều nhất ${(lech * 1000).toFixed(1)} mm, trung bình ${(gio / xong).toFixed(0)} giây một việc, lực lớn nhất ${JSON.stringify(max)}`);
  assert.ok(lech < 0.005);
});

test("gắp chỗ trống thì báo, quá nặng thì từ chối", () => {
  const s = dung(1, []);
  assert.equal(s.noi.giao({ loai: "doi", tu: [.2, .05, 0], den: [.05, .2, 0], nang: 0.3 }), -7);
  assert.equal(s.noi.giao({ loai: "doi", tu: [.2, .05, 0], den: [.05, .05, 0], nang: 0.05 }), -3);   // quá gần gốc / too close to the base
  assert.equal(s.noi.giao({ loai: "doi", tu: [.2, .05, 0], den: [.05, .2, 0], nang: 0.05 }), 1);
  let id = 0; for (let n = 0; !id && n < 6000; n++) id = s.ban.nhip(T.DT).id;
  assert.equal(id, -1); assert.equal(s.noi.e.vi_sao(), 1);
});

test("servo ì gấp ba, rơ gấp bốn: có lúc gắp hụt nhưng phải báo, không vỡ, không rơi", t => {
  let lech = 0, xong = 0;
  for (let i = 0; i < 60; i++) {
    const r = rng(900 + i), [, w, cung, nang, vo] = MON[i % 4], s = dung(i, [{ x: 0, y: 0, g: 0, w, dai: w, cung, can: nang * 9.81, vo }], { tre: 3, servo: { tre: 0.15, ro: 1 } }), o = s.ban.do[0];
    s.e.nang = nang; [o.x, o.y] = cho(r, s.e);
    let X, Y; do [X, Y] = cho(r, s.e); while (Math.hypot(X - o.x, Y - o.y) < .11);
    s.ban.giao(2, o, X, Y, 0, 0);
    let id = 0; for (let n = 0; !id && n < 9000 && !s.kq().dung; n++) id = s.ban.nhip(T.DT).id;
    assert.ok((id > 0 || id < 0 && s.noi.e.vi_sao() === 1) && !o.hong && !o.roi, `lượt ${i}: id ${id} "${s.kq().dung}" ${JSON.stringify(o)}`);
    if (id < 0) continue;
    xong++; lech = Math.max(lech, Math.hypot(o.x - X, o.y - Y));
  }
  t.diagnostic(`${xong}/60 món tới nơi, còn lại báo gắp hụt; lệch nhiều nhất ${(lech * 1000).toFixed(1)} mm`);
});

test("tuột đồ giữa không trung thì dừng và báo", () => {
  const s = dung(5, [{ x: .2, y: .05, g: 0, w: .04, dai: .04, cung: 1500, can: .6, vo: 6 }]); s.e.nang = 0.06;
  s.ban.giao(2, s.ban.do[0], .05, .2, 0, 0);
  for (let n = 0; n < 6000 && !s.kq().dung; n++) { s.ban.nhip(T.DT); if (s.e.tay_z() > .05 && s.noi.e.dang_cam()) s.ban.do[0].w = .01; }   // vật bị giật mất / the object is snatched away
  assert.equal(s.kq().dung, "rơi đồ giữa chừng");
});

test("mọi sự cố đều làm tay đứng yên và nói lý do", () => {
  const ca = {
    "nút dừng khẩn": so => { so.khan = true; }, "có người": so => { so.nguoi = true; }, "có người hoặc": so => { delete so.nguoi; }, "mất liên lạc servo": so => { so.b = null; }, "servo báo lỗi": so => { so.loi = 4; },
    "servo quá nóng": so => { so.nhiet = 66; }, "điện áp": so => { so.ap = 9; }, "cảm biến lực im lặng": so => { so.tuoi = 0.2; },
    "lực kẹp vô lý": so => { so.tho = NaN; }, "kẹt": (so, sv) => { sv.s[0].ket = sv.s[1].ket = sv.s[2].ket = true; },
  };
  for (const [ten, f] of Object.entries(ca)) {
    let cuoi = null;
    const s = dung(3, [], { chen: (so, n, sv) => { if (!s.kq().dung) cuoi = so.b; if (n > 700) f(so, sv); } });
    for (let i = 0; i < 3; i++) s.noi.giao({ loai: "nhan", tu: [i % 2 ? -.2 : .2, .1, 0] });
    let n = 0; for (; n < 1500 && !s.kq().dung; n++) s.ban.nhip(T.DT);
    assert.ok(s.kq().dung.startsWith(ten), `${ten}: "${s.kq().dung}"`);
    const dich = s.sv.s.map(q => q.dich);
    if (ten !== "mất liên lạc servo") for (let i = 0; i < 4; i++) assert.equal(dich[i], cuoi[i], `${ten}: khớp ${i + 1} còn đẩy`);   // đích trùng chỗ đang đứng / the target is where it stands
    for (let i = 0; i < 100; i++) { s.ban.nhip(T.DT); assert.equal(s.kq().lenh, null); }
    assert.deepEqual(s.sv.s.map(q => q.dich), dich);
  }
});

test("dòng cảm biến: thiếu tín hiệu cửa thì coi như im lặng", () => {
  let gui = ""; const cam = T.taoCam({ doc: () => { const b = Buffer.from(gui); gui = ""; return b; } });
  assert.deepEqual([cam().khan, cam().nguoi, cam().tuoi], [true, true, Infinity]);
  gui = "84000 0\n"; assert.equal(cam().tuoi, Infinity);                       // dòng kiểu cũ, chưa có cửa / old line without the door
  gui = "84000 0 1\n84"; assert.deepEqual([cam().tho, cam().khan, cam().nguoi], [84000, false, true]);
  gui = "010 0 0\r\n"; assert.deepEqual([cam().tho, cam().nguoi], [84010, false]);
});
