// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Ghép: tệp .lenh (chỉ có số @) -> nhị phân .wasm.
// Quy ước đầy đủ: docs/CU-PHAP.md. Tóm tắt:
//   @N          = đúng một byte lệnh N của WebAssembly (thập phân), toán hạng viết sau cách nhau dấu cách
//   @252:k, @253:k = lệnh có tiền tố: byte 252 (0xFC) hoặc 253 (0xFD, SIMD) rồi số k (LEB128)
//   @N.a.b      = @N a b (viết dính, như @4.127 của repo cũ)
//   @0:k ...    = chỉ thị khai báo (không phải lệnh máy): hàm, biến, bộ nhớ, dữ liệu...
//   @0:9:f, @0:11:f = đoạn phần tử / dữ liệu dạng f (đúng số cờ trong tệp nhị phân)
//   #           = chú thích tới hết dòng
//   kiểu        = số của WebAssembly: 127 i32, 126 i64, 125 f32, 124 f64, 123 v128, 112 funcref, 111 externref; khối rỗng 64
(function (root) {
  "use strict";
  const BM = typeof require === "function" ? require("./bang-ma.js") : root.AtxBangMa;
  const LEB = typeof require === "function" ? require("./leb.js") : root.AtxLeb;
  const WASI = typeof require === "function" ? require("./wasi.js") : root.AtxWasi;   // có thể vắng trong trang cũ: khi đó bỏ bước kiểm WASI
  const { uleb, sleb } = LEB;

  const VALTYPES = new Set([127, 126, 125, 124, 123, 112, 111]);
  const REFTYPES = new Set([112, 111]);
  const BLOCKTYPES = new Set([64, 127, 126, 125, 124, 123, 112, 111]);
  const TYPE_NAME = { 127: "i32", 126: "i64", 125: "f32", 124: "f64", 123: "v128", 112: "funcref", 111: "externref" };
  const CONST_OP = { 127: 0x41, 126: 0x42, 125: 0x43, 124: 0x44 };
  const DIRECTIVES = { 1: "hàm", 2: "biến cục bộ", 3: "nhập hàm", 4: "bảng", 5: "bộ nhớ", 6: "biến toàn cục",
                       7: "xuất", 8: "hàm khởi động", 9: "phần tử bảng", 11: "dữ liệu", 12: "đếm dữ liệu" };
  const ELEM_FORMS = 8, DATA_FORMS = 3;

  class LenhError extends Error {
    constructor(line, msg) { super(line ? `Dòng ${line}: ${msg}` : msg); this.line = line; this.name = "LenhError"; }
  }

  const utf8 = s => Array.from(new TextEncoder().encode(s));

  // ---- Tách dòng thành từ ----
  function tokenize(text, line) {
    const out = [];
    let i = 0;
    while (i < text.length) {
      const c = text[i];
      if (c === "#") break;
      if (/\s/.test(c)) { i++; continue; }
      if (c === '"') {
        let s = ""; i++;
        for (;;) {
          if (i >= text.length) throw new LenhError(line, "chuỗi chưa đóng dấu \"");
          const d = text[i++];
          if (d === '"') break;
          if (d === "\\") {
            const e = text[i++];
            if (e === "n") s += "\n"; else if (e === "t") s += "\t"; else if (e === "0") s += "\0";
            else if (e === "\\" || e === '"') s += e;
            else if (e === "x") { const h = text.slice(i, i + 2); if (!/^[0-9a-fA-F]{2}$/.test(h)) throw new LenhError(line, "\\x cần 2 chữ số hex"); s += String.fromCharCode(parseInt(h, 16)); i += 2; }
            else throw new LenhError(line, "kí tự thoát không hợp lệ: \\" + e);
          } else s += d;
        }
        out.push({ s, str: true });
      } else {
        let j = i; while (j < text.length && !/\s/.test(text[j]) && text[j] !== "#") j++;
        out.push({ s: text.slice(i, j).normalize("NFC"), str: false });
        i = j;
      }
    }
    return out;
  }

  // ---- Đọc số ----
  function bigInt(tok, line, what) {
    if (!tok || tok.str) throw new LenhError(line, `thiếu ${what}`);
    const s = tok.s;
    if (/^[+-]?\d+$/.test(s)) return BigInt(s);
    if (/^[+-]?0x[0-9a-fA-F]+$/.test(s)) { const neg = s[0] === "-"; const v = BigInt(s.replace(/^[+-]/, "")); return neg ? -v : v; }
    throw new LenhError(line, `${what} phải là số nguyên, gặp "${s}"`);
  }
  function uint(tok, line, what, max) {
    const v = bigInt(tok, line, what);
    if (v < 0n || v > BigInt(max === undefined ? 0xFFFFFFFF : max)) throw new LenhError(line, `${what} ngoài khoảng cho phép: ${tok.s}`);
    return Number(v);
  }
  // 16 byte của v128.const, hay 16 chỉ số của i8x16.shuffle: mỗi số một byte, theo thứ tự trong bộ nhớ (byte thấp trước)
  function bytes16(toks, line, what, lo, hi) {
    if (toks.length !== 16) throw new LenhError(line, `${what} cần đúng 16 số, gặp ${toks.length}`);
    return toks.map(t => {
      const v = bigInt(t, line, what);
      if (v < BigInt(lo) || v > BigInt(hi)) throw new LenhError(line, `${what}: ${t.s} ngoài khoảng ${lo}..${hi}`);
      return Number(v) & 0xFF;
    });
  }
  function isNumTok(tok) { return tok && !tok.str && /^[+-]?(\d|0x)/.test(tok.s); }

  // Số thập phân -> số mà setFloat32 làm tròn ra đúng f32 gần nhất. Number() đã làm tròn một lần sang f64; nếu lần đó có
  // phần dư thì để bit cuối của f64 lẻ (round to odd), nhờ vậy lần làm tròn thứ hai không rơi nhầm vào điểm giữa hai f32.
  // Decimal -> a value that setFloat32 rounds to the nearest f32. Number() already rounded once; when that was inexact,
  // force the last f64 bit odd (round to odd), so the second rounding cannot land on a false tie.
  function decimalForF32(s) {
    const n = Number(s);
    if (n === 0 || !Number.isFinite(n)) return n;
    const dv = new DataView(new ArrayBuffer(8));
    dv.setFloat64(0, Math.abs(n));
    const b = dv.getBigUint64(0), e = b >> 52n;           // |n| = m · 2^q
    const m = BigInt.asUintN(52, b) | (e ? 1n << 52n : 0n), q = (e || 1n) - 1075n;
    const [, int, frac = "", exp = "0"] = s.match(/^[+-]?(\d*)\.?(\d*)(?:[eE](.+))?$/);
    const p = BigInt(exp) - BigInt(frac.length);          // |s| = d · 10^p
    const pow = (x, k) => k > 0n ? x ** k : 1n;
    const rest = BigInt(int + frac) * pow(10n, p) * pow(2n, -q) - m * pow(2n, q) * pow(10n, -p);
    if (rest && !(b & 1n)) dv.setBigUint64(0, rest > 0n ? b + 1n : b - 1n);
    return Math.sign(n) * dv.getFloat64(0);
  }

  function floatBytes(tok, line, bits) {
    if (!tok || tok.str) throw new LenhError(line, "thiếu hằng số thực");
    const s = tok.s;
    const buf = new DataView(new ArrayBuffer(bits / 8));
    if (/^0x[0-9a-fA-F]+$/.test(s)) {                    // mẫu bit thô (để viết đúng NaN, vô cực)
      const v = BigInt(s);
      if (v >= 1n << BigInt(bits)) throw new LenhError(line, `mẫu bit quá ${bits} bit: ${s}`);
      if (bits === 32) buf.setUint32(0, Number(v), true); else buf.setBigUint64(0, v, true);
    } else if (/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(s)) {
      if (bits === 32) buf.setFloat32(0, decimalForF32(s), true); else buf.setFloat64(0, Number(s), true);
    } else throw new LenhError(line, `hằng số thực không hợp lệ: "${s}" (viết số thập phân, hoặc 0x + mẫu bit)`);
    return Array.from(new Uint8Array(buf.buffer));
  }

  function valtype(tok, line) {
    const v = uint(tok, line, "kiểu", 255);
    if (!VALTYPES.has(v)) throw new LenhError(line, `kiểu ${v} không có (dùng 127 i32, 126 i64, 125 f32, 124 f64, 123 v128, 112 funcref, 111 externref)`);
    return v;
  }
  function reftype(tok, line) {
    const v = uint(tok, line, "kiểu tham chiếu", 255);
    if (!REFTYPES.has(v)) throw new LenhError(line, `kiểu tham chiếu ${v} không có (112 funcref, 111 externref)`);
    return v;
  }

  // Chữ ký: "<tham số...> : <kết quả...>". Dạng cũ: đúng một số < 64, không có ":" = n tham số i32, trả 1 i32.
  function parseSig(toks, line, legacyAllowed) {
    if (legacyAllowed && toks.length === 1 && isNumTok(toks[0]) && Number(bigInt(toks[0], line, "số tham số")) < 64) {
      const n = uint(toks[0], line, "số tham số", 63);
      return { params: Array(n).fill(127), results: [127], legacy: true };
    }
    const colon = toks.findIndex(t => !t.str && t.s === ":");
    const p = colon < 0 ? toks : toks.slice(0, colon);
    const r = colon < 0 ? [] : toks.slice(colon + 1);
    if (r.some(t => !t.str && t.s === ":")) throw new LenhError(line, "chữ ký chỉ có một dấu \":\"");
    return { params: p.map(t => valtype(t, line)), results: r.map(t => valtype(t, line)) };
  }

  // Nhập từ "wasi_snapshot_preview1": tên trường và chữ ký phải đúng bảng trích từ đặc tả WASI preview1 (src/wasi.js).
  // Máy ảo JS nhận hàm nhập sai chữ ký mà không báo; lỗi chỉ lộ ra lúc chạy, nên kiểm ở đây.
  function checkWasi(field, sig, line) {
    const f = WASI.FUNCS[field];
    const fmt = (p, r) => `${p.join(" ")} : ${r.join(" ")}`.trim();
    if (!f) throw new LenhError(line, `"${field}" không phải hàm WASI preview1 (xem docs/WASI.md)`);
    if (fmt(sig.params, sig.results) !== fmt(f[0], f[1]))
      throw new LenhError(line, `chữ ký của ${field} theo đặc tả WASI preview1 là "${fmt(f[0], f[1])}", gặp "${fmt(sig.params, sig.results)}"`);
  }
  function isName(tok) { return tok && !isNumTok(tok) && tok.s !== ":" && !tok.s.startsWith("@"); }

  function assemble(source) {
    const lines = source.replace(/^﻿/, "").split(/\r?\n/);
    const types = [], typeKey = new Map();
    const typeIndex = sig => {
      const k = sig.params.join(",") + "|" + sig.results.join(",");
      if (!typeKey.has(k)) { typeKey.set(k, types.length); types.push({ params: sig.params, results: sig.results }); }
      return typeKey.get(k);
    };
    const imports = [], funcs = [], globals = [], exports = [], elems = [], datas = [], tables = [];
    let memory = null, start = null, dataCount = false, needDataCount = false;
    const refFuncUses = [], declared = [];                // ref.func trong thân hàm phải trỏ tới hàm đã khai báo ngoài thân
    const segUses = [];                                   // chỉ số đoạn phần tử/dữ liệu dùng trong thân hàm (kiểm sau)
    const funcNames = new Map(), globalNames = new Map();
    let cur = null;                                       // hàm đang viết thân

    const addFuncName = (name, idx, line) => {
      if (funcNames.has(name) || globalNames.has(name)) throw new LenhError(line, `tên "${name}" đã dùng`);
      funcNames.set(name, idx);
    };
    // Biểu thức hằng: số (theo kiểu), hoặc một tham chiếu viết dính @208.kiểu (ref.null) / @210.hàm (ref.func)
    const constExpr = (type, tok, line) => {
      if (type === 123) {        // v128: viết dính @253:12.b0.b1…b15 (16 byte)
        const m = tok && !tok.str && tok.s.match(/^@253:12((?:\.[+-]?\w+){16})$/);
        if (!m) throw new LenhError(line, "giá trị đầu kiểu v128 viết dính 16 byte: @253:12.b0.b1….b15");
        return [0xFD, 0x0C, ...bytes16(m[1].slice(1).split(".").map(s => ({ s, str: false })), line, "hằng v128", -128, 255), 0x0B];
      }
      if (tok && !tok.str && tok.s.startsWith("@")) return refExpr(tok, line, type);
      if (REFTYPES.has(type)) throw new LenhError(line, `giá trị đầu kiểu ${TYPE_NAME[type]} viết @208.${type} (rỗng) hoặc @210.tên-hàm`);
      return [CONST_OP[type], ...constImm(type, tok, line), 0x0B];
    };
    function refExpr(tok, line, want) {
      const m = !tok.str && tok.s.match(/^@(208|210)\.(.+)$/);
      if (!m) throw new LenhError(line, `biểu thức tham chiếu viết @208.kiểu hoặc @210.hàm, gặp "${tok.s}"`);
      if (m[1] === "208") {
        const t = reftype({ s: m[2], str: false }, line);
        if (want !== undefined && want !== t) throw new LenhError(line, `cần tham chiếu ${TYPE_NAME[want]}, gặp @208.${t}`);
        return [0xD0, t, 0x0B];
      }
      if (want !== undefined && want !== 112) throw new LenhError(line, `@210 cho ra funcref, chỗ này cần ${TYPE_NAME[want]}`);
      const r = ref("fn", { s: m[2], str: false }, line);
      declared.push(r);
      return [0xD2, r, 0x0B];
    }
    function constImm(type, tok, line) {
      if (type === 127) { const v = bigInt(tok, line, "hằng số i32"); if (v < -(2n ** 31n) || v > 2n ** 32n - 1n) throw new LenhError(line, "hằng số i32 ngoài khoảng"); return sleb(BigInt.asIntN(32, v)); }
      if (type === 126) { const v = bigInt(tok, line, "hằng số i64"); if (v < -(2n ** 63n) || v > 2n ** 64n - 1n) throw new LenhError(line, "hằng số i64 ngoài khoảng"); return sleb(BigInt.asIntN(64, v)); }
      return floatBytes(tok, line, type === 125 ? 32 : 64);
    }
    const ref = (kind, tok, line) => {                    // tham chiếu hàm/biến: số hoặc tên (giải sau)
      if (!tok) throw new LenhError(line, kind === "fn" ? "thiếu chỉ số hoặc tên hàm" : "thiếu chỉ số hoặc tên biến toàn cục");
      if (isNumTok(tok)) return { idx: uint(tok, line, "chỉ số") };
      if (tok.str || !isName(tok)) throw new LenhError(line, `tên không hợp lệ: "${tok.s}"`);
      return { kind, name: tok.s, line };
    };

    function directive(k, form, args, line) {
      if (cur && k !== 2) throw new LenhError(line, `hàm "${cur.label}" chưa đóng (thiếu @11) trước @0:${k}`);
      if (form !== null && k !== 9 && k !== 11) throw new LenhError(line, `@0:${k} không có dạng phụ (chỉ @0:9:f và @0:11:f)`);
      switch (k) {
        case 1: {
          const nameTok = args[0];
          if (!isName(nameTok) || nameTok.str) throw new LenhError(line, "@0:1 cần tên hàm ngay sau (dùng - cho hàm không tên, -tên cho hàm không xuất)");
          const raw = nameTok.s;
          const exported = !raw.startsWith("-");
          const name = exported ? raw : raw.slice(1);
          const sig = parseSig(args.slice(1), line, true);
          const idx = imports.length + funcs.length;
          if (name) addFuncName(name, idx, line);
          cur = { label: name || "#" + idx, name, exported, typeIdx: typeIndex(sig), sig, locals: [], body: [], depth: 1, started: false, line };
          funcs.push(cur);
          return;
        }
        case 2: {
          if (!cur) throw new LenhError(line, "@0:2 phải nằm trong hàm, ngay sau @0:1");
          if (cur.started) throw new LenhError(line, "@0:2 phải đứng trước lệnh đầu tiên của thân hàm");
          if (args.length === 1 && isNumTok(args[0]) && Number(bigInt(args[0], line, "số biến")) < 64) {
            const n = uint(args[0], line, "số biến", 63);
            for (let i = 0; i < n; i++) cur.locals.push(127);
          } else args.forEach(t => cur.locals.push(valtype(t, line)));
          return;
        }
        case 3: {
          if (funcs.length) throw new LenhError(line, "@0:3 (nhập hàm) phải đứng trước mọi @0:1, vì hàm nhập chiếm các chỉ số đầu");
          const [n, mod, field] = args;
          if (!isName(n) || n.str) throw new LenhError(line, "@0:3 cần: tên mô-đun trường chữ-ký");
          if (!mod || !field) throw new LenhError(line, "@0:3 cần tên mô-đun và tên trường");
          const sig = parseSig(args.slice(3), line, false);
          if (WASI && mod.s === WASI.MODULE) checkWasi(field.s, sig, line);
          const idx = imports.length;
          addFuncName(n.s, idx, line);
          imports.push({ name: n.s, module: mod.s, field: field.s, typeIdx: typeIndex(sig), line });
          return;
        }
        case 4: case 5: {
          // @0:4 tối-thiểu [tối-đa|-] [kiểu-tham-chiếu]   @0:5 tối-thiểu [tối-đa]
          if (k === 5 && memory) throw new LenhError(line, "WebAssembly 2.0 chỉ cho một bộ nhớ");
          if (args.length > (k === 4 ? 3 : 2)) throw new LenhError(line, k === 4 ? "@0:4 chỉ nhận: tối-thiểu [tối-đa|-] [kiểu]" : "@0:5 chỉ nhận: tối-thiểu [tối-đa]");
          const noMax = !args[1] || (k === 4 && !args[1].str && args[1].s === "-");
          const lim = { min: uint(args[0], line, "số tối thiểu"), max: noMax ? null : uint(args[1], line, "số tối đa") };
          if (k === 5 && (lim.min > 65536 || (lim.max !== null && lim.max > 65536))) throw new LenhError(line, "bộ nhớ tối đa 65536 trang");
          if (lim.max !== null && lim.max < lim.min) throw new LenhError(line, "tối đa nhỏ hơn tối thiểu");
          if (k === 4) { lim.type = args[2] ? reftype(args[2], line) : 112; tables.push(lim); } else memory = lim;
          return;
        }
        case 6: {
          const t = valtype(args[0], line);
          const mut = uint(args[1], line, "cờ đổi được (0 hoặc 1)", 1);
          if (!args[2]) throw new LenhError(line, "@0:6 cần giá trị đầu");
          const init = constExpr(t, args[2], line);
          const name = args[3];
          if (args.length > 4) throw new LenhError(line, "@0:6 chỉ nhận: kiểu đổi-được giá-trị-đầu [tên]");
          if (name) {
            if (!isName(name) || name.str) throw new LenhError(line, `tên biến toàn cục không hợp lệ`);
            if (funcNames.has(name.s) || globalNames.has(name.s)) throw new LenhError(line, `tên "${name.s}" đã dùng`);
            globalNames.set(name.s, globals.length);
          }
          globals.push({ type: t, mut, init });
          return;
        }
        case 7: {
          if (args.length > 3) throw new LenhError(line, "@0:7 chỉ nhận: loại chỉ-số-hoặc-tên [tên-xuất]");
          const kind = uint(args[0], line, "loại xuất (0 hàm, 1 bảng, 2 bộ nhớ, 3 biến toàn cục)", 3);
          const r = kind === 0 ? ref("fn", args[1], line) : kind === 3 ? ref("glb", args[1], line) : { idx: uint(args[1], line, "chỉ số") };
          if (kind === 0) declared.push(r);
          let name = args[2] ? args[2].s : r.name;
          if (name === undefined) throw new LenhError(line, "@0:7 cần tên xuất");
          exports.push({ name, kind, ref: r, line });
          return;
        }
        case 8:
          if (args.length > 1) throw new LenhError(line, "@0:8 chỉ nhận: hàm");
          if (start) throw new LenhError(line, "chỉ có một hàm khởi động");
          start = ref("fn", args[0], line); return;
        case 9: {
          // Dạng f = số cờ của đoạn phần tử trong tệp nhị phân (0..7):
          //   bit 0: bị động/khai báo (không đặt vào bảng lúc nạp)   bit 1: ghi rõ bảng (khi chủ động) / khai báo (khi bị động)
          //   bit 2: phần tử là biểu thức (@210.hàm, @208.kiểu) thay vì chỉ số hàm
          const f = form === null ? 0 : form;
          if (f >= ELEM_FORMS) throw new LenhError(line, `@0:9:${f} không có (dạng 0 tới 7)`);
          const active = !(f & 1), explicit = !!(f & 2), exprs = !!(f & 4);
          let a = 0;
          const need = what => { if (!args[a]) throw new LenhError(line, `@0:9:${f} thiếu ${what}`); return args[a++]; };
          const seg = { flag: f };
          if (active && explicit) seg.table = uint(need("chỉ số bảng"), line, "chỉ số bảng");
          if (active) seg.offset = constExpr(127, need("độ lệch"), line);
          if (exprs && (!active || explicit)) seg.type = reftype(need("kiểu tham chiếu"), line);
          const rest = args.slice(a);
          if (exprs) seg.items = rest.map(t => refExpr(t, line, seg.type === undefined ? 112 : seg.type));
          else seg.items = rest.map(t => { const r = ref("fn", t, line); declared.push(r); return r; });
          elems.push(seg);
          return;
        }
        case 11: {
          // Dạng 0: chủ động, bộ nhớ 0, độ lệch.  Dạng 1: bị động (dùng với @252:8).  Dạng 2: chủ động, ghi rõ bộ nhớ.
          const f = form === null ? 0 : form;
          if (f >= DATA_FORMS) throw new LenhError(line, `@0:11:${f} không có (dạng 0 tới 2)`);
          let a = 0;
          const seg = { flag: f };
          if (f === 2) seg.mem = uint(args[a++], line, "chỉ số bộ nhớ");
          if (f !== 1) { if (!args[a]) throw new LenhError(line, `@0:11${form === null ? "" : ":" + f} thiếu độ lệch`); seg.offset = constExpr(127, args[a++], line); }
          seg.bytes = [];
          for (const t of args.slice(a)) {
            if (t.str) seg.bytes.push(...utf8(t.s));
            else seg.bytes.push(uint(t, line, "byte dữ liệu", 255));
          }
          datas.push(seg);
          return;
        }
        case 12:
          if (args.length) throw new LenhError(line, "@0:12 không nhận toán hạng");
          if (dataCount) throw new LenhError(line, "@0:12 chỉ viết một lần");
          dataCount = true; return;
        default: throw new LenhError(line, `không có chỉ thị @0:${k}`);
      }
    }

    // Tách toán hạng theo dấu ":" thành các nhóm
    const groups = args => { const g = [[]]; for (const t of args) { if (!t.str && t.s === ":") g.push([]); else g[g.length - 1].push(t); } return g; };

    function instruction(key, args, line, text) {
      const op = BM.BY_KEY.get(key);
      if (!op) throw new LenhError(line, `@${key} không phải mã lệnh WebAssembly 2.0 (xem docs/BANG-MA.md)`);
      const code = op.code, at = op.at.slice(1);
      if (!cur) throw new LenhError(line, `lệnh @${at} nằm ngoài hàm (thiếu @0:1)`);
      cur.started = true;
      const parts = op.sub === undefined ? [code] : [code, ...uleb(op.sub)];
      const want = n => { if (args.length > n) throw new LenhError(line, `@${at} (${op.ref}) nhận tối đa ${n} toán hạng, gặp ${args.length}`); };
      const idx = (tok, what) => { if (!tok) throw new LenhError(line, `@${at} (${op.ref}) thiếu ${what}`); return uleb(uint(tok, line, what)); };
      switch (op.imm) {
        case null: want(0); break;
        case "bt": {
          // Một số: kiểu khối một byte (64 rỗng, hoặc một kiểu kết quả). Có dấu ":": chữ ký nhiều giá trị -> chỉ số kiểu (s33).
          if (args.some(t => !t.str && t.s === ":")) { parts.push(...sleb(typeIndex(parseSig(args, line, false)))); break; }
          want(1);
          const bt = args[0] ? uint(args[0], line, "kiểu khối", 255) : 64;
          if (!BLOCKTYPES.has(bt)) throw new LenhError(line, `kiểu khối ${bt} không có (64 rỗng, 127/126/125/124/112/111, hoặc chữ ký có dấu ":")`);
          parts.push(bt); break;
        }
        case "lbl": want(1); parts.push(...uleb(uint(args[0], line, "chỉ số nhãn"))); break;
        case "brt": {
          if (!args.length) throw new LenhError(line, "@14 cần ít nhất nhãn mặc định");
          const ls = args.map(t => uint(t, line, "chỉ số nhãn"));
          parts.push(...uleb(ls.length - 1)); ls.forEach(l => parts.push(...uleb(l))); break;
        }
        case "fn": { want(1); const r = ref("fn", args[0], line); if (code === 0xD2) refFuncUses.push(r); parts.push(r); break; }
        case "ci": {
          // tham-số… : kết-quả… [: bảng]   (không ghi bảng = bảng 0, ra đúng byte 0x00 như MVP)
          const g = groups(args);
          if (g.length > 3) throw new LenhError(line, "@17 viết: tham-số… : kết-quả… [: bảng]");
          const sigToks = g.length === 3 ? args.slice(0, args.lastIndexOf(args.filter(t => !t.str && t.s === ":")[1])) : args;
          if (g.length === 3 && g[2].length !== 1) throw new LenhError(line, "@17: sau dấu \":\" thứ hai là đúng một chỉ số bảng");
          parts.push(...uleb(typeIndex(parseSig(sigToks, line, false))), ...(g.length === 3 ? idx(g[2][0], "chỉ số bảng") : [0x00]));
          break;
        }
        case "loc": want(1); parts.push(...uleb(uint(args[0], line, "chỉ số biến"))); break;
        case "glb": want(1); parts.push(ref("glb", args[0], line)); break;
        case "mem": {
          want(2);
          const align = args[0] ? uint(args[0], line, "căn lề") : op.align;
          if (align > op.align) throw new LenhError(line, `căn lề ${align} vượt mức tự nhiên ${op.align} của @${at}`);
          parts.push(...uleb(align), ...uleb(args[1] ? uint(args[1], line, "độ lệch") : 0)); break;
        }
        case "ml": {
          // [căn-lề [độ-lệch]] làn — số cuối luôn là chỉ số làn
          if (!args.length || args.length > 3) throw new LenhError(line, `@${at} (${op.ref}) viết: [căn-lề [độ-lệch]] làn`);
          const lane = uint(args[args.length - 1], line, "chỉ số làn", 255);
          if (lane >= op.lanes) throw new LenhError(line, `@${at} (${op.ref}) chỉ có làn 0..${op.lanes - 1}, gặp ${lane}`);
          const align = args.length > 1 ? uint(args[0], line, "căn lề") : op.align;
          if (align > op.align) throw new LenhError(line, `căn lề ${align} vượt mức tự nhiên ${op.align} của @${at}`);
          parts.push(...uleb(align), ...uleb(args.length > 2 ? uint(args[1], line, "độ lệch") : 0), lane); break;
        }
        case "ln": {
          want(1);
          const lane = uint(args[0], line, "chỉ số làn", 255);
          if (lane >= op.lanes) throw new LenhError(line, `@${at} (${op.ref}) chỉ có làn 0..${op.lanes - 1}, gặp ${lane}`);
          parts.push(lane); break;
        }
        case "v16": parts.push(...bytes16(args, line, `@${at} (v128.const)`, -128, 255)); break;
        case "shf": parts.push(...bytes16(args, line, `@${at} (i8x16.shuffle) chỉ số làn`, 0, 31)); break;
        case "z": want(0); parts.push(0x00); break;
        case "zz": want(0); parts.push(0x00, 0x00); break;
        case "rt": want(1); if (!args[0]) throw new LenhError(line, `@${at} (ref.null) cần kiểu: 112 funcref, 111 externref`); parts.push(reftype(args[0], line)); break;
        case "vt": parts.push(...uleb(args.length), ...args.map(t => valtype(t, line))); break;
        case "tbl": want(1); parts.push(...idx(args[0], "chỉ số bảng")); break;
        case "tt": want(2); parts.push(...idx(args[0], "chỉ số bảng đích"), ...idx(args[1], "chỉ số bảng nguồn")); break;
        case "dat": case "dz": {
          want(1); const d = uint(args[0], line, "chỉ số dữ liệu"); segUses.push({ kind: "dat", i: d, line });
          parts.push(...uleb(d)); if (op.imm === "dz") parts.push(0x00); needDataCount = true; break;
        }
        case "elm": case "et": {
          want(op.imm === "et" ? 2 : 1); const e = uint(args[0], line, "chỉ số phần tử"); segUses.push({ kind: "elm", i: e, line });
          parts.push(...uleb(e)); if (op.imm === "et") parts.push(...idx(args[1], "chỉ số bảng")); break;
        }
        case "i32": case "i64": case "f32": case "f64": {
          want(1);
          if (!args[0]) throw new LenhError(line, `@${code} (${op.ref}) cần một hằng số`);
          parts.push(...constImm(BM.TYPE_CODE[op.imm], args[0], line)); break;
        }
        default: throw new Error("Thiếu cách mã hóa toán hạng " + op.imm);
      }
      if (code === 0x02 || code === 0x03 || code === 0x04) cur.depth++;
      cur.body.push({ line, text, parts });
      if (code === 0x0B && --cur.depth === 0) cur = null;
    }

    lines.forEach((text, i) => {
      const line = i + 1;
      const toks = tokenize(text, line);
      let k = 0;
      while (k < toks.length) {
        const t = toks[k];
        let m;
        if (!t.str && (m = t.s.match(/^@(\d+):(\d+)(?::(\d+))?$/)) && m[1] === "0") {   // chỉ thị @0:k hoặc @0:k:f
          if (k !== 0) throw new LenhError(line, "chỉ thị @0:k phải đứng đầu dòng");
          directive(+m[2], m[3] === undefined ? null : +m[3], toks.slice(1), line); return;
        }
        if (t.str || !(m = t.s.match(/^@(\d+)(?::(\d+))?((?:\.[+-]?\w+)*)$/))) throw new LenhError(line, `mong đợi lệnh @N, gặp "${t.s}"`);
        const n = Number(m[1]);
        if (m[2] !== undefined && n === 0) throw new LenhError(line, `chỉ thị không viết dính: dùng "@0:${m[2]}${m[3].replace(/\./g, " ")}" (dạng đoạn thì "@0:${m[2]}:f")`);
        if (m[2] !== undefined && (n === 1 || n === 2)) throw new LenhError(line, `@${n}:${m[2]} thuộc tầng trên, tầng thấp chỉ có chỉ thị @0:k`);
        if (m[2] !== undefined && !BM.PREFIXES.has(n)) throw new LenhError(line, `@${n} không phải byte tiền tố, không viết được @${n}:${m[2]} (tiền tố hiện có: @252, @253)`);
        if (m[2] === undefined && BM.PREFIXES.has(n)) throw new LenhError(line, `@${n} là byte tiền tố, phải viết kèm số lệnh: @${n}:k`);
        // gom toán hạng tới lệnh @ kế tiếp (cho phép nhiều lệnh trên một dòng)
        let j = k + 1;
        while (j < toks.length && (toks[j].str || !toks[j].s.startsWith("@"))) j++;
        const inline = m[3] ? m[3].slice(1).split(".").map(s => ({ s, str: false })) : [];
        instruction(m[2] === undefined ? String(n) : `${n}:${Number(m[2])}`, inline.concat(toks.slice(k + 1, j)), line, text.trim());
        k = j;
      }
    });
    if (cur) throw new LenhError(cur.line, `hàm "${cur.label}" chưa đóng: thiếu ${cur.depth} lệnh @11`);

    // ---- Giải tên ----
    const resolve = r => {
      if (r.idx !== undefined) return r.idx;
      const map = r.kind === "fn" ? funcNames : globalNames;
      if (!map.has(r.name)) throw new LenhError(r.line, `không có ${r.kind === "fn" ? "hàm" : "biến toàn cục"} tên "${r.name}"`);
      return map.get(r.name);
    };

    // ---- ref.func trong thân hàm: hàm phải được khai báo ngoài thân (đoạn phần tử, xuất, giá trị đầu biến toàn cục) ----
    const autoExported = new Set();
    funcs.forEach((f, i) => { if (f.exported && f.name) autoExported.add(imports.length + i); });
    const declaredSet = new Set([...autoExported, ...declared.map(resolve)]);
    for (const r of refFuncUses) {
      const i = resolve(r);
      if (!declaredSet.has(i)) throw new LenhError(r.line, `@210 trỏ tới hàm ${r.name ? `"${r.name}"` : i} chưa được khai báo ngoài thân hàm: thêm "@0:9:3 ${r.name || i}" (hoặc xuất hàm đó)`);
    }
    for (const u of segUses) {
      const n = u.kind === "dat" ? datas.length : elems.length;
      if (u.i >= n) throw new LenhError(u.line, `không có đoạn ${u.kind === "dat" ? "dữ liệu" : "phần tử"} số ${u.i} (có ${n} đoạn)`);
    }

    // ---- Xuất: hàm có tên tự xuất (như repo cũ), rồi tới @0:7 ----
    const exportList = [];
    funcs.forEach((f, i) => { if (f.exported && f.name) exportList.push({ name: f.name, kind: 0, idx: imports.length + i }); });
    exports.forEach(e => exportList.push({ name: e.name, kind: e.kind, idx: resolve(e.ref), line: e.line }));
    const seen = new Set();
    exportList.forEach(e => { if (seen.has(e.name)) throw new LenhError(e.line, `tên xuất "${e.name}" bị trùng`); seen.add(e.name); });
    // Máy chủ WASI đọc ghi chuỗi, iovec… qua bộ nhớ xuất tên "memory"; Node và Bun từ chối chạy nếu thiếu (đã thử), nên báo ngay lúc ghép.
    const wi = WASI && imports.find(im => im.module === WASI.MODULE);
    if (wi && !exportList.some(e => e.name === "memory" && e.kind === 2))
      throw new LenhError(wi.line, `mô-đun nhập WASI phải xuất bộ nhớ tên "memory": thêm @0:5 1 và @0:7 2 0 memory`);

    // ---- Mã hóa ----
    const vec = items => [...uleb(items.length), ...items.flat()];
    const nameBytes = s => { const b = utf8(s); return [...uleb(b.length), ...b]; };
    const limits = l => l.max === null ? [0x00, ...uleb(l.min)] : [0x01, ...uleb(l.min), ...uleb(l.max)];
    const sections = [];
    // từng byte một: push(...content) tràn ngăn xếp khi phần dài hơn khoảng 120 KB / byte by byte: spreading a section over about 120 KB overflows the stack
    const section = (id, content) => { if (content) { sections.push(id, ...uleb(content.length)); for (const b of content) sections.push(b); } };

    section(1, types.length && vec(types.map(t => [0x60, ...vec(t.params), ...vec(t.results)])));
    section(2, imports.length && vec(imports.map(im => [...nameBytes(im.module), ...nameBytes(im.field), 0x00, ...uleb(im.typeIdx)])));
    section(3, funcs.length && vec(funcs.map(f => uleb(f.typeIdx))));
    section(4, tables.length && vec(tables.map(t => [t.type, ...limits(t)])));
    section(5, memory && vec([limits(memory)]));
    const flat = a => a.flatMap(p => typeof p === "number" ? [p] : uleb(resolve(p)));
    section(6, globals.length && vec(globals.map(g => [g.type, g.mut, ...flat(g.init)])));
    section(7, exportList.length && vec(exportList.map(e => [...nameBytes(e.name), e.kind, ...uleb(e.idx)])));
    section(8, start && uleb(resolve(start)));
    section(9, elems.length && vec(elems.map(e => {
      const out = [...uleb(e.flag)];
      if (e.table !== undefined) out.push(...uleb(e.table));
      if (e.offset) out.push(...e.offset);
      if (e.flag & 4) { if (e.type !== undefined) out.push(e.type); out.push(...vec(e.items.map(flat))); }
      else { if (e.flag & 3) out.push(0x00); out.push(...vec(e.items.map(r => uleb(resolve(r))))); }   // 0x00 = loại phần tử funcref
      return out;
    })));
    section(12, (dataCount || needDataCount) && uleb(datas.length));

    const listing = [];
    const codeBodies = funcs.map((f, fi) => {
      const groups = [];
      for (const t of f.locals) { const g = groups[groups.length - 1]; if (g && g[1] === t) g[0]++; else groups.push([1, t]); }
      const body = [...vec(groups.map(([n, t]) => [...uleb(n), t]))];
      for (const ins of f.body) {
        const bytes = ins.parts.flatMap(p => typeof p === "number" ? [p] : uleb(resolve(p)));
        listing.push({ func: imports.length + fi, line: ins.line, text: ins.text, bytes });
        body.push(...bytes);
      }
      return [...uleb(body.length), ...body];
    });
    section(10, funcs.length && vec(codeBodies));
    section(11, datas.length && vec(datas.map(d => [...uleb(d.flag), ...(d.mem !== undefined ? uleb(d.mem) : []), ...(d.offset || []), ...vec(d.bytes)])));

    const bytes = new Uint8Array([0x00, 0x61, 0x73, 0x6D, 0x01, 0x00, 0x00, 0x00, ...sections]);
    return {
      bytes, listing,
      exports: exportList.map(e => ({ name: e.name, kind: e.kind, index: e.idx })),
      functions: funcs.map((f, i) => ({ index: imports.length + i, name: f.name, params: f.sig.params.map(t => TYPE_NAME[t]), results: f.sig.results.map(t => TYPE_NAME[t]) })),
      imports: imports.map(im => ({ name: im.name, module: im.module, field: im.field, params: types[im.typeIdx].params.map(t => TYPE_NAME[t]), results: types[im.typeIdx].results.map(t => TYPE_NAME[t]) })),
    };
  }

  const api = { assemble, tokenize, LenhError, DIRECTIVES };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.AtxGhep = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
