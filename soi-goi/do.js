// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Đo mỗi dấu hiệu báo bao nhiêu lần khi gói lành lên bản mới. Không tải gì, không chạy gói nào. / False alarms on harmless updates.
//
//   node soi-goi/do.js <kho>          in bảng / print the table
//   node soi-goi/do.js <kho> --ghi    ghi kho-lanh.tsv và ti-le.json / write both files
//   node soi-goi/do.js <kho> --moi   bản cuối của mỗi gói npm, soi như gói chưa từng dùng; rồi chen mẫu của mau.js vào nửa giữ riêng / whole new packages
//   thêm --chinh: chỉ nửa hiệu chỉnh; --ke: liệt kê từng dấu hiệu / tuning half only; list every finding
//
// Kho gồm npm/chinh, npm/rieng, tien-ich/chinh, tien-ich/rieng. Mỗi thư mục con là một gói ("/" viết thành "+"), trong đó mỗi bản một tệp <bản>.tgz.
// Hai bản liền nhau thành một cặp. Ở tien-ich, mỗi tiện ích nằm trong gói (thư mục có manifest.json, tệp .crx, .xpi, .vsix) được soi riêng.
"use strict";
const fs = require("fs"), path = require("path"), os = require("os"), { fork } = require("child_process");
const { soSanh, soiMoi, docGoi, DAU, NANG, MOI_NANG } = require("./soi-goi.js"), { CHEN, chinh } = require("./mau.js");
const NUA = { chinh: "hieuChinh", rieng: "giuRieng" }, KHO = { npm: "npm", "tien-ich": "tienIch" };
const thuTu = (a, b) => { const p = a.split(".").map(Number), q = b.split(".").map(Number); return p[0] - q[0] || p[1] - q[1] || p[2] - q[2]; };

// Tách các tiện ích nằm trong một gói npm. / The extensions carried inside one npm package.
function tienIch(g) {
  const ra = new Map(), bo = /(^|\/)(templates?|fixtures?|tests?|samples?|examples?|__tests__)\b|\bsample-/i;
  for (const [t, d] of g.tep) if (!bo.test(t)) {
    if (/\.(crx|xpi|vsix)$/.test(t)) { try { ra.set(t.replace(/[-_.]?v?\d+(\.\d+)+/, ""), docGoi(d)); } catch { } }
    else if (/(^|\/)manifest\.json$/.test(t) && d.includes('"manifest_version"')) { const c = t.slice(0, -13); ra.set(t, { ...g, tep: new Map([...g.tep].filter(([x]) => x.startsWith(c)).map(([x, y]) => [x.slice(c.length), y])) }); }
  }
  try { if (JSON.parse(g.tep.get("package.json")).engines.vscode) ra.set("vscode", g); } catch { }
  return ra;
}
function motGoi(kho, d) {
  const ban = fs.readdirSync(d).map(x => x.slice(0, -4)).sort(thuTu), cap = []; let truoc = null;
  for (const b of ban) {
    let g; try { g = docGoi(path.join(d, b + ".tgz")); } catch (e) { cap.push({ ban: b, hong: e.message, dau: [], goc: [] }); truoc = null; continue; }
    const nay = kho === "npm" ? new Map([["", g]]) : tienIch(g);
    if (truoc) for (const [t, x] of nay) if (truoc[1].has(t)) { const cu = truoc[1].get(t), giong = cu.tep.size === x.tep.size && [...x.tep].every(([k, v]) => cu.tep.has(k) && cu.tep.get(k).equals(v)); if (giong) continue; const r = soSanh(cu, x); cap.push({ ban: truoc[0] + ">" + b + (t && " " + t), dau: Object.keys(r.soDau), goc: r.dau.slice(0, 60), hong: r.hong[0] }); }
    truoc = [b, nay];
  }
  return { ban, cap };
}
// Một gói soi như gói mới; chen: mẫu nào làm lòi dấu hiệu mà gói gốc không có. / One package as if new, and which injected samples show.
function motMoi(d, thu) {
  const g = docGoi(path.join(d, fs.readdirSync(d).map(x => x.slice(0, -4)).sort(thuTu).pop() + ".tgz")), k = x => x.ma + x.cho + x.them, r = soiMoi(g), nen = new Set(r.dau.map(k)), chen = {};
  if (thu && g.tep.has("package.json") && chinh(g.tep)) for (const [ten, [, , lam]] of Object.entries(CHEN)) { const t = new Map(g.tep); lam(t); chen[ten] = soiMoi({ ...g, tep: t }).dau.some(x => !nen.has(k(x))); }
  return { ma: [...new Set(r.dau.map(x => x.ma))], chen };
}
const dem = v => [v.length, new Set(v.map(x => x.goi)).size];
function tomTat(ds) {
  const kq = {};
  for (const k of Object.values(KHO)) { const o = kq[k] = {}; for (const ma of ["(cap)", "(nang)", ...Object.keys(DAU)]) { const h = c => ma === "(cap)" || (ma === "(nang)" ? c.dau.some(x => NANG.has(x)) : c.dau.includes(ma)); o[ma] = Object.fromEntries(Object.values(NUA).map(n => [n, dem(ds.filter(x => x.kho === k && x.nua === n).flatMap(x => x.cap.filter(h).map(() => x)))])); if (!o[ma].hieuChinh[0] && !o[ma].giuRieng[0]) delete o[ma]; } }
  return kq;
}
const docKho = f => fs.readFileSync(f, "utf8").trim().split("\n").slice(1).map(l => { const [kho, nua, goi, ban, so, dau] = l.split("\t"), cap = (dau || "").split(";").filter(Boolean).map(x => ({ dau: x.split(",") })); while (cap.length < +so) cap.push({ dau: [] }); return { kho, nua, goi, ban, cap }; });
module.exports = { tomTat, docKho, tienIch };

