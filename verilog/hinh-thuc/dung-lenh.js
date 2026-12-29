// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Chạy các luật "đúng từng lệnh" của dung-lenh.sv / run the instruction-level rules of dung-lenh.sv:
//   node verilog/hinh-thuc/dung-lenh.js chay   Verilator: lõi cỡ đầy đủ chạy mọi bài của verilog/chay.js, so ở từng lệnh / full-size core, every test, compared at every instruction
//   node verilog/hinh-thuc/dung-lenh.js chung  Yosys + ABC + CaDiCaL: chứng 27 nhóm bước, mỗi nhóm từ MỌI trạng thái, ở cỡ nhỏ / proof of the 27 groups from EVERY state, at a small size
//   node verilog/hinh-thuc/dung-lenh.js cai    cài lỗi vào loi.v, alu.v: phép chứng phải ra phản ví dụ / planted faults must give a counterexample
// CO="... I64=0": cỡ khác, hay bản chỉ i32 / another size, or the i32-only build. chung, cai nhận thêm số thứ tự để chạy riêng vài mục / take item numbers to run only some.
// Cần / needs: verilator; cadical; python3 -m pip install pyosys==0.72
"use strict";
const fs = require("fs"), os = require("os"), path = require("path"), cp = require("child_process");
const H = path.join(__dirname, ".."), v = t => path.join(H, t), LUAT = path.join(__dirname, "dung-lenh.sv"), SO_NHOM = 27;
const tam = fs.mkdtempSync(path.join(os.tmpdir(), "atx-dl-")); process.on("exit", () => fs.rmSync(tam, { recursive: true, force: true }));
const goi = (ten, args) => new Promise((ok, hong) => cp.execFile(ten, args, { encoding: "utf8", maxBuffer: 1 << 28 }, (e, ra, loi) => e && ![10, 20].includes(e.code) ? hong(new Error(`${ten}: ${(loi || ra || String(e)).slice(-1500)}`)) : ok(ra)));   // 10, 20: có lời giải, vô nghiệm của cadical

async function moPhong() {
  await goi("verilator", ["--binary", "--timing", "--assert", "-O3", "-DMO_PHONG", "-Wno-fatal", "-Wno-lint", "-Wno-style", "--timescale", "1ns/1ps", "-j", "4", "--top-module", "tb",
    v("chia.v"), v("alu.v"), v("loi.v"), v("tb.v"), LUAT, "-Mdir", tam, "-o", "chip"]);
  fs.writeFileSync(path.join(tam, "vvp"), '#!/bin/sh\nshift\nexec "$@"\n', { mode: 0o755 }); process.env.PATH = tam + ":" + process.env.PATH;   // như tu-kiem.js / as in tu-kiem.js
  const r = require("../chay.js").compareAll(path.join(tam, "chip"));
  console.log(`${r.tong} lời gọi, ${r.lech.length} lệch Node, không luật nào sai / calls, mismatches, no rule failed`);
  return r.lech.length === 0;
}

