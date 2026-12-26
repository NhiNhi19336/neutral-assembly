// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Kiểm và đo hai nấc: mọi lời gọi phải khớp Node, cả kết quả lẫn loại bẫy.
// Check and measure both levels: every call must match Node, results and trap kinds alike.
//
//   node verilog/rieng/chay.js [số bài ngẫu nhiên / random programs]
//                                             so với Node: bài có sẵn, bộ tính, hàm ngẫu nhiên / compare with Node: programs, op units, random functions
//   node verilog/rieng/chay.js hinh-thuc      Yosys chứng biểu thức nấc 2 = bộ tính của lõi / Yosys proves level 2 expressions equal the core's unit
//   node verilog/rieng/chay.js do             nhịp, diện tích, tần số của lõi chung, nấc 1, nấc 2 / clocks, area, frequency of the core, level 1, level 2
"use strict";
const fs = require("fs"), os = require("os"), path = require("path"), cp = require("child_process");
const V = require("../chay.js"), { load } = require("../nap.js"), { assemble } = require("../../src/ghep.js");
const { cat } = require("./cat.js"), { dich, bieuThuc, kieuPhep, laNhieuNhip } = require("./dich.js"), { I64 } = require("./doc.js");
const VER = path.join(__dirname, "..");

const tam = f => { const d = fs.mkdtempSync(path.join(os.tmpdir(), "atx-rieng-")); try { return f(d); } finally { fs.rmSync(d, { recursive: true, force: true }); } };
function lenhNgoai(ten, args) {
  const r = cp.spawnSync(ten, args, { encoding: "utf8", maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(`${ten}: ${(r.stderr || r.stdout || String(r.error)).slice(-1500)}`);
  return r.stdout + r.stderr;
}
const dichV = (d, tep) => { lenhNgoai("iverilog", ["-g2005", "-o", path.join(d, "m.vvp"), ...tep]); return path.join(d, "m.vvp"); };
const ghi = (d, ten, s) => { fs.writeFileSync(path.join(d, ten), s); return path.join(d, ten); };
const doiSo = (mod, c) => ({ fn: mod.exports[c.ham], args: c.args.map((x, i) => u(x, mod.fns[mod.exports[c.ham]].pt[i])) });
const u = (x, t) => BigInt.asUintN(t === I64 ? 64 : 32, BigInt(x));

// Nấc 1 trên bàn thử tb.v của lõi / level 1 on the core's own testbench. calls: [{ham, args}]
function chayLoi(v, mod, calls, limit) {
  return tam(d => V.runChips(dichV(d, [ghi(d, "loi.v", v), path.join(VER, "tb.v")]), [{ mod, calls: calls.map(c => doiSo(mod, c)), limit }])[0]);
}
// Nấc 2: bàn thử sinh theo cổng của mạch / level 2: a testbench made for the circuit's ports
function chayMach(r, calls, limit = 2000000) {
  const n = r.vao.length;
  const tb = `module tb; reg clk = 0, rst_n = 0; reg [63:0] c [0:${Math.max(1, calls.length * n) - 1}]; integer i, k; wire halted; wire [3:0] trap; wire [63:0] kq;
    ${r.vao.map((_, i) => `reg [63:0] a${i};`).join(" ")}
    ${r.ten} dut (.clk(clk), .rst_n(rst_n), ${r.vao.map((t, i) => `.a${i}(a${i}[${t === I64 ? 63 : 31}:0]), `).join("")}${r.ra ? `.result(kq[${r.ra === I64 ? 63 : 31}:0]), ` : ""}.halted(halted), .trap(trap));
    ${r.ra === I64 ? "" : "assign kq[63:32] = 0;"} always #5 clk = ~clk;
    initial begin $readmemh("DIR/c.hex", c);
      for (i = 0; i < ${calls.length}; i = i + 1) begin ${r.vao.map((_, j) => `a${j} = c[i * ${n} + ${j}];`).join(" ")}
        rst_n = 0; @(negedge clk); @(negedge clk); rst_n = 1; k = 0;
        while (!halted && k < ${limit}) begin @(negedge clk); k = k + 1; end
        $display("R %0d %0d %0d %0d", halted, trap, kq, k); end $finish; end endmodule`;
  return tam(d => {
    ghi(d, "c.hex", calls.flatMap(c => c.args.map((x, i) => u(x, r.vao[i]).toString(16))).concat(n ? [] : "0").join("\n") + "\n");
    const o = lenhNgoai("vvp", ["-n", dichV(d, [ghi(d, "m.v", r.v), ghi(d, "tb.v", tb.replace("DIR", d))])]);
    return [...o.matchAll(/^R (\d) (\d+) (\w+) (\d+)$/gm)].map(m => m[1] !== "1" ? { bay: 9 } : +m[2] ? { bay: +m[2], nhip: +m[4] } : { kq: r.ra ? m[3] : null, nhip: +m[4] });
  });
}
const nhu = (a, b) => (a.bay || 0) === (b.bay || 0) && (a.kq ?? null) === (b.kq ?? null);
const hien = x => x.bay ? "bẫy " + x.bay : String(x.kq);
const node = (bytes, mod, c) => V.runNode(bytes, c.ham, c.args, mod.fns[mod.exports[c.ham]].pt);

// So một bài. Nấc 1: cắt theo hàm goc (không có: cả tệp), chạy cả lõi chung khi loi có (kết quả và số nhịp phải y nhau). Nấc 2: từng hàm.
// Compare one program. Level 1: trimmed to function goc (or the whole file); with loi (the general core) results and clock counts must be equal. Level 2: per function.
function soBai(ten, src, calls, { nac = [1, 2], loi, goc } = {}) {
  const bytes = assemble(src).bytes, mod = load(bytes), lech = [], ngoai = [], want = calls.map(c => node(bytes, mod, c)); let n = 0;
  const so = (c, a, b, ai) => { n++; if (!nhu(a, b)) lech.push(`${ten} ${ai}: ${c.ham}(${c.args.join(", ")}) Node ${hien(a)}, mạch ${hien(b)}`); };
  if (nac.includes(1)) {
    const v = cat(bytes, goc).v, r = chayLoi(v, mod, calls);
    calls.forEach((c, i) => so(c, want[i], r[i], "nấc 1"));
    const it = loi ? calls.map((c, i) => [c, r[i].nhip]).filter(x => x[1] < 2e5) : [];       // bài quá dài thì lõi chung chỉ so với Node ở verilog/chay.js / very long runs: skip the general core here
    if (it.length) V.runChips(loi, [{ mod, calls: it.map(([c]) => doiSo(mod, c)) }])[0].forEach((x, i) => {
      if (x.nhip !== it[i][1]) lech.push(`${ten} nấc 1: ${it[i][0].ham}(${it[i][0].args}) ${it[i][1]} nhịp, lõi chung ${x.nhip}`); });
  }
  if (nac.includes(2)) for (const ham of new Set(calls.map(c => c.ham))) {
    let r; try { r = dich(bytes, ham); } catch (e) { if (!/ngoài tập/.test(e.message)) throw e; ngoai.push(`${ten} ${ham}: ${e.message.replace(/^.*?subset: /, "")}`); continue; }
    const cs = calls.map((c, i) => [c, want[i]]).filter(x => x[0].ham === ham);
    chayMach(r, cs.map(x => x[0])).forEach((x, i) => so(cs[i][0], cs[i][1], x, "nấc 2"));
  }
  return { n, lech, ngoai };
}

// ---- Hàm ngẫu nhiên / random functions: mọi phép i32, i64, khối, vòng, if, br, br_if, br_table, return, gọi hàm, mã chết -----------
function ngauNhien(hat) {
  let s = hat >>> 0 || 1;
  const r = n => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s % n; }, chon = l => l[r(l.length)];
  const PHEP = []; for (let o = 0x45; o <= 0xc4; o++) { const p = kieuPhep(o); if (p) PHEP.push([o, ...p]); }
  const BIEN = { 127: ["0", "1", "-1", "2147483647", "-2147483648", "31", "32", "255"], 126: ["0", "1", "-1", "9223372036854775807", "-9223372036854775808", "63", "4294967296", "32768"] };
  const hang = t => `@${t === I64 ? 66 : 65} ${r(3) ? chon(BIEN[t]) : (r(2 ** 31) | 0) * (r(2) ? 1 : -1)}`;
  const vao = [127, 126, 127 - r(2)].slice(0, 2 + r(2)), them = Array.from({ length: 1 + r(2) }, () => 127 - r(2)), ra = 127 - r(2);
  const bien = [...vao, ...them], dau = bien.length;           // biến dau: số vòng còn được chạy / local dau: loop iterations left
  const nhan = [ra];                                           // kiểu mỗi nhãn, 0 = rỗng / each label's type, 0 = empty
  const tim = t => nhan.map((x, i) => [x, nhan.length - 1 - i]).filter(x => x[0] === t).map(x => x[1]);
  const trong = (t, f) => { nhan.push(t); const x = f(); nhan.pop(); return x; };
  const layBien = t => bien.map((x, i) => [x, i]).filter(x => x[0] === t).map(x => x[1]);
  const gt = (t, d) => {                                       // biểu thức kiểu t / an expression of type t
    const k = d <= 0 ? r(4) && 1 : r(12), b = layBien(t);
    if (k === 0) return hang(t);
    if (k === 1) return `@32 ${chon(b)}`;
    if (k === 2) return `${gt(t, d - 1)} ${gt(t, d - 1)} ${gt(127, d - 1)} @27`;
    if (k === 3) return `@2 ${t} ${trong(t, () => `${lam(d - 1)} ${gt(t, d - 1)} ${gt(127, d - 1)} @13 0 ${lam(d - 1)}`)} @11`;
    if (k === 4) return `${gt(127, d - 1)} @4 ${t} ${trong(t, () => `${gt(t, d - 1)} @5 ${lam(d - 1)} ${gt(t, d - 1)}`)} @11`;
    if (k === 5) return `${gt(t, d - 1)} @34 ${chon(b)}`;
    if (k === 6) return `${gt(127, d - 1)} ${gt(126, d - 1)} @16 phu${t === 127 ? "" : " @172"}`;
    const [o, v, n] = chon(PHEP.filter(p => p[3] === t));
    // Số chia thường được cho lẻ, để ít bẫy chia 0 và chạy được xa / divisors are usually made odd, so fewer calls stop at a divide by zero
    const le = n === 2 && laNhieuNhip(o) && r(6) ? (v === I64 ? "@66 1 @132 " : "@65 1 @114 ") : "";
    return `${gt(v, d - 1)} ${n === 2 ? gt(v, d - 1) + " " : ""}${le}@${o}`;
  };
  const hiem = d => `${gt(127, d - 1)} @65 ${r(2 ** 31) | 1} @108 @65 ${r(2 ** 31)} @106 @65 29 @118 @69`;         // điều kiện đúng khoảng 1/8 số lần / a condition true about 1 time in 8
  const lam = d => {                                           // câu lệnh, ngăn xếp không đổi / a statement, stack unchanged
    const k = r(d <= 0 ? 2 : 11), i = r(bien.length);
    if (k <= 1) return `${gt(bien[i], d - 1)} @33 ${i}`;
    if (k === 2) return `${gt(127, d - 1)} @4 64 ${trong(0, () => lam(d - 1) + " " + lam(d - 1))} ${r(2) ? "" : "@5 " + trong(0, () => lam(d - 1))} @11`;
    if (k === 3) return `@2 64 ${trong(0, () => `${lam(d - 1)} ${gt(127, d - 1)} @13 0 ${lam(d - 1)}`)} @11`;
    if (k <= 5) return `@2 64 @3 64 @32 ${dau} @69 @13 1 @32 ${dau} @65 1 @107 @33 ${dau} ${trong(0, () => trong(0, () => `${lam(d - 1)} ${lam(d - 1)} ${gt(127, d - 1)} @13 0`))} @11 @11`;
    if (k === 6) return `@2 64 @2 64 ${trong(0, () => trong(0, () => `${gt(127, d - 1)} @14 ${chon(tim(0))} ${chon(tim(0))} ${chon(tim(0))} ${lam(d - 1)}`))} @11 ${trong(0, () => lam(d - 1))} @11`;
    if (k === 7 && tim(0).length) return `${gt(127, d - 1)} @4 64 ${trong(0, () => `${lam(d - 1)} @12 ${chon(tim(0))}`)} @11`;
    if (k === 8) return `${hiem(d)} @4 64 ${gt(126, d - 1)} ${gt(ra, d - 1)} @15 @11`;
    if (k === 9) return `${hiem(d)} @4 64 @0 @11`;
    return `${gt(bien[i], d - 1)} @26 @1`;
  };
  const src = `@0:1 phu 127 126 : 127\n@0:2 126\n@32 0 @4 127 @32 1 @167 @5 @32 1 @32 2 @133 @167 @32 0 @106 @11\n@11\n` +
    `@0:1 f ${vao.join(" ")} : ${ra}\n@0:2 ${[...them, 127].join(" ")}\n@65 12 @33 ${dau} ${them.map((t, i) => t === I64 ? `@32 1 @66 ${r(2 ** 31) | 1} @126 @33 ${vao.length + i}` : `@32 0 @65 ${r(2 ** 31) | 1} @108 @33 ${vao.length + i}`).join(" ")} ${lam(3)} ${lam(3)} ${lam(2)} ${gt(ra, 3)}` +
    // trộn mọi biến vào kết quả, để ghi sai biến nào cũng lộ / mix every local into the result, so a wrong write to any of them shows
    bien.map((t, i) => ` @${ra === I64 ? "66 31 @126" : "65 31 @108"} @32 ${i}${t === ra ? "" : ra === I64 ? " @173" : " @167"} @${ra === I64 ? 133 : 115}`).join("") + "\n@11\n";
  const args = () => vao.map(t => r(2) ? chon(BIEN[t]) : String((r(2 ** 31) | 0) * (r(2) ? 1 : -1)));
  return { ten: "ngẫu nhiên " + hat, src, calls: Array.from({ length: 16 }, () => ({ ham: "f", args: args() })) };
}

// Nhân, chia với hằng: chỗ nấc 2 đổi sang mạch một nhịp / multiply and divide by constants, where level 2 switches to one-clock circuits
const HANG = (() => {
  const src = [], calls = [], A = ["0", "1", "-1", "7", "1000003", "2147483648", "4294967295", "-9223372036854775808", "9223372036854775807"];
  for (const [t, ops] of [[127, [108, 109, 110, 111, 112]], [126, [126, 127, 128, 129, 130]]]) for (const o of ops) for (const h of ["0", "1", "2", "10", "255", "-1", "-2147483648", ...(t === I64 ? ["4294967296", "-9223372036854775808"] : [])]) {
    const ham = `h${src.length}`; src.push(`@0:1 ${ham} ${t} : ${t}\n@32 0 @${t === I64 ? 66 : 65} ${h} @${o}\n@11`);
    for (const a of A) if (t === I64 || a.length < 12) calls.push({ ham, args: [a] });
  }
  return { src: src.join("\n") + "\n", calls };
})();

// Mọi bài / every program: bộ tính (nấc 2, mỗi phép một mạch), bai/, vi-du/, hàm ngẫu nhiên / op units (level 2, a circuit per op), bai/, vi-du/, random
function soPhan(phan, chia, hat, loi) {
  const ra = { n: 0, lech: [], ngoai: [], bai: 0 }, cong = x => { ra.bai++; ra.n += x.n; ra.lech.push(...x.lech); ra.ngoai.push(...x.ngoai); };
  const viec = [];
  for (const t of V.allTests()) {
    if (!t.src || /i32\.wast/.test(t.ten)) continue;
    const nac = /bộ tính/.test(t.ten) ? [2] : [1, 2];          // bộ tính có mọi phép: nấc 1 không cắt được gì / the unit module uses every op: nothing to trim
    for (const ham of new Set(t.calls.map(c => c.ham))) viec.push(() => soBai(t.ten, t.src, t.calls.filter(c => c.ham === ham), { nac, loi, goc: ham }));
  }
  viec.push(() => soBai("hằng / constants", HANG.src, HANG.calls, { loi }));
  for (let i = 1; i <= hat; i++) viec.push(() => { const t = ngauNhien(i * 7919); return soBai(t.ten, t.src, t.calls, { loi }); });
  viec.forEach((f, i) => { if (i % chia === phan) try { cong(f()); } catch (e) { if (/outside the Verilog subset/.test(e.message)) ra.ngoai.push(e.message.replace(/^.*?subset: /, "cả tệp / whole file: ")); else throw e; } });
  return ra;
}
// Chia cho mọi nhân CPU, mỗi nhân một tiến trình Node / split over the CPU cores, one Node process each
async function soHet(hat = 60) {
  const loi = V.build(), n = os.cpus().length;
  const r = await Promise.all(Array.from({ length: n }, (_, i) => new Promise((ok, hong) => cp.execFile(process.execPath, [__filename, "phan", i, n, hat, loi], { maxBuffer: 1 << 28 },
    (e, o, l) => e ? hong(new Error(l || e.message)) : ok(JSON.parse(o))))));
  return r.reduce((a, b) => ({ bai: a.bai + b.bai, n: a.n + b.n, lech: a.lech.concat(b.lech), ngoai: a.ngoai.concat(b.ngoai) }));
}
module.exports = { soBai, soHet, hinhThuc, ngauNhien, chayLoi, chayMach, nhu, node };

// Chạy nhiều lệnh ngoài cùng lúc, tối đa một lệnh mỗi nhân CPU / run external commands side by side, one per CPU core
async function songSong(viec) {
  const ra = []; let k = 0;
  await Promise.all(os.cpus().map(async () => { for (let i; (i = k++) < viec.length;) ra[i] = await viec[i](); }));
  return ra;
}
const chayNgoai = (ten, args) => new Promise((ok, hong) => cp.execFile(ten, args, { maxBuffer: 1 << 28 }, (e, o, l) => e ? hong(new Error(`${ten}: ${(l || o).slice(-1500)}`)) : ok(o + l)));

// ---- Hình thức / formal: với mọi a, b, biểu thức nấc 2 của từng phép một nhịp = atx_alu của lõi / for all a, b, each expression = the core's atx_alu
async function hinhThuc(sua = x => x) {
  const phep = []; for (let o = 0x45; o <= 0xc4; o++) if (kieuPhep(o) && !laNhieuNhip(o)) phep.push(o);
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "atx-rieng-"));
  try {
    const sai = await songSong(phep.map(o => async () => {
      const [vao, ngoi, kra] = kieuPhep(o), a = vao === I64 ? "a" : "a32", b = vao === I64 ? "b" : "b32", W = kra === I64 ? 64 : 32;
      const tep = ghi(d, `p${o}.v`, `module p(input [63:0] a, b); wire [31:0] a32 = a[31:0], b32 = b[31:0]; wire [63:0] x = ${a}, y = ${ngoi === 2 ? b : a}, k;
        wire [${W - 1}:0] r = ${sua(bieuThuc(o, a, ngoi === 2 ? b : undefined))}; atx_alu #(64) alu (.op(8'd${o}), .a(x), .b(y), .r(k)); always @* assert (k == {64'd0 | r}); endmodule`);
      const l = await chayNgoai("yosys", ["-p", `read_verilog -formal ${path.join(VER, "alu.v")} ${tep}; prep -flatten -top p; sat -prove-asserts -verify`]).catch(e => e.message);
      return /SUCCESS!/.test(l) ? null : "@" + o;
    }));
    return { so: phep.length, sai: sai.filter(Boolean) };
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
}

