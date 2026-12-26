// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Bộ dịch RISC-V (src/riscv64.js). LLVM ghép hợp ngữ thành ELF, qemu-riscv64 (dự án riêng, tự đọc mã máy) chạy, kết quả so với cùng
// mô-đun trên Node. Không viết lại bộ ca: chạy nguyên các bài đã có của x86-64 và thư viện với bộ dịch RISC-V thế chỗ
// (tools/riscv64-qemu.js), rồi thêm những chỗ chỉ RISC-V mới dễ sai.
// The RISC-V translator. LLVM assembles, qemu-riscv64 runs, results are compared with Node. The existing x86-64 and library tests
// are rerun unmodified with the RISC-V translator in place; this file adds what is easy to get wrong only on RISC-V.
// Thiếu clang, ld.lld hay qemu-riscv64 thì bỏ qua và ghi rõ lý do. / Skipped with a reason when a tool is missing.
"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const fs = require("fs"), os = require("os"), path = require("path"), cp = require("child_process");
const { RUNNER, NATIVE, QEMU } = require("../tools/riscv64-qemu.js");      // từ đây spawnSync chạy được ELF RISC-V / patches spawnSync
const { assemble } = require("../src/ghep.js"), R = require("../src/riscv64.js"), K = require("../tools/kiem-x64.js"), WX = require("./x64/wasi.js");
const { opModule, opCalls, CTRL, LD, ST, memAll, tableCalls, TBL, BULK, bulkCalls, TPROBE, XREF, xrefCalls, XFIXED, FOPS, fname, fopsSrc, fcalls, V32, V64, BIN32, BIN64, CMP64, UN32, UN64, RES, rng } = require("./x64/bai-thu.js");

const ROOT = path.join(__dirname, ".."), E = 65536;
const has = c => process.env.PATH.split(path.delimiter).some(d => fs.existsSync(path.join(d, c)));
const skip = !has("clang") || !has("ld.lld") ? "thiếu clang hoặc ld.lld" : RUNNER ? false : "không có qemu-riscv64 và máy không phải RISC-V";
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "atx-riscv64-"));
process.on("exit", () => fs.rmSync(TMP, { recursive: true, force: true }));
const newDir = () => fs.mkdtempSync(path.join(TMP, "d"));
const lib = f => fs.readFileSync(path.join(__dirname, "arm64", f), "utf8");
const elfOf = asm => R.link(asm, newDir());
function build(src, opts) { const bytes = assemble(src).bytes, r = R.compile(bytes, opts); return { bytes, elf: elfOf(r.asm), funcs: r.funcs, asm: r.asm }; }

