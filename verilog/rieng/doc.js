// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Phần chung của cat.js và dich.js: đọc tệp .lenh hoặc .wasm, tách thân hàm thành dãy lệnh {o: mã lệnh, v: toán hạng}.
// Shared by cat.js and dich.js: read a .lenh or .wasm file, split a function body into ops {o: opcode, v: immediates}.
"use strict";
const fs = require("fs"), path = require("path");
const { assemble } = require("../../src/ghep.js"), { parse } = require("../../src/arm64.js");
const { readUleb, readSleb } = require("../../src/leb.js"), { ikind } = require("../nap.js");
const I32 = 0x7f, I64 = 0x7e;

function docTep(tep) {
  const b = fs.readFileSync(tep);
  if (b[0] === 0) return Uint8Array.from(b);
  return assemble(b.toString("utf8"), { readFile: t => fs.readFileSync(path.resolve(path.dirname(tep), t), "utf8") }).bytes;
}
function docLenh(bytes, m, f) {
  const c = m.codes[f], ra = []; let p = c.start;
  const u = () => { const [v, q] = readUleb(bytes, p); p = q; return Number(v); };
  while (p < c.end) {
    const o = bytes[p++], k = ikind(o), v = [];
    if (k === 7) throw new Error(`hàm ${f}: @${o} ngoài tập / function ${f}: @${o} is outside the subset`);
    if (k === 1) v.push(u());
    else if (k === 2) { const [x, q] = readSleb(bytes, p, o === 0x41 ? 32 : 64); p = q; v.push(BigInt(x)); }
    else if (k === 3) v.push(bytes[p++]);
    else if (k === 4) v.push(u(), u());
    else if (k === 5) for (let n = u() + 1; n--;) v.push(u());
    ra.push({ o, v });
  }
  return ra;
}
// Số của hàm xuất tên ten / the index of the function exported as ten
function timHam(m, ten) {
  const e = m.exports.find(x => x.kind === 0 && x.name === ten);
  if (!e) throw new Error(`không có hàm xuất "${ten}" / no exported function "${ten}"; có / there are: ${m.exports.filter(x => x.kind === 0).map(x => x.name).join(", ")}`);
  return e.index;
}
module.exports = { docTep, docLenh, timHam, parse, I32, I64 };
