#!/usr/bin/env node
// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// noi-tay.js: nối não @_x với 5 servo ST3215/STS3215 và cảm biến lực của tay cỡ nửa. Chưa chạy trên tay thật.
// Connects the @_x brain to 5 ST3215/STS3215 servos and the force sensor of the half-size arm. Not yet run on a real arm.
//   node tay-robot/that/noi-tay.js xem  /dev/ttyUSB0 /dev/ttyACM0              # đọc vị trí, điện áp, nhiệt, lực / read only
//   node tay-robot/that/noi-tay.js tha  /dev/ttyUSB0                           # thả lỏng để cân chỉnh bằng tay / torque off for calibration
//   node tay-robot/that/noi-tay.js dat  /dev/ttyUSB0 <số cũ> <số mới 1..5>     # cắm từng servo một để đặt số / set the id, one servo at a time
//   node tay-robot/that/noi-tay.js chay /dev/ttyUSB0 /dev/ttyACM0 viec.json    # làm việc / run jobs
// Linux, Raspberry Pi. Không cần thư viện ngoài / no external library.
"use strict";
const fs = require("fs");
const path = require("path");
const { assemble } = require("../../src/ghep.js");
const { join } = require("../../src/noi.js");

const DT = 0.02, DO = Math.PI / 180;                                         // 50 nhịp mỗi giây / 50 ticks a second
const GOC = path.join(__dirname, "..");
const doc = f => fs.readFileSync(path.join(GOC, f), "utf8");

// Hằng số của tay mô phỏng đổi sang tay cỡ nửa. Sai một chỗ là dừng, không đoán.
// Constants of the simulated arm replaced by those of the half-size arm. Any mismatch stops here.
const DOI = {
  "tay.lenh": [["124 0 0.3 dai1", "124 0 0.15 dai1"], ["124 0 0.25 dai2", "124 0 0.125 dai2"],
    ["3.141592653589793 gh1", `${165 * DO} gh1`], ["2.5307274153917776 gh2", `${125 * DO} gh2`], ["124 0 2 toc", "124 0 1.5 toc"]],
  "ban-tay.lenh": [["124 0 0.08 mo", "124 0 0.06 mo"], ["124 1 0.08 k ", "124 1 0.06 k "],
    ["@68 0.25 @162 @16 nhich @36 z", "@68 0.05 @162 @16 nhich @36 z"], ["@68 0.2 @162 @16 nhich @36 k", "@68 0.06 @162 @16 nhich @36 k"],
    ["@68 4 @162 @16 nhich @36 c", "@68 3 @162 @16 nhich @36 c"], ["@68 0.0001 @68 0.0005 @35 luc", "@68 0.00005 @68 0.0002 @35 luc"]],
};
function nao() {
  const doi = f => DOI[f].reduce((s, [a, b]) => { if (s.split(a).length !== 2) throw Error(`${f}: không thấy đúng một chỗ "${a}"`); return s.replace(a, b); }, doc(f));
  return assemble(join({ name: "dieu-phoi.lenh", text: doc("dieu-phoi.lenh") },
    [{ name: "tay.lenh", text: doi("tay.lenh") }, { name: "ban-tay.lenh", text: doi("ban-tay.lenh") }]).text).bytes;
}

