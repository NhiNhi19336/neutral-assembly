// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Cố ý làm hỏng nguồn từng chỗ một rồi chạy bộ thử: lần nào bộ thử cũng phải báo đỏ.
// Plant one fault at a time in the source and run the tests: they must turn red every time.
//   node tu-dich/pha.js [chip]                    ATX_CHON=chữ: chỉ lỗi có chữ đó / only faults whose name contains it
"use strict";
const fs = require("fs"), os = require("os"), path = require("path"), cp = require("child_process"), { tao } = require("./tao.js");
const LOI = {                                                      // [tên, đoạn gốc, đoạn hỏng]
  chung: [                                                         // phần dùng chung, thử ở mọi chip / shared code, tried on every chip
    ["LEB dài quá vẫn nhận", "if s >= bits { bad(); }", "if s >= bits + 7 { bad(); }"],
    ["LEB thừa bit không báo", "else { if v >> (bits as i64) != 0 { bad(); } }", ""],
    ["thứ tự phần không kiểm", "|| k <= seen", ""],
    ["tên xuất trùng không báo", "if same(np, nl, u32[EXP + 8 * j], u32[EXP + 8 * j + 4]) { bad(); }", ""],
    ["kiểu ngăn xếp không so", "if v && t && v != t { mismatch(); }", ""],
    ["thừa giá trị cuối khối", "if h != u32[ct + C_H] { mismatch(); }", ""],
    ["if thiếu else không so kiểu", "if kind == 3 { if !same(", "if kind == 9 { if !same("],
    ["br_table không so số giá trị", "if i { same_carried(f, g); }", ""],
    ["căn lề không kiểm", "if num() > (u8[s + 6] & 15)", "if num() > 15"],
    ["ref.func chưa khai vẫn nhận", "if !u8[DECL + f] {", "if 0 {"],
    ["quên đo ngăn xếp khi gọi", "grow(h + u32[y + 8]);", ""],
    ["nhảy về loop như block", "if u32[f] == 2 { a_jump(u32[f + C_LAB2]); }", "if 0 { }"],
    ["chép giá trị mang theo lệch", "a_move(from + i, to + i)", "a_move(from + i, to)"],
    [".bss sai trang", "base_bss = base_data + n_data + room_bss - 1 & 0 - room_bss;", "base_bss = base_data + n_data + 15 & 0 - 16;"],
  ],
  simd: [                                                          // chỉ chip có SIMD / chips with SIMD only
    ["làn không kiểm", "if l << g > 15", "if l << g > 31"],
    ["ô rộng không làm lại", "if wide && !wide_now {", "if 0 {"],
  ],
  x64: [
    ["độ lệch lớn dùng số có dấu", "if v < 0x80000000 { w(\"    add rax", "if v < 0x100000000 { w(\"    add rax"],
    ["hằng 16 byte trùng", "if u32[q] == i && u64[q + 8] == a && u64[q + 16] == b { return; }", ""],
    ["nhảy ngắn tới 128", "- 2 + 128 > 255", "- 2 + 128 > 256"],
    ["nới một lượt", "u32[j + 12] = n; again = 1;", "u32[j + 12] = n;"],
    ["rsp thiếu SIB", "if (b & 7) == 4 { code(0x24); }", "if b == 4 { code(0x24); }"],
    ["rbp không độ lệch", "if !d && (b & 7) != 5", "if !d && b != 5"],
    ["số 1 byte lệch biên", "return v + 128 < 256; }", "return v + 128 < 255; }"],
    ["số theo sau quên trừ", "d - 4 - tail)", "d - 4)"],
    ["thanh ghi byte thiếu REX", "&& u32[o + O_REG] - 4 < 4;", "&& u32[o + O_REG] - 4 < 2;"],
    ["PE: tên không xếp", "return u8[p + i] < u8[r + i];", "return 0;"],
    ["PE: .reloc một khối", "if (v & 0 - 4096) != page {", "if page == ANY {"],
  ],
  arm64: [
    ["hằng: quên nửa bằng 0 cuối", "if k != 0 || first && s + 16 == bits {", "if k != 0 || s == 0 {"],
    ["độ lệch 4096 vẫn để trong lệnh", "if v < 4096 { w(\"    add x10", "if v < 4097 { w(\"    add x10"],
    ["br_table quá 4096", "if i < 4096 {", "if i < 8192 {"],
    ["khung hàm quá to vẫn nhận", "if frame > 32760 ||", "if frame > 40000 ||"],
    ["khung rộng quá to vẫn nhận", "frame > 16368", "frame > 16384"],
    ["quá nhiều biến toàn cục", "if (S * n_glb) > 32768 {", "if 0 {"],
    ["ô rộng gọi thẳng hàm nhập", "ins(\"bl f\"); if S == 16 && f < n_imp", "ins(\"bl f\"); if 0"],
    ["adrp sai trang", "d = (v >> 12) - (v - d >> 12);", "d = d >> 12;"],
    ["adrp + add rút gọn bừa", "if !u32[u32[f + 8] + 12] && g", "if g"],
    ["quên rút gọn adrp + add", "if u32[g + 16] == F_LO12 &&", "if 0 &&"],
    ["lo12 của str lệch", "x = x | (v & 4095) << 7;", "x = x | (v & 4095) << 10;"],
    ["nhảy có điều kiện lệch chỗ", "x = x | distance(d, 21) << 5;", "x = x | distance(d, 21) << 4;"],
    ["số ngoài tầm vẫn nhận", "if v - lo > u32[f + 12] - lo ||", "if 0 ||"],
    ["số âm không đổi dấu", "if u8[f + 4] { v = 0 - v; }", ""],
    ["bội 4096 không chia", "mix('K'); v = v >> 12;", "mix('K');"],
    ["nhãn số không đặt lại", "u32[k] = s; u32[k + 4] = 0;", "u32[k] = s;"],
    ["hệ tám đọc như hệ mười", "v = v << 3 |", "v = v * 10 +"],
  ],
  riscv64: [
    ["li: quên cách bỏ số 0 cuối", "if m + 1 < n || fits(u, 6) {", "if 0 {"],
    ["li: quên cách cộng 1 rồi trừ lại", "if low && (v as i32 & 0x1800) == 0x1000 {", "if 0 {"],
    ["li: quên cách đảo bit", "else if n > 3 {", "else if 0 {"],
    ["li: quên cách bỏ số 0 đầu", "if v >> 63 == 0 { n = without_zeros(v, n, BEST); }", "if v >> 63 == 0 { }"],
    ["auipc không làm tròn", "d + 0x800 & 0xFFFFF000", "d & 0xFFFFF000"],
    ["nhảy có điều kiện không nới", "if d + 4096 > 8190 { return 4; }", ""],
    ["nhảy có điều kiện lệch mốc 4 KB", "if d + 4096 > 8190 {", "if d + 4096 > 8192 {"],
    ["nới một lượt", "u32[j + 12] = n; again = 1;", "u32[j + 12] = n;"],
    ["ô xa lệch mốc 2 047", "off + 4 * pair > 2047", "off + 4 * pair > 2048"],
    ["khung hàm lệch mốc 2 048", "if frame <= 2048", "if frame < 2048"],
    ["SIMD lọt", "functions();\n  if wide { no_simd(); }", "functions();"],
    ["nhãn .Lr sai số dòng", "set(1, lines_so_far() as i64);", "set(1, 300);"],
    [".data không đồng dư trong tệp", "o_data += base_data - o_data & room_bss - 1;", "o_data = o_data + 15 & 0 - 16;"],
    ["số ở xa đè tham số của khuôn", "ins(\"li t6, \"); dec(off as i64); puts(TXT, \"\\n", "set(0, off as i64); ins(\"li t6, \"); dec(off as i64); puts(TXT, \"\\n"],
  ],
};
const chip = process.argv[2] || "x64", d = fs.mkdtempSync(path.join(os.tmpdir(), "pha-")), goc = fs.readFileSync;
const viec = [...LOI.chung, ...(chip === "riscv64" ? [] : LOI.simd), ...LOI[chip]].entries().toArray().filter(([, l]) => l[0].includes(process.env.ATX_CHON || "")), tong = viec.length;
let lot = 0;
async function lam() {
  for (let v; (v = viec.shift());) {
    const [i, [ten, a, b]] = v, f = path.join(d, i + ".lenh"); let thay = 0;
    fs.readFileSync = (p, ...r) => { const s = goc(p, ...r); if (!/\.mam$/.test(p)) return s; thay += s.split(a).length - 1; return s.replace(a, () => b); };
    try { fs.writeFileSync(f, tao(chip)); } finally { fs.readFileSync = goc; }
    if (thay !== 1) throw new Error(`"${ten}": tìm thấy ${thay} chỗ, cần đúng 1`);
    const ra = await new Promise(ok => cp.execFile(process.execPath, ["--test", "--test-reporter=tap", path.join(__dirname, "tu-dich.test.js")], { env: { ...process.env, ATX_LENH: f, ATX_CHIP: chip, ATX_GIAY: "3" }, maxBuffer: 1 << 28, timeout: 120000 }, (e, s) => ok(e && e.killed ? "not ok 1 - treo quá 120 giây" : s)));
    const do_ = [...ra.matchAll(/^ *not ok \d+ - ([^/\n]*)/gm)].map(m => m[1].trim()).filter(x => !x.endsWith(".js"));
    if (!do_.length) lot++;
    console.log(`${do_.length ? "bắt được" : "LỌT     "}  ${ten}  <- ${[...new Set(do_)].join("; ")}`);
  }
}
Promise.all(Array.from({ length: Math.min(4, os.cpus().length) }, lam)).then(() => { fs.rmSync(d, { recursive: true }); console.log(`${tong - lot}/${tong} chỗ hỏng bị bắt`); process.exit(lot ? 1 : 0); });
