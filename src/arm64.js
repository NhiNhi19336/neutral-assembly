// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Dịch thẳng mô-đun WebAssembly (tệp .wasm do ghep.js sinh từ .lenh) ra hợp ngữ ARM64 (AArch64, Linux),
// một lượt, theo khuôn cố định cho từng mã @N. Không tối ưu: đúng trước, nhanh sau.
//
// Có: mọi mã WebAssembly 1.0 và 2.0 (bảng funcref và externref), kể cả trọn 236 lệnh SIMD dịch ra NEON. Đủ 46 hàm nhập WASI preview1 dịch thẳng ra lời gọi hệ thống Linux (src/arm64-wasi.js). Gặp mã hay hàm nhập ngoài tập này thì báo lỗi rõ tên, không dịch đại.
//
// Cách đặt giá trị (xem docs/ARM64.md):
//   - Mỗi ô ngăn xếp WebAssembly và mỗi biến cục bộ là một ô 8 byte trong khung hàm, vị trí biết lúc dịch.
//     Mô-đun có v128 dùng ô 16 byte cho mọi ô (chép bằng thanh ghi q); số vô hướng ở 8 byte thấp.
//     i32 luôn giữ ở 32 bit thấp, 32 bit cao bằng 0 (lệnh ARM64 ghi thanh ghi w tự xoá 32 bit cao).
//   - x28 = gốc bộ nhớ tuyến tính, x27 = cỡ bộ nhớ hiện tại (byte), x26 = gốc vùng biến toàn cục,
//     x25 = đáy ngăn xếp cho phép (vượt là bẫy "call stack exhausted").
//   - Gọi hàm: x0 = địa chỉ ô tham số đầu tiên trong khung bên gọi; bên được gọi chép tham số vào biến
//     cục bộ, khi về ghi kết quả đè lên đúng chỗ đó (nên nhiều kết quả cũng được).
//   - Bẫy: thoát tiến trình với mã 100 + loại (1 unreachable, 2 chia cho 0, 3 tràn số nguyên,
//     4 vượt bộ nhớ, 5 hết ngăn xếp gọi, 6 đổi số thực sai, 7 vượt bảng, 8 ô rỗng, 9 sai chữ ký), in một dòng ra stderr.
"use strict";
const { readUleb, readSleb } = require("./leb.js");
const B = require("./bang-ma.js");

const I32 = 0x7f, I64 = 0x7e, F32 = 0x7d, F64 = 0x7c, V128 = 0x7b;
const NUM = t => t === I32 || t === I64 || t === F32 || t === F64;
const FUNCREF = 0x70, EXTERNREF = 0x6f;
const REF = t => t === FUNCREF || t === EXTERNREF;
// tham chiếu cất trong ô 8 byte, 0 = null. funcref: hàm f = f + 1. externref: số 64 bit khác 0 do bên ngoài đưa vào
// (ở chế độ "goi" là đúng số trong đối số); mô-đun chỉ chép, so với null, không đọc được bên trong.
// v128: mô-đun có v128 ở đâu đó (kiểu, biến, mã @253) thì mọi ô thành 16 byte (xem "ô rộng" ở compileFunc)
const VAL = t => NUM(t) || REF(t) || t === V128;
const TRAPS = { unreachable: 1, div0: 2, overflow: 3, oob: 4, stack: 5, conv: 6, table: 7, null: 8, sig: 9 };
const TRAP_MSG = { 1: "unreachable", 2: "integer divide by zero", 3: "integer overflow", 4: "out of bounds memory access", 5: "call stack exhausted", 6: "invalid conversion to integer",
  7: "out of bounds table access", 8: "uninitialized element", 9: "indirect call type mismatch" };
const TABLE_CAP = 65536;
// WASI preview1 dịch thẳng ra lời gọi hệ thống Linux aarch64. Chữ ký lấy từ bảng chung src/wasi.js.
const WASI = require("./wasi.js");
const WASI_MODULE = WASI.MODULE;
const AW = require("./arm64-wasi.js");
const WASI_DONE = { ...WASI.FUNCS };                // đủ 46 hàm; chỗ khác Node ghi trong docs/WASI.md
const { LINUX_ERRNO, ERRMAP } = AW;
const PAGE = 65536;

class Arm64Error extends Error { constructor(msg) { super(msg); this.name = "Arm64Error"; } }
const opName = c => (B.BY_CODE.get(c) ? `@${c} (${B.BY_CODE.get(c).ref})` : `@${c}`);

// ---------------- Đọc mô-đun ----------------
function parse(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b[0] !== 0 || b[1] !== 0x61 || b[2] !== 0x73 || b[3] !== 0x6d || b[4] !== 1) throw new Arm64Error("không phải tệp .wasm bản 1");
  let p = 8;
  const u = () => { const [v, q] = readUleb(b, p); p = q; return Number(v); };
  const vt = () => { const t = b[p++]; if (!VAL(t)) throw new Arm64Error(`kiểu ${B.T[t] || t} chưa hỗ trợ ở bước này (chỉ i32, i64, f32, f64, v128, funcref, externref)`); return t; };
  const m = { types: [], funcTypes: [], imports: [], nimp: 0, memory: null, tables: [], globals: [], exports: [], start: null, data: [], elems: [], codes: [] };
  const constExpr = () => {
    const op = b[p++]; let v;
    if (op === 0x41) { const [x, q] = readSleb(b, p, 32); p = q; v = BigInt.asUintN(32, x); }
    else if (op === 0x42) { const [x, q] = readSleb(b, p, 64); p = q; v = BigInt.asUintN(64, x); }
    else if (op === 0x43) { v = BigInt(new DataView(b.buffer, b.byteOffset + p, 4).getUint32(0, true)); p += 4; }       // f32: 4 byte thô
    else if (op === 0x44) { v = new DataView(b.buffer, b.byteOffset + p, 8).getBigUint64(0, true); p += 8; }            // f64: 8 byte thô
    else if (op === 0xd0) { if (!REF(b[p++])) throw new Arm64Error("ref.null kiểu lạ"); v = 0n; }
    else if (op === 0xd2) { v = BigInt(u() + 1); }                                                                    // ref.func f -> f + 1
    else if (op === 0xfd) {                                                                                           // v128.const: 16 byte thô
      if (u() !== 12) throw new Arm64Error("biểu thức hằng v128 chỉ nhận v128.const");
      const dv = new DataView(b.buffer, b.byteOffset + p, 16); v = dv.getBigUint64(0, true) | (dv.getBigUint64(8, true) << 64n); p += 16;
    }
    else throw new Arm64Error(`biểu thức hằng ${opName(op)} chưa hỗ trợ`);
    if (b[p++] !== 0x0b) throw new Arm64Error("biểu thức hằng thiếu @11");
    return { op, v };
  };
  while (p < b.length) {
    const id = b[p++], size = u(), end = p + size;
    switch (id) {
      case 0: break;
      case 1: for (let n = u(); n--;) {
        if (b[p++] !== 0x60) throw new Arm64Error("kiểu hàm lạ");
        const params = []; for (let k = u(); k--;) params.push(vt());
        const results = []; for (let k = u(); k--;) results.push(vt());
        m.types.push({ params, results });
      } break;
      case 2: for (let n = u(); n--;) {                         // hàm nhập: đứng trước hàm tự có trong dãy số hàm
        const str = () => { const len = u(); const t = new TextDecoder("utf-8", { ignoreBOM: true }).decode(b.slice(p, p + len)); p += len; return t; };
        const mod = str(), name = str(), kind = b[p++];
        if (kind !== 0) throw new Arm64Error(`chỉ nhập được hàm (nhập ${mod}.${name} loại ${kind} chưa hỗ trợ)`);
        const type = u(); m.imports.push({ module: mod, name, type }); m.funcTypes.push(type);
      } m.nimp = m.imports.length; break;
      case 3: for (let n = u(); n--;) m.funcTypes.push(u()); break;
      case 4: for (let n = u(); n--;) {
        const type = b[p++]; if (!REF(type)) throw new Arm64Error("bảng chỉ chứa được funcref hoặc externref");
        const f = b[p++]; const min = u(); const max = f & 1 ? u() : null;
        if (f & ~1) throw new Arm64Error("bảng 64 bit chưa hỗ trợ");
        m.tables.push({ type, min, max });
      } break;
      case 5: {
        const n = u(); if (n > 1) throw new Arm64Error("chỉ một bộ nhớ");
        if (n) { const f = b[p++]; const min = u(); const max = f & 1 ? u() : null; if (f & ~1) throw new Arm64Error("bộ nhớ dùng chung/64 bit chưa hỗ trợ"); m.memory = { min, max }; }
        break;
      }
      case 6: for (let n = u(); n--;) { const type = vt(); const mut = b[p++]; m.globals.push({ type, mut, init: constExpr() }); } break;
      case 7: for (let n = u(); n--;) { const len = u(); const name = new TextDecoder("utf-8", { ignoreBOM: true }).decode(b.slice(p, p + len)); p += len; const kind = b[p++]; m.exports.push({ name, kind, index: u() }); } break;
      case 8: m.start = u(); break;
      case 9: for (let n = u(); n--;) {                         // 8 dạng đoạn phần tử (cờ 0..7)
        const f = u(); if (f > 7) throw new Arm64Error(`đoạn phần tử dạng ${f} không có`);
        const mode = f & 1 ? (f & 2 ? "declarative" : "passive") : "active";
        let table = 0, offset = null;
        if (mode === "active") {
          if (f & 2) table = u();
          const off = constExpr(); if (off.op !== 0x41) throw new Arm64Error("độ lệch đoạn phần tử phải là i32.const");
          offset = Number(off.v);
        }
        let type = FUNCREF;
        if (f & 3) { const k = b[p++]; if ((f & 4) ? !REF(k) : k !== 0) throw new Arm64Error("kiểu đoạn phần tử lạ"); if (f & 4) type = k; }
        const items = [];
        for (let k = u(); k--;) {
          if (!(f & 4)) { items.push(u() + 1); continue; }
          const e = constExpr(); if (e.op !== 0xd0 && e.op !== 0xd2) throw new Arm64Error("phần tử phải là ref.func hoặc ref.null");
          if (e.op === 0xd2 && type !== FUNCREF) throw new Arm64Error("đoạn externref không chứa được ref.func");
          items.push(Number(e.v));
        }
        m.elems.push({ mode, table, offset, items, type });
      } break;
      case 10: for (let n = u(); n--;) {
        const len = u(), cend = p + len, locals = [];
        for (let g = u(); g--;) { const c = u(); const t = vt(); for (let k = 0; k < c; k++) locals.push(t); }
        m.codes.push({ locals, start: p, end: cend }); p = cend;
      } break;
      case 11: for (let n = u(); n--;) {
        const f = u(); if (f > 2) throw new Arm64Error(`đoạn dữ liệu dạng ${f} không có`);
        let offset = null;
        if (f !== 1) {
          if (f === 2 && u() !== 0) throw new Arm64Error("chỉ một bộ nhớ");
          const off = constExpr(); if (off.op !== 0x41) throw new Arm64Error("độ lệch đoạn dữ liệu phải là i32.const");
          offset = Number(off.v);
        }
        const len = u(); m.data.push({ mode: f === 1 ? "passive" : "active", offset, bytes: b.slice(p, p + len) }); p += len;
      } break;
      case 12: u(); break;
      default: throw new Arm64Error(`phần ${id} chưa hỗ trợ`);
    }
    if (id !== 0 && p !== end) throw new Arm64Error(`phần ${id} đọc lệch`);
    p = end;
  }
  if (m.codes.length !== m.funcTypes.length - m.nimp) throw new Arm64Error("số thân hàm khác số hàm");
  m.bytes = b;
  return m;
}

