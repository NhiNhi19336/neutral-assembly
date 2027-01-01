// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Bài thử dự án phụ chip/: so từng byte với trình hợp ngữ chuẩn, cài lỗi cố ý phải bị bắt, ví dụ chạy thật, bộ ghép từ chối mã sai.
// Tests for the chip/ side project.
"use strict";
const test = require("node:test"), assert = require("node:assert");
const fs = require("fs"), os = require("os"), path = require("path"), cp = require("child_process");
const { CHIP, ghep, elf } = require("../chip/ghep.js");
const { soKhop, soCheo } = require("../chip/kiem.js");
const { run } = require("../tools/gia-lap-arm64.js");
const VI = path.join(__dirname, "..", "chip", "vi-du");
const co = c => { try { cp.execFileSync("sh", ["-c", `command -v ${c}`], { stdio: "pipe" }); return true; } catch { return false; } };

for (const c of Object.keys(CHIP)) {
  test(`${c}: khớp từng byte với trình hợp ngữ chuẩn`, t => {
    const r = soKhop(c);
    if (r.bo_qua) return t.skip(r.bo_qua);
    t.diagnostic(`${r.so_lenh} lệnh, ${r.so_dang} dạng, ${r.cong_cu}`);
    assert.strictEqual(r.so_dang, CHIP[c].bang.length, "có dạng chưa vào bài so");
    assert.deepStrictEqual(r.loi, []);
  });
  test(`${c}: so chéo với LLVM (llvm-mc)`, t => {
    const r = soCheo(c);
    if (r.bo_qua) return t.skip(r.bo_qua);
    t.diagnostic(`${r.so_lenh} lệnh, ${r.so_dang} dạng, ${r.cong_cu}`);
    assert.strictEqual(r.so_dang, CHIP[c].bang.length, "có dạng chưa vào bài so chéo");
    assert.deepStrictEqual(r.loi, []);
  });
}

// Cài lỗi cố ý: đổi một bit trong bảng, hoặc làm hỏng byte cuối của một dạng; bài so phải báo hỏng đúng dạng đó.
const hong = (chip, so, sua) => ({ ...chip, bang: chip.bang.map(e => e.so === so ? sua({ ...e }) : e) });
const lech = (chip, so) => ({ ...chip, ma: (e, o, c) => { const b = chip.ma(e, o, c); if (e.so === so) b[b.length - 1] ^= 1; return b; } });
const CAI = {
  "x86-64": [["@41", c => hong(c, "@41", e => (e.op = [0x2b], e))], ["@129:5", c => hong(c, "@129:5", e => (e.k = 4, e))], ["@15:132", c => lech(c, "@15:132")], ["@80", c => lech(c, "@80")],
    ["@15:182", c => hong(c, "@15:182", e => (e.op = [0x0f, 0xb7], e))], ["@15:79", c => hong(c, "@15:79", e => (e.op = [0x0f, 0x4e], e))],
    ["@136", c => lech(c, "@136")], ["@211:4", c => hong(c, "@211:4", e => (e.k = 5, e))],
    ["@256:1", c => hong(c, "@256:1", e => (e.op = [0x03], e))], ["@242:15:88", c => hong(c, "@242:15:88", e => (e.op = [0x0f, 0x59], e))],
    ["@102:129:5", c => lech(c, "@102:129:5")], ["@102:1", c => hong(c, "@102:1", e => (e.op = [0x03], e))], ["@102:15:254", c => hong(c, "@102:15:254", e => (e.op = [0x0f, 0xfd], e))],
    ["@243:15:184", c => hong(c, "@243:15:184", e => (e.pre = [0xf2], e))], ["@102:15:58:11", c => hong(c, "@102:15:58:11", e => (e.op = [15, 58, 9], e))],
    ["@256:242:15:44", c => hong(c, "@256:242:15:44", e => (e.wq = true, e))], ["@32", c => hong(c, "@32", e => (e.op = [0x22], e))],
    ["@141", c => ({ ...c, ma: (e, o, k) => c.ma(e, e.so === "@141" ? o.map(x => x && x.nhan ? { ...x, d: x.d + 1 } : x) : o, k) })],
    ["@139", c => ({ ...c, ma: (e, o, k) => c.ma(e, e.so === "@139" ? o.map(x => x && x.i !== undefined ? { ...x, s: x.s === 8 ? 4 : x.s * 2 } : x) : o, k) })]],
  arm64: [["@1", c => hong(c, "@1", e => (e.goc ^= 1 << 21, e))], ["@28", c => hong(c, "@28", e => (e.goc ^= 1 << 23, e))], ["@32", c => lech(c, "@32")], ["@42", c => lech(c, "@42")],
    ["@50", c => hong(c, "@50", e => (e.goc ^= 1 << 30, e))], ["@55", c => lech(c, "@55")], ["@65", c => hong(c, "@65", e => (e.goc ^= 1 << 12, e))], ["@70", c => lech(c, "@70")],
    ["@74", c => hong(c, "@74", e => (e.goc = (e.goc | 1 << 31) >>> 0, e))], ["@113", c => hong(c, "@113", e => (e.goc ^= 1 << 22, e))], ["@143", c => lech(c, "@143")]],
};
for (const [c, ds] of Object.entries(CAI)) for (const [so, f] of ds) {
  test(`${c}: lỗi cài vào ${so} bị bắt`, t => {
    const r = soKhop(c, f(CHIP[c]));
    if (r.bo_qua) return t.skip(r.bo_qua);
    assert.ok(r.loi.length > 0, "lỗi cài vào mà bài so không thấy");
    assert.ok(r.loi.some(l => l.startsWith(so + " ")), "báo hỏng nhưng không đúng dạng: " + r.loi[0]);
  });
}

