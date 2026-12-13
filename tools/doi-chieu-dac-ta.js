// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Đối chiếu bảng mã @ với mã nguồn đặc tả WebAssembly (tệp instructions.rst của WebAssembly/spec):
//   curl -o /tmp/i2.rst https://raw.githubusercontent.com/WebAssembly/spec/wg-2.0/document/core/binary/instructions.rst
//   curl -o /tmp/m2.def https://raw.githubusercontent.com/WebAssembly/spec/wg-2.0/document/core/util/macros.def
//   node tools/doi-chieu-dac-ta.js /tmp/i2.rst --macro /tmp/m2.def [--ghi tests/dac-ta-2.0.txt]
// Lệnh SIMD (tiền tố 253) có tên macro khác tên văn bản (\VADD là "add"), nên tên được tra trong macros.def của đặc tả.
// Bản 1.0 (nhánh wg-1.0) cũng đọc được; khi đó chỉ so phần 1.0 (thêm --mvp).
// Không có tệp đặc tả thì đối chiếu với danh sách đã trích sẵn ở tests/dac-ta-2.0.txt.
"use strict";
const fs = require("fs");
const BM = require("../src/bang-ma.js");

const MACRO = { UNREACHABLE: "unreachable", NOP: "nop", BLOCK: "block", LOOP: "loop", IF: "if", ELSE: "else", END: "end",
  BR: "br", BRIF: "br_if", BRTABLE: "br_table", RETURN: "return", CALL: "call", CALLINDIRECT: "call_indirect",
  DROP: "drop", SELECT: "select", LOCALGET: "local.get", LOCALSET: "local.set", LOCALTEE: "local.tee",
  GLOBALGET: "global.get", GLOBALSET: "global.set", MEMORYSIZE: "memory.size", MEMORYGROW: "memory.grow",
  REFNULL: "ref.null", REFISNULL: "ref.is_null", REFFUNC: "ref.func", TABLEGET: "table.get", TABLESET: "table.set",
  TABLEINIT: "table.init", ELEMDROP: "elem.drop", TABLECOPY: "table.copy", TABLEGROW: "table.grow", TABLESIZE: "table.size",
  TABLEFILL: "table.fill", MEMORYINIT: "memory.init", DATADROP: "data.drop", MEMORYCOPY: "memory.copy", MEMORYFILL: "memory.fill" };

// Bảng macro -> tên văn bản, đọc từ macros.def: ".. |VADD| mathdef:: \xref{...}{...}{\K{add}}"
function readMacros(def) {
  const m = new Map();
  for (const line of def.split("\n")) {
    const r = line.match(/^\.\. \|([A-Za-z0-9]+)\| mathdef:: \\xref\{[^}]*\}\{[^}]*\}\{\\K\{([^}]*)\}\}\s*$/);
    if (r) m.set(r[1], r[2].replace(/\\_/g, "_"));
  }
  return m;
}

function parse(rst, macros) {
  const rows = [];
  for (const line of rst.split("\n")) {
    const m = line.match(/^\s*\\hex\{([0-9A-F]{2})\}(?:~~(\d+)\{:\}\\Bu32)?.*?\\Rightarrow&\s*(.*?)\s*(\\\\|$)/);
    if (!m) continue;
    const byte = parseInt(m[1], 16);
    const key = m[2] !== undefined ? `${byte}:${m[2]}` : String(byte);
    let rhs = m[3].replace(/~.*$/, "").trim();                  // bỏ toán hạng (~x, ~m, ~n...)
    if (rhs === "\\epsilon") continue;                          // dòng ngữ pháp kiểu khối (0x40 = rỗng), không phải lệnh
    let name;
    if (byte === 0xFD) {
      if (!macros) throw new Error("dòng SIMD cần --macro <macros.def> để tra tên");
      // một lượt: \K{...} giữ nguyên chữ bên trong, \MACRO tra trong macros.def (để "\LOAD\K{8x8}" không bị đọc thành macro LOAD8)
      name = rhs.replace(/\\K\{([^}]*)\}|\\([A-Z0-9]+)/g, (_, k, w) => {
        if (k !== undefined) return k;
        if (!macros.has(w)) throw new Error("không thấy macro " + w);
        return macros.get(w);
      }).replace(/\\_/g, "_").replace(/\s+/g, "");
      rows.push([key, name]);
      continue;
    }
    if (/^\\[A-Z]+$/.test(rhs) && MACRO[rhs.slice(1)]) name = MACRO[rhs.slice(1)];
    else name = rhs.replace(/\\K\{([^}]*)\}/g, "$1").replace(/\\_/g, "_").replace(/\\([A-Z0-9]+)/g, (_, w) => w.toLowerCase()).replace(/\s+/g, "");
    // đặc tả đặt tên macro \FMIN, \FMAX cho phép min/max số thực; tên dạng văn bản là min, max
    name = name.replace(/\.fmin$/, ".min").replace(/\.fmax$/, ".max");
    rows.push([key, name]);
  }
  return rows;
}

let rows;
const file = process.argv[2] && !process.argv[2].startsWith("--") ? process.argv[2] : null;
if (file) {
  const mi = process.argv.indexOf("--macro");
  rows = parse(fs.readFileSync(file, "utf8"), mi > 0 ? readMacros(fs.readFileSync(process.argv[mi + 1], "utf8")) : null);
  // block, loop, if, else, end, br_table viết trải nhiều dòng trong đặc tả: thêm theo byte ghi ở đầu các dòng đó
  for (const [b, n] of [["2", "block"], ["3", "loop"], ["4", "if"], ["5", "else"], ["11", "end"], ["14", "br_table"]]) if (!rows.some(r => r[0] === b)) rows.push([b, n]);
  const order = k => k.split(":").reduce((a, x, i) => a + Number(x) * (i ? 1 : 1000), 0);
  rows.sort((a, b) => order(a[0]) - order(b[0]));
  const i = process.argv.indexOf("--ghi");
  if (i > 0) fs.writeFileSync(process.argv[i + 1], "# Trích từ WebAssembly/spec, document/core/binary/instructions.rst: khóa (byte thập phân, hoặc tiền tố:số) và tên\n" + rows.map(r => `${r[0]} ${r[1]}`).join("\n") + "\n");
} else {
  rows = fs.readFileSync(__dirname + "/../tests/dac-ta-2.0.txt", "utf8").split("\n").filter(l => l && !l.startsWith("#")).map(l => l.split(" "));
}

let bad = 0;
const spec = new Map(rows.map(r => [r[0], r[1]]));
if (spec.size !== rows.length) { console.log("Đặc tả có khóa trùng"); bad++; }
const mvpOnly = process.argv.includes("--mvp");
for (const [k, n] of spec) { const o = BM.BY_KEY.get(k); if (!o) { console.log(`THIẾU @${k} ${n}`); bad++; } else if (o.ref !== n) { console.log(`KHÁC @${k}: bảng "${o.ref}", đặc tả "${n}"`); bad++; } }
for (const o of BM.OPS) if (!spec.has(o.key) && !(mvpOnly && (o.sub !== undefined || o.code >= 0xC0 || [0x1C, 0x25, 0x26].includes(o.code)))) { console.log(`THỪA @${o.key} ${o.ref}`); bad++; }
console.log(bad ? `${bad} chỗ lệch` : `Khớp: ${spec.size} mã lệnh, đúng byte và đúng tên`);
process.exit(bad ? 1 : 0);
