// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Tách: nhị phân .wasm -> tệp .lenh (dạng chuẩn, ghi rõ mọi toán hạng).
// Ghép lại kết quả sẽ ra đúng các byte ban đầu với mô-đun do ghep.js tạo.
(function (root) {
  "use strict";
  const BM = typeof require === "function" ? require("./bang-ma.js") : root.AtxBangMa;
  const LEB = typeof require === "function" ? require("./leb.js") : root.AtxLeb;
  const TN = { 127: "i32", 126: "i64", 125: "f32", 124: "f64" };

  function disassemble(input, opts) {
    const o = Object.assign({ comments: true }, opts);
    const b = input instanceof Uint8Array ? input : new Uint8Array(input);
    let p = 0;
    const fail = msg => { throw new Error(`Byte ${p}: ${msg}`); };
    const u8 = () => { if (p >= b.length) fail("hết dữ liệu"); return b[p++]; };
    const u32 = () => { const [v, n] = LEB.readUleb(b, p); p = n; return Number(v); };
    const s32 = () => { const [v, n] = LEB.readSleb(b, p, 32); p = n; return v; };
    const s64 = () => { const [v, n] = LEB.readSleb(b, p, 64); p = n; return v; };
    const name = () => { const n = u32(); const s = new TextDecoder("utf-8", { fatal: true }).decode(b.subarray(p, p + n)); p += n; return s; };
    const quote = s => '"' + s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n").replace(/\t/g, "\\t") + '"';
    const nameTok = s => /^[^\s#"@:\-0-9+][^\s#"]*$/.test(s) ? s : quote(s);
    const sig = t => [...t.params, ":", ...t.results].join(" ").trim();
    const limits = () => { const f = u8(); const min = u32(); return f === 1 ? `${min} ${u32()}` : `${min}`; };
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
      else fail(`biểu thức hằng chỉ hỗ trợ @65..@68 ở MVP, gặp @${op}`);
      if (u8() !== 0x0B) fail("biểu thức hằng thiếu @11");
      return { op, v };
    };

    if (b.length < 8 || b[0] !== 0 || b[1] !== 0x61 || b[2] !== 0x73 || b[3] !== 0x6D) fail("không phải tệp WebAssembly");
    if (b[4] !== 1 || b[5] || b[6] || b[7]) fail("chỉ hỗ trợ phiên bản 1");
    p = 8;
    const types = [], imports = [], funcTypes = [], exportsL = [], globalsL = [], elems = [], datas = [], codes = [];
    let table = null, memory = null, start = null, lastId = 0;

    while (p < b.length) {
      const id = u8(); const size = u32(); const end = p + size;
      if (id !== 0) { if (id <= lastId) fail(`phần ${id} sai thứ tự`); lastId = id; }
      switch (id) {
        case 0: p = end; break;                                   // phần tùy biến: bỏ qua
        case 1: for (let n = u32(); n--;) { if (u8() !== 0x60) fail("kiểu hàm phải mở bằng 0x60");
          const params = []; for (let k = u32(); k--;) params.push(u8()); const results = []; for (let k = u32(); k--;) results.push(u8()); types.push({ params, results }); } break;
        case 2: for (let n = u32(); n--;) { const mod = name(), field = name(), kind = u8();
          if (kind !== 0) fail("mới hỗ trợ nhập hàm (loại 0)"); imports.push({ mod, field, type: u32() }); } break;
        case 3: for (let n = u32(); n--;) funcTypes.push(u32()); break;
        case 4: if (u32() !== 1) fail("MVP chỉ có một bảng"); if (u8() !== 0x70) fail("bảng phải là funcref"); table = limits(); break;
        case 5: if (u32() !== 1) fail("MVP chỉ có một bộ nhớ"); memory = limits(); break;
        case 6: for (let n = u32(); n--;) { const t = u8(), mut = u8(); globalsL.push({ t, mut, init: constExpr() }); } break;
        case 7: for (let n = u32(); n--;) { const nm = name(), kind = u8(); exportsL.push({ nm, kind, idx: u32() }); } break;
        case 8: start = u32(); break;
        case 9: for (let n = u32(); n--;) { if (u32() !== 0) fail("mới hỗ trợ phần tử dạng MVP"); const off = constExpr(); const fs = []; for (let k = u32(); k--;) fs.push(u32()); elems.push({ off, fs }); } break;
        case 10: for (let n = u32(); n--;) { const sz = u32(); codes.push({ start: p, end: p + sz }); p += sz; } break;
        case 11: for (let n = u32(); n--;) { if (u32() !== 0) fail("mới hỗ trợ dữ liệu dạng MVP"); const off = constExpr(); const len = u32(); datas.push({ off, bytes: Array.from(b.subarray(p, p + len)) }); p += len; } break;
        default: fail(`phần ${id} không thuộc MVP`);
      }
      if (p !== end) fail(`phần ${id} dài sai`);
    }
    if (codes.length !== funcTypes.length) fail("số thân hàm khác số hàm");

    const out = [];
    const c = s => o.comments ? "  # " + s : "";
    imports.forEach(im => out.push(`@0:3 ${"f" + out.length} ${nameTok(im.mod)} ${nameTok(im.field)} ${sig(types[im.type])}`.trim() + c(`hàm nhập: ${im.mod}.${im.field}`)));
    // tên hàm nhập phải duy nhất: dùng f0, f1... (chỉ là nhãn nội bộ; lời gọi vẫn ghi bằng số)
    imports.forEach((im, i) => { out[i] = out[i].replace(/^@0:3 f\d+/, "@0:3 f" + i); });
    if (table) out.push(`@0:4 ${table}` + c("bảng hàm (funcref)"));
    if (memory) out.push(`@0:5 ${memory}` + c("bộ nhớ, đơn vị trang 64 KiB"));
    globalsL.forEach((g, i) => out.push(`@0:6 ${g.t} ${g.mut} ${g.init.v}` + c(`biến toàn cục ${i}: ${TN[g.t]}${g.mut ? ", đổi được" : ""}`)));
    exportsL.forEach(e => out.push(`@0:7 ${e.kind} ${e.idx} ${quote(e.nm)}` + c(["xuất hàm", "xuất bảng", "xuất bộ nhớ", "xuất biến toàn cục"][e.kind])));
    if (start !== null) out.push(`@0:8 ${start}` + c("hàm khởi động"));
    elems.forEach(e => out.push(`@0:9 ${e.off.v} ${e.fs.join(" ")}`.trim()));
    datas.forEach(d => {
      const printable = d.bytes.length && d.bytes.every(x => x >= 0x20 && x <= 0x7E);
      out.push(`@0:11 ${d.off.v} ${printable ? quote(String.fromCharCode(...d.bytes)) : d.bytes.join(" ")}`.trim());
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
        const op = BM.BY_CODE.get(code8);
        if (!op) fail(`@${code8} không thuộc bảng mã MVP`);
        let args = [];
        switch (op.imm) {
          case "bt": args = [u8()]; break;
          case "lbl": case "fn": case "loc": case "glb": args = [u32()]; break;
          case "brt": { const n = u32(); for (let k = 0; k <= n; k++) args.push(u32()); break; }
          case "ci": { const ti = u32(); if (u8() !== 0) fail("call_indirect cần byte bảng 0"); args = [sig(types[ti])]; break; }
          case "mem": args = [u32(), u32()]; break;
          case "z": if (u8() !== 0) fail("byte dành riêng phải là 0"); break;
          case "i32": args = [s32()]; break;
          case "i64": args = [s64()]; break;
          case "f32": args = [fnum(4)]; break;
          case "f64": args = [fnum(8)]; break;
        }
        if (code8 === 0x0B || code8 === 0x05) depth--;
        const pad = "  ".repeat(Math.max(depth - 1, 0));
        out.push(`${pad}@${code8}${args.length ? " " + args.join(" ") : ""}`.trimEnd() + c(op.ref));
        if (code8 === 0x02 || code8 === 0x03 || code8 === 0x04 || code8 === 0x05) depth++;
        void at;
      }
    });
    return out.join("\n") + "\n";
  }

  const api = { disassemble };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.AtxTach = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
