// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Dịch thẳng mô-đun WebAssembly (tệp .wasm do ghep.js sinh từ .lenh) ra hợp ngữ x86-64 (cú pháp Intel), một lượt,
// theo khuôn cố định cho từng mã @N, như src/arm64.js. Hai đích: Linux (ELF tĩnh, gọi thẳng nhân) và Windows
// (PE, gọi kernel32.dll). Không tối ưu: đúng trước, nhanh sau.
//
// Có: mọi mã WebAssembly 1.0 và 2.0 (bảng funcref và externref, bộ nhớ khối, 236 lệnh SIMD qua bảng ở x64-simd.js),
// hàm nhập WASI (x64-wasi.js). Gặp mã hay hàm nhập ngoài tập này thì báo lỗi rõ tên, không dịch đại.
//
// Tập lệnh: chỉ dùng lệnh có trên chip Intel Ivy Bridge (2012) và AMD đời tương đương: x86-64 gốc, SSE tới SSE4.2
// (SIMD), POPCNT. Không dùng mã VEX (AVX), LZCNT, TZCNT, BMI, AVX2 (clz/ctz làm bằng bsr/bsf). Danh sách lệnh được
// phép ở LENH_DUOC_DUNG, bài thử đọc lại tệp đã ghép để kiểm.
//
// Cách đặt giá trị (xem docs/X64.md):
//   - Mỗi ô ngăn xếp WebAssembly và mỗi biến cục bộ là một ô 8 byte trong khung hàm, vị trí [rsp + độ lệch] biết lúc dịch.
//     Mô-đun có v128 (hay thân hàm dùng SIMD) dịch với ô 16 byte ("ô rộng"), như ARM64; giá trị vô hướng để 8 byte cao bằng 0.
//     i32 luôn giữ ở 32 bit thấp, 32 bit cao bằng 0 (lệnh x86-64 ghi thanh ghi 32 bit tự xoá 32 bit cao).
//   - r15 = gốc bộ nhớ tuyến tính, r14 = cỡ bộ nhớ hiện tại (byte), r13 = gốc vùng biến toàn cục,
//     r12 = đáy ngăn xếp cho phép (vượt là bẫy "call stack exhausted"). Bốn thanh ghi này Linux và Windows đều để yên
//     khi gọi hệ thống, nên không phải cất lại.
//   - Gọi hàm: rdi = địa chỉ ô tham số đầu tiên trong khung bên gọi; bên được gọi chép tham số vào biến cục bộ,
//     khi về ghi kết quả đè lên đúng chỗ đó (nên nhiều kết quả cũng được).
//   - Bẫy: thoát tiến trình với mã 100 + loại (như ARM64), in một dòng ra stderr.
"use strict";
const { readUleb, readSleb } = require("./leb.js");
const B = require("./bang-ma.js");
const A = require("./arm64.js");                     // dùng chung phần đọc mô-đun, mã bẫy, câu báo bẫy
const W = require("./x64-wasi.js");
const AW = require("./arm64-wasi.js");
const XS = require("./x64-simd.js");                  // bảng SIMD @253 ↔ lệnh SSE

const I32 = 0x7f, I64 = 0x7e, F32 = 0x7d, F64 = 0x7c, V128 = 0x7b;
const FUNCREF = 0x70, EXTERNREF = 0x6f;
const REF = t => t === FUNCREF || t === EXTERNREF;
const VAL = t => t === I32 || t === I64 || t === F32 || t === F64 || REF(t);
const { TRAPS, TRAP_MSG } = A;
const TABLE_CAP = 65536, PAGE = 65536;

const NEED_WIDE = { needWide: true };                  // ném khi gặp SIMD lúc đang dịch với ô 8 byte
class X64Error extends Error { constructor(msg) { super(msg); this.name = "X64Error"; } }
const opName = c => (B.BY_CODE.get(c) ? `@${c} (${B.BY_CODE.get(c).ref})` : `@${c}`);

// Lệnh bộ dịch được phép sinh, kèm đời chip cần có. Bài thử dịch tệp ra, đọc ngược bằng llvm-objdump và đòi mọi lệnh nằm
// trong danh sách này (để không lỡ dùng lệnh của chip mới hơn Ivy Bridge).
const LENH_DUOC_DUNG = {
  "x86-64": "add and bsf bsr btc btr call cdq cmove cmp cqo cld dec div idiv imul inc ja jae jb jbe je jle jmp jne jp js lea mov movabs movsb movsq movsx movsxd movzx mul neg or pop push rep ret rol ror sar seta setae setb setbe sete setg setge setl setle setne setnp setp shl shr std stosb stosq sub syscall test xor",
  SSE: "addss subss mulss divss sqrtss minss maxss ucomiss movss cvtsi2ss cvttss2si xorps andps orps movd movq",
  SSE2: "addsd subsd mulsd divsd sqrtsd minsd maxsd ucomisd movsd cvtsi2sd cvttsd2si cvtsd2ss cvtss2sd andpd orpd xorpd",
  "SSE4.1": "roundss roundsd",
  POPCNT: "popcnt",
  // SIMD (@253, bảng ở src/x64-simd.js)
  "SSE (SIMD)": "movups movaps addps subps mulps divps sqrtps minps maxps andnps cmpeqps cmpneqps cmpltps cmpleps cmpunordps movmskps shufps unpcklps",
  "SSE2 (SIMD)": "addpd subpd mulpd divpd sqrtpd minpd maxpd andnpd cmpeqpd cmpneqpd cmpltpd cmplepd cmpunordpd movmskpd cvtdq2ps cvttps2dq " +
    "cvtdq2pd cvtpd2ps cvtps2pd cvttpd2dq paddb paddw paddd paddq paddsb paddsw paddusb paddusw psubb psubw psubd psubq psubsb psubsw psubusb psubusw " +
    "pmullw pmulhw pmulhuw pmuludq pmaddwd pminsw pmaxsw pminub pmaxub pavgb pavgw pcmpeqb pcmpeqw pcmpeqd pcmpgtb pcmpgtw pcmpgtd pand pandn por pxor " +
    "psllw pslld psllq psrlw psrld psrlq psraw psrad psrldq pshufd pshuflw punpcklbw punpckhbw punpcklwd punpckhwd punpcklqdq packsswb packuswb packssdw pmovmskb",
  SSSE3: "pshufb pabsb pabsw pabsd pmaddubsw pmulhrsw",
  "SSE4.1 (SIMD)": "pminsb pmaxsb pminuw pmaxuw pminsd pmaxsd pminud pmaxud pmulld pmuldq pcmpeqq packusdw pmovsxbw pmovsxwd pmovsxdq pmovzxbw pmovzxwd pmovzxdq pblendw ptest roundps roundpd",
  "SSE4.2": "pcmpgtq",
};

// ---------------- Bảng lệnh ----------------
const CC32 = { 70: "e", 71: "ne", 72: "l", 73: "b", 74: "g", 75: "a", 76: "le", 77: "be", 78: "ge", 79: "ae" };
const CC64 = { 81: "e", 82: "ne", 83: "l", 84: "b", 85: "g", 86: "a", 87: "le", 88: "be", 89: "ge", 90: "ae" };
// hai ngôi không bẫy: [độ rộng, lệnh]
const BIN = { 106: [32, "add"], 107: [32, "sub"], 108: [32, "imul"], 113: [32, "and"], 114: [32, "or"], 115: [32, "xor"],
  124: [64, "add"], 125: [64, "sub"], 126: [64, "imul"], 131: [64, "and"], 132: [64, "or"], 133: [64, "xor"] };
// dịch, xoay: x86-64 lấy số bước theo mô-đun độ rộng, đúng như WebAssembly
const SHIFT = { 116: [32, "shl"], 117: [32, "sar"], 118: [32, "shr"], 119: [32, "rol"], 120: [32, "ror"],
  134: [64, "shl"], 135: [64, "sar"], 136: [64, "shr"], 137: [64, "rol"], 138: [64, "ror"] };
// số thực: [đuôi ss/sd, lệnh]
const FBIN = { 146: ["ss", "add"], 147: ["ss", "sub"], 148: ["ss", "mul"], 149: ["ss", "div"],
  160: ["sd", "add"], 161: ["sd", "sub"], 162: ["sd", "mul"], 163: ["sd", "div"] };
const FMINMAX = { 150: ["ss", "min"], 151: ["ss", "max"], 164: ["sd", "min"], 165: ["sd", "max"] };
// làm tròn SSE4.1: số trong lệnh là cách làm tròn (0 gần nhất chẵn, 1 xuống, 2 lên, 3 về 0)
const FROUND = { 141: ["ss", 2], 142: ["ss", 1], 143: ["ss", 3], 144: ["ss", 0], 155: ["sd", 2], 156: ["sd", 1], 157: ["sd", 3], 158: ["sd", 0] };
const FSQRT = { 145: "ss", 159: "sd" };
// so sánh số thực. ucomis* đặt ZF = PF = CF = 1 khi có NaN, nên: lt, le đổi chỗ hai toán hạng và dùng seta/setae
// (CF = 1 thì sai); eq đòi thêm PF = 0; ne nhận cả PF = 1. [đổi chỗ, điều kiện]
const FCMP = { 91: [0, "eq"], 92: [0, "ne"], 93: [1, "a"], 94: [0, "a"], 95: [1, "ae"], 96: [0, "ae"] };
// abs, neg, copysign chỉ đổi bit dấu (đặc tả đòi giữ nguyên NaN), làm bằng phép số nguyên
const FSIGN = { 139: [32, "abs"], 140: [32, "neg"], 152: [32, "copysign"], 153: [64, "abs"], 154: [64, "neg"], 166: [64, "copysign"] };
// số nguyên -> số thực: [đuôi, rộng nguồn, có dấu]
const FCVT = { 178: ["ss", 32, 1], 179: ["ss", 32, 0], 180: ["ss", 64, 1], 181: ["ss", 64, 0],
  183: ["sd", 32, 1], 184: ["sd", 32, 0], 185: ["sd", 64, 1], 186: ["sd", 64, 0] };
