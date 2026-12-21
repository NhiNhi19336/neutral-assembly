// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Bộ nạp: đọc tệp .wasm (do bộ ghép @_x sinh ra), kiểm nó nằm trong tập lõi Verilog chạy được, dựng ROM (đúng byte thân
// hàm), bảng hàm, bộ nhớ đầu; ghi các tệp hex cho verilog/tb.v. Ngoài tập thì báo lý do, không đoán.
// Loader: reads a .wasm file (made by the @_x assembler), checks it is inside the subset the Verilog core runs, builds
// the ROM (the function body bytes as they are), the function table and the initial memory; writes hex files for
// verilog/tb.v. Anything outside the subset is refused with a reason, never guessed.
"use strict";
const fs = require("fs"), path = require("path");

const ROM_MAX = 1 << 16, MEM_MAX = 1 << 16, NF_MAX = 1 << 8;
// Loại toán hạng, khớp hàm ikind trong loi.v / immediate kind, same as ikind in loi.v
function ikind(o) {
  if ([0x00, 0x01, 0x05, 0x0b, 0x0f, 0x1a, 0x1b].includes(o)) return 0;
  if ([0x02, 0x03, 0x04].includes(o)) return 3;
  if ([0x0c, 0x0d, 0x10, 0x20, 0x21, 0x22].includes(o)) return 1;
  if (o === 0x41) return 2;
  if ([0x28, 0x2c, 0x2d, 0x2e, 0x2f, 0x36, 0x3a, 0x3b].includes(o)) return 4;
  if ((o >= 0x45 && o <= 0x4f) || (o >= 0x67 && o <= 0x78) || o === 0xc0 || o === 0xc1) return 0;
  return 7;
}