// Ví dụ chạy thật: x86-64 chạy thẳng nếu máy là Linux x86-64; ARM64 chạy trong bộ giả lập, qemu-aarch64 nếu có, và thẳng nếu máy là Linux ARM64.
// bam: FNV-1a 64 bit của "xin chao @_x", tính độc lập bằng BigInt ở dưới.
const fnv = s => { let h = 0xcbf29ce484222325n; for (const c of Buffer.from(s)) h = BigInt.asUintN(64, (h ^ BigInt(c)) * 0x100000001b3n); return h.toString(16).padStart(16, "0"); };
// bam32: FNV-1a 32 bit; so-thuc: tổng 1/k² (k = 1..1000), p = căn(6s), phần nguyên p*1e9 với số thực 64 bit và qua số thực 32 bit.
const fnv32 = s => { let h = 0x811c9dc5; for (const c of Buffer.from(s)) h = Math.imul(h ^ c, 0x01000193) >>> 0; return h.toString(16).padStart(8, "0"); };
const soThuc = () => { let s = 0; for (let k = 1; k <= 1000; k++) s += 1 / (k * k); const p = Math.sqrt(s * 6); return `${Math.trunc(p * 1e9)} ${Math.trunc(Math.fround(p) * 1e9)}\n`; };
const MONG = { chao: { out: "xin chao\n", code: 0 }, fib: { out: "", code: 55 }, tong: { out: "", code: 15 },
  "de-quy": { out: "6765\n", code: 0 }, "sap-xep": { out: "-7 -3 0 1 5 12 42 99\n", code: 0 },
  "chu-hoa": { out: "XIN CHAO, THE GIOI @_X!\n", code: 24 }, bam: { out: fnv("xin chao @_x") + "\n", code: 0 },
  bam32: { out: fnv32("xin chao @_x") + "\n", code: 0 }, "so-thuc": { out: soThuc(), code: 0 } };
