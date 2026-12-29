// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Dịch chương trình @_x ra tệp Linux tĩnh, đóng vào ảnh Docker trống, chạy, so stdout, stderr, mã thoát với Node. Thoát 1 nếu lệch.
// Build @_x programs into static Linux files, put each in an empty Docker image, run it and compare stdout, stderr and exit code with Node.
//   node --no-warnings docker/chay.js      cần Docker, clang, lld, máy x86-64 / needs Docker, clang, lld, an x86-64 machine
"use strict";
const fs = require("fs"), os = require("os"), path = require("path"), cp = require("child_process");
const { assemble } = require("../src/ghep.js");
const X = require("../src/x64.js");
const { runNode } = require("../wazero/chay.js");

const ROOT = path.join(__dirname, ".."), TMP = fs.mkdtempSync(path.join(os.tmpdir(), "atx-docker-"));
process.on("exit", () => fs.rmSync(TMP, { recursive: true, force: true }));
const docker = (...a) => cp.spawnSync("docker", a, { stdio: ["ignore", "pipe", "pipe"] });
const RUN = ["run", "--rm", "--network", "none", "--read-only", "--cap-drop", "ALL", "--security-opt", "no-new-privileges"];

let bad = 0;
for (const [name, ...args] of [["xin-chao-wasi"], ["doi-so-wasi", "một", "hai ba", ""]]) {
  const wasm = assemble(fs.readFileSync(path.join(ROOT, "vi-du", name + ".lenh"), "utf8")).bytes, app = path.join(TMP, "app"), tag = "atx-mau:" + name;
  X.link(X.compile(wasm).asm, "linux", TMP, app);
  const b = docker("build", "-q", "--provenance=false", "--network", "none", "-t", tag, "-f", path.join(__dirname, "Dockerfile"), TMP);
  if (b.status !== 0) throw new Error("docker build: " + (b.error || b.stderr));
  const size = docker("image", "inspect", "-f", "{{.Size}}", tag).stdout.toString().trim(), r = docker(...RUN, tag, ...args);
  docker("rmi", tag);
  const n = runNode({ Name: name, Wasm: Buffer.from(wasm).toString("base64"), Start: true, Args: ["/app", ...args] });
  const ok = !n.error && r.stdout.length > 0 && r.stdout.toString("base64") === n.stdout && r.stderr.toString("base64") === n.stderr && r.status === n.exit;
  bad += !ok;
  console.log(`${ok ? "✓" : "✗"} ${name}: tệp / file ${fs.statSync(app).size} byte, ảnh trên đĩa / image on disk ${size} byte, mã thoát / exit ${r.status}${ok ? "" : ` ≠ Node ${n.exit}: ${r.stdout}${r.stderr}${n.error}`}`);
}
process.exit(bad ? 1 : 0);