function load(bytes) {
  const b = Uint8Array.from(bytes);
  let p = 0;
  const no = why => { throw new Error("ngoài tập lõi Verilog / outside the Verilog subset: " + why); };
  const u8 = () => { if (p >= b.length) no("tệp cụt / truncated"); return b[p++]; };
  const uleb = () => { let r = 0, s = 0, x; do { x = u8(); r += (x & 0x7f) * 2 ** s; s += 7; } while (x & 0x80); return r; };
  const sleb = () => { let r = 0n, s = 0n, x; do { x = u8(); r |= BigInt(x & 0x7f) << s; s += 7n; } while (x & 0x80); if (x & 0x40) r -= 1n << s; return r; };
  if (u8() !== 0 || u8() !== 0x61 || u8() !== 0x73 || u8() !== 0x6d || u8() !== 1 || u8() || u8() || u8()) no("không phải .wasm bản 1 / not a version-1 .wasm");
  const types = [], funcs = [], exports = {}, fns = [], rom = [], mem = [];
  let pages = 0;
  while (p < b.length) {
    const id = u8(), size = uleb(), end = p + size;
    if (id === 0 || id === 12) { p = end; continue; }                       // tên, đếm dữ liệu / custom, data count
    if (id === 1) for (let n = uleb(); n--;) {
      if (u8() !== 0x60) no("kiểu không phải hàm / non-function type");
      const np = uleb(); for (let i = 0; i < np; i++) if (u8() !== 0x7f) no("tham số không phải i32 / non-i32 parameter");
      const nr = uleb(); for (let i = 0; i < nr; i++) if (u8() !== 0x7f) no("kết quả không phải i32 / non-i32 result");
      if (nr > 1) no("nhiều kết quả / multiple results");
      types.push({ np, nr });
    } else if (id === 3) for (let n = uleb(); n--;) funcs.push(uleb());
    else if (id === 5) {
      if (uleb() !== 1) no("số bộ nhớ khác 1 / memory count is not 1");
      const fl = u8(); pages = uleb(); if (fl & 1) uleb(); if (fl & ~1) no("bộ nhớ dùng chung hoặc 64 bit / shared or 64-bit memory");
      if (pages * 65536 > MEM_MAX) no(`bộ nhớ ${pages} trang, lõi có ${MEM_MAX} byte / memory too large`);
    } else if (id === 7) for (let n = uleb(); n--;) {
      const len = uleb(); const name = Buffer.from(b.subarray(p, p + len)).toString("utf8"); p += len;
      const kind = u8(), idx = uleb(); if (kind === 0) exports[name] = idx;      // chỉ xuất hàm / function exports only
    } else if (id === 10) {
      const n = uleb(); if (n !== funcs.length) no("số thân hàm khác số hàm / body count mismatch");
      for (let f = 0; f < n; f++) {
        const sz = uleb(), fe = p + sz; let nl = 0;
        for (let g = uleb(); g--;) { nl += uleb(); if (u8() !== 0x7f) no("biến cục bộ không phải i32 / non-i32 local"); }
        const start = rom.length;
        let depth = 0;
        while (p < fe) {                                                       // đi hết thân, kiểm từng lệnh / walk the body, check each op
          const at = p, o = u8(), k = ikind(o);
          if (k === 7) no(`mã lệnh 0x${o.toString(16)} (@${o}) ở hàm ${f}`);
          if (k === 3) { const t = u8(); if (t !== 0x40 && t !== 0x7f) no(`kiểu khối 0x${t.toString(16)} ở hàm ${f}`); depth++; }
          if (k === 1) { const v = uleb(); if (o === 0x10 && v >= funcs.length) no("gọi hàm nhập / call to an import"); }
          if (k === 2) sleb();
          if (k === 4) { uleb(); uleb(); }
          if (o === 0x0b) depth--;
          for (let i = at; i < p; i++) rom.push(b[i]);
        }
        if (depth !== -1 || rom[rom.length - 1] !== 0x0b) no(`thân hàm ${f} không cân khối / unbalanced body`);
        const t = types[funcs[f]];
        fns.push({ start, np: t.np, nl, nr: t.nr });
      }
    } else if (id === 11) for (let n = uleb(); n--;) {
      if (uleb() !== 0) no("đoạn dữ liệu không phải dạng 0 / data segment not of form 0");
      if (u8() !== 0x41) no("độ lệch dữ liệu không phải i32.const / data offset is not i32.const");
      const off = Number(BigInt.asUintN(32, sleb())); if (u8() !== 0x0b) no("độ lệch dữ liệu / data offset");
      const len = uleb(); if (off + len > pages * 65536) no("dữ liệu ngoài bộ nhớ / data out of bounds");
      for (let i = 0; i < len; i++) mem[off + i] = b[p++];
    } else no(`phần ${id} (nhập, bảng, biến toàn cục, khởi động, phần tử) / section ${id}`);
    if (p !== end) no(`phần ${id} dài sai / section ${id} has a wrong length`);
  }
  if (rom.length > ROM_MAX) no("ROM quá lớn / ROM too large");
  if (fns.length > NF_MAX) no("quá nhiều hàm / too many functions");
  return { rom, fns, memLimit: pages * 65536, mem, exports };
}
module.exports = { load, ikind };

// Ghi các tệp hex cho tb.v / write the hex files for tb.v. calls: [{fn: chỉ số / index, args: [số u32 / u32]}]
function writeHex(dir, mod, calls) {
  const h = (v, w) => (v >>> 0).toString(16).padStart(w, "0");
  fs.writeFileSync(path.join(dir, "rom.hex"), mod.rom.map(x => h(x, 2)).join("\n") + "\n");
  fs.writeFileSync(path.join(dir, "fn.hex"), (mod.fns.length ? mod.fns.flatMap(f => [f.start, f.np, f.nl, f.nr]) : [0]).map(x => h(x, 8)).join("\n") + "\n");
  fs.writeFileSync(path.join(dir, "info.hex"), [mod.memLimit, mod.fns.length, 0, 0].map(x => h(x, 8)).join("\n") + "\n");
  const m = Array.from({ length: Math.max(1, mod.mem.length) }, (_, i) => mod.mem[i] || 0);
  fs.writeFileSync(path.join(dir, "mem.hex"), m.map(x => h(x, 2)).join("\n") + "\n");
  const c = [calls.length]; for (const x of calls) c.push(x.fn, x.args.length, ...x.args);
  fs.writeFileSync(path.join(dir, "calls.hex"), c.map(x => h(x, 8)).join("\n") + "\n");
}
module.exports.writeHex = writeHex;