// số thực -> số nguyên có bẫy: [nguồn ss/sd, rộng đích, có dấu]; bão hoà (@252:0..7) cùng thứ tự
const FTRUNC = { 168: ["ss", 32, 1], 169: ["ss", 32, 0], 170: ["sd", 32, 1], 171: ["sd", 32, 0],
  174: ["ss", 64, 1], 175: ["ss", 64, 0], 176: ["sd", 64, 1], 177: ["sd", 64, 0] };
const FSAT = [["ss", 32, 1], ["ss", 32, 0], ["sd", 32, 1], ["sd", 32, 0], ["ss", 64, 1], ["ss", 64, 0], ["sd", 64, 1], ["sd", 64, 0]];
function fbits(x, t) {                                                  // bit của số thực x ở dạng f32 (t = "ss") hoặc f64
  const dv = new DataView(new ArrayBuffer(8));
  if (t === "ss") { dv.setFloat32(0, x); if (dv.getFloat32(0) !== x) throw new Error("không biểu diễn đúng"); return BigInt(dv.getUint32(0)); }
  dv.setFloat64(0, x); return dv.getBigUint64(0);
}
// khoảng hợp lệ của phép cắt (như ARM64): [cận dưới, cận dưới có lấy không, cận trên (luôn loại)]
function truncRange(src, bitsN, signed) {
  if (!signed) return [-1, false, 2 ** bitsN];
  const lo = -(2 ** (bitsN - 1));
  if (src === "sd" && bitsN === 32) return [lo - 1, false, 2 ** 31];   // f64 biểu diễn được -2^31 - 1
  return [lo, true, 2 ** (bitsN - 1)];                                // các số sát dưới -2^(n-1) không biểu diễn được
}
// nạp: mã -> [lệnh, thanh ghi đích, cỡ con trỏ, số byte]; ghi: mã -> [thanh ghi nguồn, cỡ con trỏ, số byte]
const LOAD = {
  40: ["mov", "ecx", "dword", 4], 41: ["mov", "rcx", "qword", 8], 42: ["mov", "ecx", "dword", 4], 43: ["mov", "rcx", "qword", 8],
  44: ["movsx", "ecx", "byte", 1], 45: ["movzx", "ecx", "byte", 1], 46: ["movsx", "ecx", "word", 2], 47: ["movzx", "ecx", "word", 2],
  48: ["movsx", "rcx", "byte", 1], 49: ["movzx", "ecx", "byte", 1], 50: ["movsx", "rcx", "word", 2], 51: ["movzx", "ecx", "word", 2],
  52: ["movsxd", "rcx", "dword", 4], 53: ["mov", "ecx", "dword", 4],
};
const STORE = { 54: ["ecx", "dword", 4], 55: ["rcx", "qword", 8], 56: ["ecx", "dword", 4], 57: ["rcx", "qword", 8], 58: ["cl", "byte", 1],
  59: ["cx", "word", 2], 60: ["cl", "byte", 1], 61: ["cx", "word", 2], 62: ["ecx", "dword", 4] };

// ---------------- Bộ dịch ----------------
// opts.os: "linux" (mặc định) hoặc "windows". opts.maxPages, opts.stackBytes, opts.mode như ARM64.
function compile(bytes, opts = {}) {
  if (typeof WebAssembly !== "undefined" && !WebAssembly.validate(bytes)) throw new X64Error("mô-đun không hợp lệ theo WebAssembly (sai kiểu trên ngăn xếp?)");
  let m;
  try { m = A.parse(bytes); } catch (e) { throw e instanceof A.Arm64Error ? new X64Error(e.message) : e; }
  const os = opts.os || "linux";
  if (os !== "linux" && os !== "windows") throw new X64Error(`hệ điều hành ${os} chưa hỗ trợ (linux hoặc windows)`);
  // ô rộng 16 byte khi mô-đun có v128 (như ARM64); chỉ thấy SIMD trong thân hàm thì dịch lại với ô rộng (NEED_WIDE)
  m.wide = m.types.some(t => t.params.includes(V128) || t.results.includes(V128)) || m.codes.some(c => c.locals.includes(V128)) || m.globals.some(g => g.type === V128);
  W.checkImports(m, X64Error, os);
  m.dirs = AW.checkDirs(opts.dirs, X64Error);          // thư mục mở sẵn (chỉ Linux), như ARM64
  if (m.dirs.length && os === "windows") throw new X64Error("thư mục mở sẵn chưa hỗ trợ trên Windows");
  // chế độ: "wasi" = chương trình WASI (tệp chạy tự gọi _start của mô-đun, đối số và biến môi trường lấy từ hệ điều hành),
  // "goi" = đọc lệnh gọi từ stdin. Mặc định: có nhập WASI và xuất _start () -> () thì là "wasi" (như ARM64).
  const startExp = m.exports.find(e => e.kind === 0 && e.name === "_start");
  const isCmd = !!startExp && m.types[m.funcTypes[startExp.index]].params.length === 0 && m.types[m.funcTypes[startExp.index]].results.length === 0;
  const mode = opts.mode || (m.imports.length && isCmd ? "wasi" : "goi");
  if (mode !== "wasi" && mode !== "goi") throw new X64Error(`chế độ ${mode} không có (wasi hoặc goi)`);
  if (mode === "wasi" && !isCmd) throw new X64Error("chế độ wasi cần hàm xuất _start không tham số, không kết quả");
  // trần memory.grow: không quá số tối đa mô-đun khai / the declared maximum is never exceeded
  const capPages = m.memory ? Math.min(m.memory.max ?? 65536, opts.maxPages ?? m.memory.max ?? 256, 65536) : 0;
  if (m.memory && m.memory.min > capPages) throw new X64Error(`bộ nhớ cần ${m.memory.min} trang, vượt trần ${capPages}`);
  for (const d of m.data) {
    if (!m.memory && d.mode === "active") throw new X64Error("có đoạn dữ liệu chủ động mà không có bộ nhớ");
    if (d.mode === "active" && d.offset + d.bytes.length > m.memory.min * PAGE) throw new X64Error("đoạn dữ liệu vượt bộ nhớ ban đầu (WebAssembly cũng báo lỗi khi nạp)");
  }
  m.tables.forEach((t, i) => {
    t.cap = Math.min(t.max ?? TABLE_CAP, TABLE_CAP);
    if (t.min > t.cap) throw new X64Error(`bảng ${i} cần ${t.min} ô, vượt trần ${t.cap}`);
  });
  for (const e of m.elems) {
    for (const it of e.items) if (it > m.funcTypes.length) throw new X64Error(`đoạn phần tử trỏ tới hàm ${it - 1} không có`);
    if (e.mode !== "active") continue;
    if (!m.tables[e.table]) throw new X64Error(`không có bảng ${e.table}`);
    if (m.tables[e.table].type !== e.type) throw new X64Error(`đoạn phần tử khác kiểu bảng ${e.table}`);
    if (e.offset + e.items.length > m.tables[e.table].min) throw new X64Error("đoạn phần tử vượt bảng ban đầu (WebAssembly cũng báo lỗi khi nạp)");
  }
  m.canon = m.types.map(t => m.types.findIndex(x => x.params.join() === t.params.join() && x.results.join() === t.results.join()));
  m.cap = capPages; m.os = os; m.mode = mode; m.startFn = isCmd ? startExp.index : null;
  let out;
  for (;;) {
    out = []; m.vk = new Map();                         // m.vk: hằng 16 byte mà mã SIMD dùng
    let labelN = 0;
    const newLabel = () => `.L${labelN++}`;
    try { m.codes.forEach((code, ci) => (opts.dichHam || compileFunc)(m, ci, code, out, newLabel)); break; }
    catch (e) { if (e !== NEED_WIDE || m.wide) throw e; m.wide = true; }
  }
  out.unshift(`// Sinh bởi src/x64.js từ một mô-đun @_x. Đích: x86-64 ${os === "linux" ? "Linux, ELF tĩnh, gọi thẳng nhân" : "Windows, PE, chỉ gọi kernel32.dll"}; lệnh tới mức Ivy Bridge.`,
    "    .intel_syntax noprefix", "    .text", "    .p2align 4");
  emitRuntime(m, out, opts);
  const funcs = m.funcTypes.map((t, i) => ({ index: i, params: m.types[t].params, results: m.types[t].results, name: (m.exports.find(e => e.kind === 0 && e.index === i) || {}).name,
    ...(i < m.nimp ? { import: m.imports[i].module + "." + m.imports[i].name } : {}) }));
  return { asm: out.join("\n") + "\n", funcs, capPages, module: m, wide: m.wide, os };
}

