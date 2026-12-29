#!/usr/bin/env node
// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Soi một tệp .wasm lạ: nó đòi quyền gì, làm gì, chỗ nào đáng xem kỹ. Chỉ đọc byte, không bao giờ chạy tệp.
// Inspects an unknown .wasm: what it asks for, what it does, where to look. Reads bytes only, never runs the file.
//
//   node soi-tep/soi.js tep.wasm              báo cáo / report
//   node soi-tep/soi.js tep.wasm --json       cho máy đọc / machine-readable
//   node soi-tep/soi.js tep.wasm --xem 4567   xem mã @ quanh byte 4567 / show the @ code around byte 4567
//
// Mỗi dấu hiệu là một lý do để xem, không phải kết luận. Mã thoát: 0 đọc trọn tệp, 1 tệp hỏng hoặc không đọc trọn.
// A finding is a reason to look, never a verdict. Exit code: 0 the whole file was read, 1 it is broken or partly unread.
"use strict";
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const { doc, TRAN } = require("./doc.js"), { theo } = require("./theo.js");
const { vongNhay, loai } = require("./vong-nhay.js");
const WASI = require("../src/wasi.js");

// Ngưỡng chọn trên kho "hiệu chỉnh", rồi mới đo trên kho giữ riêng (do.js, README).
// Thresholds were picked on the tuning set, then measured on a held-out set.
const NGUONG = { tronBit: 100, tiLeTron: 0.3, vongXor: 40, khoi: 4096, entropy: 7.8, khoiMo: 65536, matNa: 2 };

// thay: thấy gì; chua: điều đó chưa chứng minh gì; nguon: số trong mục Nguồn của README. / seen; not proven; README source number.
const DAU = {
  "chay-js": { thay: "nhập hàm mà theo tên là để chạy chuỗi JavaScript", chua: "Tên nhập do tệp tự ghi. Rust và Emscripten hay sinh sẵn hàm này dù không dùng tới.", nguon: 3 },
  "tron-bit": { thay: "hàm dày đặc xor, dịch, xoay bit, kiểu hàm băm hay mã hóa", chua: "Đào tiền ảo có dạng này, nhưng SHA, AES, mạng TLS, nén tệp cũng vậy.", nguon: 1 },
  "mat-na-2mb": { thay: "hàm cắt địa chỉ bằng mặt nạ 0x1FFFF0 nhiều lần, như vùng nháp 2 MB của CryptoNight", chua: "Bộ đệm 2 MB nào căn 16 byte cũng có thể dùng mặt nạ này.", nguon: 4 },
  "vong-nhay": { thay: "vòng lặp nhảy trong vùng nhớ lớn: đọc, trộn, lấy kết quả làm địa chỉ kế tiếp, rồi ghi lại", chua: "Máy đào kiểu CryptoNight sống nhờ vòng này, nhưng bảng băm hay bộ mô phỏng cũng có khi giống vậy.", nguon: 4 },
  "xor-tai-cho": { thay: "vòng lặp ngắn nạp một byte, xor, ghi lại đúng chỗ đó: kiểu tự giải mã dữ liệu", chua: "Mã hóa, HMAC, xử lý ảnh cũng làm vậy. Không biết dữ liệu ra là gì nếu không chạy.", nguon: 2 },
  "chuoi-dao": { thay: "dữ liệu có chữ của giao thức hay phần mềm đào tiền ảo", chua: "Ví tiền, trang tin, bộ chặn đào cũng chứa chữ này.", nguon: 1 },
  "web-giau": { thay: "dữ liệu có hai mẩu HTML/JavaScript kiểu chèn trang, hoặc một mẩu mà hơn nửa tệp là nó", chua: "Từ điển nén Brotli, trình dịch và trình soạn web chứa sẵn các mẩu này.", nguon: 2 },
  "khoi-mo": { thay: "dữ liệu có khối từ 64 KiB trở lên gần như ngẫu nhiên: đã nén hoặc mã hóa", chua: "Phông chữ, ảnh, bảng số tính sẵn cũng gần ngẫu nhiên.", nguon: 5 },
  "phan-la": { thay: "phần tùy biến có tên không thuộc công cụ nào mình biết", chua: "Máy chạy bỏ qua phần này. Công cụ mới cũng tự đặt tên mới.", nguon: 6 },
};
const DAO = ["stratum+tcp", "stratum+ssl", "mining.subscribe", "mining.authorize", "cryptonight", "coinhive", "xmrig", "minexmr"];
const WEB = ["<script", "<iframe", "document.write", "window.open", "eval(", "atob(", "fromCharCode"];
const PHAN_QUEN = /^(name|producers|target_features|dylink(\.0)?|sourceMappingURL|external_debug_info|build_id|linking|reloc\..*|\.debug_.*|metadata\.code\..*|component-type.*|__wasm_bindgen_unstable)$/;
const CHAY_JS = /run_script|asm_const|eval|new_?no_?args/i;

