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

const ROM_MAX = 1 << 16, MEM_MAX = 1 << 16, NF_MAX = 1 << 8, TB_MAX = 1 << 8, TY_MAX = 1 << 8;
const NULL = 0xffffffff;
// Loại toán hạng, khớp hàm ikind trong loi.v / immediate kind, same as ikind in loi.v
// Lệnh dùng i64, khớp op64 trong loi.v; bản lõi chỉ i32 (ATX_CHI_I32) coi là ngoài tập.
// Ops that use i64, same as op64 in loi.v; the i32-only core (ATX_CHI_I32) treats them as outside the subset.
function op64(o) {
  return o === 0x29 || (o >= 0x30 && o <= 0x35) || o === 0x37 || (o >= 0x3c && o <= 0x3e) || o === 0x42 ||
    (o >= 0x50 && o <= 0x5a) || (o >= 0x79 && o <= 0x8a) || o === 0xa7 || o === 0xac || o === 0xad || (o >= 0xc2 && o <= 0xc4);
}
function ikind(o, chiI32 = false) {
  if (chiI32 && op64(o)) return 7;
  if ([0x00, 0x01, 0x05, 0x0b, 0x0f, 0x1a, 0x1b].includes(o)) return 0;
  if ([0x02, 0x03, 0x04].includes(o)) return 3;
  if ([0x0c, 0x0d, 0x10, 0x20, 0x21, 0x22].includes(o)) return 1;
  if (o === 0x41 || o === 0x42) return 2;
  if ((o >= 0x28 && o <= 0x35 && o !== 0x2a && o !== 0x2b) || o === 0x36 || o === 0x37 || (o >= 0x3a && o <= 0x3e) || o === 0x11) return 4;
  if (o === 0x0e) return 5;
  if ((o >= 0x45 && o <= 0x5a) || (o >= 0x67 && o <= 0x8a) || o === 0xa7 || o === 0xac || o === 0xad || (o >= 0xc0 && o <= 0xc4)) return 0;
  return 7;
}
const VAL64 = new Set([0x7f, 0x7e]);         // kiểu giá trị lõi chạy được: i32, i64 / value types the core runs
const VAL32 = new Set([0x7f]);               // bản chỉ i32 / the i32-only build

