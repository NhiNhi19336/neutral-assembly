// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Kiểm hết bằng một lệnh, theo thứ tự, dừng ở chỗ hỏng đầu tiên, cuối cùng in một dòng tóm tắt.
// Check everything with one command, in order, stop at the first failure, end with a one-line summary.
//
//   npm run kiem-het                  (đủ 3 bước / all 3 steps)
//   node tools/kiem-het.js --khong-thu   (bỏ bước 2, cho CI đã chạy bài thử riêng / skip step 2, for CI that runs tests itself)
//
// 1. Sinh lại: chạy lại mọi script sinh mã, tệp đã commit phải khớp y đầu ra. Rồi tools/hop-dong.js (mọi hàm có
//    kết quả có hợp đồng) và tools/kiem-tinh.js (chia 0, nhân tràn, đổi kiểu bẫy, vòng không lối thoát đều có lý do).
//    Regenerate: rerun every generator, the committed files must equal the output byte for byte. Then
//    tools/hop-dong.js (every function with results has a contract) and tools/kiem-tinh.js (static check).
// 2. Bài thử: chạy đúng lệnh "test" trong package.json (gồm kiểm hợp đồng khi chạy và thử ngẫu nhiên 10 hạt giống).
//    Tests: run exactly the "test" script of package.json (contracts checked at run time, bulk random with 10 seeds).
// 3. Quét an toàn: secret trong cả lịch sử git, tệp nhị phân, phụ thuộc mới, demo tải thứ gì từ ngoài.
//    Safety scan: secrets in the whole git history, binary files, new dependencies, the demo loading anything from outside.
//
// Lệnh này chỉ đọc: không sửa tệp nào trong repo, không cài gì, không đẩy gì. Demo được sinh lại trong thư mục tạm.
// Read-only: it changes no file in the repo, installs nothing, pushes nothing. The demo is regenerated in a temp folder.
"use strict";
const fs = require("fs"), os = require("os"), path = require("path"), cp = require("child_process");
const ROOT = path.join(__dirname, "..");
const NO_TESTS = process.argv.includes("--khong-thu") || process.argv.includes("--no-tests");
const git = (...a) => cp.execFileSync("git", a, { cwd: ROOT, maxBuffer: 1 << 30 }).toString();
const done = [];
function fail(step, why) {
  console.error(`\n✗ ${why}`);
  console.log(`KIỂM HẾT: HỎNG ở bước ${step} / FAILED at step ${step}` + (done.length ? ` (đã qua / passed: ${done.join(", ")})` : ""));
  process.exit(1);
}

