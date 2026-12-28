// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Kiểm các bộ dịch chip viết bằng @_x: hợp ngữ và tệp chạy phải trùng từng byte với bản JS (src/) đi qua LLVM.
// Checks the chip translators written in @_x: assembly text and programs must equal the JS translators' (src/) output through LLVM, byte for byte.
//   node --test tu-dich/tu-dich.test.js          cần / needs clang, lld, llvm; chương trình của chip khác chạy bằng qemu-aarch64, qemu-riscv64 / qemu runs programs of other chips
//   ATX_GIAY=30 ATX_HAT=9 …                      số giây cho bài ngẫu nhiên mỗi đích, hạt giống / seconds of random modules per target, seed
//   ATX_BO_THU=<thư mục .wasm> …                 thêm bộ thử chính thức, tách bằng wast2json / the official testsuite, split by wast2json
//   ATX_PHAN=0/4 …                               chỉ làm một phần tư bộ thử chính thức / one quarter of it, to run in parallel
"use strict";
const test = require("node:test"), assert = require("node:assert"), fs = require("fs"), os = require("os"), path = require("path"), cp = require("child_process");
const { REPO, NHAP, wasm: tep, uleb, sleb } = require("./mau.js"), nap = f => require(path.join(REPO, f)), { assemble } = nap("src/ghep.js");
const { bai, rng } = require("./bai.js"), { DICH } = require("./dich.js"), { tao, BO } = require("./tao.js"), mo = require("./chay.js"), { CHIP, dungBang } = require("./do-ma.js");
const GIAY = Number(process.env.ATX_GIAY || 5), HAT = Number(process.env.ATX_HAT || 1), CHON = process.env.ATX_CHIP, PHA = process.env.ATX_LENH;

const tam = fs.mkdtempSync(path.join(os.tmpdir(), "tu-dich-"));
test.after(() => fs.rmSync(tam, { recursive: true }));
const ghep = chu => Buffer.from(assemble(chu).bytes);
const liet = d => fs.readdirSync(path.join(REPO, d), { withFileTypes: true }).flatMap(e => { const f = path.join(d, e.name); return e.isDirectory() ? (/^(\.git|node_modules|chip)$/.test(f) ? [] : liet(f)) : f.endsWith(".lenh") ? [f] : []; });
const TEP = liet(".").flatMap(f => { try { return [[f, ghep(fs.readFileSync(path.join(REPO, f), "utf8"))]]; } catch { return []; } });   // tệp thư viện lẻ không tự ghép được / lone library files do not assemble

// Mỗi bài sai đúng một luật; bài cùng dòng đầu là bản đúng / each module breaks exactly one rule; the first of each list is the valid neighbour
const than = (b, kieu = [[], []], m = {}) => tep({ types: [kieu, [[127], []]], codes: [[[], [...b, 11]]], mem: [1, 1], ...m });
const byte = (...x) => Uint8Array.from([0, 97, 115, 109, 1, 0, 0, 0, ...x]);
const LUAT = {
  "LEB128": [than([65, 0xff, 0x80, 0, 26]), than([65, 0x80, 0x80, 0x80, 0x80, 0x80, 0, 26]), than([32, 0x80, 0x80, 0x80, 0x80, 0x10, 26], [[127], []]), than([65, 0xff, 0xff, 0xff, 0xff, 0x0f, 26])],
  "thứ tự phần": [byte(1, 4, 1, 96, 0, 0, 5, 3, 1, 0, 1), byte(5, 3, 1, 0, 1, 1, 4, 1, 96, 0, 0), byte(5, 3, 1, 0, 1, 5, 3, 1, 0, 1)],
  "tên xuất": [than([], undefined, { exports: [["a", 0, 0], ["b", 0, 0]] }), than([], undefined, { exports: [["a", 0, 0], ["a", 0, 0]] }), than([], undefined, { exports: [["a", 0, 1]] })],
  "if thiếu else": [than([65, 0, 4, 127, 65, 1, 5, 65, 2, 11, 26]), than([65, 0, 4, 127, 65, 1, 11, 26])],
  "br_table": [than([2, 64, 65, 0, 14, 1, 0, 1, 11]), than([2, 127, 65, 1, 65, 0, 14, 1, 0, 1, 11, 26]), than([65, 0, 14, 1, 0, 9])],
  "căn lề": [than([65, 0, 40, 2, 0, 26]), than([65, 0, 40, 3, 0, 26]), than([65, 0, 45, 1, 0, 26])],
  "làn": [than([...Array(18).fill(0).with(0, 253).with(1, 12), 253, 27, 3, 26]), than([...Array(18).fill(0).with(0, 253).with(1, 12), 253, 27, 4, 26]), than([...Array(18).fill(0).with(0, 253).with(1, 12), 253, 21, 16, 26])],
  "ref.func": [than([210, 0, 26], undefined, { exports: [["a", 0, 0]] }), than([210, 0, 26])],
  "biến toàn cục": [than([65, 0, 36, 0], undefined, { globals: [[127, 1, 65, 0, 11]] }), than([65, 0, 36, 0], undefined, { globals: [[127, 0, 65, 0, 11]] }), than([], undefined, { globals: [[126, 0, 65, 0, 11]] })],
  "đoạn dữ liệu": [than([252, 9, 0], undefined, { demDoan: 1, datas: [[1, 0]] }), than([252, 9, 0], undefined, { datas: [[1, 0]] }), than([], undefined, { datas: [[0, 65, 0xff, 0xff, 3, 11, 2, 0, 0]] })],
  "hàm nhập": [than([], undefined, { imports: [["wasi_snapshot_preview1", "proc_exit", 1]] }), than([], undefined, { imports: [["wasi_snapshot_preview1", "proc_exit", 0]] }), than([], undefined, { imports: [["wasi_snapshot_preview1", "proc_exi", 1]] })],
};

