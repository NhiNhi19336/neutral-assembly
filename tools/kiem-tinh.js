// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Kiểm tĩnh thư viện trước khi chạy: tìm chỗ có thể chia 0, tràn khi nhân, đổi kiểu bị bẫy, vòng lặp đụng bộ nhớ mà
// không có điều kiện thoát. Mỗi chỗ tìm thấy phải được sửa, hoặc ghi lý do bằng chú thích "#ok <loại>: <lý do>"
// ở cuối dòng đó, ở dòng ngay trên, hoặc ngay dưới "@0:1" (cả hàm).
// Static check of the library before running: finds possible division by zero, multiplication overflow, trapping
// conversions, and loops that touch memory with no exit condition. Every finding must be fixed or justified with a
// comment "#ok <kind>: <reason>" at the end of that line, on the line just above, or right under "@0:1" (whole function).
// Lý do có "@16 tên" thì hàm phải gọi hàm đó / a reason containing "@16 name" requires the function to call it.
//
// Loại / kinds:  chia0   @109-112, @127-130 với số chia không phải hằng khác 0 / divisor not a nonzero constant
//                nhan    @108, @126 khi không thừa số nào là hằng / neither factor is a constant
//                doikieu @168-171, @174-177 (trunc bẫy khi tràn hay NaN / traps on overflow or NaN)
//                vong    vòng @3 có đọc/ghi bộ nhớ mà không có lối thoát nào (@13, @14, @15, @12 ra ngoài): chỉ dừng khi bẫy
//                        a loop @3 that reads/writes memory with no exit at all (@13, @14, @15, @12 outward): it only stops by trapping
//
// Đây là kiểm theo mẫu, không phải chứng minh: không thấy gì không có nghĩa là không thể sai.
// This is pattern checking, not proof: no findings does not mean no bugs.
//
//   node tools/kiem-tinh.js [tệp.lenh ...]   (mặc định / default: lib/*.lenh)
"use strict";
const fs = require("fs"), path = require("path");

const DIV = new Set([109, 110, 111, 112, 127, 128, 129, 130]);
const MUL = new Set([108, 126]);
const TRUNC = new Set([168, 169, 170, 171, 174, 175, 176, 177]);
const MEM = n => n >= 40 && n <= 62;
const BULK = new Set(["252:8", "252:10", "252:11"]);
const KINDS = ["chia0", "nhan", "doikieu", "vong"];

