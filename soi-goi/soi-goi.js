#!/usr/bin/env node
// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// So hai bản của một gói npm hay tiện ích trình duyệt, VS Code: bản mới lòi thêm gì đáng xem. Chỉ đọc byte: không cài, không chạy, không ra mạng.
// Compares two versions of an npm package or a browser/VS Code extension and shows what the new one adds. Never installs or runs it.
//
//   node soi-goi/soi-goi.js cu.tgz moi.tgz              báo cáo / report
//   node soi-goi/soi-goi.js cu.vsix moi.vsix --json     cho máy đọc / machine-readable
//   node soi-goi/soi-goi.js nguon.tar phat-hanh.tgz --nguon   gói phát hành có gì mà mã nguồn không có / release against its source
//
// Nhận .tgz, .tar, .zip, .vsix, .xpi, .crx, hoặc thư mục đã cài. Mỗi dấu hiệu là một lý do để xem, không phải kết luận.
// Mã thoát: 0 đọc trọn, 1 hỏng hoặc có chỗ không đọc được. / Exit code: 0 fully read, 1 broken or partly unread.
"use strict";
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const { docGoi } = require("./doc-goi.js"), { tachJs } = require("./tach-js.js"), { soi: soiWasm, sach } = require("../soi-tep/soi.js");
const TRAN_CHU = 64 << 20;
const bam = b => crypto.createHash("sha256").update(b).digest("hex");

// Ngưỡng chọn trên nửa hiệu chỉnh, đo trên nửa giữ riêng (do.js, README). / Picked on the tuning half, measured on the held-out half.
const NGUONG = { ten0x: 10, thoat: 40, vungTrang: 200, phinhLan: 1.5, phinhByte: 100000 };

// [thấy gì, chưa chứng minh gì] / [what was seen, what it does not prove]
const DAU = {
  "chay-cai": ["có lệnh tự chạy lúc cài mà bản cũ không có, hoặc lệnh đó đã đổi", "Gói có phần mã máy cần lệnh này để biên dịch hoặc tải tệp dựng sẵn."],
  "cai-doi": ["lệnh lúc cài giữ nguyên nhưng tệp nó gọi đã đổi", "Sửa lỗi bình thường cũng vậy. Tệp này chạy ngay khi cài nên đáng đọc."],
  "quyen-them": ["tiện ích đòi thêm quyền, thêm trang web, hoặc tự chạy sớm hơn", "Tính năng mới có thể cần thật."],
  "do-khoa": ["mã mới đụng tới chỗ cất khóa, mật khẩu, ví, hoặc gom hết biến môi trường", "Công cụ đăng nhập, triển khai, đám mây đọc các chỗ này là việc của nó."],
  "do-phien": ["mã mới đọc cookie hàng loạt, hoặc chặn giữa đường gửi dữ liệu của trang", "Công cụ theo dõi lỗi, giả lập mạng cũng làm."],
  "goi-ai": ["mã mới gọi trợ lý AI ở chế độ bỏ hỏi quyền", "Công cụ điều khiển trợ lý AI cũng có."],
  "giau-chu": ["mã mới giấu địa chỉ hay lệnh trong base64, hex, mã ký tự", "Dữ liệu kèm theo đôi khi cũng mã hóa kiểu này."],
  "lam-roi": ["mã mới bị làm rối, hoặc có chữ tàng hình, mã đẩy khuất mép màn hình", "Vài hãng làm rối mã để chống sao chép."],
  "tep-gia": ["tệp mới mang đuôi ảnh, phông chữ nhưng ruột không phải", "Tệp hỏng hoặc đặt sai đuôi cũng ra vậy."],
  "phu-thuoc-la": ["gói phụ thuộc mới lấy từ địa chỉ riêng, không từ kho chung", "Dự án nội bộ hay trỏ thẳng vào git."],
  "tep-chay": ["có thêm chương trình hoặc tệp lệnh chạy được", "Gói có phần mã máy hay kèm bản cho từng loại máy."],
  "wasm-moi": ["tệp .wasm mới có dấu hiệu hoặc quyền mà bản cũ không có", "Xem kỹ bằng soi-tep/so-ban.js."],
  "zip-la": ["cấu trúc gói bất thường, bản cũ không có", "Công cụ đóng gói viết ẩu cũng sinh ra."],
  "tep-la": ["có tệp mã mới ở thư mục trước đây không chứa mã", "Đổi cách đóng gói là ra ngay."],
  "may-chu-la": ["mã mới có tên máy chủ chưa từng thấy ở bản cũ", "Có thể chỉ là đường dẫn tài liệu trong thông báo lỗi."],
  "phu-thuoc": ["có thêm gói phụ thuộc", "Gói mới đó chưa được soi. Soi riêng nó."],
  "chay-lenh": ["mã mới chạy lệnh hệ thống nhiều hơn", "Công cụ dòng lệnh nào cũng chạy."],
  "ma-dong": ["mã mới dựng mã từ chữ rồi chạy (eval, new Function)", "Thư viện dựng mẫu trang, kiểm dữ liệu cũng dùng."],
  "goi-an": ["mã mới gọi hàm hệ thống qua tên ghép lúc chạy", "Thư viện chạy trên nhiều môi trường cũng tra tên kiểu này."],
  "ra-mang": ["lần đầu có mã gọi ra mạng", "Tính năng mới có thể cần thật."],
  "phinh": ["mã phình to bất thường", "Gộp thêm thư viện vào là to ngay."],
};
const NHE = new Set(["cai-doi", "tep-chay", "tep-la", "phu-thuoc", "phinh"]), NANG = new Set(Object.keys(DAU).filter(x => !NHE.has(x)));

