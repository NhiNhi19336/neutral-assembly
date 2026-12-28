// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Đo mỗi dấu hiệu báo bao nhiêu lần trên tệp lành. Không tải gì, không chạy tệp nào. / Measures false alarms on harmless files.
//
//   node soi-app/do.js <kho>          in bảng / print the table
//   node soi-app/do.js <kho> --ghi    ghi kho-lanh.tsv và ti-le.json / write both files
//
// Kho gồm app/chinh, app/rieng, exe/chinh, exe/rieng. Mỗi thư mục con là một gói "nguồn:tên@bản", "/" viết thành "+".
// "chinh" để chọn ngưỡng; "rieng" chỉ mở ra đo sau khi ngưỡng đã chốt. / "chinh" tunes; "rieng" was opened after freezing.
"use strict";
const fs = require("fs"), path = require("path"), os = require("os"), { fork } = require("child_process");
const { soiApp, nap, DAU } = require("./soi-app.js");
const NUA = { chinh: "hieuChinh", rieng: "giuRieng" }, KHO = { app: "android", exe: "windows" };
const tomTat = ds => Object.fromEntries(Object.values(KHO).map(k => [k, Object.fromEntries(Object.keys(DAU).map(m => [m, Object.fromEntries(Object.values(NUA).map(n => { const v = ds.filter(x => x.kho === k && x.nua === n); return [n, [new Set(v.filter(x => x.dau.includes(m)).map(x => x.goi)).size, new Set(v.map(x => x.goi)).size]]; }))]).filter(([, v]) => v.hieuChinh[0] + v.giuRieng[0]))]));
const docKho = t => fs.readFileSync(t, "utf8").trim().split("\n").slice(1).map(l => { const [kho, nua, goi, tep, sha, co, dau] = l.split("\t"); return { kho, nua, goi, tep, sha, co: +co, dau: dau ? dau.split(",") : [] }; });
module.exports = { tomTat, docKho };

if (process.send && process.argv[2] === "--tho") process.on("message", f => { let r; try { const x = soiApp(nap(f)); r = { sha: x.sha256, co: x.co, dau: Object.keys(x.soDau), hong: x.hong, goc: x.dau.slice(0, 40) }; } catch (e) { r = { sha: "", co: 0, dau: [], hong: ["KHÔNG ĐỌC: " + e.message] }; } process.send({ f, r }); });
else if (require.main === module) {
  const goc = process.argv[2], chi = process.argv.includes("--chinh"), viec = []; if (!goc) { console.error("Dùng: node soi-app/do.js <kho> [--ghi]"); process.exit(1); }
  for (const k in KHO) for (const n in NUA) if (!chi || n === "chinh") for (const g of fs.readdirSync(path.join(goc, k, n))) for (const t of fs.readdirSync(path.join(goc, k, n, g))) viec.push(path.join(goc, k, n, g, t));
  viec.sort((a, b) => fs.statSync(b).size - fs.statSync(a).size); const ds = []; let i = 0, song = os.cpus().length;
  const xong = () => {
    ds.sort((a, b) => a.kho + a.nua + a.goi + a.tep < b.kho + b.nua + b.goi + b.tep ? -1 : 1); const kq = tomTat(ds);
    for (const x of ds) if (x.hong.length) console.log("HỎNG", x.goi, x.tep, x.hong.slice(0, 2).join(" | "));
    if (process.argv.includes("--ke")) for (const x of ds) for (const d of x.goc || []) console.log([x.goi, x.tep.slice(-40), d.ma, d.cho.slice(0, 80), d.them.slice(0, 80)].join("\t"));
    for (const k in kq) { const v = ds.filter(x => x.kho === k); console.log(`${k}: ${v.length} tệp, ${new Set(v.map(x => x.goi)).size} gói, ${(v.reduce((a, x) => a + x.co, 0) / 1e6).toFixed(0)} MB`); for (const m in kq[k]) console.log(" ", m.padEnd(12), kq[k][m].hieuChinh.join("/").padEnd(8), kq[k][m].giuRieng.join("/")); }
    if (process.argv.includes("--ghi")) {
      fs.writeFileSync(path.join(__dirname, "kho-lanh.tsv"), ["kho\tnua\tgoi\ttep\tsha256\tbyte\tdau", ...ds.map(x => [x.kho, x.nua, x.goi, x.tep, x.sha, x.co, x.dau.join(",")].join("\t"))].join("\n") + "\n");
      fs.writeFileSync(path.join(__dirname, "ti-le.json"), "{\n" + Object.entries(kq).map(([k, v]) => ` "${k}": {\n` + Object.entries(v).map(([m, t]) => `  "${m}": ${JSON.stringify(t)}`).join(",\n") + "\n }").join(",\n") + "\n}\n");
    }
  };
  for (let k = song; k--;) { const t = fork(__filename, ["--tho"]), giao = () => i < viec.length ? t.send(viec[i++]) : t.kill();
    t.on("message", ({ f, r }) => { const [kho, nua, goi, tep] = path.relative(goc, f).split(path.sep); ds.push({ kho: KHO[kho], nua: NUA[nua], goi: goi.replace(/\+/g, "/"), tep, ...r }); giao(); }); t.on("exit", () => { if (!--song) xong(); }); giao(); }
}