// Đọc .wasm. opts.longTay = true: hàm nào ngoài tập thì đánh dấu (fns[i].ngoai = lý do), thân thay bằng byte 0xFF (lõi bẫy 6),
// không bỏ cả mô-đun; mặc định thì báo lỗi ngay. Phần nào làm Node và lõi khác nhau lúc nạp (nhập, khởi động) thì luôn từ chối.
// Read a .wasm. opts.longTay = true: functions outside the subset are marked (fns[i].ngoai = reason) and their body
// replaced by the byte 0xFF (the core traps 6 there) instead of refusing the module; by default refuse at once. Anything that would make
// Node and the core differ at instantiation (imports, start) is always refused.
function load(bytes, opts = {}) {
  const VAL = opts.chiI32 ? VAL32 : VAL64;
  const b = Uint8Array.from(bytes);
  let p = 0;
  const no = why => { throw new Error("ngoài tập lõi Verilog / outside the Verilog subset: " + why); };
  const u8 = () => { if (p >= b.length) no("tệp cụt / truncated"); return b[p++]; };
  const uleb = () => { let r = 0, s = 0, x; do { x = u8(); r += (x & 0x7f) * 2 ** s; s += 7; } while (x & 0x80); return r; };
  const sleb = () => { let r = 0n, s = 0n, x; do { x = u8(); r |= BigInt(x & 0x7f) << s; s += 7n; } while (x & 0x80); if (x & 0x40) r -= 1n << s; return r; };
  const vt = () => { const t = u8(); if (t === 0x63 || t === 0x64) uleb(); return t; };       // kiểu (ref null? x) có chỉ số / typed refs
  const skipExpr = () => {                                                                   // biểu thức hằng / constant expression
    for (;;) {
      const o = u8();
      if (o === 0x0b) return;
      if (o === 0x41 || o === 0x42) sleb(); else if (o === 0x43) p += 4; else if (o === 0x44) p += 8;
      else if (o === 0x23 || o === 0xd2) uleb(); else if (o === 0xd0) vt();
      else if (o === 0x6a || o === 0x6b || o === 0x6c || o === 0x7c || o === 0x7d || o === 0x7e) {}
      else if (o === 0xfd && uleb() === 12) p += 16;
      else no(`biểu thức hằng có 0x${o.toString(16)} / constant expression op`);
    }
  };
  if (u8() !== 0 || u8() !== 0x61 || u8() !== 0x73 || u8() !== 0x6d || u8() !== 1 || u8() || u8() || u8()) no("không phải .wasm bản 1 / not a version-1 .wasm");
  const types = [], funcs = [], exports = {}, fns = [], rom = [], mem = [], tbl = [];
  let pages = 0, tblSize = 0, ntables = 0;
  while (p < b.length) {
    const id = u8(), size = uleb(), end = p + size;
    if (id === 0 || id === 12) { p = end; continue; }                       // tên, đếm dữ liệu / custom, data count
    if (id === 1) for (let n = uleb(); n--;) {
      const form = u8();
      if (form !== 0x60) { types.push({ ngoai: `kiểu dạng 0x${form.toString(16)} / type form` }); p = end; break; }
      const ps = [], rs = [];
      for (let i = uleb(); i--;) ps.push(vt());
      for (let i = uleb(); i--;) rs.push(vt());
      let ngoai = null;
      if (!ps.every(t => VAL.has(t))) ngoai = "tham số ngoài kiểu lõi chạy / parameter type outside the core";
      else if (!rs.every(t => VAL.has(t))) ngoai = "kết quả ngoài kiểu lõi chạy / result type outside the core";
      else if (rs.length > 1) ngoai = "nhiều kết quả / multiple results";
      types.push({ np: ps.length, nr: rs.length, ps, sig: ps.join(",") + ">" + rs.join(","), ngoai });
    } else if (id === 3) for (let n = uleb(); n--;) funcs.push(uleb());
    else if (id === 4) for (let n = uleb(); n--;) {
      if (ntables++) no("hơn một bảng / more than one table");
      const t = vt(); if (t !== 0x70) no("bảng không phải funcref / table is not funcref");
      const fl = u8(); tblSize = uleb(); if (fl & 1) uleb(); if (fl & ~1) no("bảng 64 bit / 64-bit table");
      if (tblSize > TB_MAX) no(`bảng ${tblSize} ô, lõi có ${TB_MAX} / table too large`);
      for (let i = 0; i < tblSize; i++) tbl[i] = NULL;
    } else if (id === 5) {
      if (uleb() !== 1) no("số bộ nhớ khác 1 / memory count is not 1");
      const fl = u8(); pages = uleb(); if (fl & 1) uleb(); if (fl & ~1) no("bộ nhớ dùng chung hoặc 64 bit / shared or 64-bit memory");
      if (pages * 65536 > MEM_MAX) no(`bộ nhớ ${pages} trang, lõi có ${MEM_MAX} byte / memory too large`);
    } else if (id === 6) for (let n = uleb(); n--;) { vt(); u8(); skipExpr(); }   // biến toàn cục: hàm dùng tới thì ngoài tập / globals: functions using them are outside
    else if (id === 7) for (let n = uleb(); n--;) {
      const len = uleb(); const name = Buffer.from(b.subarray(p, p + len)).toString("utf8"); p += len;
      const kind = u8(), idx = uleb(); if (kind === 0) exports[name] = idx;      // chỉ xuất hàm / function exports only
    } else if (id === 9) for (let n = uleb(); n--;) {                            // phần tử / elements
      const fl = uleb();
      const active = (fl & 1) === 0;
      if (fl > 7) no(`đoạn phần tử dạng ${fl} / element segment form`);
      if (fl & 2 && active && uleb() !== 0) no("phần tử vào bảng khác 0 / elements into a table other than 0");
      let off = 0;
      if (active) {
        if (u8() !== 0x41) no("độ lệch phần tử không phải i32.const / element offset is not i32.const");
        off = Number(BigInt.asUintN(32, sleb())); if (u8() !== 0x0b) no("độ lệch phần tử / element offset");
      }
      if (fl & 3) { const k = u8(); if (!(fl & 4) && k !== 0) no("loại phần tử / element kind"); if (fl & 4 && k !== 0x70) no("phần tử không phải funcref / element type"); }
      const items = [];
      for (let m = uleb(); m--;) {
        if (!(fl & 4)) { items.push(uleb()); continue; }
        const o = u8();
        if (o === 0xd2) items.push(uleb()); else if (o === 0xd0) { vt(); items.push(NULL); } else no(`phần tử biểu thức 0x${o.toString(16)} / element expression`);
        if (u8() !== 0x0b) no("phần tử biểu thức / element expression");
      }
      if (active) {
        if (off + items.length > tblSize) no("phần tử ngoài bảng / elements out of bounds");
        items.forEach((f, i) => { tbl[off + i] = f; });
      }
    } else if (id === 10) {
      const n = uleb(); if (n !== funcs.length) no("số thân hàm khác số hàm / body count mismatch");
      for (let f = 0; f < n; f++) {
        const sz = uleb(), fe = p + sz; let nl = 0;
        const t = types[funcs[f]];
        let ngoai = t.ngoai || null;
        for (let g = uleb(); g--;) { nl += uleb(); if (!VAL.has(vt())) ngoai = ngoai || "biến cục bộ ngoài kiểu lõi chạy / local type outside the core"; }
        if (nl > 0xffff) ngoai = ngoai || "hơn 65535 biến cục bộ, ô bảng hàm chỉ 16 bit / over 65535 locals, table words are 16 bits";
        const start = rom.length, calls = [];
        let depth = 0, indirect = false;
        while (!ngoai && p < fe) {                                             // đi hết thân, kiểm từng lệnh / walk the body, check each op
          const at = p, o = u8(), k = ikind(o, !!opts.chiI32);
          if (k === 7) { ngoai = `mã lệnh 0x${o.toString(16)} (@${o})`; break; }
          if (k === 3) { const bt = u8(); if (bt !== 0x40 && !VAL.has(bt)) { ngoai = `kiểu khối 0x${bt.toString(16)}`; break; } depth++; }
          if (k === 1) { const v = uleb(); if (o === 0x10) { if (v >= funcs.length) no("gọi hàm nhập / call to an import"); calls.push(v); } }
          if (k === 2) sleb();
          if (k === 4) { uleb(); const x = uleb(); if (o === 0x11) { if (x !== 0) { ngoai = "call_indirect bảng khác 0 / table other than 0"; break; } indirect = true; } }
          if (k === 5) for (let i = uleb() + 1; i--;) uleb();
          if (o === 0x0b) depth--;
          for (let i = at; i < p; i++) rom.push(b[i]);
        }
        if (!ngoai && (depth !== -1 || rom[rom.length - 1] !== 0x0b)) no(`thân hàm ${f} không cân khối / unbalanced body`);
        if (ngoai) {
          if (!opts.longTay) no(`${ngoai} ở hàm ${f} / in function ${f}`);
          rom.length = start; rom.push(0xff, 0x0b); p = fe;                      // thân thay bằng mã 0xFF: lõi bẫy 6 / body replaced: the core traps 6
        }
        fns.push({ start, np: ngoai ? 0 : t.np, nl: ngoai ? 0 : nl, nr: ngoai ? 0 : t.nr, ngoai, calls, indirect, ty: funcs[f], pt: t.ps || [] });
      }
    } else if (id === 11) for (let n = uleb(); n--;) {
      if (uleb() !== 0) no("đoạn dữ liệu không phải dạng 0 / data segment not of form 0");
      if (u8() !== 0x41) no("độ lệch dữ liệu không phải i32.const / data offset is not i32.const");
      const off = Number(BigInt.asUintN(32, sleb())); if (u8() !== 0x0b) no("độ lệch dữ liệu / data offset");
      const len = uleb(); if (off + len > pages * 65536) no("dữ liệu ngoài bộ nhớ / data out of bounds");
      for (let i = 0; i < len; i++) mem[off + i] = b[p++];
    } else no(`phần ${id} (nhập, khởi động) / section ${id}`);
    if (p !== end) no(`phần ${id} dài sai / section ${id} has a wrong length`);
  }
  // Ngoài tập lan theo lời gọi trực tiếp, lặp tới khi đứng yên. Gọi qua bảng tới hàm ngoài tập thì chỉ biết lúc chạy: lõi
  // bẫy 6 ở byte 0xFF, bên chạy thử đếm ca đó là bỏ qua. / "Outside" spreads through direct calls, to a fixpoint. An
  // indirect call into an outside function is only known at run time: the core traps 6 at the 0xFF byte and the test
  // runner counts that case as skipped.
  for (let changed = true; changed;) {
    changed = false;
    for (const fn of fns) if (!fn.ngoai && fn.calls.some(c => fns[c].ngoai)) { fn.ngoai = "gọi hàm ngoài tập / calls a function outside"; changed = true; }
  }
  if (rom.length > ROM_MAX) no("ROM quá lớn / ROM too large");
  if (fns.length > NF_MAX) no("quá nhiều hàm / too many functions");
  if (types.length > TY_MAX) no("quá nhiều kiểu / too many types");
  // Kiểu trùng chữ ký gộp làm một (call_indirect so kiểu theo cấu trúc) / identical signatures share one id
  const canon = new Map(), tyc = types.map((t, i) => { const k = t.sig || "#" + i; if (!canon.has(k)) canon.set(k, canon.size); return canon.get(k); });
  return { rom, fns, memLimit: pages * 65536, mem, exports, tbl, tblSize, tyc, fty: fns.map(f => tyc[f.ty]) };
}
module.exports = { load, ikind };