// ---------------- 1. bài cũ chạy lại trên RISC-V / existing tests rerun on RISC-V ----------------
// Đòi đúng số bài qua, không bài nào hỏng hay bị bỏ, và đã thật sự chạy tệp RISC-V. / Exact pass count, none skipped, real RISC-V runs.
function rerun(t, file, names, minRuns) {
  const count = path.join(newDir(), "n"), re = "^(" + names.map(n => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")";
  const r = cp.spawnSync(process.execPath, ["-r", path.join(ROOT, "tools", "riscv64-qemu.js"), "--test-reporter=tap", "--test-name-pattern", re, path.join(__dirname, file)],
    { env: { ...process.env, ATX_THAY_X64: "1", ATX_DEM: count, NODE_TEST_CONTEXT: "" }, encoding: "utf8", maxBuffer: 1 << 28 });
  const ok = r.stdout.split("\n").filter(l => /^ok /.test(l) && !/# SKIP/i.test(l)), bad = r.stdout.split("\n").filter(l => /^not ok /.test(l));
  assert.deepEqual(bad, [], r.stdout.slice(-3000));
  assert.equal(ok.length, names.length, r.stdout.slice(-3000) + r.stderr);
  const runs = Number(fs.readFileSync(count, "utf8")); assert.ok(runs >= minRuns, `chỉ ${runs} lần chạy tệp RISC-V`);
  t.diagnostic(`${ok.length} bài của ${file}, ${runs} lần chạy tệp RISC-V`);
}
test("bài x86-64 cũ chạy lại trên RISC-V: số nguyên, số thực, bộ nhớ, rẽ nhánh, bảng hàm, externref, bộ nhớ khối, mã chết, 11 hàm WASI đều khớp Node", { skip, timeout: 900000 }, t =>
  rerun(t, "x64.test.js", ["66 lệnh số nguyên", "kết quả i32 luôn", "bộ nhớ: nạp/ghi mọi cỡ", "mọi lệnh nạp/ghi (19 mã)", "rẽ nhánh, br_table", "các bài mẫu trong vi-du/",
    "bảng hàm: call_indirect", "bảng hàm: đúng loại bẫy", "bảng hàm: hai kiểu", "bảng hàm: nới tới", "externref: tham số", "bộ nhớ khối: fill/copy", "66 lệnh số thực",
    "số thực ngoài phép tính", "mã không tới được", "WASI: 11 hàm gọi trực tiếp", "WASI: hai bài mẫu", "WASI: đồng hồ thật", "WASI: ghi vào ống đã đóng"], 1000));
test("thư viện lib/ (math, mem, str, alloc, io, big) chạy trên RISC-V ra giống hệt Node; vec, audio có SIMD nên chưa dịch được", { skip, timeout: 900000 }, t =>
  rerun(t, "lib.test.js", ["math", "mem", "str", "alloc", "io", "big"].map(n => `lib/${n}: x86-64 ra giống hệt`), 50));

// ---------------- 2. chỗ riêng của RISC-V / RISC-V specifics ----------------
// qemu làm được cả nạp ghi lệch hàng, chip thật có thể không. Chèn phép kiểm trước mọi lệnh nạp ghi bộ nhớ @_x: lệch hàng là dừng.
// qemu tolerates misaligned accesses, a real chip may not: insert a check before each access and stop if one is misaligned.
test("địa chỉ lệch hàng: không lệnh nạp ghi nhiều byte nào chạm địa chỉ lệch, kết quả vẫn khớp Node", { skip }, () => {
  const b = build(memAll()), SZ = { h: 1, w: 3, d: 7 }, calls = [];
  const guarded = asm => asm.replace(/\n {4}(l|s)([hwd])u? t0, 0\(t1\)/g, (s, _, z) => `\n    andi t5, t1, ${SZ[z]}\n    beqz t5, 9f\n    li a0, 77\n    li a7, 94\n    ecall\n9:${s}`);
  for (const [op, [t, n]] of Object.entries(ST)) for (let a = 16; a < 24; a++) {
    calls.push([`g${op}`, [a, t === 127 ? 0x8384f5f6 : 0x8182838485868788n]]);
    for (const [lop, [, ln]] of Object.entries(LD)) if (ln <= n) calls.push([`n${lop}`, [a]]);
  }
  const g = guarded(b.asm); assert.ok(g.split("andi t5, t1").length > 15);
  assert.deepEqual(K.compare({ ...b, elf: elfOf(g) }, calls).bad, []);
  // đối chứng: bỏ nhánh lệch hàng thì phép kiểm phải dừng chương trình / control: without the slow path the check must fire
  assert.throws(() => K.compare({ ...b, elf: elfOf(guarded(b.asm.replace(/bnez t2, (\.L\d+)\n( {4}[ls][hwd])/g, "nop\n$2"))) }, calls), /mã thoát lạ 77/);
});

test("số tức thời chỉ tới 2047, nhảy có điều kiện chỉ tới 4 KiB: 700 biến, 300 tham số và kết quả, 300 biến toàn cục, nhánh 200 KiB, phần mã hơn 1 MiB", { skip, timeout: 300000 }, () => {
  const N = 300, rep = (n, f) => Array.from({ length: n }, (_, i) => f(i)).join(" "), long = `@32 1 ${rep(3000, () => "@103")} @33 1`;
  const src = `${rep(N, () => "@0:6 126 1 5\n")}
@0:1 nhieu ${rep(N, () => 126)} : ${rep(N, () => 126)}
@0:2 ${rep(400, () => 126)}
${rep(400, i => `@32 ${i % N} @33 ${N + i}`)} ${rep(N, i => `@32 ${N + (i * 7) % 400} @66 ${i} @124`)}
@11
@0:1 goi 126 : 126
${rep(N, i => `@32 0 @66 ${i} @126`)} @16 nhieu ${rep(N - 1, () => "@133")}
@11
@0:1 toan_cuc 126 : 126
@32 0 @36 ${N - 1} @35 ${N - 1} @35 ${N - 2} @124
@11
@0:1 xa 127 127 : 127
@2 64 @32 0 @69 @13 0 @32 0 @65 1 @70 @4 64 ${long} @5 ${long} @11 @32 0 @65 9 @70 @4 64 @0 @11 @11 @32 1
@11
${rep(12, i => `@0:1 dem${i} 127 127 : 127\n${long} @32 1\n@11\n`)}
@0:1 cuoi 127 : 127
@65 7 @32 0 @110
@11`;
  const b = build(src), r = K.compare(b, [["goi", [3]], ["goi", [0x123456789abcdefn]], ["toan_cuc", [9]], ["xa", [0, 5]], ["xa", [1, 5]], ["xa", [2, 5]], ["xa", [9, 5]], ["cuoi", [2]], ["cuoi", [0]]]);
  assert.deepEqual(r.bad, []);
  assert.deepEqual(r.x.slice(-3).map(x => x.trap), ["unreachable", undefined, "div0"]);
  assert.ok(fs.statSync(b.elf).size > 2 << 20, "phần mã phải hơn tầm nhảy 1 MiB");
});

const objdump = ["llvm-objdump", "llvm-objdump-18"].find(has);
test("tập lệnh: tệp đã ghép chỉ có lệnh RV64G 4 byte (không nén, không nhóm B, không vectơ)", { skip: skip || (objdump ? false : "thiếu llvm-objdump") }, () => {
  const OK = new Set(("lui auipc jal jalr beq bne blt bge bltu bgeu lb lh lw ld lbu lhu lwu sb sh sw sd addi slti sltiu xori ori andi slli srli srai add sub sll slt sltu xor srl sra or and " +
    "addiw slliw srliw sraiw addw subw sllw srlw sraw ecall csrrw mul div divu rem remu mulw divw divuw remw remuw").split(" "));
  for (const src of [opModule(), fopsSrc(FOPS), memAll(), CTRL, TBL(), BULK(), XREF(), lib("wasi-goi.lenh")]) {
    const text = cp.execFileSync(objdump, ["-d", "-M", "no-aliases", "--mattr=+m,+a,+f,+d,+c", build(src).elf], { encoding: "utf8", maxBuffer: 1 << 28 });
    const bad = new Set(); let n = 0;
    for (const [, hex, ins] of text.matchAll(/^\s+[0-9a-f]+: ((?:[0-9a-f]{2,8} ?)+)\s+(\S+)/gm)) { n++; if (hex.replace(/ /g, "").length !== 8 || !(OK.has(ins) || /^f(l|s)(w|d)$|^f[a-z]+(\.[a-z]+)+$/.test(ins))) bad.add(ins); }
    assert.ok(n > 300); assert.deepEqual([...bad], []);
  }
});

test("WASI: stdin đã đóng thật trả 8 (badf), còn mở thì đọc được", { skip }, () => {
  const imp = "@0:3 doc wasi_snapshot_preview1 fd_read 127 127 127 127 : 127\n@0:3 thoat wasi_snapshot_preview1 proc_exit 127 :\n@0:5 1\n@0:7 2 0 memory\n";
  const { elf } = build(`${imp}@0:1 _start\n@65 0 @65 0 @65 0 @65 8 @16 doc @16 thoat\n@11`);
  const sh = s => cp.spawnSync("sh", ["-c", s, NATIVE ? "env" : QEMU, elf]).status;
  assert.equal(sh('exec "$0" "$1" <&-'), 8); assert.equal(sh('exec "$0" "$1" </dev/null'), 0);
});

test("thứ chưa dịch được thì báo rõ, không dịch đại: SIMD (kể cả ở mã chết), hàm nhập ngoài 11 hàm WASI, chế độ sai", () => {
  for (const [src, opts, re] of [
    ["@0:1 f 123 : 123\n@32 0 @11", {}, /SIMD/], ["@0:5 1\n@0:1 f\n@65 0 @253:0 4 0 @26 @11", {}, /SIMD/], ["@0:1 f\n@0 @253:77 @26 @11", {}, /SIMD/],
    ["@0:3 dong wasi_snapshot_preview1 fd_close 127 : 127\n@0:5 1\n@0:7 2 0 memory", {}, /fd_close chưa hỗ trợ/], ["@0:3 in moi in_so 127 :", {}, /moi\.in_so chưa hỗ trợ/],
    ["@0:1 f\n@11", { mode: "wasi" }, /_start/], ["@0:1 f\n@11", { mode: "x" }, /chế độ x/],
  ]) assert.throws(() => R.compile(assemble(src).bytes, opts), e => e instanceof R.Riscv64Error && re.test(e.message), src);
});

// ---------------- 3. chương trình ngẫu nhiên / random programs ----------------
// Mỗi hạt giống sinh một mô-đun 24 hàm trộn mọi phép tính, khối, nhánh, gọi hàm, bộ nhớ, rồi gọi 400 lần. Cùng hạt thì cùng chương trình.
// Each seed gives one module of 24 functions mixing arithmetic, blocks, branches, calls and memory, then 400 calls. Repeatable.
// NaN: đặc tả không định bit nào của NaN ra, nên hai bên cùng ra NaN là khớp, và không dùng phép làm lộ bit NaN (reinterpret, copysign, ghi số thực).
const SEEDS = Number(process.env.ATX_SO_HAT || 40), FIRST = Number(process.env.ATX_HAT || 1), T = [127, 126, 125, 124];
const MAY_TRAP = new Set([109, 110, 111, 112, 127, 128, 129, 130, 168, 169, 170, 171, 174, 175, 176, 177]);
function program(seed) {
  const r = rng(seed), pick = a => a[r() % a.length], by = { 127: [], 126: [], 125: [], 124: [] }, add = (code, out, ...ins) => by[out].push({ code, ins });
  BIN32.forEach(o => add(o, 127, 127, 127)); BIN64.forEach(o => add(o, 126, 126, 126)); CMP64.forEach(o => add(o, 127, 126, 126));
  UN32.forEach(o => add(o, RES[o] || 127, 127)); UN64.forEach(o => add(o, RES[o] || 126, 126)); FOPS.forEach(o => { if (o.code !== 152 && o.code !== 166) add(o.code, o.out, ...o.ins); });
  add(190, 125, 127); add(191, 124, 126); for (const [o, [t]] of Object.entries(LD)) add(`65 32767 @113 @${o} 0 ${o % 9}`, t, 127);
  const local = t => T.indexOf(t) + 4 * (r() % 2), num = v => BigInt(v);        // biến 0..3 là tham số, 4..7 là biến cục bộ, cùng thứ tự kiểu
  const constant = t => ({ 127: `@65 ${num(pick(V32))}`, 126: `@66 ${num(pick(V64))}`, 125: `@65 ${num(pick(V32))} @178`, 124: `@66 ${num(pick(V64))} @185` })[t];
  let nf = 0;
  const expr = (t, d) => {
    if (d <= 0 || r() % 8 === 0) return r() % 3 ? `@32 ${local(t)}` : constant(t);
    const e = (x = t) => expr(x, d - 1);
    switch (r() % 14) {
      case 0: return `${e(127)} @4 ${t} ${stmt(d - 1)} ${e()} @5 ${e()} @11`;
      case 1: return `${e()} ${e()} ${e(127)} @28 ${t}`;
      case 2: return `@2 ${t} ${e()} ${e(127)} @13 0 ${stmt(d - 1)} @26 ${e()} @11`;
      case 3: { const f = nf ? r() % nf : -1; if (f >= 0 && T[f % 4] === t) return `${T.map(x => expr(x, d - 2)).join(" ")} @16 f${f}`; break; }
      case 4: return `${e()} @34 ${local(t)}`;
      case 5: return `${e(pick(T))} @26 ${e()}`;
    }
    let o = pick(by[t]); while (MAY_TRAP.has(o.code) && r() % 40) o = pick(by[t]);          // phép có thể bẫy để thưa, không thì đa số lệnh gọi chỉ là bẫy / keep trapping operations rare
    return `${o.ins.map(e).join(" ")} @${o.code}`;
  };
  const stmt = d => {
    const t = pick(T); if (r() % 2) return `${expr(t, d)} @33 ${local(t)}`;
    const [o, [v]] = pick(Object.entries(ST)); return `${expr(127, d)} @65 32767 @113 ${expr(v, d)} @${o} 0 ${r() % 9}`;
  };
  let src = "@0:5 1\n";
  for (; nf < 24; nf++) src += `@0:1 f${nf} 127 126 125 124 : ${T[nf % 4]}\n@0:2 127 126 125 124\n${stmt(4)} ${stmt(4)} ${expr(T[nf % 4], 6)}\n@11\n`;
  return { src, calls: Array.from({ length: 400 }, () => [`f${r() % 24}`, [pick(V32), pick(V64), pick(V32), pick(V64)]]) };
}
function randomBad(b, calls) {
  const x = K.runX(b, calls), n = K.runNode(b, calls);
  return calls.map((c, i) => {
    const t = b.funcs.find(f => f.name === c[0]).results[0], both = !x[i].trap && !n[i].trap;
    const same = K.show(x[i]) === K.show(n[i]) || (n[i].trap === "unrepr" && /^(conv|overflow)$/.test(x[i].trap)) || (both && t < 126 && K.isNaNb(x[i].vals[0], t) && K.isNaNb(n[i].vals[0], t));
    return same ? null : `${c[0]}(${c[1].join(", ")}): RISC-V ${K.show(x[i])}, Node ${K.show(n[i])}`;
  }).filter(Boolean);
}
test(`${SEEDS} chương trình ngẫu nhiên từ hạt ${FIRST}, mỗi chương trình 400 lệnh gọi, khớp Node; bản hỏng bị bắt (ATX_HAT, ATX_SO_HAT đổi hạt)`, { skip, timeout: 900000 }, t => {
  assert.equal(program(7).src, program(7).src);
  let n = 0, traps = 0;
  for (let seed = FIRST; seed < FIRST + SEEDS; seed++) {
    const { src, calls } = program(seed), b = build(src);
    assert.deepEqual(randomBad(b, calls).slice(0, 3), [], `hạt ${seed}`);
    n += calls.length; traps += K.runNode(b, calls).filter(x => x.trap).length; fs.rmSync(path.dirname(b.elf), { recursive: true });
  }
  t.diagnostic(`${n} lệnh gọi, ${traps} bẫy`);
  const { src, calls } = program(1), b = build(src);
  for (const [re, to] of [[/sw zero, \d+\((sp|t6)\)/g, "nop"], [/bnez t0, (\.L\d+)\n {4}j/g, "beqz t0, $1\n    j"], [/addw /g, "subw "]]) {
    const asm = b.asm.replace(re, to); assert.notEqual(asm, b.asm);
    let bad; try { bad = randomBad({ ...b, elf: elfOf(asm) }, calls).length; } catch { bad = 1; }
    assert.ok(bad, `${re}: không bị bắt`);
  }
});

// ---------------- 4. bộ chạy bộ thử chính thức / the official testsuite runner ----------------
// Bộ chạy (tools/riscv64-dac-ta.js) phải đếm đúng và phải báo khi kết quả lệch. / The runner must count correctly and must report mismatches.
test("bộ chạy bộ thử chính thức: đếm đúng, sai, bỏ; ghi sai kết quả mong đợi thì báo hỏng; trạng thái còn nguyên sau bẫy", { skip: skip || (has("wast2json") ? false : "thiếu wast2json (WABT)") }, () => {
  const run = want => {
    const d = newDir();
    fs.writeFileSync(path.join(d, "a.wast"), `(module (global $g (mut i32) (i32.const 0)) (memory 1) (data "x")
  (func (export "tang") (result i32) (global.set $g (i32.add (global.get $g) (i32.const 1))) (global.get $g)) (func (export "bay") (unreachable)))
(assert_return (invoke "tang") (i32.const 1)) (assert_trap (invoke "bay") "unreachable") (assert_return (invoke "tang") (i32.const ${want}))
(module (func (export "v") (result v128) (v128.const i32x4 1 2 3 4))) (assert_return (invoke "v") (v128.const i32x4 1 2 3 4))
(assert_invalid (module (func (result i32))) "type mismatch")`);
    const r = cp.spawnSync(process.execPath, [path.join(ROOT, "tools", "riscv64-dac-ta.js"), d], { encoding: "utf8" });
    return [r.status, ...["Đúng", "Sai", "Bỏ"].map(k => Number(r.stdout.match(new RegExp(`^- ${k} / \\w+: (\\d+)`, "m"))[1]))];
  };
  assert.deepEqual(run(2), [0, 5, 0, 2]); assert.deepEqual(run(3), [1, 4, 1, 2]);
});

// ---------------- 5. cố ý làm hỏng / planted faults ----------------
// Mỗi dòng sửa một chỗ dễ sai trong hợp ngữ; bản hỏng vẫn phải ghép được, và bài so phải thấy khác Node. / Each fault must be caught.
test("cố ý làm hỏng 28 chỗ trong mã RISC-V sinh ra: lần nào bài so với Node cũng phát hiện", { skip, timeout: 900000 }, () => {
  const cmp = (b, calls) => elf => K.compare({ ...b, elf }, calls).bad.length;
  const seq = (f, n, k, len) => Array.from({ length: n }, (_, i) => f((i + 1) * k, len)).flat();
  const o = build(opModule()), isDiv = ([n]) => /^o(109|11[0-2]|12[7-9]|130)$/.test(n), od = cmp(o, opCalls().filter(isDiv)), oc = cmp(o, opCalls().filter(c => !isDiv(c))), mb = build(memAll()), ct = build(CTRL), tb = build(TBL()), bk = build(BULK()), xb = build(XREF()), wb = build(lib("wasi-goi.lenh"));
  const mc = cmp(mb, [["g55", [E - 8, 5]], ["n41", [E - 8]], ["g55", [E - 7, 5]], ["n40", [E - 3]], ["n40", [0xffffffff]], ["g55", [17, 0x8182838485868788n]], ["n41", [17]], ["n52", [17]], ["n46", [17]], ["n40", [17]]]);
  const cc = cmp(ct, [["nhanh", [0]], ["nhanh", [1]], ["nhanh", [2]], ["nhanh", [3]], ["vo_tan", [1]], ["de_quy", [100]], ["hai_kq", [41]]]);
  const tc = cmp(tb, [...TPROBE, ...seq(tableCalls, 6, 7919, 80)]), xc = cmp(xb, [...XFIXED.map(x => x[0]), ...seq(xrefCalls, 3, 6151, 80)]);
  const bc = cmp(bk, [...seq(bulkCalls, 4, 104729, 60), ["nap1", [16, 0, 5]], ["chep", [17, 16, 5]], ["doc8", [16]], ["chep", [16, 17, 4]], ["doc8", [16]]]);
  const wc = elf => WX.wasiCompare(TMP, { ...wb, elf }, WX.wasiCalls(1, 60)).bad.length;
  const fl = codes => { const list = FOPS.filter(x => codes.includes(x.code)), b = build(fopsSrc(list)); return [b, elf => K.fcompare({ ...b, elf }, list.flatMap(fcalls), Object.fromEntries(list.map(x => [fname(x), x]))).bad.length]; };
  const hi = build("@0:1 f 126 127 : 126\n@32 0 @26 @65 5 @32 1 @106 @173 @11"), hc = cmp(hi, [["f", [-1, 7]]]);      // ô vừa chứa i64 nay chứa i32 / a slot reused from i64 to i32
  const never = k => [new RegExp(`tail __trap_${k}`, "g"), "nop"];
  const muts = [
    [o, od, "bỏ kiểm chia cho 0", ...never("div0")], [o, od, "bỏ kiểm tràn INT_MIN / -1", ...never("overflow")],
    [hi, hc, "i32 để lại 32 bit cao (bỏ sw zero)", /sw zero, \d+\((sp|t6)\)/g, "nop"], [o, oc, "sraw thành srlw", /sraw /g, "srlw "], [o, oc, "sltu thành slt", /sltu /g, "slt "],
    [o, od, "divuw thành divw", /divuw/g, "divw"], [o, od, "remu thành rem", /remu /g, "rem "], [o, oc, "ctz của i32 bằng 0 (bỏ bit chặn)", /slli t1, t1, 32/g, "li t1, 0"],
    [o, oc, "xoay quên phần quay vòng", /or t0, t3, t4/g, "mv t0, t3"],
    [mb, mc, "bỏ kiểm biên bộ nhớ", ...never("oob")], [mb, mc, "kiểm biên quên cỡ truy cập", /addi t2, t1, [1248]\n/g, "mv t2, t1\n"], [mb, mc, "chép từng byte ngược thứ tự", /lbu t4, 0\(t1\)/, "lbu t4, 1(t1)"],
    [ct, cc, "bỏ kiểm tràn ngăn xếp", ...never("stack")], [ct, cc, "br_table lệch một", /li t4, (\d+)\n {4}bne t5/g, (_, k) => `li t4, ${+k + 1}\n    bne t5`],
    [tb, tc, "bỏ kiểm chữ ký", ...never("sig")], [tb, tc, "bỏ kiểm ô rỗng (cả lớp chặn số ngoài khoảng hàm)", /tail __trap_null|(?<=bltu t0, t4, \.L\d+\n {4})tail __trap_sig/g, "nop"], [tb, tc, "bỏ kiểm chỉ số bảng", ...never("table")], [tb, tc, "chép bảng luôn xuôi", /bltu a1, a0, \.Ltcb/, "nop"],
    [bk, bc, "chép bộ nhớ luôn xuôi", /bltu a1, a0, \.Lcpb/, "nop"], [xb, xc, "table.set chỉ ghi 32 bit", /sd t5, 0\(t3\)/g, "sw t5, 0(t3)"],
    [wb, wc, "WASI nhận địa chỉ bằng cỡ bộ nhớ", /bgeu a0, s10, __woob/, "nop"], [wb, wc, "WASI nhận đồng hồ 4", /li t0, 3\n {4}bgtu/g, "li t0, 4\n    bgtu"], [wb, wc, "gộp 2048 iovec một lần", /li t0, 1024/, "li t0, 2048"],
    ...[[[150, 151, 164, 165], "min/max quên NaN", /beqz t0, (\.L\d+)\n( {4}f(min|max))/g, "nop\n$2"], [[168, 170, 174, 176], "đổi kiểu quên NaN", ...never("conv")],
      [[170], "cận dưới i32 từ f64 lấy cả -2^31 - 1", /flt\.d t0, fa1, fa0/g, "fle.d t0, fa1, fa0"], [[2520, "252:0", "252:2", "252:4", "252:6"], "cắt bão hoà quên NaN", /and t0, t0, t1/g, "nop"],
      [[144, 158], "nearest làm tròn về 0", /, rne/g, ", rtz"]].map(([codes, ...rest]) => [...fl(codes), ...rest]),
  ];
  assert.equal(muts.length, 28);
  for (const [bad, elf] of new Map(muts.map(([b, bad]) => [bad, b.elf]))) assert.equal(bad(elf), 0, "bản lành phải khớp");
  for (const [b, bad, name, re, to] of muts) {
    const asm = b.asm.replace(re, to); assert.notEqual(asm, b.asm, `${name}: không tìm thấy chỗ để làm hỏng`);
    const elf = elfOf(asm); let caught; try { caught = bad(elf) > 0; } catch { caught = true; }
    assert.ok(caught, `${name}: bài so không phát hiện`);
  }
});