// Quyền đoán được từ tên nhập. WASI thì theo đặc tả; tên khác chỉ là đoán. / Permissions from import names; only WASI is by spec.
const NHOM_WASI = [[/^path_/, "mở, sửa, xóa tệp trong thư mục được cấp"], [/^sock_/, "mạng"], [/^environ_/, "đọc biến môi trường"], [/^args_/, "đọc tham số dòng lệnh"],
  [/^random_/, "số ngẫu nhiên"], [/^(clock_|poll_|sched_)/, "xem giờ, chờ"], [/^proc_/, "thoát"], [/^fd_/, "đọc ghi luồng đã mở (tệp, màn hình)"]];
const NHOM_TEN = [[CHAY_JS, "chạy JavaScript"], [/sock|connect|accept4|_bind$|listen|sendto|recvfrom|getaddrinfo|fetch|xmlhttp|xhr/i, "mạng"],
  [/__syscall_.*(open|stat|unlink|mkdir|rmdir|rename|getdents|truncate|chmod|chown|link)/, "tệp"], [/document|window_|createElement|innerHTML|cookie|localStorage/i, "trang web (DOM, cookie, kho của trang)"],
  [/random|getEntropy/i, "số ngẫu nhiên"], [/environ/, "đọc biến môi trường"]];
function quyen(x) {
  if ((x.mo === WASI.MODULE || x.mo === "wasi_unstable") && Object.hasOwn(WASI.FUNCS, x.ten)) return { nhom: NHOM_WASI.find(([re]) => re.test(x.ten))[1], chac: true };
  if (x.ten.length <= 2) return { nhom: "không đoán được: tên đã rút gọn", chac: false };
  const g = NHOM_TEN.find(([re]) => re.test(x.ten)); return { nhom: g ? g[1] : "khác", chac: false };
}

