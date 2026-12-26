// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Nấc 2: biến một hàm @_x thành mạch, không còn lõi, không còn byte lệnh. Thử nghiệm nhỏ, không phải bộ tổng hợp mức cao.
// Level 2: turn one @_x function into a circuit; no core, no instruction bytes. A small experiment, not a general HLS tool.
//
//   node verilog/rieng/dich.js tệp.lenh hàm > mach.v
//
// Cách làm: tách hàm thành khối thẳng; khối có từ hai lối vào (đầu vòng, chỗ gộp nhánh) là một trạng thái, khối một lối vào
// gộp vào trạng thái trước nó. Trong một trạng thái mọi phép là dây tổ hợp, hết trạng thái mới ghi thanh ghi. Nhân, chia,
// đếm bit dùng chung một bộ nhiều nhịp của lõi (atx_nhieu_nhip). Lời gọi trực tiếp được chép thẳng vào chỗ gọi.
// How: split the function into basic blocks; a block with two or more ways in (loop head, join) is a state, a block with one
// way in is merged into the state before it. Inside a state every op is combinational; registers are written when it ends.
// Multiply, divide and bit counts share the core's multi-cycle unit. Direct calls are copied in place.
"use strict";
const { docTep, docLenh, timHam, parse, I32, I64 } = require("./doc.js");
const { nhieuNhip, laNhieuNhip } = require("./cat.js");

const rong = t => t === I64 ? 64 : 32;
const no = s => { throw new Error("ngoài tập nấc 2 / outside the level 2 subset: " + s); };
// Kiểu của phép tính: [kiểu vào, số ngôi, kiểu ra] / type of an op: [operand type, arity, result type]
function kieuPhep(o) {
  if (o === 0x45 || o === 0x50) return [o === 0x45 ? I32 : I64, 1, I32];                        // eqz
  if (o >= 0x46 && o <= 0x4f) return [I32, 2, I32];
  if (o >= 0x51 && o <= 0x5a) return [I64, 2, I32];
  if (o >= 0x67 && o <= 0x78) return [I32, o < 0x6a ? 1 : 2, I32];
  if (o >= 0x79 && o <= 0x8a) return [I64, o < 0x7c ? 1 : 2, I64];
  if (o === 0xa7) return [I64, 1, I32];                                                         // wrap
  if (o === 0xac || o === 0xad) return [I32, 1, I64];                                           // extend_i32
  if (o === 0xc0 || o === 0xc1) return [I32, 1, I32];
  if (o >= 0xc2 && o <= 0xc4) return [I64, 1, I64];
  return null;
}