// Bài ở sát các ngưỡng; bài nào bản JS hay LLVM chê thì bản @_x cũng phải chê / modules at the thresholds; what JS or LLVM refuses must be refused here too
const CO_BAN = CHIP.riscv64.bai.nhap, HANG = (() => {               // 2^i ± d, và tổng hiệu của vài khúc bit ở chỗ bất kỳ / 2^i ± d, and sums of random bit runs
  const r = rng(11), a = []; for (let i = 0n; i < 64n; i++) for (const d of [-1n, 0n, 1n, 0x7ffn, 0x800n]) a.push((1n << i) + d, -(1n << i) + d);
  for (let i = 0; i < 2000; i++) { let v = 0n; for (let k = 1 + r(4); k--;) { const x = BigInt(r(1 << [4, 8, 12, 13, 16, 20, 30][r(7)])) << BigInt(r(64)); v = r(2) ? v + x : v - x; } a.push(v); }
  return a.map(v => BigInt.asIntN(64, v)); })();
const N = 0x7e, dai = (n, b, kieu, m) => tep({ types: [kieu || [[], []], [[127], []]], codes: [[[[n, N]], [...b, 11]]], mem: [1, 1], ...m });
const NGUONG = {
  "br_table 4 107 đích": dai(0, [2, 64, 32, 0, 14, 0x8a, 0x20, ...Array(4107).fill(0), 11], [[127], []]),
  ...Object.fromEntries([4091, 4092, 4093, 4094].map(n => [`khung hàm ${n} biến`, dai(n, [66, 1, 26])])),
  ...Object.fromEntries([510, 511, 512, 2046, 2047, 2048, 2049].map(n => [`gọi hàm, tham số ở ô ${n}`, dai(n, [65, 1, 16, 1], undefined, { funcs: [0, 1], codes: [[[[n, N]], [65, 1, 16, 1, 65, 0, 4, 64, 11, 11]], [[], [11]]] })])),
  ...Object.fromEntries([0, 4095, 4096, 65535, 65536, 0x7fffffff, 0x80000000, 0xffffffff].map(v => [`độ lệch bộ nhớ ${v}`, dai(0, [65, 0, 45, 0, ...uleb(v), 26])])),
  // RISC-V: ô, biến toàn cục, kết quả quanh mốc 2 047 byte; hằng 64 bit đủ kiểu; lệnh nhảy có điều kiện quanh mốc 4 KB
  // RISC-V: slots, globals and results around 2 047 bytes; 64-bit constants of every kind; conditional branches around 4 KB
  ...Object.fromEntries([250, 251, 252, 253, 254, 255, 256].map(n => [`ô quanh 2 047 byte, ${n} biến`, dai(n, [65, 1, 65, 2, 106, 65, 0, 65, 7, 65, 1, 27, 71, 4, 64, 66, 5, 33, ...uleb(n - 1), 11])])),
  "đọc ghi bộ nhớ, bảng ở ô xa": dai(400, [65, 0, 65, 0, 40, 2, 9, 54, 2, 0xb9, 0x60, 65, 1, 37, 1, 26, 252, 16, 1, 26], undefined, { tables: [[112, 1], [111, 9]] }),
  ...Object.fromEntries([254, 255, 256, 257, 300].map(n => [`${n} tham số và kết quả`, dai(0, Array.from({ length: n }, (_, i) => [32, ...uleb(i)]).flat(), [Array(n).fill(N), Array(n).fill(N)])])),
  "biến toàn cục quanh 2 047 byte": tep({ codes: [[[], [...[254, 255, 256, 257].flatMap(i => [35, ...uleb(i), 36, ...uleb(i)]), 11]]], globals: Array(300).fill([N, 1, 66, 0, 11]) }),
  "hằng 64 bit": tep({ codes: [[[], [...HANG.flatMap(v => [66, ...sleb(v), 26]), 11]]] }),
  // danh sách thứ hai được tìm sao cho có một lệnh nhảy dài đúng 4 096 byte / the second list was searched for: one branch spans exactly 4 096 bytes
  ...Object.fromEntries([Array.from({ length: 60 }, (_, k) => k * 7 % 11), [2, 6, 1, 5, 6, 2, 1, 5, 0, 6, 5, 4, 3, 8, 0, 1, 1, 3, 7, 8, 1, 3, 9, 10, 3, 1, 3, 0, 0, 10, 6, 1, 3, 5, 3, 9, 5, 9]]
    .map(ds => [`${ds.length} hàm nhập`, tep({ types: [[[], []], ...CO_BAN.map(i => NHAP[i][1])], imports: ds.map(k => ["wasi_snapshot_preview1", NHAP[CO_BAN[k]][0], k + 1]), codes: [[[], [11]]] })])),
  ...Object.fromEntries([4096, 4097].map(n => [`${n} biến toàn cục`, tep({ codes: [[[], [35, ...uleb(n - 1), 26, 11]]], globals: Array(n).fill([N, 0, 66, 0, 11]) })])),
  ...Object.fromEntries([1017, 1018, 1019, 1020, 1021, 1022].map(n => [`khung rộng ${n} biến`, tep({ codes: [[[[n, 0x7b]], [32, 0, 26, 11]]] })])),
};