function compileFunc(m, ci, code, out, newLabel) {
  const fi = m.nimp + ci, type = m.types[m.funcTypes[fi]], b = m.bytes;
  const locals = [...type.params, ...code.locals], NL = locals.length;
  const S = m.wide ? 16 : 8;                            // cỡ một ô (biến cục bộ, ngăn xếp, tham số, kết quả)
  let maxH = 0;
  const run = (emit) => {
    const lines = [];
    const E = emit ? s => lines.push("    " + s) : () => {};
    const Lb = l => lines.push(l + ":");
    const off = k => S * (NL + k);                      // độ lệch so với rsp của ô ngăn xếp thứ k
    const q = k => `qword ptr [rsp + ${off(k)}]`, d = k => `dword ptr [rsp + ${off(k)}]`;
    const lq = i => `qword ptr [rsp + ${S * i}]`;
    const x = a => `xmmword ptr [${a}]`;
    // chép nguyên một ô: 8 byte qua rax, ô rộng thì 16 byte qua xmm0 (giữ cả v128)
    const cp = (from, to) => { if (S === 8) { E(`mov rax, qword ptr [${from}]`); E(`mov qword ptr [${to}], rax`); } else { E(`movups xmm0, ${x(from)}`); E(`movups ${x(to)}, xmm0`); } };
    const sa = k => `rsp + ${off(k)}`, la = i => `rsp + ${S * i}`;   // địa chỉ ô ngăn xếp k, biến cục bộ i
    let h = 0, p = code.start, dead = false, deadDepth = 0;
    const push = n => { h += n; if (h > maxH) maxH = h; };
    const u = () => { const [v, q2] = readUleb(b, p); p = q2; return Number(v); };
    const ctrl = [];
    ctrl.push({ kind: "func", height: 0, params: [], results: type.results, label: newLabel() });
    const blockType = () => {
      const t = b[p];
      if (t === 0x40) { p++; return { params: [], results: [] }; }
      if (VAL(t)) { p++; return { params: [], results: [t] }; }
      if (t === V128) { if (!m.wide) throw NEED_WIDE; p++; return { params: [], results: [t] }; }
      if (t >= 0x6f && t <= 0x7d) throw new X64Error(`kiểu khối ${B.T[t] || t} chưa hỗ trợ`);
      const [v, q2] = readSleb(b, p, 33); p = q2; return m.types[Number(v)];
    };
    const trap = k => `__trap_${k}`;
    const table = t => { if (!m.tables[t]) throw new X64Error(`không có bảng ${t}`); return t; };
    const eseg = i => { if (!m.elems[i]) throw new X64Error(`không có đoạn phần tử ${i}`); return i; };
    const dseg = i => { if (!m.data[i]) throw new X64Error(`không có đoạn dữ liệu ${i}`); return i; };
    const needMem = () => { if (!m.memory) throw new X64Error("lệnh bộ nhớ mà không có bộ nhớ"); };
    const imm = (reg, v) => {                           // nạp hằng 64 bit (không dấu) vào thanh ghi 64 bit
      v = BigInt.asUintN(64, BigInt(v));
      if (v < 0x80000000n) E(`mov ${reg32(reg)}, ${v}`); else E(`movabs ${reg}, ${v}`);
    };
    // chỉ số i32 ở rax so với cỡ bảng t; r10 = gốc bảng
    const tabIndex = t => { E(`cmp rax, qword ptr [rip + __tsz${t}]`); E(`jae ${trap("table")}`); E(`lea r10, [rip + __tab${t}]`); };
    const moveTo = target => {                          // chép giá trị mang theo khi nhảy tới nhãn
      const ar = target.kind === "loop" ? target.params.length : target.results.length;
      for (let i = 0; i < ar; i++) if (target.height + i !== h - ar + i) cp(sa(h - ar + i), sa(target.height + i));
      return target.kind === "loop" ? target.start : target.label;
    };
    const branch = dd => { const t = ctrl[ctrl.length - 1 - dd]; if (!t) throw new X64Error("nhảy quá số khối"); E(`jmp ${moveTo(t)}`); };
    // địa chỉ ở ô k (i32 đã nới không dấu) + độ lệch -> rax (64 bit, không quay vòng); bẫy nếu rax + cỡ > r14
    const ea = (k, offv, size) => {
      E(`mov rax, ${q(k)}`);
      if (offv) { if (offv < 0x80000000) E(`add rax, ${offv}`); else { E(`mov edx, ${offv}`); E("add rax, rdx"); } }
      E(`lea rdx, [rax + ${size}]`); E("cmp rdx, r14"); E(`ja ${trap("oob")}`);
    };
    const memarg = () => { u(); return u(); };
    const fld = (x, k, t) => E(`mov${t} ${x}, ${t === "ss" ? d(k) : q(k)}`);
    const fst = (x, k, t) => { if (t === "ss") { E(`movd eax, ${x}`); E(`mov ${q(k)}, rax`); } else E(`movsd ${q(k)}, ${x}`); };
    const fconst = (x, v, t) => { imm("rax", fbits(v, t)); E(t === "ss" ? `movd ${x}, eax` : `movq ${x}, rax`); };
    const ctx = { E, Lb, newLabel, q, d, sa, ea, needMem, imm, memarg: () => memarg(), push,
      byte: () => b[p++], bytes: n => { const r = b.subarray(p, p + n); p += n; return r; },
      konst: (nm, val) => { m.vk.set(nm, val); return `__vk_${nm}`; },
      get h() { return h; }, set h(v) { h = v; } };
    if (emit) E(`// hàm ${fi}: ${type.params.map(t => B.T[t]).join(" ")} : ${type.results.map(t => B.T[t]).join(" ")}, ${NL} biến cục bộ, ngăn xếp tối đa ${maxH} ô`);
    while (p < code.end) {
      const at = p, op = b[p++];
      if (dead) {                                       // mã không tới được: chỉ đọc qua, theo dõi lồng khối
        if (op === 2 || op === 3 || op === 4) { deadDepth++; blockType(); continue; }
        if (op === 11) { if (deadDepth > 0) { deadDepth--; continue; } }
        else if (op === 5) { if (deadDepth > 0) continue; }
        else { skipImm(op); continue; }
      }
      if (emit) E(`// ${opName(op)}`);
      switch (op) {
        case 0: E(`jmp ${trap("unreachable")}`); dead = true; break;
        case 1: break;
        case 2: case 3: {
          const bt = blockType();
          const c = { kind: op === 2 ? "block" : "loop", height: h - bt.params.length, params: bt.params, results: bt.results, label: newLabel() };
          if (op === 3) { c.start = newLabel(); Lb(c.start); }
          ctrl.push(c); break;
        }
        case 4: {
          const bt = blockType();
          h--; E(`cmp ${d(h)}, 0`);
          const c = { kind: "if", height: h - bt.params.length, params: bt.params, results: bt.results, label: newLabel(), elseLabel: newLabel(), hasElse: false };
          E(`je ${c.elseLabel}`); ctrl.push(c); break;
        }
        case 5: {
          const c = ctrl[ctrl.length - 1];
          if (!c || c.kind !== "if") throw new X64Error("@5 (else) không nằm trong if");
          if (!dead) E(`jmp ${c.label}`);
          Lb(c.elseLabel); c.hasElse = true;
          h = c.height + c.params.length; dead = false; break;
        }
        case 11: {
          const c = ctrl.pop();
          if (c.kind === "if" && !c.hasElse) Lb(c.elseLabel);
          Lb(c.label);
          h = c.height + c.results.length; dead = false;
          if (c.kind === "func") {                       // về: chép kết quả tới chỗ bên gọi chỉ (rdi đã cất ở ô argp)
            E(`mov rdi, qword ptr [rsp + ${S * (NL + maxH)}]`);
            // ô rộng: kết quả vô hướng ghi kèm 8 byte cao bằng 0 (như ARM64), v128 chép đủ 16 byte
            for (let i = 0; i < c.results.length; i++) {
              if (c.results[i] === V128) cp(sa(i), `rdi + ${S * i}`);
              else { E(`mov rax, ${q(i)}`); E(`mov qword ptr [rdi + ${S * i}], rax`); if (S === 16) E(`mov qword ptr [rdi + ${S * i + 8}], 0`); }
            }
            E("mov rsp, rbp"); E("pop rbp"); E("ret");
            if (p !== code.end) throw new X64Error("thân hàm còn mã sau @11 cuối");
          }
          break;
        }
        case 12: branch(u()); dead = true; break;
        case 13: { const dd = u(); h--; const skip = newLabel(); E(`cmp ${d(h)}, 0`); E(`je ${skip}`); branch(dd); Lb(skip); break; }
        case 14: {
          const n = u(), targets = []; for (let i = 0; i < n; i++) targets.push(u()); const def = u();
          h--; E(`mov ecx, ${d(h)}`);
          targets.forEach((dd, i) => { const next = newLabel(); E(`cmp ecx, ${i}`); E(`jne ${next}`); branch(dd); Lb(next); });
          branch(def); dead = true; break;
        }
        case 15: branch(ctrl.length - 1); dead = true; break;
        case 16: {
          const f = u(); const t = m.types[m.funcTypes[f]];
          if (!t) throw new X64Error(`không có hàm số ${f}`);
          const base = h - t.params.length;
          E(`lea rdi, [rsp + ${off(base)}]`); E(`call ${m.wide && f < m.nimp ? "fw" : "f"}${f}`);
          h = base; push(t.results.length);
          if (base + t.params.length > maxH) maxH = base + t.params.length;
          break;
        }
        case 17: {                                      // call_indirect: kiểm chỉ số, ô rỗng, chữ ký rồi mới gọi
          const ti = u(), t = table(u()), ty = m.types[ti];
          if (!ty) throw new X64Error(`không có kiểu ${ti}`);
          if (m.tables[t].type !== FUNCREF) throw new X64Error("call_indirect cần bảng funcref");
          h--; E(`mov eax, ${d(h)}`); tabIndex(t);
          E("mov r11, qword ptr [r10 + rax*8]"); E("test r11, r11"); E(`jz ${trap("null")}`); E("dec r11");
          // mô-đun hợp lệ không thể để số ngoài khoảng hàm trong bảng funcref; vẫn chặn phòng khi mô-đun lọt qua không được kiểm
          E(`cmp r11, ${m.funcTypes.length}`); E(`jae ${trap("sig")}`);
          E("lea r10, [rip + __fsig]"); E(`cmp dword ptr [r10 + r11*4], ${m.canon[ti]}`); E(`jne ${trap("sig")}`);
          E("lea r10, [rip + __ftab]"); E("shl r11, 4"); E("mov r11, qword ptr [r10 + r11]");
          const base = h - ty.params.length;
          E(`lea rdi, [rsp + ${off(base)}]`); E("call r11");
          h = base; push(ty.results.length);
          if (base + ty.params.length > maxH) maxH = base + ty.params.length;
          break;
        }
        case 37: { const t = table(u()); E(`mov eax, ${d(h - 1)}`); tabIndex(t); E("mov rax, qword ptr [r10 + rax*8]"); E(`mov ${q(h - 1)}, rax`); break; }
        case 38: { const t = table(u()); E(`mov eax, ${d(h - 2)}`); E(`mov rcx, ${q(h - 1)}`); h -= 2; tabIndex(t); E("mov qword ptr [r10 + rax*8], rcx"); break; }
        case 208: { const rt = b[p++]; if (!REF(rt)) throw new X64Error("ref.null kiểu lạ"); E(`mov ${q(h)}, 0`); push(1); break; }
        case 209: E("xor eax, eax"); E(`cmp ${q(h - 1)}, 0`); E("sete al"); E(`mov ${q(h - 1)}, rax`); break;   // ref.is_null
        case 210: { const f = u(); if (f >= m.funcTypes.length) throw new X64Error(`không có hàm ${f}`); E(`mov ${q(h)}, ${f + 1}`); push(1); break; }
        case 26: h--; break;
        case 27: case 28: {
          if (op === 28) {
            const n = u(); if (n !== 1) throw new X64Error("select có kiểu cần đúng 1 kiểu"); const t = b[p++];
            if (t === V128 && !m.wide) throw NEED_WIDE;
            if (!VAL(t) && t !== V128) throw new X64Error("select có kiểu lạ");
          }
          if (S === 8) { E(`mov rax, ${q(h - 3)}`); E(`mov rcx, ${q(h - 2)}`); E(`cmp ${d(h - 1)}, 0`); E("cmove rax, rcx"); h -= 2; E(`mov ${q(h - 1)}, rax`); }
          else { const keep = newLabel(); E(`cmp ${d(h - 1)}, 0`); E(`jne ${keep}`); cp(sa(h - 2), sa(h - 3)); Lb(keep); h -= 2; }
          break;
        }
        case 32: { const i = u(); cp(la(i), sa(h)); push(1); break; }
        case 33: { const i = u(); h--; cp(sa(h), la(i)); break; }
        case 34: { const i = u(); cp(sa(h - 1), la(i)); break; }
        case 35: { const i = u(); if (i >= m.globals.length) throw new X64Error(`không có biến toàn cục ${i}`); cp(`r13 + ${S * i}`, sa(h)); push(1); break; }
        case 36: { const i = u(); if (i >= m.globals.length) throw new X64Error(`không có biến toàn cục ${i}`); h--; cp(sa(h), `r13 + ${S * i}`); break; }
        case 63: { if (b[p++] !== 0) throw new X64Error("memory.size cần số 0"); needMem(); E("mov rax, r14"); E("shr rax, 16"); E(`mov ${q(h)}, rax`); push(1); break; }
        case 64: {                                      // memory.grow: đoạn chạy chung __grow (Windows còn phải xin thêm trang)
          if (b[p++] !== 0) throw new X64Error("memory.grow cần số 0"); needMem();
          E(`mov eax, ${d(h - 1)}`); E("call __grow"); E(`mov ${q(h - 1)}, rax`); break;
        }
        case 65: { const [v, q2] = readSleb(b, p, 32); p = q2; imm("rax", BigInt.asUintN(32, v)); E(`mov ${q(h)}, rax`); push(1); break; }
        case 66: { const [v, q2] = readSleb(b, p, 64); p = q2; imm("rax", v); E(`mov ${q(h)}, rax`); push(1); break; }
        case 67: { const v = new DataView(b.buffer, b.byteOffset + p, 4).getUint32(0, true); p += 4; imm("rax", v); E(`mov ${q(h)}, rax`); push(1); break; }
        case 68: { const v = new DataView(b.buffer, b.byteOffset + p, 8).getBigUint64(0, true); p += 8; imm("rax", v); E(`mov ${q(h)}, rax`); push(1); break; }
        case 69: case 80: E("xor eax, eax"); E(`cmp ${op === 69 ? d(h - 1) : q(h - 1)}, 0`); E("sete al"); E(`mov ${q(h - 1)}, rax`); break;
        case 103: case 121: {                           // clz: bsr cho vị trí bit cao nhất; số 0 thì ZF = 1, lấy -1 để ra độ rộng
          const [r, w] = op === 103 ? ["eax", 31] : ["rax", 63];
          E(`mov ${r}, ${op === 103 ? d(h - 1) : q(h - 1)}`); E("mov rcx, -1"); E(`bsr ${r}, ${r}`); E(`cmovz ${r}, ${r === "eax" ? "ecx" : "rcx"}`);
          E(`neg ${r}`); E(`add ${r}, ${w}`); E(`mov ${q(h - 1)}, rax`); break;
        }
        case 104: case 122: {                           // ctz: bsf; số 0 thì lấy độ rộng
          const r = op === 104 ? "eax" : "rax";
          E(`mov ${r}, ${op === 104 ? d(h - 1) : q(h - 1)}`); E(`mov ecx, ${op === 104 ? 32 : 64}`); E(`bsf ${r}, ${r}`); E(`cmovz ${r}, ${r === "eax" ? "ecx" : "rcx"}`);
          E(`mov ${q(h - 1)}, rax`); break;
        }
        case 105: E(`popcnt eax, ${d(h - 1)}`); E(`mov ${q(h - 1)}, rax`); break;
        case 123: E(`popcnt rax, ${q(h - 1)}`); E(`mov ${q(h - 1)}, rax`); break;
        case 109: case 110: case 111: case 112: case 127: case 128: case 129: case 130: {
          const w = op < 121 ? 32 : 64, signed = op === 109 || op === 111 || op === 127 || op === 129, rem = op === 111 || op === 112 || op === 129 || op === 130;
          const [a, c, dx] = w === 32 ? ["eax", "ecx", "edx"] : ["rax", "rcx", "rdx"], S = w === 32 ? d : q;
          E(`mov ${a}, ${S(h - 2)}`); E(`mov ${c}, ${S(h - 1)}`); h--;
          E(`test ${c}, ${c}`); E(`jz ${trap("div0")}`);
          const done = newLabel();
          if (signed) {                                 // chia cho -1: idiv của x86 lỗi khi INT_MIN / -1, nên xử riêng
            const ok = newLabel();
            E(`cmp ${c}, -1`); E(`jne ${ok}`);
            if (rem) { E("xor eax, eax"); E(`jmp ${done}`); }                                  // x % -1 = 0
            else { if (w === 32) E("cmp eax, 0x80000000"); else { E("movabs rdx, 0x8000000000000000"); E("cmp rax, rdx"); } E(`je ${trap("overflow")}`); E(`neg ${a}`); E(`jmp ${done}`); }
            Lb(ok); E(w === 32 ? "cdq" : "cqo"); E(`idiv ${c}`);
          } else { E("xor edx, edx"); E(`div ${c}`); }
          if (rem) E(`mov ${a}, ${dx}`);
          Lb(done); E(`mov ${q(h - 1)}, rax`); break;
        }
        case 167: E(`mov eax, ${d(h - 1)}`); E(`mov ${q(h - 1)}, rax`); break;          // i32.wrap_i64: ghi eax là xoá 32 bit cao
        case 172: E(`movsxd rax, ${d(h - 1)}`); E(`mov ${q(h - 1)}, rax`); break;       // i64.extend_i32_s
        case 173: break;                                                               // i64.extend_i32_u: 32 bit cao vốn là 0
        case 192: E(`movsx eax, byte ptr [rsp + ${off(h - 1)}]`); E(`mov ${q(h - 1)}, rax`); break;
        case 193: E(`movsx eax, word ptr [rsp + ${off(h - 1)}]`); E(`mov ${q(h - 1)}, rax`); break;
        case 194: E(`movsx rax, byte ptr [rsp + ${off(h - 1)}]`); E(`mov ${q(h - 1)}, rax`); break;
        case 195: E(`movsx rax, word ptr [rsp + ${off(h - 1)}]`); E(`mov ${q(h - 1)}, rax`); break;
        case 196: E(`movsxd rax, ${d(h - 1)}`); E(`mov ${q(h - 1)}, rax`); break;
        case 182: fld("xmm0", h - 1, "sd"); E("cvtsd2ss xmm0, xmm0"); fst("xmm0", h - 1, "ss"); break;   // f32.demote_f64
        case 187: fld("xmm0", h - 1, "ss"); E("cvtss2sd xmm0, xmm0"); fst("xmm0", h - 1, "sd"); break;   // f64.promote_f32
        case 188: case 189: case 190: case 191: break;                                 // reinterpret: bit giữ nguyên
        case 0xfc: {
          const sub = u();
          if (sub > 17) throw new X64Error(`mã @252:${sub} chưa hỗ trợ ở bước này`);
          if (sub >= 8) {                               // bộ nhớ khối và bảng: gọi đoạn chạy chung (kiểm biên trước, rồi mới chép)
            const three = () => { E(`mov edi, ${d(h - 3)}`); E(sub === 17 ? `mov rsi, ${q(h - 2)}` : `mov esi, ${d(h - 2)}`); E(`mov edx, ${d(h - 1)}`); h -= 3; };
            switch (sub) {
              case 8: { const s = dseg(u()); if (b[p++] !== 0) throw new X64Error("memory.init cần số 0"); needMem(); three(); E(`lea rcx, [rip + __data${s}]`); E(`mov r8, qword ptr [rip + __dlen${s}]`); E("call __minit"); break; }
              case 9: { const s = dseg(u()); E(`mov qword ptr [rip + __dlen${s}], 0`); break; }
              case 10: { if (b[p++] !== 0 || b[p++] !== 0) throw new X64Error("memory.copy cần hai số 0"); needMem(); three(); E("call __mcopy"); break; }
              case 11: { if (b[p++] !== 0) throw new X64Error("memory.fill cần số 0"); needMem(); three(); E("call __mfill"); break; }
              case 12: {
                const e = eseg(u()), t = table(u());
                if (m.elems[e].type !== m.tables[t].type) throw new X64Error("table.init: đoạn và bảng khác kiểu");
                three(); E(`lea rcx, [rip + __elem${e}]`); E(`mov r8, qword ptr [rip + __elen${e}]`); E(`lea r9, [rip + __tab${t}]`); E(`mov r10, qword ptr [rip + __tsz${t}]`); E("call __tinit"); break;
              }
              case 13: { const e = eseg(u()); E(`mov qword ptr [rip + __elen${e}], 0`); break; }
              case 14: {
                const td = table(u()), ts = table(u());
                if (m.tables[td].type !== m.tables[ts].type) throw new X64Error("table.copy: hai bảng khác kiểu");
                three(); E(`lea rcx, [rip + __tab${td}]`); E(`mov r8, qword ptr [rip + __tsz${td}]`); E(`lea r9, [rip + __tab${ts}]`); E(`mov r10, qword ptr [rip + __tsz${ts}]`); E("call __tcopy"); break;
              }
              case 15: {                                // table.grow: trả cỡ cũ, hoặc -1 nếu vượt sức chứa
                const t = table(u()), fail = newLabel(), done = newLabel(), lp = newLabel();
                E(`mov ecx, ${d(h - 1)}`); E(`mov rdx, ${q(h - 2)}`); h--;
                E(`mov rax, qword ptr [rip + __tsz${t}]`); E("lea r8, [rax + rcx]");
                E(`cmp r8, ${m.tables[t].cap}`); E(`ja ${fail}`);
                E(`lea r10, [rip + __tab${t}]`); E("mov r9, rax");
                Lb(lp); E("cmp r9, r8"); E(`jae ${done}`); E("mov qword ptr [r10 + r9*8], rdx"); E("inc r9"); E(`jmp ${lp}`);
                Lb(fail); E("mov eax, 0xffffffff"); E(`mov ${q(h - 1)}, rax`); E(`jmp ${done}_`);
                Lb(done); E(`mov qword ptr [rip + __tsz${t}], r8`); E(`mov ${q(h - 1)}, rax`);
                Lb(done + "_"); break;
              }
              case 16: { const t = table(u()); E(`mov rax, qword ptr [rip + __tsz${t}]`); E(`mov ${q(h)}, rax`); push(1); break; }
              case 17: { const t = table(u()); three(); E(`lea rcx, [rip + __tab${t}]`); E(`mov r8, qword ptr [rip + __tsz${t}]`); E("call __tfill"); break; }
            }
            break;
          }
          satTrunc(...FSAT[sub]); break;
        }
        case 0xfd: { if (!m.wide) throw NEED_WIDE; try { XS.simd(u(), ctx); } catch (e) { throw e instanceof X64Error ? e : new X64Error(e.message); } break; }
        default:
          if (BIN[op]) {
            const [w, ins] = BIN[op], r = w === 32 ? "eax" : "rax", S = w === 32 ? d : q;
            E(`mov ${r}, ${S(h - 2)}`); E(`${ins} ${r}, ${S(h - 1)}`); h--; E(`mov ${q(h - 1)}, rax`);
          } else if (SHIFT[op]) {
            const [w, ins] = SHIFT[op], r = w === 32 ? "eax" : "rax", S = w === 32 ? d : q;
            E(`mov ${r}, ${S(h - 2)}`); E(`mov ecx, ${d(h - 1)}`); E(`${ins} ${r}, cl`); h--; E(`mov ${q(h - 1)}, rax`);
          } else if (CC32[op] || CC64[op]) {
            const [r, S] = CC32[op] ? ["eax", d] : ["rax", q];
            E(`mov ${r}, ${S(h - 2)}`); E(`xor ecx, ecx`); E(`cmp ${r}, ${S(h - 1)}`); E(`set${CC32[op] || CC64[op]} cl`); h--; E(`mov ${q(h - 1)}, rcx`);
          } else if (FBIN[op]) {
            const [t, ins] = FBIN[op]; fld("xmm0", h - 2, t); E(`${ins}${t} xmm0, ${t === "ss" ? d(h - 1) : q(h - 1)}`); h--; fst("xmm0", h - 1, t);
          } else if (FMINMAX[op]) {
            // min/max của SSE không theo IEEE: có NaN hay hai số bằng nhau (±0) thì lấy toán hạng thứ hai.
            // WebAssembly: có NaN thì ra NaN (cộng hai số cho NaN đúng luật lan NaN); -0 < +0 (bằng nhau thì or/and bit).
            const [t, ins] = FMINMAX[op], nan = newLabel(), eq = newLabel(), done = newLabel();
            fld("xmm0", h - 2, t); fld("xmm1", h - 1, t); h--;
            E(`ucomi${t} xmm0, xmm1`); E(`jp ${nan}`); E(`je ${eq}`);
            E(`${ins}${t} xmm0, xmm1`); E(`jmp ${done}`);
            Lb(eq); E(`${ins === "min" ? "or" : "and"}${t === "ss" ? "ps" : "pd"} xmm0, xmm1`); E(`jmp ${done}`);
            Lb(nan); E(`add${t} xmm0, xmm1`);
            Lb(done); fst("xmm0", h - 1, t);
          } else if (FROUND[op]) {
            const [t, mode] = FROUND[op]; fld("xmm0", h - 1, t); E(`round${t} xmm0, xmm0, ${mode}`); fst("xmm0", h - 1, t);
          } else if (FSQRT[op]) {
            const t = FSQRT[op]; fld("xmm0", h - 1, t); E(`sqrt${t} xmm0, xmm0`); fst("xmm0", h - 1, t);
          } else if (op >= 91 && op <= 102) {
            const t = op <= 96 ? "ss" : "sd", [sw, cc] = FCMP[op <= 96 ? op : op - 6];
            fld("xmm0", h - 2, t); fld("xmm1", h - 1, t); h--;
            E(`ucomi${t} ${sw ? "xmm1, xmm0" : "xmm0, xmm1"}`);
            if (cc === "eq") { E("sete al"); E("setnp cl"); E("and al, cl"); }
            else if (cc === "ne") { E("setne al"); E("setp cl"); E("or al, cl"); }
            else E(`set${cc} al`);
            E("movzx eax, al"); E(`mov ${q(h - 1)}, rax`);
          } else if (FSIGN[op]) {
            const [w, kind] = FSIGN[op];
            if (w === 32) {
              if (kind === "copysign") { E(`mov eax, ${d(h - 2)}`); E(`mov ecx, ${d(h - 1)}`); h--; E("and eax, 0x7fffffff"); E("and ecx, 0x80000000"); E("or eax, ecx"); }
              else { E(`mov eax, ${d(h - 1)}`); E(kind === "abs" ? "and eax, 0x7fffffff" : "xor eax, 0x80000000"); }
            } else {
              if (kind === "copysign") { E(`mov rax, ${q(h - 2)}`); E(`mov rcx, ${q(h - 1)}`); h--; E("btr rax, 63"); E("shr rcx, 63"); E("shl rcx, 63"); E("or rax, rcx"); }
              else { E(`mov rax, ${q(h - 1)}`); E(kind === "abs" ? "btr rax, 63" : "btc rax, 63"); }
            }
            E(`mov ${q(h - 1)}, rax`);
          } else if (FCVT[op]) {
            const [t, w, signed] = FCVT[op];
            E("xorps xmm0, xmm0");                      // xoá cả thanh ghi: phần trên không mang giá trị cũ
            if (w === 32) {
              if (signed) E(`cvtsi2${t} xmm0, ${d(h - 1)}`);
              else { E(`mov eax, ${d(h - 1)}`); E(`cvtsi2${t} xmm0, rax`); }       // u32 nằm gọn trong i64 dương: đổi một lần, làm tròn một lần
            } else if (signed) E(`cvtsi2${t} xmm0, ${q(h - 1)}`);
            else {
              // u64 >= 2^63: chia đôi nhưng giữ bit thấp (làm tròn lẻ) rồi nhân đôi; làm tròn một lần nên vẫn đúng
              const big = newLabel(), done = newLabel();
              E(`mov rax, ${q(h - 1)}`); E("test rax, rax"); E(`js ${big}`); E(`cvtsi2${t} xmm0, rax`); E(`jmp ${done}`);
              Lb(big); E("mov rcx, rax"); E("shr rcx, 1"); E("and eax, 1"); E("or rcx, rax"); E(`cvtsi2${t} xmm0, rcx`); E(`add${t} xmm0, xmm0`);
              Lb(done);
            }
            fst("xmm0", h - 1, t);
          } else if (FTRUNC[op]) {
            const [t, w, signed] = FTRUNC[op], [lo, loIn, hi] = truncRange(t, w, signed);
            fld("xmm0", h - 1, t);
            E(`ucomi${t} xmm0, xmm0`); E(`jp ${trap("conv")}`);                      // NaN: bẫy đổi kiểu không hợp lệ
            fconst("xmm1", lo, t); E(`ucomi${t} xmm0, xmm1`); E(`${loIn ? "jb" : "jbe"} ${trap("overflow")}`);
            fconst("xmm1", hi, t); E(`ucomi${t} xmm0, xmm1`); E(`jae ${trap("overflow")}`);
            cvtIn(t, w, signed);
            E(`mov ${q(h - 1)}, rax`);
          } else if (LOAD[op]) {
            needMem(); const [ins, r, ptr, size] = LOAD[op];
            ea(h - 1, memarg(), size); E(`${ins} ${r}, ${ptr} ptr [r15 + rax]`); E(`mov ${q(h - 1)}, rcx`);
          } else if (STORE[op]) {
            needMem(); const [r, ptr, size] = STORE[op];
            const o = memarg(); ea(h - 2, o, size); E(`mov rcx, ${q(h - 1)}`); h -= 2; E(`mov ${ptr} ptr [r15 + rax], ${r}`);
          } else throw new X64Error(`mã ${opName(op)} chưa hỗ trợ ở bước này (byte ${at - code.start} của hàm ${fi})`);
      }
      if (h < 0) throw new X64Error(`ngăn xếp âm ở hàm ${fi}`);
    }
    if (ctrl.length) throw new X64Error(`hàm ${fi} thiếu @11`);
    return lines;

    // mã không tới được: bỏ qua toán hạng của lệnh (đọc đúng số byte), không sinh gì
    function skipImm(op) {
      const su = () => { const [, q2] = readUleb(b, p); p = q2; };
      if (op === 12 || op === 13 || op === 16 || (op >= 32 && op <= 36)) su();
      else if (op === 14) { let [n, q2] = readUleb(b, p); p = q2; for (n = Number(n) + 1; n--;) su(); }
      else if (op === 65 || op === 66) { const [, q2] = readSleb(b, p, 64); p = q2; }
      else if (op === 67) p += 4;
      else if (op === 68) p += 8;
      else if (op === 0xfc) {
        const [v, q2] = readUleb(b, p); p = q2; const sub = Number(v);
        if (sub > 17) throw new X64Error(`mã @252:${sub} chưa hỗ trợ ở bước này`);
        if (sub === 8) { su(); p++; } else if (sub === 10) p += 2; else if (sub === 11) p++;
        else if (sub === 12 || sub === 14) { su(); su(); } else if (sub >= 9) su();
      }
      else if (op === 17) { su(); su(); }
      else if (op === 37 || op === 38 || op === 210) su();
      else if (op === 208 || op === 63 || op === 64) p++;
      else if (op === 28) { su(); p++; }
      else if (op >= 40 && op <= 62) { su(); su(); }
      else if (op === 0xfd) {
        const [v, q2] = readUleb(b, p); p = q2; const im = XS.SIMD_IMM[Number(v)];
        if (im === undefined) throw new X64Error(`không có mã @253:${v}`);
        if (im === "mem" || im === "ml") { su(); su(); } if (im === "ml" || im === "ln") p++; if (im === "shf" || im === "v16") p += 16;
      }
      else if (op > 0xfd) throw new X64Error(`mã có tiền tố ${opName(op)} chưa hỗ trợ ở bước này`);
    }
    // xmm0 (đã biết nằm trong khoảng đổi được) -> rax. u32 đổi qua i64 (mọi số trong khoảng đều vừa); u64 từ 2^63 trở lên
    // thì trừ 2^63, đổi, rồi bật lại bit 63.
    function cvtIn(t, w, signed) {
      if (signed && w === 32) { E(`cvtt${t}2si eax, xmm0`); return; }
      if (signed || w === 32) { E(`cvtt${t}2si rax, xmm0`); if (w === 32) E("mov eax, eax"); return; }
      const big = newLabel(), done = newLabel();
      fconst("xmm1", 2 ** 63, t); E(`ucomi${t} xmm0, xmm1`); E(`jae ${big}`);
      E(`cvtt${t}2si rax, xmm0`); E(`jmp ${done}`);
      Lb(big); E(`sub${t} xmm0, xmm1`); E(`cvtt${t}2si rax, xmm0`); E("btc rax, 63");
      Lb(done);
    }
    // cắt bão hoà: NaN ra 0, dưới khoảng ra nhỏ nhất, trên khoảng ra lớn nhất
    function satTrunc(t, w, signed) {
      const [lo, loIn, hi] = truncRange(t, w, signed), zero = newLabel(), min = newLabel(), max = newLabel(), done = newLabel();
      const MIN = signed ? (w === 32 ? 0x80000000n : 1n << 63n) : 0n, MAX = signed ? (w === 32 ? 0x7fffffffn : (1n << 63n) - 1n) : (w === 32 ? 0xffffffffn : (1n << 64n) - 1n);
      fld("xmm0", h - 1, t);
      E(`ucomi${t} xmm0, xmm0`); E(`jp ${zero}`);
      fconst("xmm1", lo, t); E(`ucomi${t} xmm0, xmm1`); E(`${loIn ? "jb" : "jbe"} ${min}`);
      fconst("xmm1", hi, t); E(`ucomi${t} xmm0, xmm1`); E(`jae ${max}`);
      cvtIn(t, w, signed); E(`jmp ${done}`);
      Lb(zero); E("xor eax, eax"); E(`jmp ${done}`);
      Lb(min); imm("rax", MIN); E(`jmp ${done}`);
      Lb(max); imm("rax", MAX);
      Lb(done); E(`mov ${q(h - 1)}, rax`);
    }
  };
  return emitFunc();
  function emitFunc() {
    run(false);
    const body = run(true);
    const frame = (S * (NL + maxH + 1) + 15) & ~15;   // +1 ô cất rdi (argp)
    out.push("", `f${fi}:`);
    const P = s => out.push("    " + s);
    P("push rbp"); P("mov rbp, rsp");
    P(`sub rsp, ${frame}`); P("cmp rsp, r12"); P("jb __trap_stack");
    P(`mov qword ptr [rsp + ${S * (NL + maxH)}], rdi`);
    if (S === 8) {
      type.params.forEach((_, i) => { P(`mov rax, qword ptr [rdi + ${8 * i}]`); P(`mov qword ptr [rsp + ${8 * i}], rax`); });
      for (let i = type.params.length; i < NL; i++) P(`mov qword ptr [rsp + ${8 * i}], 0`);
    } else {
      type.params.forEach((_, i) => { P(`movups xmm0, xmmword ptr [rdi + ${16 * i}]`); P(`movups xmmword ptr [rsp + ${16 * i}], xmm0`); });
      if (NL > type.params.length) P("xorps xmm0, xmm0");
      for (let i = type.params.length; i < NL; i++) P(`movups xmmword ptr [rsp + ${16 * i}], xmm0`);
    }
    out.push(...body);
  }
}