const chayThat = (file, chip) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "atx-chip-")), f = path.join(tmp, "a.elf");
  try { fs.writeFileSync(f, elf(chip, ghep(chip, fs.readFileSync(file, "utf8")).ma), { mode: 0o755 }); return cp.spawnSync(f, { encoding: "utf8" }); }
  finally { fs.rmSync(tmp, { recursive: true, force: true }); }
};
const linux = os.platform() === "linux";
for (const [ten, m] of Object.entries(MONG)) {
  test(`ví dụ ${ten}: x86-64 chạy thẳng`, t => {
    if (!linux || os.arch() !== "x64") return t.skip("máy không phải Linux x86-64");
    const r = chayThat(path.join(VI, `${ten}.x86-64.lenh`), "x86-64");
    assert.strictEqual(r.stdout, m.out); assert.strictEqual(r.status, m.code);
  });
  test(`ví dụ ${ten}: ARM64 trong bộ giả lập, qemu, chip thật`, t => {
    const file = path.join(VI, `${ten}.arm64.lenh`), bin = elf("arm64", ghep("arm64", fs.readFileSync(file, "utf8")).ma);
    const g = run(bin);
    assert.strictEqual(Buffer.from(g.stdout).toString(), m.out); assert.strictEqual(g.code, m.code);
    const q = ["qemu-aarch64-static", "qemu-aarch64"].find(co);
    if (q && !(linux && os.arch() === "arm64")) {
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "atx-chip-")), f = path.join(tmp, "a.elf");
      try { fs.writeFileSync(f, bin, { mode: 0o755 }); const r = cp.spawnSync(q, [f], { encoding: "utf8" }); assert.strictEqual(r.stdout, m.out); assert.strictEqual(r.status, m.code); t.diagnostic("qemu: qua"); }
      finally { fs.rmSync(tmp, { recursive: true, force: true }); }
    }
    if (linux && os.arch() === "arm64") { const r = chayThat(file, "arm64"); assert.strictEqual(r.stdout, m.out); assert.strictEqual(r.status, m.code); t.diagnostic("chip thật: qua"); }
  });
}

// Chạy nghĩa (chip/nghia.js): mỗi dạng chạy thật với nhiều bộ số, so với cách tính riêng bằng JS; cài lỗi cố ý (dạng X ghép
// thành mã dạng Y) phải bị bắt. pop/ret/syscall (x86) và svc/adr/ldr nhãn (ARM) không có ca riêng: chương trình nào cũng dùng.
const { kiemNghia } = require("../chip/nghia.js");
const chayElf = lenh => bin => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "atx-nghia-")), f = path.join(tmp, "a.elf");
  try { fs.writeFileSync(f, bin, { mode: 0o755 }); const r = lenh ? cp.spawnSync(lenh, [f], { maxBuffer: 1 << 28 }) : cp.spawnSync(f, [], { maxBuffer: 1 << 28 });
    if (r.status !== 0) throw new Error(`mã thoát ${r.status} ${r.signal || ""}`); return r.stdout; }
  finally { fs.rmSync(tmp, { recursive: true, force: true }); }
};
const giaLap = bin => { const g = run(bin); if (g.code !== 0) throw new Error("bộ giả lập: mã thoát " + g.code); return Buffer.from(g.stdout); };
const hongDang = (ten, X, Y) => { const c = CHIP[ten], ex = c.bang.find(e => e.so === X), ey = c.bang.find(e => e.so === Y);
  assert.ok(ex && ey && ex.kieu === ey.kieu); return { ...c, ma: (e, o, k) => c.ma(e === ex ? ey : e, o, k) }; };
const soCua = (ten, t) => CHIP[ten].bang.find(e => e.ten === t && !e.w32).so;
const xongNghia = (t, r, it) => { t.diagnostic(`${r.so_dang - r.khong_chay.length} dạng, ${r.so_ca} ca`); assert.deepStrictEqual(r.loi, []); assert.ok(r.so_dang - r.khong_chay.length >= it); };
test("chạy nghĩa x86-64: chạy thẳng, so cách tính riêng", t => {
  if (!linux || os.arch() !== "x64") return t.skip("máy không phải Linux x86-64");
  xongNghia(t, kiemNghia("x86-64", chayElf()), 387);
  for (const [X, Y] of [["@242:15:93", "@242:15:95"], ["@15:76", "@15:79"], ["@256:1", "@1"], ["@15:142", "@15:143"],
    ["@102:1", "@1"], ["@102:193:4", "@256:193:4"], ["@102:15:254", "@102:15:253"], ["@102:15:109", "@102:15:108"], ["@102:15:89", "@15:89"],
    ["@15:188", "@15:189"], ["@256:243:15:184", "@15:175"], ["@102:15:58:10", "@102:15:58:11"], ["@8", "@32"], ["@252", "@253"], ["@243:164", "@243:170"]])
    assert.ok(kiemNghia("x86-64", chayElf(), {}, hongDang("x86-64", X, Y)).so_loi > 0, `cài lỗi ${X} → ${Y} không bị bắt`);
});
test("chạy nghĩa ARM64: bộ giả lập, qemu, chip thật", t => {
  const g = kiemNghia("arm64", giaLap, { tungDang: true });
  assert.ok(g.khong_chay.every(l => l.startsWith(soCua("arm64", "fcsel") + " ")), "bộ giả lập không chạy được: " + g.khong_chay.join("; "));
  xongNghia(t, g, 142);
  for (const [X, Y] of [[soCua("arm64", "csinv"), soCua("arm64", "csneg")], [soCua("arm64", "fmin"), soCua("arm64", "fmax")], ["@60", "@58"]])
    assert.ok(kiemNghia("arm64", giaLap, { tungDang: true }, hongDang("arm64", X, Y)).so_loi > 0, `cài lỗi ${X} → ${Y} không bị bắt`);
  const q = ["qemu-aarch64-static", "qemu-aarch64"].find(co);
  if (q && !(linux && os.arch() === "arm64")) { xongNghia(t, kiemNghia("arm64", chayElf(q)), 143); t.diagnostic("qemu: qua"); }
  if (linux && os.arch() === "arm64") { xongNghia(t, kiemNghia("arm64", chayElf()), 143); t.diagnostic("chip thật: qua"); }
});

