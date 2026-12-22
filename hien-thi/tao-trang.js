// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Sinh hien-thi/life.html: trang mở thẳng, không mạng, gồm vỏ vo.js (bỏ chú thích) và byte .wasm dạng base64.
// Generates hien-thi/life.html: an offline page holding vo.js (comments stripped) and the .wasm bytes as base64.
//   node hien-thi/tao-trang.js > hien-thi/life.html      (npm run kiem-het kiểm tệp commit khớp đầu ra / checks the file matches)
"use strict";
const fs = require("fs"), path = require("path");
const { assemble } = require("../src/ghep.js");
const { join } = require("../src/noi.js");
const read = f => fs.readFileSync(path.join(__dirname, f), "utf8");

const bytes = assemble(join({ name: "life-khung.lenh", text: read("life-khung.lenh") }, [{ name: "life-loi.lenh", text: read("life-loi.lenh") }]).text).bytes;
const shell = read("vo.js").split("\n").filter(l => !l.startsWith("//") && !l.startsWith("if (typeof module")).join("\n").trim();
process.stdout.write(`<!doctype html>
<meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>@_x Life</title>
<body style="margin:0;background:#000;color:#999;font:14px sans-serif">
<canvas id="c" style="width:100%;image-rendering:pixelated;touch-action:none"></canvas>
<p style="margin:8px">Space: chạy/dừng · N: một bước · R: gieo lại · C: xóa · bấm/kéo: vẽ ô</p>
<script>
${shell}
hx(Uint8Array.from(atob("${Buffer.from(bytes).toString("base64")}"), c => c.charCodeAt(0)), document.getElementById("c"));
</script>
`);
