// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Đối chiếu bảng mã @ với mã nguồn đặc tả WebAssembly 1.0 (tệp instructions.rst của WebAssembly/spec, nhánh wg-1.0):
//   curl -o /tmp/instructions.rst https://raw.githubusercontent.com/WebAssembly/spec/wg-1.0/document/core/binary/instructions.rst
//   node tools/doi-chieu-dac-ta.js /tmp/instructions.rst [--ghi tests/dac-ta-mvp.txt]
// Không có tệp đặc tả thì đối chiếu với danh sách đã trích sẵn ở tests/dac-ta-mvp.txt.
"use strict";
const fs = require("fs");
const BM = require("../src/bang-ma.js");

const MACRO = { UNREACHABLE: "unreachable", NOP: "nop", BLOCK: "block", LOOP: "loop", IF: "if", ELSE: "else", END: "end",
  BR: "br", BRIF: "br_if", BRTABLE: "br_table", RETURN: "return", CALL: "call", CALLINDIRECT: "call_indirect",
  DROP: "drop", SELECT: "select", LOCALGET: "local.get", LOCALSET: "local.set", LOCALTEE: "local.tee",
  GLOBALGET: "global.get", GLOBALSET: "global.set", MEMORYSIZE: "memory.size", MEMORYGROW: "memory.grow" };

function parse(rst) {
  const rows = [];
  for (const line of rst.split("\n")) {
    const m = line.match(/^\s*\\hex\{([0-9A-F]{2})\}.*?\\Rightarrow&\s*(.*?)\s*(\\\\|$)/);
    if (!m) continue;
    let rhs = m[2].replace(/~.*$/, "").trim();                  // bỏ toán hạng (~x, ~m, ~n...)
    let name;
    if (/^\\[A-Z]+$/.test(rhs) && MACRO[rhs.slice(1)]) name = MACRO[rhs.slice(1)];
    else name = rhs.replace(/\\K\{([^}]*)\}/g, "$1").replace(/\\_/g, "_").replace(/\\([A-Z0-9]+)/g, (_, w) => w.toLowerCase()).replace(/\s+/g, "");
    // đặc tả đặt tên macro \FMIN, \FMAX cho phép min/max số thực; tên dạng văn bản là min, max
    name = name.replace(/\.fmin$/, ".min").replace(/\.fmax$/, ".max");
    rows.push([parseInt(m[1], 16), name]);
  }
  return rows;
}

let rows;
const file = process.argv[2] && !process.argv[2].startsWith("--") ? process.argv[2] : null;
if (file) {
  rows = parse(fs.readFileSync(file, "utf8"));
  // block, loop, if, else, end, br_table viết trải nhiều dòng trong đặc tả: thêm theo byte ghi ở đầu các dòng đó
  for (const [b, n] of [[0x02, "block"], [0x03, "loop"], [0x04, "if"], [0x05, "else"], [0x0B, "end"], [0x0E, "br_table"]]) if (!rows.some(r => r[0] === b)) rows.push([b, n]);
  rows.sort((a, b) => a[0] - b[0]);
  const i = process.argv.indexOf("--ghi");
  if (i > 0) fs.writeFileSync(process.argv[i + 1], "# Trích từ WebAssembly/spec (nhánh wg-1.0), document/core/binary/instructions.rst: byte (thập phân) và tên\n" + rows.map(r => `${r[0]} ${r[1]}`).join("\n") + "\n");
} else {
  rows = fs.readFileSync(__dirname + "/../tests/dac-ta-mvp.txt", "utf8").split("\n").filter(l => l && !l.startsWith("#")).map(l => { const [b, n] = l.split(" "); return [+b, n]; });
}

let bad = 0;
const spec = new Map(rows.map(r => [r[0], r[1]]));
for (const [b, n] of spec) { const o = BM.BY_CODE.get(b); if (!o) { console.log(`THIẾU @${b} ${n}`); bad++; } else if (o.ref !== n) { console.log(`KHÁC @${b}: bảng "${o.ref}", đặc tả "${n}"`); bad++; } }
for (const o of BM.OPS) if (!spec.has(o.code)) { console.log(`THỪA @${o.code} ${o.ref}`); bad++; }
console.log(bad ? `${bad} chỗ lệch` : `Khớp: ${spec.size} mã lệnh, đúng byte và đúng tên`);
process.exit(bad ? 1 : 0);
