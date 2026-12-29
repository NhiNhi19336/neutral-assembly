// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Kiểm bản vẽ vi mạch LibreLane làm ra từ loi.json: mọi luật phải 0 lỗi, rồi mô phỏng chính danh sách cổng sau khi đi dây
// (ô chuẩn IHP) với bộ bài bai.js: kết quả, bẫy và số nhịp phải y như mã Verilog gốc, và khớp Node.
// Check the layout LibreLane made from loi.json: every rule check at zero errors, then simulate the post-route netlist (IHP standard
// cells) on bai.js: results, traps and clock counts must equal the RTL, and match Node.
//
//   node verilog/vi-mach/kiem.js <thư mục lượt chạy / run folder> <thư mục PDK / PDK folder>
"use strict";
const fs = require("fs"), os = require("os"), path = require("path"), cp = require("child_process");
const baiNho = require("./bai.js"), H = path.join(__dirname, "..");
const ts = Object.fromEntries(require("./loi.json").SYNTH_PARAMETERS.map(x => x.split("=")).map(([k, v]) => [k, +v]));
const GOC = [`-DTHAM_SO=#(${Object.entries(ts).map(([k, v]) => `.${k}(${v})`).join(",")})`, ...["chia.v", "alu.v", "loi.v"].map(f => path.join(H, f))];