// Ghi các tệp hex cho tb.v / write the hex files for tb.v. calls: [{fn: chỉ số / index, args: [số u32 / u32]}]
function writeHex(dir, mod, calls) {
  const h = (v, w) => (v >>> 0).toString(16).padStart(w, "0");
  fs.writeFileSync(path.join(dir, "rom.hex"), mod.rom.map(x => h(x, 2)).join("\n") + "\n");
  fs.writeFileSync(path.join(dir, "fn.hex"), (mod.fns.length ? mod.fns.flatMap(f => [f.start, f.np, f.nl, f.nr]) : [0]).map(x => h(x & 0xffff, 4)).join("\n") + "\n");
  fs.writeFileSync(path.join(dir, "info.hex"), [mod.memLimit, mod.fns.length, mod.tblSize, 0].map(x => h(x, 8)).join("\n") + "\n");
  const one = a => (a.length ? a : [0]).map(x => h(x & 0xffff, 4)).join("\n") + "\n";
  fs.writeFileSync(path.join(dir, "tbl.hex"), one(mod.tbl));
  fs.writeFileSync(path.join(dir, "fty.hex"), one(mod.fty));
  fs.writeFileSync(path.join(dir, "tyc.hex"), one(mod.tyc));
  const m = Array.from({ length: Math.max(1, mod.mem.length) }, (_, i) => mod.mem[i] || 0);
  fs.writeFileSync(path.join(dir, "mem.hex"), m.map(x => h(x, 2)).join("\n") + "\n");
  // calls.hex: ô 64 bit; đối số là số (u32) hoặc BigInt / chuỗi số (u64) / 64-bit words; args are u32 numbers or u64
  const c = [calls.length]; for (const x of calls) c.push(x.fn, x.args.length, ...x.args);
  fs.writeFileSync(path.join(dir, "calls.hex"), c.map(x => BigInt.asUintN(64, BigInt(x)).toString(16).padStart(16, "0")).join("\n") + "\n");
}
module.exports.writeHex = writeHex;