// ---------------- Sinh lệnh ARM64 ----------------
// Nạp hằng 64 bit vào thanh ghi bằng movz + movk (mỗi lệnh 16 bit), không dùng bể hằng.
function movImm(reg, v, bits) {
  v = BigInt.asUintN(bits, BigInt(v));
  const r = bits === 32 ? "w" + reg : "x" + reg, out = [];
  let first = true;
  for (let s = 0; s < bits; s += 16) {
    const h = Number((v >> BigInt(s)) & 0xffffn);
    if (h === 0 && !(first && s + 16 >= bits)) continue;
    out.push(`${first ? "movz" : "movk"} ${r}, #${h}, lsl #${s}`); first = false;
  }
  if (first) out.push(`movz ${r}, #0`);
  return out;
}

const CMP32 = { 70: "eq", 71: "ne", 72: "lt", 73: "lo", 74: "gt", 75: "hi", 76: "le", 77: "ls", 78: "ge", 79: "hs" };
const CMP64 = { 81: "eq", 82: "ne", 83: "lt", 84: "lo", 85: "gt", 86: "hi", 87: "le", 88: "ls", 89: "ge", 90: "hs" };
// [mã, phép ARM64] cho phép hai ngôi không bẫy; w = 32 bit, x = 64 bit
const BIN = {
  106: ["w", "add"], 107: ["w", "sub"], 108: ["w", "mul"], 113: ["w", "and"], 114: ["w", "orr"], 115: ["w", "eor"],
  116: ["w", "lsl"], 117: ["w", "asr"], 118: ["w", "lsr"], 120: ["w", "ror"],
  124: ["x", "add"], 125: ["x", "sub"], 126: ["x", "mul"], 131: ["x", "and"], 132: ["x", "orr"], 133: ["x", "eor"],
  134: ["x", "lsl"], 135: ["x", "asr"], 136: ["x", "lsr"], 138: ["x", "ror"],
};
// Số thực. Ô ngăn xếp giữ nguyên bit (f32 nới bằng 0 lên 8 byte), nên nạp ghi, reinterpret, select chỉ chép bit.
// Ghi một thanh ghi s (32 bit) thì ARM64 xoá phần trên của thanh ghi vectơ, nên "str d" vẫn giữ 32 bit cao bằng 0.
const FUN = { 141: ["s", "frintp"], 142: ["s", "frintm"], 143: ["s", "frintz"], 144: ["s", "frintn"], 145: ["s", "fsqrt"],
  155: ["d", "frintp"], 156: ["d", "frintm"], 157: ["d", "frintz"], 158: ["d", "frintn"], 159: ["d", "fsqrt"] };
const FBIN = { 146: ["s", "fadd"], 147: ["s", "fsub"], 148: ["s", "fmul"], 149: ["s", "fdiv"], 150: ["s", "fmin"], 151: ["s", "fmax"],
  160: ["d", "fadd"], 161: ["d", "fsub"], 162: ["d", "fmul"], 163: ["d", "fdiv"], 164: ["d", "fmin"], 165: ["d", "fmax"] };
// so sánh sau fcmp: khi có NaN (không thứ tự) cờ là 0011, nên lt dùng mi, le dùng ls; cả hai ra 0, chỉ ne ra 1
const FCMP = { 91: "eq", 92: "ne", 93: "mi", 94: "gt", 95: "ls", 96: "ge" };
// abs, neg, copysign chỉ đổi bit dấu (đặc tả đòi giữ nguyên NaN), làm bằng phép số nguyên
const FSIGN = { 139: ["w", "abs"], 140: ["w", "neg"], 152: ["w", "copysign"], 153: ["x", "abs"], 154: ["x", "neg"], 166: ["x", "copysign"] };
// int -> float: [lệnh, thanh ghi nguồn, thanh ghi đích]
const FCVT = { 178: ["scvtf", "w", "s"], 179: ["ucvtf", "w", "s"], 180: ["scvtf", "x", "s"], 181: ["ucvtf", "x", "s"],
  183: ["scvtf", "w", "d"], 184: ["ucvtf", "w", "d"], 185: ["scvtf", "x", "d"], 186: ["ucvtf", "x", "d"] };
// float -> int có bẫy: [nguồn, đích, có dấu]. ARM64 fcvtz* tự bão hoà và đổi NaN thành 0, nên phải kiểm trước.
const FTRUNC = { 168: ["s", "w", 1], 169: ["s", "w", 0], 170: ["d", "w", 1], 171: ["d", "w", 0],
  174: ["s", "x", 1], 175: ["s", "x", 0], 176: ["d", "x", 1], 177: ["d", "x", 0] };
// bão hoà (@252:0 .. @252:7): đúng nghĩa fcvtz* của ARM64
const FSAT = [["s", "w", 1], ["s", "w", 0], ["d", "w", 1], ["d", "w", 0], ["s", "x", 1], ["s", "x", 0], ["d", "x", 1], ["d", "x", 0]];
function fbits(x, r) {                                                  // bit của số thực x ở dạng f32 (r = "s") hoặc f64
  const dv = new DataView(new ArrayBuffer(8));
  if (r === "s") { dv.setFloat32(0, x); if (dv.getFloat32(0) !== x) throw new Error("không biểu diễn đúng"); return BigInt(dv.getUint32(0)); }
  dv.setFloat64(0, x); return dv.getBigUint64(0);
}
// khoảng hợp lệ của phép cắt: [cận dưới, cận dưới có lấy không, cận trên (luôn loại)]
function truncRange(src, dst, signed) {
  const bitsN = dst === "w" ? 32 : 64;
  if (!signed) return [-1, false, 2 ** bitsN];
  const lo = -(2 ** (bitsN - 1));
  if (src === "d" && bitsN === 32) return [lo - 1, false, 2 ** 31];  // f64 biểu diễn được -2^31 - 1
  return [lo, true, 2 ** (bitsN - 1)];                               // các số sát dưới -2^(n-1) không biểu diễn được
}

// nạp/ghi: mã -> [lệnh ARM64, thanh ghi, số byte]
const LOAD = {
  40: ["ldr", "w", 4], 41: ["ldr", "x", 8], 42: ["ldr", "w", 4], 43: ["ldr", "x", 8], 44: ["ldrsb", "w", 1], 45: ["ldrb", "w", 1], 46: ["ldrsh", "w", 2], 47: ["ldrh", "w", 2],
  48: ["ldrsb", "x", 1], 49: ["ldrb", "w", 1], 50: ["ldrsh", "x", 2], 51: ["ldrh", "w", 2], 52: ["ldrsw", "x", 4], 53: ["ldr", "w", 4],
};
const STORE = { 54: ["str", "w", 4], 55: ["str", "x", 8], 56: ["str", "w", 4], 57: ["str", "x", 8], 58: ["strb", "w", 1], 59: ["strh", "w", 2], 60: ["strb", "w", 1], 61: ["strh", "w", 2], 62: ["str", "w", 4] };

// ---------------- SIMD (@253:k) sang NEON ----------------
// v128 nằm nguyên 16 byte trong ô (làn 0 ở byte thấp nhất), đúng thứ tự làn của thanh ghi NEON khi nạp bằng "ldr q".
const SIMD_OPS = B.OPS.filter(o => o.key.startsWith("253:"));
const SIMD_IMM = Object.fromEntries(SIMD_OPS.map(o => [o.sub, o.imm || ""]));
const SIMD_NAME = Object.fromEntries(SIMD_OPS.map(o => [o.sub, o.ref]));
// hai ngôi một lệnh: [lệnh, cách xếp làn, đảo hai toán hạng]; "ne" = cmeq rồi đảo bit
const VBIN = {};
[[35, "16b"], [45, "8h"], [55, "4s"]].forEach(([k0, a]) =>                // eq ne lt_s lt_u gt_s gt_u le_s le_u ge_s ge_u
  [["cmeq"], ["ne"], ["cmgt", 1], ["cmhi", 1], ["cmgt"], ["cmhi"], ["cmge", 1], ["cmhs", 1], ["cmge"], ["cmhs"]].forEach(([ins, sw], j) => { VBIN[k0 + j] = [ins, a, !!sw]; }));
Object.assign(VBIN, { 214: ["cmeq", "2d"], 215: ["ne", "2d"], 216: ["cmgt", "2d", true], 217: ["cmgt", "2d"], 218: ["cmge", "2d", true], 219: ["cmge", "2d"],
  78: ["and", "16b"], 79: ["bic", "16b"], 80: ["orr", "16b"], 81: ["eor", "16b"],
  149: ["mul", "8h"], 130: ["sqrdmulh", "8h"], 174: ["add", "4s"], 177: ["sub", "4s"], 181: ["mul", "4s"], 182: ["smin", "4s"], 183: ["umin", "4s"],
  184: ["smax", "4s"], 185: ["umax", "4s"], 206: ["add", "2d"], 209: ["sub", "2d"] });
[[110, "16b"], [142, "8h"]].forEach(([k0, a]) =>                          // add add_sat_s add_sat_u sub sub_sat_s sub_sat_u . . min_s min_u max_s max_u . avgr_u
  [[0, "add"], [1, "sqadd"], [2, "uqadd"], [3, "sub"], [4, "sqsub"], [5, "uqsub"], [8, "smin"], [9, "umin"], [10, "smax"], [11, "umax"], [13, "urhadd"]].forEach(([j, ins]) => { VBIN[k0 + j] = [ins, a]; }));
// số thực: so sánh (lt, le đổi chỗ hai nguồn; NaN cho sai như WebAssembly), cộng trừ nhân chia, min max
[[65, "4s"], [71, "2d"]].forEach(([k0, a]) =>                            // eq ne lt gt le ge
  [["fcmeq"], ["fne"], ["fcmgt", 1], ["fcmgt"], ["fcmge", 1], ["fcmge"]].forEach(([ins, sw], j) => { VBIN[k0 + j] = [ins, a, !!sw]; }));
[[228, "4s"], [240, "2d"]].forEach(([k0, a]) =>                          // add sub mul div min max: FMIN/FMAX ra NaN khi có NaN, -0 < +0
  ["fadd", "fsub", "fmul", "fdiv", "fmin", "fmax"].forEach((ins, j) => { VBIN[k0 + j] = [ins, a]; }));
