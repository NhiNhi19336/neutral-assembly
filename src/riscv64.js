// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Dịch thẳng mô-đun WebAssembly (tệp .wasm do ghep.js sinh từ .lenh) ra hợp ngữ RISC-V 64 bit (Linux), một lượt, theo khuôn
// cố định cho từng mã @N, như src/arm64.js. Không tối ưu: đúng trước, nhanh sau.
// Translates a WebAssembly module straight to 64-bit RISC-V assembly (Linux), one pass, a fixed pattern per @N opcode, like
// src/arm64.js. No optimization: correct first, fast later.
//
// Có: mọi mã WebAssembly 1.0 và 2.0 trừ SIMD (@253), và 11 hàm WASI cơ bản (src/riscv64-wasi.js). Gặp thứ ngoài tập này thì
// báo lỗi rõ tên, không dịch đại. / Covers every WebAssembly 1.0 and 2.0 opcode except SIMD, plus 11 basic WASI functions;
// anything else is refused with a clear error.
//
// Tập lệnh / instruction set: RV64G (I, M, A, F, D, Zicsr, Zifencei), không dùng lệnh nén C hay nhóm B (clz, ctz, popcnt, xoay
// làm bằng lệnh thường), để chạy được trên mọi chip RISC-V 64 bit có Linux. / no compressed and no bit-manipulation instructions.
//
// Cách đặt giá trị / where values live (docs/RISCV64.md):
//   - Mỗi biến cục bộ và ô ngăn xếp là một ô 8 byte trong khung hàm. i32 giữ ở 32 bit thấp, 32 bit cao luôn bằng 0. Lệnh ...w
//     của RISC-V nới dấu lên 64 bit, nên ghi i32 bằng sw + sw zero, đọc bằng lw (nới dấu) hay lwu (nới 0).
//     Every local and stack slot is 8 bytes in the frame; i32 slots keep the high 32 bits zero.
//   - s11 = gốc bộ nhớ, s10 = cỡ bộ nhớ (byte), s9 = gốc biến toàn cục, s8 = đáy ngăn xếp cho phép. t6 chỉ dùng tính địa chỉ ô xa.
//     s11 memory base, s10 memory size, s9 globals, s8 stack limit; t6 is reserved for far slot addresses.
//   - Gọi hàm: a0 = địa chỉ ô tham số đầu trong khung bên gọi; kết quả ghi đè đúng chỗ đó. / a0 points at the argument slots,
//     results overwrite them.
//   - Bẫy: thoát tiến trình với mã 100 + loại như ARM64, x86-64. / Traps exit with code 100 + kind, same as the other two.
"use strict";
const { readUleb, readSleb } = require("./leb.js");
const B = require("./bang-ma.js");
const A = require("./arm64.js");                      // dùng chung phần đọc mô-đun, mã bẫy, câu báo / shared parser and trap table
const W = require("./riscv64-wasi.js");

const I32 = 0x7f, I64 = 0x7e, F32 = 0x7d, F64 = 0x7c, V128 = 0x7b, FUNCREF = 0x70, EXTERNREF = 0x6f;
const REF = t => t === FUNCREF || t === EXTERNREF;
const VAL = t => t === I32 || t === I64 || t === F32 || t === F64 || REF(t);
const { TRAPS, TRAP_MSG } = A;
const TABLE_CAP = 65536, PAGE = 65536;

class Riscv64Error extends Error { constructor(msg) { super(msg); this.name = "Riscv64Error"; } }
const opName = c => (B.BY_CODE.get(c) ? `@${c} (${B.BY_CODE.get(c).ref})` : `@${c}`);
const noSimd = () => { throw new Riscv64Error("SIMD (v128, @253) chưa dịch ra RISC-V / SIMD is not translated to RISC-V yet"); };

// ---------------- Bảng lệnh / opcode tables ----------------
// hai ngôi không bẫy: [32 hay 64 bit, lệnh]. Số bước dịch RISC-V lấy theo mô-đun độ rộng như WebAssembly.
// non-trapping binary operations; RISC-V masks shift amounts exactly like WebAssembly
const BIN = { 106: [32, "addw"], 107: [32, "subw"], 108: [32, "mulw"], 113: [32, "and"], 114: [32, "or"], 115: [32, "xor"],
  116: [32, "sllw"], 117: [32, "sraw"], 118: [32, "srlw"],
  124: [64, "add"], 125: [64, "sub"], 126: [64, "mul"], 131: [64, "and"], 132: [64, "or"], 133: [64, "xor"],
  134: [64, "sll"], 135: [64, "sra"], 136: [64, "srl"] };
// so sánh: [slt hay sltu, đổi chỗ hai toán hạng, đảo kết quả]. i32 đọc bằng lw: hai số cùng nới dấu thì sltu vẫn đúng thứ tự không dấu
// comparisons: sign-extending both i32 operands preserves unsigned order too
const CMP = { 72: ["slt"], 73: ["sltu"], 74: ["slt", 1], 75: ["sltu", 1], 76: ["slt", 1, 1], 77: ["sltu", 1, 1], 78: ["slt", 0, 1], 79: ["sltu", 0, 1] };
// chia, dư / division: [rộng, lệnh, có dấu cần kiểm tràn]
const DIV = { 109: [32, "divw", 1], 110: [32, "divuw"], 111: [32, "remw"], 112: [32, "remuw"], 127: [64, "div", 1], 128: [64, "divu"], 129: [64, "rem"], 130: [64, "remu"] };
const FBIN = { 146: ["s", "fadd"], 147: ["s", "fsub"], 148: ["s", "fmul"], 149: ["s", "fdiv"], 160: ["d", "fadd"], 161: ["d", "fsub"], 162: ["d", "fmul"], 163: ["d", "fdiv"] };
const FMINMAX = { 150: ["s", "fmin"], 151: ["s", "fmax"], 164: ["d", "fmin"], 165: ["d", "fmax"] };
const FROUND = { 141: ["s", "rup"], 142: ["s", "rdn"], 143: ["s", "rtz"], 144: ["s", "rne"], 155: ["d", "rup"], 156: ["d", "rdn"], 157: ["d", "rtz"], 158: ["d", "rne"] };
// abs, neg, copysign: fsgnj* chỉ đụng bit dấu, giữ nguyên NaN / sign-injection touches only the sign bit, NaN payloads survive
const FSIGN = { 139: ["s", "fsgnjx"], 140: ["s", "fsgnjn"], 152: ["s", "fsgnj", 1], 153: ["d", "fsgnjx"], 154: ["d", "fsgnjn"], 166: ["d", "fsgnj", 1] };
const FCMP = { 91: ["feq"], 92: ["feq", 0, 1], 93: ["flt"], 94: ["flt", 1], 95: ["fle"], 96: ["fle", 1] };   // [lệnh, đổi chỗ, đảo]
const FCVT = { 178: ["s", "w"], 179: ["s", "wu"], 180: ["s", "l"], 181: ["s", "lu"], 183: ["d", "w"], 184: ["d", "wu"], 185: ["d", "l"], 186: ["d", "lu"] };
const FTRUNC = { 168: ["s", "w"], 169: ["s", "wu"], 170: ["d", "w"], 171: ["d", "wu"], 174: ["s", "l"], 175: ["s", "lu"], 176: ["d", "l"], 177: ["d", "lu"] };
const FSAT = [["s", "w"], ["s", "wu"], ["d", "w"], ["d", "wu"], ["s", "l"], ["s", "lu"], ["d", "l"], ["d", "lu"]];
// nạp: mã -> [số byte, số bit cần nới dấu (0 = nới 0), đích 32 bit]; ghi: mã -> số byte / loads: [bytes, sign-extend from, 32-bit result]
const LOAD = { 40: [4, 0, 1], 41: [8, 0, 0], 42: [4, 0, 1], 43: [8, 0, 0], 44: [1, 8, 1], 45: [1, 0, 1], 46: [2, 16, 1], 47: [2, 0, 1],
  48: [1, 8, 0], 49: [1, 0, 0], 50: [2, 16, 0], 51: [2, 0, 0], 52: [4, 32, 0], 53: [4, 0, 0] };