for (const chip of BO) {
  if (CHON && CHON !== chip) continue;
  const LENH = PHA || path.join(__dirname, chip + ".lenh"), wasm = ghep(fs.readFileSync(LENH, "utf8")), chay = mo(wasm);
  test(`${chip}.lenh đúng là đầu ra của tao.js / is what tao.js generates`, { skip: !!PHA }, () => assert.ok(fs.readFileSync(LENH, "utf8") === tao(chip)));

  // bảng mã máy rút từ clang phải đúng như tệp đang có / the encoding table derived from clang must be the committed one
  if (CHIP[chip]) test(`${chip}.bang đúng là đầu ra của do-ma.js / is what do-ma.js derives`, { skip: !!PHA }, () => assert.ok(fs.readFileSync(path.join(__dirname, chip + ".bang"), "utf8") === dungBang(chip)));

  for (const D of DICH.filter(d => d.chip === chip)) {
    // So một mô-đun: cùng nhận thì trùng chữ, cùng từ chối thì không ghi gì. tep: so cả tệp chạy / compare one module; tep: the program file too
    // "som": bản JS nhận một mã ngoài WebAssembly 2.0 mà V8 cho qua, bản này báo lỗi / JS accepts an opcode beyond WebAssembly 2.0 that V8 allows
    const so = (ten, b, dem, tep) => {
      let js, loi;
      try { js = D.dich(b); } catch (e) { loi = e; }
      const r = chay(b, [...D.doi, "-s"]);
      if (loi) { assert.ok(r.ma === 1 && !r.ra.length && r.loi, `${ten}: bản JS báo "${loi.message}", bản @_x nhận`); dem.tuChoi++; return; }
      if (r.ma && dem.hong) { assert.match(r.loi, /chưa hỗ trợ|căn lề/, ten); dem.som++; return; }
      assert.equal(r.ma, 0, `${ten}: ${r.loi}`);
      if (r.ra.toString() !== js) { const a = js.split("\n"), c = r.ra.toString().split("\n"), k = a.findIndex((x, i) => x !== c[i]); assert.fail(`${ten}: khác ở dòng ${k + 1}\nJS:  ${a.slice(k, k + 3).join(" | ")}\n@_x: ${c.slice(k, k + 3).join(" | ")}`); }
      dem.trung++;
      if (tep) { 
        const t = chay(b, D.doi); let y;
        try { y = D.noi(js, tam); } catch { assert.ok(t.ma === 1 && !t.ra.length && t.loi, `${ten}: LLVM chê, bản @_x nhận`); dem.tuChoi++; return; }
        assert.equal(t.ma, 0, `${ten}: ${t.loi}`); assert.ok(t.ra.equals(y), `${ten}: tệp chạy khác byte`); dem.tep++;
      }
    };
    const moi = hong => ({ trung: 0, tep: 0, tuChoi: 0, som: 0, hong }), ke = (t, d) => t.diagnostic(`${d.trung} mô-đun trùng chữ, ${d.tep} tệp chạy trùng byte, ${d.tuChoi} cùng từ chối, ${d.som} báo sớm`);

    test(`${D.ten}: mọi tệp .lenh trong repo, kể cả chính bộ dịch / every .lenh file, itself included`, t => { const d = moi(); for (const [f, b] of TEP) so(f, b, d, true); ke(t, d); });
    test(`${D.ten}: mô-đun ngẫu nhiên / random modules`, t => {
      const d = moi(), het = Date.now() + GIAY * 1000;
      for (let h = HAT; h < HAT + 60 || Date.now() < het; h++) so(`hạt ${h}`, bai(h, D.bai), d, h < HAT + 30);
      ke(t, d);
    });
    test(`${D.ten}: mô-đun bị sửa hỏng / corrupted modules`, t => {
      const d = moi(true), r = rng(HAT + 77), het = Date.now() + GIAY * 1000, goc = [...TEP.map(x => x[1]).filter(b => b.length < 5000), ...Array.from({ length: 30 }, (_, i) => bai(HAT + 1000 + i, D.bai))];
      for (let i = 0; i < 1500 || Date.now() < het; i++) {
        const b = Buffer.from(goc[r(goc.length)]);
        for (let n = 1 + r(3); n--;) { const p = 8 + r(b.length - 8); if (r(3) === 0) b[p] ^= 1 << r(8); else if (r(2)) b[p] = r(256); else b[p] = b[8 + r(b.length - 8)]; }
        so(`hạt ${HAT}, bài hỏng ${i}: ${b.length < 400 ? b.toString("hex") : ""}`, r(9) ? b : b.subarray(0, r(b.length)), d);
      }
      ke(t, d);
    });
    test(`${D.ten}: từng luật kiểm / one rule at a time`, () => {
      for (const [ten, [dung, ...sai]] of Object.entries(LUAT)) {
        const d = moi();
        if (ten !== "làn" || D.bai?.simd !== false) { so(ten, Buffer.from(dung), d); assert.equal(d.trung, 1, ten + ": bài đúng"); }
        for (const b of sai) so(ten, Buffer.from(b), d);
        assert.equal(d.tuChoi, sai.length, ten + ": bài sai");
      }
    });
    test(`${D.ten}: sát ngưỡng / at the thresholds`, t => { const d = moi(); for (const [ten, b] of Object.entries(NGUONG)) so(ten, Buffer.from(b), d, true); ke(t, d); });
    test(`${D.ten}: bộ thử chính thức của WebAssembly 2.0 / the official testsuite`, { skip: !process.env.ATX_BO_THU }, t => {
      const d = moi(), [i, n] = (process.env.ATX_PHAN || "0/1").split("/").map(Number), T = process.env.ATX_BO_THU;
      fs.readdirSync(T).filter(f => f.endsWith(".wasm")).forEach((f, k) => { if (k % n === i) so(f, fs.readFileSync(path.join(T, f)), d, true); });
      ke(t, d);
    });
  }
  // vòng kín: trình ghép và bộ dịch, đều là mã máy do bộ dịch này sinh ra, dựng lại chính nó; không có Node trong vòng / a closed loop without Node
  const may = DICH.find(d => d.chip === chip && d.chay);
  test(`${chip}: mã máy tự dựng lại chính nó / the native program rebuilds itself`, { skip: may ? false : "cần máy " + chip + " hay qemu" }, () => {
    const viet = (ten, b) => { const f = path.join(tam, ten); fs.writeFileSync(f, b, { mode: 0o755 }); return f; }, chayMay = (f, vao) => cp.execFileSync(...may.chay(f), { input: vao, maxBuffer: 1 << 28 });
    const d1 = viet("dich-1", chay(wasm).ra), atx = viet("atx", chayMay(d1, ghep(fs.readFileSync(path.join(REPO, "tu-ghep/atx.lenh"), "utf8")))), w = chayMay(atx, fs.readFileSync(LENH)), d2 = viet("dich-2", chayMay(d1, w));
    assert.ok(w.equals(wasm)); assert.ok(fs.readFileSync(d1).equals(fs.readFileSync(d2))); assert.ok(chayMay(d2, w).equals(fs.readFileSync(d2)));
  });
}
