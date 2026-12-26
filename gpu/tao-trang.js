// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Sinh gpu/cong-mang.html từ khung.html, chay.js và cong-mang.lenh: một tệp, mở thẳng, không mạng.
// Generates gpu/cong-mang.html from khung.html, chay.js and cong-mang.lenh: one file, opens directly, no network.
//   node gpu/tao-trang.js > gpu/cong-mang.html      (tests/gpu.test.js kiểm tệp commit khớp đầu ra / checks the file matches)
"use strict";
const fs = require("fs"), path = require("path");
const { assemble } = require("../src/ghep.js");
const { translate } = require("./dich.js");
const read = f => fs.readFileSync(path.join(__dirname, f), "utf8");

const ma = read("cong-mang.lenh"), bytes = assemble(ma).bytes, wgsl = {};
for (const f of ["cong_i", "cong_f"]) wgsl[f] = translate(bytes, f).wgsl;
const thay = {
  CHAY: read("chay.js").split("\n").filter(l => !l.startsWith("//") && !l.startsWith("if (typeof module")).join("\n").trim(),
  DU_LIEU: JSON.stringify({ ma, wgsl, wasm: Buffer.from(bytes).toString("base64") }).replace(/</g, "\\u003c"),
};
process.stdout.write(read("khung.html").replace(/\{\{(\w+)\}\}/g, (_, k) => thay[k]));