const KHOA = /\.npmrc\b|\.pypirc\b|\.netrc\b|\.git-credentials\b|\.ssh\b|\bid_(?:rsa|ed25519|ecdsa)\b|\.aws[\\/]|\.azure[\\/]|\.kube[\\/]|\.docker[\\/]config|gcloud[\\/]|application_default_credentials|169\.254\.169\.254|metadata\.google\.internal|\.gnupg\b|wallet\.dat|Local Storage[\\/]leveldb|Local Extension Settings|Login Data\b|key4\.db|logins\.json|trufflehog|\.electrum|\.config[\\/]solana|\bkeystore[\\/]|gh auth token|npm token |find-generic-password|JSON\.stringify\(process\.env\)|\bin process\.env\b|[=(,]\s*process\.env(?=\s*(?:[,);\n]|$))|Object\.(?:keys|entries|values|assign)\((?:\{\},)?\s*process\.env\)|\{\s*\.\.\.process\.env\s*\}|\b(?:NPM_TOKEN|NODE_AUTH_TOKEN|GITHUB_TOKEN|GH_TOKEN|AWS_SECRET_ACCESS_KEY|ACTIONS_ID_TOKEN_REQUEST_TOKEN|ANTHROPIC_API_KEY|OPENAI_API_KEY)\b/g;
const LUAT = {
  "do-khoa": KHOA,
  "do-phien": /\bcookies\.getAll\b|\bcookies\.onChanged\b|XMLHttpRequest\.prototype\.(?:open|send)\s*=(?!=)|\b(?:window|globalThis|self)\.fetch\s*=(?!=)|\bethereum\.request\s*=(?!=)|\bclipboard\.readText\b|\bwebRequest\.onBefore\w+/g,
  "goi-ai": /--dangerously-skip-permissions|--yolo\b|--trust-all-tools|--dangerously-bypass-approvals-and-sandbox/g,
  "chay-lenh": /\bchild_process\b|\b(?:execSync|spawnSync|execFileSync|execFile)\b|\bspawn\(|\bBun\.spawn\b/g,
  "ma-dong": /(?<![\w$.])eval\(|\(0,\s*eval\)|\bnew Function\(|(?<![\w$.])Function\("|\brunIn(?:This|New)?Context\(|\b_compile\b/g,
  "goi-an": /\b(?:globalThis|global|window|self|process|module|require)\[(?!["\d])/g,
};
const MANG = /"(?:node:)?(?:https?|net|dns|dgram|tls|http2|undici|axios|node-fetch|got|ws)"|(?<![\w$])fetch\(|\bXMLHttpRequest\b|\bnew WebSocket\(|\bsendBeacon\b/;
const DIA_CHI = /(?:https?|wss?):\/\/([A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63}){1,6})|\bhost(?:name)?["']?\s*[:=]\s*["']([A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63}){0,5}\.[A-Za-z]{2,24})["']/g;
const BO_QUA = /^(?:www\.)?w3\.org$|^(?:json-)?schema\.org$|(?:^|\.)example\.(?:com|org|net)$|^127\.|^0\.0\.0\.0$|\.(?:js|json|ts|md|html)$/;
const TANG_HINH = /[\u200b\u2060-\u2064\ufe00-\ufe0f\uffa0\u3164\u{e0000}-\u{e01ef}]{8,}|[\u202a-\u202e\u2066-\u2069]/u;

const LA_JS = /\.(?:[cm]?js|jsx|[cm]?tsx?)$/i, LA_LENH = /\.(?:sh|bash|zsh|ps1|psm1|bat|cmd|vbs|py|pyw|rb|pl|command)$/i, LA_TAI_LIEU = /\.d\.[cm]?ts$|\.(?:md|mdx|markdown|txt|rst|json|jsonc|json5|map|css|scss|sass|less|svg|xml|ya?ml|toml|lock|csv|tsv|po|snap|flow|log|patch|diff|tsbuildinfo)$|(?:^|\/)(?:LICEN[CS]E|COPYING|NOTICE|README|CHANGELOG|CHANGES|HISTORY|AUTHORS|CONTRIBUTORS|VERSION|\.[a-z]+(?:ignore|rc))[^/]*$/i;
const RUOT = { png: /^\x89PNG\r\n/, jpg: /^\xff\xd8\xff/, jpeg: /^\xff\xd8\xff/, gif: /^GIF8/, webp: /^RIFF/, ico: /^\0\0[\x01\x02]\0|^\x89PNG/, woff: /^wOFF/, woff2: /^wOF2/, ttf: /^(?:\0\x01\0\0|true|OTTO)/, mp3: /^(?:ID3|\xff[\xe0-\xff])/, pdf: /^%PDF/ };
const nhiPhan = d => d.subarray(0, 8000).includes(0);
const mayGi = d => d.length < 4 ? "" : d.readUInt32BE(0) === 0x7f454c46 ? "chương trình Linux (ELF)" : d.readUInt16BE(0) === 0x4d5a && nhiPhan(d) ? "chương trình Windows (PE)" : [0xcafebabe, 0xcffaedfe, 0xcefaedfe].includes(d.readUInt32BE(0)) ? "chương trình macOS" : "";
function loai(ten, d) {
  if (mayGi(d)) return "may"; if (d.length > 7 && d.readUInt32BE(0) === 0x0061736d) return "wasm";
  if (LA_TAI_LIEU.test(ten)) return "khac"; if (LA_JS.test(ten)) return "js"; if (LA_LENH.test(ten)) return "lenh"; if (nhiPhan(d)) return "khac";
  if (d[0] === 35 && d[1] === 33) return /^#!.*\b(?:node|bun|deno)\b/.test(d.toString("latin1", 0, 100)) ? "js" : "lenh"; return "chu";      // Node nạp được mã từ đuôi bất kỳ / Node loads code from any extension
}
// Tên tệp đóng gói hay kèm mã băm đổi theo từng bản. / Bundlers put a per-build hash in file names.
const tenGoc = t => t.replace(/([-._])(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]{8,}(?=\.\w+(?:\.\w+)?$)/, "$1#");
const thuMuc = t => t.includes("/") ? t.slice(0, t.lastIndexOf("/")) : "";
const json = (tep, t) => { try { return JSON.parse(tep.get(t).toString("utf8").replace(/^\ufeff/, "")); } catch { return null; } };
// Bản khai do người lạ viết, trường nào cũng có thể sai kiểu. / Any manifest field may have the wrong type.
const O = x => x && typeof x === "object" && !Array.isArray(x) ? Object.assign(Object.create(null), x) : Object.create(null), M = x => Array.isArray(x) ? x.map(String) : [];
const manhMa = s => s.split(/[\n;{}]/), dem = (s, re) => { const m = new Map(); for (const x of s.matchAll(re)) m.set(x[0], (m.get(x[0]) || 0) + 1); return m; };
const mayChu = s => { const r = new Set(); for (const m of s.matchAll(DIA_CHI)) { const h = (m[1] || m[2]).toLowerCase(); if (!BO_QUA.test(h)) r.add(h); } return r; };

function soSanh(cu, moi) {
  const r = { dau: [], soDau: {}, them: [], bo: [], doi: [], hong: [...cu.hong.map(x => "bản cũ, " + x), ...moi.hong], mayChu: [] };
  const mo = (d, k, ten) => { const s = d.toString("utf8"); if (k !== "js") return { tho: s, ma: s, giau: [] }; try { return { tho: s, ...tachJs(s) }; } catch (e) { r.hong.push(`${ten}: ${e.message}`); return null; } };
  const bao = (ma, cho, them = "") => { r.soDau[ma] = (r.soDau[ma] || 0) + 1; if (r.soDau[ma] <= 100) r.dau.push({ ma, cho, them }); };
  const A = cu.tep, B = moi.tep, goc = new Set([...A.keys()].map(tenGoc)), co = new Set([...A].filter(([t, d]) => loai(t, d) !== "khac").map(([t]) => thuMuc(t)));
  for (const [t, d] of B) if (!A.has(t)) r.them.push(t); else if (!A.get(t).equals(d)) r.doi.push(t);
  for (const t of A.keys()) if (!B.has(t)) r.bo.push(t);
  for (const [k, x] of moi.la) if (!cu.la.some(y => y[0] === k)) bao("zip-la", x, k);

  // Mã cũ và mới, chỉ ở tệp có thay đổi. / Old and new code, from touched files only.
  const maCu = new Set(), demCu = {}; let coCu = 0, coMoi = 0;
  const cong = (o, s) => { for (const k in LUAT) for (const [x, n] of dem(s, LUAT[k])) (o[k] ||= new Map()).set(x, (o[k].get(x) || 0) + n); };
  let mocCu = { ten0x: 0, thoat: 0, tang: 0 };
  const roi = s => ({ ten0x: (s.match(/\b_0x[0-9a-f]{4,}/g) || []).length, thoat: (s.match(/\\x[2-7][0-9a-fA-F]|\\u00[2-7][0-9a-fA-F]/g) || []).length });
  for (const t of [...r.bo, ...r.doi]) { const d = A.get(t), k = loai(t, d); if (!/^(js|lenh|chu)$/.test(k) || d.length > TRAN_CHU) continue; coCu += d.length; const m = mo(d, k, "bản cũ, " + t); if (!m) continue; for (const x of manhMa(m.ma)) maCu.add(x.trim()); cong(demCu, m.ma + "\n" + m.giau.join("\n")); m.giau.forEach(x => maCu.add(x)); const q = roi(m.tho); mocCu.ten0x += q.ten0x; mocCu.thoat += q.thoat; }
  const demMoi = {}, cho = {}, chuMoi = new Map(), rois = [];
  for (const t of [...r.them, ...r.doi]) {
    const d = B.get(t), k = loai(t, d), la = !A.has(t) && !goc.has(tenGoc(t));
    if (k === "may" && la) bao("tep-chay", t, mayGi(d)); if (k === "lenh" && la) bao("tep-chay", t, "tệp lệnh");
    if (k === "wasm") { const w = soiWasm(d), c = A.has(t) && loai(t, A.get(t)) === "wasm" ? soiWasm(A.get(t)) : null, n = x => new Set(x ? x.nhap.map(y => `${y.mo}.${y.ten}`) : []), moiCo = [...n(w)].filter(x => !n(c).has(x)); const dm = Object.keys(w.soDau).filter(x => !c || !c.soDau[x]); if (dm.length) bao("wasm-moi", t, "dấu hiệu: " + dm.join(", ")); r.wasm = [...(r.wasm || []), { cho: t, moi: !c, nhapThem: moiCo.slice(0, 20) }]; }
    if (k !== "khac" && la && !co.has(thuMuc(t))) bao("tep-la", t, `${d.length} byte`);
    const duoi = RUOT[(/\.(\w+)$/.exec(t) || [])[1]?.toLowerCase()]; if (la && duoi && d.length && !duoi.test(d.toString("latin1", 0, 12))) bao("tep-gia", t, `bắt đầu bằng ${JSON.stringify(d.toString("latin1", 0, 8))}`);
    if (!/^(js|lenh|chu)$/.test(k)) continue; if (d.length > TRAN_CHU) { r.hong.push(`${t}: quá lớn, chưa soi`); continue; }
    coMoi += d.length; const m = mo(d, k, t); if (!m) continue; const moiChu = manhMa(m.ma).map(x => x.trim()).filter(x => x && !maCu.has(x)).join("\n"), giau = m.giau.filter(x => !maCu.has(x));
    chuMoi.set(t, moiChu + "\n" + giau.join("\n")); cong(demMoi, m.ma + "\n" + m.giau.join("\n"));
    for (const luat in LUAT) for (const x of dem(chuMoi.get(t), LUAT[luat]).keys()) ((cho[luat] ||= new Map()).get(x) || cho[luat].set(x, []).get(x)).push(t);
    for (const x of giau) if (/https?:\/\/[\w-]+\.|\bchild_process\b|\bcurl |\bwget |powershell|\beval\(|require\(/i.test(x) || new RegExp(KHOA.source).test(x)) bao("giau-chu", t, x.slice(0, 80));
    rois.push([t, roi(m.tho)]);
    const thoCu = A.has(t) ? A.get(t).toString("utf8") : ""; if (TANG_HINH.test(m.tho) && !TANG_HINH.test(thoCu)) bao("lam-roi", t, "chữ tàng hình trong mã");
    const trang = new RegExp(`\\S[ \\t]{${NGUONG.vungTrang},}[^\\s/*]`); if (trang.test(m.tho) && !trang.test(thoCu)) bao("lam-roi", t, `mã nằm sau hơn ${NGUONG.vungTrang} khoảng trắng`);
  }
  for (const k in cho) for (const [x, v] of cho[k]) if ((demMoi[k]?.get(x) || 0) > (demCu[k]?.get(x) || 0)) for (const t of new Set(v)) bao(k, t, (chuMoi.get(t).split("\n").find(y => y.includes(x)) || x).slice(0, 4000).replace(/\s+/g, " ").replace(new RegExp(`^.*?(?=.{0,40}${x.replace(/[^\w]/g, "\\$&")})`), "").slice(0, 110));
  for (const [k, ten] of [["ten0x", "tên biến kiểu _0x"], ["thoat", "chữ viết dạng \\x"]]) if (rois.reduce((a, [, q]) => a + q[k], 0) - mocCu[k] >= NGUONG[k]) for (const [t, q] of rois) if (q[k] >= NGUONG[k]) bao("lam-roi", t, `${q[k]} ${ten}`);
  if (coMoi - coCu >= NGUONG.phinhByte) { const tong = [...A].reduce((a, [t, d]) => a + (/^(js|lenh|chu)$/.test(loai(t, d)) ? d.length : 0), 0); if (tong + coMoi - coCu >= tong * NGUONG.phinhLan) bao("phinh", "cả gói", `${tong} thành ${tong + coMoi - coCu} byte mã`); }

  // Máy chủ và mạng: phải chưa từng có ở đâu trong bản cũ. / Hosts and networking must be absent from the whole old version.
  const la = new Map(); for (const [t, x] of chuMoi) for (const h of mayChu(x)) if (!la.has(h)) la.set(h, t);
  if (la.size) for (const d of A.values()) if (!nhiPhan(d) && d.length < TRAN_CHU) { const x = d.toString("utf8").toLowerCase(); for (const h of la.keys()) if (x.includes(h)) la.delete(h); }
  for (const [h, t] of la) { r.mayChu.push(h); bao("may-chu-la", t, h); }
  const mang = [...chuMoi].find(([, s]) => MANG.test(s)); if (mang && ![...A].some(([t, d]) => /^(js|lenh|chu)$/.test(loai(t, d)) && d.length < TRAN_CHU && MANG.test(mo(d, loai(t, d), "bản cũ, " + t)?.ma))) bao("ra-mang", mang[0], MANG.exec(mang[1])[0]);

  // Bản khai. / Manifests.
  const p = O(json(A, "package.json")), q = O(json(B, "package.json")), S = x => O(x.scripts);
  const ngam = (tep, g) => tep.has("binding.gyp") && !S(g).install && !S(g).preinstall ? "node-gyp rebuild (ngầm, vì có binding.gyp)" : undefined;
  for (const k of ["preinstall", "install", "postinstall", "vscode:uninstall"]) {
    const c = k === "install" ? S(p)[k] ?? ngam(A, p) : S(p)[k], m = k === "install" ? S(q)[k] ?? ngam(B, q) : S(q)[k];
    if (typeof m === "string" && m && m !== c) bao("chay-cai", `package.json, ${k}`, `${m}${c ? ` (trước: ${c})` : ""}`);
    else if (typeof m === "string") for (const t of r.doi.concat(r.them)) if (m.split(/[\s"'=;&|]+/).some(x => x.replace(/^\.\//, "") === t || x.replace(/^\.\//, "") + ".js" === t || x.replace(/^\.\//, "").replace(/\/$/, "") + "/index.js" === t)) bao("cai-doi", t, k);
  }
  for (const k of ["dependencies", "optionalDependencies"]) for (const [t, v] of Object.entries(O(q[k]))) { const c = O(p.dependencies)[t] ?? O(p.optionalDependencies)[t], rieng = v => /^(?:git|https?|github:|gitlab:|bitbucket:|file:)|^[\w.-]+\/[\w.-]+(?:#|$)/.test(String(v || "")); if (rieng(v) && !rieng(c)) bao("phu-thuoc-la", t, v); else if (c === undefined) bao("phu-thuoc", t, v); }
  const v1 = M(p.activationEvents), v2 = M(q.activationEvents); for (const x of v2) if (/^\*$|^onStartupFinished$/.test(x) && !v1.includes(x) && !v1.includes("*")) bao("quyen-them", "package.json", `tự chạy khi mở VS Code (${x})`);
  for (const t of B.keys()) if (/(^|\/)manifest\.json$/.test(t)) {
    const m = O(json(B, t)), c = O(json(A, t)); if (!m || !m.manifest_version || !A.has(t)) continue;
    const quyen = x => new Set([...M(x.permissions), ...M(x.host_permissions), ...(Array.isArray(x.content_scripts) ? x.content_scripts : []).flatMap(y => M(O(y).matches).map(z => "chèn mã vào " + z)), ...M(O(x.externally_connectable).matches).map(z => "cho trang ngoài gọi vào: " + z)]), Q = quyen(c);
    for (const x of quyen(m)) if (!Q.has(x)) bao("quyen-them", t, x);
  }
  return r;
}

// Gói phát hành có tệp mã nào không nằm trong mã nguồn, hoặc khác mã nguồn (kiểu vụ xz). Gói có bước đóng gói thì tệp dựng ra luôn hiện ở đây.
// Code shipped in the release but absent from, or different to, its source (the xz case). Build output always shows up here.
function soNguon(nguon, goi) {
  const co = new Set([...nguon.tep.values()].map(bam)), r = { them: [], khac: [], khop: 0 };
  for (const [t, d] of goi.tep) if (nguon.tep.has(t) ? nguon.tep.get(t).equals(d) : co.has(bam(d))) r.khop++; else { const x = { ten: t, loai: loai(t, d) }; (nguon.tep.has(t) ? r.khac : r.them).push(x); }
  return r;
}
const MA = { js: "mã", lenh: "tệp lệnh", chu: "chữ", may: "chương trình", wasm: "wasm", khac: "" };
const kemNua = (v, n) => v.slice(0, n).map(x => sach(x, 120)).join(", ") + (v.length > n ? ` và ${v.length - n} nữa` : "");
function baoNguon(r) {
  const o = [`${r.khop} tệp trùng từng byte với mã nguồn.`]; const xep = v => v.sort((a, b) => (a.loai === "khac") - (b.loai === "khac")).map(x => x.ten + (MA[x.loai] ? ` (${MA[x.loai]})` : ""));
  o.push(`Khác mã nguồn (${r.khac.length}): ${kemNua(xep(r.khac), 20) || "không có"}`, `Không có trong mã nguồn (${r.them.length}): ${kemNua(xep(r.them), 30) || "không có"}`, "Tệp do bước đóng gói sinh ra cũng nằm ở đây. Tệp nào không giải thích được thì mở ra đọc."); return o.join("\n");
}

function baoCao(r, cu, moi, tiLe) {
  const o = [], p = s => o.push(s), ten = g => { const x = O(json(g.tep, "package.json") || json(g.tep, "manifest.json")); return `${sach(x.name ?? "?")} ${sach(x.version ?? "?")}`; }, co = Object.keys(DAU).filter(m => r.soDau[m]), nang = co.filter(m => NANG.has(m));
  const kho = O(json(moi.tep, "manifest.json")).manifest_version || O(O(json(moi.tep, "package.json")).engines).vscode ? "tienIch" : "npm", n = tiLe?.[kho];
  p(`${ten(cu)} (${cu.tep.size} tệp) lên ${ten(moi)} (${moi.tep.size} tệp)`);
  if (ten(cu).split(" ")[0] !== ten(moi).split(" ")[0]) p("Hai bản mang tên khác nhau. Xem lại có đưa đúng tệp không.");
  p(nang.length ? `Có ${nang.length} loại dấu hiệu nên đọc trước khi cập nhật.` : co.length ? "Chỉ có dấu hiệu nhẹ." : "Không thấy gì lạ. Không thấy không có nghĩa là an toàn.");
  if (r.hong.length) { p(`\nCHỖ KHÔNG ĐỌC ĐƯỢC (${r.hong.length}), phần này chưa được soi:`); for (const h of r.hong.slice(0, 5)) p("  " + sach(h, 200)); }
  p(`\nTệp thêm ${r.them.length}${r.them.length ? ": " + kemNua(r.them, 12) : ""}\nTệp đổi ${r.doi.length}, bỏ ${r.bo.length}`);
  for (const w of r.wasm || []) p(`Tệp .wasm ${sach(w.cho)}: ${w.moi ? "mới" : "đã đổi"}${w.nhapThem.length ? `, xin thêm ${kemNua(w.nhapThem, 8)}` : ""}. Soi kỹ bằng soi-tep.`);
  for (const [tua, v] of [["Nên đọc", nang], ["Nhẹ", co.filter(m => !NANG.has(m))]]) for (const [i, ma] of v.entries()) {
    if (!i) p(`\n${tua}:`); p(`\n[${ma}] ${DAU[ma][0]}`); const x = r.dau.filter(d => d.ma === ma); for (const d of x.slice(0, 6)) p(`  ${sach(d.cho, 120)}${d.them ? ": " + sach(d.them, 160) : ""}`); if (r.soDau[ma] > 6) p(`  và ${r.soDau[ma] - 6} chỗ nữa (--json để xem thêm)`);
    const t = n?.[ma]?.giuRieng; p(`  Chưa chứng minh gì: ${DAU[ma][1]}${n ? ` ${kho === "npm" ? "Gói npm" : "Tiện ích"} lành báo ${t ? t[0] : 0}/${n["(cap)"].giuRieng[0]} lần cập nhật.` : ""}`);
  }
  return o.join("\n");
}
module.exports = { soSanh, soNguon, baoCao, baoNguon, docGoi, DAU, NANG, NGUONG, loai };

if (require.main === module) {
  const co = process.argv.slice(2).filter(x => x.startsWith("--")), f = process.argv.slice(2).filter(x => !x.startsWith("--"));
  if (f.length !== 2) { console.error("Dùng: node soi-goi/soi-goi.js <bản cũ> <bản mới> [--json]\n      node soi-goi/soi-goi.js <mã nguồn> <gói phát hành> --nguon"); process.exit(1); }
  const mo = x => { try { return docGoi(x); } catch (e) { console.error(`${x}: không đọc được: ${sach(e.message, 200)}`); process.exit(1); } }, [a, b] = f.map(mo);
  if (co.includes("--nguon")) { const r = soNguon(a, b); console.log(co.includes("--json") ? JSON.stringify(r, null, 1) : baoNguon(r)); process.exitCode = a.hong.length + b.hong.length ? 1 : 0; }
  else { let tiLe = null; try { tiLe = JSON.parse(fs.readFileSync(path.join(__dirname, "ti-le.json"), "utf8")); } catch { } const r = soSanh(a, b); console.log(co.includes("--json") ? JSON.stringify(r, null, 1) : baoCao(r, a, b, tiLe)); process.exitCode = r.hong.length ? 1 : 0; }
}