// ---- Bước 1: khối thẳng / step 1: basic blocks -------------------------------------------------------------------
// Khối: S = kiểu các ô ngăn xếp lúc vào, lenh, ra = cách ra, vao = số lối vào. Cạnh {den, H, giu}: giữ H ô đáy và giu ô đỉnh.
// Block: S = stack slot types on entry, lenh = ops, ra = exit, vao = ways in. Edge {den, H, giu}: keep H bottom and giu top slots.
function dungKhoi(bytes, m, ham) {
  const khoi = [], bien = [], dangGoi = [];
  let b, S;                                                    // khối đang ghép (null: mã chết), kiểu trên ngăn xếp / current block (null: dead code), stack types
  const moi = S => { khoi.push({ S: [...S], lenh: [], ra: null, vao: 0 }); return khoi.length - 1; };
  const canh = (den, H, giu) => { khoi[den].vao++; return { den, H, giu }; };
  const toi = k => {                                           // cạnh tới nhãn k / edge to label k
    if (k.vong !== undefined) return canh(k.vong, k.H, 0);
    if (k.sau === undefined) k.sau = moi([...k.S, ...k.kq]);
    return canh(k.sau, k.H, k.kq.length);
  };
  const het = ra => { khoi[b].ra = ra; b = null; };
  const vaoKhoi = i => { b = i; S = [...khoi[i].S]; };

  function than(f) {
    if (dangGoi.includes(f)) no(`hàm ${f} đệ quy / function ${f} is recursive`);
    dangGoi.push(f);
    const t = m.types[m.funcTypes[f]], goc = bien.length;
    if (t.results.length > 1) no("nhiều kết quả / multiple results");
    for (const x of [...t.params, ...m.codes[f].locals, ...t.results]) if (x !== I32 && x !== I64) no(`hàm ${f} có kiểu khác i32, i64 / function ${f} uses a type other than i32, i64`);
    bien.push(...t.params, ...m.codes[f].locals);
    const nhan = [];
    const mo = kq => { nhan.push({ S: [...S], H: S.length, kq, chet: false }); return nhan[nhan.length - 1]; };
    const lam = (o, v = []) => khoi[b].lenh.push({ o, v });
    if (dangGoi.length > 1) for (let i = t.params.length; i--;) { S.pop(); lam(0x21, [goc + i]); }
    m.codes[f].locals.forEach((x, i) => { lam(x === I64 ? 0x42 : 0x41, [0n]); lam(0x21, [goc + t.params.length + i]); });
    mo(t.results);
    const dong = () => {                                       // end: gộp các lối tới nhãn / join every way to the label
      const k = nhan.pop();
      if (k.chet) return;
      if (k.sai !== undefined) { const c = toi(k); khoi[k.sai].ra = { k: "di", e: c }; }          // if không có else / if without else
      if (k.sau !== undefined) { if (b !== null) het({ k: "di", e: toi(k) }); vaoKhoi(k.sau); }
    };
    for (const { o, v } of docLenh(bytes, m, f)) {
      if (b === null && o !== 0x05 && o !== 0x0b) { if (o >= 2 && o <= 4) nhan.push({ chet: true }); continue; }
      const nh = n => nhan[nhan.length - 1 - n];
      const p = kieuPhep(o);
      if (o === 0x02 || o === 0x03 || o === 0x04) {
        if (o === 0x04) S.pop();
        const k = mo(v[0] === 0x40 ? [] : [v[0]]);
        if (o === 0x03) { k.vong = moi(S); het({ k: "di", e: canh(k.vong, S.length, 0) }); vaoKhoi(k.vong); }
        if (o === 0x04) { const dung = moi(S); k.sai = moi(S); het({ k: "neu", a: canh(dung, S.length, 0), b: canh(k.sai, S.length, 0) }); vaoKhoi(dung); }
      } else if (o === 0x05) {
        const k = nh(0); if (k.chet) continue;
        if (b !== null) het({ k: "di", e: toi(k) });
        vaoKhoi(k.sai); k.sai = undefined;
        if (k.sau === undefined) k.sau = moi([...k.S, ...k.kq]);
      } else if (o === 0x0b) dong();
      else if (o === 0x00) het({ k: "bay" });
      else if (o === 0x0c) het({ k: "di", e: toi(nh(v[0])) });
      else if (o === 0x0f) het({ k: "di", e: toi(nhan[0]) });
      else if (o === 0x0d) { S.pop(); const sau = moi(S), a = toi(nh(v[0])); het({ k: "neu", a, b: canh(sau, S.length, 0) }); vaoKhoi(sau); }
      else if (o === 0x0e) { S.pop(); het({ k: "bang", ds: v.map(n => toi(nh(n))) }); }
      else if (o === 0x10) than(v[0]);
      else if (o === 0x20) { lam(o, [goc + v[0]]); S.push(bien[goc + v[0]]); }
      else if (o === 0x21 || o === 0x22) { lam(o, [goc + v[0]]); if (o === 0x21) S.pop(); }
      else if (o === 0x41 || o === 0x42) { lam(o, v); S.push(o === 0x42 ? I64 : I32); }
      else if (o === 0x1a) { lam(o); S.pop(); }
      else if (o === 0x1b) { lam(o); S.length -= 2; }
      else if (p) { lam(o); S.length -= p[1]; S.push(p[2]); }
      else if (o !== 0x01) no(`@${o} ở hàm ${f} / in function ${f} (${o === 0x11 ? "gọi gián tiếp / indirect call" : "bộ nhớ / memory"})`);
    }
    dangGoi.pop();
  }
  S = []; b = moi(S); khoi[b].vao = 1;
  than(ham);
  if (b !== null) khoi[b].ra = { k: "tra" };
  return { khoi, bien };
}

// ---- Biến còn sống ở đầu mỗi khối, để khỏi ghi thanh ghi thừa / locals live at each block's start, to skip useless writes
const canhRa = r => r.k === "di" ? [r.e] : r.k === "neu" ? [r.a, r.b] : r.k === "bang" ? r.ds : [];
function songSot(khoi) {
  const dau = khoi.map(() => new Set());
  const tai = (i, tu) => {                                     // sống ngay trước lệnh thứ tu của khối i / live right before op tu of block i
    const s = new Set(canhRa(khoi[i].ra).flatMap(e => [...dau[e.den]]));
    for (let j = khoi[i].lenh.length; j-- > tu;) { const { o, v } = khoi[i].lenh[j]; if (o === 0x20) s.add(v[0]); else if (o === 0x21 || o === 0x22) s.delete(v[0]); }
    return s;
  };
  for (let doi = true; doi;) {
    doi = false;
    for (let i = khoi.length; i--;) if (khoi[i].ra) { const s = tai(i, 0); if (s.size !== dau[i].size) { dau[i] = s; doi = true; } }
  }
  return tai;
}