// Số đã phát hành là số khóa: thứ tự và mã máy của 360 số x86-64, 146 số ARM64 đầu không được đổi. Chỉ nối thêm phía sau.
test("số cũ ghép ra y như trước", () => {
  const KHOA = { "x86-64": [360, "e118aa7f4e64d3b505adb0284cc85758db3ae0a8f95304266afc25c775b55290"], arm64: [146, "e42202faa766e3b460ff6bd231ba5d8347d338f9f0d24203bfa3f44e301d4a4c"] };
  for (const [c, [n, bam]] of Object.entries(KHOA)) {
    const h = require("crypto").createHash("sha256"), mau = { r: 9, x: 9, m: "[7+16]", rm: "[7+16]", xm: "[7+16]", nhan: "dau", dk: 3, dich: 16 };
    for (const e of CHIP[c].bang.slice(0, n)) {
      const ops = CHIP[c].toanHang(e).map((t, i) => t === "r" ? 9 + i : mau[t] || 8);
      h.update(`${e.so} ${Buffer.from(ghep(CHIP[c], `@0:1 dau\n${e.so} ${ops.join(" ")}`).ma).toString("hex")}\n`);
    }
    assert.strictEqual(h.digest("hex"), bam, c);
  }
});

const LINUX = { skip: !linux || os.arch() !== "x64" ? "máy không phải Linux x86-64" : false };
test("ô nhớ tại nhãn [nhãn+d]: đọc, ghi, cả khi sau độ dời còn số viết liền", LINUX, () => {
  const src = `@199:0 [o+8] 1000\n@131:0 [o+8] 7\n@129:0 [o+8] 70000\n@128:7 [chu+1] 98\n@15:133 sai\n@139 0 [o+8]\n@107 1 [o] 3\n@1 0 1\n@141 2 [het-8]\n@59 0 [2]
    @15:133 sai\n@256:184 7 42\n@233 ra\n@0:1 sai\n@256:184 7 1\n@0:1 ra\n@256:184 0 60\n@15:5\n@0:1 chu\n@0:2 97 98\n@0:1 o\n@0:2 5 ${"0 ".repeat(15)}\n@0:2 ${[...Buffer.from(new BigInt64Array([71022n]).buffer)].join(" ")}\n@0:1 het`;
  const f = path.join(os.tmpdir(), `atx-rip-${process.pid}`);
  try { fs.writeFileSync(f, elf("x86-64", ghep("x86-64", src).ma), { mode: 0o755 }); assert.strictEqual(cp.spawnSync(f).status, 42);
    fs.writeFileSync(f, elf("x86-64", ghep("x86-64", "@15:11").ma)); assert.strictEqual(cp.spawnSync(f).signal, "SIGILL"); }
  finally { fs.rmSync(f, { force: true }); }
});

