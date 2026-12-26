// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Đo mỗi dấu hiệu báo bao nhiêu lần trên tệp lành. / Measures how often each finding fires on harmless files.
//
//   node soi-tep/do.js <hiệu chỉnh> <giữ riêng>         in bảng / print the table
//   node soi-tep/do.js <hiệu chỉnh> <giữ riêng> --ghi   ghi kho-lanh.tsv và ti-le.json / write both files
//
// Hai thư mục: kho để chọn ngưỡng, và kho chỉ mở ra đo sau khi ngưỡng đã chốt. Tỉ lệ trong báo cáo lấy từ kho giữ riêng.
// Two folders: one to pick thresholds on, one opened only after they were fixed. Reports quote the held-out one.
//
// Mỗi thư mục con là một gói npm đã giải nén, tên "tên@bản" với "/" viết thành "+". Script này không tải gì, không chạy gì.
// Each subfolder is one unpacked npm package named "name@version" with "/" written "+". Downloads nothing, runs nothing.
"use strict";
const fs = require("fs"), path = require("path"), crypto = require("crypto"), { fork } = require("child_process"), os = require("os");
const { soi, nap, DAU } = require("./soi.js");
const sha = b => crypto.createHash("sha256").update(b).digest("hex");
const NUA = ["hieuChinh", "giuRieng"], MA = [...Object.keys(DAU), "khoiDong", "matTen"];   // hai mục cuối là số đo thêm, không phải dấu hiệu / the last two are measurements

function motTep(f) {
  const b = nap(f), r = soi(b), ma = Object.keys(DAU).filter(m => r.soDau[m]);
  if (r.khoiDong) ma.push("khoiDong");
  if (r.nhap.filter(x => x.ten.length <= 2).length * 2 > r.nhap.length) ma.push("matTen");
  return { sha: sha(b), co: b.length, ham: r.than, docTron: r.docTron, hong: r.soHong, ma };
}
function tomTat(ds) {                                    // tỉ lệ tính theo gói: một gói có 10 bản biên dịch vẫn là một / per package
  const kq = {};
  for (const m of MA) { kq[m] = {}; for (const n of NUA) { const v = ds.filter(x => x.nua === n); kq[m][n] = [new Set(v.filter(x => x.ma.includes(m)).map(x => x.goi)).size, new Set(v.map(x => x.goi)).size]; } }
  return kq;
}
const docKho = tep => fs.readFileSync(tep, "utf8").trim().split("\n").slice(1).map(l => { const [nua, goi, t, sha, co, ham, ma] = l.split("\t"); return { nua, goi, tep: t, sha, co: +co, ham: +ham, ma: ma ? ma.split(",") : [] }; });
module.exports = { motTep, tomTat, docKho, MA };

if (process.send && process.argv[2] === "--tho") process.on("message", f => process.send({ f, r: motTep(f) }));
else if (require.main === module) {
  const goc = process.argv.slice(2, 4); if (!goc[1]) { console.error("Dùng: node soi-tep/do.js <hiệu chỉnh> <giữ riêng> [--ghi]"); process.exit(1); }
  const tim = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? tim(path.join(d, e.name)) : e.isFile() && e.name.endsWith(".wasm") ? [path.join(d, e.name)] : []);
  const viec = goc.flatMap(tim).sort((a, b) => fs.statSync(b).size - fs.statSync(a).size), ds = []; let i = 0;
  const xong = () => {
    const thay = new Set(), kho = ds.sort((a, b) => a.nua + a.goi + a.tep < b.nua + b.goi + b.tep ? 1 : -1).filter(x => !thay.has(x.sha) && thay.add(x.sha)), kq = tomTat(kho);
    console.log(`${kho.length} tệp khác nhau, ${new Set(kho.map(x => x.goi)).size} gói, ${(kho.reduce((a, x) => a + x.co, 0) / 1e6).toFixed(0)} MB; đọc trọn ${kho.filter(x => !x.hong).length} tệp`);
    for (const m of MA) console.log(m.padEnd(12), kq[m].hieuChinh.join("/").padEnd(8), kq[m].giuRieng.join("/").padEnd(8), `${kho.filter(x => x.ma.includes(m)).length}/${kho.length} tệp`);
    if (process.argv.includes("--ghi")) {
      fs.writeFileSync(path.join(__dirname, "kho-lanh.tsv"), ["nua\tgoi\ttep\tsha256\tbyte\tham\tdau", ...kho.map(x => [x.nua, x.goi, x.tep, x.sha, x.co, x.ham, x.ma.join(",")].join("\t"))].join("\n") + "\n");
      fs.writeFileSync(path.join(__dirname, "ti-le.json"), "{\n" + Object.entries(kq).map(([k, v]) => ` ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(",\n") + "\n}\n");
    }
  };
  let song = Math.min(os.cpus().length, viec.length);
  for (let k = song; k--;) { const t = fork(__filename, ["--tho"]); const giao = () => i < viec.length ? t.send(viec[i++]) : t.kill();
    t.on("message", ({ f, r }) => { const k = path.relative(goc[0], f).startsWith("..") ? 1 : 0, [g, ...c] = path.relative(goc[k], f).split(path.sep); ds.push({ nua: NUA[k], goi: g.replace(/\+/g, "/"), tep: c.join("/"), ...r }); giao(); }); t.on("exit", () => { if (!--song) xong(); }); giao(); }
}
