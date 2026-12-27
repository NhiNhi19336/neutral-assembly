// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Cố ý làm hỏng nguồn từng chỗ một rồi chạy bộ thử: lần nào bộ thử cũng phải báo đỏ.
// Plant one fault at a time in the source and run the tests: they must turn red every time.
//   node tu-ghep/pha.js
"use strict";
const fs = require("fs"), os = require("os"), path = require("path"), cp = require("child_process"), { tao } = require("./tao.js");
const LOI = [                                                        // [tên, đoạn gốc, đoạn hỏng]; ATX_CHON=chữ chỉ chạy lỗi có chữ đó / runs only matching faults
  ["LEB có dấu lệch một", "while x + 64 >= 128", "while x + 64 > 128"],
  ["LEB không dấu lệch một", "while x >= 128 { put(b, x | 128)", "while x > 128 { put(b, x | 128)"],
  ["nhận UTF-8 viết thừa", "v >= 0x800 && v - 0xD800", "v >= 0x400 && v - 0xD800"],
  ["hòa không về số chẵn", "(rest | m as i32 & 1)", "(rest | 1)"],
  ["quên phần chữ số bị bỏ", "rest |= u8[DIGITS + nd] != 0;", "rest |= 0;"],
  ["số dưới chuẩn lệch một", "k = 1 - bias - e;", "k = 2 - bias - e;"],
  ["i32 nhỏ nhất bị từ chối", "v > (max >> 1) + 1", "v > (max >> 1)"],
  ["số quá 64 bit không báo", "big |= v >", "big |= v == 1 && v >"],
  ["dấu cùng hạng bị đảo", "- 1)]) > h", "- 1)]) >= h"],
  ["ghép qua dấu chặn", "|| prev < h)", "|| prev <= h)"],
  ["Hangul thiếu âm cuối", "b - 0x11A8 < 27", "b - 0x11A8 < 26"],
  ["thiếu một khoảng trắng Unicode", "v == 0xE2819F ||", ""],
  ["làn không kiểm", "if v >= 16 >> x", "if v > 16 >> x"],
  ["căn lề không kiểm", "if align > natural", "if align > natural + 1"],
  ["biến cùng kiểu không gộp", "if type != last_type {", "if type != last_type || n > 1 {"],
  ["quên phần đếm dữ liệu", "need_data = 1; if k", "if k"],
  ["đoạn ngoài khoảng không báo", "pass == 2 && v >= total", "pass == 2 && v > total"],
  ["@210 không kiểm khai báo", "if !u8[DECL + u32[i]]", "if 0"],
  ["tên trùng không báo", "if u32[s] { fail(", "if 0 { fail("],
  ["chữ ký WASI không so", "if !same(s, u8[q + 1], sig_p, sig_n)", "if 0"],
  ["gói: bỏ mất phần viết dính", "puts(TXT, p + n, e - p - n);", ""],
  ["sai số dòng", "line += 1; split", "line += 2; split"],
];
const d = fs.mkdtempSync(path.join(os.tmpdir(), "pha-")), goc = fs.readFileSync, viec = [...LOI.entries()].filter(([, l]) => l[0].includes(process.env.ATX_CHON || "")), tong = viec.length;
let lot = 0;
async function lam() {
  for (let v; (v = viec.shift());) {
    const [i, [ten, a, b]] = v, f = path.join(d, i + ".lenh"); let thay = 0;
    fs.readFileSync = (p, ...r) => { const s = goc(p, ...r); if (!/\.mam$/.test(p)) return s; thay += s.split(a).length - 1; return s.replace(a, () => b); };
    try { fs.writeFileSync(f, tao()); } finally { fs.readFileSync = goc; }
    if (thay !== 1) throw new Error(`"${ten}": tìm thấy ${thay} chỗ, cần đúng 1`);
    const ra = await new Promise(ok => cp.execFile(process.execPath, ["--test", "--test-reporter=tap", path.join(__dirname, "tu-ghep.test.js")], { env: { ...process.env, ATX_LENH: f, ATX_NHANH: "1", ATX_RUST: "" }, maxBuffer: 1 << 28, timeout: 120000 }, (e, s) => ok(e && e.killed ? "not ok 1 - treo quá 120 giây" : s)));
    const do_ = [...ra.matchAll(/^not ok \d+ - ([^/\n]*)/gm)].map(m => m[1].trim());
    if (!do_.length) lot++;
    console.log(`${do_.length ? "bắt được" : "LỌT     "}  ${ten}  <- ${do_.join("; ")}`);
  }
}
Promise.all(Array.from({ length: Math.min(4, os.cpus().length) }, lam)).then(() => { fs.rmSync(d, { recursive: true }); console.log(`${tong - lot}/${tong} chỗ hỏng bị bắt`); process.exit(lot ? 1 : 0); });
