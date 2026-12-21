// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Chạy các bài trong bai.json trên máy JavaScript (Node, Deno, Bun), chỉ dùng node:fs, node:process, node:wasi.
// Runs bai.json cases on a JavaScript runtime (Node, Deno, Bun) using only node:fs, node:process, node:wasi.
//   chay-js.mjs <bai.json> <thư-mục-wasm>          in JSON kết quả các bài goi/chuoi
//   chay-js.mjs <bai.json> <thư-mục-wasm> wasi <tên>  chạy một chương trình WASI, mã thoát là mã của chương trình
import fs from 'node:fs';
import process from 'node:process';

const [baiTep, thuMuc, che, ten] = process.argv.slice(2);
const ds = JSON.parse(fs.readFileSync(baiTep, 'utf8')).bai;
const nap = (tep) => new WebAssembly.Module(fs.readFileSync(`${thuMuc}/${tep}.wasm`));

const hien = (v, tenRef) => {
  if (v === undefined) return null;
  if (Array.isArray(v)) return v.map((x) => hien(x, tenRef)).join(' ');
  if (v === null) return 'null';
  if (typeof v === 'object') return 'ref:' + (tenRef.get(v) ?? '?');
  return String(v);
};

if (che === 'wasi') {
  const b = ds.find((x) => x.ten === ten);
  const { WASI } = await import('node:wasi');
  const wasi = new WASI({ version: 'preview1', args: [b.tep + '.wasm', ...b.doi], env: {}, returnOnExit: true });
  const inst = new WebAssembly.Instance(nap(b.tep), { wasi_snapshot_preview1: wasi.wasiImport });
  const ma = wasi.start(inst);
  process.exit(ma ?? 0);
}

const ra = {};
for (const b of ds) {
  if (b.kieu === 'wasi') continue;
  try {
    const goiNgoai = [];
    const nhap = b.nhap ? { moi: { in_so: (x) => { goiNgoai.push(x); } } } : {};
    const e = new WebAssembly.Instance(nap(b.tep), nhap).exports;
    const refs = new Map(), tenRef = new Map();
    const doi = (a) => a.map((x) => {
      if (x && typeof x === 'object' && 'ref' in x) {
        if (!refs.has(x.ref)) { const o = { ten: x.ref }; refs.set(x.ref, o); tenRef.set(o, x.ref); }
        return refs.get(x.ref);
      }
      return x;
    });
    const buoc = b.kieu === 'goi' ? [[b.ham, ...b.doi]] : b.buoc;
    const kq = [];
    for (const [h, ...a] of buoc) {
      // Tham số i64 phải là BigInt trong JS; thử số thường trước, lỗi kiểu thì đổi sang BigInt.
      let v;
      try { v = e[h](...doi(a)); } catch (err) {
        if (!(err instanceof TypeError)) throw err;
        v = e[h](...doi(a).map((x) => (typeof x === 'number' ? BigInt(x) : x)));
      }
      const s = hien(v, tenRef);
      if (s !== null) kq.push(s);
    }
    if (b.nhap) kq.push('in_so=' + goiNgoai.join(','), 'dem=' + e.dem.value);
    ra[b.ten] = kq.join(' ');
  } catch (err) {
    ra[b.ten] = 'LỖI: ' + String(err && err.message || err).split('\n')[0];
  }
}
process.stdout.write(JSON.stringify(ra) + '\n');
