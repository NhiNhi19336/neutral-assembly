// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Đổi gói kiểu cũ của repo neutral-language ({ "từ": [loại, mã, số toán hạng] }) sang định dạng gói mới.
// Chạy: node tools/nhap-goi-cu.js ../neutral-language/goi/vi.json "Tiếng Việt" > goi/vi.json
// Từ thuộc tầng câu (loại 2, ví dụ vòng "khi") không có ở tầng thấp nên được bỏ qua và báo ra stderr.
"use strict";
const fs = require("fs");
const G = require("../src/goi.js");
const [file, name] = process.argv.slice(2);
if (!file) { console.error("Cách dùng: node tools/nhap-goi-cu.js goi-cu.json [tên]"); process.exit(1); }
const { pack, skipped } = G.fromOldPack(JSON.parse(fs.readFileSync(file, "utf8")), name || file);
G.loadPack(pack);                                         // kiểm tra trước khi in
if (skipped.length) console.error("Bỏ qua (tầng câu): " + skipped.join(", "));
process.stdout.write(JSON.stringify(pack, null, 1) + "\n");
