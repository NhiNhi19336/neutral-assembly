// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
// Gói các bài mẫu và gói tên vào demo/du-lieu.js để trang demo chạy được khi mở thẳng tệp (không cần máy chủ).
// Chạy: npm run demo
"use strict";
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..");
const samples = {};
for (const f of fs.readdirSync(path.join(root, "vi-du")).filter(f => f.endsWith(".lenh")).sort()) samples[f] = fs.readFileSync(path.join(root, "vi-du", f), "utf8");
const packs = {};
for (const f of fs.readdirSync(path.join(root, "goi")).filter(f => f.endsWith(".json")).sort()) packs[f] = JSON.parse(fs.readFileSync(path.join(root, "goi", f), "utf8"));
fs.writeFileSync(path.join(root, "demo", "du-lieu.js"),
  "// Sinh tự động bởi tools/tao-demo.js. Đừng sửa tay.\nglobalThis.AtxDuLieu = " + JSON.stringify({ samples, packs }, null, 1) + ";\n");
console.log(`demo/du-lieu.js: ${Object.keys(samples).length} bài mẫu, ${Object.keys(packs).length} gói`);

// Bản một tệp: gộp mọi script vào demo/atx-demo.html, mở được trên điện thoại hay đóng gói thành app.
let html = fs.readFileSync(path.join(root, "demo", "index.html"), "utf8");
const inline = (file) => fs.readFileSync(path.join(root, file), "utf8").replace(/<\/script/gi, "<\\/script");
html = html.replace(/<script src="([^"]+)"><\/script>/g, (_, src) => `<script>\n${inline(path.join("demo", src))}\n</script>`);
fs.writeFileSync(path.join(root, "demo", "atx-demo.html"), html);
console.log(`demo/atx-demo.html: ${html.length} kí tự, một tệp, chạy không cần mạng`);