// ---------------- servo ----------------
// Khung lệnh / packet: FF FF ID dài lệnh tham_số… ~tổng. Ô nhớ / registers: 40 lực, 42 đích, 48 giới hạn lực, 56 vị trí, 60 tải, 62 áp, 63 nhiệt, 65 lỗi
const goi = (id, lenh, ts) => { const b = [id, ts.length + 2, lenh, ...ts]; return Uint8Array.from([255, 255, ...b, ~b.reduce((s, x) => s + x, 0) & 255]); };
const hai = n => { const a = Math.abs(n) | (n < 0 ? 0x8000 : 0); return [a & 255, a >> 8]; };   // bit 15 là dấu / sign bit
const so = (l, h) => { const n = l | h << 8; return n & 0x8000 ? -(n & 0x7fff) : n; };
const ghiHet = (o, ds) => goi(254, 0x83, [o, ds[0][1].length, ...ds.flatMap(([id, d]) => [id, ...d])]);   // ghi nhiều servo một lần / sync write
const docHet = ids => goi(254, 0x82, [56, 10, ...ids]);                      // hỏi nhiều servo một lần / sync read
// Đặt số và giới hạn lực vào bộ nhớ giữ khi mất điện; số 4 bỏ giới hạn góc để quay nhiều vòng / id and torque limit kept at power-off; id 4 multi-turn
const goiDat = (cu, moi) => [goi(cu, 3, [55, 0]), goi(cu, 3, [16, ...hai(TRUC[moi - 1].luc)]), ...(moi === 4 ? [goi(cu, 3, [9, 0, 0, 0, 0])] : []), goi(cu, 3, [5, moi]), goi(moi, 3, [55, 1])];
function tachGoi(b) {                                                        // -> [{ id, loi, d }], bỏ gói hỏng / damaged packets are skipped
  const ra = [];
  for (let i = 0; i + 5 < b.length; i++) {
    if (b[i] !== 255 || b[i + 1] !== 255 || b[i + 2] > 253) continue;
    const n = b[i + 3], het = i + 4 + n;
    if (n < 2 || het > b.length) continue;
    let s = 0; for (let j = i + 2; j < het - 1; j++) s += b[j];
    if ((~s & 255) !== b[het - 1]) continue;
    ra.push({ id: b[i + 2], loi: b[i + 4], d: b.slice(i + 5, het - 1) });
    i = het - 1;
  }
  return ra;
}

// ---------------- cân chỉnh / calibration ----------------
// Trục 1..5: vai, khuỷu (rad), nâng (m, cao so với bàn), cổ tay (rad), hở má (m). bước = tam + dau × giá trị × he
// Axes 1..5: shoulder, elbow (rad), lift (m above the table), wrist (rad), jaw gap (m). step = tam + dau × value × he
const VONG = 4096 / (2 * Math.PI);
const TRUC = [
  { ten: "vai", tam: 2048, dau: 1, he: VONG, tu: -165.05 * DO, den: 165.05 * DO, luc: 600, sai: 1 * DO },
  { ten: "khuỷu", tam: 2048, dau: 1, he: VONG, tu: -125.05 * DO, den: 125.05 * DO, luc: 600, sai: 1 * DO },
  { ten: "nâng", tam: 4011, dau: -1, he: VONG / 0.02, tu: 0, den: 0.12, luc: 200, sai: 0.0005 },             // bánh răng 40 răng, bán kính 20 mm / 20 mm pinion radius
  { ten: "cổ tay", tam: 2048, dau: -1, he: VONG, tu: -361 * DO, den: 361 * DO, luc: 400, sai: 1.5 * DO },    // nhiều vòng / multi-turn
  { ten: "kẹp", tam: 1233, dau: 1, he: VONG / 0.024, tu: 0, den: 0.06, luc: 100, sai: 0.001 },               // 24 răng, mỗi má đi nửa khoảng hở / each jaw moves half the gap
];
const LUC = { khong: 0, he: 1e-5 };                                          // N = (số thô - khong) × he
function kiemCan(c) {                                                        // số cân chỉnh sai thì không cho chạy / bad calibration never runs
  const truc = TRUC.map((t, i) => ({ ...t, tam: c.truc[i].tam, dau: c.truc[i].dau })), luc = c.luc;
  truc.forEach((t, i) => {
    if (!Number.isInteger(t.tam) || Math.abs(t.dau) !== 1) throw Error(`cân chỉnh ${t.ten}: tam phải là số nguyên, dau là 1 hoặc -1`);
    if (i !== 3 && [t.tu, t.den].some(x => { const b = t.tam + t.dau * x * t.he; return b < 0 || b > 4095; })) throw Error(`cân chỉnh ${t.ten}: tầm quay vượt 0..4095, tháo mâm servo gắn lại cho lệch bớt`);
  });
  if (!Number.isFinite(luc.khong) || !Number.isFinite(luc.he) || luc.he === 0) throw Error("cân chỉnh lực: thiếu khong hay he");
  return { truc, luc };
}