// Thuật toán quen nhận qua hằng số trong chuẩn công bố. / Known algorithms, by constants from their published standards.
const HANG = {
  "SHA-256": [0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5], "SHA-1": [0x5a827999, 0x6ed9eba1, 0x8f1bbcdc, 0xca62c1d6], "MD5": [0xd76aa478, 0xe8c7b756, 0x242070db, 0xc1bdceee],
  "BLAKE/SHA-2 (trạng thái đầu)": [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a],
  "Keccak/SHA-3": [0x8000000080008081n, 0x8000000000008009n, 0x800000000000808bn, 0x8000000000008089n],
  "AES (bảng S)": [0x7b777c63, 0xc56f6bf2, 0x2b670130, 0x76abd7fe], "AES (bảng T)": [0xc66363a5, 0xf87c7c84, 0xee777799, 0xf67b7b8d],
};
const TIM_HANG = new Map(), DAU_HANG = [];
for (const [ten, v] of Object.entries(HANG)) {
  const lon = typeof v[0] === "bigint", n = lon ? 8 : 4;
  v.forEach((x, i) => TIM_HANG.set(lon ? BigInt.asIntN(64, x) : x | 0, [ten, i]));
  if (!lon) for (const i of [0, 2]) TIM_HANG.set(BigInt.asIntN(64, BigInt(v[i + 1]) << 32n | BigInt(v[i])), [ten, i, i + 1]);   // hai hằng gộp vào một i64
  for (const le of [true, false]) { const b = Buffer.alloc(n); lon ? (le ? b.writeBigUInt64LE(v[0]) : b.writeBigUInt64BE(v[0])) : le ? b.writeUInt32LE(v[0]) : b.writeUInt32BE(v[0]);
    const sau = Buffer.alloc(n); lon ? (le ? sau.writeBigUInt64LE(v[1]) : sau.writeBigUInt64BE(v[1])) : le ? sau.writeUInt32LE(v[1]) : sau.writeUInt32BE(v[1]); DAU_HANG.push([ten, Buffer.concat([b, sau])]); }
}

// Xor, dịch, xoay (MineSweeper đếm loại này), cả bản SIMD; SIMD xoay bằng shuffle hoặc hai lần dịch.
// Xor, shift, rotate (what MineSweeper counts), SIMD forms included; SIMD rotates with a shuffle or two shifts.
const TRON = new Set(["i32", "i64"].flatMap(t => ["xor", "shl", "shr_u", "rotl", "rotr"].map(k => `${t}.${k}`)).concat("v128.xor", "i32x4.shl", "i32x4.shr_u", "i64x2.shl", "i64x2.shr_u", "i8x16.shuffle"));

const chua = (x, t) => { for (let i = x.indexOf(t); i >= 0; i = x.indexOf(t, i + 1)) { const c = x.charCodeAt(i + t.length); if (!(c >= 48 && c <= 57)) return true; } return false; };   // L1 khác L12 / L1 is not L12

// Ngăn xếp ký hiệu nhỏ, đủ để thấy "ghi lại đúng chỗ vừa nạp". Gặp gì không rõ thì xóa trắng, nên chỉ bỏ sót chứ không bịa.
// A tiny symbolic stack, just enough to see "stores back where it loaded". Anything unclear clears it: it misses, never invents.
function theoDoi() {
  let s = [], xor = null;
  const lay = () => s.pop() || "?";
  return {
    moi() { s = []; },
    buoc(o, at, m) {
      const k = o.ref;
      if (o.imm === "bt" || o.imm === "try" || k === "end" || k === "else") { s = []; return null; }
      if (k === "local.get") s.push("L" + m.a);
      else if (k === "local.tee" || k === "local.set") { const v = lay(), t = "L" + m.a; s = s.map(x => chua(x, t) ? "?" : x); if (k === "local.tee") s.push(v.length < 40 && !chua(v, t) ? v : "?"); }
      else if (k === "i32.const") s.push("C" + m.a);
      else if (k === "i32.add") { const b = lay(), a = lay(); s.push(a.includes("?") || b.includes("?") || a.length + b.length > 30 ? "?" : `(${a}+${b})`); }
      else if (k === "i32.load8_u" || k === "i32.load8_s") { const a = lay(); s.push(a.includes("?") || a.length > 200 ? "?" : `[${a}@${m.a2}]`); }
      else if (k === "i32.xor") { const b = lay(), a = lay(), n = [a, b].find(x => x[0] === "["); s.push(n ? "^" + n : "?"); xor = at; }
      else if (k === "i32.store8") { const v = lay(), a = lay(); if (v === `^[${a}@${m.a2}]` && !a.includes("?")) return xor; }
      else if (o.pop) { for (let i = 0; i < o.pop.length; i++) lay(); for (let i = 0; i < o.push.length; i++) s.push("?"); }
      else s = [];
      if (s.length > 64) s = s.slice(-32);
      return null;
    },
  };
}