// Bộ nhiều nhịp (chia.v) có phép chứng riêng, ở đây thay bằng kết quả bất kỳ; lõi phải đưa đúng số vào và cất đúng số ra.
// The multi-cycle unit (chia.v) has its own proof; here its results are arbitrary, and the core must feed it and store them correctly.
const CO = (process.env.CO || "ROM_AW=5 MEM_AW=4 VS_AW=3 CS_AW=2 FS_AW=2 NF_AW=1 TB_AW=1 TY_AW=1").split(" "), NHIP = 26;      // LAU_NHAT + 2
const RONG = CO.includes("I64=0") ? [17, 21, 24, 25, 26] : [];     // nhóm chỉ có lệnh i64: bản chỉ i32 không có trạng thái nào / i64-only groups are empty in the i32-only build
const YS = "import sys\nfrom pyosys import libyosys as y\nfor a in sys.argv[1:]: y.run_pass(a)";
let ABC;
// true: vô nghiệm, tức là đúng; false: có phản ví dụ / true: unsatisfiable, so proven; false: a counterexample exists
async function giai(ten, nhom, them = [], doi = x => x) {
  const D = path.join(tam, ten); fs.mkdirSync(D);
  for (const t of ["loi.v", "alu.v"]) fs.writeFileSync(path.join(D, t), doi(fs.readFileSync(v(t), "utf8").replace(/\(\* ram_style = "block" \*\)/g, "")));
  await goi("python3", ["-I", "-c", YS, `read_slang -D NHOM=${nhom} ${them.join(" ")} --top atx_core ${CO.map(x => "-G " + x).join(" ")} ${v("chia.v")} ${D}/alu.v ${D}/loi.v ${LUAT}`, "hierarchy -check -top atx_core",
    "proc; setundef -undriven -anyseq", "cutpoint w:nn_xong w:nn_r w:nn_bay", "flatten; opt; memory -nomap; opt; memory_map; opt -full; async2sync; chformal -lower",      // setundef ngay sau proc: x thành số bất kỳ / x becomes any value
    "setundef -undriven -anyseq; opt_clean; delete t:$print; delete -port o:*; dffunmap; simplemap; opt -fast; techmap; opt -fast; abc -g AND; dffunmap; opt_clean; aigmap", `write_aiger -zinit ${D}/k.aig`]);
  await goi(ABC, ["-c", `read_aiger ${D}/k.aig; fold; strash; scorr; frames -i -F ${NHIP}; strash; orpos; write_cnf ${D}/k.cnf`]);
  const m = (await goi("cadical", ["-q", "-n", `${D}/k.cnf`])).match(/^s (UN)?SATISFIABLE/m); fs.rmSync(D, { recursive: true });
  if (!m) throw new Error("cadical không trả lời / no answer");
  return !!m[1];
}
async function songSong(ds, f) {                              // mỗi lúc vài mục, tùy số lõi máy / a few at a time
  let i = 0, hong = 0; const chon = process.argv.slice(3).map(Number);
  ABC = (await goi("python3", ["-I", "-c", "import os, pyosys\nprint(os.path.join(os.path.dirname(pyosys.__file__), 'yosys-abc'))"])).trim();
  await Promise.all(Array.from({ length: Math.max(1, os.cpus().length - 1) }, async () => { while (i < ds.length) { const k = i++; if (chon.length && !chon.includes(k)) continue; if (!await f(ds[k], k)) hong++; } }));
  return hong === 0;
}
const chung = () => songSong([...Array(SO_NHOM).keys()], async n => {
  const [dung, toi] = await Promise.all([giai("c" + n, n), giai("t" + n, n, ["-D CHAM_DICH"])]);      // CHAM_DICH: đòi "không bao giờ tới mốc sau", phải sai / demands "never reaches the next milestone", must fail
  const ok = dung && toi === RONG.includes(n);
  console.log(`${ok ? "✓" : "✗"} nhóm / group ${n}${dung ? "" : ": có phản ví dụ / counterexample"}${toi ? ": không trạng thái nào thỏa giả thiết / no state meets the assumptions" : ""}`);
  return ok;
});
// [nhóm bước, tên trong loi.v hay alu.v] hoặc [nhóm bước, chữ cũ, chữ mới] / a define of the sources, or a text change
const CAI = [
  [10, "LOI_CAI_BR_GIA_TRI"], [10, "LOI_CAI_NOI"], [11, "LOI_CAI_BR_TABLE"], [3, "LOI_CAI_DIV_TRAN"], [3, "LOI_CAI_I64_TRAN"], [25, "LOI_CAI_I64_DICH"], [26, "LOI_CAI_I64_MO_RONG"],
  [17, "LOI_CAI_I64_LOAD32S"], [16, "LOI_CAI_LOAD16S"], [9, "LOI_CAI_KHUNG"], [12, "LOI_CAI_KIEU_GOI"], [0, "LOI_CAI_QUET"],
  [18, "vs_q[31:0]} + {1'b0, imm[31:0]}", "vs_q[31:0]} + {2'b0, imm[30:0]}"],                      // bit cao của độ lệch / the offset's top bit
  [18, "? ld_addr[MEM_AW-1:0] : ptr]", "? ld_addr[MEM_AW-1:0] : m_ra]"],                          // ghi lệch một ô / store off by one
  [8, "imm[1], pc, sp_n}", "imm[1], pc, sp}"],                                                 // quên lấy điều kiện của if / the if condition stays
  [4, "<= {pc, lb, ob, cb, cur_fn}", "<= {pc, ob, lb, cb, cur_fn}"],
  [4, "lb <= sp - bang_q", "lb <= sp + bang_q"],
  [5, "ghi = chon != 0; sp_n", "ghi = chon > 1; sp_n"],                                         // biến cuối không được xóa / the last local is not zeroed
  [6, "assign result = has_result ? {64'd0 | vs_q}", "assign result = has_result ? {64'd0 | t0}"],
  [19, "dinh - (st == S_NAP && lay[1])", "dinh - (st == S_NAP && lay[1] && op != 8'h7F)"],   // i64.div_s lấy nhầm số / i64.div_s gets the wrong operand
  [13, "(op == 8'h1B && dk)", "(op == 8'h1B && !dk)"],                                          // select đảo điều kiện / select inverted
  [15, "if (cao0) i70[69:32] <= 38'd0;", ""],                                                  // i32.const âm còn 32 bit cao / upper half of a negative i32.const
  [2, "if (chon == 0) da_chon <= 1'b1;", ""],                                                  // br_table lấy nhãn cuối / br_table takes the last label
  [1, "dem <= dem - 1'b1; if (dem == 0) st <= S_SCAN", "dem <= dem - 1'b1; if (dem <= 1) st <= S_SCAN"],
  [14, "{1'b0, sp} < {1'b0, base} + lay", "{1'b0, sp} <= {1'b0, base} + lay"],
  [7, "if (kieu == 3'd7) bay(4'd6);\n                else st", "if (kieu == 3'd7 && rb != 8'h06) bay(4'd6);\n                else st"],
];
const cai = () => songSong(CAI, async ([nhom, cu, moi], k) => {
  let thay = 0; const kq = await giai("l" + k, nhom, moi === undefined ? ["-D " + cu] : [], moi === undefined ? undefined : x => { const p = x.split(cu); thay += p.length - 1; return p.join(moi); });
  if (moi !== undefined && thay !== 1) throw new Error(`không thấy đúng một chỗ / not exactly one match: ${cu}`);
  console.log(`${kq ? "✗ KHÔNG bị bắt / NOT caught" : "✓ bị bắt / caught"} (${k}, nhóm ${nhom}) ${cu.replace(/\s+/g, " ")}${moi === undefined ? "" : " -> " + (moi.replace(/\s+/g, " ") || "(bỏ)")}`);
  return !kq;
});
const viec = { chay: moPhong, chung, cai }[process.argv[2]];
if (!viec) { console.error("dùng / usage: node verilog/hinh-thuc/dung-lenh.js chay|chung|cai"); process.exit(2); }
viec().then(ok => { process.exitCode = ok ? 0 : 1; }, e => { console.error(e.message); process.exitCode = 1; });