// ---------------- cầu nối / bridge ----------------
// Mỗi nhịp đưa vào số đo, nhận lại lệnh cho servo. Không đụng cổng nào nên thử được bằng servo giả lập.
// One call per tick: measurements in, servo command out. It touches no port, so simulated servos can test it.
function taoNoi({ truc = TRUC, luc = LUC, wasm = nao(), ma_sat = 0.5 } = {}) {
  const e = new WebAssembly.Instance(new WebAssembly.Module(wasm)).exports;
  const viec = new Map(), n = truc.length;
  const muon = () => { const c = e.tay_goc() - e.goc1() - e.goc2(); return [e.goc1(), e.goc2(), e.tay_z(), c, e.do_mo()]; };
  const buoc = v => v.map((x, i) => { const t = truc[i]; return Math.round(t.tam + t.dau * Math.max(t.tu, Math.min(t.den, x)) * t.he); });
  const gia = b => b.map((x, i) => (x - truc[i].tam) * truc[i].dau / truc[i].he);
  let gui = null, cho = false, ket = 0, mat = 0, dung = "", ve = 0;
  // Dừng: bốn khớp đổi đích về đúng chỗ đang đứng để thôi đẩy vào người, kẹp giữ đích cũ cho khỏi rơi đồ. Mất số đo thì servo giữ đích cũ.
  // Stop: four joints retarget to where they are, so they no longer push on anyone; the gripper keeps its target. With no reading the old targets stay.
  const thoi = (s, b) => { dung = dung || s; e.dung(1); return { lenh: b && gui ? [...b.slice(0, 4), buoc(gui)[4]] : null, xong: 0, dung }; };
  // so: { b: 5 vị trí thô hay null, loi: bit lỗi, ap: V, nhiet: °C, tho: số thô cảm biến lực, tuoi: tuổi số đo lực (s), khan: nút khẩn đang nhấn, nguoi: cửa rào mở hay có người }
  function nhip(so) {
    if (dung) return { lenh: null, xong: 0, dung };
    if (so.khan) return thoi("nút dừng khẩn", so.b);
    if (so.nguoi !== false) return thoi("có người hoặc cửa rào mở", so.b);   // thiếu tín hiệu cũng là dừng / a missing signal stops too
    if (!so.b) return ++mat > 5 ? thoi("mất liên lạc servo") : { lenh: gui && buoc(gui), xong: 0, dung };
    mat = 0;
    if (so.loi) return thoi(`servo báo lỗi, bit ${so.loi}`, so.b);
    if (so.nhiet > 65) return thoi("servo quá nóng", so.b);
    if (so.ap < 9.5 || so.ap > 12.6) return thoi(`điện áp ${so.ap} V ngoài khoảng`, so.b);
    if (!(so.tuoi < 0.1)) return thoi("cảm biến lực im lặng", so.b);
    const that = gia(so.b);
    if (!gui) gui = that;
    // Về tư thế đầu của não: nâng trước, rồi mới xoay, chậm / go to the brain's first pose: lift first, then turn, slowly
    if (ve < 2) {
      const dich = muon(), nho = [0.4, 0.4, 0.03, 0.8, 0.02], ds = ve === 0 ? [2] : [0, 1, 3, 4];
      let toi = true;
      gui = gui.map((g, i) => { if (!ds.includes(i)) return g; const d = dich[i] - g, m = nho[i] * DT; if (Math.abs(d) > m) { toi = false; return g + Math.sign(d) * m; } return dich[i]; });
      if (toi && ds.every(i => Math.abs(that[i] - gui[i]) < truc[i].sai * 2)) { ve++; ket = 0; } else if (toi && ++ket > 150) return thoi("không về được tư thế đầu", so.b);
      return { lenh: buoc(gui), xong: 0, dung };
    }
    // Lực: má gần chạm nhau thì lực là do hai má tì nhau, không phải vật / jaws nearly closed press on each other, not on an object
    const N = Math.max(0, (so.tho - luc.khong) * luc.he), ln = that[4] < 0.0015 ? 0 : N;
    if (!Number.isFinite(N) || N > 12) return thoi("lực kẹp vô lý", so.b);
    // Chưa có cảm biến trượt: coi là trượt khi lực chưa đủ cho khối lượng khai báo, hệ số an toàn 1,5
    // No slip sensor yet: "slipping" means less force than the declared mass needs, with a factor of 1.5
    const can = () => { const v = viec.get(e.dang_lam()); return v ? 1.5 * v.nang * 9.81 / (2 * ma_sat) : 0; };
    if (e.dang_cam() && that[2] > 0.005 && N < 0.1) return thoi("rơi đồ giữa chừng", so.b);
    const lech = i => Math.abs(that[i] - gui[i]) > truc[i].sai;
    const chua = [0, 1, 2, 3].some(lech) || (N < 0.05 && lech(4));
    if (cho && chua) return ++ket > 100 ? thoi("kẹt: servo không tới nơi", so.b) : { lenh: buoc(gui), xong: 0, dung };   // động tác mới chỉ chạy khi động tác cũ đã tới nơi thật / the next move waits until the arm has really arrived
    if ([0, 1, 2, 3].some(i => Math.abs(that[i] - gui[i]) > truc[i].sai * 10)) return ++ket > 25 ? thoi("kẹt: servo tụt lại quá xa", so.b) : { lenh: buoc(gui), xong: 0, dung };
    ket = 0;
    e.cam_bien(ln, e.dang_cam() && ln < can() && that[2] > 0.0006 ? 1 : 0);
    const truoc = e.thao_tac(), id = e.dieu_phoi(DT);
    cho = e.thao_tac() !== truoc;
    gui = muon();
    return { lenh: buoc(gui), xong: id, dung };
  }
  // Giao việc / a job: { loai: "nhan" | "doi" | "van", tu: [x, y, góc], den: [x, y, góc], nang: kg, gap }
  function giao({ loai, tu, den = tu, nang = 0, gap = false }) {
    const tt = { nhan: 1, doi: 2, van: 3 }[loai];
    if (!tt || !(nang >= 0) || 1.5 * nang * 9.81 / (2 * ma_sat) > 0.9 * e.luc_max.value) return -7;   // quá nặng để kẹp chắc / too heavy to hold
    const id = e.viec(tt, tu[0], tu[1], tu[2] || 0, den[0], den[1], den[2] || 0, gap ? 1 : 0);
    if (id > 0) viec.set(id, { nang });
    return id;
  }
  return { e, nhip, giao, dungLai: s => thoi(s || "người dùng dừng"), sanSang: () => ve === 2, trangThai: () => dung, gia, buoc, n };
}