// ---- Đo / measure ----------------------------------------------------------------------------------------------
// iCE40-HX8K, cùng công cụ, cùng cờ như verilog/mach.js; tần số là trung vị của 3 hạt giống, do nextpnr ước, chưa đo trên bo.
// iCE40-HX8K, same tools and flags as verilog/mach.js; the frequency is the median of 3 seeds, a nextpnr estimate, not a board.
const DO = [["vi-du/fibonacci.lenh", "fib", ["40"]], ["verilog/bai/do-nhip.lenh", "ucln", ["1836311903", "1134903170"]], ["vi-du/giai-thua.lenh", "giai_thua", ["20"]],
  ["verilog/bai/do-nhip.lenh", "bam", ["200"]], ["verilog/bai/do-nhip.lenh", "mu_du", ["123456", "1000003", "2147483647"]]];
// Vỏ ít chân cho mạch nấc 2, như fpga/vo.v: đối số dịch vào, kết quả dịch ra / a low-pin wrapper like fpga/vo.v: args shifted in, result shifted out
function vo(r) {
  const w = t => t === I64 ? 64 : 32, n = r.vao.reduce((s, t) => s + w(t), 0), k = r.ra ? w(r.ra) : 1; let p = 0;
  return `module vo(input clk, sin, sen, start, output halted, output [3:0] trap, output sout); reg [${n}:0] fr; reg [${k - 1}:0] out; reg q, h; wire [${k - 1}:0] kq;
    always @(posedge clk) begin q <= start; h <= halted; if (sen && !halted) fr <= {fr[${n - 1}:0], sin}; if (halted && !h) out <= kq; else if (sen && halted) out <= {out[${k - 2}:0], 1'b0}; end
    assign sout = out[${k - 1}];
    ${r.ten} m (.clk(clk), .rst_n(!q), ${r.vao.map((t, i) => { const c = `.a${i}(fr[${p + w(t) - 1}:${p}]), `; p += w(t); return c; }).join("")}.result(kq), .halted(halted), .trap(trap)); endmodule\n`;
}
async function doHet() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "atx-rieng-")), GOC = path.join(VER, "..");
  try {
    const loi = ["chia.v", "alu.v", "loi.v"].map(f => path.join(VER, f)).join(" "), bai = [];
    for (const [tep, ham, args] of DO) {
      const bytes = assemble(fs.readFileSync(path.join(GOC, tep), "utf8")).bytes, c = cat(bytes, ham), m = dich(bytes, ham), g = [{ ham, args }];
      const nhip = chayLoi(c.v, c.mod, g)[0].nhip, ten = `${ham}(${args.join(", ")})`, nap = `chparam ${Object.entries(c.cs).filter(x => x[0] !== "I64").map(x => "-set " + x.join(" ")).join(" ")} atx_fpga;`;
      const i32 = c.cs.I64 ? "" : "-DATX_CHI_I32 ";
      bai.push({ ten, loai: "lõi chung cùng cỡ / general core, same sizes", nhip, top: "atx_fpga", doc: `${i32}${loi} ${path.join(VER, "fpga/vo.v")}; ${nap}` });
      bai.push({ ten, loai: "nấc 1 / level 1", nhip, top: "atx_fpga", doc: `${i32}${ghi(d, ham + "1.v", c.v)} ${path.join(VER, "fpga/vo.v")}; ${nap}` });
      bai.push({ ten, loai: "nấc 2 / level 2", nhip: chayMach(m, g)[0].nhip, top: "vo", doc: `${ghi(d, ham + "2.v", m.v + vo(m))};` });
    }
    await songSong(bai.map((b, i) => async () => {
      b.json = path.join(d, i + ".json");
      await chayNgoai("yosys", ["-q", "-p", `read_verilog ${b.doc} synth_ice40 -top ${b.top} -json ${b.json}`]);
    }));
    // nextpnr 0.6 đôi khi không đặt nổi dây toàn cục ở mạch rất nhỏ; khi đó thử hạt giống khác / nextpnr 0.6 sometimes cannot place a global buffer in tiny designs; then try another seed
    const so = await songSong(bai.flatMap(b => [1, 2, 3].map(hat => async () => {
      let o; for (let h = hat; !o; h += 3) o = await chayNgoai("nextpnr-ice40", ["--hx8k", "--package", "ct256", "--json", b.json, "--freq", "10", "--seed", h, "--timing-allow-fail"])
        .catch(e => { if (h > 30 || !/legal placement/.test(e.message)) throw e; });
      return { lc: +o.match(/ICESTORM_LC:\s+(\d+)/)[1], ram: +o.match(/ICESTORM_RAM:\s+(\d+)/)[1], mhz: +[...o.matchAll(/Max frequency for clock\s+'[^']+':\s+([\d.]+)/g)].pop()[1] };
    })));
    console.log("| Bài / program | Mạch / circuit | Ô logic / LC | RAM khối | Nhịp / clocks | MHz (ước) | µs |\n|---|---|---|---|---|---|---|");
    bai.forEach((b, i) => { const s = so.slice(3 * i, 3 * i + 3).sort((x, y) => x.mhz - y.mhz)[1];
      console.log(`| ${i % 3 ? "" : "`" + b.ten + "`"} | ${b.loai} | ${s.lc} | ${s.ram} | ${b.nhip} | ${s.mhz.toFixed(1)} | ${(b.nhip / s.mhz).toFixed(2)} |`); });
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
}

async function chinh([viec, ...a]) {
  if (viec === "hinh-thuc") { const r = await hinhThuc(); console.log(`${r.so - r.sai.length}/${r.so} phép đúng với mọi a, b / ops hold for all a, b${r.sai.length ? ": sai / wrong " + r.sai.join(" ") : ""}`); process.exitCode = r.sai.length ? 1 : 0; return; }
  if (viec === "do") return doHet();
  if (viec === "phan") return process.stdout.write(JSON.stringify(soPhan(+a[0], +a[1], +a[2], a[3])));
  const r = await soHet(+viec || undefined);
  for (const x of r.lech.slice(0, 20)) console.log("✗ " + x);
  for (const x of r.ngoai) console.log("- ngoài tập / outside: " + x);
  console.log(`${r.bai} bài, ${r.n} lời gọi, ${r.lech.length} lệch / programs, calls, mismatches`);
  process.exitCode = r.lech.length ? 1 : 0;
}
if (require.main === module) chinh(process.argv.slice(2)).catch(e => { console.error(e.message); process.exitCode = 1; });