function entropy(b) { const c = new Uint32Array(256); for (const x of b) c[x]++; let e = 0; for (const n of c) if (n) e -= n / b.length * Math.log2(n / b.length); return e; }

function soi(b) {
  const dau = [], soDau = {}, them = (ma, x) => { soDau[ma] = (soDau[ma] || 0) + 1; if (soDau[ma] <= 1000) dau.push({ ma, ...x }); };
  const goi = new Map(), quen = new Map(), thay = new Map(), dem = new Map(), sx = theoDoi();
  let F, vong;
  const r = doc(b, {
    ham(i, at) { F = { i, at, n: 0, that: 0, tron: 0, dauTron: 0, mat: 0, dauMat: 0, xor: false, so: null }; vong = []; sx.moi(); dem.set(i, F.dem = { tron: 0, n: 0, vong: false }); },
    lenh(o, at, m, sau) {
      F.n++; F.dem.n++; if (loai(o) === 8) F.dem.tron++; else if (o.ref === "loop") F.dem.vong = true;
      if (!o.ref.startsWith("local.")) F.that++;                  // dời biến cục bộ không phải việc thật, số này tùy trình dịch
      if (TRON.has(o.ref)) { if (!F.tron++) F.dauTron = { at, o }; }
      const v = vong[vong.length - 1];
      if (o.ref === "loop") vong.push({ sau, tu: F.n, xor: null });
      else if (o.ref === "end") { if (v && v.sau > sau) { vong.pop(); if (v.xor && !F.xor && F.n - v.tu <= NGUONG.vongXor) { F.xor = true; them("xor-tai-cho", { ham: F.i, at: v.xor.at, lenh: "@115", ref: "i32.xor", them: `vòng ${F.n - v.tu} lệnh, ghi lại ở byte ${v.xor.ghi}` }); } } }
      else if (o.ref === "call") { const g = goi.get(m.a); if (g) g.n++; else if (goi.size < TRAN.muc) goi.set(m.a, { n: 1, at }); }
      else if (o.imm === "i32" || o.imm === "i64") { const h = TIM_HANG.get(m.a); if (h) { let t = thay.get(h[0]); if (!t) thay.set(h[0], t = { co: new Set(), at }); for (let j = 1; j < h.length; j++) t.co.add(h[j]); if (t.co.size === 4 && !quen.has(h[0])) quen.set(h[0], { at: t.at, ham: F.i }); } }
      else if (o.ref === "i32.and" && F.so === 0x1FFFF0) { if (!F.mat++) F.dauMat = at; }
      F.so = o.imm === "i32" ? m.a : null;
      const x = sx.buoc(o, at, m);
      if (x && v) v.xor = { at: x, ghi: at };
    },
    xong(i) {
      if (F.tron >= NGUONG.tronBit && F.tron / F.that >= NGUONG.tiLeTron) them("tron-bit", { ham: i, at: F.dauTron.at, lenh: F.dauTron.o.at, ref: F.dauTron.o.ref, them: `${F.tron}/${F.that} lệnh` });
      if (F.mat >= NGUONG.matNa) them("mat-na-2mb", { ham: i, at: F.dauMat, lenh: "@113", ref: "i32.and", them: `${F.mat} lần` });
    },
  });

  const vn = vongNhay(b, r, dem); r.vongHet = vn.het;
  for (const x of vn.vong) them("vong-nhay", { ham: x.ham, at: x.at, lenh: `@${b[x.at]}`, ref: "đọc", them: `${x.co < 0 ? "không rõ cỡ vùng" : `vùng khoảng ${so(Math.round((x.co + 1) / 1024))} KiB`}, đọc ${x.doc} chỗ, ghi ${x.ghi} chỗ` });

  const nhap = r.nhap.filter(x => x.loai === 0).map(x => ({ ...x, ...quyen(x), goi: goi.get(x.i) || null }));
  for (const x of nhap) if (x.nhom === "chạy JavaScript") them("chay-js", { at: x.goi ? x.goi.at : x.at, lenh: x.goi ? "@16" : "@0:3", ref: x.goi ? "call" : "nhập", them: `${x.mo}.${x.ten}, ${x.goi ? `gọi thẳng ${x.goi.n} chỗ` : "không chỗ nào gọi thẳng"}` });

  const web = [];
  r.duLieu.forEach((d, k) => {
    const v = b.subarray(d.tu, d.den), cho = { lenh: "@0:11", ref: `đoạn dữ liệu ${k}` };
    for (const t of DAO) { const i = v.indexOf(t); if (i >= 0) them("chuoi-dao", { ...cho, at: d.tu + i, them: `"${t}"` }); }
    for (const t of WEB) { const i = v.indexOf(t), tron = v.length * 2 > b.length, cu = web.find(w => w.t === t); if (i >= 0 && (!cu || tron && !cu.tron)) Object.assign(cu || web[web.push({}) - 1], { ...cho, t, at: d.tu + i, tron }); }
    for (const [ten, mau] of DAU_HANG) if (!quen.has(ten)) { const i = v.indexOf(mau); if (i >= 0) quen.set(ten, { at: d.tu + i, ham: null }); }
    let chuoi = 0;
    for (let i = 0; i + NGUONG.khoi <= v.length; i += NGUONG.khoi) {
      chuoi = entropy(v.subarray(i, i + NGUONG.khoi)) > NGUONG.entropy ? chuoi + NGUONG.khoi : 0;
      if (chuoi === NGUONG.khoiMo) them("khoi-mo", { ...cho, at: d.tu + i + NGUONG.khoi - NGUONG.khoiMo, them: `${v.length} byte cả đoạn` });
    }
  });
  // Một mẩu cũng đủ khi hơn nửa tệp là đoạn chứa nó: tệp chỉ để chở trang. / One snippet is enough when that segment is over half the file.
  if (web.length >= 2 || web.some(w => w.tron)) for (const { t, tron, ...w } of web) them("web-giau", { ...w, them: `"${t}"` });
  for (const p of r.phan) if (p.id === 0 && p.ten !== undefined && !PHAN_QUEN.test(p.ten)) them("phan-la", { at: p.at, lenh: null, ref: `phần tùy biến "${p.ten}"`, them: `${p.co} byte` });

  const thuTu = Object.keys(DAU);
  dau.sort((x, y) => thuTu.indexOf(x.ma) - thuTu.indexOf(y.ma) || x.at - y.at);
  for (const x of dau) if (x.ham !== undefined && r.tenHam.has(x.ham)) x.tenHam = r.tenHam.get(x.ham);
  return { ...r, nhap, dau, soDau, quen: [...quen].map(([ten, x]) => ({ ten, ...x })) };
}