// ---- 1. Sinh lại / Regenerate --------------------------------------------------------------------------------
// Script in ra màn hình → tệp đã commit. / Generators that print to stdout → the committed file.
const GEN = [
  ["tools/tao-bang-ma.js", "docs/BANG-MA.md"],
  ["tools/tao-simd-x64.js", "docs/X64-SIMD.md"],
  ["tools/tao-goi-tham-chieu.js", "goi/tham-chieu.json"],
  ["tools/tao-so-lon.js", "lib/big.lenh"],
  ["chip/tools/tao-bang.js", "chip/BANG-MA.md"],
  ["hien-thi/tao-trang.js", "hien-thi/life.html"],
];
console.log("1. Sinh lại / Regenerate");
for (const [gen, out] of GEN) {
  let fresh;
  try { fresh = cp.execFileSync(process.execPath, [path.join(ROOT, gen)], { cwd: ROOT, maxBuffer: 1 << 28 }); }
  catch (e) { fail(1, `${gen} chạy lỗi / failed to run`); }
  if (!fresh.equals(fs.readFileSync(path.join(ROOT, out)))) fail(1, `${out} không khớp ${gen}; chạy lại script rồi xem git diff / differs from ${gen}; rerun it and look at git diff`);
  console.log(`   ✓ ${out} = ${gen}`);
}
// tools/tao-demo.js ghi thẳng vào demo/, nên chạy nó trên bản chép trong thư mục tạm.
// tools/tao-demo.js writes into demo/ itself, so run it on a copy in a temp folder.
{
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "kiem-het-"));
  try {
    const copy = rel => { fs.mkdirSync(path.dirname(path.join(tmp, rel)), { recursive: true }); fs.copyFileSync(path.join(ROOT, rel), path.join(tmp, rel)); };
    copy("tools/tao-demo.js");
    for (const d of ["vi-du", "goi", "demo", "src"]) for (const f of fs.readdirSync(path.join(ROOT, d))) if (fs.statSync(path.join(ROOT, d, f)).isFile()) copy(d + "/" + f);
    try { cp.execFileSync(process.execPath, [path.join(tmp, "tools", "tao-demo.js")], { cwd: tmp, stdio: "pipe" }); }
    catch (e) { fail(1, `tools/tao-demo.js chạy lỗi / failed to run: ${String(e.stderr || e.message).trim().split("\n")[0]}`); }
    for (const f of ["demo/du-lieu.js", "demo/atx-demo.html"])
      if (!fs.readFileSync(path.join(tmp, f)).equals(fs.readFileSync(path.join(ROOT, f)))) fail(1, `${f} không khớp tools/tao-demo.js; chạy npm run demo / differs from tools/tao-demo.js; run npm run demo`);
    console.log("   ✓ demo/du-lieu.js, demo/atx-demo.html = tools/tao-demo.js");
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
done.push(`sinh lại ${GEN.length + 1}/${GEN.length + 1}`);

// ---- 1b. Hợp đồng hàm và kiểm tĩnh thư viện / Function contracts and static check of the library ----------------
console.log("1b. Hợp đồng và kiểm tĩnh / Contracts and static check");
for (const tool of ["tools/hop-dong.js", "tools/kiem-tinh.js"]) {
  const r = cp.spawnSync(process.execPath, [path.join(ROOT, tool)], { cwd: ROOT, encoding: "utf8" });
  if (r.status !== 0) fail(1, `${tool}: ${(r.stderr || r.stdout).trim().split("\n").slice(0, 3).join(" | ")}`);
  console.log("   ✓ " + r.stdout.trim());
}
done.push("hợp đồng và kiểm tĩnh sạch");

// ---- 2. Bài thử / Tests -------------------------------------------------------------------------------------
if (NO_TESTS) { console.log("2. Bài thử: bỏ qua theo --khong-thu / Tests: skipped by --khong-thu"); done.push("bài thử bỏ qua"); }
else {
  const script = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")).scripts.test;
  const args = script.split(/\s+/);
  if (args[0] !== "node" || args.some(a => !/^[\w./-]+$/.test(a))) fail(2, `lệnh test lạ, không chạy / unexpected test script, not running it: ${script}`);
  console.log(`2. Bài thử / Tests: ${script}`);
  const r = cp.spawnSync(process.execPath, args.slice(1), { cwd: ROOT, stdio: "inherit" });
  if (r.status !== 0) fail(2, "có bài thử hỏng (xem phía trên) / some tests failed (see above)");
  done.push("bài thử qua");
}

// ---- 3. Quét an toàn / Safety scan ---------------------------------------------------------------------------
console.log("3. Quét an toàn / Safety scan");
// Tệp sẽ vào commit: đã theo dõi + mới chưa bị .gitignore. / Files a commit would carry: tracked + new, not ignored.
const files = [...new Set([...git("ls-files", "-z").split("\0"), ...git("ls-files", "-z", "--others", "--exclude-standard").split("\0")])]
  .filter(f => f && fs.existsSync(path.join(ROOT, f)) && fs.statSync(path.join(ROOT, f)).isFile());

// 3a. Secret. Mẫu ghép từ mảnh để chính tệp này không tự khớp. / Patterns built from pieces so this file never matches itself.
const SECRET = [
  ["khoá AWS / AWS key", "AKIA" + "[0-9A-Z]{16}"],
  ["token GitHub", "gh[pousr]_" + "[A-Za-z0-9]{36,}"],
  ["token GitHub", "github_" + "pat_[A-Za-z0-9_]{20,}"],
  ["khoá riêng / private key", "-----BEGIN [A-Z ]*" + "PRIVATE KEY-----"],
  ["khoá API sk-", "\\bsk-" + "(?:ant-|proj-)?[A-Za-z0-9_-]{20,}"],
  ["token Slack", "xox[abprs]-" + "[A-Za-z0-9-]{10,}"],
  ["khoá Google", "AIza" + "[0-9A-Za-z_-]{35}"],
  ["token Hugging Face", "\\bhf_" + "[A-Za-z0-9]{30,}"],
  ["token Kaggle", "\\bKGAT_" + "[A-Za-z0-9]{20,}"],
  ["khoá Kaggle (kaggle.json) / Kaggle key", "[\"']?key[\"']?\\s*:\\s*[\"'][0-9a-f]{32}[\"']"],
  ["mật khẩu gán thẳng / hard-coded password", "(?:password|passwd|secret|api[_-]?key|access[_-]?token)\\s*[:=]\\s*[\"'][^\"'\\s]{8,}[\"']"],
].map(([n, s]) => [n, new RegExp(s, "i")]);
const shallow = git("rev-parse", "--is-shallow-repository").trim() === "true";
const history = git("log", "-p", "--all", "--no-color", "--no-ext-diff");
const scan = (text, where) => { for (const [n, re] of SECRET) { const m = text.match(re); if (m) fail(3, `nghi là ${n} trong ${where}: "${m[0].slice(0, 12)}…" / looks like ${n} in ${where}`); } };
scan(history, "lịch sử git / git history");
for (const f of files) scan(fs.readFileSync(path.join(ROOT, f), "utf8"), f);
const commits = git("rev-list", "--all", "--count").trim();
console.log(`   ✓ không thấy secret trong ${commits} commit và ${files.length} tệp / no secrets in ${commits} commits and ${files.length} files` +
  (shallow ? "\n   ! repo nông (shallow): chỉ quét được các commit có ở đây / shallow clone: only the commits present were scanned" : ""));

// 3b. Tệp nhị phân: đuôi lạ, có byte 0, quá 1 MiB, hay từng vào lịch sử dưới dạng nhị phân.
// Binary files: suspicious extension, a zero byte, over 1 MiB, or ever committed as binary.
// Zip dữ liệu được phép: đúng đường dẫn, đúng sha256 ghim ở đây (đổi một byte là hỏng). Thêm zip mới = thêm một dòng.
// Allowed data zips: exact path + pinned sha256 (one changed byte fails). A new zip = one more line here.
const ZIP_DUOC_PHEP = {
  "du-lieu/du-lieu-atx-lon.zip": "3790ae15ec3160fccd1ea70b5720eba5912b56b9c54ac8bc2fb37f955d67be84",
  "du-lieu/du-lieu-sua-loi-atx.zip": "9759b168600910b0a47197a55c730b9c84d0b7fe4aabcd23d04e6af61af9c49e",
  "du-lieu/du-lieu-atx-sohinh.zip": "6266e62dbd5fb0c1c9a34cad6a73911bf859ed4a6a62fea6f313d621b4475a3f",
};
const duocPhep = f => f in ZIP_DUOC_PHEP && require("crypto").createHash("sha256").update(fs.readFileSync(path.join(ROOT, f))).digest("hex") === ZIP_DUOC_PHEP[f];
const BIN_EXT = /\.(exe|dll|so|dylib|o|a|obj|lib|wasm|elf|bin|gguf|safetensors|pt|onnx|zip|gz|tgz|xz|7z|rar|jar|class|apk|aab|png|jpe?g|gif|webp|ico|pdf|mp[34]|wav|ogg)$/i;
for (const f of files) {
  if (f in ZIP_DUOC_PHEP) { if (!duocPhep(f)) fail(3, `zip dữ liệu sai sha256 / data zip sha256 mismatch: ${f}`); continue; }
  const b = fs.readFileSync(path.join(ROOT, f));
  if (BIN_EXT.test(f)) fail(3, `tệp nhị phân / binary file: ${f}`);
  if (b.includes(0)) fail(3, `tệp có byte 0 (nhị phân) / file contains a zero byte: ${f}`);
  if (b.length > 1 << 20) fail(3, `tệp quá 1 MiB / file over 1 MiB: ${f}`);
}
const binHist = git("log", "--all", "--numstat", "--format=").split("\n").filter(l => l.startsWith("-\t-\t") && !(l.slice(4) in ZIP_DUOC_PHEP));
if (binHist.length) fail(3, `lịch sử git có tệp nhị phân / git history has binary files: ${binHist.map(l => l.slice(4)).slice(0, 5).join(", ")}`);
console.log("   ✓ không có tệp nhị phân, cả trong lịch sử / no binary files, history included");

// 3c. Phụ thuộc: package.json không khai thư viện, không tệp khoá, require chỉ gọi mô-đun có sẵn của Node hay tệp trong repo.
// Dependencies: package.json declares none, no lock files, require() only loads Node built-ins or files in the repo.
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
for (const k of ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies", "bundleDependencies", "bundledDependencies"])
  if (pkg[k] && Object.keys(pkg[k]).length) fail(3, `package.json có ${k}: ${Object.keys(pkg[k]).join(", ")} / declares ${k}`);
for (const s of Object.values(pkg.scripts || {})) if (/\b(npm|npx|pnpm|yarn|curl|wget|pip)\b/.test(s)) fail(3, `script trong package.json gọi trình tải / a package.json script calls a downloader: ${s}`);
const lock = files.find(f => /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml)$|(^|\/)node_modules\//.test(f));
if (lock) fail(3, `có tệp khoá hay node_modules / lock file or node_modules present: ${lock}`);
const { isBuiltin } = require("module");
for (const f of files.filter(f => /\.(c?js|mjs)$/.test(f) && !f.startsWith("demo/"))) {
  const src = fs.readFileSync(path.join(ROOT, f), "utf8");
  for (const m of src.matchAll(/\brequire\(\s*["'`]([^"'`]+)["'`]\s*\)|\bfrom\s+["']([^"']+)["']|\bimport\(\s*["'`]([^"'`]+)["'`]\s*\)/g)) {
    const mod = m[1] || m[2] || m[3];
    if (mod.startsWith(".") || mod.startsWith("/")) continue;
    if (!isBuiltin(mod)) fail(3, `${f} nạp mô-đun ngoài / loads a non-built-in module: ${mod}`);
  }
}
// Go: chỉ wazero/ được có go.mod, chỉ hai mô-đun này, không replace, mã băm nằm trong go.sum.
// Go: only wazero/ may have a go.mod, with these two modules only, no replace, hashes in go.sum.
const GO_OK = ["github.com/tetratelabs/wazero v1.12.0", "golang.org/x/sys v0.44.0"];
for (const f of files.filter(f => /(^|\/)go\.(mod|sum|work)$/.test(f))) {
  const lines = fs.readFileSync(path.join(ROOT, f), "utf8").split("\n").map(l => l.replace(/\/\/.*/, "").trim()).filter(Boolean);
  const ok = f === "wazero/go.mod" ? l => /^(module|go|toolchain) \S+$/.test(l) || GO_OK.includes(l.replace(/^require /, ""))
    : f === "wazero/go.sum" ? l => GO_OK.some(m => l.startsWith(m + " h1:") || l.startsWith(m + "/go.mod h1:")) : () => false;
  const bad = lines.find(l => !ok(l));
  if (bad) fail(3, `${f} có dòng ngoài danh sách / line outside the list: ${bad}`);
}
// Tệp .sh và workflow: không tải, không cài gói, không chạy mã từ mạng; uses: chỉ actions/* ghim theo thẻ hay mã commit.
// Shell scripts and workflows: no downloads, no package installs, no code from the network; uses: only actions/* pinned to a tag or commit.
const NET = /\b(curl|wget|npx|pip3?|pipx|gem|cargo\s+install|go\s+install|brew\s+install|npm\s+(?:i|install|ci|exec)|yarn|pnpm|apt(?:-get)?\s+install|snap\s+install|Invoke-WebRequest|iwr|irm)\b|\|\s*(?:ba|z)?sh\b|\beval\b/;
const APT_OK = new Set(["clang", "lld", "llvm", "nodejs", "gcc", "iverilog", "yosys", "wabt", "qemu-user",
  "verilator", "nextpnr-ice40", "nextpnr-ecp5", "fpga-icestorm", "fpga-trellis",
  "wasi-libc", ...["18", "20"].flatMap(v => [`clang-${v}`, `lld-${v}`, `libclang-rt-${v}-dev-wasm32`, `libc++-${v}-dev-wasm32`, `libc++abi-${v}-dev-wasm32`])]);   // được ghim "=phiên bản" / may be pinned "=version"
// Ngoại lệ hẹp, chỉ cho workflow thử máy WebAssembly (docs/CHAY-O-DAU.md): action chính thức của Deno, Bun, Wasmtime
// ghim theo mã commit 40 ký tự; git chỉ lấy repo này và wasm3. Không có ngoại lệ cho curl.
// Narrow exception for the runtime workflow only: official Deno/Bun/Wasmtime actions pinned to a full commit SHA; git
// only fetches this repo and wasm3. No exception for curl.
const RUNTIME_WF = ".github/workflows/chay-o-dau.yml";
const RUNTIME_USES = /^(?:denoland\/setup-deno|oven-sh\/setup-bun|bytecodealliance\/actions\/wasmtime\/setup)@[0-9a-f]{40}$/;
if (files.includes(RUNTIME_WF)) {
  const wf = fs.readFileSync(path.join(ROOT, RUNTIME_WF), "utf8");
  for (const u of wf.match(/https?:\/\/[^\s"']+/g) || [])
    if (!/^https:\/\/github\.com\/(?:\$REPO|wasm3\/wasm3)$/.test(u)) fail(3, `${RUNTIME_WF} có địa chỉ ngoài danh sách / address outside the list: ${u}`);
}
// Workflow verilog, riscv64 và dac-ta-chip: git chỉ lấy repo này và bộ thử chính thức WebAssembly/testsuite (dữ liệu, ở commit ghim).
// The verilog, riscv64 and dac-ta-chip workflows: git only fetches this repo and the official WebAssembly/testsuite (data, at a pinned commit).
const VERILOG_WF = ".github/workflows/verilog.yml", RISCV_WF = ".github/workflows/riscv64.yml", CHIP_WF = ".github/workflows/dac-ta-chip.yml";
for (const w of [VERILOG_WF, RISCV_WF, CHIP_WF].filter(w => files.includes(w))) {
  const wf = fs.readFileSync(path.join(ROOT, w), "utf8");
  for (const u of wf.match(/https?:\/\/[^\s"']+/g) || [])
    if (!/^https:\/\/github\.com\/(?:\$REPO|WebAssembly\/testsuite)$/.test(u)) fail(3, `${w} có địa chỉ ngoài danh sách / address outside the list: ${u}`);
  if (!/TESTSUITE_COMMIT: [0-9a-f]{40}\b/.test(wf)) fail(3, `${w}: bộ thử phải ghim commit 40 ký tự / the testsuite must be pinned to a full commit`);
}
// Ngoại lệ hẹp cho hai workflow mạch: mach-bo.yml cài đúng một gói PyPI (pyosys, ghim sha256, không kéo gói phụ thuộc); vi-mach.yml chạy
// đúng một ảnh Docker (LibreLane, ghim sha256) và lấy PDK của IHP ở commit ghim. Docker ở mọi tệp khác đều bị chặn.
// Narrow exception for the two circuit workflows: mach-bo.yml installs one PyPI package (pyosys, sha256-pinned, no dependencies); vi-mach.yml
// runs one Docker image (LibreLane, sha256-pinned) and fetches the IHP PDK at a pinned commit. Docker is blocked in every other file.
const BO_WF = ".github/workflows/mach-bo.yml", VE_WF = ".github/workflows/vi-mach.yml";
const PIP_OK = "/tmp/py/bin/pip install -q --no-deps --only-binary :all: --require-hashes -r /tmp/pyosys.txt";
for (const [w, url, ghim] of [[BO_WF, /^https:\/\/github\.com\/\$REPO$/, /^ +echo "pyosys==[\d.]+ --hash=sha256:[0-9a-f]{64}" > \/tmp\/pyosys\.txt$/m],
  [VE_WF, /^https:\/\/github\.com\/(?:\$REPO|IHP-GmbH\/IHP-Open-PDK)$/, /^ +LIBRELANE: ghcr\.io\/librelane\/librelane@sha256:[0-9a-f]{64}\n +PDK_COMMIT: [0-9a-f]{40}$/m]].filter(([w]) => files.includes(w))) {
  const wf = fs.readFileSync(path.join(ROOT, w), "utf8");
  for (const u of wf.match(/https?:\/\/[^\s"']+/g) || []) if (!url.test(u)) fail(3, `${w} có địa chỉ ngoài danh sách / address outside the list: ${u}`);
  if (!ghim.test(wf) || (wf.match(/pyosys\.txt|LIBRELANE:|PDK_COMMIT:/g) || []).length !== 2) fail(3, `${w}: công cụ phải ghim sha256 hay commit, khai một lần / tools must be pinned to a sha256 or commit, declared once`);
}
for (const f of files.filter(f => /\.sh$/.test(f) || /^\.github\/workflows\/.+\.ya?ml$/.test(f))) {
  fs.readFileSync(path.join(ROOT, f), "utf8").split("\n").forEach((raw, i) => {
    const line = raw.replace(/(^|\s)#.*$/, "");
    // apt-get install chỉ được cài gói của chính Ubuntu trong danh sách này / apt-get install only for these Ubuntu packages
    const apt = line.match(/\bapt(?:-get)?\s+install\s+(.*)$/);
    if (apt) {
      const bad = apt[1].split(/\s+/).filter(w => w && !w.startsWith("-") && !APT_OK.has(w.replace(/=[\w.:~+-]+$/, "")));
      if (bad.length) fail(3, `${f}:${i + 1} apt cài gói ngoài danh sách / apt installs a package outside the list: ${bad.join(" ")}`);
    }
    if (f === BO_WF && line.trim() === PIP_OK) return;
    if (/\bdocker\b/.test(line) && !(f === VE_WF && (/^docker pull -q "\$LIBRELANE"$/.test(line.trim()) || /\bdocker run --rm [^;|&]*"\$LIBRELANE" (?:\\$|klayout )/.test(line)))) fail(3, `${f}:${i + 1} docker ngoài danh sách / docker use outside the list`);
    const m = line.replace(/\bapt(?:-get)?\s+install\b.*$/, "").match(NET);
    if (m) fail(3, `${f}:${i + 1} tải hay cài từ ngoài: "${m[0]}" / downloads or installs from outside`);
    const u = line.match(/^\s*-?\s*uses:\s*(\S+)/);
    if (u && f === RUNTIME_WF && RUNTIME_USES.test(u[1])) return;
    if (u && !/^actions\/[\w.-]+@[\w.-]+$/.test(u[1])) fail(3, `${f}:${i + 1} uses: ngoài actions/* hay không ghim / an action outside actions/* or unpinned: ${u[1]}`);
  });
}
console.log("   ✓ không có phụ thuộc ngoài, kể cả .sh và workflow; riêng wazero/ dùng wazero ghim mã băm / no outside dependencies, shell scripts and workflows included; only wazero/ uses the hash-pinned wazero");

// 3d. Demo không tải gì từ ngoài: không địa chỉ http(s) hay //, không fetch, XMLHttpRequest, WebSocket, import(), <link>, <iframe>.
// The demo loads nothing from outside: no http(s) or // addresses, no fetch, XMLHttpRequest, WebSocket, import(), <link>, <iframe>.
const EXT = /https?:\/\/|\b(?:src|href)\s*=\s*["']\/\/|\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|\bimport\s*\(|<link\b|<iframe\b|<object\b|<embed\b/i;
for (const f of files.filter(f => f.startsWith("demo/") || /^hien-thi\/.*\.(html|js)$/.test(f))) {
  const m = fs.readFileSync(path.join(ROOT, f), "utf8").match(EXT);
  if (m) fail(3, `${f} có thể tải từ ngoài: "${m[0]}" / may load from outside`);
}
console.log("   ✓ demo và hien-thi/ không tải gì từ ngoài / the demo and hien-thi/ load nothing from outside");
done.push("quét an toàn sạch");

console.log(`KIỂM HẾT: QUA (${done.join(", ")}) / ALL CHECKS PASSED`);
