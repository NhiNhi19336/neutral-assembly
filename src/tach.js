// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Tách: nhị phân .wasm -> tệp .lenh (dạng chuẩn, ghi rõ mọi toán hạng).
// Ghép lại kết quả sẽ ra đúng các byte ban đầu với mô-đun do ghep.js tạo.
(function (root) {
  "use strict";
  const BM = typeof require === "function" ? require("./bang-ma.js") : root.AtxBangMa;
  const LEB = typeof require === "function" ? require("./leb.js") : root.AtxLeb;
  const TN = { 127: "i32", 126: "i64", 125: "f32", 124: "f64", 123: "v128", 112: "funcref", 111: "externref" };
  const BLOCK_BYTES = new Set([0x40, 127, 126, 125, 124, 123, 112, 111]);

  function disassemble(input, opts) {
    const o = Object.assign({ comments: true }, opts);
    const b = input instanceof Uint8Array ? input : new Uint8Array(input);
    let p = 0;
    const fail = msg => { throw new Error(`Byte ${p}: ${msg}`); };
    const u8 = () => { if (p >= b.length) fail("hết dữ liệu"); return b[p++]; };
    const u32 = () => { const [v, n] = LEB.readUleb(b, p); p = n; return Number(v); };
    const s32 = () => { const [v, n] = LEB.readSleb(b, p, 32); p = n; return v; };
    const s64 = () => { const [v, n] = LEB.readSleb(b, p, 64); p = n; return v; };
    const name = () => { const n = u32(); const s = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(b.subarray(p, p + n)); p += n; return s; };
    const quote = s => '"' + s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n").replace(/\t/g, "\\t") + '"';
    const nameTok = s => /^[^\s#"@:\-0-9+][^\s#"]*$/.test(s) ? s : quote(s);
    const sig = t => [...t.params, ":", ...t.results].join(" ").trim();
    const limits = () => { const f = u8(); if (f > 1) fail(`cờ giới hạn ${f} không thuộc 2.0`); const min = u32(); return f === 1 ? { min, max: u32() } : { min, max: null }; };
    const fbits = n => { const dv = new DataView(b.buffer, b.byteOffset + p, n); p += n; return "0x" + (n === 4 ? dv.getUint32(0, true).toString(16) : dv.getBigUint64(0, true).toString(16)).toUpperCase(); };
    const fnum = n => { const dv = new DataView(b.buffer, b.byteOffset + p, n); const v = n === 4 ? dv.getFloat32(0, true) : dv.getFloat64(0, true); const bits = n === 4 ? dv.getUint32(0, true) : dv.getBigUint64(0, true);
      // in dạng thập phân nếu đọc lại ra đúng mẫu bit, không thì in mẫu bit thô (NaN, vô cực, -0)
      const s = Number.isFinite(v) && !Object.is(v, -0) ? String(v) : null;
      if (s && /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(s)) { const back = new DataView(new ArrayBuffer(n)); n === 4 ? back.setFloat32(0, Number(s), true) : back.setFloat64(0, Number(s), true);
        if ((n === 4 ? back.getUint32(0, true) : back.getBigUint64(0, true)) === bits) { p += n; return s; } }
      return fbits(n); };
    const constExpr = () => {
      const op = u8(); let v;
      if (op === 0x41) v = String(s32()); else if (op === 0x42) v = String(s64()); else if (op === 0x43) v = fnum(4); else if (op === 0x44) v = fnum(8);
      else if (op === 0xD0) v = "@208." + u8();
      else if (op === 0xD2) v = "@210." + u32();
      else if (op === 0xFD) { const k = u32(); if (k !== 12) fail(`biểu thức hằng chỉ nhận @253:12, gặp @253:${k}`); v = "@253:12." + Array.from(b.subarray(p, p + 16)).join("."); p += 16; }
      else fail(`biểu thức hằng mới hỗ trợ @65..@68, @208, @210, @253:12; gặp @${op}`);
      if (u8() !== 0x0B) fail("biểu thức hằng thiếu @11");
      return { op, v };
    };
    const i32Expr = () => { const e = constExpr(); if (e.op !== 0x41) fail("độ lệch đoạn mới hỗ trợ hằng i32 (@65)"); return e.v; };

    if (b.length < 8 || b[0] !== 0 || b[1] !== 0x61 || b[2] !== 0x73 || b[3] !== 0x6D) fail("không phải tệp WebAssembly");
    if (b[4] !== 1 || b[5] || b[6] || b[7]) fail("chỉ hỗ trợ phiên bản 1");
    p = 8;
    const types = [], imports = [], funcTypes = [], exportsL = [], globalsL = [], elems = [], datas = [], codes = [], tables = [];
    let memory = null, start = null, dataCount = null, lastRank = 0;
    // thứ tự phần theo đặc tả 2.0: phần 12 (đếm dữ liệu) đứng giữa 9 và 10
    const RANK = { 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, 12: 10, 10: 11, 11: 12 };

    while (p < b.length) {
      const id = u8(); const size = u32(); const end = p + size;
      if (id !== 0) { const r = RANK[id]; if (!r) fail(`phần ${id} không thuộc WebAssembly 2.0`); if (r <= lastRank) fail(`phần ${id} sai thứ tự`); lastRank = r; }
      switch (id) {
        case 0: p = end; break;                                   // phần tùy biến: bỏ qua
        case 1: for (let n = u32(); n--;) { if (u8() !== 0x60) fail("kiểu hàm phải mở bằng 0x60");
          const params = []; for (let k = u32(); k--;) params.push(u8()); const results = []; for (let k = u32(); k--;) results.push(u8()); types.push({ params, results }); } break;
        case 2: for (let n = u32(); n--;) { const mod = name(), field = name(), kind = u8();
          if (kind !== 0) fail("mới hỗ trợ nhập hàm (loại 0)"); imports.push({ mod, field, type: u32() }); } break;
        case 3: for (let n = u32(); n--;) funcTypes.push(u32()); break;
        case 4: for (let n = u32(); n--;) { const t = u8(); if (t !== 112 && t !== 111) fail("bảng phải là funcref (112) hoặc externref (111)"); tables.push(Object.assign({ t }, limits())); } break;
        case 5: if (u32() !== 1) fail("WebAssembly 2.0 chỉ có một bộ nhớ"); memory = limits(); break;
        case 6: for (let n = u32(); n--;) { const t = u8(), mut = u8(); globalsL.push({ t, mut, init: constExpr() }); } break;
        case 7: for (let n = u32(); n--;) { const nm = name(), kind = u8(); exportsL.push({ nm, kind, idx: u32() }); } break;
        case 8: start = u32(); break;
        case 9: for (let n = u32(); n--;) {
          const f = u32(); if (f > 7) fail(`đoạn phần tử dạng ${f} không có`);
          const e = { f, args: [] };
          if (!(f & 1) && (f & 2)) e.args.push(u32());               // bảng
          if (!(f & 1)) e.args.push(i32Expr());                      // độ lệch
          if (f & 4) { if (f & 3) e.args.push(u8()); for (let k = u32(); k--;) { const x = constExpr(); if (x.op !== 0xD0 && x.op !== 0xD2) fail("phần tử biểu thức chỉ nhận @208, @210"); e.args.push(x.v); } }
          else { if ((f & 3) && u8() !== 0x00) fail("loại phần tử phải là 0 (funcref)"); for (let k = u32(); k--;) e.args.push(u32()); }
          elems.push(e);
        } break;
        case 12: dataCount = u32(); break;
        case 10: for (let n = u32(); n--;) { const sz = u32(); codes.push({ start: p, end: p + sz }); p += sz; } break;
        case 11: for (let n = u32(); n--;) {
          const f = u32(); if (f > 2) fail(`đoạn dữ liệu dạng ${f} không có`);
          const head = [];
          if (f === 2) head.push(u32());
          if (f !== 1) head.push(i32Expr());
          const len = u32(); datas.push({ f, head, bytes: Array.from(b.subarray(p, p + len)) }); p += len;
        } break;
      }
      if (p !== end) fail(`phần ${id} dài sai`);
    }
    if (codes.length !== funcTypes.length) fail("số thân hàm khác số hàm");
    if (dataCount !== null && dataCount !== datas.length) fail("phần đếm dữ liệu khác số đoạn dữ liệu");

    const out = [];
    const c = s => o.comments ? "  # " + s : "";
    imports.forEach(im => out.push(`@0:3 ${"f" + out.length} ${nameTok(im.mod)} ${nameTok(im.field)} ${sig(types[im.type])}`.trim() + c(`hàm nhập: ${im.mod}.${im.field}`)));
    // tên hàm nhập phải duy nhất: dùng f0, f1... (chỉ là nhãn nội bộ; lời gọi vẫn ghi bằng số)
    imports.forEach((im, i) => { out[i] = out[i].replace(/^@0:3 f\d+/, "@0:3 f" + i); });
    tables.forEach((t, i) => out.push((t.t === 112 ? `@0:4 ${t.min}${t.max !== null ? " " + t.max : ""}` : `@0:4 ${t.min} ${t.max !== null ? t.max : "-"} ${t.t}`) + c(`bảng ${i} (${TN[t.t]})`)));
    if (memory) out.push(`@0:5 ${memory.min}${memory.max !== null ? " " + memory.max : ""}` + c("bộ nhớ, đơn vị trang 64 KiB"));
    globalsL.forEach((g, i) => out.push(`@0:6 ${g.t} ${g.mut} ${g.init.v}` + c(`biến toàn cục ${i}: ${TN[g.t]}${g.mut ? ", đổi được" : ""}`)));
    exportsL.forEach(e => out.push(`@0:7 ${e.kind} ${e.idx} ${quote(e.nm)}` + c(["xuất hàm", "xuất bảng", "xuất bộ nhớ", "xuất biến toàn cục"][e.kind])));
    if (start !== null) out.push(`@0:8 ${start}` + c("hàm khởi động"));
    if (dataCount !== null) out.push("@0:12" + c("phần đếm dữ liệu"));
    elems.forEach(e => out.push(`@0:9${e.f ? ":" + e.f : ""} ${e.args.join(" ")}`.trim()));
    datas.forEach(d => {
      const printable = d.bytes.length && d.bytes.every(x => x >= 0x20 && x <= 0x7E);
      out.push(`@0:11${d.f ? ":" + d.f : ""} ${[...d.head, printable ? quote(String.fromCharCode(...d.bytes)) : d.bytes.join(" ")].join(" ")}`.trim());
    });

    codes.forEach((code, fi) => {
      const idx = imports.length + fi, t = types[funcTypes[fi]];
      p = code.start;
      out.push("");
      out.push(`@0:1 - ${sig(t)}`.trimEnd() + c(`hàm ${idx}`));
      const locals = [];
      for (let n = u32(); n--;) { const cnt = u32(), ty = u8(); for (let k = 0; k < cnt; k++) locals.push(ty); }
      if (locals.length) out.push(`@0:2 ${locals.join(" ")}`);
      let depth = 1;
      while (p < code.end) {
        const at = p, code8 = u8();
        let key = String(code8);
        if (BM.PREFIXES.has(code8)) {
          const s0 = p, sub = u32();
          // @252:k chỉ ứng với dạng LEB ngắn nhất của k; dạng dài hơn (vd FC 80 00) máy vẫn nhận nhưng ghép lại sẽ khác byte
          if (p - s0 !== LEB.uleb(sub).length) fail(`mã con sau @${code8} viết LEB dài hơn cần (${Array.from(b.subarray(at, p), x => x.toString(16).padStart(2, "0")).join(" ")}); @_x chỉ biểu diễn dạng ngắn nhất`);
          key = `${code8}:${sub}`;
        }
        const op = BM.BY_KEY.get(key);
        if (!op) fail(`@${key} không thuộc bảng mã`);
        let args = [];
        const zero = () => { if (u8() !== 0) fail("byte dành riêng phải là 0"); };
        switch (op.imm) {
          case "bt": {
            if (BLOCK_BYTES.has(b[p])) { args = [u8()]; break; }
            const ti = Number(s64()); if (ti < 0 || ti >= types.length) fail(`kiểu khối ${ti} không có`);
            args = [sig(types[ti]).includes(":") ? sig(types[ti]) : sig(types[ti]) + " :"]; break;
          }
          case "lbl": case "fn": case "loc": case "glb": args = [u32()]; break;
          case "brt": { const n = u32(); for (let k = 0; k <= n; k++) args.push(u32()); break; }
          case "ci": { const ti = u32(); const tb = u32(); args = [sig(types[ti]) + (tb ? (sig(types[ti]).includes(":") ? "" : " :") + " : " + tb : "")]; break; }
          case "mem": args = [u32(), u32()]; break;
          case "z": zero(); break;
          case "zz": zero(); zero(); break;
          case "rt": args = [u8()]; break;
          case "vt": { for (let n = u32(); n--;) args.push(u8()); break; }
          case "tbl": case "dat": case "elm": args = [u32()]; break;
          case "dz": args = [u32()]; zero(); break;
          case "et": case "tt": args = [u32(), u32()]; break;
          case "i32": args = [s32()]; break;
          case "i64": args = [s64()]; break;
          case "f32": args = [fnum(4)]; break;
          case "f64": args = [fnum(8)]; break;
          case "ml": { args = [u32(), u32(), u8()]; if (args[2] >= op.lanes) fail(`@${key}: làn ${args[2]} vượt số làn ${op.lanes}`); break; }
          case "ln": { args = [u8()]; if (args[0] >= op.lanes) fail(`@${key}: làn ${args[0]} vượt số làn ${op.lanes}`); break; }
          case "v16": args = Array.from(b.subarray(p, p + 16)); if (args.length < 16) fail("v128.const bị cụt"); p += 16; break;
          case "shf": args = Array.from(b.subarray(p, p + 16)); if (args.length < 16) fail("i8x16.shuffle bị cụt"); p += 16; if (args.some(x => x > 31)) fail("chỉ số xáo trộn vượt 31"); break;
        }
        if (key === "11" || key === "5") depth--;
        const pad = "  ".repeat(Math.max(depth - 1, 0));
        out.push(`${pad}${op.at}${args.length ? " " + args.join(" ") : ""}`.trimEnd() + c(op.ref));
        if (key === "2" || key === "3" || key === "4" || key === "5") depth++;
        void at;
      }
    });
    return out.join("\n") + "\n";
  }

  const api = { disassemble };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.AtxTach = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