// Chữ trong tệp lạ có thể chứa mã điều khiển màn hình hay chữ đảo chiều: chỉ in chữ, số, dấu thường.
// Text from the file may carry terminal escapes or bidi tricks: print plain characters only.
const sach = (s, n = 80) => { const t = String(s).replace(/[^\p{L}\p{N}\p{P}\p{S} ]/gu, c => `\\u{${c.codePointAt(0).toString(16)}}`); return t.length > n ? t.slice(0, n) + "…" : t; };
const so = n => String(n).replace(/\B(?=(\d{3})+$)/g, " ");

function baoCao(b, ten, tiLe) {
  const r = soi(b), o = [], p = s => o.push(s);
  p(`${sach(ten)}: ${so(b.length)} byte, sha256 ${crypto.createHash("sha256").update(b).digest("hex")}`);
  p(`Đọc được ${so(r.docTron)}/${so(r.than)} hàm, ${so(r.soLenh)} lệnh${r.sau2 ? `, trong đó ${so(r.sau2)} lệnh sau WebAssembly 2.0 (chưa có mã @, chỉ bước qua)` : ""}.`);
  if (r.soHong) { p(`\nHỎNG HOẶC KHÔNG ĐỌC ĐƯỢC (${r.soHong} chỗ), phần này chưa được soi:`); for (const h of r.hong.slice(0, 5)) p(`  byte ${h.at}: ${sach(h.msg)}`); }
  p("\nQuyền nó đòi (hàm nhập). WASI đúng theo đặc tả; tên khác chỉ đoán, vì tên do tệp tự ghi:");
  const nhom = new Map(); for (const x of r.nhap) { const k = x.nhom + (x.chac ? "" : " (đoán)"); (nhom.get(k) || nhom.set(k, []).get(k)).push(x); }
  if (!nhom.size) p("  không nhập hàm nào: tự nó không đụng được gì ngoài bộ nhớ của nó");
  for (const [k, v] of nhom) p(`  ${k}: ${v.slice(0, 6).map(x => sach(x.ten, 40)).join(", ")}${v.length > 6 ? ` và ${v.length - 6} hàm nữa` : ""}`);
  if (r.khoiDong) p(`Tự chạy hàm ${r.khoiDong.i} ngay khi nạp (@0:8, byte ${r.khoiDong.at})${tiLe ? `; ${tiLe.khoiDong.giuRieng.join("/")} gói lành cũng vậy` : ""}.`);
  if (r.quen.length) p(`Nhận ra qua hằng số: ${r.quen.map(q => `${q.ten} (byte ${q.at})`).join(", ")}.`);
  p(`\nDấu hiệu (lý do để xem, không phải kết luận): ${r.dau.length ? "" : "không thấy. Không thấy không có nghĩa là an toàn."}`);
  for (const ma of Object.keys(DAU)) {
    const v = r.dau.filter(x => x.ma === ma); if (!v.length) continue;
    p(`\n[${ma}] ${DAU[ma].thay}`);
    for (const x of v.slice(0, 5)) p(`  byte ${x.at}: ${x.lenh ? x.lenh + " " : ""}${sach(x.ref)}${x.ham !== undefined ? `, hàm ${x.ham}${x.tenHam ? ` (${sach(x.tenHam, 60)})` : ""}` : ""}; ${sach(x.them, 120)}`);
    if (r.soDau[ma] > 5) p(`  và ${r.soDau[ma] - 5} chỗ nữa (--json để xem hết)`);
    p(`  Chưa chứng minh gì: ${DAU[ma].chua}${tiLe ? ` Cũng báo ở ${tiLe[ma].giuRieng.join("/")} gói lành.` : ""}`);
  }
  if (r.soDau["tron-bit"] && !["vong-nhay", "mat-na-2mb", "chuoi-dao"].some(k => r.soDau[k])) p("\nHàm trộn bit thì có, nhưng không thấy vòng nhảy trong vùng nhớ lớn hay chữ của phần mềm đào: giống mã hóa, băm, nén thường hơn là máy đào. Chưa phải bằng chứng.");
  if (!r.vongHet) p("\nCó vòng lặp quá lớn, chưa tìm hết vòng nhảy.");
  const t = r.theo = theo(b, r), chac = t.dong.filter(x => x.chac), yeu = t.dong.filter(x => !x.chac);
  p(`\nDòng dữ liệu, từ nơi lấy vào tới nơi gửi ra: ${t.chay ? t.dong.length ? "" : "không thấy." : "không xét, vì tệp không nhập đủ cả hai loại hàm đó (hoặc tên đã rút gọn)."}`);
  for (const [k, v, n] of [["Chắc", chac, 8], ["Có thể (qua con trỏ hay vùng nhớ không rõ, hay báo dư)", yeu, 4]]) if (v.length) {
    p(`  ${k}, ${v.length} đường:`);
    for (const x of v.slice(0, n)) p(`    ${sach(x.tu)} (byte ${x.tuAt}, hàm ${x.tuHam}) tới ${sach(x.toi)} (${sach(x.ten, 40)}, byte ${x.toiAt}, hàm ${x.toiHam})`);
    if (v.length > n) p(`    và ${v.length - n} đường nữa (--json để xem hết)`);
  }
  if (t.chay && (!t.het || t.khongTheo)) p(`  Chưa theo hết${t.het ? "" : ": tệp lớn, hết ngân sách"}${t.khongTheo ? `, ${t.khongTheo} hàm có lệnh không theo được` : ""}. Có thể sót.`);
  if (t.dong.length) p("  Chưa chứng minh gì: chương trình in ra màn hình thứ nó vừa đọc cũng có dạng này. Đáng xem nhất là khi nơi tới là mạng hay JavaScript.");
  if (r.dau.length || t.dong.length) p("\nXem mã quanh một chỗ: thêm --xem <byte>");
  return { chu: o.join("\n"), r };
}