// Dòng vào của tb-cong.v / input lines for tb-cong.v
function dong({ bai }) {
  const d = [], nap = (sel, a, v) => d.push(((BigInt(sel) << 64n) | (BigInt(a) << 32n) | BigInt.asUintN(32, BigInt(v))).toString(16));
  for (let i = 0; i < 2 ** ts.VS_AW; i++) nap(4, i, 0);
  for (const { mod, calls } of bai) {
    mod.rom.forEach((x, i) => nap(0, i, x));
    mod.fns.forEach((f, i) => [f.start, f.np, f.nl, f.nr].forEach((v, j) => nap(1, i * 4 + j, v)));
    [mod.memLimit, mod.fns.length, mod.tblSize, 0].forEach((v, i) => nap(2, i, v));
    for (const [sel, l] of [[5, mod.tbl], [6, mod.fty], [7, mod.tyc]]) l.forEach((v, i) => nap(sel, i, v));
    for (const c of calls) {
      for (let i = 0; i < mod.memLimit; i++) nap(3, i, mod.mem[i] || 0);
      c.args.forEach((a, i) => nap(4, i, a));
      d.push(((8n << 64n) | (BigInt(c.fn) << 32n) | BigInt(c.args.length)).toString(16));
    }
  }
  return d;
}
const chay = (ten, args) => {
  const r = cp.spawnSync(ten, args, { encoding: "utf8", maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(`${ten}: ${(r.stderr || r.stdout || String(r.error)).slice(-1500)}`);
  return r.stdout;
};
// Chạy bộ bài trên một bản của lõi; chia cho mọi nhân CPU / run the tests on one version of the core, split over the CPU cores
async function moPhong(tep, bo, co = [], hat = 1) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "atx-vm-")), n = os.cpus().length;
  try {
    chay("iverilog", ["-g2012", ...co, `-Ptb_cong.VS_AW=${ts.VS_AW}`, `-Ptb_cong.NF_AW=${ts.NF_AW}`, "-s", "tb_cong", "-o", path.join(d, "t.vvp"), path.join(__dirname, "tb-cong.v"), ...tep]);
    const ra = [];
    await Promise.all(Array.from({ length: n }, (_, k) => new Promise((ok, hong) => {
      const v = dong({ bai: bo.bai.filter((_, i) => i % n === k) }), f = path.join(d, k + ".hex"); fs.writeFileSync(f, v.join("\n") + "\n");
      cp.execFile("vvp", ["-n", path.join(d, "t.vvp"), "+tep=" + f, "+n=" + v.length, "+hat=" + hat], { maxBuffer: 1 << 28 }, (e, o) => {
        const l = [...o.matchAll(/^R (\w+) (\w) (\w+) (\w+)$/gm)]; let j = 0;
        if (e || !o.includes("XONG")) return hong(new Error("mô phỏng hỏng / simulation failed\n" + o.slice(-500)));
        bo.bai.forEach((b, i) => { if (i % n === k) ra[i] = b.calls.map(() => { const [, bay, co, kq, nhip] = l[j++]; return bay !== "0" ? { bay: +bay, nhip: +nhip } : { kq: co === "1" ? kq : null, nhip: +nhip }; }); });
        ok();
      });
    })));
    return ra;
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
}
const chu = x => x.bay !== undefined ? `bẫy ${x.bay}` : String(x.kq);
// Lõi nhỏ hết chỗ (ngăn xếp: bẫy 5, bộ nhớ: bẫy 4) mà Node còn chạy được thì không tính là lệch, chỉ đếm / the small core running out of
// stack (trap 5) or memory (trap 4) where Node goes on is counted, not a mismatch
function soNode(bo, ra) {
  const k = { khop: 0, hetCho: 0, lech: [] };
  bo.bai.forEach((b, i) => b.calls.forEach((c, j) => {
    const x = ra[i][j];
    if (chu(x) === chu(c.node)) k.khop++;
    else if (c.node.bay === undefined && (x.bay === 5 || x.bay === 4)) k.hetCho++;
    else k.lech.push(`${b.ten} ${c.ten}: Node ${chu(c.node)}, chip ${chu(x)}`);
  }));
  return k;
}
// Mô hình ô chuẩn của IHP cho Icarus: bỏ khối specify (Icarus không sinh các dây delayed_* của $setuphold); flip-flop viết lại bằng always để
// lúc bật nguồn mang bit ngẫu nhiên như silic thật (+hat=N), và ngõ ra trễ 0,1 ns để không đua nhau ở cây xung nhịp. Các ô khác giữ nguyên.
// Thời gian thật do OpenROAD tính, không phải ở đây.
// IHP's cell models for Icarus: specify blocks dropped (Icarus does not drive the delayed_* nets of $setuphold); the flip-flop is an always
// block so it powers up with a random bit, as silicon does (+hat=N), and its output lags 0.1 ns so nothing races in the clock tree. All
// other cells are untouched. Real timing comes from OpenROAD, not from here.
const FF = `\`timescale 1ns/10ps
module atx_ff (output reg q, input v, clk, d, r, xcr);
  initial #0 q = $random(tb_cong.hat);
  always @(posedge clk or posedge r) q <= #0.1 r ? 1'b0 : d;
endmodule\n`;
function oChuan(pdk, d, luoi) {
  const thu = path.join(pdk, "ihp-sg13g2/libs.ref/sg13g2_stdcell/verilog"), f = path.join(d, "o.v");
  const chu = fs.readFileSync(path.join(thu, "sg13g2_stdcell.v"), "utf8").replace(/^\s*specify\b[\s\S]*?^\s*endspecify\b/gm, "").replace(/^\s*wire delayed_[^;]*;/gm, "").replace(/\bdelayed_(\w+)/g, "$1")
    .replace(/\bihp_dff_r \(/g, "atx_ff ff (");
  fs.writeFileSync(f, chu + FF);
  return [path.join(thu, "sg13g2_udp.v"), f, luoi];
}
// Trùng từng lời gọi: kết quả, bẫy, số nhịp / equal call by call: result, trap, clock count
const khac = (bo, a, b) => bo.bai.flatMap((t, i) => t.calls.map((c, j) => [`${t.ten} ${c.ten}`, a[i][j], b[i][j]])).filter(([, x, y]) => chu(x) !== chu(y) || x.nhip !== y.nhip).map(([t, x, y]) => `${t}: Verilog gốc ${chu(x)} (${x.nhip} nhịp), cổng ${chu(y)} (${y.nhip} nhịp)`);
module.exports = { soNode, ts };

// Số đo của LibreLane phải bằng 0 / LibreLane metrics that must be zero
const KHONG = {
  route__drc_errors: "lỗi đi dây / routing errors", klayout__drc_error__count: "luật vẽ IHP, KLayout / IHP design rules", magic__drc_error__count: "luật vẽ, Magic / design rules",
  magic__illegal_overlap__count: "chồng lớp sai / illegal overlaps", design__xor_difference__count: "hai bản GDS khác nhau / GDS differences", design__lvs_error__count: "bản vẽ khác sơ đồ mạch, LVS / layout versus netlist",
  antenna__violating__nets: "ăng-ten / antenna", design__critical_disconnected_pin__count: "chân hở / open pins", timing__setup_vio__count: "trễ quá nhịp / setup", timing__hold_vio__count: "tới sớm quá / hold",
  design__max_slew_violation__count: "sườn xung chậm / slew", design__max_cap_violation__count: "tải quá mức / capacitance",
};
async function chinh([luot, pdk]) {
  if (!luot || !pdk) { console.error("dùng / usage: node verilog/vi-mach/kiem.js <thư mục lượt chạy> <thư mục PDK>"); return false; }
  const m = JSON.parse(fs.readFileSync(path.join(luot, "final/metrics.json"), "utf8")), goc = (co, loi) => { console.log(`${co ? "✓" : "✗"} ${loi}`); return co; };
  let ok = true;
  for (const [k, ten] of Object.entries(KHONG)) ok = goc(m[k] === 0, `${ten}: ${m[k] ?? "KHÔNG CÓ SỐ / MISSING"}`) && ok;
  const du = Object.entries(m).filter(([k]) => k.startsWith("timing__setup__ws__corner:")).map(([k, x]) => [k.split(":")[1], x]), chuKy = require("./loi.json").CLOCK_PERIOD;
  console.log(`${m.design__instance__count__stdcell} ô chuẩn, khuôn ${(m.design__die__area / 1e6).toFixed(2)} mm² / standard cells, die area; chu kỳ / clock ${chuKy} ns; vượt số nhánh khuyên dùng / over the advised fanout: ${m.design__max_fanout_violation__count}`);
  for (const [goc_, x] of du) console.log(`  ${goc_}: dư / slack ${x.toFixed(2)} ns, ước tối đa / estimated maximum ${(1000 / (chuKy - x)).toFixed(0)} MHz`);

  const d = fs.mkdtempSync(path.join(os.tmpdir(), "atx-o-")), luoi = path.join(luot, "final/nl/atx_core.nl.v");
  try {
    const bo = baiNho(ts), rtl = await moPhong(GOC, bo);
    const rn = soNode(bo, rtl); ok = goc(rn.lech.length === 0, `Verilog gốc cỡ nhỏ: ${rn.khop} ca khớp Node, ${rn.lech.length} lệch, ${rn.hetCho} hết chỗ / small RTL core against Node: match, differ, out of room`) && ok;
    // Mạch cổng chạy chậm: bỏ ca quá 300 nhịp / the netlist is slow to simulate: calls over 300 clocks are left out
    let bot = 0; bo.bai.forEach((t, i) => { const giu = rtl[i].map(x => x.nhip <= 300); bot += giu.filter(x => !x).length; t.calls = t.calls.filter((_, j) => giu[j]); rtl[i] = rtl[i].filter((_, j) => giu[j]); });
    const cong = await moPhong(oChuan(pdk, d, luoi), bo), k = khac(bo, rtl, cong), cn = soNode(bo, cong);
    k.concat(cn.lech).slice(0, 10).forEach(x => console.log("  " + x));
    ok = goc(!k.length && !cn.lech.length, `mạch cổng sau khi đi dây: ${cong.flat().length} ca, ${k.length} khác Verilog gốc (kết quả, bẫy, số nhịp), ${cn.lech.length} lệch Node; bỏ ${bot} ca dài / post-route netlist: calls, differences from the RTL, from Node; long calls left out`) && ok;
    // Lỗi cài: đổi một cổng NAND thành NOR, thử 8 chỗ rải đều trong mạch, mỗi lượt một chỗ, với 1/6 số bài. Có chỗ không lộ vì bài thử không
    // chạm tới, nên in số bắt được. / Planted faults: a NAND turned into a NOR at 8 places spread over the netlist, one per run, on a sixth of
    // the programs. Some stay hidden because no program reaches them, so the count is printed.
    const chu_ = fs.readFileSync(luoi, "utf8"), cho = [...chu_.matchAll(/\bsg13g2_nand2_1\b/g)].map(x => x.index), hong = path.join(d, "hong.v"), bat = [];
    const it = { bai: bo.bai.filter((_, i) => i % 6 === 0) }, r6 = rtl.filter((_, i) => i % 6 === 0);
    for (let i = 1; i <= 8; i++) {
      const p = cho[Math.floor(cho.length * i / 9)]; fs.writeFileSync(hong, chu_.slice(0, p) + "sg13g2_nor2_1" + chu_.slice(p + "sg13g2_nand2_1".length));
      bat.push(khac(it, r6, await moPhong(oChuan(pdk, d, hong), it, ["-Ptb_cong.LIMIT=1000"])).length);
    }
    ok = goc(bat.filter(x => x).length >= 4, `lỗi cài (NAND thành NOR): bắt được ${bat.filter(x => x).length}/8 chỗ, số ca lệch mỗi chỗ ${bat.join(", ")} / planted faults caught, mismatching calls each`) && ok;
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
  return ok;
}
if (require.main === module) chinh(process.argv.slice(2)).then(ok => { process.exitCode = ok ? 0 : 1; }, e => { console.error(e.message); process.exitCode = 1; });