const STORE = { 54: 4, 55: 8, 56: 4, 57: 8, 58: 1, 59: 2, 60: 1, 61: 2, 62: 4 };
const LINS = { 1: "lbu", 2: "lhu", 4: "lwu", 8: "ld" }, SINS = { 1: "sb", 2: "sh", 4: "sw", 8: "sd" };

function fbits(x, r) {                                 // bit của số thực x ở dạng f32 (r = "s") hoặc f64 / bits of x as f32 or f64
  const dv = new DataView(new ArrayBuffer(8));
  if (r === "s") { dv.setFloat32(0, x); if (dv.getFloat32(0) !== x) throw new Error("không biểu diễn đúng"); return BigInt(dv.getInt32(0)); }
  dv.setFloat64(0, x); return dv.getBigInt64(0);
}
// khoảng hợp lệ của phép cắt: [cận dưới, có lấy cận dưới không, cận trên (luôn loại)] / valid range of a trapping truncation
function truncRange(src, dst) {
  const n = dst[0] === "w" ? 32 : 64;
  if (dst.endsWith("u")) return [-1, false, 2 ** n];
  const lo = -(2 ** (n - 1));
  return src === "d" && n === 32 ? [lo - 1, false, 2 ** 31] : [lo, true, 2 ** (n - 1)];
}

function compile(bytes, opts = {}) {
  if (typeof WebAssembly !== "undefined" && !WebAssembly.validate(bytes)) throw new Riscv64Error("mô-đun không hợp lệ theo WebAssembly (sai kiểu trên ngăn xếp?)");
  let m;
  try { m = A.parse(bytes); } catch (e) { throw e instanceof A.Arm64Error ? new Riscv64Error(e.message) : e; }
  // bộ đọc chung bỏ mất ký tự U+FEFF ở đầu tên hàm xuất, lấy lại tên đúng / the shared parser drops a leading U+FEFF from export names
  if (typeof WebAssembly !== "undefined") WebAssembly.Module.exports(new WebAssembly.Module(bytes)).forEach((e, i) => { m.exports[i].name = e.name; });
  if (m.types.some(t => t.params.includes(V128) || t.results.includes(V128)) || m.codes.some(c => c.locals.includes(V128)) || m.globals.some(g => g.type === V128)) noSimd();
  W.checkImports(m, Riscv64Error);
  // chế độ như ARM64: "wasi" = tự gọi _start của mô-đun; "goi" = đọc lệnh gọi từ stdin / same two modes as ARM64
  const startExp = m.exports.find(e => e.kind === 0 && e.name === "_start");
  const isCmd = !!startExp && m.types[m.funcTypes[startExp.index]].params.length === 0 && m.types[m.funcTypes[startExp.index]].results.length === 0;
  m.mode = opts.mode || (m.imports.length && isCmd ? "wasi" : "goi");
  if (m.mode !== "wasi" && m.mode !== "goi") throw new Riscv64Error(`chế độ ${m.mode} không có (wasi hoặc goi)`);
  if (m.mode === "wasi" && !isCmd) throw new Riscv64Error("chế độ wasi cần hàm xuất _start không tham số, không kết quả");
  m.startFn = isCmd ? startExp.index : null;
  // trần memory.grow: số đã khai; không khai thì opts.maxPages hay 256 trang / growth limit: the declared maximum, else maxPages or 256
  m.cap = m.memory ? Math.min(m.memory.max ?? opts.maxPages ?? 256, opts.maxPages ?? 65536, 65536) : 0;
  if (m.memory && m.memory.min > m.cap) throw new Riscv64Error(`bộ nhớ cần ${m.memory.min} trang, vượt trần ${m.cap}`);
  for (const d of m.data) {
    if (d.mode === "active" && !m.memory) throw new Riscv64Error("có đoạn dữ liệu chủ động mà không có bộ nhớ");
    if (d.mode === "active" && d.offset + d.bytes.length > m.memory.min * PAGE) throw new Riscv64Error("đoạn dữ liệu vượt bộ nhớ ban đầu (WebAssembly cũng báo lỗi khi nạp)");
  }
  m.tables.forEach((t, i) => {
    t.cap = Math.min(t.max ?? TABLE_CAP, TABLE_CAP);
    if (t.min > t.cap) throw new Riscv64Error(`bảng ${i} cần ${t.min} ô, vượt trần ${t.cap}`);
  });
  for (const e of m.elems) {
    for (const it of e.items) if (it > m.funcTypes.length) throw new Riscv64Error(`đoạn phần tử trỏ tới hàm ${it - 1} không có`);
    if (e.mode !== "active") continue;
    if (!m.tables[e.table]) throw new Riscv64Error(`không có bảng ${e.table}`);
    if (m.tables[e.table].type !== e.type) throw new Riscv64Error(`đoạn phần tử khác kiểu bảng ${e.table}`);
    if (e.offset + e.items.length > m.tables[e.table].min) throw new Riscv64Error("đoạn phần tử vượt bảng ban đầu (WebAssembly cũng báo lỗi khi nạp)");
  }
  // hai kiểu cùng tham số, kết quả thì cùng số chữ ký / structurally equal types share one signature number
  m.canon = m.types.map(t => m.types.findIndex(x => x.params.join() === t.params.join() && x.results.join() === t.results.join()));
  const out = ["// Sinh bởi src/riscv64.js từ một mô-đun @_x. Đích: RISC-V 64 bit (RV64G) Linux, ELF tĩnh, không cần thư viện C.",
    "    .option norvc", "    .option norelax", "    .option nopic", "    .text", "    .p2align 2"];
  let labelN = 0;
  const newLabel = () => `.L${labelN++}`;
  m.codes.forEach((code, ci) => compileFunc(m, ci, code, out, newLabel));
  emitRuntime(m, out, opts);
  const funcs = m.funcTypes.map((t, i) => ({ index: i, params: m.types[t].params, results: m.types[t].results, name: (m.exports.find(e => e.kind === 0 && e.index === i) || {}).name,
    ...(i < m.nimp ? { import: m.imports[i].module + "." + m.imports[i].name } : {}) }));
  return { asm: out.join("\n") + "\n", funcs, capPages: m.cap, module: m, wide: false };
}