// một ngôi: lệnh trên v0 (mảng = nhiều lệnh)
const VUN = { 77: "mvn v0.16b, v0.16b", 96: "abs v0.16b, v0.16b", 97: "neg v0.16b, v0.16b", 98: "cnt v0.16b, v0.16b",
  128: "abs v0.8h, v0.8h", 129: "neg v0.8h, v0.8h", 160: "abs v0.4s, v0.4s", 161: "neg v0.4s, v0.4s", 192: "abs v0.2d, v0.2d", 193: "neg v0.2d, v0.2d",
  124: "saddlp v0.8h, v0.16b", 125: "uaddlp v0.8h, v0.16b", 126: "saddlp v0.4s, v0.8h", 127: "uaddlp v0.4s, v0.8h",
  // số thực: abs, neg chỉ đổi bit dấu (đúng từng bit với NaN); làm tròn: ceil = frintp, floor = frintm, trunc = frintz, nearest = frintn
  224: "fabs v0.4s, v0.4s", 225: "fneg v0.4s, v0.4s", 227: "fsqrt v0.4s, v0.4s", 236: "fabs v0.2d, v0.2d", 237: "fneg v0.2d, v0.2d", 239: "fsqrt v0.2d, v0.2d",
  103: "frintp v0.4s, v0.4s", 104: "frintm v0.4s, v0.4s", 105: "frintz v0.4s, v0.4s", 106: "frintn v0.4s, v0.4s",
  116: "frintp v0.2d, v0.2d", 117: "frintm v0.2d, v0.2d", 122: "frintz v0.2d, v0.2d", 148: "frintn v0.2d, v0.2d",
  // đổi kiểu: fcvtzs/fcvtzu bão hoà và cho 0 với NaN, đúng trunc_sat; lệnh ghi .2s xoá 64 bit cao, đúng đuôi _zero
  248: "fcvtzs v0.4s, v0.4s", 249: "fcvtzu v0.4s, v0.4s", 250: "scvtf v0.4s, v0.4s", 251: "ucvtf v0.4s, v0.4s",
  252: ["fcvtzs v0.2d, v0.2d", "sqxtn v0.2s, v0.2d"], 253: ["fcvtzu v0.2d, v0.2d", "uqxtn v0.2s, v0.2d"],
  254: ["sxtl v0.2d, v0.2s", "scvtf v0.2d, v0.2d"], 255: ["uxtl v0.2d, v0.2s", "ucvtf v0.2d, v0.2d"],
  94: "fcvtn v0.2s, v0.2d", 95: "fcvtl v0.2d, v0.2s" };
[[135, "8h", "8b", "16b"], [167, "4s", "4h", "8h"], [199, "2d", "2s", "4s"]].forEach(([k0, d, lo, hi]) => {   // extend_low_s, extend_high_s, extend_low_u, extend_high_u
  VUN[k0] = `sxtl v0.${d}, v0.${lo}`; VUN[k0 + 1] = `sxtl2 v0.${d}, v0.${hi}`; VUN[k0 + 2] = `uxtl v0.${d}, v0.${lo}`; VUN[k0 + 3] = `uxtl2 v0.${d}, v0.${hi}`;
});
// hai ngôi nhiều lệnh (v0, v1 -> v0)
const V2 = { 101: ["sqxtn v0.8b, v0.8h", "sqxtn2 v0.16b, v1.8h"], 102: ["sqxtun v0.8b, v0.8h", "sqxtun2 v0.16b, v1.8h"],
  133: ["sqxtn v0.4h, v0.4s", "sqxtn2 v0.8h, v1.4s"], 134: ["sqxtun v0.4h, v0.4s", "sqxtun2 v0.8h, v1.4s"],
  186: ["smull v2.4s, v0.4h, v1.4h", "smull2 v3.4s, v0.8h, v1.8h", "addp v0.4s, v2.4s, v3.4s"] };            // dot: tích từng cặp rồi cộng đôi một
// pmin = b < a ? b : a, pmax = a < b ? b : a: chọn nguyên bit bằng mặt nạ so sánh (khác FMIN/FMAX khi có NaN hay ±0)
[[234, "4s"], [246, "2d"]].forEach(([k, a]) => {
  V2[k] = [`fcmgt v2.${a}, v0.${a}, v1.${a}`, "bsl v2.16b, v1.16b, v0.16b", "mov v0.16b, v2.16b"];
  V2[k + 1] = [`fcmgt v2.${a}, v1.${a}, v0.${a}`, "bsl v2.16b, v1.16b, v0.16b", "mov v0.16b, v2.16b"];
});
[[156, "8h", "8b", "16b"], [188, "4s", "4h", "8h"], [220, "2d", "2s", "4s"]].forEach(([k0, d, lo, hi]) => {   // extmul low_s, high_s, low_u, high_u
  V2[k0] = [`smull v0.${d}, v0.${lo}, v1.${lo}`]; V2[k0 + 1] = [`smull2 v0.${d}, v0.${hi}, v1.${hi}`];
  V2[k0 + 2] = [`umull v0.${d}, v0.${lo}, v1.${lo}`]; V2[k0 + 3] = [`umull2 v0.${d}, v0.${hi}, v1.${hi}`];
});
// dịch: [cách xếp, độ rộng làn, loại]. Độ dịch lấy mod độ rộng; dịch phải = sshl/ushl với độ dịch âm.
const VSHIFT = {};
[[107, "16b", 8], [139, "8h", 16], [171, "4s", 32], [203, "2d", 64]].forEach(([k0, a, w]) => ["shl", "shr_s", "shr_u"].forEach((kind, j) => { VSHIFT[k0 + j] = [a, w, kind]; }));
const VLOADX = { 1: "sxtl v0.8h, v0.8b", 2: "uxtl v0.8h, v0.8b", 3: "sxtl v0.4s, v0.4h", 4: "uxtl v0.4s, v0.4h", 5: "sxtl v0.2d, v0.2s", 6: "uxtl v0.2d, v0.2s" };
// lấy làn: [lệnh, cỡ làn, số làn]; thay làn: [thanh ghi, cỡ làn, số làn]
const VEXT = { 21: ["smov w9", "b", 16], 22: ["umov w9", "b", 16], 24: ["smov w9", "h", 8], 25: ["umov w9", "h", 8], 27: ["umov w9", "s", 4], 29: ["umov x9", "d", 2], 31: ["umov w9", "s", 4], 33: ["umov x9", "d", 2] };
const VREP = { 23: ["w", "b", 16], 26: ["w", "h", 8], 28: ["w", "s", 4], 30: ["x", "d", 2], 32: ["w", "s", 4], 34: ["x", "d", 2] };

function compile(bytes, opts = {}) {
  // Bộ dịch tin rằng kiểu trên ngăn xếp đã đúng; mô-đun sai thì dừng ở đây thay vì sinh mã đọc ô ngoài khung.
  if (typeof WebAssembly !== "undefined" && !WebAssembly.validate(bytes)) throw new Arm64Error("mô-đun không hợp lệ theo WebAssembly (sai kiểu trên ngăn xếp?)");
  const m = parse(bytes);
  // trần memory.grow: không quá số tối đa mô-đun khai / the declared maximum is never exceeded
  const capPages = m.memory ? Math.min(m.memory.max ?? 65536, opts.maxPages ?? m.memory.max ?? 256, 65536) : 0;
  if (m.memory && m.memory.min > capPages) throw new Arm64Error(`bộ nhớ cần ${m.memory.min} trang, vượt trần ${capPages}`);
  for (const d of m.data) {
    if (!m.memory && d.mode === "active") throw new Arm64Error("có đoạn dữ liệu chủ động mà không có bộ nhớ");
    if (d.mode === "active" && d.offset + d.bytes.length > m.memory.min * PAGE) throw new Arm64Error("đoạn dữ liệu vượt bộ nhớ ban đầu (WebAssembly cũng báo lỗi khi nạp)");
  }
  // hàm nhập: chỉ nhận các hàm WASI preview1 đã làm (WASI_DONE); hàm khác báo lỗi rõ, không trả bừa
  for (const im of m.imports) {
    if (im.module !== WASI_MODULE || !WASI_DONE[im.name]) throw new Arm64Error(`hàm nhập ${im.module}.${im.name} chưa hỗ trợ (ARM64 chỉ nhận WASI preview1)`);
    const t = m.types[im.type], want = WASI_DONE[im.name];
    if (t.params.join() !== want[0].join() || t.results.join() !== want[1].join()) throw new Arm64Error(`hàm nhập ${im.name} sai chữ ký WASI`);
  }
  // chế độ: "wasi" = chương trình WASI (ELF tự gọi _start của mô-đun, đối số và biến môi trường lấy từ Linux),
  // "goi" = đọc lệnh gọi từ stdin như các bước trước. Mặc định: có nhập WASI và xuất _start () -> () thì là "wasi".
  const startExp = m.exports.find(e => e.kind === 0 && e.name === "_start");
  const isCmd = startExp && m.types[m.funcTypes[startExp.index]].params.length === 0 && m.types[m.funcTypes[startExp.index]].results.length === 0;
  m.mode = opts.mode || (m.imports.length && isCmd ? "wasi" : "goi");
  if (m.mode === "wasi" && !isCmd) throw new Arm64Error("chế độ wasi cần hàm xuất _start không tham số, không kết quả");
  m.startFn = isCmd ? startExp.index : null;
  // bảng: cất trong vùng nhớ tĩnh, sức chứa = tối đa đã khai (không khai thì TABLE_CAP), không quá TABLE_CAP ô
  m.tables.forEach((t, i) => {
    t.cap = Math.min(t.max ?? TABLE_CAP, TABLE_CAP);
    if (t.min > t.cap) throw new Arm64Error(`bảng ${i} cần ${t.min} ô, vượt trần ${t.cap}`);
  });
  for (const e of m.elems) {
    for (const it of e.items) if (it > m.funcTypes.length) throw new Arm64Error(`đoạn phần tử trỏ tới hàm ${it - 1} không có`);
    if (e.mode !== "active") continue;
    if (!m.tables[e.table]) throw new Arm64Error(`không có bảng ${e.table}`);
    if (m.tables[e.table].type !== e.type) throw new Arm64Error(`đoạn phần tử khác kiểu bảng ${e.table}`);
    if (e.offset + e.items.length > m.tables[e.table].min) throw new Arm64Error("đoạn phần tử vượt bảng ban đầu (WebAssembly cũng báo lỗi khi nạp)");
  }
  // chữ ký chuẩn: hai kiểu cùng tham số và kết quả thì cùng số (call_indirect so chữ ký theo cấu trúc, không theo chỉ số)
  m.canon = m.types.map(t => m.types.findIndex(x => x.params.join() === t.params.join() && x.results.join() === t.results.join()));
  m._cap = capPages;
  // Ô rộng: có v128 trong kiểu, biến cục bộ hay biến toàn cục thì dịch ngay với ô 16 byte; gặp mã @253 hay khối,
  // select kiểu v128 khi đang dịch ô 8 byte thì dịch lại từ đầu với ô 16 byte. Mô-đun không có v128 giữ nguyên ô 8 byte.
  m.wide = m.types.some(t => t.params.includes(V128) || t.results.includes(V128)) || m.codes.some(c => c.locals.includes(V128)) || m.globals.some(g => g.type === V128);
  for (;;) {
    try { return compileAll(m, capPages, opts); }
    catch (e) { if (e !== NEED_WIDE || m.wide) throw e; m.wide = true; }
  }
}
const NEED_WIDE = new Arm64Error("cần ô 16 byte");