if (process.send && process.argv[2] === "--tho") process.on("message", ([k, d, thu]) => process.send(k === "moi" ? motMoi(d, thu) : motGoi(k, d)));
else if (require.main === module) {
  const goc = process.argv[2], co = x => process.argv.includes(x), viec = [], ds = []; if (!goc) { console.error("Dùng: node soi-goi/do.js <kho> [--ghi]"); process.exit(1); }
  for (const k in KHO) for (const n in NUA) if (n === "chinh" || !co("--chinh")) for (const g of fs.readdirSync(path.join(goc, k, n))) viec.push([k, n, g]);
  let i = 0, song = os.cpus().length; const moi = co("--moi"), chung = { chinh: [], rieng: [] }; if (moi) { let n = 0; viec.splice(0, viec.length, ...viec.filter(v => v[0] === "npm").map(v => [...v, v[1] === "rieng" && n++ % 4 === 0])); }
  const xong = () => {
    if (moi) {
      const bang = f => [chung.chinh, chung.rieng].map(v => `${v.filter(f).length}/${v.length}`.padEnd(10)).join(" "); console.log("gói mới: hiệu chỉnh, giữ riêng"); console.log("  (có dấu hiệu)  " + bang(x => x.ma.length)); for (const m of MOI_NANG) console.log("  " + m.padEnd(15) + bang(x => x.ma.includes(m)));
      const t = chung.rieng.filter(x => Object.keys(x.chen).length); console.log(`chen vào ${t.length} gói:`); for (const k in CHEN) console.log("  " + k.padEnd(15) + t.filter(x => x.chen[k]).length); return;
    }
    ds.sort((a, b) => a.kho + a.nua + a.goi < b.kho + b.nua + b.goi ? -1 : 1); const kq = tomTat(ds);
    for (const x of ds) for (const c of x.cap) { if (c.hong) console.log("HỎNG", x.goi, c.ban, c.hong); if (co("--ke")) for (const d of c.goc) console.log([x.kho, x.goi, c.ban, d.ma, d.cho.slice(-60), String(d.them).slice(0, 100)].join("\t")); }
    for (const k in kq) { console.log(`${k}: cặp/gói, hiệu chỉnh rồi giữ riêng`); for (const m in kq[k]) console.log(" ", m.padEnd(14), kq[k][m].hieuChinh.join("/").padEnd(10), kq[k][m].giuRieng.join("/")); }
    if (co("--ghi")) {
      fs.writeFileSync(path.join(__dirname, "kho-lanh.tsv"), ["kho\tnua\tgoi\tban\tcap\tdau", ...ds.map(x => [x.kho, x.nua, x.goi, x.ban, x.cap.length, x.cap.filter(c => c.dau.length).map(c => c.dau.join()).join(";")].join("\t"))].join("\n") + "\n");
      fs.writeFileSync(path.join(__dirname, "ti-le.json"), "{\n" + Object.entries(kq).map(([k, v]) => ` "${k}": {\n` + Object.entries(v).map(([m, t]) => `  "${m}": ${JSON.stringify(t)}`).join(",\n") + "\n }").join(",\n") + "\n}\n");
    }
  };
  for (let s = song; s--;) { const t = fork(__filename, ["--tho"]); let dang; const giao = () => { if (i >= viec.length) return t.kill(); dang = viec[i++]; t.send([moi ? "moi" : dang[0], path.join(goc, ...dang.slice(0, 3)), dang[3]]); };
    t.on("message", r => { if (moi) chung[dang[1]].push(r); else ds.push({ kho: KHO[dang[0]], nua: NUA[dang[1]], goi: "npm:" + dang[2].replace("+", "/"), ban: r.ban.join(), cap: r.cap }); giao(); }); t.on("exit", () => { if (!--song) xong(); }); giao(); }
}