test("từ @_x ra tệp toàn số: trình ghép tu-ghep/ dịch qua chip/ ghép bài y như Node", LINUX, () => {
  const { doi } = require("../chip/tu-x64.js"), { assemble } = require("../src/ghep.js"), N = require("../src/x64-nhanh.js");
  const doc = f => fs.readFileSync(path.join(__dirname, "..", f)), tmp = fs.mkdtempSync(path.join(os.tmpdir(), "atx-noi-")), f = path.join(tmp, "a");
  const dung = nguon => { const s = doi(N.compile(assemble(nguon).bytes).asm); fs.writeFileSync(f, elf("x86-64", ghep("x86-64", s).ma), { mode: 0o755 }); return s; };
  try {
    const s = dung(doc("tu-ghep/atx.lenh").toString());
    assert.ok(s.split("\n").every(l => !l || /^(# .*|(@\d+(:\d+)*( |$)([^@\s]+( |$))*)+)$/.test(l)), "có dòng không phải số @ và toán hạng");
    for (const b of ["tu-ghep/atx.lenh", "vi-du/xin-chao-wasi.lenh"]) {
      const r = cp.spawnSync(f, [], { input: doc(b), maxBuffer: 1 << 26 });
      assert.strictEqual(r.status, 0); assert.ok(r.stdout.equals(Buffer.from(assemble(doc(b).toString()).bytes)), b);
    }
    dung(doc("vi-du/xin-chao-wasi.lenh").toString());
    assert.strictEqual(cp.spawnSync(f).stdout.toString(), "Xin chào, @_x!\n");
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  assert.throws(() => doi("    .text\n_start:\n    vaddps ymm0, ymm1, ymm2\n"), /dòng 3/);      // lệnh lạ thì báo, không đoán
});

test("bộ ghép từ chối mã sai, báo đúng dòng", () => {
  const sai = [
    ["x86-64", "@2 0 0", /dòng 1 @2: không có trong bảng/], ["x86-64", "@1 0", /cần 2 toán hạng/], ["x86-64", "@1 16 0", /thanh ghi 16/],
    ["x86-64", "@131:0 0 128", /ngoài -128..127/], ["x86-64", "@141 0 1", /ô nhớ/], ["x86-64", "\n@233 dau", /dòng 2: không có nhãn "dau"/],
    ["x86-64", "@0:1 a\n@0:1 a", /trùng/], ["x86-64", "@0:9 a", /chỉ thị lạ/], ["x86-64", "@0:2 256", /ngoài 0..255/],
    ["arm64", "@27 1 1 [2+8]", /khác nhau/], ["arm64", "@28 1 2 [1-16]", /gốc phải khác/], ["arm64", "@22 0 [1+4]", /chia hết 8/],
    ["arm64", "@0:2 1\n@41", /thẳng hàng/], ["arm64", "@12 0 1 8", /dịch phải là/], ["arm64", "@147", /không có trong bảng/],
    ["x86-64", "@198:0 0 5", /ô nhớ/], ["x86-64", "@15:182 0 [1+0] 0", /cần 2 toán hạng/],
    ["arm64", "@57 0 a\n@0:2 1\n@0:1 a\n@0:2 0 0 0", /bội của 4/], ["arm64", "@33 0 a\n@0:2 1 2\n@0:1 a", /bội của 4/],
    ["arm64", "@69 0 [1+256]", /-256 tới 255/], ["arm64", "@69 1 [1-16]", /gốc phải khác/], ["arm64", "@58 0 [1+2]", /chia hết 4/],
    ["arm64", "@55 0 64 a\n@0:1 a", /ngoài 0..63/],
    ["x86-64", "@139 0 [1+4*8]", /không được là rsp/], ["x86-64", "@139 0 [1+2*3]", /1, 2, 4 hay 8/], ["arm64", "@22 0 [1+2*8]", /không có ô nhớ/],
    ["x86-64", "@256:184 0 4294967296", /ngoài/], ["x86-64", "@102:184 0 65536", /ngoài/], ["arm64", "@104 0 1 32", /0 tới 31/], ["arm64", "@85 0 1 32", /0 hay 16/],
    ["arm64", "@143 0 [1+4]", /chia hết 8/], ["x86-64", "@139 0 [khong+8]", /không có nhãn "khong"/], ["arm64", "@22 0 [a]\n@0:1 a", /ô nhớ/],
  ];
  for (const [c, src, re] of sai) assert.throws(() => ghep(c, src), re, `${c}: ${src}`);
});