function compileAll(m, capPages, opts) {
  const out = [];
  const L = s => out.push("    " + s);
  let labelN = 0;
  const newLabel = () => `.L${labelN++}`;
  const S = m.wide ? 16 : 8;
  if (S * m.globals.length > 32768) throw new Arm64Error(`quá nhiều biến toàn cục (${m.globals.length})`);

  m.codes.forEach((code, ci) => compileFunc(m, m.nimp + ci, code, L, out, newLabel));
  out.unshift(
    "// Sinh bởi src/arm64.js từ một mô-đun @_x. Đích: AArch64 Linux, liên kết tĩnh, không cần thư viện C.",
    "    .text", "    .p2align 2");
  emitRuntime(m, out, capPages, opts);
  const funcs = m.funcTypes.map((t, i) => ({ index: i, params: m.types[t].params, results: m.types[t].results, name: (m.exports.find(e => e.kind === 0 && e.index === i) || {}).name, ...(i < m.nimp ? { import: m.imports[i].module + "." + m.imports[i].name } : {}) }));
  return { asm: out.join("\n") + "\n", funcs, capPages, module: m, wide: m.wide };
}

function compileFunc(m, fi, code, L, out, newLabel) {
  const type = m.types[m.funcTypes[fi]];
  const b = m.bytes;
  const locals = [...type.params, ...code.locals];
  const NL = locals.length;
  // Ô rộng (m.wide): mọi ô ngăn xếp, biến cục bộ, tham số, kết quả là 16 byte và được chép nguyên 16 byte (thanh ghi q),
  // để v128 đi qua mọi đường như số khác. i32, i64, f32, f64, tham chiếu vẫn nằm ở 8 byte thấp của ô như ô hẹp.
  const S = m.wide ? 16 : 8, CP = m.wide ? "q" : "x";
  // Lượt 1: đo chiều cao ngăn xếp lớn nhất (để đặt khung) bằng chính lượt sinh mã, chạy hai lần.
  let maxH = 0;
  const run = (emit) => {
    const lines = [];
    const E = emit ? s => lines.push("    " + s) : () => {};
    const slot = k => S * (NL + k);           // độ lệch so với sp của ô ngăn xếp thứ k
    const loc = i => S * i;
    const addSp = (r, off) => { if (off < 4096) E(`add x${r}, sp, #${off}`); else { movImm(16, off, 64).forEach(E); E(`add x${r}, sp, x16`); } };
    let h = 0, p = code.start, dead = false, deadDepth = 0;
    const push = n => { h += n; if (h > maxH) maxH = h; };
    const u = () => { const [v, q] = readUleb(b, p); p = q; return Number(v); };
    const ctrl = [];
    const fnEnd = newLabel();
    ctrl.push({ kind: "func", height: 0, params: [], results: type.results, label: fnEnd });
    const blockType = () => {
      const t = b[p];
      if (t === 0x40) { p++; return { params: [], results: [] }; }
      if (VAL(t)) { if (t === V128 && !m.wide) throw NEED_WIDE; p++; return { params: [], results: [t] }; }
      if (t >= 0x6f && t <= 0x7d) throw new Arm64Error(`kiểu khối ${B.T[t] || t} chưa hỗ trợ`);
      const [v, q] = readSleb(b, p, 33); p = q; return m.types[Number(v)];
    };
    const ld = (r, k, w) => E(`ldr ${w || "x"}${r}, [sp, #${slot(k)}]`);
    const st = (r, k, w) => E(`str ${w || "x"}${r}, [sp, #${slot(k)}]`);
    const fr = (r, k, t) => E(`ldr ${t}${r}, [sp, #${slot(k)}]`);           // nạp số thực: t = "s" (f32) hoặc "d" (f64)
    const fw = (r, k) => E(`str d${r}, [sp, #${slot(k)}]`);                 // ghi 8 byte; sau lệnh s, 32 bit cao đã là 0
    const adr = (r, sym) => { E(`adrp x${r}, ${sym}`); E(`add x${r}, x${r}, :lo12:${sym}`); };
    const table = t => { if (!m.tables[t]) throw new Arm64Error(`không có bảng ${t}`); return t; };
    const eseg = i => { if (!m.elems[i]) throw new Arm64Error(`không có đoạn phần tử ${i}`); return i; };
    const dseg = i => { if (!m.data[i]) throw new Arm64Error(`không có đoạn dữ liệu ${i}`); return i; };
    // chỉ số i32 ở x9 so với cỡ bảng t; x10 = gốc bảng
    const tabIndex = (t) => { adr(10, `__tsz${t}`); E("ldr x11, [x10]"); E("cmp x9, x11"); E(`b.hs ${trap("table")}`); adr(10, `__tab${t}`); };
    const moveTo = (target) => {                                  // chép giá trị mang theo khi nhảy tới nhãn
      const ar = target.kind === "loop" ? target.params.length : target.results.length;
      for (let i = 0; i < ar; i++) if (target.height + i !== h - ar + i) { ld(9, h - ar + i, CP); st(9, target.height + i, CP); }
      return target.kind === "loop" ? target.start : target.label;
    };
    const branch = d => { const t = ctrl[ctrl.length - 1 - d]; if (!t) throw new Arm64Error("nhảy quá số khối"); E(`b ${moveTo(t)}`); };
    const trap = k => `__trap_${k}`;
    const memCheck = (size) => {                                  // x10 = địa chỉ hiệu dụng 64 bit
      E(`add x12, x10, #${size}`); E(`cmp x12, x27`); E(`b.hi ${trap("oob")}`);
    };
    const memarg = () => { u(); const off = u(); return off; };
    const ea = (k, off) => {                                      // địa chỉ ở ô k (i32, đã nới không dấu) + độ lệch -> x10
      ld(10, k);
      if (off) { if (off < 4096) E(`add x10, x10, #${off}`); else { movImm(12, off, 64).forEach(E); E(`add x10, x10, x12`); } }
    };
    // ---- SIMD (@253:k) sang NEON: v0, v1, v2 nhận toán hạng từ ô, kết quả từ v0 (hay v2) ghi lại ô; v3 làm nháp ----
    const vld = (r, k) => ld(r, k, "q"), vst = (r, k) => st(r, k, "q");
    const laneImm = n => { const l = b[p++]; if (l >= n) throw new Arm64Error(`làn ${l} vượt số làn ${n}`); return l; };
    const v16 = () => { const dv = new DataView(b.buffer, b.byteOffset + p, 16); p += 16; return [dv.getBigUint64(0, true), dv.getBigUint64(8, true)]; };
    const needMem = () => { if (!m.memory) throw new Arm64Error("lệnh bộ nhớ mà không có bộ nhớ"); };
    const simd = k => {
      if (SIMD_IMM[k] === undefined) throw new Arm64Error(`mã @253:${k} không có`);
      if (emit) E(`// ${SIMD_NAME[k]}`);
      if (VBIN[k]) {
        const [ins, a, sw] = VBIN[k]; vld(0, h - 2); vld(1, h - 1); h--;
        if (ins === "ne" || ins === "fne") { E(`${ins === "ne" ? "cmeq" : "fcmeq"} v0.${a}, v0.${a}, v1.${a}`); E("mvn v0.16b, v0.16b"); }
        else E(`${ins} v0.${a}, v${sw ? 1 : 0}.${a}, v${sw ? 0 : 1}.${a}`);
        vst(0, h - 1); return;
      }
      if (VUN[k]) { vld(0, h - 1); [].concat(VUN[k]).forEach(E); vst(0, h - 1); return; }
      if (V2[k]) { vld(0, h - 2); vld(1, h - 1); h--; V2[k].forEach(E); vst(0, h - 1); return; }
      if (VSHIFT[k]) {
        const [a, w, kind] = VSHIFT[k], x = w === 64 ? "x" : "w";
        vld(0, h - 2); ld(9, h - 1, "w"); h--;
        E(`and w9, w9, #${w - 1}`); if (kind !== "shl") E(`neg ${x}9, ${x}9`);
        E(`dup v1.${a}, ${x}9`); E(`${kind === "shr_s" ? "sshl" : "ushl"} v0.${a}, v0.${a}, v1.${a}`); vst(0, h - 1); return;
      }
      if (VEXT[k]) { const [ins, t, n] = VEXT[k], l = laneImm(n); vld(0, h - 1); E(`${ins}, v0.${t}[${l}]`); st(9, h - 1); return; }
      if (VREP[k]) { const [x, t, n] = VREP[k], l = laneImm(n); vld(0, h - 2); ld(9, h - 1, x); h--; E(`ins v0.${t}[${l}], ${x}9`); vst(0, h - 1); return; }
      switch (k) {
        case 0: case 1: case 2: case 3: case 4: case 5: case 6: {           // v128.load, load8x8_s ... load32x2_u
          needMem(); ea(h - 1, memarg()); memCheck(k ? 8 : 16); E("add x10, x28, x10");
          if (k === 0) E("ldr q0, [x10]"); else { E("ldr d0, [x10]"); E(VLOADX[k]); }
          vst(0, h - 1); return;
        }
        case 7: case 8: case 9: case 10: {                                  // load8_splat ... load64_splat
          needMem(); const j = k - 7; ea(h - 1, memarg()); memCheck(1 << j);
          E(`${["ldrb w9", "ldrh w9", "ldr w9", "ldr x9"][j]}, [x28, x10]`); E(`dup v0.${["16b", "8h", "4s", "2d"][j]}, ${j === 3 ? "x" : "w"}9`); vst(0, h - 1); return;
        }
        case 92: case 93: {                                                 // load32_zero, load64_zero: ghi thẳng 16 byte của ô
          needMem(); ea(h - 1, memarg()); memCheck(k === 92 ? 4 : 8); E(`ldr ${k === 92 ? "w" : "x"}9, [x28, x10]`);
          E(`str x9, [sp, #${slot(h - 1)}]`); E(`str xzr, [sp, #${slot(h - 1) + 8}]`); return;
        }
        case 11: { needMem(); const off = memarg(); vld(0, h - 1); ea(h - 2, off); h -= 2; memCheck(16); E("add x10, x28, x10"); E("str q0, [x10]"); return; }
        case 84: case 85: case 86: case 87: {                               // load8_lane ... load64_lane: (địa chỉ, v128) -> v128
          needMem(); const j = k - 84, off = memarg(), l = laneImm(16 >> j);
          ea(h - 2, off); memCheck(1 << j); E(`${["ldrb w9", "ldrh w9", "ldr w9", "ldr x9"][j]}, [x28, x10]`);
          vld(0, h - 1); h--; E(`ins v0.${"bhsd"[j]}[${l}], ${j === 3 ? "x" : "w"}9`); vst(0, h - 1); return;
        }
        case 88: case 89: case 90: case 91: {                               // store8_lane ... store64_lane
          needMem(); const j = k - 88, off = memarg(), l = laneImm(16 >> j);
          vld(0, h - 1); E(`umov ${j === 3 ? "x" : "w"}9, v0.${"bhsd"[j]}[${l}]`);
          ea(h - 2, off); h -= 2; memCheck(1 << j); E(`${["strb w9", "strh w9", "str w9", "str x9"][j]}, [x28, x10]`); return;
        }
        case 12: {                                                          // v128.const: ghi thẳng hai nửa 8 byte
          const [lo, hi] = v16();
          movImm(9, lo, 64).forEach(E); E(`str x9, [sp, #${slot(h)}]`); movImm(9, hi, 64).forEach(E); E(`str x9, [sp, #${slot(h) + 8}]`); push(1); return;
        }
        case 13: {                                                          // shuffle: tbl hai thanh ghi liền nhau, chỉ số < 32
          const [lo, hi] = v16();
          for (let i = 0; i < 16; i++) if (Number(((i < 8 ? lo : hi) >> BigInt(8 * (i % 8))) & 0xffn) >= 32) throw new Arm64Error("shuffle: chỉ số làn vượt 31");
          vld(1, h - 2); vld(2, h - 1); h--;
          movImm(9, lo, 64).forEach(E); movImm(10, hi, 64).forEach(E); E("fmov d3, x9"); E("ins v3.d[1], x10");
          E("tbl v0.16b, {v1.16b, v2.16b}, v3.16b"); vst(0, h - 1); return;
        }
        case 14: vld(0, h - 2); vld(1, h - 1); h--; E("tbl v0.16b, {v0.16b}, v1.16b"); vst(0, h - 1); return;   // swizzle: chỉ số >= 16 ra 0, đúng như tbl
        case 15: case 16: case 17: case 18: case 19: case 20: {             // splat
          const j = k - 15, x = j === 3 || j === 5 ? "x" : "w";
          ld(9, h - 1, x); E(`dup v0.${["16b", "8h", "4s", "2d", "4s", "2d"][j]}, ${x}9`); vst(0, h - 1); return;
        }
        case 82: vld(0, h - 3); vld(1, h - 2); vld(2, h - 1); h -= 2; E("bsl v2.16b, v0.16b, v1.16b"); vst(2, h - 1); return;   // bitselect
        case 83: vld(0, h - 1); E("umaxv b0, v0.16b"); E("umov w9, v0.b[0]"); E("cmp w9, #0"); E("cset w9, ne"); st(9, h - 1); return;   // any_true
        case 99: case 131: case 163: {                                      // all_true: làn nhỏ nhất khác 0
          const t = { 99: ["b", "16b"], 131: ["h", "8h"], 163: ["s", "4s"] }[k];
          vld(0, h - 1); E(`uminv ${t[0]}0, v0.${t[1]}`); E(`umov w9, v0.${t[0]}[0]`); E("cmp w9, #0"); E("cset w9, ne"); st(9, h - 1); return;
        }
        case 195: ld(9, h - 1); E(`ldr x10, [sp, #${slot(h - 1) + 8}]`); E("cmp x9, #0"); E("ccmp x10, #0, #4, ne"); E("cset w9, ne"); st(9, h - 1); return;   // i64x2.all_true
        case 100: case 132: case 164: case 196: {                           // bitmask: bit dấu của từng làn
          const [t, n] = { 100: ["b", 16], 132: ["h", 8], 164: ["s", 4], 196: ["d", 2] }[k], w = 128 / n;
          vld(0, h - 1); E("mov w9, #0");
          for (let i = 0; i < n; i++) {
            E(`umov ${w === 64 ? "x" : "w"}10, v0.${t}[${i}]`); E(`lsr ${w === 64 ? "x" : "w"}10, ${w === 64 ? "x" : "w"}10, #${w - 1}`);
            E(`orr w9, w9, w10, lsl #${i}`);
          }
          st(9, h - 1); return;
        }
        case 213: {                                                         // i64x2.mul: NEON không có, nhân từng nửa bằng thanh ghi thường
          const a = slot(h - 2), c = slot(h - 1); h--;
          E(`ldr x9, [sp, #${a}]`); E(`ldr x10, [sp, #${c}]`); E("mul x9, x9, x10");
          E(`ldr x10, [sp, #${a + 8}]`); E(`ldr x11, [sp, #${c + 8}]`); E("mul x10, x10, x11");
          E(`str x9, [sp, #${a}]`); E(`str x10, [sp, #${a + 8}]`); return;
        }
      }
      throw new Arm64Error(`mã @253:${k} (${SIMD_NAME[k]}) chưa hỗ trợ ở bước này`);
    };
    if (emit) {
      E(`// hàm ${fi}: ${type.params.map(t => B.T[t]).join(" ")} : ${type.results.map(t => B.T[t]).join(" ")}, ${NL} biến cục bộ, ngăn xếp tối đa ${maxH} ô`);
    }
    while (p < code.end) {
      const at = p, op = b[p++];
      if (dead) {                                                 // mã không tới được: chỉ đọc qua, theo dõi lồng khối
        if (op === 2 || op === 3 || op === 4) { deadDepth++; blockType(); continue; }
        if (op === 11) { if (deadDepth > 0) { deadDepth--; continue; } }       // @11 của khối đang mở: xử lý bên dưới
        else if (op === 5) { if (deadDepth > 0) continue; }                    // @5 của if đang mở: xử lý bên dưới
        else { p = skipImm(op, p); continue; }
      }
      if (emit) E(`// ${opName(op)}`);
      switch (op) {
        case 0: E(`b ${trap("unreachable")}`); dead = true; break;
        case 1: break;
        case 2: case 3: {
          const bt = blockType();
          const c = { kind: op === 2 ? "block" : "loop", height: h - bt.params.length, params: bt.params, results: bt.results, label: newLabel() };
          if (op === 3) { c.start = newLabel(); lines.push(c.start + ":"); }
          ctrl.push(c); break;
        }
        case 4: {
          const bt = blockType();
          h--; ld(9, h, "w");
          const c = { kind: "if", height: h - bt.params.length, params: bt.params, results: bt.results, label: newLabel(), elseLabel: newLabel(), hasElse: false };
          E(`cbz w9, ${c.elseLabel}`);
          ctrl.push(c); break;
        }
        case 5: {
          const c = ctrl[ctrl.length - 1];
          if (!c || c.kind !== "if") throw new Arm64Error("@5 (else) không nằm trong if");
          if (!dead) E(`b ${c.label}`);
          lines.push(c.elseLabel + ":"); c.hasElse = true;
          h = c.height + c.params.length; dead = false; break;
        }
        case 11: {
          const c = ctrl.pop();
          if (c.kind === "if" && !c.hasElse) lines.push(c.elseLabel + ":");
          lines.push(c.label + ":");
          h = c.height + c.results.length; dead = false;
          if (c.kind === "func") {
            // về: chép kết quả tới chỗ bên gọi chỉ (x0 đã cất ở ô argp)
            const argp = S * (NL + maxH);
            E(`ldr x11, [sp, #${argp}]`);
            // ô rộng: kết quả vô hướng ghi 8 byte cao bằng 0, để bên gọi (và stdout) không thấy dữ liệu cũ của ô
            for (let i = 0; i < c.results.length; i++) {
              if (m.wide && c.results[i] !== V128) { ld(9, i); E(`str x9, [x11, #${S * i}]`); E(`str xzr, [x11, #${S * i + 8}]`); }
              else { ld(9, i, CP); E(`str ${CP}9, [x11, #${S * i}]`); }
            }
            E(`mov sp, x29`); E(`ldp x29, x30, [sp], #16`); E(`ret`);
            if (p !== code.end) throw new Arm64Error("thân hàm còn mã sau @11 cuối");
          }
          break;
        }
        case 12: branch(u()); dead = true; break;
        case 13: {
          const d = u(); h--; ld(9, h, "w");
          const skip = newLabel(); E(`cbz w9, ${skip}`); branch(d); lines.push(skip + ":"); break;
        }
        case 14: {
          const n = u(), targets = []; for (let i = 0; i < n; i++) targets.push(u()); const def = u();
          h--; ld(13, h, "w");
          targets.forEach((d, i) => {
            const next = newLabel();
            if (i < 4096) E(`cmp w13, #${i}`); else { movImm(14, i, 32).forEach(E); E(`cmp w13, w14`); }
            E(`b.ne ${next}`); branch(d); lines.push(next + ":");
          });
          branch(def); dead = true; break;
        }
        case 15: branch(ctrl.length - 1); dead = true; break;
        case 16: {
          const f = u(); const t = m.types[m.funcTypes[f]];
          if (!t) throw new Arm64Error(`không có hàm số ${f}`);
          const base = h - t.params.length;
          addSp(0, slot(base)); E(`bl ${m.wide && f < m.nimp ? "fw" : "f"}${f}`);   // ô rộng: hàm nhập WASI đọc ô 8 byte, đi qua đoạn chuyển fw
          h = base; push(t.results.length);
          if (base + t.params.length > maxH) maxH = base + t.params.length;
          break;
        }
        case 17: {                                              // call_indirect: kiểm chỉ số, ô rỗng, chữ ký rồi mới gọi
          const ti = u(), t = table(u()), ty = m.types[ti];
          if (!ty) throw new Arm64Error(`không có kiểu ${ti}`);
          if (m.tables[t].type !== FUNCREF) throw new Arm64Error("call_indirect cần bảng funcref");
          ld(9, h - 1, "w"); h--;
          tabIndex(t);
          E("ldr x12, [x10, x9, lsl #3]"); E(`cbz x12, ${trap("null")}`); E("sub x12, x12, #1");
          // mô-đun hợp lệ không thể để số ngoài khoảng hàm trong bảng funcref; vẫn chặn phòng khi mô-đun lọt qua không được kiểm
          movImm(15, m.funcTypes.length, 64).forEach(E); E("cmp x12, x15"); E(`b.hs ${trap("sig")}`);
          adr(13, "__fsig"); E("ldr w14, [x13, x12, lsl #2]");
          movImm(15, m.canon[ti], 32).forEach(E); E("cmp w14, w15"); E(`b.ne ${trap("sig")}`);
          adr(13, "__ftab"); E("lsl x12, x12, #4"); E("ldr x17, [x13, x12]");                       // x17, vì addSp dùng x16 khi khung lớn / addSp clobbers x16 in large frames
          const base = h - ty.params.length;
          addSp(0, slot(base)); E("blr x17");
          h = base; push(ty.results.length);
          if (base + ty.params.length > maxH) maxH = base + ty.params.length;
          break;
        }
        case 37: { const t = table(u()); ld(9, h - 1, "w"); tabIndex(t); E("ldr x9, [x10, x9, lsl #3]"); st(9, h - 1); break; }      // table.get
        case 38: { const t = table(u()); ld(9, h - 2, "w"); ld(12, h - 1); h -= 2; tabIndex(t); E("str x12, [x10, x9, lsl #3]"); break; } // table.set
        case 208: { const rt = b[p++]; if (!REF(rt)) throw new Arm64Error("ref.null kiểu lạ"); E(`str xzr, [sp, #${slot(h)}]`); push(1); break; }
        case 209: ld(9, h - 1); E("cmp x9, #0"); E("cset w9, eq"); st(9, h - 1); break;                          // ref.is_null
        case 210: { const f = u(); if (f >= m.funcTypes.length) throw new Arm64Error(`không có hàm ${f}`); movImm(9, f + 1, 64).forEach(E); st(9, h); push(1); break; }
        case 26: h--; break;
        case 27: case 28: {
          if (op === 28) {
            const n = u(); if (n !== 1) throw new Arm64Error("select có kiểu cần đúng 1 kiểu"); const t = b[p++]; if (!VAL(t)) throw new Arm64Error("select chỉ hỗ trợ i32, i64, f32, f64, v128, funcref, externref");
            if (t === V128 && !m.wide) throw NEED_WIDE;
          }
          if (m.wide) {                                       // @27 không ghi kiểu, có thể là v128: ô 16 byte thì chép đủ 16 byte / untyped @27 may be v128, so copy all 16 bytes
            const keep = newLabel();
            ld(11, h - 1, "w"); h -= 2; E(`cbnz w11, ${keep}`); ld(9, h, "q"); st(9, h - 1, "q"); lines.push(keep + ":"); break;
          }
          ld(9, h - 3); ld(10, h - 2); ld(11, h - 1, "w"); h -= 2;
          E(`cmp w11, #0`); E(`csel x9, x9, x10, ne`); st(9, h - 1); break;
        }
        case 32: { const i = u(); E(`ldr ${CP}9, [sp, #${loc(i)}]`); st(9, h, CP); push(1); break; }
        case 33: { const i = u(); h--; ld(9, h, CP); E(`str ${CP}9, [sp, #${loc(i)}]`); break; }
        case 34: { const i = u(); ld(9, h - 1, CP); E(`str ${CP}9, [sp, #${loc(i)}]`); break; }
        case 35: { const i = u(); if (i >= m.globals.length) throw new Arm64Error(`không có biến toàn cục ${i}`); E(`ldr ${CP}9, [x26, #${S * i}]`); st(9, h, CP); push(1); break; }
        case 36: { const i = u(); h--; ld(9, h, CP); E(`str ${CP}9, [x26, #${S * i}]`); break; }
        case 63: { if (b[p++] !== 0) throw new Arm64Error("memory.size cần số 0"); E(`lsr x9, x27, #16`); st(9, h); push(1); break; }
        case 64: {
          if (b[p++] !== 0) throw new Arm64Error("memory.grow cần số 0");
          const fail = newLabel(), done = newLabel();
          ld(9, h - 1, "w");                       // số trang muốn thêm (không dấu)
          E(`lsr x10, x27, #16`);                  // số trang hiện có
          E(`add x11, x10, x9`);
          movImm(12, Math.min(capPagesOf(m), 65536), 64).forEach(E);
          E(`cmp x11, x12`); E(`b.hi ${fail}`);
          E(`lsl x27, x11, #16`); st(10, h - 1); E(`b ${done}`);
          lines.push(fail + ":"); E(`movz w9, #65535`); E(`movk w9, #65535, lsl #16`); st(9, h - 1);
          lines.push(done + ":"); break;
        }
        case 65: { const [v, q] = readSleb(b, p, 32); p = q; movImm(9, v, 32).forEach(E); st(9, h); push(1); break; }
        case 66: { const [v, q] = readSleb(b, p, 64); p = q; movImm(9, v, 64).forEach(E); st(9, h); push(1); break; }
        case 69: case 80: { const w = op === 69 ? "w" : "x"; ld(9, h - 1, w); E(`cmp ${w}9, #0`); E(`cset w9, eq`); st(9, h - 1); break; }
        case 103: case 104: case 105: case 121: case 122: case 123: {
          const w = op < 121 ? "w" : "x";
          ld(9, h - 1, w);
          if (op === 103 || op === 121) E(`clz ${w}9, ${w}9`);
          else if (op === 104 || op === 122) { E(`rbit ${w}9, ${w}9`); E(`clz ${w}9, ${w}9`); }
          else popcnt(E, w);
          st(9, h - 1); break;
        }
        case 109: case 110: case 111: case 112: case 127: case 128: case 129: case 130: {
          const w = op < 121 ? "w" : "x", signed = op === 109 || op === 111 || op === 127 || op === 129, rem = op === 111 || op === 112 || op === 129 || op === 130;
          ld(9, h - 2, w); ld(10, h - 1, w); h--;
          E(`cbz ${w}10, ${trap("div0")}`);
          if (signed && !rem) {                     // INT_MIN / -1 tràn: WebAssembly bẫy, ARM64 thì không
            const ok = newLabel();
            E(`cmn ${w}10, #1`); E(`b.ne ${ok}`);
            if (w === "w") E(`movz w11, #32768, lsl #16`); else E(`movz x11, #32768, lsl #48`);
            E(`cmp ${w}9, ${w}11`); E(`b.eq ${trap("overflow")}`); lines.push(ok + ":");
          }
          E(`${signed ? "sdiv" : "udiv"} ${w}11, ${w}9, ${w}10`);
          if (rem) E(`msub ${w}9, ${w}11, ${w}10, ${w}9`); else E(`mov ${w}9, ${w}11`);
          st(9, h - 1); break;
        }
        case 119: case 137: {                       // rotl n = rotr (độ rộng - n); ror dùng n mod độ rộng
          const w = op === 119 ? "w" : "x";
          ld(9, h - 2, w); ld(10, h - 1, w); h--;
          E(`neg ${w}10, ${w}10`); E(`ror ${w}9, ${w}9, ${w}10`); st(9, h - 1); break;
        }
        case 167: ld(9, h - 1, "w"); st(9, h - 1); break;                         // i32.wrap_i64: ghi w9 là xoá 32 bit cao
        case 172: ld(9, h - 1, "w"); E(`sxtw x9, w9`); st(9, h - 1); break;       // i64.extend_i32_s
        case 173: ld(9, h - 1, "w"); st(9, h - 1); break;                         // i64.extend_i32_u
        case 192: ld(9, h - 1, "w"); E(`sxtb w9, w9`); st(9, h - 1); break;
        case 193: ld(9, h - 1, "w"); E(`sxth w9, w9`); st(9, h - 1); break;
        case 194: ld(9, h - 1, "w"); E(`sxtb x9, w9`); st(9, h - 1); break;
        case 195: ld(9, h - 1, "w"); E(`sxth x9, w9`); st(9, h - 1); break;
        case 196: ld(9, h - 1, "w"); E(`sxtw x9, w9`); st(9, h - 1); break;
        case 67: { const v = new DataView(b.buffer, b.byteOffset + p, 4).getUint32(0, true); p += 4; movImm(9, v, 32).forEach(E); st(9, h); push(1); break; }
        case 68: { const v = new DataView(b.buffer, b.byteOffset + p, 8).getBigUint64(0, true); p += 8; movImm(9, v, 64).forEach(E); st(9, h); push(1); break; }
        case 182: fr(0, h - 1, "d"); E("fcvt s0, d0"); fw(0, h - 1); break;          // f32.demote_f64
        case 187: fr(0, h - 1, "s"); E("fcvt d0, s0"); fw(0, h - 1); break;          // f64.promote_f32
        case 188: case 189: case 190: case 191: break;                                // reinterpret: bit giữ nguyên
        case 0xfc: {
          const sub = u();
          if (sub > 17) throw new Arm64Error(`mã @252:${sub} chưa hỗ trợ ở bước này`);
          if (sub >= 8) {                                          // bộ nhớ khối và bảng: gọi đoạn chạy chung (kiểm biên trước, rồi mới chép)
            const three = () => { ld(0, h - 3, "w"); ld(1, h - 2, sub === 17 ? "x" : "w"); ld(2, h - 1, "w"); h -= 3; };
            const lenOf = (r, sym) => { adr(r, sym); E(`ldr x${r}, [x${r}]`); };
            const needMem = () => { if (!m.memory) throw new Arm64Error("lệnh bộ nhớ khối cần bộ nhớ"); };
            switch (sub) {
              case 8: { const d = dseg(u()); if (b[p++] !== 0) throw new Arm64Error("memory.init cần số 0"); needMem(); three(); adr(3, `__data${d}`); lenOf(4, `__dlen${d}`); E("bl __minit"); break; }
              case 9: { const d = dseg(u()); adr(9, `__dlen${d}`); E("str xzr, [x9]"); break; }
              case 10: { if (b[p++] !== 0 || b[p++] !== 0) throw new Arm64Error("memory.copy cần hai số 0"); needMem(); three(); E("bl __mcopy"); break; }
              case 11: { if (b[p++] !== 0) throw new Arm64Error("memory.fill cần số 0"); needMem(); three(); E("bl __mfill"); break; }
              case 12: { const e = eseg(u()), t = table(u()); if (m.elems[e].type !== m.tables[t].type) throw new Arm64Error("table.init: đoạn và bảng khác kiểu"); three(); adr(3, `__elem${e}`); lenOf(4, `__elen${e}`); adr(5, `__tab${t}`); lenOf(6, `__tsz${t}`); E("bl __tinit"); break; }
              case 13: { const e = eseg(u()); adr(9, `__elen${e}`); E("str xzr, [x9]"); break; }
              case 14: { const td = table(u()), ts = table(u()); if (m.tables[td].type !== m.tables[ts].type) throw new Arm64Error("table.copy: hai bảng khác kiểu"); three(); adr(3, `__tab${td}`); lenOf(4, `__tsz${td}`); adr(5, `__tab${ts}`); lenOf(6, `__tsz${ts}`); E("bl __tcopy"); break; }
              case 15: {                                           // table.grow: trả cỡ cũ, hoặc -1 nếu vượt sức chứa
                const t = table(u()), fail = newLabel(), done = newLabel(), lp = newLabel(), fill = newLabel();
                ld(9, h - 1, "w"); ld(10, h - 2); h--;
                adr(11, `__tsz${t}`); E("ldr x12, [x11]"); E("add x13, x12, x9");
                movImm(14, m.tables[t].cap, 64).forEach(E); E("cmp x13, x14"); E(`b.hi ${fail}`);
                adr(15, `__tab${t}`); E("mov x16, x12");
                lines.push(lp + ":"); E("cmp x16, x13"); E(`b.hs ${fill}`); E("str x10, [x15, x16, lsl #3]"); E("add x16, x16, #1"); E(`b ${lp}`);
                lines.push(fill + ":"); E("str x13, [x11]"); E("mov w12, w12"); st(12, h - 1); E(`b ${done}`);
                lines.push(fail + ":"); E("movz w9, #65535"); E("movk w9, #65535, lsl #16"); st(9, h - 1);
                lines.push(done + ":"); break;
              }
              case 16: { const t = table(u()); adr(9, `__tsz${t}`); E("ldr x9, [x9]"); st(9, h); push(1); break; }
              case 17: { const t = table(u()); three(); adr(3, `__tab${t}`); lenOf(4, `__tsz${t}`); E("bl __tfill"); break; }
            }
            break;
          }
          const [src, dst, signed] = FSAT[sub];
          fr(0, h - 1, src); E(`fcvtz${signed ? "s" : "u"} ${dst}9, ${src}0`); st(9, h - 1); break;
        }
        case 0xfd: { if (!m.wide) throw NEED_WIDE; simd(u()); break; }
        default:
          if (FUN[op]) { const [r, ins] = FUN[op]; fr(0, h - 1, r); E(`${ins} ${r}0, ${r}0`); fw(0, h - 1); }
          else if (FBIN[op]) { const [r, ins] = FBIN[op]; fr(0, h - 2, r); fr(1, h - 1, r); h--; E(`${ins} ${r}0, ${r}0, ${r}1`); fw(0, h - 1); }
          else if ((op >= 91 && op <= 102)) {
            const r = op <= 96 ? "s" : "d", c = FCMP[op <= 96 ? op : op - 6];
            fr(0, h - 2, r); fr(1, h - 1, r); h--; E(`fcmp ${r}0, ${r}1`); E(`cset w9, ${c}`); st(9, h - 1);
          } else if (FSIGN[op]) {
            const [w, kind] = FSIGN[op], sign = w === "w" ? "0x80000000" : "0x8000000000000000", rest = w === "w" ? "0x7fffffff" : "0x7fffffffffffffff";
            if (kind === "copysign") { ld(9, h - 2, w); ld(10, h - 1, w); h--; E(`and ${w}9, ${w}9, #${rest}`); E(`and ${w}10, ${w}10, #${sign}`); E(`orr ${w}9, ${w}9, ${w}10`); }
            else { ld(9, h - 1, w); E(kind === "abs" ? `and ${w}9, ${w}9, #${rest}` : `eor ${w}9, ${w}9, #${sign}`); }
            st(9, h - 1);
          } else if (FCVT[op]) { const [ins, src, dst] = FCVT[op]; ld(9, h - 1, src); E(`${ins} ${dst}0, ${src}9`); fw(0, h - 1); }
          else if (FTRUNC[op]) {
            const [src, dst, signed] = FTRUNC[op], [lo, loIn, hi] = truncRange(src, dst, signed), g = src === "s" ? "w" : "x";
            fr(0, h - 1, src);
            E(`fcmp ${src}0, ${src}0`); E(`b.vs ${trap("conv")}`);                    // NaN: bẫy đổi kiểu không hợp lệ
            movImm(11, fbits(lo, src), src === "s" ? 32 : 64).forEach(E); E(`fmov ${src}1, ${g}11`);
            E(`fcmp ${src}0, ${src}1`); E(`b.${loIn ? "mi" : "ls"} ${trap("overflow")}`);
            movImm(11, fbits(hi, src), src === "s" ? 32 : 64).forEach(E); E(`fmov ${src}1, ${g}11`);
            E(`fcmp ${src}0, ${src}1`); E(`b.ge ${trap("overflow")}`);
            E(`fcvtz${signed ? "s" : "u"} ${dst}9, ${src}0`); st(9, h - 1);
          }
          else if (CMP32[op] || CMP64[op]) {
            const w = CMP32[op] ? "w" : "x";
            ld(9, h - 2, w); ld(10, h - 1, w); h--;
            E(`cmp ${w}9, ${w}10`); E(`cset w9, ${CMP32[op] || CMP64[op]}`); st(9, h - 1);
          } else if (BIN[op]) {
            const [w, ins] = BIN[op];
            ld(9, h - 2, w); ld(10, h - 1, w); h--;
            E(`${ins} ${w}9, ${w}9, ${w}10`); st(9, h - 1);
          } else if (LOAD[op]) {
            if (!m.memory) throw new Arm64Error("lệnh bộ nhớ mà không có bộ nhớ");
            const [ins, w, size] = LOAD[op];
            ea(h - 1, memarg()); memCheck(size);
            E(`${ins} ${w}9, [x28, x10]`); st(9, h - 1);
          } else if (STORE[op]) {
            if (!m.memory) throw new Arm64Error("lệnh bộ nhớ mà không có bộ nhớ");
            const [ins, w, size] = STORE[op];
            const off = memarg();
            ld(11, h - 1); ea(h - 2, off); h -= 2; memCheck(size);
            E(`${ins} ${w}11, [x28, x10]`);
          } else throw new Arm64Error(`mã ${opName(op)} chưa hỗ trợ ở bước này (byte ${at - code.start} của hàm ${fi})`);
      }
      if (h < 0) throw new Arm64Error(`ngăn xếp âm ở hàm ${fi}`);
    }
    if (ctrl.length) throw new Arm64Error(`hàm ${fi} thiếu @11`);
    return lines;
  };
  function skipImm(op, p) {                                // đọc qua phần số đi kèm mã ở đoạn không tới được, trả vị trí mới
    const u = () => { const [, q] = readUleb(b, p); p = q; };
    if (op === 12 || op === 13 || op === 16 || (op >= 32 && op <= 36)) u();
    else if (op === 14) { let [n, q] = readUleb(b, p); p = q; for (n = Number(n) + 1; n--;) u(); }
    else if (op === 65 || op === 66) { const [, q] = readSleb(b, p, 64); p = q; }
    else if (op === 67) p += 4;
    else if (op === 68) p += 8;
    else if (op === 0xfc) {
      const [v, q] = readUleb(b, p); p = q; const sub = Number(v);
      if (sub > 17) throw new Arm64Error(`mã @252:${sub} chưa hỗ trợ ở bước này`);
      if (sub === 8) { u(); p++; } else if (sub === 10) p += 2; else if (sub === 11) p++;
      else if (sub === 12 || sub === 14) { u(); u(); } else if (sub >= 9) u();
    }
    else if (op === 17) { u(); u(); }
    else if (op === 37 || op === 38 || op === 210) u();
    else if (op === 208) p++;
    else if (op === 63 || op === 64) p++;
    else if (op === 28) { u(); p++; }
    else if (op >= 40 && op <= 62) { u(); u(); }
    else if (op === 0xfd) {
      const [v, q] = readUleb(b, p); p = q; const imm = SIMD_IMM[Number(v)];
      if (imm === undefined) throw new Arm64Error(`mã @253:${v} không có`);
      if (imm === "mem" || imm === "ml") { u(); u(); } if (imm === "ml" || imm === "ln") p++; if (imm === "shf" || imm === "v16") p += 16;
    }
    else if (op > 0xfd) throw new Arm64Error(`mã có tiền tố ${opName(op)} chưa hỗ trợ ở bước này`);
    return p;
  }
  function capPagesOf() { return m._cap; }
  run(false);                 // lượt đo maxH (nhãn sinh ra ở lượt này bị bỏ, không sao vì chỉ cần duy nhất)
  const body = run(true);
  const frame = (S * (NL + maxH + 1) + 15) & ~15;   // +1 ô cất x0 (argp)
  // ô rộng: giữ mọi độ lệch trong tầm lệnh ldr/str w, s (tới 16380) cũng như x, q
  if (frame > (m.wide ? 16368 : 32760)) throw new Arm64Error(`khung hàm ${fi} quá lớn (${frame} byte)`);
  out.push(`f${fi}:`);
  const P = s => out.push("    " + s);
  P(`stp x29, x30, [sp, #-16]!`); P(`mov x29, sp`);
  if (frame < 4096) P(`sub sp, sp, #${frame}`); else { movImm(16, frame, 64).forEach(P); P(`sub sp, sp, x16`); }
  P(`cmp sp, x25`); P(`b.lo __trap_stack`);
  P(`str x0, [sp, #${S * (NL + maxH)}]`);
  type.params.forEach((_, i) => { P(`ldr ${CP}9, [x0, #${S * i}]`); P(`str ${CP}9, [sp, #${S * i}]`); });
  for (let i = type.params.length; i < NL; i++) { P(`str xzr, [sp, #${S * i}]`); if (m.wide) P(`str xzr, [sp, #${S * i + 8}]`); }
  out.push(...body);
}