// ---------------- cổng thật / real ports ----------------
function moCong(ten, toc) {
  require("child_process").execFileSync("stty", ["-F", ten, String(toc), "raw", "-echo", "min", "0", "time", "0"]);
  const fd = fs.openSync(ten, fs.constants.O_RDWR | fs.constants.O_NOCTTY | fs.constants.O_NONBLOCK), dem = Buffer.alloc(4096);
  return { ghi: b => fs.writeSync(fd, b), doc: () => { try { return dem.subarray(0, fs.readSync(fd, dem)).slice(); } catch (x) { if (x.code === "EAGAIN") return Buffer.alloc(0); throw x; } } };
}
const nghi = ms => new Promise(r => setTimeout(r, ms));
const IDS = [1, 2, 3, 4, 5];
async function docServo(bus) {
  bus.doc(); bus.ghi(docHet(IDS));
  let b = Buffer.alloc(0);
  for (let i = 0; i < 6; i++) { await nghi(1); b = Buffer.concat([b, bus.doc()]); if (b.length >= 80) break; }
  return gopServo(tachGoi(b));
}
function gopServo(ds) {                                                      // gộp 5 câu trả lời / merge the five answers
  const o = Object.fromEntries(ds.map(g => [g.id, g]));
  if (IDS.some(i => !o[i] || o[i].d.length < 10)) return { b: null };
  return { b: IDS.map(i => so(o[i].d[0], o[i].d[1])), loi: IDS.reduce((s, i) => s | o[i].loi | o[i].d[9], 0), ap: Math.min(...IDS.map(i => o[i].d[6])) / 10, nhiet: Math.max(...IDS.map(i => o[i].d[7])) };
}
function taoCam(cong) {                                                      // dòng "số_thô nút cửa\n" từ cam-bien.ino / lines "raw button door\n"
  let s = "", tho = NaN, khan = true, nguoi = true, luc_ = -Infinity;
  return () => {
    s += cong.doc().toString("latin1");
    const d = s.split("\n"); s = d.pop();
    for (const x of d) { const m = /^(-?\d+) ([01]) ([01])\r?$/.exec(x); if (m) { tho = +m[1]; khan = m[2] === "1"; nguoi = m[3] === "1"; luc_ = performance.now(); } }
    return { tho, khan, nguoi, tuoi: (performance.now() - luc_) / 1000 };
  };
}

