// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Chạy cùng bộ bài .wasm trên một máy WebAssembly và so với Node. Không thư viện ngoài.
// Runs the same .wasm cases on one WebAssembly runtime and compares with Node. No dependencies.
//   node tools/chay-o-dau/kiem.js dung <thư-mục>          ghép vi-du/*.lenh ra <thư-mục>/*.wasm
//   node tools/chay-o-dau/kiem.js <máy> <thư-mục> [lệnh]   máy: node deno bun wasmtime wasmer wasmedge wasm3 wasm3-chu
// wasm3-chu = chương trình C nhỏ nhúng wasm3 (wasm3-chu.c): giữ trạng thái giữa các lần gọi, tự đưa hàm nhập.
// Máy không phải JS còn chạy một bài cố ý hỏng (fib 11 so với fib 10 của Node): bài đó phải ra SAI, không thì thoát 1.
// Kết quả: ĐÚNG (giống Node), SAI (chạy nhưng khác Node), KHÔNG CHẠY (máy báo lỗi hoặc không có tính năng),
// KHÔNG ÁP DỤNG (máy dòng lệnh không gọi nhiều hàm trên một bản chạy được). Thoát 1 nếu có SAI.
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const goc = path.join(__dirname, '..', '..');
const baiTep = path.join(__dirname, 'bai.json');
const jsTep = path.join(__dirname, 'chay-js.mjs');
const ds = JSON.parse(fs.readFileSync(baiTep, 'utf8')).bai;
const [may, thuMuc, lenhRieng] = process.argv.slice(2);

const chay = (lenh, doi) => {
  const r = spawnSync(lenh, doi, { encoding: 'utf8', timeout: 30000 });
  return { ma: r.status, ra: r.stdout || '', loi: (r.stderr || '') + (r.error ? String(r.error.message) : '') };
};
const dongDau = (s) => (s.split('\n').map((x) => x.trim()).find(Boolean) || '').slice(0, 120);

if (may === 'dung') {
  fs.mkdirSync(thuMuc, { recursive: true });
  for (const tep of new Set(ds.map((b) => b.tep))) {
    const r = chay(process.execPath, [path.join(goc, 'lenh.js'), 'ghep', path.join(goc, 'vi-du', tep + '.lenh'), '-o', path.join(thuMuc, tep + '.wasm')]);
    if (r.ma !== 0) { console.error(`ghép hỏng ${tep}: ${dongDau(r.loi)}`); process.exit(1); }
  }
  console.log(`đã ghép ${new Set(ds.map((b) => b.tep)).size} tệp .wasm vào ${thuMuc}`);
  process.exit(0);
}

const JS = { node: [process.execPath], deno: ['deno', 'run', '-A'], bun: ['bun'] };
const CLI = {
  wasmtime: { goi: (f, h, d) => ['run', '--invoke', h, f, ...d], wasi: (f, d) => ['run', f, ...d] },
  wasmer: { goi: (f, h, d) => ['run', '--invoke', h, f, ...d], wasi: (f, d) => ['run', f, ...d] },
  wasmedge: { goi: (f, h, d) => ['--reactor', f, h, ...d], wasi: (f, d) => [f, ...d] },
  wasm3: { goi: (f, h, d) => ['--func', h, f, ...d], wasi: (f, d) => [f, ...d] },
};
const CHU = may === 'wasm3-chu';
if (!JS[may] && !CLI[may] && !CHU) { console.error('máy lạ: ' + may); process.exit(2); }

// Mẫu: Node chạy chay-js.mjs.
const jsChay = (lenh, them) => { const [l, ...a] = lenh; return chay(l, [...a, jsTep, baiTep, thuMuc, ...them]); };
const mau = JSON.parse(jsChay(JS.node, []).ra);
const mauWasi = {};
for (const b of ds.filter((x) => x.kieu === 'wasi')) mauWasi[b.ten] = jsChay(JS.node, ['wasi', b.ten]);

// So số: bỏ "Result:", đuôi kiểu (:i32, i64...), lấy các số; số nguyên so bằng BigInt, số thực so bằng Number.
const laySo = (s) => s.replace(/Result:/gi, ' ').replace(/:?\b[if](32|64)\b/g, ' ').match(/-?\d+(\.\d+)?(e[-+]?\d+)?/gi) || [];
const so1 = (x, y) => (/^-?\d+$/.test(x) && /^-?\d+$/.test(y) ? BigInt(x) === BigInt(y) : /^-?[\d.e+-]+$/i.test(x) && /^-?[\d.e+-]+$/i.test(y) ? Number(x) === Number(y) : x === y);
const bang = (a, b) => a.length === b.length && a.every((x, i) => so1(x, b[i]));
// Chương trình chủ C: gọi wasm3-chu với các bước, cách nhau bằng "/".
const chuDoi = (b, buoc) => [path.join(thuMuc, b.tep + '.wasm'), ...(b.nhap ? ['--nhap'] : []), ...buoc.flatMap(([h, ...a], i) => [...(i ? ['/'] : []), h, ...a.map((x) => (x && typeof x === 'object' ? 'ref:' + x.ref : String(x)))])];
const boDong = (s, b) => (b.bo_dong_dau ? s.split('\n').slice(1).join('\n') : s);

const kq = [];
const ghi = (b, trangThai, chiTiet) => kq.push({ ten: b.ten, thu: b.thu, trangThai, chiTiet });

