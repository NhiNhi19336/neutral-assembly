// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Sinh tay-robot/tay.html: trang mở thẳng, không mạng, gồm khung.html, the-gioi.js và byte .wasm dạng hex (base64 dễ bị bộ quét secret nhận nhầm là khoá).
// Generates tay-robot/tay.html: an offline page made of khung.html, the-gioi.js and the .wasm bytes as hex (base64 can look like a key to the secret scan).
//   node tay-robot/tao-trang.js > tay-robot/tay.html
"use strict";
const fs = require("fs"), path = require("path");
const { assemble } = require("../src/ghep.js");
const { join } = require("../src/noi.js");
const read = f => fs.readFileSync(path.join(__dirname, f), "utf8");
const { bytes } = assemble(join({ name: "dieu-phoi.lenh", text: read("dieu-phoi.lenh") }, ["tay.lenh", "ban-tay.lenh"].map(name => ({ name, text: read(name) }))).text);
const ban = read("the-gioi.js").split("\n").filter(l => !l.startsWith("//") && !l.startsWith("if (typeof module")).join("\n").trim();
process.stdout.write(read("khung.html").replace("@@BAN@@", () => ban).replace("@@WASM@@", Buffer.from(bytes).toString("hex")));