// Mã @ quanh một byte: giữ 12 lệnh trước, in tới 12 lệnh sau. / The @ code around a byte.
function xem(b, dich) {
  const o = []; let F, truoc = [], con = -1;
  doc(b, {
    ham(i) { F = i; truoc = []; if (con >= 0) con = -2; },
    lenh(l, at, m, sau) {
      if (con === -2 || (con === -1 && at + 200000 < dich)) return;
      const dong = `${at === dich ? ">" : " "} ${String(at).padStart(8)}  ${"  ".repeat(Math.max(0, Math.min(sau - 1, 12)))}${l.at || `(sau 2.0) ${l.ref}`}${m.a !== undefined ? " " + (m.a < 0 && /^(bt|rt|try)$/.test(l.imm) ? m.a + 128 : m.a) : ""}${m.a2 !== undefined ? " " + m.a2 : ""}${l.at ? "  # " + l.ref : ""}`;
      if (con >= 0) { o.push(dong); if (!con--) con = -2; }
      else if (m.p > dich) { if (at <= dich) { o.push(`hàm ${F}`, ...truoc, dong); con = 11; } else con = -2; }
      else { truoc.push(dong); if (truoc.length > 12) truoc.shift(); }
    },
  });
  return o.length ? o.join("\n") : `Byte ${dich} không nằm trong mã của hàm nào.`;
}

