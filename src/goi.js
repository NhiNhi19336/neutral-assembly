// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Gói tên: lớp hiển thị cho mã @. Lõi không đổi, gói chỉ đặt tên cho từng @N và @0:k.
// Định dạng gói (JSON):
//   { "ten": "Tên gói", "ma": { "@106": "từ", "@252:10": "từ", "@0:1": "từ", "@0:9:3": "từ", "@4.127": "từ", ... } }
// Khóa "@N.a" = lệnh N với toán hạng đầu cố định là a (ví dụ @4.127 "nếu có kết quả i32", @4.64 "nếu không kết quả").
// Mã nào gói chưa đặt tên thì vẫn hiện bằng @N. Đổi gói không đổi một bit nào của .wasm.
// Trong dạng có gói, mỗi dòng một lệnh: chỉ từ đầu dòng được dịch, phần sau là toán hạng.
// Viết từ có @ ở đầu cũng được (@l.g = l.g): @ rồi chữ số là mã, @ rồi chữ là từ. Gói ghi "dau": "@" thì in ra kèm @.
(function (root) {
  "use strict";
  const BM = typeof require === "function" ? require("./bang-ma.js") : root.AtxBangMa;
  const DIRECTIVE_KEYS = ["@0:1", "@0:2", "@0:3", "@0:4", "@0:5", "@0:6", "@0:7", "@0:8",
    "@0:9", "@0:9:1", "@0:9:2", "@0:9:3", "@0:9:4", "@0:9:5", "@0:9:6", "@0:9:7", "@0:11", "@0:11:1", "@0:11:2", "@0:12"];
  const ALL_KEYS = new Set([...BM.OPS.map(o => o.at), ...DIRECTIVE_KEYS]);

  function loadPack(obj) {
    const pack = typeof obj === "string" ? JSON.parse(obj) : obj;
    if (!pack || typeof pack.ma !== "object") throw new Error("Gói cần trường \"ma\": { \"@N\": \"từ\" }");
    const toWord = new Map(), toCode = new Map();
    for (const [code, raw] of Object.entries(pack.ma)) {
      if (raw === "" || raw === null) continue;                 // ô trống = chưa đặt tên
      const base = code.split(".")[0];
      if (!ALL_KEYS.has(base) || (code !== base && !/^@\d+(:\d+)?(\.[+-]?\d+)+$/.test(code)))
        throw new Error(`Gói "${pack.ten}": ${code} không phải mã lệnh hay chỉ thị`);
      if (code !== base && !(BM.BY_KEY.get(base.slice(1)) || {}).imm)
        throw new Error(`Gói "${pack.ten}": ${base} không có toán hạng nên không ghép được thành ${code}`);
      const w = String(raw).normalize("NFC");
      if (/\s|#|"/.test(w) || w.startsWith("@") || /^[+-]?(\d|0x)/.test(w) || w === ":" || w.startsWith("-"))
        throw new Error(`Gói "${pack.ten}": từ "${w}" cho ${code} không hợp lệ (không dấu cách, #, ", không bắt đầu bằng @, số hay -)`);
      if (toCode.has(w)) throw new Error(`Gói "${pack.ten}": từ "${w}" bị dùng cho cả ${toCode.get(w)} và ${code}`);
      toWord.set(code, w); toCode.set(w, code);
    }
    return { name: pack.ten || "(không tên)", dau: pack.dau === "@" ? "@" : "", toWord, toCode };
  }

  // Tách phần lệnh đầu dòng khỏi phần còn lại, giữ nguyên thụt lề và chú thích.
  function splitHead(line) {
    const m = line.match(/^(\s*)([^\s#"]+)(.*)$/s);
    return m ? { indent: m[1], head: m[2], rest: m[3] } : null;
  }

  // Dạng có gói -> dạng trung lập @
  function toNeutral(source, pack) {
    return source.split(/\r?\n/).map((line, i) => {
      const h = splitHead(line); if (!h) return line;
      if (/^@\d/.test(h.head)) return line;
      const head = h.head.normalize("NFC").replace(/^@/, "");
      // dạng dính: từ.127 (như @4.127); chọn tiền tố dài nhất có trong gói, vì từ cũng có thể chứa dấu chấm
      let word = head;
      while (!pack.toCode.has(word) && word.includes(".")) word = word.slice(0, word.lastIndexOf("."));
      const code = pack.toCode.get(word);
      if (!code) throw new Error(`Dòng ${i + 1}: gói "${pack.name}" không có từ "${word}"`);
      return h.indent + code + head.slice(word.length) + h.rest;
    }).join("\n");
  }

  // Dạng trung lập @ -> dạng có gói (mã chưa có tên giữ nguyên @N)
  function fromNeutral(source, pack) {
    return source.split(/\r?\n/).map(line => {
      const h = splitHead(line); if (!h) return line;
      if (!/^@\d+(:\d+){0,2}(\.[+-]?\d+)*$/.test(h.head)) return line;
      const code = h.head.replace(/\..*$/, "");
      const inline = h.head.slice(code.length).split(".").filter(Boolean);
      const cmt = h.rest.search(/#/);
      const body = cmt < 0 ? h.rest : h.rest.slice(0, cmt), tail = cmt < 0 ? "" : h.rest.slice(cmt);
      if (/@\d+/.test(body.replace(/"([^"\\]|\\.)*"/g, "")))
        throw new Error("Dạng có gói cần mỗi dòng một lệnh; hãy tách các lệnh viết chung dòng");
      const ops = inline.concat(body.trim() ? body.trim().split(/\s+/) : []);
      // ưu tiên khóa dài nhất: @4.127 trước @4
      for (let k = Math.min(ops.length, 3); k >= 0; k--) {
        if (k && !ops.slice(0, k).every(t => /^[+-]?\d+$/.test(t))) continue;
        const key = [code, ...ops.slice(0, k).map(t => String(BigInt(t)))].join(".");
        const w = pack.toWord.get(key);
        if (w) { const restOps = ops.slice(k).join(" "); return h.indent + pack.dau + w + (restOps ? " " + restOps : "") + (tail ? (restOps ? "  " : "  ") + tail : ""); }
      }
      return line;
    }).join("\n");
  }

  // Nhập gói kiểu cũ của repo neutral-language: { "từ": [loại, mã, số toán hạng] }
  //   loại 0 = chỉ thị (@0:k), loại 1 = lệnh máy (mã là số hoặc dãy như [4, 127]), loại 2 = tầng câu (bỏ qua ở tầng thấp)
  function fromOldPack(old, name) {
    const ma = {}, skipped = [];
    for (const [word, entry] of Object.entries(old)) {
      const [kind, code] = entry;
      if (kind === 0) ma["@0:" + code] = word;
      else if (kind === 1) ma["@" + [].concat(code).join(".")] = word;
      else skipped.push(word);
    }
    return { pack: { ten: name || "", ma }, skipped };
  }

  // Khung gói trống: mọi mã, chưa có từ. Người dùng (hoặc công cụ tự động) điền vào.
  function packSkeleton(name) {
    const ma = {};
    for (const k of DIRECTIVE_KEYS) ma[k] = "";
    for (const o of BM.OPS) ma[o.at] = "";
    return { ten: name || "", ma };
  }

  const api = { loadPack, toNeutral, fromNeutral, fromOldPack, packSkeleton, DIRECTIVE_KEYS };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.AtxGoi = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
