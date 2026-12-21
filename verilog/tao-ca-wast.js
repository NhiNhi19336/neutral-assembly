// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Lấy ca thử từ các tệp .wast của bộ thử chính thức WebAssembly (Apache-2.0), ghi ra verilog/ca-wast.json.
// Extract cases from official WebAssembly testsuite .wast files (Apache-2.0) into verilog/ca-wast.json.
//
//   node verilog/tao-ca-wast.js <thư mục testsuite ở commit ghim / testsuite dir at the pinned commit> > verilog/ca-wast.json
//
// Cần wast2json của WABT (gói Ubuntu 24.04 wabt 1.0.34, ghim phiên bản). Mỗi tệp .wast được tách thành từng nhóm
// "một mô-đun + các assert_return, assert_trap theo sau"; nhóm nào WABT 1.0.34 không đọc được (đề xuất mới như GC)
// thì bỏ cả nhóm, ghi lý do và số ca bỏ. Chỉ giữ lời gọi hàm của mô-đun vừa khai, đối số và kết quả là i32 hoặc i64.
// Needs WABT's wast2json (Ubuntu 24.04 package wabt 1.0.34, pinned). Each .wast file is split into groups "one module +
// the assert_return, assert_trap that follow"; a group WABT 1.0.34 cannot read (newer proposals such as GC) is dropped
// whole, with the reason and the number of cases. Only calls into the current module with i32/i64 values are kept.
"use strict";
const fs = require("fs"), os = require("os"), path = require("path"), cp = require("child_process");
const COMMIT = "8e2554a5363cfc97c12b99604cde12bd04c4e11c";
const FILES = ["br_table.wast", "call_indirect.wast", "i64.wast"];
const TRAP = { "integer divide by zero": 2, "integer overflow": 3, "unreachable": 1, "out of bounds memory access": 4,
  "undefined element": 8, "uninitialized element": 10, "indirect call type mismatch": 10 };