// ---- Biểu thức Verilog của một phép một nhịp / the Verilog expression of a single-clock op -----------------------------
// a = ô dưới, b = đỉnh (một ngôi: chỉ a), là tên dây hoặc hằng BigInt. / a = lower slot, b = top (unary: a only), wire names or BigInt constants.
function bieuThuc(o, a, b) {
  const [vao] = kieuPhep(o), W = rong(vao), n = W === 64 ? 6 : 5;
  const so = (x, w = W) => typeof x === "bigint" ? `${w}'h${BigInt.asUintN(w, x).toString(16)}` : x;
  const bit = (x, h, l) => typeof x === "bigint" ? so(x >> BigInt(l), h - l + 1) : h === l ? `${x}[${h}]` : `${x}[${h}:${l}]`;
  const A = so(a), B = b === undefined ? "" : so(b), k = b === undefined ? "" : bit(b, n - 1, 0);
  const i = o >= 0x7c && o <= 0x8a ? o - 0x12 : o >= 0x51 && o <= 0x5a ? o - 0x0b : o;                   // mã i32 tương ứng / the matching i32 opcode
  const ss = { 0x46: "==", 0x47: "!=", 0x48: "<", 0x49: "<", 0x4a: ">", 0x4b: ">", 0x4c: "<=", 0x4d: "<=", 0x4e: ">=", 0x4f: ">=" }[i];
  if (ss) return i >= 0x48 && !(i & 1) ? `{31'd0, $signed(${A}) ${ss} $signed(${B})}` : `{31'd0, ${A} ${ss} ${B}}`;
  const hai = { 0x6a: "+", 0x6b: "-", 0x6c: "*", 0x71: "&", 0x72: "|", 0x73: "^" }[i];
  if (hai) return `${A} ${hai} ${B}`;
  const mr = { 0xc0: 8, 0xc1: 16, 0xc2: 8, 0xc3: 16, 0xc4: 32 }[o];
  if (mr) return `{{${W - mr}{${bit(a, mr - 1, mr - 1)}}}, ${bit(a, mr - 1, 0)}}`;
  switch (i) {
    case 0x45: case 0x50: return `{31'd0, ${A} == ${W}'d0}`;
    case 0x74: return `${A} << ${k}`;
    case 0x75: return `$signed(${A}) >>> ${k}`;
    case 0x76: return `${A} >> ${k}`;
    case 0x77: return `{${A}, ${A}} >> (${n}'d0 - ${k})`;                                              // rotl = rotr(-n)
    case 0x78: return `{${A}, ${A}} >> ${k}`;
    case 0xa7: return bit(a, 31, 0);
    case 0xac: return `{{32{${bit(a, 31, 31)}}}, ${A}}`;
    case 0xad: return `{32'd0, ${A}}`;
  }
  throw new Error("phép lạ / unknown op " + o);
}
const demBit = x => { let n = 0; for (; x; x &= x - 1n) n++; return n; };
// Nhân, chia với hằng dễ thì một nhịp là đủ: hằng có tối đa 3 bit 1, chia và dư không dấu cho lũy thừa của 2.
// Multiply and divide by easy constants take one clock: at most 3 set bits; unsigned divide and remainder by a power of 2.
function giamNhe(o, a, b) {
  const w = rong(kieuPhep(o)[0]), i = o >= 0x7c ? o - 0x12 : o;
  if (i === 0x6c) { if (typeof a === "bigint") [a, b] = [b, a]; if (typeof b === "bigint" && demBit(BigInt.asUintN(w, b)) <= 3) return bieuThuc(o, a, b); }
  if (typeof b !== "bigint" || demBit(BigInt.asUintN(w, b)) !== 1) return null;
  const c = BigInt.asUintN(w, b), d = o - i;
  if (i === 0x6e) return bieuThuc(0x76 + d, a, BigInt(c.toString(2).length - 1));                       // div_u -> shr_u
  if (i === 0x70) return bieuThuc(0x71 + d, a, c - 1n);                                                 // rem_u -> and
  return null;
}

