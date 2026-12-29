// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Chạy các luật SystemVerilog trong tu-kiem.sv / run the SystemVerilog rules of tu-kiem.sv:
//   node verilog/hinh-thuc/tu-kiem.js chay    Verilator: lõi cỡ đầy đủ chạy mọi bài của verilog/chay.js, luật nào sai là dừng / full-size core, every test
//   node verilog/hinh-thuc/tu-kiem.js chung   Yosys + ABC pdr: chứng luật với mọi chuỗi byte lệnh, mọi độ dài, ở cỡ nhỏ / proof for every opcode sequence
//   node verilog/hinh-thuc/tu-kiem.js cai     bỏ từng chỗ kiểm của loi.v, luật phải sai (ABC bmc3) / drop each check in loi.v, a rule must fail
// Cần / needs: verilator; python3 -m pip install pyosys==0.72 (Yosys có bộ đọc SystemVerilog slang và ABC / Yosys with the slang SystemVerilog reader and ABC)
"use strict";
const fs = require("fs"), os = require("os"), path = require("path"), cp = require("child_process");
const H = path.join(__dirname, ".."), v = t => path.join(H, t), LUAT = path.join(__dirname, "tu-kiem.sv");
const tam = fs.mkdtempSync(path.join(os.tmpdir(), "atx-tk-")); process.on("exit", () => fs.rmSync(tam, { recursive: true, force: true }));
const chay = (ten, args) => {
  const r = cp.spawnSync(ten, args, { encoding: "utf8", maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(`${ten}: ${(r.stderr || r.stdout || String(r.error)).slice(-1500)}`);
  return r.stdout + r.stderr;
};

// ---- Verilator: assert và assume đều bị kiểm / both assert and assume are checked
function moPhong(loi = v("loi.v")) {
  chay("verilator", ["--binary", "--timing", "--assert", "-O3", "-Wno-fatal", "-Wno-lint", "-Wno-style", "--timescale", "1ns/1ps", "-j", "4", "--top-module", "tb",
    v("chia.v"), v("alu.v"), loi, v("tb.v"), LUAT, "-Mdir", tam, "-o", "chip"]);
  // chay.js gọi "vvp -n <tệp>"; ở đây <tệp> là chương trình Verilator dựng ra / chay.js runs "vvp -n <file>", here <file> is the Verilator program
  fs.writeFileSync(path.join(tam, "vvp"), '#!/bin/sh\nshift\nexec "$@"\n', { mode: 0o755 });
  process.env.PATH = tam + ":" + process.env.PATH;
  const r = require("../chay.js").compareAll(path.join(tam, "chip"));
  console.log(`${r.tong} lời gọi, ${r.lech.length} lệch Node, không luật nào sai / calls, mismatches, no rule failed`);
  return r.lech.length === 0;
}

// ---- Chứng / proof. Dữ liệu đọc từ ROM, bộ nhớ, bảng, ngăn xếp giá trị và kết quả bộ tính đều thay bằng giá trị bất kỳ, nên phép chứng bao
// mọi chương trình thỏa các assume; ngăn xếp khối và ngăn xếp lời gọi giữ thật. / Everything read from the ROM, memory, tables and value
// stack, and the arithmetic results, become arbitrary values, so the proof covers every program that meets the assumes; both other stacks stay real.
const CO_CHIP = require("../vi-mach/loi.json").SYNTH_PARAMETERS;       // đúng cỡ đem vẽ vi mạch / exactly the size drawn as a chip
const CO_NHO = ["ROM_AW=4", "MEM_AW=3", "VS_AW=3", "CS_AW=2", "FS_AW=1", "NF_AW=2", "TB_AW=2", "TY_AW=2"];
const TEN = [...fs.readFileSync(LUAT, "utf8").matchAll(/(\w+): assert/g)].map(m => m[1]), LA_BO_DE = t => /^bd_/.test(t);
const PY = "import os, pyosys\nprint(os.path.join(os.path.dirname(pyosys.__file__), 'yosys-abc'))", YS = "import sys\nfrom pyosys import libyosys as y\nfor a in sys.argv[1:]: y.run_pass(a)";
const abc = (f, lenh) => { const r = cp.spawnSync(chay("python3", ["-I", "-c", PY]).trim(), ["-c", `read_aiger ${f}; fold; strash; dc2; scorr; ${lenh}`], { encoding: "utf8", maxBuffer: 1 << 28 }); return r.stdout; };
function aig(chu, co, chi) {                                                 // chu: chữ của loi.v / text of loi.v; chi: chỉ giữ một luật / keep one rule only
  const loi = path.join(tam, "loi.v"), f = path.join(tam, "k.aig"); fs.writeFileSync(loi, chu.replace(/\(\* ram_style = "block" \*\)/g, ""));   // chỉ là gợi ý đặt RAM / only a RAM hint
  chay("python3", ["-I", "-c", YS, `read_slang --top atx_core ${co.map(x => "-G " + x).join(" ")} ${v("chia.v")} ${v("alu.v")} ${loi} ${LUAT}`, "hierarchy -check -top atx_core", "proc; opt_clean",
    "cutpoint w:rb w:vs_q w:m_q w:bang_q w:nn_xong w:nn_r w:nn_bay w:alu_r", "flatten; opt; memory -nomap; opt -full; memory_map; opt -full; async2sync; chformal -lower",
    "setundef -undriven -anyseq; opt_clean; delete t:$print; delete -port o:*", ...(chi ? [`delete t:$assert c:tu_kiem.${chi} %d`] : []), "dffunmap; simplemap; opt -fast; techmap; opt -fast; abc -g AND; dffunmap; opt_clean; aigmap", `write_aiger -zinit -ywmap ${f}.json ${f}`]);
  const luat = JSON.parse(fs.readFileSync(f + ".json", "utf8")).asserts.map(x => [].concat(x).pop().split(".").pop());
  if ([...new Set(luat)].sort().join() !== (chi || TEN.slice().sort().join())) throw new Error(`luật trong mạch (${luat}) khác trong tệp (${TEN}) / rules in the circuit differ from the file`);
  return [f, luat];
}
function chung() {
  const [f, luat] = aig(fs.readFileSync(v("loi.v"), "utf8"), CO_CHIP), o = abc(f, "pdr -a -T 900"), m = o.match(/All = (\d+)\. Proved = (\d+)\. Disproved = (\d+)/);
  const ok = !!m && +m[1] === luat.length && +m[2] === luat.length;
  console.log(`${ok ? "✓" : "✗"} ${m ? m[2] : 0}/${luat.length} mệnh đề (${TEN.filter(t => !LA_BO_DE(t)).length} luật, còn lại là bổ đề) đúng ở mọi nhịp, mọi chuỗi byte lệnh thỏa assume, cỡ ${CO_CHIP.join(" ")}` +
    ` / properties hold at every clock for every opcode sequence that meets the assumes`);
  if (!ok) console.log(o.slice(-1500));
  return ok;
}
// Bỏ hay sửa một chỗ kiểm trong chữ của loi.v: [luật phải sai, chữ cũ, chữ mới] / drop or bend one check in the text of loi.v
const CAI = [
  ["gia_tri_khong_tran", "8'h20, 8'h41, 8'h42: if (sp == VS_N) bay(4'd5);", "8'h20, 8'h41, 8'h42: ;"],
  ["gia_tri_khong_tran", "else if (sp == VS_N) bay(4'd5);", ""],
  ["khoi_khong_tran", "if (csp == CS_N) bay(4'd5);", "if (0) ;"],
  ["loi_goi_khong_tran", "if (fsp == FS_N) bay(4'd5); else st <= S_G1;", "st <= S_G1;"],
  ["khoi_khong_tut", "8'h0B: if (csp != cb) csp", "8'h0B: if (1) csp"],
  ["ghi_trong_bo_nho", "if (oob) bay(4'd4); else st <= S_MEM;", "st <= S_MEM;"],
  ["doc_trong_bo_nho", "+ cuoi >= {1'b0", "+ cuoi > {1'b0"],
  ["trang_thai", "S_GOI: st <= S_G0;", "S_GOI: st <= 5'd22;"],
  ["bay_giu_nguyen", "trap <= ma; st <= S_HALT;", "trap <= ma; st <= S_FETCH;"],
  ["dung_giu_nguyen", "default: halted <= 1'b1;", "default: halted <= !halted;"],
  ["ket_qua_sach", "has_result <= bang_q[0]; st <= S_HALT;", "has_result <= 1'b1; st <= S_FETCH;"],
];
function cai() {
  const goc = fs.readFileSync(v("loi.v"), "utf8"); let hong = 0;
  CAI.forEach(([luat, cu, moi]) => {
    if (goc.split(cu).length !== 2) throw new Error(`loi.v đã đổi, không thấy đúng một chỗ / loi.v changed, not exactly one match: ${cu}`);
    const m = abc(aig(goc.replace(cu, moi), CO_NHO, luat)[0], "bmc3 -F 40 -T 100").match(/was asserted in frame\s+(\d+)/);
    if (!m) hong++;
    console.log(`${m ? "✓" : "✗"} ${luat}: ${cu} -> ${moi || "(bỏ)"} ${m ? `sai ở nhịp ${m[1]} / fails at clock ${m[1]}` : "KHÔNG bị bắt / NOT caught"}`);
  });
  const [, cu, moi] = CAI.find(c => c[0] === "ghi_trong_bo_nho"), tep = path.join(tam, "loi-cai.v"); fs.writeFileSync(tep, goc.replace(cu, moi));
  let bat = ""; try { moPhong(tep); } catch (e) { bat = (e.message.match(/Assertion failed in \S*tu_kiem\.(\w+)/) || [])[1] || ""; }
  if (!bat) hong++;
  console.log(`${bat ? "✓" : "✗"} Verilator, bỏ kiểm biên bộ nhớ / without the memory bound check: ${bat || "KHÔNG bị bắt / NOT caught"}`);
  const sot = TEN.filter(t => !LA_BO_DE(t) && !CAI.some(c => c[0] === t)); if (sot.length) { console.log("✗ luật chưa có lỗi cài / rules without a fault: " + sot); hong++; }
  return hong === 0;
}
const VIEC = { chay: () => moPhong(), chung, cai };
const viec = VIEC[process.argv[2]];
if (!viec) { console.error("dùng / usage: node verilog/hinh-thuc/tu-kiem.js " + Object.keys(VIEC).join("|")); process.exit(2); }
try { process.exitCode = viec() ? 0 : 1; } catch (e) { console.error(e.message); process.exitCode = 1; }