// Phần chạy: điểm vào, đọc lệnh gọi từ stdin, ghi kết quả ra stdout, các điểm bẫy, bộ nhớ khối, vùng nhớ.
// Giao thức như ARM64 (số 64 bit, byte thấp trước): mỗi lệnh gọi = số hàm, rồi các tham số; gọi xong ghi số kết quả,
// rồi từng kết quả, 8 byte mỗi cái (ô rộng: mỗi tham số, kết quả 16 byte; số hàm, số kết quả vẫn 8). Linux gọi thẳng nhân (syscall); Windows gọi kernel32.dll (GetStdHandle, ReadFile,
// WriteFile, ExitProcess, VirtualAlloc) theo cách gọi Win64: rcx, rdx, r8, r9, 32 byte trống, ngăn xếp canh 16.
function emitRuntime(m, out, opts) {
  const P = s => out.push("    " + s), Lb = l => out.push(l + ":");
  const nf = m.funcTypes.length, win = m.os === "windows";
  const maxArgs = Math.max(1, ...m.types.map(t => Math.max(t.params.length, t.results.length)));
  const sh = m.wide ? 4 : 3;                            // giao thức gọi: 8 byte mỗi tham số/kết quả, ô rộng thì 16
  const capBytes = BigInt(m.cap) * 65536n, minBytes = BigInt(m.memory ? m.memory.min : 0) * 65536n;
  const imm = (reg, v) => { v = BigInt(v); if (v < 0x80000000n) P(`mov ${reg32(reg)}, ${v}`); else P(`movabs ${reg}, ${v}`); };
  // gọi một hàm của kernel32: canh ngăn xếp 16 byte và chừa 48 byte (32 byte trống + đối số thứ 5 + một ô nháp ở [rsp + 40])
  const winCall = (fn, setup) => { P("push rbx"); P("mov rbx, rsp"); P("and rsp, -16"); P("sub rsp, 48"); setup(); P(`call qword ptr [rip + __imp_${fn}]`); };
  const winRet = () => { P("mov rsp, rbx"); P("pop rbx"); };
  out.push("", "    .globl _start", "_start:");
  P("mov qword ptr [rip + __sp0], rsp");
  if (m.mode === "wasi" && !win) {
    // giữ địa chỉ argc/argv/envp mà Linux đặt ở đỉnh ngăn xếp; bỏ qua SIGPIPE để ghi vào ống đã đóng trả lỗi pipe (64)
    P("mov qword ptr [rip + __argp], rsp");
    P("mov edi, 13"); P("lea rsi, [rip + __sigign]"); P("xor edx, edx"); P("mov r10d, 8"); P(`mov eax, ${W.SYS.rt_sigaction}`); P("syscall");
  }
  imm("rax", opts.stackBytes || 1 << 20); P("mov r12, rsp"); P("sub r12, rax");     // cho phép 1 MiB ngăn xếp
  P("lea r13, [rip + __globals]");
  imm("r14", minBytes);
  if (win) {
    [[-10, "__h0"], [-11, "__h1"], [-12, "__h2"]].forEach(([n, v]) => { winCall("GetStdHandle", () => P(`mov ecx, ${n}`)); winRet(); P(`mov qword ptr [rip + ${v}], rax`); });
    if (m.cap) {                                  // giữ chỗ cho cả trần, rồi xin thật phần đầu (memory.grow xin thêm sau)
      winCall("VirtualAlloc", () => { P("xor ecx, ecx"); imm("rdx", capBytes); P("mov r8d, 0x2000"); P("mov r9d, 1"); }); winRet();
      P("test rax, rax"); P("jz __nomem"); P("mov r15, rax");
      if (minBytes) { P("mov rax, r14"); P("call __commit"); P("test rax, rax"); P("jz __nomem"); }
    } else P("lea r15, [rip + __mem]");
    if (m.mode === "wasi") P("call __wargs");     // đối số, biến môi trường theo kiểu Linux (src/x64-wasi.js)
    if (m.imports.length) P("call __winit");       // bảng fd của stdio (src/x64-wasi-win.js)
  } else {
    P("lea r15, [rip + __mem]");
    if (m.imports.length) P("call __winit");       // bảng fd, thư mục mở sẵn, bỏ qua SIGPIPE (src/x64-wasi-linux.js)
  }
  // Thứ tự như WebAssembly: đoạn phần tử chủ động trước, rồi đoạn dữ liệu chủ động; chép xong thì bỏ. Biên đã kiểm lúc dịch.
  m.elems.forEach((e, j) => {
    if (e.mode !== "active") return;
    imm("rdi", e.offset); P("xor esi, esi"); imm("rdx", e.items.length);
    P(`lea rcx, [rip + __elem${j}]`); P(`mov r8, qword ptr [rip + __elen${j}]`); P(`lea r9, [rip + __tab${e.table}]`); P(`mov r10, qword ptr [rip + __tsz${e.table}]`);
    P("call __tinit"); P(`mov qword ptr [rip + __elen${j}], 0`);
  });
  m.data.forEach((dd, i) => {
    if (dd.mode !== "active") return;
    imm("rdi", dd.offset); P("xor esi, esi"); imm("rdx", dd.bytes.length);
    P(`lea rcx, [rip + __data${i}]`); P(`mov r8, qword ptr [rip + __dlen${i}]`); P("call __minit"); P(`mov qword ptr [rip + __dlen${i}], 0`);
  });
  if (m.start !== null) { P("lea rdi, [rip + __args]"); P(`call f${m.start}`); }
  if (m.mode === "wasi") { P("lea rdi, [rip + __args]"); P(`call f${m.startFn}`); P("xor edi, edi"); P("jmp __exit"); }   // _start trở về bình thường: mã thoát 0
  const entry = () => { P("lea rax, [rip + __ftab]"); P("mov rcx, rbx"); P("shl rcx, 4"); P("add rax, rcx"); };
  Lb(".Lloop");
  P("lea rdi, [rip + __args]"); P("mov esi, 8"); P("call __read_exact"); P("test eax, eax"); P("jz .Lexit");
  P("mov rbx, qword ptr [rip + __args]");                         // rbx = số hàm (Linux và Windows đều giữ rbx)
  imm("rax", nf); P("cmp rbx, rax"); P("jae .Lbad");
  entry(); P("mov esi, dword ptr [rax + 8]"); P(`shl rsi, ${sh}`); P("lea rdi, [rip + __args]"); P("call __read_exact");
  entry(); P("mov rax, qword ptr [rax]"); P("lea rdi, [rip + __args]"); P("call rax");
  entry(); P("mov ecx, dword ptr [rax + 12]"); P("mov qword ptr [rip + __hdr], rcx");
  P("mov edi, 1"); P("lea rsi, [rip + __hdr]"); P("mov edx, 8"); P("call __write");   // 8 byte đầu: số kết quả
  entry(); P("mov edx, dword ptr [rax + 12]"); P(`shl rdx, ${sh}`); P("mov edi, 1"); P("lea rsi, [rip + __args]"); P("call __write");
  P("jmp .Lloop");
  Lb(".Lexit"); P("xor edi, edi"); P("jmp __exit");
  Lb(".Lbad"); P("mov edi, 99"); P("jmp __exit");
  // __read_exact(rdi nơi ghi, rsi số byte): rax = 1 nếu đủ, 0 nếu hết dữ liệu ngay từ đầu; hết giữa chừng thì thoát 98
  Lb("__read_exact"); P("push rbx"); P("push rbp"); P("push rdi"); P("mov rbp, rdi"); P("mov rbx, rsi");
  Lb(".Lr"); P("test rbx, rbx"); P("jz .Lrok");
  P("mov rdi, rbp"); P("mov rsi, rbx"); P("call __sys_read"); P("test rax, rax"); P("jle .Lreof");
  P("add rbp, rax"); P("sub rbx, rax"); P("jmp .Lr");
  Lb(".Lrok"); P("mov eax, 1"); P("jmp .Lrret");
  Lb(".Lreof"); P("cmp rbp, qword ptr [rsp]"); P("je .Lrz"); P("mov edi, 98"); P("jmp __exit");
  Lb(".Lrz"); P("xor eax, eax");
  Lb(".Lrret"); P("pop rdi"); P("pop rbp"); P("pop rbx"); P("ret");
  // __write(edi 1 hay 2, rsi vùng, rdx số byte): ghi hết, lỗi thì thôi
  Lb("__write"); P("push rbx"); P("push rbp"); P("push r12"); P("mov r12d, edi"); P("mov rbp, rsi"); P("mov rbx, rdx");
  Lb(".Lw"); P("test rbx, rbx"); P("jz .Lwd");
  P("mov edi, r12d"); P("mov rsi, rbp"); P("mov rdx, rbx"); P("call __sys_write"); P("test rax, rax"); P("jle .Lwd");
  P("add rbp, rax"); P("sub rbx, rax"); P("jmp .Lw");
  Lb(".Lwd"); P("pop r12"); P("pop rbp"); P("pop rbx"); P("ret");
  if (!win) {
    Lb("__sys_read"); P("mov rdx, rsi"); P("mov rsi, rdi"); P("xor edi, edi"); P("xor eax, eax"); P("syscall"); P("ret");        // read(0, ...)
    Lb("__sys_write"); P("mov eax, 1"); P("syscall"); P("ret");                                                                    // write(fd, ...)
    Lb("__exit"); P("mov eax, 231"); P("syscall");                                                                                // exit_group
    Lb("__grow");                                 // eax = số trang thêm; rax = số trang cũ, hoặc 0xffffffff khi vượt trần
    P("mov rcx, r14"); P("shr rcx, 16"); P("lea rdx, [rcx + rax]"); P(`cmp rdx, ${m.cap}`); P("ja .Lgf");
    P("shl rdx, 16"); P("mov r14, rdx"); P("mov rax, rcx"); P("ret");
    Lb(".Lgf"); P("mov eax, 0xffffffff"); P("ret");
  } else {
    // ReadFile trả FALSE khi ống đã đóng (hết dữ liệu): coi như đọc được 0 byte
    Lb("__sys_read"); winCall("ReadFile", () => { P("mov rcx, qword ptr [rip + __h0]"); P("mov rdx, rdi"); P("mov r8d, esi"); P("lea r9, [rsp + 40]"); P("mov qword ptr [rsp + 32], 0"); P("mov dword ptr [rsp + 40], 0"); });
    P("test eax, eax"); P("jz .Lrd0"); P("mov eax, dword ptr [rsp + 40]"); P("jmp .Lrd1"); Lb(".Lrd0"); P("xor eax, eax"); Lb(".Lrd1"); winRet(); P("ret");
    Lb("__sys_write"); winCall("WriteFile", () => { P("lea rcx, [rip + __h1]"); P("cmp edi, 2"); P("jne .Lsw"); P("lea rcx, [rip + __h2]"); Lb(".Lsw"); P("mov rcx, qword ptr [rcx]");
      P("mov r8d, edx"); P("mov rdx, rsi"); P("lea r9, [rsp + 40]"); P("mov qword ptr [rsp + 32], 0"); P("mov dword ptr [rsp + 40], 0"); });
    P("test eax, eax"); P("jz .Lwr0"); P("mov eax, dword ptr [rsp + 40]"); P("jmp .Lwr1"); Lb(".Lwr0"); P("xor eax, eax"); Lb(".Lwr1"); winRet(); P("ret");
    Lb("__exit"); P("and rsp, -16"); P("sub rsp, 32"); P("mov ecx, edi"); P("call qword ptr [rip + __imp_ExitProcess]");
    // __commit(rax = số byte cần dùng được từ gốc r15): VirtualAlloc MEM_COMMIT, PAGE_READWRITE; rax = 0 nếu hỏng
    Lb("__commit"); P("test rax, rax"); P("jz .Lc0"); winCall("VirtualAlloc", () => { P("mov rcx, r15"); P("mov rdx, rax"); P("mov r8d, 0x1000"); P("mov r9d, 4"); }); winRet(); P("ret");
    Lb(".Lc0"); P("mov eax, 1"); P("ret");
    Lb("__grow");                                 // như Linux, thêm bước xin trang thật; Windows không cho thì -1
    P("mov rcx, r14"); P("shr rcx, 16"); P("lea rdx, [rcx + rax]"); P(`cmp rdx, ${m.cap}`); P("ja .Lgf");
    P("push rcx"); P("push rdx"); P("mov rax, rdx"); P("shl rax, 16"); P("call __commit"); P("pop rdx"); P("pop rcx"); P("test rax, rax"); P("jz .Lgf");
    P("shl rdx, 16"); P("mov r14, rdx"); P("mov rax, rcx"); P("ret");
    Lb(".Lgf"); P("mov eax, 0xffffffff"); P("ret");
    Lb("__nomem"); P("lea rsi, [rip + __nomsg]"); P(`mov edx, ${NOMEM.length}`); P("mov edi, 2"); P("call __write"); P("mov edi, 97"); P("jmp __exit");
  }
  // Bộ nhớ khối và bảng. Số đầu vào là i32 đã nới không dấu nên cộng 64 bit không tràn. Kiểm hết biên trước rồi mới chép:
  // bẫy thì không ô nào bị ghi. Chép chồng lấn mà đích ở sau nguồn thì chép ngược (std, rồi cld trả lại như cũ).
  // __minit(rdi đích, rsi nguồn, rdx số byte, rcx gốc đoạn, r8 độ dài đoạn)
  Lb("__minit"); P("lea rax, [rsi + rdx]"); P("cmp rax, r8"); P("ja __trap_oob"); P("lea rax, [rdi + rdx]"); P("cmp rax, r14"); P("ja __trap_oob");
  P("add rdi, r15"); P("add rsi, rcx"); P("mov rcx, rdx"); P("rep movsb"); P("ret");
  // __mcopy(rdi đích, rsi nguồn, rdx số byte)
  Lb("__mcopy"); P("lea rax, [rsi + rdx]"); P("cmp rax, r14"); P("ja __trap_oob"); P("lea rax, [rdi + rdx]"); P("cmp rax, r14"); P("ja __trap_oob");
  P("add rdi, r15"); P("add rsi, r15"); P("mov rcx, rdx"); P("cmp rdi, rsi"); P("ja .Lmcb"); P("rep movsb"); P("ret");
  Lb(".Lmcb"); P("lea rsi, [rsi + rcx - 1]"); P("lea rdi, [rdi + rcx - 1]"); P("std"); P("rep movsb"); P("cld"); P("ret");
  // __mfill(rdi đích, esi giá trị, rdx số byte)
  Lb("__mfill"); P("lea rax, [rdi + rdx]"); P("cmp rax, r14"); P("ja __trap_oob"); P("add rdi, r15"); P("mov eax, esi"); P("mov rcx, rdx"); P("rep stosb"); P("ret");
  // __tinit(rdi đích, rsi nguồn, rdx số ô, rcx gốc đoạn, r8 độ dài đoạn, r9 gốc bảng, r10 cỡ bảng)
  Lb("__tinit"); P("lea rax, [rsi + rdx]"); P("cmp rax, r8"); P("ja __trap_table"); P("lea rax, [rdi + rdx]"); P("cmp rax, r10"); P("ja __trap_table");
  P("lea rdi, [r9 + rdi*8]"); P("lea rsi, [rcx + rsi*8]"); P("mov rcx, rdx"); P("rep movsq"); P("ret");
  // __tcopy(rdi đích, rsi nguồn, rdx số ô, rcx bảng đích, r8 cỡ đích, r9 bảng nguồn, r10 cỡ nguồn)
  Lb("__tcopy"); P("lea rax, [rsi + rdx]"); P("cmp rax, r10"); P("ja __trap_table"); P("lea rax, [rdi + rdx]"); P("cmp rax, r8"); P("ja __trap_table");
  P("lea rdi, [rcx + rdi*8]"); P("lea rsi, [r9 + rsi*8]"); P("mov rcx, rdx"); P("cmp rdi, rsi"); P("ja .Ltcb"); P("rep movsq"); P("ret");
  Lb(".Ltcb"); P("lea rsi, [rsi + rcx*8 - 8]"); P("lea rdi, [rdi + rcx*8 - 8]"); P("std"); P("rep movsq"); P("cld"); P("ret");
  // __tfill(rdi đích, rsi giá trị, rdx số ô, rcx gốc bảng, r8 cỡ bảng)
  Lb("__tfill"); P("lea rax, [rdi + rdx]"); P("cmp rax, r8"); P("ja __trap_table"); P("lea rdi, [rcx + rdi*8]"); P("mov rax, rsi"); P("mov rcx, rdx"); P("rep stosq"); P("ret");
  W.emitWasi(m, out);
  // ô rộng: hàm nhập WASI vẫn đọc tham số 8 byte liền nhau, nên đi qua cầu fw: dồn ô 16 byte về 8 byte, gọi, rồi giãn
  // kết quả ra ô 16 byte (8 byte cao bằng 0). Dồn từ thấp lên, giãn từ cao xuống thì không đè ô chưa đọc.
  if (m.wide) m.imports.forEach((im, i) => {
    const t = m.types[m.funcTypes[i]];
    out.push("", `fw${i}:`); P("push rdi");
    for (let k = 1; k < t.params.length; k++) { P(`mov rax, qword ptr [rdi + ${16 * k}]`); P(`mov qword ptr [rdi + ${8 * k}], rax`); }
    P(`call f${i}`); P("pop rdi");
    for (let j = t.results.length - 1; j >= 0; j--) { if (j) { P(`mov rax, qword ptr [rdi + ${8 * j}]`); P(`mov qword ptr [rdi + ${16 * j}], rax`); } P(`mov qword ptr [rdi + ${16 * j + 8}], 0`); }
    P("ret");
  });
  for (const [k, n] of Object.entries(TRAPS)) { Lb(`__trap_${k}`); P(`mov edi, ${n}`); P("jmp __trap"); }
  // bẫy: trả ngăn xếp về chỗ ban đầu (khung vừa vượt có thể nằm ngoài vùng ngăn xếp), in câu báo, thoát 100 + loại
  Lb("__trap"); P("mov rsp, qword ptr [rip + __sp0]"); P("cld"); P("mov ebx, edi");
  P("lea rsi, [rip + __tmsg]"); P("mov eax, ebx"); P("shl eax, 6"); P("add rsi, rax");
  P("lea rax, [rip + __tlen]"); P("mov rdx, qword ptr [rax + rbx*8]"); P("mov edi, 2"); P("call __write");
  P("lea edi, [rbx + 100]"); P("jmp __exit");
  out.push("", "    .data", "    .p2align 4", "__ftab:");
  m.funcTypes.forEach((t, i) => { P(`.quad ${m.wide && i < m.nimp ? "fw" : "f"}${i}`); P(`.long ${m.types[t].params.length}, ${m.types[t].results.length}`); });
  out.push("    .p2align 2", "__fsig:");
  m.funcTypes.forEach(t => P(`.long ${m.canon[t]}`));
  if (!m.funcTypes.length) P(".long 0");
  out.push("    .p2align 3");
  const msgs = Array.from({ length: 10 }, (_, i) => "wasm trap: " + (TRAP_MSG[i] || "") + "\n");
  out.push("__tlen:"); msgs.forEach(s => P(`.quad ${s.length}`));
  out.push("__tmsg:"); msgs.forEach(s => { P(`.ascii "${s.slice(0, -1)}\\n"`); P(`.zero ${64 - s.length}`); });
  if (win) out.push("__nomsg:", `    .ascii "${NOMEM.slice(0, -1)}\\n"`);
  W.wasiData(m, out);
  for (const [nm, [lo, hi]] of m.vk) { out.push("    .p2align 4", `__vk_${nm}:`); P(`.quad ${lo}, ${hi}`); }
  out.push("    .p2align 4", "__globals:");
  const M64 = (1n << 64n) - 1n;
  m.globals.forEach(g => P(m.wide ? `.quad ${BigInt(g.init.v) & M64}, ${g.type === V128 ? (BigInt(g.init.v) >> 64n) & M64 : 0}` : `.quad ${g.init.v}`));
  if (!m.globals.length) P(".quad 0");
  m.tables.forEach((t, i) => { out.push(`__tsz${i}:`); P(`.quad ${t.min}`); });
  m.data.forEach((dd, i) => { out.push(`__dlen${i}:`); P(`.quad ${dd.bytes.length}`); });
  m.elems.forEach((e, j) => {
    out.push(`__elen${j}:`); P(`.quad ${e.mode === "declarative" ? 0 : e.items.length}`);
    out.push(`__elem${j}:`); e.items.forEach(v => P(`.quad ${v}`));
  });
  m.data.forEach((dd, i) => { out.push(`__data${i}:`); if (dd.bytes.length) P(`.byte ${[...dd.bytes].join(", ")}`); });
  out.push("", "    .bss", "    .p2align 4", "__sp0:", "    .zero 8", "__hdr:", "    .zero 8", "__args:", `    .zero ${(m.wide ? 16 : 8) * (maxArgs + 1)}`);
  if (win) out.push("__h0:", "    .zero 8", "__h1:", "    .zero 8", "__h2:", "    .zero 8");
  W.wasiBss(m, out);
  m.tables.forEach((t, i) => out.push("    .p2align 3", `__tab${i}:`, `    .zero ${8 * Math.max(t.cap, 1)}`));
  // Linux: bộ nhớ tuyến tính nằm sẵn trong .bss (nhân chỉ cấp trang thật khi chạm tới). Windows: xin bằng VirtualAlloc lúc chạy.
  out.push("    .p2align 12", "__mem:", `    .zero ${win || !m.cap ? 16 : capBytes}`);
}
const NOMEM = "wasm: không xin được bộ nhớ\n";