function compileFunc(m, ci, code, out, newLabel) {
  const fi = m.nimp + ci, type = m.types[m.funcTypes[fi]], b = m.bytes;
  const locals = [...type.params, ...code.locals], NL = locals.length;
  let maxH = 0;
  // địa chỉ ô: số tức thời RISC-V chỉ tới 2047, ô xa tính qua t6 / slot addressing: immediates reach 2047, far slots go through t6
  const slotOps = E => {
    const at = (off, last) => { if (off + last <= 2047) return [off, "sp"]; E(`li t6, ${off}`); E("add t6, sp, t6"); return [0, "t6"]; };
    const mem = (ins, r, off) => { const [o, base] = at(off, 0); E(`${ins} ${r}, ${o}(${base})`); };
    const sw0 = (ins, r, off) => { const [o, base] = at(off, 4); E(`${ins} ${r}, ${o}(${base})`); E(`sw zero, ${o + 4}(${base})`); };   // ghi 32 bit thấp, xoá 32 bit cao
    return { mem, sw0, addr: (r, off) => { if (off <= 2047) E(`addi ${r}, sp, ${off}`); else { E(`li ${r}, ${off}`); E(`add ${r}, sp, ${r}`); } } };
  };
  const run = (emit) => {                                         // chạy hai lần: lượt đầu đo chiều cao ngăn xếp / first pass measures stack height
    const lines = [];
    const E = emit ? s => lines.push("    " + s) : () => {};
    const Lb = l => lines.push(l + ":");
    const { mem, sw0, addr } = slotOps(E);
    const slot = k => 8 * (NL + k);
    let h = 0, p = code.start, dead = false, deadDepth = 0;
    const push = n => { h += n; if (h > maxH) maxH = h; };
    const u = () => { const [v, q] = readUleb(b, p); p = q; return Number(v); };
    const ld = (r, k) => mem("ld", r, slot(k)), lw = (r, k) => mem("lw", r, slot(k)), lwu = (r, k) => mem("lwu", r, slot(k));
    const sd = (r, k) => mem("sd", r, slot(k)), sw = (r, k) => sw0("sw", r, slot(k));
    const li = (r, v) => E(`li ${r}, ${v}`), la = (r, s) => E(`la ${r}, ${s}`);
    const fl = (r, k, t) => mem(t === "s" ? "flw" : "fld", r, slot(k));
    const fs = (r, k, t) => t === "s" ? sw0("fsw", r, slot(k)) : mem("fsd", r, slot(k));
    // bẫy khi điều kiện SAI thì nhảy qua: skip là lệnh nhảy ngược điều kiện; tail tới được mọi khoảng cách
    // trap helper: `skip` is the inverted branch; the tail call reaches any distance
    const trapUnless = (skip, kind) => { const ok = newLabel(); E(`${skip}, ${ok}`); E(`tail __trap_${kind}`); Lb(ok); };
    const table = t => { if (!m.tables[t]) throw new Riscv64Error(`không có bảng ${t}`); return t; };
    const eseg = i => { if (!m.elems[i]) throw new Riscv64Error(`không có đoạn phần tử ${i}`); return i; };
    const dseg = i => { if (!m.data[i]) throw new Riscv64Error(`không có đoạn dữ liệu ${i}`); return i; };
    const needMem = () => { if (!m.memory) throw new Riscv64Error("lệnh bộ nhớ mà không có bộ nhớ"); };
    const ctrl = [{ kind: "func", height: 0, params: [], results: type.results, label: newLabel() }];
    const blockType = () => {
      const t = b[p];
      if (t === 0x40) { p++; return { params: [], results: [] }; }
      if (VAL(t)) { p++; return { params: [], results: [t] }; }
      if (t === V128) noSimd();
      if (t >= 0x6f && t <= 0x7d) throw new Riscv64Error(`kiểu khối ${B.T[t] || t} chưa hỗ trợ`);
      const [v, q] = readSleb(b, p, 33); p = q; return m.types[Number(v)];
    };
    // chỉ số i32 không dấu ở t0 so với cỡ bảng t; t3 = địa chỉ ô bảng / unsigned index in t0 checked, t3 = entry address
    const tabIndex = t => { la("t3", `__tsz${t}`); E("ld t4, 0(t3)"); trapUnless("bltu t0, t4", "table"); la("t3", `__tab${t}`); E("slli t4, t0, 3"); E("add t3, t3, t4"); };
    const moveTo = target => {                                    // chép giá trị mang theo khi nhảy / carry values to the target height
      const ar = target.kind === "loop" ? target.params.length : target.results.length;
      for (let i = 0; i < ar; i++) if (target.height + i !== h - ar + i) { ld("t0", h - ar + i); sd("t0", target.height + i); }
      return target.kind === "loop" ? target.start : target.label;
    };
    const branch = d => { const t = ctrl[ctrl.length - 1 - d]; if (!t) throw new Riscv64Error("nhảy quá số khối"); E(`j ${moveTo(t)}`); };
    const memarg = () => { u(); return u(); };
    // t1 = địa chỉ thật; bẫy nếu địa chỉ + độ lệch + cỡ > cỡ bộ nhớ (tính 64 bit, không quay vòng) / t1 = host address after the bounds check
    const ea = (k, off, size) => {
      ld("t1", k);
      if (off) { if (off <= 2047) E(`addi t1, t1, ${off}`); else { li("t2", off); E("add t1, t1, t2"); } }
      E(`addi t2, t1, ${size}`); trapUnless("bgeu s10, t2", "oob"); E("add t1, s11, t1");
    };
    // Địa chỉ lệch hàng: RISC-V không hứa lệnh nạp ghi thường chạy được, nên lệch thì gọi đoạn chép từng byte.
    // Misaligned addresses: RISC-V does not promise that plain loads and stores work, so they go through a byte-wise helper.
    const aligned = (size, fast, helper) => {
      if (size === 1) { E(fast); return; }
      const slow = newLabel(), done = newLabel();
      E(`andi t2, t1, ${size - 1}`); E(`bnez t2, ${slow}`); E(fast); E(`j ${done}`);
      Lb(slow); li("t3", size); E(`call ${helper}`); Lb(done);
    };
    const three = i64 => { lwu("a0", h - 3); (i64 ? ld : lwu)("a1", h - 2); lwu("a2", h - 1); h -= 3; };
    const lenOf = (r, sym) => { la(r, sym); E(`ld ${r}, 0(${r})`); };
    const callAt = (base, ty, ins) => { addr("a0", slot(base)); E(ins); h = base; push(ty.results.length); if (base + ty.params.length > maxH) maxH = base + ty.params.length; };

    while (p < code.end) {
      const op = b[p++];
      if (dead) {                                                 // mã không tới được: chỉ đọc qua / unreachable code: skip, track nesting
        if (op === 2 || op === 3 || op === 4) { deadDepth++; blockType(); continue; }
        if (op === 11) { if (deadDepth > 0) { deadDepth--; continue; } }
        else if (op === 5) { if (deadDepth > 0) continue; }
        else { p = skipImm(op, p); continue; }
      }
      E(`# ${opName(op)}`);
      switch (op) {
        case 0: E("tail __trap_unreachable"); dead = true; break;
        case 1: break;
        case 2: case 3: {
          const bt = blockType(), c = { kind: op === 2 ? "block" : "loop", height: h - bt.params.length, params: bt.params, results: bt.results, label: newLabel() };
          if (op === 3) { c.start = newLabel(); Lb(c.start); }
          ctrl.push(c); break;
        }
        case 4: {
          const bt = blockType(); h--; lw("t0", h);
          const c = { kind: "if", height: h - bt.params.length, params: bt.params, results: bt.results, label: newLabel(), elseLabel: newLabel(), hasElse: false };
          const then = newLabel(); E(`bnez t0, ${then}`); E(`j ${c.elseLabel}`); Lb(then);
          ctrl.push(c); break;
        }
        case 5: {
          const c = ctrl[ctrl.length - 1];
          if (!c || c.kind !== "if") throw new Riscv64Error("@5 (else) không nằm trong if");
          if (!dead) E(`j ${c.label}`);
          Lb(c.elseLabel); c.hasElse = true; h = c.height + c.params.length; dead = false; break;
        }
        case 11: {
          const c = ctrl.pop();
          if (c.kind === "if" && !c.hasElse) Lb(c.elseLabel);
          Lb(c.label); h = c.height + c.results.length; dead = false;
          if (c.kind === "func") {                                // về: ghi kết quả đè lên ô tham số của bên gọi / write results over the caller's argument slots
            mem("ld", "t1", slot(maxH));
            c.results.forEach((_, i) => { ld("t0", i); if (8 * i <= 2047) E(`sd t0, ${8 * i}(t1)`); else { li("t2", 8 * i); E("add t2, t1, t2"); E("sd t0, 0(t2)"); } });
            mem("ld", "ra", slot(maxH + 1));
            const fr = frameOf(); if (fr <= 2047) E(`addi sp, sp, ${fr}`); else { li("t0", fr); E("add sp, sp, t0"); }
            E("ret");
            if (p !== code.end) throw new Riscv64Error("thân hàm còn mã sau @11 cuối");
          }
          break;
        }
        case 12: branch(u()); dead = true; break;
        case 13: { const d = u(); h--; lw("t0", h); const skip = newLabel(); E(`beqz t0, ${skip}`); branch(d); Lb(skip); break; }
        case 14: {
          const n = u(), targets = []; for (let i = 0; i < n; i++) targets.push(u()); const def = u();
          h--; lwu("t5", h);
          targets.forEach((d, i) => { const next = newLabel(); li("t4", i); E(`bne t5, t4, ${next}`); branch(d); Lb(next); });
          branch(def); dead = true; break;
        }
        case 15: branch(ctrl.length - 1); dead = true; break;
        case 16: {
          const f = u(), t = m.types[m.funcTypes[f]];
          if (!t) throw new Riscv64Error(`không có hàm số ${f}`);
          callAt(h - t.params.length, t, `call f${f}`); break;
        }
        case 17: {                                                // call_indirect: chỉ số, ô rỗng, chữ ký, rồi mới gọi / index, null, signature, then call
          const ti = u(), t = table(u()), ty = m.types[ti];
          if (!ty) throw new Riscv64Error(`không có kiểu ${ti}`);
          if (m.tables[t].type !== FUNCREF) throw new Riscv64Error("call_indirect cần bảng funcref");
          h--; lwu("t0", h); tabIndex(t); E("ld t0, 0(t3)"); trapUnless("bnez t0", "null"); E("addi t0, t0, -1");
          li("t4", m.funcTypes.length); trapUnless("bltu t0, t4", "sig");      // mô-đun hợp lệ không tới đây; chặn thêm / extra guard
          la("t3", "__fsig"); E("slli t4, t0, 2"); E("add t3, t3, t4"); E("lw t3, 0(t3)"); li("t4", m.canon[ti]); trapUnless("beq t3, t4", "sig");
          la("t3", "__ftab"); E("slli t0, t0, 4"); E("add t3, t3, t0"); E("ld t5, 0(t3)");
          callAt(h - ty.params.length, ty, "jalr t5"); break;
        }
        case 26: h--; break;
        case 27: case 28: {
          if (op === 28) { if (u() !== 1) throw new Riscv64Error("select có kiểu cần đúng 1 kiểu"); const t = b[p++]; if (t === V128) noSimd(); if (!VAL(t)) throw new Riscv64Error("select kiểu lạ"); }
          const keep = newLabel(); lw("t0", h - 1); h -= 2; E(`bnez t0, ${keep}`); ld("t1", h); sd("t1", h - 1); Lb(keep); break;
        }
        case 32: { const i = u(); mem("ld", "t0", 8 * i); sd("t0", h); push(1); break; }
        case 33: { const i = u(); h--; ld("t0", h); mem("sd", "t0", 8 * i); break; }
        case 34: { const i = u(); ld("t0", h - 1); mem("sd", "t0", 8 * i); break; }
        case 35: case 36: {
          const i = u(); if (i >= m.globals.length) throw new Riscv64Error(`không có biến toàn cục ${i}`);
          let a = `${8 * i}(s9)`; if (8 * i > 2047) { li("t1", 8 * i); E("add t1, s9, t1"); a = "0(t1)"; }
          if (op === 35) { E(`ld t0, ${a}`); sd("t0", h); push(1); } else { h--; ld("t0", h); E(`sd t0, ${a}`); }
          break;
        }
        case 37: { const t = table(u()); lwu("t0", h - 1); tabIndex(t); E("ld t0, 0(t3)"); sd("t0", h - 1); break; }
        case 38: { const t = table(u()); lwu("t0", h - 2); ld("t5", h - 1); h -= 2; tabIndex(t); E("sd t5, 0(t3)"); break; }
        case 63: if (b[p++] !== 0) throw new Riscv64Error("memory.size cần số 0"); E("srli t0, s10, 16"); sd("t0", h); push(1); break;
        case 64: {
          if (b[p++] !== 0) throw new Riscv64Error("memory.grow cần số 0");
          const fail = newLabel(), done = newLabel();
          lwu("t0", h - 1); E("srli t1, s10, 16"); E("add t2, t1, t0"); li("t3", m.cap); E(`bltu t3, t2, ${fail}`);
          E("slli s10, t2, 16"); sd("t1", h - 1); E(`j ${done}`); Lb(fail); li("t0", -1); sw("t0", h - 1); Lb(done); break;
        }
        case 65: { const [v, q] = readSleb(b, p, 32); p = q; li("t0", v); sw("t0", h); push(1); break; }
        case 66: { const [v, q] = readSleb(b, p, 64); p = q; li("t0", v); sd("t0", h); push(1); break; }
        case 67: { const v = new DataView(b.buffer, b.byteOffset + p, 4).getInt32(0, true); p += 4; li("t0", v); sw("t0", h); push(1); break; }
        case 68: { const v = new DataView(b.buffer, b.byteOffset + p, 8).getBigInt64(0, true); p += 8; li("t0", v); sd("t0", h); push(1); break; }
        case 69: case 80: (op === 69 ? lw : ld)("t0", h - 1); E("seqz t0, t0"); sd("t0", h - 1); break;
        case 70: case 71: case 81: case 82: { const l = op < 80 ? lw : ld; l("t0", h - 2); l("t1", h - 1); h--; E("xor t0, t0, t1"); E(`${op === 70 || op === 81 ? "seqz" : "snez"} t0, t0`); sd("t0", h - 1); break; }
        case 103: case 121:                                       // clz: phủ bit 1 xuống dưới rồi đếm / smear ones down, then popcount
          lwu("t0", h - 1); if (op === 121) ld("t0", h - 1);
          for (const s of op === 103 ? [1, 2, 4, 8, 16] : [1, 2, 4, 8, 16, 32]) { E(`srli t1, t0, ${s}`); E("or t0, t0, t1"); }
          E("call __popcnt"); li("t1", op === 103 ? 32 : 64); E("sub t0, t1, t0"); sd("t0", h - 1); break;
        case 104: case 122:                                       // ctz: đếm bit của ~x & (x - 1) / popcount of ~x & (x - 1)
          if (op === 104) { lwu("t0", h - 1); li("t1", 1); E("slli t1, t1, 32"); E("or t0, t0, t1"); } else ld("t0", h - 1);    // i32: bit 32 chặn, 0 cho ra 32
          E("addi t1, t0, -1"); E("not t0, t0"); E("and t0, t0, t1"); E("call __popcnt"); sd("t0", h - 1); break;
        case 105: lwu("t0", h - 1); E("call __popcnt"); sd("t0", h - 1); break;
        case 123: ld("t0", h - 1); E("call __popcnt"); sd("t0", h - 1); break;
        case 119: case 120: case 137: case 138: {                 // xoay bằng hai lần dịch / rotate = two shifts
          const w = op < 121, s = w ? "w" : "", left = op === 119 || op === 137;
          (w ? lw : ld)("t0", h - 2); (w ? lw : ld)("t1", h - 1); h--; E(`neg${s} t2, t1`);
          E(`${left ? "sll" : "srl"}${s} t3, t0, t1`); E(`${left ? "srl" : "sll"}${s} t4, t0, t2`); E("or t0, t3, t4"); (w ? sw : sd)("t0", h - 1); break;
        }
        case 167: lwu("t0", h - 1); sd("t0", h - 1); break;       // i32.wrap_i64
        case 172: case 196: lw("t0", h - 1); sd("t0", h - 1); break;                           // i64.extend_i32_s, i64.extend32_s
        case 173: break;                                          // i64.extend_i32_u: 32 bit cao đã bằng 0 / already zero
        case 192: case 193: case 194: case 195: { const s = op % 2 ? 48 : 56; ld("t0", h - 1); E(`slli t0, t0, ${s}`); E(`srai t0, t0, ${s}`); (op < 194 ? sw : sd)("t0", h - 1); break; }
        case 188: case 189: case 190: case 191: break;            // reinterpret: bit giữ nguyên / same bits
        case 182: fl("fa0", h - 1, "d"); E("fcvt.s.d fa0, fa0"); fs("fa0", h - 1, "s"); break;
        case 187: fl("fa0", h - 1, "s"); E("fcvt.d.s fa0, fa0"); fs("fa0", h - 1, "d"); break;
        case 145: case 159: { const r = op === 145 ? "s" : "d"; fl("fa0", h - 1, r); E(`fsqrt.${r} fa0, fa0`); fs("fa0", h - 1, r); break; }
        case 208: { const rt = b[p++]; if (!REF(rt)) throw new Riscv64Error("ref.null kiểu lạ"); sd("zero", h); push(1); break; }
        case 209: ld("t0", h - 1); E("seqz t0, t0"); sd("t0", h - 1); break;
        case 210: { const f = u(); if (f >= m.funcTypes.length) throw new Riscv64Error(`không có hàm ${f}`); li("t0", f + 1); sd("t0", h); push(1); break; }
        case 0xfc: {
          const sub = u();
          if (sub < 8) {                                          // cắt bão hoà: fcvt của RISC-V đã bão hoà, riêng NaN ra số lớn nhất nên phải đổi thành 0
            const [src, dst] = FSAT[sub];                         // RISC-V fcvt saturates already, but turns NaN into the maximum: mask it to 0
            fl("fa0", h - 1, src); E(`fcvt.${dst}.${src} t0, fa0, rtz`); E(`feq.${src} t1, fa0, fa0`); E("neg t1, t1"); E("and t0, t0, t1");
            (dst[0] === "w" ? sw : sd)("t0", h - 1); break;
          }
          switch (sub) {
            case 8: { const d = dseg(u()); if (b[p++] !== 0) throw new Riscv64Error("memory.init cần số 0"); needMem(); three(); la("a3", `__data${d}`); lenOf("a4", `__dlen${d}`); E("call __minit"); break; }
            case 9: { const d = dseg(u()); la("t0", `__dlen${d}`); E("sd zero, 0(t0)"); break; }
            case 10: if (b[p++] !== 0 || b[p++] !== 0) throw new Riscv64Error("memory.copy cần hai số 0"); needMem(); three(); E("call __mcopy"); break;
            case 11: if (b[p++] !== 0) throw new Riscv64Error("memory.fill cần số 0"); needMem(); three(); E("call __mfill"); break;
            case 12: { const e = eseg(u()), t = table(u()); if (m.elems[e].type !== m.tables[t].type) throw new Riscv64Error("table.init: đoạn và bảng khác kiểu"); three(); la("a3", `__elem${e}`); lenOf("a4", `__elen${e}`); la("a5", `__tab${t}`); lenOf("a6", `__tsz${t}`); E("call __tinit"); break; }
            case 13: { const e = eseg(u()); la("t0", `__elen${e}`); E("sd zero, 0(t0)"); break; }
            case 14: { const d = table(u()), s = table(u()); if (m.tables[d].type !== m.tables[s].type) throw new Riscv64Error("table.copy: hai bảng khác kiểu"); three(); la("a3", `__tab${s}`); lenOf("a4", `__tsz${s}`); la("a5", `__tab${d}`); lenOf("a6", `__tsz${d}`); E("call __tcopy"); break; }
            case 15: {                                            // table.grow: cỡ cũ, hoặc -1 nếu quá sức chứa / old size, or -1
              const t = table(u()), fail = newLabel(), done = newLabel(), lp = newLabel();
              lwu("t0", h - 1); ld("t5", h - 2); h--; la("t3", `__tsz${t}`); E("ld t1, 0(t3)"); E("add t2, t1, t0"); li("t4", m.tables[t].cap); E(`bltu t4, t2, ${fail}`);
              E("sd t2, 0(t3)"); sd("t1", h - 1); la("t3", `__tab${t}`); E("slli t1, t1, 3"); E("add t1, t3, t1"); E("slli t2, t2, 3"); E("add t2, t3, t2");
              Lb(lp); E(`bgeu t1, t2, ${done}`); E("sd t5, 0(t1)"); E("addi t1, t1, 8"); E(`j ${lp}`);
              Lb(fail); li("t0", -1); sw("t0", h - 1); Lb(done); break;
            }
            case 16: { const t = table(u()); lenOf("t0", `__tsz${t}`); sd("t0", h); push(1); break; }
            case 17: { const t = table(u()); three(true); la("a5", `__tab${t}`); lenOf("a6", `__tsz${t}`); E("call __tfill"); break; }
            default: throw new Riscv64Error(`mã @252:${sub} chưa hỗ trợ`);
          }
          break;
        }
        case 0xfd: noSimd(); break;
        default:
          if (BIN[op]) { const [w, ins] = BIN[op], l = w === 32 ? lw : ld; l("t0", h - 2); l("t1", h - 1); h--; E(`${ins} t0, t0, t1`); (w === 32 ? sw : sd)("t0", h - 1); }
          else if (CMP[op] || CMP[op - 11]) {
            const l = op < 80 ? lw : ld, [ins, swap, inv] = CMP[op < 80 ? op : op - 11];
            l("t0", h - 2); l("t1", h - 1); h--; E(`${ins} t0, ${swap ? "t1, t0" : "t0, t1"}`); if (inv) E("xori t0, t0, 1"); sd("t0", h - 1);
          } else if (DIV[op]) {                                   // RISC-V chia 0 và tràn đều không bẫy, phải kiểm / RISC-V division never traps
            const [w, ins, ovf] = DIV[op], l = w === 32 ? lw : ld;
            l("t0", h - 2); l("t1", h - 1); h--; trapUnless("bnez t1", "div0");
            if (ovf) { const ok = newLabel(); li("t2", -1); E(`bne t1, t2, ${ok}`); li("t2", w === 32 ? -2147483648 : "-9223372036854775808"); trapUnless("bne t0, t2", "overflow"); Lb(ok); }
            E(`${ins} t0, t0, t1`); (w === 32 ? sw : sd)("t0", h - 1);
          } else if (FBIN[op]) { const [r, ins] = FBIN[op]; fl("fa0", h - 2, r); fl("fa1", h - 1, r); h--; E(`${ins}.${r} fa0, fa0, fa1`); fs("fa0", h - 1, r); }
          else if (FMINMAX[op]) {                                 // fmin/fmax bỏ qua NaN; WebAssembly đòi NaN lan / RISC-V ignores NaN operands, WebAssembly propagates them
            const [r, ins] = FMINMAX[op], nan = newLabel(), done = newLabel();
            fl("fa0", h - 2, r); fl("fa1", h - 1, r); h--; E(`feq.${r} t0, fa0, fa0`); E(`feq.${r} t1, fa1, fa1`); E("and t0, t0, t1"); E(`beqz t0, ${nan}`);
            E(`${ins}.${r} fa0, fa0, fa1`); E(`j ${done}`); Lb(nan); E(`fadd.${r} fa0, fa0, fa1`); Lb(done); fs("fa0", h - 1, r);
          } else if (FROUND[op]) {                                // |x| < 2^23 (2^52): qua số nguyên rồi trả lại dấu; còn lại là số nguyên sẵn, vô cực hay NaN
            const [r, mode] = FROUND[op], big = newLabel(), done = newLabel();     // small values round through an integer; the rest are integral, inf or NaN
            fl("fa0", h - 1, r); li("t0", fbits(2 ** (r === "s" ? 23 : 52), r)); E(`fmv.${r === "s" ? "w" : "d"}.x fa1, t0`); E(`fsgnjx.${r} fa2, fa0, fa0`);
            E(`flt.${r} t0, fa2, fa1`); E(`beqz t0, ${big}`); E(`fcvt.l.${r} t0, fa0, ${mode}`); E(`fcvt.${r}.l fa1, t0`); E(`fsgnj.${r} fa0, fa1, fa0`); E(`j ${done}`);
            Lb(big); E(`fmv.${r === "s" ? "w" : "d"}.x fa1, zero`); E(`fadd.${r} fa0, fa0, fa1`); Lb(done); fs("fa0", h - 1, r);
          } else if (FSIGN[op]) { const [r, ins, two] = FSIGN[op]; fl("fa0", h - (two ? 2 : 1), r); if (two) { fl("fa1", h - 1, r); h--; } E(`${ins}.${r} fa0, fa0, ${two ? "fa1" : "fa0"}`); fs("fa0", h - 1, r); }
          else if (op >= 91 && op <= 102) {
            const r = op <= 96 ? "s" : "d", [ins, swap, inv] = FCMP[op <= 96 ? op : op - 6];
            fl("fa0", h - 2, r); fl("fa1", h - 1, r); h--; E(`${ins}.${r} t0, ${swap ? "fa1, fa0" : "fa0, fa1"}`); if (inv) E("xori t0, t0, 1"); sd("t0", h - 1);
          } else if (FCVT[op]) { const [r, s] = FCVT[op]; (s[0] === "w" ? lw : ld)("t0", h - 1); E(`fcvt.${r}.${s} fa0, t0`); fs("fa0", h - 1, r); }
          else if (FTRUNC[op]) {
            const [r, dst] = FTRUNC[op], [lo, loIn, hi] = truncRange(r, dst), mv = `fmv.${r === "s" ? "w" : "d"}.x fa1, t0`;
            fl("fa0", h - 1, r); E(`feq.${r} t0, fa0, fa0`); trapUnless("bnez t0", "conv");
            li("t0", fbits(lo, r)); E(mv); E(`${loIn ? "fle" : "flt"}.${r} t0, fa1, fa0`); trapUnless("bnez t0", "overflow");
            li("t0", fbits(hi, r)); E(mv); E(`flt.${r} t0, fa0, fa1`); trapUnless("bnez t0", "overflow");
            E(`fcvt.${dst}.${r} t0, fa0, rtz`); (dst[0] === "w" ? sw : sd)("t0", h - 1);
          } else if (LOAD[op]) {
            needMem(); const [n, sx, w32] = LOAD[op]; ea(h - 1, memarg(), n); aligned(n, `${LINS[n]} t0, 0(t1)`, "__lbytes");
            if (sx) { E(`slli t0, t0, ${64 - sx}`); E(`srai t0, t0, ${64 - sx}`); }
            (w32 ? sw : sd)("t0", h - 1);
          } else if (STORE[op]) { needMem(); const n = STORE[op], off = memarg(); ea(h - 2, off, n); ld("t0", h - 1); h -= 2; aligned(n, `${SINS[n]} t0, 0(t1)`, "__sbytes"); }
          else throw new Riscv64Error(`mã ${opName(op)} chưa hỗ trợ (hàm ${fi})`);
      }
      if (h < 0) throw new Riscv64Error(`ngăn xếp âm ở hàm ${fi}`);
    }
    if (ctrl.length) throw new Riscv64Error(`hàm ${fi} thiếu @11`);
    return lines;
  };
  function skipImm(op, p) {                                       // đọc qua phần số đi kèm ở mã không tới được / skip immediates in unreachable code
    const u = () => { const [v, q] = readUleb(b, p); p = q; return Number(v); };
    if (op === 12 || op === 13 || op === 16 || (op >= 32 && op <= 38) || op === 210) u();
    else if (op === 14) for (let n = u() + 1; n--;) u();
    else if (op === 17 || (op >= 40 && op <= 62)) { u(); u(); }
    else if (op === 28) { u(); p++; }
    else if (op === 63 || op === 64 || op === 208) p++;
    else if (op === 65 || op === 66) p = readSleb(b, p, 64)[1];
    else if (op === 67) p += 4;
    else if (op === 68) p += 8;
    else if (op === 0xfc) {
      const sub = u(); if (sub > 17) throw new Riscv64Error(`mã @252:${sub} chưa hỗ trợ`);
      if (sub === 8) { u(); p++; } else if (sub === 10) p += 2; else if (sub === 11) p++; else if (sub === 12 || sub === 14) { u(); u(); } else if (sub >= 9) u();
    }
    else if (op === 0xfd) noSimd();
    else if (op > 0xfd) throw new Riscv64Error(`mã ${opName(op)} chưa hỗ trợ`);
    return p;
  }
  const frameOf = () => (8 * (NL + maxH + 2) + 15) & ~15;         // biến + ngăn xếp + ô cất a0 + ô cất ra / locals + stack + saved a0 + saved ra
  run(false);
  const body = run(true), frame = frameOf();
  out.push(`f${fi}:`);
  const P = s => out.push("    " + s), { mem } = slotOps(P);
  if (frame <= 2048) P(`addi sp, sp, -${frame}`); else { P(`li t0, ${frame}`); P("sub sp, sp, t0"); }
  P(`bgeu sp, s8, .Lok${fi}`); P("tail __trap_stack"); out.push(`.Lok${fi}:`);      // kiểm trước khi chạm vào khung / checked before the frame is touched
  mem("sd", "ra", 8 * (NL + maxH + 1)); mem("sd", "a0", 8 * (NL + maxH));
  type.params.forEach((_, i) => { if (8 * i <= 2047) P(`ld t0, ${8 * i}(a0)`); else { P(`li t0, ${8 * i}`); P("add t0, a0, t0"); P("ld t0, 0(t0)"); } mem("sd", "t0", 8 * i); });
  for (let i = type.params.length; i < NL; i++) mem("sd", "zero", 8 * i);
  for (const l of body) out.push(l);                              // push(...body) tràn ngăn xếp JavaScript khi thân hàm quá dài / a spread overflows on huge bodies
}

