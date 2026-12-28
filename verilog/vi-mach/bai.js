// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Bài thử vừa lõi cỡ nhỏ: mỗi phép i32, i64 một bài, nạp và ghi bộ nhớ, call_indirect, và từng hàm của verilog/bai/ kèm hàm nó gọi.
// Tests that fit a small core: one program per integer op, loads and stores, call_indirect, and each function of verilog/bai/.
"use strict";
const fs = require("fs"), path = require("path");
const { assemble } = require("../../src/ghep.js"), { load } = require("../nap.js"), { runNode } = require("../chay.js"), { kiemVua } = require("../fpga/may-chu.js");

const BIEN = [["0", "0"], ["1", "-1"], ["-2147483648", "-1"], ["2147483647", "2"], ["305419896", "33"], ["-7", "3"], ["100", "-7"], ["255", "0"], ["-86", "8"]];
// Cổng nạp chỉ 32 bit, nên phép i64 nhận mỗi vế bằng hai nửa / the load port is 32 bits wide, so i64 operands come as two halves
const ghep64 = i => `@32 ${i} @173 @66 32 @134 @32 ${i + 1} @173 @132`;
function moiPhep() {
  const ra = [], them = (o, vao, ngoi, kq) => {
    const src = vao === 127 ? `@0:1 p${o} 127 127 : ${kq}\n@32 0 ${ngoi === 2 ? "@32 1 " : ""}@${o}\n@11\n`
      : `@0:1 p${o} 127 127 127 127 : ${kq}\n${ghep64(0)} ${ngoi === 2 ? ghep64(2) + " " : ""}@${o}\n@11\n`;
    const calls = vao === 127 ? BIEN : BIEN.flatMap(([a, b], i) => [["0", a, "0", b], [a, b, b, a], [b, a, ...BIEN[(i + 4) % BIEN.length]]]);
    ra.push({ ten: `phép / op @${o}`, src, calls: calls.map(args => ({ ham: "p" + o, args })) });
  };
  for (let o = 69; o <= 90; o++) them(o, o < 80 ? 127 : 126, o === 69 || o === 80 ? 1 : 2, 127);
  for (let o = 103; o <= 120; o++) them(o, 127, o < 106 ? 1 : 2, 127);
  for (let o = 121; o <= 138; o++) them(o, 126, o < 124 ? 1 : 2, 126);
  them(167, 126, 1, 127); them(172, 127, 1, 126); them(173, 127, 1, 126);
  for (const o of [192, 193]) them(o, 127, 1, 127);
  for (const o of [194, 195, 196]) them(o, 126, 1, 126);
  return ra;
}
const DIA = [["0", "-2"], ["3", "305419896"], ["40", "-2147483648"], ["65536", "1"], ["-1", "1"]];
const NAP_GHI = [[127, 54, 40], [127, 58, 44], [127, 58, 45], [127, 59, 46], [127, 59, 47], [126, 55, 41], [126, 60, 48], [126, 60, 49], [126, 61, 50], [126, 61, 51], [126, 62, 52], [126, 62, 53]]
  .map(([t, ghi, nap]) => ({ ten: `ghi @${ghi}, nạp @${nap}`, calls: DIA.map(args => ({ ham: "f", args })),
    src: `@0:5 1\n@0:1 f 127 127 : ${t}\n@32 0 @32 1 ${t === 126 ? "@172 @66 1000003 @126 " : ""}@${ghi} 0 4 @32 0 @${nap} 0 4\n@11\n` }));
const BANG = { ten: "call_indirect", calls: ["0", "1", "2", "4", "-1"].map(o => ({ ham: "goi", args: [o, "7"] })),
  src: "@0:4 4\n@0:1 -nhan3 127 : 127\n@32 0 @65 3 @108\n@11\n@0:1 -cong2 127 127 : 127\n@32 0 @32 1 @106\n@11\n@0:9 0 nhan3 cong2\n@0:1 goi 127 127 : 127\n@32 1 @32 0 @17 127 : 127\n@11\n" };