// Tách các dạng ngoài cùng, bỏ chú thích; giữ chuỗi nguyên / split top-level forms, drop comments, keep strings intact
function forms(text) {
  const out = []; let i = 0, depth = 0, start = -1;
  while (i < text.length) {
    const c = text[i];
    if (c === ";" && text[i + 1] === ";") { while (i < text.length && text[i] !== "\n") i++; continue; }
    if (c === "(" && text[i + 1] === ";") { let d = 1; i += 2; while (i < text.length && d) { if (text[i] === "(" && text[i + 1] === ";") { d++; i += 2; } else if (text[i] === ";" && text[i + 1] === ")") { d--; i += 2; } else i++; } continue; }
    if (c === '"') { i++; while (i < text.length && text[i] !== '"') i += text[i] === "\\" ? 2 : 1; i++; continue; }
    if (c === "(") { if (depth++ === 0) start = i; }
    else if (c === ")") { if (--depth === 0) out.push(text.slice(start, i + 1)); }
    i++;
  }
  return out;
}
const head = f => (f.match(/^\(\s*([\w.]+)/) || [])[1];
const OKT = new Set(["i32", "i64"]);
function main(dir) {
  const r = { nguon: `https://github.com/WebAssembly/testsuite/tree/${COMMIT}`, giay_phep: "Apache-2.0 (WebAssembly testsuite)",
    cong_cu: "wast2json (WABT 1.0.34, Ubuntu 24.04)", nhom: [], bo_qua: {} };
  const skip = (why, n = 1) => { r.bo_qua[why] = (r.bo_qua[why] || 0) + n; };
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "atx-wast-"));
  try {
    for (const file of FILES) {
      const groups = [];
      for (const f of forms(fs.readFileSync(path.join(dir, file), "utf8"))) {
        const h = head(f);
        if (h === "module") groups.push({ mod: f, asserts: [] });
        else if (h === "assert_return" || h === "assert_trap") {
          if (!groups.length) { skip("assert trước mọi mô-đun / assert before any module"); continue; }
          if (/^\(\s*assert_\w+\s+\(\s*invoke\s+\$/.test(f)) { skip("gọi mô-đun có tên / invoke on a named module"); continue; }
          if (!/^\(\s*assert_\w+\s+\(\s*invoke\s/.test(f)) { skip(`${h} không phải invoke / not an invoke`); continue; }
          groups[groups.length - 1].asserts.push(f);
        } else skip(`${h} (kiểm bộ đọc, kiểm hợp lệ, liên kết: không phải lõi / not the core)`);
      }
      groups.forEach((g, gi) => {
        if (!g.asserts.length) return;
        const base = path.join(tmp, `${file}-${gi}`);
        const run = (mod, asserts) => {
          fs.writeFileSync(base + ".wast", mod + "\n" + asserts.join("\n") + "\n");
          return cp.spawnSync("wast2json", [base + ".wast", "-o", base + ".json"], { encoding: "utf8" }).status === 0;
        };
        if (!run(g.mod, g.asserts)) {
          // Lần hai: bỏ những trường của mô-đun viết bằng kiểu tham chiếu có kiểu "(ref ...)" (WABT 1.0.34 chưa đọc), bỏ ca gọi
          // hàm xuất từ các trường đó. Mọi trường khác giữ nguyên. Second try: drop the module fields written with typed
          // references "(ref ...)" (not read by WABT 1.0.34) and the cases calling their exports; every other field is kept.
          const inner = g.mod.replace(/^\(\s*module(\s+\$[^\s()]+)?/, "").slice(0, -1);
          const fields = forms(inner), bad = fields.filter(x => /\(ref\s/.test(x));
          const gone = new Set(bad.flatMap(x => [...x.matchAll(/\(export\s+"([^"]+)"\)/g)].map(m => m[1])));
          const keep = g.asserts.filter(a => !gone.has((a.match(/\(\s*invoke\s+"([^"]+)"/) || [])[1]));
          if (!bad.length || !run("(module\n" + fields.filter(x => !bad.includes(x)).join("\n") + "\n)", keep)) {
            skip("WABT 1.0.34 không đọc được mô-đun (đề xuất mới) / WABT 1.0.34 cannot read the module (newer proposal)", g.asserts.length); return;
          }
          skip(`bỏ ${bad.length} trường dùng "(ref ...)" mà WABT 1.0.34 chưa đọc, cùng ca gọi chúng / dropped fields using "(ref ...)" and their cases (${file})`, g.asserts.length - keep.length);
        }
        const j = JSON.parse(fs.readFileSync(base + ".json", "utf8"));
        const m = j.commands.find(c => c.type === "module");
        if (!m || m.module_type === "text") { skip("mô-đun không đọc được / module not read", g.asserts.length); return; }
        const ca = [];
        for (const c of j.commands) {
          if (c.type === "module") continue;
          const a = c.action;
          if (!a || a.type !== "invoke") { skip("không phải invoke / not an invoke"); continue; }
          const args = a.args, exp = c.expected || [];
          if (!args.every(x => OKT.has(x.type)) || !exp.every(x => OKT.has(x.type) && /^\d+$/.test(x.value))) { skip("đối số hay kết quả không phải i32, i64 / values not i32, i64"); continue; }
          const one = { tep: file, ham: a.field, args: args.map(x => x.type + ":" + x.value) };
          if (c.type === "assert_return") { if (exp.length > 1) { skip("nhiều kết quả / multiple results"); continue; } one.kq = exp.length ? exp[0].type + ":" + exp[0].value : null; }
          else if (c.type === "assert_trap") { if (!TRAP[c.text]) { skip(`bẫy "${c.text}" / trap`); continue; } one.bay = TRAP[c.text]; }
          else { skip(c.type); continue; }
          ca.push(one);
        }
        if (ca.length) r.nhom.push({ tep: file, stt: gi, wasm: fs.readFileSync(path.join(tmp, m.filename)).toString("hex"), ca });
      });
    }
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  return r;
}
const r = main(process.argv[2]);
process.stdout.write(JSON.stringify(r, null, 0).replace(/\},\{"tep"/g, '},\n{"tep"') + "\n");