// Phần chạy: _start, đọc lệnh gọi từ stdin, ghi kết quả ra stdout, đoạn chung, bẫy, vùng nhớ. Giao thức giống ARM64 và x86-64.
// Runtime: _start, the stdin/stdout call protocol (same as ARM64 and x86-64), shared helpers, traps, memory.
function emitRuntime(m, out, opts) {
  const P = s => s.split("; ").forEach(x => out.push("    " + x)), Lb = l => out.push(l + ":");
  const maxArgs = Math.max(1, ...m.types.map(t => Math.max(t.params.length, t.results.length)));
  const sys = n => P(`li a7, ${n}; ecall`), trap = (skip, kind) => { const l = `.Lr${out.length}`; P(`${skip}, ${l}; tail __trap_${kind}`); Lb(l); };
  out.push("", "    .globl _start"); Lb("_start");
  if (m.mode === "wasi") P("la t0, __sp0; sd sp, 0(t0)");         // chỗ Linux đặt argc, argv, envp / where Linux put argc, argv, envp
  P("fscsr zero");                                                // làm tròn gần nhất chẵn / round to nearest even
  P(`la s11, __mem; li s10, ${(m.memory ? m.memory.min : 0) * PAGE}; la s9, __globals; li t0, ${opts.stackBytes || 1 << 20}; sub s8, sp, t0`);
  if (m.imports.length) P("call __winit");
  m.elems.forEach((e, j) => { if (e.mode === "active") P(`li a0, ${e.offset}; li a1, 0; li a2, ${e.items.length}; la a3, __elem${j}; la a4, __elen${j}; ld a4, 0(a4); la a5, __tab${e.table}; la a6, __tsz${e.table}; ld a6, 0(a6); call __tinit; la t0, __elen${j}; sd zero, 0(t0)`); });
  m.data.forEach((d, i) => { if (d.mode === "active") P(`li a0, ${d.offset}; li a1, 0; li a2, ${d.bytes.length}; la a3, __data${i}; la a4, __dlen${i}; ld a4, 0(a4); call __minit; la t0, __dlen${i}; sd zero, 0(t0)`); });
  if (m.start !== null) P(`la a0, __args; call f${m.start}`);
  if (m.mode === "wasi") { P(`la a0, __args; call f${m.startFn}; li a0, 0`); sys(94); }
  // s0 = __args, s1 = ô __ftab của hàm đang gọi (hàm dịch ra không đụng s0, s1) / translated code never touches s0, s1
  Lb(".Lloop"); P(`la s0, __args; mv a0, s0; li a1, 8; call __read_exact; beqz a0, .Lexit; ld t0, 0(s0); li t1, ${m.funcTypes.length}; bgeu t0, t1, .Lbad`);
  P("la s1, __ftab; slli t0, t0, 4; add s1, s1, t0; lwu a1, 8(s1); slli a1, a1, 3; mv a0, s0; call __read_exact");
  P("ld t0, 0(s1); mv a0, s0; jalr t0; lwu t0, 12(s1); la a1, __hdr; sd t0, 0(a1); li a0, 1; li a2, 8; call __write_all; lwu a2, 12(s1); slli a2, a2, 3; mv a1, s0; li a0, 1; call __write_all; j .Lloop");
  Lb(".Lexit"); P("li a0, 0"); sys(94); Lb(".Lbad"); P("li a0, 99"); sys(94);
  // __read_exact(a0 nơi ghi, a1 số byte): a0 = 1 nếu đủ, 0 nếu hết ngay từ đầu / 1 when complete, 0 on immediate end of input
  Lb("__read_exact"); P("mv t0, a0; add t1, a0, a1; mv t2, a0");
  Lb(".Lr"); P("bgeu t2, t1, .Lrok; li a0, 0; mv a1, t2; sub a2, t1, t2"); sys(63); P("blez a0, .Lreof; add t2, t2, a0; j .Lr");
  Lb(".Lrok"); P("li a0, 1; ret"); Lb(".Lreof"); P("beq t2, t0, .Lrz; li a0, 98"); sys(94); Lb(".Lrz"); P("li a0, 0; ret");
  // __write_all(a0 fd, a1 vùng, a2 số byte): ghi tới hết, lỗi thì thôi / write everything, give up on error
  Lb("__write_all"); P("mv t0, a0"); Lb(".Lwa"); P("beqz a2, .Lwad; mv a0, t0"); sys(64); P("blez a0, .Lwad; add a1, a1, a0; sub a2, a2, a0; j .Lwa"); Lb(".Lwad"); P("ret");
  // __popcnt(t0) -> t0, dùng t1, t2 / clobbers t1, t2
  Lb("__popcnt"); P("li t2, 0x5555555555555555; srli t1, t0, 1; and t1, t1, t2; sub t0, t0, t1; li t2, 0x3333333333333333; and t1, t0, t2; srli t0, t0, 2; and t0, t0, t2; add t0, t0, t1");
  P("srli t1, t0, 4; add t0, t0, t1; li t2, 0x0f0f0f0f0f0f0f0f; and t0, t0, t2; li t2, 0x0101010101010101; mul t0, t0, t2; srli t0, t0, 56; ret");
  // __lbytes(t1 địa chỉ, t3 số byte) -> t0 nới 0; __sbytes(t1, t0, t3): từng byte, cho địa chỉ lệch hàng / byte-wise access for misaligned addresses
  Lb("__lbytes"); P("add t1, t1, t3; li t0, 0"); Lb(".Llb"); P("addi t1, t1, -1; lbu t4, 0(t1); slli t0, t0, 8; or t0, t0, t4; addi t3, t3, -1; bnez t3, .Llb; ret");
  Lb("__sbytes"); P("sb t0, 0(t1); srli t0, t0, 8; addi t1, t1, 1; addi t3, t3, -1; bnez t3, __sbytes; ret");
  // Bộ nhớ khối và bảng: kiểm hết biên trước, rồi mới chép. a0 đích, a1 nguồn (hay giá trị), a2 số lượng; a3, a4 = gốc và cỡ
  // nguồn; a5, a6 = gốc và cỡ bảng đích. / Bulk memory and tables: all bounds are checked before anything is written.
  const range = (a, lim, kind) => { P(`add t0, ${a}, a2`); trap(`bgeu ${lim}, t0`, kind); };
  Lb("__minit"); range("a1", "a4", "oob"); range("a0", "s10", "oob"); P("add a0, s11, a0; add a1, a3, a1; j .Lcpf");
  Lb("__mcopy"); range("a1", "s10", "oob"); range("a0", "s10", "oob"); P("add a0, s11, a0; add a1, s11, a1; bltu a1, a0, .Lcpb");
  Lb(".Lcpf"); P("beqz a2, .Lcpd; lbu t0, 0(a1); sb t0, 0(a0); addi a1, a1, 1; addi a0, a0, 1; addi a2, a2, -1; j .Lcpf");
  Lb(".Lcpb"); P("add a0, a0, a2; add a1, a1, a2"); Lb(".Lcpb1"); P("beqz a2, .Lcpd; addi a1, a1, -1; addi a0, a0, -1; lbu t0, 0(a1); sb t0, 0(a0); addi a2, a2, -1; j .Lcpb1");
  Lb(".Lcpd"); P("ret");
  Lb("__mfill"); range("a0", "s10", "oob"); P("add a0, s11, a0"); Lb(".Lmf"); P("beqz a2, .Lcpd; sb a1, 0(a0); addi a0, a0, 1; addi a2, a2, -1; j .Lmf");
  const cell = (r, base) => P(`slli ${r}, ${r}, 3; add ${r}, ${base}, ${r}`);
  Lb("__tinit"); range("a1", "a4", "table"); range("a0", "a6", "table"); cell("a0", "a5"); cell("a1", "a3"); P("j .Ltcf");
  Lb("__tcopy"); range("a1", "a4", "table"); range("a0", "a6", "table"); cell("a0", "a5"); cell("a1", "a3"); P("bltu a1, a0, .Ltcb");
  Lb(".Ltcf"); P("beqz a2, .Lcpd; ld t0, 0(a1); sd t0, 0(a0); addi a1, a1, 8; addi a0, a0, 8; addi a2, a2, -1; j .Ltcf");
  Lb(".Ltcb"); P("slli t0, a2, 3; add a0, a0, t0; add a1, a1, t0"); Lb(".Ltcb1"); P("beqz a2, .Lcpd; addi a1, a1, -8; addi a0, a0, -8; ld t0, 0(a1); sd t0, 0(a0); addi a2, a2, -1; j .Ltcb1");
  Lb("__tfill"); range("a0", "a6", "table"); cell("a0", "a5"); Lb(".Ltf"); P("beqz a2, .Lcpd; sd a1, 0(a0); addi a0, a0, 8; addi a2, a2, -1; j .Ltf");
  W.emitWasi(m, out);
  for (const [k, n] of Object.entries(TRAPS)) { Lb(`__trap_${k}`); P(`li s0, ${n}; j __trap`); }
  Lb("__trap"); P("slli t0, s0, 6; la a1, __tmsg; add a1, a1, t0; slli t0, s0, 3; la a2, __tlen; add a2, a2, t0; ld a2, 0(a2); li a0, 2"); sys(64); P("addi a0, s0, 100"); sys(94);

  out.push("", "    .data", "    .p2align 4"); Lb("__ftab");
  m.funcTypes.forEach((t, i) => { P(`.quad f${i}`); P(`.word ${m.types[t].params.length}, ${m.types[t].results.length}`); });
  Lb("__fsig"); m.funcTypes.forEach(t => P(`.word ${m.canon[t]}`)); P(".word 0"); out.push("    .p2align 3");
  const msgs = Array.from({ length: 10 }, (_, i) => "wasm trap: " + (TRAP_MSG[i] || "") + "\n");
  Lb("__tlen"); msgs.forEach(s => P(`.quad ${s.length}`));
  Lb("__tmsg"); msgs.forEach(s => { P(`.ascii "${s.slice(0, -1)}\\n"`); P(`.zero ${64 - s.length}`); });
  Lb("__nostack"); P(".quad 0, 0, 0"); Lb("__sp0"); P(".quad __nostack");      // chế độ gọi: đối số và biến môi trường rỗng / empty argv and environ
  Lb("__globals"); m.globals.forEach(g => P(`.quad ${g.init.v}`)); P(".quad 0");
  m.tables.forEach((t, i) => { Lb(`__tsz${i}`); P(`.quad ${t.min}`); });
  m.data.forEach((d, i) => { Lb(`__dlen${i}`); P(`.quad ${d.bytes.length}`); });
  m.elems.forEach((e, j) => { Lb(`__elen${j}`); P(`.quad ${e.mode === "declarative" ? 0 : e.items.length}`); Lb(`__elem${j}`); e.items.forEach(v => P(`.quad ${v}`)); });
  if (m.imports.length) out.push(...W.wasiData());
  m.data.forEach((d, i) => { Lb(`__data${i}`); if (d.bytes.length) P(`.byte ${[...d.bytes].join(", ")}`); });
  out.push("", "    .bss", "    .p2align 4"); Lb("__hdr"); P(".zero 8"); Lb("__args"); P(`.zero ${8 * (maxArgs + 1)}`);
  m.tables.forEach((t, i) => { Lb(`__tab${i}`); P(`.zero ${8 * Math.max(t.cap, 1)}`); });
  if (m.imports.length) out.push(...W.wasiBss());
  out.push("    .p2align 16"); Lb("__mem"); P(`.zero ${Math.max(m.cap * PAGE, 16)}`);
}

// Ghép hợp ngữ ra ELF tĩnh bằng LLVM (clang + ld.lld). dir: thư mục tạm của bên gọi. / Assemble and link a static ELF with LLVM.
function link(asm, dir, dest) {
  const cp = require("child_process"), fs = require("fs"), path = require("path");
  const s = path.join(dir, "p.s"), o = path.join(dir, "p.o"), elf = dest || path.join(dir, "p");
  fs.writeFileSync(s, asm);
  cp.execFileSync("clang", ["--target=riscv64-linux-gnu", "-march=rv64g", "-mabi=lp64d", "-c", s, "-o", o]);
  cp.execFileSync("ld.lld", ["-static", "-e", "_start", o, "-o", elf]);
  return elf;
}

module.exports = { compile, link, Riscv64Error, TRAPS, TRAP_MSG };