// Từng hàm có dòng "# goi:" kèm mọi hàm nó gọi, để vừa ROM nhỏ / each function with a "# goi:" line plus its callees, to fit a small ROM
function tachHam() {
  const ra = [], thu = path.join(__dirname, "..", "bai");
  for (const f of fs.readdirSync(thu).sort()) {
    const chu = fs.readFileSync(path.join(thu, f), "utf8"), calls = [...chu.matchAll(/^# goi: (\S+)(.*)$/gm)].map(m => ({ ham: m[1], args: m[2].trim().split(/\s+/).filter(Boolean) }));
    const khoi = chu.replace(/#.*$|^@0:4 .*$/gm, "").split(/^(?=@0:1 )/m), dau = khoi.shift(), ham = new Map(khoi.map(k => [k.match(/^@0:1 -?(\S+)/)[1], k]));
    for (const ten of new Set(calls.map(c => c.ham))) {
      const can = new Set([ten]);
      for (const t of can) for (const m of ham.get(t).matchAll(/@16 (\S+)/g)) can.add(m[1]);
      if ([...can].some(t => /@17 |@0:9/.test(ham.get(t)))) continue;                       // bảng: xem BANG / tables: see BANG
      ra.push({ ten: `${f} ${ten}`, src: dau + [...can].map(t => ham.get(t)).join(""), calls: calls.filter(c => c.ham === ten) });
    }
  }
  return ra;
}
// Bài vừa cỡ ts, kèm kết quả Node; bỏ gì thì ghi lý do. Bộ nhớ của chip chỉ 2^MEM_AW byte: ô ngoài đó mà Node vẫn đọc được thì bỏ ca.
// Programs that fit the sizes ts with Node's results, and what was left out and why.
// gop: nạp qua UART thì chậm, nên gộp chừng ấy phép vào một bài và mỗi phép giữ 3 ca / loading over a UART is slow, so pack that many ops into
// one program and keep 3 calls per op
const gopPhep = (l, n) => l.length ? [{ ten: "gộp / packed " + l.slice(0, n).map(t => t.ten.match(/@\d+/)[0]).join(" "), src: l.slice(0, n).map(t => t.src).join(""), calls: l.slice(0, n).flatMap(t => t.calls.slice(0, 3)) }, ...gopPhep(l.slice(n), n)] : [];
module.exports = function baiNho(ts, gop) {
  const bo = [], bai = [];
  for (const t of [...(gop ? gopPhep(moiPhep(), gop) : moiPhep()), ...NAP_GHI, BANG, ...tachHam()]) {
    const bytes = assemble(t.src).bytes, mod = load(bytes);
    mod.memLimit = Math.min(mod.memLimit, 2 ** ts.MEM_AW);
    const loi = kiemVua(mod, ts).concat(mod.mem.length > mod.memLimit ? "dữ liệu đầu quá bộ nhớ / initial data too large" : []);
    if (loi.length) { bo.push(`${t.ten}: ${loi[0]}`); continue; }
    const calls = t.calls.map(c => { const fn = mod.exports[c.ham], pt = mod.fns[fn].pt;
      return { ten: `${c.ham}(${c.args.join(", ")})`, fn, args: c.args.map((x, i) => BigInt.asUintN(pt[i] === 126 ? 64 : 32, BigInt(x))), node: runNode(bytes, c.ham, c.args, pt) }; });
    const vua = calls.filter(c => c.args.every(x => x >> 32n === 0n));                       // đối số vào qua cổng 32 bit / arguments enter through the 32-bit port
    if (vua.length < calls.length) bo.push(`${t.ten}: ${calls.length - vua.length} ca có đối số quá 32 bit / arguments wider than 32 bits`);
    if (vua.length) bai.push({ ten: t.ten, mod, calls: vua });
  }
  return { bai, bo };
};