// popcount không cần lệnh vectơ: cộng bit theo nhóm (SWAR), kết quả ở w9/x9
function popcnt(E, w) {
  if (w === "w") E("mov w9, w9");                                  // i32: chỉ 32 bit thấp
  const c = (r, v) => movImm(r, v, 64).forEach(E);
  E("lsr x10, x9, #1"); c(11, 0x5555555555555555n); E("and x10, x10, x11"); E("sub x9, x9, x10");
  c(11, 0x3333333333333333n); E("and x10, x9, x11"); E("lsr x9, x9, #2"); E("and x9, x9, x11"); E("add x9, x9, x10");
  E("lsr x10, x9, #4"); E("add x9, x9, x10"); c(11, 0x0f0f0f0f0f0f0f0fn); E("and x9, x9, x11");
  c(11, 0x0101010101010101n); E("mul x9, x9, x11"); E("lsr x9, x9, #56");
}

// Phần chạy: _start, đọc lệnh gọi từ stdin, ghi kết quả ra stdout, các điểm bẫy, vùng nhớ.
// Giao thức (số 64 bit, byte thấp trước): mỗi lệnh gọi = số hàm, rồi các tham số. Gọi xong ghi ra số kết quả,
// rồi từng kết quả (8 byte mỗi cái; mô-đun ô rộng: tham số và kết quả 16 byte, số hàm và số kết quả vẫn 8). Nhờ ô số kết quả, bên gọi biết lệnh nào đã xong khi chương trình dừng vì bẫy.
function emitRuntime(m, out, capPages, opts) {
  const P = s => out.push("    " + s);
  const nf = m.funcTypes.length, S = m.wide ? 16 : 8, SH = m.wide ? 4 : 3;
  const maxArgs = Math.max(1, ...m.types.map(t => Math.max(t.params.length, t.results.length)));
  out.push("", "    .globl _start", "_start:");
  if (m.mode === "wasi") {
    // giữ địa chỉ argc/argv/envp mà Linux đặt ở đỉnh ngăn xếp
    P("mov x9, sp"); P("adrp x10, __sp0"); P("str x9, [x10, :lo12:__sp0]");
  }
  P("adrp x28, __mem"); P("add x28, x28, :lo12:__mem");
  movImm(27, (m.memory ? m.memory.min : 0) * PAGE, 64).forEach(P);
  P("adrp x26, __globals"); P("add x26, x26, :lo12:__globals");
  P("mov x9, sp"); movImm(10, opts.stackBytes || 1 << 20, 64).forEach(P); P("sub x25, x9, x10");   // cho phép 1 MiB ngăn xếp
  if (m.imports.length) P("bl __winit");                           // bảng fd WASI, thư mục mở sẵn, bỏ qua SIGPIPE
  const A = (r, sym) => { P(`adrp x${r}, ${sym}`); P(`add x${r}, x${r}, :lo12:${sym}`); };
  // Thứ tự như WebAssembly: đoạn phần tử chủ động trước, rồi đoạn dữ liệu chủ động; chép xong thì bỏ (độ dài = 0).
  // Biên đã kiểm lúc dịch nên ở đây không bẫy.
  m.elems.forEach((e, j) => {
    if (e.mode !== "active") return;
    movImm(0, e.offset, 64).forEach(P); P("mov x1, #0"); movImm(2, e.items.length, 64).forEach(P);
    A(3, `__elem${j}`); A(9, `__elen${j}`); P("ldr x4, [x9]");
    A(5, `__tab${e.table}`); A(9, `__tsz${e.table}`); P("ldr x6, [x9]");
    P("bl __tinit"); A(9, `__elen${j}`); P("str xzr, [x9]");
  });
  m.data.forEach((d, i) => {
    if (d.mode !== "active") return;
    movImm(0, d.offset, 64).forEach(P); P("mov x1, #0"); movImm(2, d.bytes.length, 64).forEach(P);
    A(3, `__data${i}`); A(9, `__dlen${i}`); P("ldr x4, [x9]");
    P("bl __minit"); A(9, `__dlen${i}`); P("str xzr, [x9]");
  });
  if (m.start !== null) { P("adrp x0, __args"); P("add x0, x0, :lo12:__args"); P(`bl f${m.start}`); }
  if (m.mode === "wasi") {                                         // gọi _start của mô-đun; trở về bình thường là mã thoát 0
    P("adrp x0, __args"); P("add x0, x0, :lo12:__args"); P(`bl f${m.startFn}`);
    P("mov x0, #0"); P("mov x8, #94"); P("svc #0");
  }
  out.push(".Lloop:");
  P("adrp x0, __args"); P("add x0, x0, :lo12:__args"); P("mov x1, #8"); P("bl __read_exact"); P("cbz x0, .Lexit");
  P("adrp x19, __args"); P("add x19, x19, :lo12:__args"); P("ldr x20, [x19]");          // x20 = số hàm
  movImm(9, nf, 64).forEach(P); P("cmp x20, x9"); P("b.hs .Lbad");
  P("adrp x21, __ftab"); P("add x21, x21, :lo12:__ftab"); P("add x21, x21, x20, lsl #4");
  P("ldr w22, [x21, #8]");                                         // x22 = số tham số
  P(`lsl x1, x22, #${SH}`); P("mov x0, x19"); P("bl __read_exact");
  P("ldr x9, [x21]"); P("mov x0, x19"); P("blr x9");
  P("adrp x21, __ftab"); P("add x21, x21, :lo12:__ftab"); P("add x21, x21, x20, lsl #4");
  P("ldr w2, [x21, #12]");                                         // số kết quả
  P("adrp x1, __hdr"); P("add x1, x1, :lo12:__hdr"); P("str x2, [x1]");
  P("mov x0, #1"); P("mov x2, #8"); P("mov x8, #64"); P("svc #0");   // 8 byte đầu: số kết quả (để biết lệnh gọi đã xong)
  P("ldr w2, [x21, #12]"); P(`lsl x2, x2, #${SH}`);               // rồi các kết quả, mỗi cái 8 byte (ô rộng: 16 byte)
  P("mov x0, #1"); P("mov x1, x19"); P("mov x8, #64"); P("svc #0");
  P("b .Lloop");
  out.push(".Lexit:"); P("mov x0, #0"); P("mov x8, #94"); P("svc #0");
  out.push(".Lbad:"); P("mov x0, #99"); P("mov x8, #94"); P("svc #0");
  // __read_exact(x0 = nơi ghi, x1 = số byte): trả x0 = 1 nếu đủ, 0 nếu hết dữ liệu ngay từ đầu
  out.push("__read_exact:");
  P("mov x13, x0"); P("mov x14, x1"); P("mov x15, #0");
  out.push(".Lr:"); P("cmp x15, x14"); P("b.hs .Lrok");
  P("mov x0, #0"); P("add x1, x13, x15"); P("sub x2, x14, x15"); P("mov x8, #63"); P("svc #0");
  P("cmp x0, #0"); P("b.le .Lreof"); P("add x15, x15, x0"); P("b .Lr");
  out.push(".Lrok:"); P("mov x0, #1"); P("ret");
  out.push(".Lreof:"); P("cbz x15, .Lrz"); P("mov x0, #98"); P("mov x8, #94"); P("svc #0");
  out.push(".Lrz:"); P("mov x0, #0"); P("ret");
  // Các đoạn chạy chung cho bộ nhớ khối và bảng. Số đầu vào là i32 đã nới không dấu nên cộng 64 bit không tràn.
  // Kiểm hết biên trước, rồi mới chép: bẫy thì không ô nào bị ghi.
  // __minit(x0 đích, x1 nguồn, x2 số byte, x3 gốc đoạn, x4 độ dài đoạn)
  out.push("__minit:");
  P("add x9, x1, x2"); P("cmp x9, x4"); P("b.hi __trap_oob");
  P("add x9, x0, x2"); P("cmp x9, x27"); P("b.hi __trap_oob");
  P("add x10, x28, x0"); P("add x11, x3, x1"); P("b .Lcpf");
  // __mcopy(x0 đích, x1 nguồn, x2 số byte): chồng lấn thì chép ngược khi đích ở sau nguồn
  out.push("__mcopy:");
  P("add x9, x1, x2"); P("cmp x9, x27"); P("b.hi __trap_oob");
  P("add x9, x0, x2"); P("cmp x9, x27"); P("b.hi __trap_oob");
  P("add x10, x28, x0"); P("add x11, x28, x1"); P("cmp x10, x11"); P("b.hi .Lcpb");
  out.push(".Lcpf:"); P("cbz x2, .Lcpd"); P("ldrb w12, [x11], #1"); P("strb w12, [x10], #1"); P("sub x2, x2, #1"); P("b .Lcpf");
  out.push(".Lcpb:"); P("add x10, x10, x2"); P("add x11, x11, x2");
  out.push(".Lcpb1:"); P("cbz x2, .Lcpd"); P("ldrb w12, [x11, #-1]!"); P("strb w12, [x10, #-1]!"); P("sub x2, x2, #1"); P("b .Lcpb1");
  out.push(".Lcpd:"); P("ret");
  // __mfill(x0 đích, x1 giá trị, x2 số byte)
  out.push("__mfill:");
  P("add x9, x0, x2"); P("cmp x9, x27"); P("b.hi __trap_oob");
  P("add x10, x28, x0");
  out.push(".Lmf:"); P("cbz x2, .Lmfd"); P("strb w1, [x10], #1"); P("sub x2, x2, #1"); P("b .Lmf");
  out.push(".Lmfd:"); P("ret");
  // __tinit(x0 đích, x1 nguồn, x2 số ô, x3 gốc đoạn, x4 độ dài đoạn, x5 gốc bảng, x6 cỡ bảng)
  out.push("__tinit:");
  P("add x9, x1, x2"); P("cmp x9, x4"); P("b.hi __trap_table");
  P("add x9, x0, x2"); P("cmp x9, x6"); P("b.hi __trap_table");
  P("add x10, x5, x0, lsl #3"); P("add x11, x3, x1, lsl #3"); P("b .Ltcf");
  // __tcopy(x0 đích, x1 nguồn, x2 số ô, x3 bảng đích, x4 cỡ đích, x5 bảng nguồn, x6 cỡ nguồn)
  out.push("__tcopy:");
  P("add x9, x1, x2"); P("cmp x9, x6"); P("b.hi __trap_table");
  P("add x9, x0, x2"); P("cmp x9, x4"); P("b.hi __trap_table");
  P("add x10, x3, x0, lsl #3"); P("add x11, x5, x1, lsl #3"); P("cmp x10, x11"); P("b.hi .Ltcb");
  out.push(".Ltcf:"); P("cbz x2, .Ltcd"); P("ldr x12, [x11], #8"); P("str x12, [x10], #8"); P("sub x2, x2, #1"); P("b .Ltcf");
  out.push(".Ltcb:"); P("add x10, x10, x2, lsl #3"); P("add x11, x11, x2, lsl #3");
  out.push(".Ltcb1:"); P("cbz x2, .Ltcd"); P("ldr x12, [x11, #-8]!"); P("str x12, [x10, #-8]!"); P("sub x2, x2, #1"); P("b .Ltcb1");
  out.push(".Ltcd:"); P("ret");
  // __tfill(x0 đích, x1 giá trị, x2 số ô, x3 gốc bảng, x4 cỡ bảng)
  out.push("__tfill:");
  P("add x9, x0, x2"); P("cmp x9, x4"); P("b.hi __trap_table");
  P("add x10, x3, x0, lsl #3");
  out.push(".Ltf:"); P("cbz x2, .Ltfd"); P("str x1, [x10], #8"); P("sub x2, x2, #1"); P("b .Ltf");
  out.push(".Ltfd:"); P("ret");
  AW.emitWasi(m, out, movImm, { dirs: opts.dirs, Err: Arm64Error });
  // ô rộng: hàm nhập WASI đọc tham số ở ô 8 byte, nên đoạn chuyển fw dồn tham số về 8 byte rồi nhảy vào; kết quả (nhiều nhất một)
  // ghi ở byte 0, trùng chỗ của ô 16 byte đầu tiên
  if (m.wide) m.imports.forEach((im, i) => {
    out.push(`fw${i}:`);
    for (let k = 1; k < m.types[im.type].params.length; k++) { P(`ldr x9, [x0, #${16 * k}]`); P(`str x9, [x0, #${8 * k}]`); }
    P(`b f${i}`);
  });
  for (const [k, n] of Object.entries(TRAPS)) {
    out.push(`__trap_${k}:`); P(`mov x0, #${n}`); P("b __trap");
  }
  out.push("__trap:");
  P("mov x19, x0"); P("adrp x1, __tmsg"); P("add x1, x1, :lo12:__tmsg"); P("add x1, x1, x0, lsl #6");
  P("adrp x2, __tlen"); P("add x2, x2, :lo12:__tlen"); P("ldr x2, [x2, x0, lsl #3]");
  P("mov x0, #2"); P("mov x8, #64"); P("svc #0");
  P("add x0, x19, #100"); P("mov x8, #94"); P("svc #0");
  out.push("", "    .data", "    .p2align 4", "__ftab:");
  m.funcTypes.forEach((t, i) => { P(`.quad ${m.wide && i < m.nimp ? "fw" : "f"}${i}`); P(`.word ${m.types[t].params.length}, ${m.types[t].results.length}`); });
  out.push("    .p2align 2", "__fsig:");                            // chữ ký chuẩn của từng hàm, cho call_indirect
  m.funcTypes.forEach(t => P(`.word ${m.canon[t]}`));
  if (!m.funcTypes.length) P(".word 0");
  out.push("    .p2align 3");
  const msgs = Array.from({ length: 10 }, (_, i) => i).map(i => "wasm trap: " + (TRAP_MSG[i] || "") + "\n");
  out.push("__tlen:"); msgs.forEach(s => P(`.quad ${s.length}`));
  out.push("__tmsg:"); msgs.forEach(s => { P(`.ascii "${s.slice(0, -1)}\\n"`); P(`.zero ${64 - s.length}`); });
  // ở chế độ "goi", đối số và biến môi trường WASI là rỗng (như WASI({ args: [], env: {} }) bên Node)
  out.push("__nostack:", "    .quad 0, 0, 0", "__sp0:", "    .quad __nostack");
  if (m.imports.length) out.push(...AW.wasiData(m, { dirs: opts.dirs, Err: Arm64Error }));   // __sigign, __errmap, tên thư mục
  if (m.wide) out.push("    .p2align 4");
  out.push("__globals:");
  m.globals.forEach(g => P(m.wide ? `.quad ${g.init.v & 0xffffffffffffffffn}, ${g.init.v >> 64n}` : `.quad ${g.init.v}`));
  if (!m.globals.length) P(".quad 0");
  m.tables.forEach((t, i) => { out.push(`__tsz${i}:`); P(`.quad ${t.min}`); });
  m.data.forEach((d, i) => { out.push(`__dlen${i}:`); P(`.quad ${d.bytes.length}`); });
  m.elems.forEach((e, j) => {
    out.push(`__elen${j}:`); P(`.quad ${e.mode === "declarative" ? 0 : e.items.length}`);
    out.push(`__elem${j}:`); e.items.forEach(v => P(`.quad ${v}`));
  });
  m.data.forEach((d, i) => { out.push(`__data${i}:`); if (d.bytes.length) P(`.byte ${[...d.bytes].join(", ")}`); });
  out.push("", "    .bss", "    .p2align 4", "__iov:", `    .zero ${m.imports.length ? 16 * 1024 : 16}`, "__ts:", "    .zero 16", "__hdr:", "    .zero 8", "__args:", `    .zero ${S * (maxArgs + 1)}`);
  m.tables.forEach((t, i) => out.push("    .p2align 3", `__tab${i}:`, `    .zero ${8 * Math.max(t.cap, 1)}`));
  if (m.imports.length) out.push(...AW.wasiBss());
  out.push("    .p2align 16", "__mem:", `    .zero ${Math.max(capPages * PAGE, 16)}`);
}

module.exports = { compile, parse, TRAPS, TRAP_MSG, Arm64Error, WASI_DONE, LINUX_ERRNO, ERRMAP };