let jsRa = null;
if (JS[may]) {
  const lenh = lenhRieng ? lenhRieng.split(' ') : JS[may];
  const r = jsChay(lenh, []);
  try { jsRa = JSON.parse(r.ra); } catch { jsRa = { _loi: dongDau(r.loi) || 'không chạy được' }; }
}
for (const b of ds) {
  const f = path.join(thuMuc, b.tep + '.wasm');
  if (CHU) {
    if (b.kieu === 'wasi') { ghi(b, 'KHÔNG ÁP DỤNG', 'chương trình chủ không nối WASI; WASI đã thử ở wasm3 dòng lệnh'); continue; }
    const r = chay(lenhRieng || 'wasm3-chu', chuDoi(b, b.kieu === 'goi' ? [[b.ham, ...b.doi]] : b.buoc));
    const v = r.ra.trim().split(/\s+/).filter(Boolean);
    if (r.ma !== 0) ghi(b, 'KHÔNG CHẠY', dongDau(r.loi).replace(/^LỖI: /, '') || `mã thoát ${r.ma}`);
    else if (bang(v, mau[b.ten].split(' '))) ghi(b, 'ĐÚNG', v.join(' '));
    else ghi(b, 'SAI', `${v.join(' ')}; Node: ${mau[b.ten]}`);
    continue;
  }
  if (b.kieu === 'wasi') {
    const m = mauWasi[b.ten];
    const r = JS[may] ? jsChay(lenhRieng ? lenhRieng.split(' ') : JS[may], ['wasi', b.ten]) : chay(lenhRieng || may, CLI[may].wasi(f, b.doi));
    if (r.ma === m.ma && boDong(r.ra, b) === boDong(m.ra, b)) ghi(b, 'ĐÚNG', `mã thoát ${r.ma}`);
    else if (!r.ra.trim()) ghi(b, 'KHÔNG CHẠY', dongDau(r.loi) || `mã thoát ${r.ma}`);
    else ghi(b, 'SAI', `ra ${JSON.stringify(r.ra.slice(0, 60))}, mã ${r.ma}; Node: ${JSON.stringify(m.ra.slice(0, 60))}, mã ${m.ma}`);
    continue;
  }
  if (JS[may]) {
    const v = jsRa[b.ten];
    if (v === undefined) ghi(b, 'KHÔNG CHẠY', jsRa._loi || 'không có kết quả');
    else if (v === mau[b.ten]) ghi(b, 'ĐÚNG', v);
    else if (v.startsWith('LỖI')) ghi(b, 'KHÔNG CHẠY', v.slice(5, 125));
    else ghi(b, 'SAI', `${v}; Node: ${mau[b.ten]}`);
    continue;
  }
  if (b.kieu !== 'goi') { ghi(b, 'KHÔNG ÁP DỤNG', 'cần gọi nhiều hàm trên một bản chạy hoặc hàm nhập'); continue; }
  const r = chay(lenhRieng || may, CLI[may].goi(f, b.ham, b.doi.map(String)));
  // wasm3 in "Result: ..." ra stderr; các máy khác in ra stdout.
  const ketQua = laySo(r.ra).length ? r.ra : r.loi.split('\n').filter((x) => /^Result:/i.test(x)).join('\n');
  const so = laySo(ketQua), soMau = mau[b.ten].split(' ');
  if (r.ma !== 0 || so.length === 0) ghi(b, 'KHÔNG CHẠY', dongDau(r.loi) || dongDau(r.ra) || `mã thoát ${r.ma}`);
  else if (bang(so, soMau)) ghi(b, 'ĐÚNG', so.join(' '));
  else ghi(b, 'SAI', `${so.join(' ')}; Node: ${mau[b.ten]}`);
}

// Bài cố ý hỏng: chạy fib(11) trên chính máy này, so với fib(10) của Node. Phải ra khác, không thì bộ so hỏng.
let tuKiem = '';
if (!JS[may]) {
  const b = ds.find((x) => x.ten === 'fib');
  const r = CHU ? chay(lenhRieng || 'wasm3-chu', chuDoi(b, [[b.ham, '11']])) : chay(lenhRieng || may, CLI[may].goi(path.join(thuMuc, b.tep + '.wasm'), b.ham, ['11']));
  const ra = CHU ? r.ra.trim().split(/\s+/).filter(Boolean) : laySo(laySo(r.ra).length ? r.ra : r.loi.split('\n').filter((x) => /^Result:/i.test(x)).join('\n'));
  if (r.ma === 0 && ra.length && bang(ra, mau.fib.split(' '))) { console.error('TỰ KIỂM HỎNG: bài cố ý hỏng (fib 11) lại được tính là đúng'); process.exit(1); }
  tuKiem = r.ma === 0 && ra.length ? '; bài cố ý hỏng (fib 11 so với fib 10) bị bắt' : '; bài cố ý hỏng không chạy được nên không tự kiểm';
}
const dem = (t) => kq.filter((x) => x.trangThai === t).length;
const tom = `${may}: ${dem('ĐÚNG')} đúng, ${dem('SAI')} sai, ${dem('KHÔNG CHẠY')} không chạy, ${dem('KHÔNG ÁP DỤNG')} không áp dụng (tổng ${kq.length})${tuKiem}`;
const dong = kq.map((x) => `${x.ten} | ${x.thu} | ${x.trangThai} | ${x.chiTiet}`);
console.log(dong.join('\n') + '\n' + tom);
if (process.env.GITHUB_STEP_SUMMARY) {
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### ${tom}\n\n| bài | thử | kết quả | chi tiết |\n|---|---|---|---|\n` +
    kq.map((x) => `| ${x.ten} | ${x.thu} | ${x.trangThai} | ${String(x.chiTiet).replace(/\|/g, '/')} |`).join('\n') + '\n');
}
process.exit(dem('SAI') ? 1 : 0);
