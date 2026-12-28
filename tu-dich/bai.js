// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Sinh mô-đun .wasm hợp lệ ngẫu nhiên, đủ mọi mã lệnh, mọi loại đoạn và khối, 46 hàm WASI. Cùng hạt thì cùng mô-đun.
// Random valid .wasm modules covering every opcode, segment and block form and the 46 WASI functions. Same seed, same module.
"use strict";
const path = require("path"), { REPO, BM, wasm, uleb, sleb, vec } = require("./mau.js"), WASI = require(path.join(REPO, "src/wasi.js"));
const K = { i32: 127, i64: 126, f32: 125, f64: 124, v128: 123 }, FR = 112, XR = 111, NHAP = Object.entries(WASI.FUNCS);
const TAY = new Set(["bt", "lbl", "brt", "fn", "ci", "loc", "glb", "rt", "vt", "tbl"]);
const rng = hat => n => { hat = hat + 0x6D2B79F5 >>> 0; let t = Math.imul(hat ^ hat >>> 15, hat | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) % n; };

function bai(hat, { simd = true, nhap = true } = {}) {
  const r = rng(hat), lay = a => a[r(a.length)], day = (n, f) => Array.from({ length: n }, (_, i) => f(i)), rong = simd && r(2);
  const KIEU = [127, 126, 125, 124, FR, XR, ...(rong ? [123] : [])];
  const MA = BM.OPS.filter(o => o.pop && !TAY.has(o.imm) && ![0, 1, 5, 11, 15].includes(o.code) && (rong || o.code !== 253)), theo = {}, cau = [];
  for (const o of MA) (o.push.length ? theo[K[o.push[0]]] ??= [] : cau).push(o);
  const im = nhap && r(3) ? day(1 + r(4), () => nhap === true ? (hat * 7 + r(46)) % 46 : nhap[(hat * 7 + r(46)) % nhap.length]) : [], types = [[[], []], ...im.map(i => NHAP[i][1]), ...day(5, () => [day(r(5), () => lay(KIEU)), day(r(4), () => lay(KIEU))])];
  const nf = 3 + r(4), funcs = day(nf, () => im.length + 1 + r(5)), kieuHam = [...im.map((_, i) => i + 1), ...funcs], tong = kieuHam.length;
  const tables = [[FR, 4 + r(9), 20 + r(99)], [FR, 6], [XR, 3, 3 + r(5)]], globals = KIEU;
  const so32 = () => lay([0, 1, 2, 127, 128, 255, 32767, 65535, 65536, 0x7fffffff, 0x80000000, 0xffffffff, r(1 << 30), r(300)]) | 0, so64 = () => lay([0n, 1n, -1n, 1n << 31n, 1n << 32n, -(1n << 63n), BigInt(so32()), BigInt(so32()) << 29n]);
  const tho = n => day(n, () => r(3) ? r(256) : 0), hang = t => t === 127 ? [65, ...sleb(so32())] : t === 126 ? [66, ...sleb(so64())] : t === 125 ? [67, ...tho(4)] : t === 124 ? [68, ...tho(8)] : t === 123 ? [253, 12, ...tho(16)] : t === FR && r(2) ? [210, ...uleb(r(tong))] : [208, t];
  const dem = o => ({ mem: () => [r((o.align || 0) + 1), ...uleb(lay([0, 0, 1, 8, 200, 65535, 0x7fffffff, 0xffffffff]))], ln: () => [r(o.lanes)], v16: () => tho(16), shf: () => day(16, () => r(32)), z: () => [0], zz: () => [0, 0], dat: () => [r(3)], dz: () => [r(3), 0], elm: () => [r(4)],
    et: () => lay([[0, 0], [1, 1], [2, 0], [3, 2]]), tt: () => lay([[0, 1], [1, 0], [2, 2], [0, 0]]), i32: () => sleb(so32()), i64: () => sleb(so64()), f32: () => tho(4), f64: () => tho(8) })[o.imm];
  const lenh = o => [o.code, ...(o.sub === undefined ? [] : uleb(o.sub)), ...(o.imm === "ml" ? [r(o.align + 1), ...uleb(r(500)), r(o.lanes)] : dem(o) ? dem(o)() : [])];
  function ham(k) {                                                // thân một hàm / one function body
    const [vao, raHam] = types[k], cb = day(r(6), () => [1 + r(3), lay(KIEU)]), loc = [...vao, ...cb.flatMap(([n, t]) => Array(n).fill(t))], nhan = [raHam];
    const bieu = (t, d) => {                                       // một giá trị kiểu t / one value of type t
      const e = (x = t) => bieu(x, d - 1), bl = loc.map((x, i) => x === t ? i : -1).filter(i => i >= 0);
      if (d <= 0) return bl.length && r(3) ? [32, ...uleb(lay(bl))] : hang(t);
      switch (r(13)) {
        case 0: return [...e(127), 4, t, ...khoi([t], d), 5, ...khoi([t], d), 11];
        case 1: return t < FR + 1 && t >= XR ? [...e(), ...e(), ...e(127), 28, 1, t] : [...e(), ...e(), ...e(127), ...(r(2) ? [27] : [28, 1, t])];
        case 2: return [2, t, ...khoi([t], d), 11];
        case 3: return [3, t, ...khoi([t], d, []), 11];
        case 4: { const f = kieuHam.map((_, i) => i).filter(i => types[kieuHam[i]][1].join() === String(t)); if (f.length) { const g = lay(f); return [...types[kieuHam[g]][0].flatMap(x => e(x)), 16, ...uleb(g)]; } break; }
        case 5: { const y = types.map((_, i) => i).filter(i => types[i][1].join() === String(t)); if (y.length) { const g = lay(y); return [...types[g][0].flatMap(x => e(x)), ...e(127), 17, ...uleb(g), r(2)]; } break; }
        case 6: { if (bl.length) return [...e(), 34, ...uleb(lay(bl))]; break; }
        case 7: return [35, ...uleb(globals.indexOf(t))];
        case 8: { const j = nhan.length - 1 - r(nhan.length), l = nhan[j]; if (l.join() === String(t)) return [...e(), ...e(127), 13, ...uleb(nhan.length - 1 - j)]; break; }
        case 9: { if (t === FR || t === XR) return [...e(127), 37, t === FR ? r(2) : 2]; if (t === 127) return lay([() => [...e(lay([FR, XR])), 209], () => { const g = r(3); return [...e(g < 2 ? FR : XR), ...e(127), 252, 15, g]; }, () => [252, 16, r(3)]])(); break; }
      }
      const o = theo[t] && lay(theo[t]); return o ? [...o.pop.flatMap(x => e(K[x])), ...lenh(o)] : hang(t);
    };
    const menh = d => {                                            // một câu không để lại gì / a statement
      const e = t => bieu(t, d - 1);
      switch (d <= 0 ? 1 : r(9)) {
        case 0: { const t = lay(KIEU); return [...e(t), 26]; }
        case 1: { if (!loc.length) return [1]; const i = r(loc.length); return [...e(loc[i]), 33, ...uleb(i)]; }
        case 2: { const i = r(globals.length); return [...e(globals[i]), 36, ...uleb(i)]; }
        case 3: { const o = lay(cau); return [...o.pop.flatMap(x => e(K[x])), ...lenh(o)]; }
        case 4: { const g = r(3), t = g < 2 ? FR : XR; return r(2) ? [...e(127), ...e(t), 38, g] : [...e(127), ...e(t), ...e(127), 252, 17, g]; }
        case 5: { const y = r(types.length), [p, q] = types[y], k = 2 + r(2); return [...p.flatMap(e), k, ...sleb(y), ...p.map(() => 26), ...khoi(q, d, k === 3 ? p : q), 11, ...q.map(() => 26)]; }
        case 6: { const y = types.findIndex(x => x[0].join() === x[1].join()), p = types[y][0]; return [...p.flatMap(e), ...e(127), 4, ...sleb(y), ...(nhan.push(p), menh(d - 1)), ...(nhan.pop(), []), 11, ...p.map(() => 26)]; }
        case 7: { const j = nhan.length - 1 - r(nhan.length), l = nhan[j], cung = nhan.map((_, i) => i).filter(i => nhan[i].join() === l.join()), so = i => uleb(nhan.length - 1 - i);
          return [2, 64, ...(nhan.push([]), l.flatMap(e)), ...lay([() => [12, ...so(j)], () => [...e(127), 14, ...vec(day(r(5), () => so(lay(cung)))), ...so(j)], () => [0]])(), ...(nhan.pop(), []), ...(r(2) ? [26, 106, 26] : []), 11]; }
        default: return [2, 64, ...khoi([], d), 11];
      }
    };
    const khoi = (kq, d, nh = kq) => { nhan.push(nh); const b = [...day(r(3), () => menh(d - 1)).flat(), ...kq.flatMap(t => bieu(t, d - 1))]; nhan.pop(); return b; };
    const b = [...day(1 + r(4), () => menh(3)).flat(), ...raHam.flatMap(t => bieu(t, 4)), 11];
    return [cb, b];
  }
  const refs = n => day(n, () => uleb(r(tong)));
  return Buffer.from(wasm({ types, imports: im.map((i, j) => ["wasi_snapshot_preview1", NHAP[i][0], j + 1]), funcs, tables, mem: lay([[1, 3], [2, 2], [0, 9], [3, 400]]),
    globals: globals.map(t => [t, 1, ...hang(t), 11]), exports: [["memory", 2, 0], ...funcs.map((_, i) => ["f" + i, 0, im.length + i])],
    elems: [[0, 65, r(2), 11, ...vec(refs(1 + r(3)))], [2, 1, 65, r(3), 11, 0, ...vec(refs(r(4)))], [5, FR, ...vec(day(r(4), () => [...hang(FR), 11]))], [5, XR, ...vec(day(r(3), () => [208, XR, 11]))], [3, 0, ...vec(day(tong, i => uleb(i)))]],
    demDoan: 3, datas: [[1, ...vec(tho(r(40)).map(x => [x]))], [1, 0], [1, ...vec(tho(r(9)).map(x => [x]))]], codes: funcs.map(ham) }));
}
module.exports = { bai, rng };