// Ghép hợp ngữ ra tệp chạy được bằng LLVM (clang + ld.lld cho Linux; clang + llvm-dlltool + lld-link cho Windows).
// Trả đường dẫn tệp. dir: thư mục tạm của bên gọi.
const K32 = ["GetStdHandle", "ReadFile", "WriteFile", "ExitProcess", "VirtualAlloc", ...W.K32_WASI];
function link(asm, os, dir, dest) {
  const cp = require("child_process"), fs = require("fs"), path = require("path");
  const s = path.join(dir, "p.s"); fs.writeFileSync(s, asm);
  if (os === "windows") {
    const o = path.join(dir, "p.obj"), libs = [];
    for (const [dll, names] of [["kernel32", K32], ["bcrypt", W.BCRYPT]]) {     // chỉ hàm nào mã dùng tới mới vào bảng nhập
      const def = path.join(dir, dll + ".def"), lib = path.join(dir, dll + ".lib");
      fs.writeFileSync(def, `LIBRARY ${dll}.dll\nEXPORTS\n` + names.join("\n") + "\n");
      cp.execFileSync("llvm-dlltool", ["-m", "i386:x86-64", "-d", def, "-l", lib]); libs.push(lib);
    }
    cp.execFileSync("clang", ["--target=x86_64-pc-windows-msvc", "-c", s, "-o", o]);
    const exe = dest || path.join(dir, "p.exe");
    // ngăn xếp: xin sẵn 8 MiB (không có trang canh giữa chừng nên khung lớn không cần dò trang); bộ dịch tự bẫy sau 1 MiB
    cp.execFileSync("lld-link", ["/nologo", "/subsystem:console", "/entry:_start", "/nodefaultlib", "/stack:0x800000,0x800000", o, ...libs, "/out:" + exe]);
    return exe;
  }
  const o = path.join(dir, "p.o"), elf = dest || path.join(dir, "p");
  cp.execFileSync("clang", ["--target=x86_64-linux-gnu", "-c", s, "-o", o]);
  cp.execFileSync("ld.lld", ["-static", "-e", "_start", o, "-o", elf]);
  return elf;
}
function reg32(r) { return { rax: "eax", rcx: "ecx", rdx: "edx", rdi: "edi", rsi: "esi", r8: "r8d", r9: "r9d", r10: "r10d", r11: "r11d", rbx: "ebx", r12: "r12d", r13: "r13d", r14: "r14d", r15: "r15d" }[r]; }

module.exports = { compile, link, X64Error, LENH_DUOC_DUNG, TRAPS, TRAP_MSG, K32 };
