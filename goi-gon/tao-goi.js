// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Sinh gói ký hiệu gọn: quy tắc ngắn áp lên tên trong đặc tả, chỉ liệt kê ngoại lệ. Tên đã khóa không đổi, chỉ thêm.
// Generate the compact-symbol pack: short rules over the spec names, only exceptions listed. Locked names never change.
// Chạy / run: node goi-gon/tao-goi.js > goi-gon/gon.json
//             node goi-gon/tao-goi.js bang > goi-gon/BANG.md
"use strict";
const BM = require("../src/bang-ma.js");
const { packSkeleton } = require("../src/goi.js");

// Khai báo / declarations
const DECL = { "@0:1": "f", "@0:2": "l", "@0:3": "imp", "@0:4": "t", "@0:5": "m", "@0:6": "g", "@0:7": "exp", "@0:8": "start",
  "@0:9": "e", "@0:9:1": "e.p", "@0:9:2": "e.t", "@0:9:3": "e.d", "@0:9:4": "e.x", "@0:9:5": "e.px", "@0:9:6": "e.tx", "@0:9:7": "e.dx",
  "@0:11": "d", "@0:11:1": "d.p", "@0:11:2": "d.m", "@0:12": "d.n" };

// Lệnh không theo khuôn "kiểu.phép" / instructions outside the "type.operation" pattern
const PLAIN = { "unreachable": "trap", "nop": "nop", "block": "blk", "loop": "loop", "if": "if", "else": "else", "end": "end",
  "br": "br", "br_if": "brif", "br_table": "brt", "return": "ret", "call": "call", "call_indirect": "calli", "drop": "drop", "select": "sel",
  "local.get": "l.g", "local.set": "l.s", "local.tee": "l.t", "global.get": "g.g", "global.set": "g.s", "table.get": "t.g", "table.set": "t.s",
  "ref.null": "r.null", "ref.is_null": "r.isnull", "ref.func": "r.f", "elem.drop": "e.drop", "data.drop": "d.drop" };
for (const [k, w] of [["memory", "m"], ["table", "t"]]) for (const p of ["size", "grow", "init", "copy", "fill"]) PLAIN[`${k}.${p}`] = `${w}.${p}`;

// Kiểu: số nguyên là n, số thực là f, vectơ là v / integers are n, reals are f, vectors are v
const type = t => t.replace(/^i(?=\d)/, "n").replace(/^v128$/, "v");
// Phép tính viết bằng dấu / operations written as symbols
const SYM = { add: "+", sub: "-", mul: "*", div: "/", rem: "%", and: "&", or: "|", xor: "^", not: "~", andnot: "&~", shl: "<<", shr: ">>",
  eqz: "==0", eq: "==", ne: "!=", lt: "<", gt: ">", le: "<=", ge: ">=" };
// Phép viết bằng chữ ngắn / operations written as short words
const WORD = { const: "c", load: "ld", store: "st", rotl: "rol", rotr: "ror", clz: "clz", ctz: "ctz", popcnt: "cnt", abs: "abs", neg: "neg",
  ceil: "ceil", floor: "floor", trunc: "trunc", nearest: "near", sqrt: "sqrt", min: "min", max: "max", pmin: "pmin", pmax: "pmax", copysign: "cpsgn",
  avgr: "avg", bitselect: "sel", any_true: "any", all_true: "all", bitmask: "mask", splat: "spl", shuffle: "shuf", swizzle: "swiz",
  extract_lane: "g", replace_lane: "s", add_sat: "+sat", sub_sat: "-sat", q15mulr_sat: "*q15sat" };
// Đổi kiểu: đích.phép.nguồn / conversions: target.operation.source
const CONV = { wrap: "wrap", extend: "ext", trunc: "trunc", trunc_sat: "sat", convert: "cvt", demote: "dem", promote: "pro", reinterpret: "bits",
  narrow: "nar", dot: "dot", extend_low: "extlo", extend_high: "exthi", convert_low: "cvtlo", promote_low: "prolo",
  extmul_low: "*lo", extmul_high: "*hi", extadd_pairwise: "+pair" };

// s = có dấu, u = không dấu, luôn đứng cuối. Sau chữ cái thì thêm "_" cho khỏi dính. / s signed, u unsigned, always last; "_" after a letter.
const sign = (w, s) => !s ? w : /[a-z]$/.test(w) ? `${w}_${s}` : w + s;

function name(op) {
  if (op.code === 0x1C) return "sel.t";                       // select có ghi kiểu / typed select
  if (PLAIN[op.ref]) return PLAIN[op.ref];
  let [t, p] = op.ref.split("."), s = "", zero = "", m;
  t = type(t);
  if (p.endsWith("_zero")) { zero = "z"; p = p.slice(0, -5); }
  if ((m = p.match(/_([su])$/))) { s = m[1]; p = p.slice(0, -2); }
  if (SYM[p]) return `${t}.${sign(SYM[p], s)}`;
  if (WORD[p]) return `${t}.${sign(WORD[p], s)}`;
  if ((m = p.match(/^(load|store)(\d+(?:x\d+)?)(?:_(splat|lane))?$/)))
    return `${t}.${sign(WORD[m[1]] + m[2] + ({ splat: "spl", lane: "ln" }[m[3]] || "") + zero, s)}`;
  if ((m = p.match(/^extend(\d+)$/))) return `${t}.${sign("ext" + m[1], s)}`;
  if ((m = p.match(/^(.+)_([if]\d+(?:x\d+)?)$/)) && CONV[m[1]]) return `${t}.${CONV[m[1]]}.${sign(type(m[2]) + zero, s)}`;
  throw new Error(`Chưa có quy tắc cho / no rule for ${op.at} ${op.ref}`);
}

const pack = { ...packSkeleton("Ký hiệu gọn / compact symbols"), dau: "@" };
Object.assign(pack.ma, DECL);
for (const o of BM.OPS) pack.ma[o.at] = name(o);

if (process.argv[2] !== "bang") process.stdout.write(JSON.stringify(pack, null, 1) + "\n");
else {
  const ref = require("../goi/tham-chieu.json").ma, nhom = new Map();
  for (const [k, w] of Object.entries(pack.ma)) {
    const n = k.startsWith("@0:") ? "Khai báo / Declarations" : (w.match(/^([nf]\d+(x\d+)?|v)(?=\.)/) || ["Lệnh chung / General"])[0];
    nhom.set(n, (nhom.get(n) || "") + `${("@" + w).padEnd(22)}${k.padEnd(10)}${ref[k]}\n`);
  }
  process.stdout.write(`# Bảng ký hiệu gọn / Compact symbol table\n\n${BM.OPS.length} lệnh / instructions, ${Object.keys(DECL).length} khai báo / declarations.\n`
    + [...nhom].map(([n, t]) => `\n## ${n}\n\n\`\`\`\n${t}\`\`\`\n`).join(""));
}