function scan(text, file) {
  const lines = text.split("\n"), found = [], okUsed = Object.fromEntries(KINDS.map(k => [k, 0]));
  const okOn = i => { const m = []; for (const s of [lines[i] || "", lines[i - 1] || ""]) for (const x of s.matchAll(/#ok\s+(\w+)\s*:\s*\S/g)) m.push(x[1]); return m; };
  let fnName = null, fnOk = [], fnWhy = [], fnLine = 0;
  // ops: { op, imm: [], line } trong hàm hiện tại / in the current function
  let ops = [];
  const finish = () => {
    if (!fnName) return;
    // Lý do nhắc "@16 tên" thì hàm phải gọi thật hàm đó / a reason that cites "@16 name" requires the function to call it
    for (const [why, i] of fnWhy) for (const m of why.matchAll(/@16\s+(\w+)/g))
      if (!ops.some(o => o.op === "16" && o.imm[0] === m[1])) found.push(`${file}:${i + 1} ${fnName}: lý do nhắc @16 ${m[1]} mà hàm không gọi / the reason cites @16 ${m[1]} but the function does not call it`);
    const lineOk = (i, k) => fnOk.includes(k) || okOn(i).includes(k);
    const report = (i, k, why) => { if (lineOk(i, k)) okUsed[k]++; else found.push(`${file}:${i + 1} ${fnName}: ${k}: ${why}`); };
    ops.forEach((o, j) => {
      const prev = ops[j - 1], prev2 = ops[j - 2];
      const isConst = p => p && (p.op === "65" || p.op === "66");
      if (DIV.has(+o.op) && !(isConst(prev) && BigInt(prev.imm[0]) !== 0n))
        report(o.line, "chia0", `@${o.op} chia cho số không phải hằng khác 0 / divisor is not a nonzero constant` + ([109, 127].includes(+o.op) ? "; chia có dấu còn bẫy khi MIN / -1 / signed division also traps on MIN / -1" : ""));
      else if ([109, 127].includes(+o.op) && BigInt(prev.imm[0]) === -1n)
        report(o.line, "chia0", `@${o.op} chia có dấu cho hằng -1: bẫy khi số bị chia là MIN / signed division by the constant -1 traps when the dividend is MIN`);
      if (MUL.has(+o.op) && !isConst(prev) && !(isConst(prev2) && prev && /^(32|34|35)$/.test(prev.op)))
        report(o.line, "nhan", `@${o.op} nhân hai giá trị không hằng, có thể tràn (quay vòng) / multiplies two non-constants, may wrap`);
      if (TRUNC.has(+o.op)) report(o.line, "doikieu", `@${o.op} đổi số thực ra số nguyên, bẫy khi tràn hay NaN / float to int, traps on overflow or NaN`);
    });
    // vòng lặp / loops: tìm khối @3 ... @11 khớp nhau / match @3 ... @11
    const stack = [];
    ops.forEach((o, j) => {
      if (["2", "3", "4"].includes(o.op)) stack.push({ op: o.op, start: j });
      else if (o.op === "11" && stack.length) {
        const b = stack.pop();
        if (b.op !== "3") return;
        const body = ops.slice(b.start + 1, j);
        const touches = body.some(x => MEM(+x.op) || BULK.has(x.op));
        // lối thoát: @13/@14 (nhảy có điều kiện), @15 (trả về), @12 n với n >= 1 (ra khỏi vòng) / exits: conditional branch, return, br out
        // @12 n chỉ ra khỏi vòng khi n lớn hơn số khối đang mở bên trong vòng ở chỗ đó / br n leaves the loop only when n exceeds the blocks open inside it there
        let depth = 0, guarded = false;
        for (const x of body) {
          if (["2", "3", "4"].includes(x.op)) depth++;
          else if (x.op === "11") depth--;
          else if (x.op === "13" || x.op === "14" || x.op === "15" || (x.op === "12" && Number(x.imm[0]) > depth)) { guarded = true; break; }
        }
        if (touches && !guarded) report(ops[b.start].line, "vong", "vòng lặp đụng bộ nhớ mà không có lối thoát, chỉ dừng khi bẫy / loop touches memory with no exit, stops only by trapping");
      }
    });
  };
  lines.forEach((raw, i) => {
    const f = raw.match(/^@0:1\s+-?([A-Za-z_]\w*)/);
    if (f) { finish(); fnName = f[1]; fnLine = i; fnOk = []; fnWhy = []; ops = []; return; }
    if (!fnName) return;
    if (/^\s*#/.test(raw)) { if (i - fnLine <= 12 && ops.length === 0) for (const x of raw.matchAll(/#ok\s+(\w+)\s*:\s*(.*)$/g)) { fnOk.push(x[1]); fnWhy.push([x[2], i]); } return; }
    const code = raw.replace(/#.*$/, "");
    if (/^@0:/.test(code.trim())) return;
    for (const tok of code.trim().split(/\s+/).filter(Boolean)) {
      if (tok.startsWith("@")) ops.push({ op: tok.slice(1), imm: [], line: i });
      else if (ops.length) ops[ops.length - 1].imm.push(tok);
    }
  });
  finish();
  lines.forEach((l, i) => { for (const x of l.matchAll(/#ok\s+(\w+)/g)) if (!KINDS.includes(x[1])) found.push(`${file}:${i + 1}: loại lạ / unknown kind ${x[1]}`); });
  return { found, okUsed };
}
module.exports = { scan, KINDS };

if (require.main === module) {
  const ROOT = path.join(__dirname, "..");
  const files = process.argv.slice(2).length ? process.argv.slice(2) : fs.readdirSync(path.join(ROOT, "lib")).filter(f => f.endsWith(".lenh")).sort().map(f => path.join(ROOT, "lib", f));
  let all = [], ok = Object.fromEntries(KINDS.map(k => [k, 0]));
  for (const f of files) {
    const r = scan(fs.readFileSync(f, "utf8"), path.relative(ROOT, f));
    all = all.concat(r.found); for (const k of KINDS) ok[k] += r.okUsed[k];
  }
  console.log(`kiểm tĩnh / static check: ${files.length} tệp; đã ghi lý do / justified: ${KINDS.map(k => `${k} ${ok[k]}`).join(", ")}; chưa xử lý / open: ${all.length}`);
  if (all.length) { console.error("✗ " + all.join("\n✗ ")); process.exit(1); }
}