// ---- Bước 2: trạng thái, dây, thanh ghi / step 2: states, wires, registers ------------------------------------------------
// Trả / returns { v: mã Verilog / Verilog text, ten: tên module / module name, vao, ra: kiểu / types, trangThai: số trạng thái / state count }
function dich(bytes, ten) {
  const m = parse(bytes);
  if (m.imports.length) no("hàm nhập / imports");
  if (m.start !== null) no("hàm khởi động / start function");
  const ham = timHam(m, ten), t = m.types[m.funcTypes[ham]];
  const { khoi, bien } = dungKhoi(bytes, m, ham), song = songSot(khoi);
  const day = [], tenDay = new Map(), nhieu = new Set(), thanhGhi = new Map(), tt = [], soTt = new Map();
  const chu = (x, t) => typeof x === "bigint" ? `${rong(t)}'h${BigInt.asUintN(rong(t), x).toString(16)}` : x;
  const reg = (n, t) => { thanhGhi.set(n, rong(t)); return n; };
  const lay = (t, e) => {                                      // dây cho biểu thức, trùng thì dùng lại / a wire for an expression, reused when equal
    const c = t + e;
    if (!tenDay.has(c)) { tenDay.set(c, "v" + day.length); day.push(`    wire [${rong(t) - 1}:0] v${day.length} = ${e};`); }
    return tenDay.get(c);
  };
  // Sang trạng thái (khối k, lệnh tu; kq: kiểu kết quả đang chờ): ghi biến còn sống và ngăn xếp S.
  // Go to state (block k, op tu; kq: type of the awaited result): write the live locals and the stack S.
  const sang = (k, tu, L, S, kq) => {
    const c = k + ":" + tu;
    if (!soTt.has(c)) { soTt.set(c, tt.length); tt.push({ k, tu, kq, S: S.map(x => x.t) }); }
    return [...[...song(k, tu)].map(i => ["l" + i, L[i], bien[i]]), ...S.map((x, i) => [`s${i}_${rong(x.t)}`, x.x, x.t])]
      .filter(([n, x]) => n !== x).map(([n, x, t]) => `${reg(n, t)} <= ${chu(x, t)};`).concat(`st <= ${soTt.get(c)};`);
  };
  const thut = d => d.map(x => "    " + x);
  function chay(k, tu, L, S) {                                 // câu lệnh từ lệnh tu của khối k tới hết trạng thái / statements from op tu of block k to the end of the state
    const { lenh, ra } = khoi[k];
    for (let j = tu; j < lenh.length; j++) {
      const { o, v } = lenh[j], p = kieuPhep(o);
      if (o === 0x20) S.push({ t: bien[v[0]], x: L[v[0]] });
      else if (o === 0x21) L[v[0]] = S.pop().x;
      else if (o === 0x22) L[v[0]] = S[S.length - 1].x;
      else if (o === 0x41 || o === 0x42) S.push({ t: o === 0x42 ? I64 : I32, x: v[0] });
      else if (o === 0x1a) S.pop();
      else if (o === 0x1b) { const c = S.pop(), b = S.pop(), a = S.pop(); S.push({ t: a.t, x: lay(a.t, `${chu(c.x, I32)} != 0 ? ${chu(a.x, a.t)} : ${chu(b.x, b.t)}`) }); }
      else {
        const b = p[1] === 2 ? S.pop().x : undefined, a = S.pop().x;
        const e = laNhieuNhip(o) ? giamNhe(o, a, b) : bieuThuc(o, a, b);
        if (e) { S.push({ t: p[2], x: lay(p[2], e) }); continue; }
        nhieu.add(o);                                          // nhiều nhịp: giao cho bộ dùng chung rồi chờ / multi-cycle: hand over to the shared unit and wait
        return [`go <= 1'b1; uo <= 8'h${o.toString(16).toUpperCase()}; ua <= ${chu(a, p[0])};${b === undefined ? "" : ` ub <= ${chu(b, p[0])};`}`, ...sang(k, j + 1, L, S, p[2])];
      }
    }
    const di = e => {
      const S2 = [...S.slice(0, e.H), ...(e.giu ? S.slice(-e.giu) : [])];
      return khoi[e.den].vao > 1 ? sang(e.den, 0, L, S2) : chay(e.den, 0, [...L], S2);
    };
    if (ra.k === "bay") return ["trap <= 4'd1; halted <= 1'b1;"];
    if (ra.k === "tra") return [...(S.length ? [`result <= ${chu(S[0].x, S[0].t)};`] : []), "halted <= 1'b1;"];
    if (ra.k === "di") return di(ra.e);
    const c = chu(S.pop().x, I32);
    if (ra.k === "neu") return [`if (${c} != 0) begin`, ...thut(di(ra.a)), "end else begin", ...thut(di(ra.b)), "end"];
    return [`case (${c})`, ...ra.ds.flatMap((e, i) => [`    ${i === ra.ds.length - 1 ? "default" : `32'd${i}`}: begin`, ...thut(thut(di(e))), "    end"]), "endcase"];
  }
  sang(0, 0, bien.map((_, i) => "l" + i), []);                 // trạng thái 0 / state 0
  const than = [];
  for (let i = 0; i < tt.length; i++) {                        // tt dài ra khi gặp trạng thái mới / tt grows as new states appear
    const { k, tu, kq, S } = tt[i], s = S.map((t, j) => ({ t, x: reg(`s${j}_${rong(t)}`, t) }));
    if (kq) s.push({ t: kq, x: kq === I64 ? "kq" : "kq32" });
    const c = chay(k, tu, bien.map((t, j) => "l" + j), s);
    than.push(`            ${i}: begin`, ...thut(thut(thut(thut(kq ? ["if (!go && xong) begin",
      ...thut(["if (bay != 0) begin trap <= {2'd0, bay}; halted <= 1'b1; end else begin", ...thut(c), "end"]), "end"] : c)))), "            end");
  }
  t.params.forEach((t, i) => reg("l" + i, t));
  for (const x of [...day, ...than]) for (const [n] of x.matchAll(/\bl\d+\b/g)) reg(n, bien[+n.slice(1)]);
  const W = [...nhieu].some(o => o > 0x78) ? 64 : 32, SW = Math.max(1, Math.ceil(Math.log2(tt.length)));
  const kieuRa = t.results[0], mod = "atx_" + ten.replace(/\W/g, "_");
  const v = [
    `// Sinh bằng verilog/rieng/dich.js từ hàm "${ten}", không sửa tay. / Generated by verilog/rieng/dich.js, function "${ten}"; do not edit.`,
    "// rst_n = 0: chốt đối số; rst_n = 1: chạy tới khi halted = 1, lúc đó trap, result đúng. / rst_n = 0 latches the arguments; then run until halted = 1.",
    "// trap: 0 không / none, 1 unreachable, 2 chia 0 / divide by zero, 3 tràn khi chia / division overflow.",
    `module ${mod} (`,
    "    input  wire clk, rst_n,",
    ...t.params.map((t, i) => `    input  wire [${rong(t) - 1}:0] a${i},`),
    ...(kieuRa ? [`    output reg  [${rong(kieuRa) - 1}:0] result,`] : []),
    "    output reg  halted,", "    output reg  [3:0] trap", ");",
    `    reg [${SW - 1}:0] st;`,
    ...[...thanhGhi].map(([n, w]) => `    reg [${w - 1}:0] ${n};`),
    ...(nhieu.size ? ["    reg go;", "    reg [7:0] uo;", `    reg [${W - 1}:0] ua, ub;`, `    wire [${W - 1}:0] kq;`, "    wire [31:0] kq32 = kq[31:0];", "    wire xong;", "    wire [1:0] bay;",
      `    atx_nhieu_nhip #(${W}) nn (.clk(clk), .start(go), .op(uo), .a(ua), .b(ub), .dai(), .xong(xong), .kq(kq), .bay(bay), .soi());`] : []),
    ...day,
    "    always @(posedge clk) begin",
    ...(nhieu.size ? ["        go <= 1'b0;"] : []),
    `        if (!rst_n) begin st <= 0; halted <= 1'b0; trap <= 4'd0;${t.params.map((_, i) => ` l${i} <= a${i};`).join("")} end`,
    "        else if (!halted) case (st)", ...than, "        endcase", "    end", "endmodule", ""].join("\n");
  return { v: v + (nhieu.size ? nhieuNhip(nhieu) : ""), ten: mod, vao: t.params, ra: kieuRa, trangThai: tt.length };
}
module.exports = { dich, bieuThuc, kieuPhep, laNhieuNhip };

if (require.main === module) {
  const [tep, ten] = process.argv.slice(2);
  if (!ten) { console.error("dùng / usage: node verilog/rieng/dich.js tệp.lenh hàm > mach.v"); process.exit(2); }
  try { process.stdout.write(dich(docTep(tep), ten).v); } catch (e) { console.error("✗ " + e.message); process.exit(1); }
}
