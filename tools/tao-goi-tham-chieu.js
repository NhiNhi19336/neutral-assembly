// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Ví dụ tạo gói tự động: lấy tên trong đặc tả WebAssembly làm một gói hiển thị như mọi gói khác.
// Chạy: node tools/tao-goi-tham-chieu.js > goi/tham-chieu.json
const BM = require("../src/bang-ma.js");
const { packSkeleton } = require("../src/goi.js");
const pack = packSkeleton("Tên tham chiếu trong đặc tả WebAssembly");
Object.assign(pack.ma, { "@0:1": "func", "@0:2": "local", "@0:3": "import", "@0:4": "table", "@0:5": "memory",
  "@0:6": "global", "@0:7": "export", "@0:8": "start", "@0:9": "elem", "@0:11": "data" });
for (const o of BM.OPS) pack.ma[o.at] = o.ref;
process.stdout.write(JSON.stringify(pack, null, 1) + "\n");
