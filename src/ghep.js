// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Ghép: tệp .lenh (chỉ có số @) -> nhị phân .wasm.
// Quy ước đầy đủ: docs/CU-PHAP.md. Tóm tắt:
//   @N          = đúng một byte lệnh N của WebAssembly (thập phân), toán hạng viết sau cách nhau dấu cách
//   @N.a.b      = @N a b (viết dính, như @4.127 của repo cũ)
//   @0:k ...    = chỉ thị khai báo (không phải lệnh máy): hàm, biến, bộ nhớ, dữ liệu...
//   #           = chú thích tới hết dòng
//   kiểu        = số của WebAssembly: 127 i32, 126 i64, 125 f32, 124 f64; khối rỗng 64
(function (root) {
  "use strict";
  const BM = typeof require === "function" ? require("./bang-ma.js") : root.AtxBangMa;
  const LEB = typeof require === "function" ? require("./leb.js") : root.AtxLeb;
  const { uleb, sleb } = LEB;

  const VALTYPES = new Set([127, 126, 125, 124]);
  const BLOCKTYPES = new Set([64, 127, 126, 125, 124]);
  const TYPE_NAME = { 127: "i32", 126: "i64", 125: "f32", 124: "f64" };
  const CONST_OP = { 127: 0x41, 126: 0x42, 125: 0x43, 124: 0x44 };
  const DIRECTIVES = { 1: "hàm", 2: "biến cục bộ", 3: "nhập hàm", 4: "bảng", 5: "bộ nhớ", 6: "biến toàn cục",
                       7: "xuất", 8: "hàm khởi động", 9: "phần tử bảng", 11: "dữ liệu" };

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
  function isNumTok(tok) { return tok && !tok.str && /^[+-]?(\d|0x)/.test(tok.s); }

  function floatBytes(tok, line, bits) {
    if (!tok || tok.str) throw new LenhError(line, "thiếu hằng số thực");
    const s = tok.s;
    const buf = new DataView(new ArrayBuffer(bits / 8));
    if (/^0x[0-9a-fA-F]+$/.test(s)) {                    // mẫu bit thô (để viết đúng NaN, vô cực)
      const v = BigInt(s);
      if (v >= 1n << BigInt(bits)) throw new LenhError(line, `mẫu bit quá ${bits} bit: ${s}`);
      if (bits === 32) buf.setUint32(0, Number(v), true); else buf.setBigUint64(0, v, true);
    } else if (/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(s)) {
      const n = Number(s);
      if (bits === 32) buf.setFloat32(0, n, true); else buf.setFloat64(0, n, true);
    } else throw new LenhError(line, `hằng số thực không hợp lệ: "${s}" (viết số thập phân, hoặc 0x + mẫu bit)`);
    return Array.from(new Uint8Array(buf.buffer));
  }

  function valtype(tok, line) {
    const v = uint(tok, line, "kiểu", 255);
    if (!VALTYPES.has(v)) throw new LenhError(line, `kiểu ${v} không có (dùng 127 i32, 126 i64, 125 f32, 124 f64)`);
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

  function isName(tok) { return tok && !isNumTok(tok) && tok.s !== ":" && !tok.s.startsWith("@"); }

  function assemble(source) {
    const lines = source.replace(/^﻿/, "").split(/\r?\n/);
    const types = [], typeKey = new Map();
    const typeIndex = sig => {
      const k = sig.params.join(",") + "|" + sig.results.join(",");
      if (!typeKey.has(k)) { typeKey.set(k, types.length); types.push({ params: sig.params, results: sig.results }); }
      return typeKey.get(k);
    };
    const imports = [], funcs = [], globals = [], exports = [], elems = [], datas = [];
    let table = null, memory = null, start = null;
    const funcNames = new Map(), globalNames = new Map();
    let cur = null;                                       // hàm đang viết thân

    const addFuncName = (name, idx, line) => {
      if (funcNames.has(name) || globalNames.has(name)) throw new LenhError(line, `tên "${name}" đã dùng`);
      funcNames.set(name, idx);
    };
    const constExpr = (type, tok, line) => [CONST_OP[type], ...constImm(type, tok, line), 0x0B];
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

    function directive(k, args, line) {
      if (cur && k !== 2) throw new LenhError(line, `hàm "${cur.label}" chưa đóng (thiếu @11) trước @0:${k}`);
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
          const idx = imports.length;
          addFuncName(n.s, idx, line);
          imports.push({ name: n.s, module: mod.s, field: field.s, typeIdx: typeIndex(sig) });
          return;
        }
        case 4: case 5: {
          if (k === 4 ? table : memory) throw new LenhError(line, `WebAssembly MVP chỉ cho một ${DIRECTIVES[k]}`);
          const lim = { min: uint(args[0], line, "số tối thiểu"), max: args[1] ? uint(args[1], line, "số tối đa") : null };
          if (args.length > 2) throw new LenhError(line, `@0:${k} chỉ nhận: tối-thiểu [tối-đa]`);
          if (k === 5 && (lim.min > 65536 || (lim.max !== null && lim.max > 65536))) throw new LenhError(line, "bộ nhớ tối đa 65536 trang");
          if (lim.max !== null && lim.max < lim.min) throw new LenhError(line, "tối đa nhỏ hơn tối thiểu");
          if (k === 4) table = lim; else memory = lim;
          return;
        }
        case 6: {
          const t = valtype(args[0], line);
          const mut = uint(args[1], line, "cờ đổi được (0 hoặc 1)", 1);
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
          const kind = uint(args[0], line, "loại xuất (0 hàm, 1 bảng, 2 bộ nhớ, 3 biến toàn cục)", 3);
          const r = kind === 0 ? ref("fn", args[1], line) : kind === 3 ? ref("glb", args[1], line) : { idx: uint(args[1], line, "chỉ số") };
          let name = args[2] ? args[2].s : r.name;
          if (name === undefined) throw new LenhError(line, "@0:7 cần tên xuất");
          exports.push({ name, kind, ref: r, line });
          return;
        }
        case 8: if (start) throw new LenhError(line, "chỉ có một hàm khởi động"); start = ref("fn", args[0], line); return;
        case 9: {
          if (args.length < 1) throw new LenhError(line, "@0:9 cần: độ-lệch hàm...");
          elems.push({ offset: constExpr(127, args[0], line), refs: args.slice(1).map(t => ref("fn", t, line)) });
          return;
        }
        case 11: {
          const bytes = [];
          for (const t of args.slice(1)) {
            if (t.str) bytes.push(...utf8(t.s));
            else bytes.push(uint(t, line, "byte dữ liệu", 255));
          }
          datas.push({ offset: constExpr(127, args[0], line), bytes });
          return;
        }
        default: throw new LenhError(line, `không có chỉ thị @0:${k}`);
      }
    }

    function instruction(code, args, line, text) {
      const op = BM.BY_CODE.get(code);
      if (!op) throw new LenhError(line, `@${code} không phải mã lệnh WebAssembly MVP (xem docs/BANG-MA.md)`);
      if (!cur) throw new LenhError(line, `lệnh @${code} nằm ngoài hàm (thiếu @0:1)`);
      cur.started = true;
      const parts = [code];
      const want = n => { if (args.length > n) throw new LenhError(line, `@${code} (${op.ref}) nhận tối đa ${n} toán hạng, gặp ${args.length}`); };
      switch (op.imm) {
        case null: want(0); break;
        case "bt": {
          want(1);
          const bt = args[0] ? uint(args[0], line, "kiểu khối", 255) : 64;
          if (!BLOCKTYPES.has(bt)) throw new LenhError(line, `kiểu khối ${bt} không có (64 rỗng, 127/126/125/124)`);
          parts.push(bt); break;
        }
        case "lbl": want(1); parts.push(...uleb(uint(args[0], line, "chỉ số nhãn"))); break;
        case "brt": {
          if (!args.length) throw new LenhError(line, "@14 cần ít nhất nhãn mặc định");
          const ls = args.map(t => uint(t, line, "chỉ số nhãn"));
          parts.push(...uleb(ls.length - 1)); ls.forEach(l => parts.push(...uleb(l))); break;
        }
        case "fn": want(1); parts.push(ref("fn", args[0], line)); break;
        case "ci": parts.push(...uleb(typeIndex(parseSig(args, line, false))), 0x00); break;
        case "loc": want(1); parts.push(...uleb(uint(args[0], line, "chỉ số biến"))); break;
        case "glb": want(1); parts.push(ref("glb", args[0], line)); break;
        case "mem": {
          want(2);
          const align = args[0] ? uint(args[0], line, "căn lề") : op.align;
          if (align > op.align) throw new LenhError(line, `căn lề ${align} vượt mức tự nhiên ${op.align} của @${code}`);
          parts.push(...uleb(align), ...uleb(args[1] ? uint(args[1], line, "độ lệch") : 0)); break;
        }
        case "z": want(0); parts.push(0x00); break;
        case "i32": case "i64": case "f32": case "f64": {
          want(1);
          if (!args[0]) throw new LenhError(line, `@${code} (${op.ref}) cần một hằng số`);
          parts.push(...constImm(BM.TYPE_CODE[op.imm], args[0], line)); break;
        }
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
        if (!t.str && (m = t.s.match(/^@(\d+):(\d+)$/))) {
          if (m[1] !== "0") throw new LenhError(line, `@${m[1]}:${m[2]} thuộc tầng trên, tầng thấp chỉ có chỉ thị @0:k`);
          if (k !== 0) throw new LenhError(line, "chỉ thị @0:k phải đứng đầu dòng");
          directive(+m[2], toks.slice(1), line); return;
        }
        if (t.str || !(m = t.s.match(/^@(\d+)((?:\.[+-]?\w+)*)$/))) throw new LenhError(line, `mong đợi lệnh @N, gặp "${t.s}"`);
        // gom toán hạng tới lệnh @ kế tiếp (cho phép nhiều lệnh trên một dòng)
        let j = k + 1;
        while (j < toks.length && (toks[j].str || !toks[j].s.startsWith("@"))) j++;
        const inline = m[2] ? m[2].slice(1).split(".").map(s => ({ s, str: false })) : [];
        instruction(Number(m[1]), inline.concat(toks.slice(k + 1, j)), line, text.trim());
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

    // ---- Xuất: hàm có tên tự xuất (như repo cũ), rồi tới @0:7 ----
    const exportList = [];
    funcs.forEach((f, i) => { if (f.exported && f.name) exportList.push({ name: f.name, kind: 0, idx: imports.length + i }); });
    exports.forEach(e => exportList.push({ name: e.name, kind: e.kind, idx: resolve(e.ref), line: e.line }));
    const seen = new Set();
    exportList.forEach(e => { if (seen.has(e.name)) throw new LenhError(e.line, `tên xuất "${e.name}" bị trùng`); seen.add(e.name); });

    // ---- Mã hóa ----
    const vec = items => [...uleb(items.length), ...items.flat()];
    const nameBytes = s => { const b = utf8(s); return [...uleb(b.length), ...b]; };
    const limits = l => l.max === null ? [0x00, ...uleb(l.min)] : [0x01, ...uleb(l.min), ...uleb(l.max)];
    const sections = [];
    const section = (id, content) => { if (content) sections.push(id, ...uleb(content.length), ...content); };

    section(1, types.length && vec(types.map(t => [0x60, ...vec(t.params), ...vec(t.results)])));
    section(2, imports.length && vec(imports.map(im => [...nameBytes(im.module), ...nameBytes(im.field), 0x00, ...uleb(im.typeIdx)])));
    section(3, funcs.length && vec(funcs.map(f => uleb(f.typeIdx))));
    section(4, table && vec([[0x70, ...limits(table)]]));
    section(5, memory && vec([limits(memory)]));
    section(6, globals.length && vec(globals.map(g => [g.type, g.mut, ...g.init])));
    section(7, exportList.length && vec(exportList.map(e => [...nameBytes(e.name), e.kind, ...uleb(e.idx)])));
    section(8, start && uleb(resolve(start)));
    section(9, elems.length && vec(elems.map(e => [0x00, ...e.offset, ...vec(e.refs.map(r => uleb(resolve(r))))])));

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
    section(11, datas.length && vec(datas.map(d => [0x00, ...d.offset, ...vec(d.bytes)])));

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