async function chinh([lenh, c1, c2, f]) {
  if (!["xem", "tha", "dat", "chay"].includes(lenh) || !c1) { console.error("noi-tay.js xem|tha|dat|chay <cổng servo> [cổng cảm biến] [viec.json]"); return 2; }
  const bus = moCong(c1, 1000000), can = path.join(__dirname, "can-chinh.json");
  if (lenh === "tha") { bus.ghi(ghiHet(40, IDS.map(i => [i, [0]]))); console.log("Đã thả lỏng 5 servo."); return 0; }
  if (lenh === "dat") {
    if (![c2, f].every(x => /^\d+$/.test(x)) || +c2 > 253 || +f < 1 || +f > 5) { console.error("dat <cổng> <số cũ> <số mới 1..5>"); return 2; }
    for (const g of goiDat(+c2, +f)) { bus.ghi(g); await nghi(30); }
    bus.doc(); bus.ghi(goi(+f, 1, [])); await nghi(10);
    const co = tachGoi(bus.doc()).some(g => g.id === +f); console.log(co ? `Servo giờ là số ${f}.` : "Servo không trả lời."); return co ? 0 : 1;
  }
  const cam = c2 && taoCam(moCong(c2, 115200));
  if (lenh === "xem") { for (;;) { console.log(JSON.stringify({ ...await docServo(bus), ...(cam ? cam() : {}) })); await nghi(200); } }
  if (!cam || !f) { console.error("chay cần cổng cảm biến và viec.json"); return 2; }
  if (!fs.existsSync(can)) { console.error("Chưa có can-chinh.json. Cân chỉnh trước, xem README.md"); return 2; }
  const so_ = kiemCan(JSON.parse(fs.readFileSync(can, "utf8"))), noi = taoNoi(so_), viec = JSON.parse(fs.readFileSync(f, "utf8"));
  const truc = so_.truc;
  for (const v of viec) console.log("việc", noi.giao(v), JSON.stringify(v));
  bus.ghi(ghiHet(48, IDS.map(i => [i, hai(truc[i - 1].luc)]))); await nghi(5);
  bus.ghi(ghiHet(41, IDS.map(i => [i, [50]]))); await nghi(5);
  await nghi(300);
  let bat = false, con = viec.length;
  process.on("SIGINT", () => { noi.dungLai(); });
  for (let moc = performance.now(); ; moc += DT * 1000) {
    const r = noi.nhip({ ...await docServo(bus), ...cam() });
    if (r.lenh) bus.ghi(ghiHet(42, IDS.map(i => [i, hai(r.lenh[i - 1])])));
    if (r.dung) { console.error("DỪNG:", r.dung); await nghi(5); return 1; }
    if (r.lenh) {
      if (!bat) { bat = true; await nghi(2); bus.ghi(ghiHet(40, IDS.map(i => [i, [1]]))); }   // đặt đích trùng chỗ đang đứng rồi mới bật lực / target the present position before enabling torque
    }
    if (r.xong) { console.log(r.xong > 0 ? `xong việc ${r.xong}` : `việc ${-r.xong} hỏng, lý do ${noi.e.vi_sao()}`); con--; }
    if (!con && noi.sanSang() && !noi.e.dang_lam()) return 0;
    await nghi(Math.max(0, moc + DT * 1000 - performance.now()));
  }
}

module.exports = { nao, taoNoi, goi, goiDat, ghiHet, docHet, tachGoi, gopServo, so, hai, taoCam, kiemCan, TRUC, LUC, DT, IDS };
if (require.main === module) chinh(process.argv.slice(2)).then(m => process.exit(m), x => { console.error(x.message); process.exit(1); });
