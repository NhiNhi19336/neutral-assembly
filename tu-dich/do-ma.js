// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Rút bảng mã máy của chip lệnh 4 byte: gom mọi dạng câu bản JS sinh ra, hỏi clang từng dạng với nhiều số khác nhau, rồi tìm ô bit của mỗi số.
// Derives the encoding table of a 4-byte-instruction chip: collect every line shape the JS translator emits, ask clang for each shape with many numbers, fit the bit fields.
//   node tu-dich/do-ma.js arm64                   cần / needs clang, llvm-objcopy
//
// Dạng câu / a shape: "ldr w0,[sp,#]": số thanh ghi thành 0, số thành #, số âm #-, bội 4096 #K, nhãn @. Mỗi dòng bảng / a table line: dạng, mã gốc, loại nhãn, các ô.
// Ô / a field: "toán hạng chỗ rộng bậc dấu cộng ít nhất nhiều nhất bội": bit = (±(v >> bậc) + cộng) mod 2^rộng ở chỗ đó / operand pos width scale sign add min max multiple-of-2^k.
"use strict";
const fs = require("fs"), os = require("os"), path = require("path"), cp = require("child_process"), { REPO, NHAP, wasm } = require("./mau.js"), { bai, rng } = require("./bai.js");
const XR = "zero ra sp gp tp t0 t1 t2 s0 s1 a0 a1 a2 a3 a4 a5 a6 a7 s2 s3 s4 s5 s6 s7 s8 s9 s10 s11 t3 t4 t5 t6".split(" ");
const FR = "ft0 ft1 ft2 ft3 ft4 ft5 ft6 ft7 fs0 fs1 fa0 fa1 fa2 fa3 fa4 fa5 fa6 fa7 fs2 fs3 fs4 fs5 fs6 fs7 fs8 fs9 fs10 fs11 ft8 ft9 ft10 ft11".split(" ");
const CHIP = {
  arm64: { dich: b => require(path.join(REPO, "src/arm64.js")).compile(b).asm, co: ["--target=aarch64-linux-gnu"], bai: {},
    // tên thanh ghi -> [loại, số] / register name -> [class, number]
    thanhGhi: Object.fromEntries([..."wxqdsbhv"].flatMap(c => Array.from({ length: "wx".includes(c) ? 31 : 32 }, (_, i) => [c + i, [c, i]]))),
    // từ đặc biệt: 1 số của lệnh này thuộc về dạng, 2 số đứng sau từ này cũng vậy, 4 số từ 4096 trở lên ghi thành #K (bội 4096)
    // words whose numbers belong to the shape: 1 as mnemonic, 2 as a word; 4: numbers from 4096 up become #K, multiples of 4096
    tu: { cmp: 4, cmn: 4, add: 4, sub: 4, and: 1, orr: 1, eor: 1, tst: 1, ubfx: 1, lsl: 2 },
    nhan: m => ({ adrp: "PAGE", b: "B26", bl: "B26", cbz: "B19", cbnz: "B19", tbz: "B14", tbnz: "B14", add: "LO12", str: "LO12_8", ldr: "LO12_8" }[m] || (m.startsWith("b.") ? "B19" : null)) },
  // li, la, call, tail là nhiều lệnh, viết tay ở riscv64.mam; đích nhảy thử bằng "." vì clang nới lệnh nhảy tới nhãn lạ / multi-instruction pseudos live in riscv64.mam
  riscv64: { dich: b => require(path.join(REPO, "src/riscv64.js")).compile(b).asm, co: ["--target=riscv64-linux-gnu", "-march=rv64g", "-mabi=lp64d"], dau: ".option norvc; .option norelax; ",
    bai: { simd: false, nhap: require(path.join(REPO, "src/riscv64-wasi.js")).DONE.map(t => NHAP.findIndex(x => x[0] === t)) },
    thanhGhi: Object.fromEntries([["x", XR], ["f", FR]].flatMap(([c, a]) => a.map((t, i) => [t, [c, i]]))), ten: (c, i) => (c === "x" ? XR : FR)[i], dich0: ".", bo: /^(li|la|call|tail)$/,
    tu: {}, nhan: m => m === "j" ? "J" : m[0] === "b" ? "B" : null },
};
// câu -> { dang, so, khuc }; khuc: câu chừa chỗ \0 cho mỗi số / a line -> its shape, numbers, and itself with \0 for each number
function tach(cau, C) {
  const [, m, sau] = cau.match(/^(\S+) *(.*)$/), so = [];
  let lit = (C.tu[m] & 1) !== 0;
  const khuc = m + " " + sau.replace(/ /g, "").replace(/\{.*\}|#(-?)(\w+)|(_\w*|\.L\w+|fw?\d+|(?<![\w[])\d+[bf]\b)|\.\w+|(?<=\[)\d+|\w+/g, (x, am, n, nhan) => {
    if (n) {
      if (lit) return x;
      const v = /^0\d/.test(n) ? parseInt(n, 8) : Number(n), k = C.tu[m] & 4 && v > 4095;
      so.push(k ? v / 4096 : v); return "#" + (k ? "K" : am) + "\0";
    }
    if (nhan && !C.thanhGhi[x]) return "@";
    if (C.tu[x] & 2) lit = true;                                 // số sau lsl là một phần của dạng / the number after lsl is part of the shape
    if (C.thanhGhi[x]) { so.push(C.thanhGhi[x][1]); return C.thanhGhi[x][0] + "\0"; }
    if (/^\d/.test(x)) { so.push(+x); return "\0"; }
    return x;
  });
  return { dang: khuc.replace(/#([-K]?)\0/g, "#$1").replace(/\0/g, "0"), khuc, so, m };
}
const dien = (khuc, so, C) => { let i = 0; return khuc.replace(/([a-zK]?)\0/g, (_, k) => { const n = so[i++]; return k === "K" ? n * 4096 : k ? (C.ten ? C.ten(k, n) : k + n) : n; }); };

function hoi(cau, C, d) {                                        // clang ghép từng câu; câu nó chê cho null / clang assembles each line; refused lines give null
  const f = path.join(d, "a"), chay = ds => { fs.writeFileSync(f + ".s", (C.dau || "") + ds.join("\n").replace(/@/g, C.dich0 || "__s") + "\n"); return cp.spawnSync("clang", [...C.co, "-c", f + ".s", "-o", f + ".o"], { encoding: "utf8", maxBuffer: 1 << 28 }); };
  let r = chay(cau); const sai = new Set([...r.stderr.matchAll(/^\S+\.s:(\d+):\d+: error/gm)].map(x => x[1] - 1)), tot = cau.map((c, i) => sai.has(i) ? "" : c);
  if (sai.size) r = chay(tot);
  if (r.status) throw new Error(r.stderr.slice(0, 500));
  cp.execFileSync("llvm-objcopy", ["-O", "binary", "-j", ".text", f + ".o", f + ".bin"]);
  const b = fs.readFileSync(f + ".bin"); let k = 0;
  const ra = tot.map(c => c ? b.readUInt32LE(4 * k++) : null);
  if (4 * k !== b.length) throw new Error("có câu không dài 4 byte");
  return ra;
}
// tìm các ô bit của một toán hạng từ các cặp [v, mã] / fit the bit fields of one operand
function timO(cap, thu) {
  const D = cap.reduce((a, [, w]) => (a | (w ^ cap[0][1])) >>> 0, 0), o = [];
  for (let p = 0; p < 32; p++) {
    if (!(D >>> p & 1) || o.some(x => p >= x.pos && p < x.pos + x.w)) continue;
    const dat = []; for (let w = 1; p + w <= 32; w++) for (const neg of [0, 1]) for (const sc of [thu, 5]) { const M = 2 ** w, add = (((cap[0][1] >>> p) % M - (neg ? -1 : 1) * (cap[0][0] >> sc)) % M + M) % M, a = add > M / 2 && w > 1 ? add - M : add;
      if (Math.abs(a) < 100 && cap.every(([v, x]) => (((neg ? -1 : 1) * (v >> sc) + a) % M + M) % M === (x >>> p) % M)) dat.push({ pos: p, w, sc, neg, add: a }); }
    if (!dat.length) return null;
    const x = dat.filter(y => y.w === dat.at(-1).w)[0]; while (x.w > 1 && !(D >>> x.pos + x.w - 1 & 1)) { x.w--; } const M = 2 ** x.w; x.add = (x.add % M + M) % M; if (x.add > M / 2 && x.w > 1) x.add -= M; o.push(x);
  }
  return o;
}
const MAC_DINH = " 0 0 0 0 31 0";                              // thanh ghi thường: ô 5 bit / a plain register field
const SO = [...Array(66).keys(), 80, 127, 128, 255, 256, 504, 511, 512, 1000, 1008, 1024, 2047, 2048, 4080, 4095, 4096, 8190, 16380, 16384, 32760, 32768, 65520, 65535, 65536];

function dungBang(chip) {
  const C = CHIP[chip], d = fs.mkdtempSync(path.join(os.tmpdir(), "do-ma-")), mau = new Map();
  const them = asm => { for (let l of asm.split("\n")) { l = l.trim().replace(/^\d+:$/, ""); if (!l || /^(\/\/|#|\.)|:$/.test(l) || C.bo && C.bo.test(l.split(" ")[0])) continue; const t = tach(l, C); t.l = l; if (!mau.has(t.dang)) mau.set(t.dang, t); } };
  for (let i = 1; i <= 400; i++) them(C.dich(bai(i, C.bai)));
  // br_table quá 4096 đích; khung hàm to; chương trình WASI / more than 4096 br_table targets; a large frame; a WASI program
  them(C.dich(wasm({ types: [[[127], []]], codes: [[[[600, 126]], [2, 64, 32, 0, 14, 0x89, 0x20, ...Array(4106).fill(0), 11, 32, 0, 16, 0, 11]]] })));
  them(C.dich(wasm({ types: [[[], []], [[], [127]]], imports: [["wasi_snapshot_preview1", "sched_yield", 1]], codes: [[[], [11]]], exports: [["_start", 0, 1]] })));
  const ds = [...mau.values()].sort((a, b) => a.dang < b.dang ? -1 : 1), cau = [], cho = [];
  for (const t of ds) {
    const goc = t.khuc.match(/.\0/g) || [];
    if (goc.length !== t.so.length || tach(dien(t.khuc, t.so, C), C).dang !== t.dang) throw new Error("tách sai: " + t.l);
    t.n = t.so.map((_, i) => { const tg = /^[a-z]/.test(goc[i]); return (tg ? [...Array(32).keys()] : SO).map(v => { const s = t.so.slice(); s[i] = v; cho.push(cau.length); cau.push(dien(t.khuc, s, C)); return [v, cau.length - 1]; }); });
    t.g = cau.push(dien(t.khuc, t.so, C)) - 1;
  }
  const ma = hoi(cau, C, d), ra = [];
  for (const t of ds) {
    const ma0 = ma[t.g], goc = t.khuc.match(/.\0/g) || [], o = []; let tr = 0; if (ma0 === null) throw new Error("clang chê: " + cau[t.g]);
    t.n.forEach((ds, i) => {
      const nhan = ds.map(([v, k]) => [v, ma[k]]).filter(([v, w]) => w !== null && !(v === 0 && /#[-K]/.test(t.dang)));
      let kq = null, tren, bac;
      for (let k = nhan.length; k > 1 && !kq; k--) for (let sc = 0; sc < 5 && !kq; sc++) {
        const c = nhan.slice(0, k).filter(([v]) => v % (1 << sc) === 0); if (c.length < 2 || c.at(-1)[0] !== nhan[k - 1][0] || c.at(-1)[0] < t.so[i]) continue;
        const f = timO(c, sc); if (f) { kq = f; tren = /^[a-z]/.test(goc[i]) ? [0, 31] : [c[0][0], c.at(-1)[0]]; bac = sc; }
      }
      if (!kq) throw new Error(`không tìm được ô bit: ${t.dang}, số thứ ${i}`);
      for (const f of kq) { o.push([i, f.pos, f.w, f.sc, f.neg, f.add, ...tren, bac]); const m = (2 ** f.w - 1) * 2 ** f.pos; tr = (tr | m) >>> 0; }
    });
    t.goc = (ma0 & ~tr) >>> 0; t.o = o; t.nhan = t.dang.includes("@") ? C.nhan(t.m) : "-"; if (!t.nhan) throw new Error("nhãn lạ: " + t.dang);
    ra.push(`${t.dang}\t${t.goc.toString(16).padStart(8, "0")}\t${t.nhan}\t${o.map(x => x.join(" ").replace(MAC_DINH, "")).join("; ")}`.trimEnd());
  }
  // kiểm lại: số ngẫu nhiên trong khoảng, đổi mọi toán hạng cùng lúc / check with random numbers in every operand at once
  const r = rng(7), thu = ds.flatMap(t => Array.from({ length: 40 }, () => { const s = t.so.map((v, i) => { const f = t.o.find(x => x[0] === i); return f && f[7] !== 31 ? f[6] + (r(f[7] - f[6] + 1) >> f[8] << f[8]) : v; });
    let w = t.goc; for (const [i, p, n, sc, neg, add] of t.o) w += ((((neg ? -1 : 1) * (s[i] >> sc) + add) % 2 ** n + 2 ** n) % 2 ** n) * 2 ** p; return [dien(t.khuc, s, C), w]; }));
  const that = hoi(thu.map(x => x[0]), C, d); let dung = 0; thu.forEach(([c, w], i) => { if (that[i] === null) return; if (that[i] !== w) throw new Error(`${c}: clang ${that[i].toString(16)}, bảng ${w.toString(16)}`); dung++; });
  fs.rmSync(d, { recursive: true }); console.log(`${ds.length} dạng câu, ${cau.length} câu dò, ${dung} câu thử ngẫu nhiên trùng clang`);
  return ra.join("\n") + "\n";
}
// đọc lại tệp .bang cho tao.js / read a .bang file back for tao.js
const docBang = chip => fs.readFileSync(path.join(__dirname, chip + ".bang"), "utf8").trimEnd().split("\n").map(l => { const [dang, goc, nhan, o] = l.split("\t"); return { dang, goc: parseInt(goc, 16), nhan, o: o ? o.split("; ").map(x => (/^\d+ \d+ 5$/.test(x) ? x + MAC_DINH : x).split(" ").map(Number)) : [] }; });
module.exports = { CHIP, dungBang, docBang };
if (require.main === module) fs.writeFileSync(path.join(__dirname, process.argv[2] + ".bang"), dungBang(process.argv[2]));