function nap(tep) {
  const st = fs.statSync(tep);
  if (!st.isFile()) throw new Error("không phải tệp thường");           // FIFO, /dev/zero... đọc mãi không hết
  if (st.size > TRAN.tep) throw new Error(`tệp ${so(st.size)} byte, quá trần ${so(TRAN.tep)}`);
  return fs.readFileSync(tep);
}

module.exports = { soi, baoCao, xem, nap, sach, DAU, NGUONG };

if (require.main === module) {
  const av = process.argv.slice(2), i = av.indexOf("--xem"), vt = i >= 0 ? Number(av.splice(i, 2)[1]) : null;
  const json = av.includes("--json"), tep = av.find(x => x !== "--json");
  if (!tep || (vt !== null && !Number.isSafeInteger(vt))) { console.error("Dùng: node soi-tep/soi.js tep.wasm [--json] [--xem byte]"); process.exit(1); }
  try {
    const b = nap(tep);
    if (vt !== null) console.log(xem(b, vt));
    else {
      const tl = path.join(__dirname, "ti-le.json"), { chu, r } = baoCao(b, path.basename(tep), fs.existsSync(tl) ? JSON.parse(fs.readFileSync(tl, "utf8")) : null);
      console.log(json ? JSON.stringify({ ...r, tenHam: undefined }, null, 1) : chu);
      process.exitCode = r.soHong ? 1 : 0;
    }
  } catch (e) { console.error("Lỗi: " + sach(e.message, 200)); process.exitCode = 1; }
}
