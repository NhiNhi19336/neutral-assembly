// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Bài thử hien-thi/: luật Life so với bản tính lại độc lập bằng JS; điểm ảnh khung so từng điểm; vỏ vo.js chạy với canvas giả;
// chữ terminal giải ngược ra lưới rồi so; bản cố ý hỏng (luật, màu, ký tự, vỏ) phải bị bắt.
// Tests for hien-thi/: Life rules against an independent JS model; every frame pixel compared; vo.js run on a fake canvas;
// terminal text decoded back to a grid and compared; deliberately broken versions (rules, colours, chars, shell) must be caught.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), os = require("os"), path = require("path"), vm = require("vm");
const { assemble } = require("../src/ghep.js");
const { join } = require("../src/noi.js");

const DIR = path.join(__dirname, "..", "hien-thi");
const read = f => fs.readFileSync(path.join(DIR, f), "utf8");
const SRC = { loi: read("life-loi.lenh"), khung: read("life-khung.lenh"), tty: read("life-tty.lenh"), vo: read("vo.js") };
const build = (main, loi = SRC.loi) => assemble(join({ name: "main", text: main }, [{ name: "loi", text: loi }]).text).bytes;
const ALIVE = [120, 230, 140, 255], DEAD = [20, 24, 32, 255];

// ---- Mô hình tham chiếu độc lập / independent reference model ----
function xorshift(s) { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; return s >>> 0; }
function refRandom(w, h, seed) {           // trả về lưới và trạng thái xorshift sau cùng / grid and final xorshift state
  let s = (seed >>> 0) || 1; const g = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) { s = xorshift(s); g[i] = (s & 3) === 0 ? 1 : 0; }
  return { g, s };
}
function refStep(g, w, h) {
  const n = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let c = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dx || dy) c += g[((y + dy + h) % h) * w + (x + dx + w) % w];
    n[y * w + x] = c === 3 || (c === 2 && g[y * w + x]) ? 1 : 0;
  }
  return n;
}

// ---- Kiểm đường 1 (khung) / path 1 checks; trả về chuỗi lỗi hoặc "" / return an error string or "" ----
const loadK = bytes => new WebAssembly.Instance(new WebAssembly.Module(bytes), {}).exports;
const gridOf = e => Uint8Array.from(new Uint8Array(e.memory.buffer, e.grid(), 128 * 96));
function frameErr(e) {
  const g = gridOf(e), fb = new Uint8Array(e.memory.buffer, e.hx_fb(), 128 * 96 * 4);
  for (let i = 0; i < g.length; i++) { const c = g[i] ? ALIVE : DEAD; for (let k = 0; k < 4; k++) if (fb[4 * i + k] !== c[k]) return `điểm ảnh ${i} kênh ${k}`; }
  return "";
}
function checkKhung(bytes) {
  if (!WebAssembly.validate(bytes)) return "không hợp lệ";
  for (const reseeds of [0, 1, 3]) {
    const e = loadK(bytes);
    if (e.hx_w() !== 128 || e.hx_h() !== 96 || e.hx_fb() !== 0) return "kích thước";
    let m = refRandom(128, 96, 1);                     // lúc nạp gieo hạt 1 / seeded with 1 at load
    for (let k = 0; k < reseeds; k++) { e.hx_key(82, 1); m = refRandom(128, 96, m.s); }   // R gieo tiếp chuỗi / R continues the stream
    let ref = m.g;
    if (!gridOf(e).every((v, i) => v === ref[i])) return `gieo sai (R x${reseeds})`;
    if (frameErr(e)) return "khung ban đầu: " + frameErr(e);
    for (let s = 0; s < 6 + 5 * reseeds; s++) { e.hx_key(78, 1); ref = refStep(ref, 128, 96); }
    if (!gridOf(e).every((v, i) => v === ref[i])) return `lệch mô hình sau vài bước (R x${reseeds})`;
    if (frameErr(e)) return "khung sau bước: " + frameErr(e);
    e.hx_key(67, 1);
    if (gridOf(e).some(v => v) || frameErr(e)) return "C không xóa";
  }
  // tàu lượn đi 1 ô chéo mỗi 4 thế hệ, đi vòng qua mép / a glider moves one cell diagonally per 4 generations, across the edge
  const e = loadK(bytes); e.hx_key(67, 1);
  const gl = [[1, 0], [2, 1], [0, 2], [1, 2], [2, 2]];
  for (const [x, y] of gl) e.hx_ptr(125 + x, 93 + y, 1);
  for (let s = 0; s < 4; s++) e.hx_key(78, 1);
  const want = new Uint8Array(128 * 96); for (const [x, y] of gl) want[((94 + y) % 96) * 128 + (126 + x) % 128] = 1;
  if (!gridOf(e).every((v, i) => v === want[i])) return "tàu lượn";
  // đèn nháy chu kỳ 2 / blinker period 2
  e.hx_key(67, 1); for (const x of [10, 11, 12]) e.hx_ptr(x, 5, 1);
  const b0 = gridOf(e); e.hx_key(78, 1); const b1 = gridOf(e); e.hx_key(78, 1);
  if (b0.every((v, i) => v === b1[i]) || !gridOf(e).every((v, i) => v === b0[i])) return "đèn nháy";
  return "";
}

test("đường 1: ghép hợp lệ, khớp mô hình, khớp từng điểm ảnh / path 1 matches the model and every pixel", () => {
  assert.equal(checkKhung(build(SRC.khung)), "");
});

test("đường 1: phím, chuột, thời gian / path 1 input and timing", () => {
  const e = loadK(build(SRC.khung)); e.hx_key(67, 1);
  e.hx_ptr(5, 5, 0); assert.equal(gridOf(e)[5 * 128 + 5], 0, "không giữ nút thì không vẽ / no button, no paint");
  e.hx_ptr(5, 5, 1); assert.equal(gridOf(e)[5 * 128 + 5], 1);
  for (const [x, y] of [[-1, 0], [128, 0], [0, 96], [0, -1]]) e.hx_ptr(x, y, 1);   // ngoài khung bị bỏ qua / outside ignored
  assert.equal(gridOf(e).reduce((a, b) => a + b), 1);
  assert.equal(frameErr(e), "");
  for (const [x, y] of [[20, 20], [21, 20], [22, 20]]) e.hx_ptr(x, y, 1);
  const before = gridOf(e);
  e.hx_frame(50); assert.deepEqual(gridOf(e), before, "chưa đủ 100 ms / under 100 ms");
  e.hx_frame(100); assert.notDeepEqual(gridOf(e), before, "đủ 100 ms thì bước / steps at 100 ms");
  e.hx_key(32, 1); const paused = gridOf(e);                                     // Space: dừng / pause
  e.hx_frame(1000); assert.deepEqual(gridOf(e), paused);
  e.hx_key(32, 0); e.hx_key(78, 0); assert.deepEqual(gridOf(e), paused, "nhả phím không làm gì / key up does nothing");
  e.hx_key(32, 1); e.hx_frame(2000); assert.notDeepEqual(gridOf(e), paused, "Space lần hai chạy lại / runs again");
});

test("lõi Life: init ngoài 1..1024 bẫy / life_init outside 1..1024 traps", () => {
  for (const [w, h, trap] of [[0, 5, 1], [5, 0, 1], [1025, 5, 1], [-1, 5, 1], [1, 1, 0], [1024, 1, 0]]) {
    const main = `@0:5 1\n@0:1 t\n@65 ${w} @65 ${h} @65 0 @16 life_init\n@11\n`;
    const e = loadK(build(main));
    if (trap) assert.throws(() => e.t(), WebAssembly.RuntimeError, `${w}x${h}`); else e.t();
  }
});

// ---- Vỏ vo.js với canvas giả / vo.js on a fake canvas ----
function runShell(shellSrc, bytes) {
  const raf = [], listeners = {}, cvListeners = {}, puts = [];
  const cv = {
    width: 0, height: 0, getContext: () => ({ putImageData: (img, x, y) => puts.push({ data: Uint8Array.from(img.data), w: img.width, h: img.height, x, y }) }),
    addEventListener: (t, f) => (cvListeners[t] = f), getBoundingClientRect: () => ({ left: 10, top: 20, width: 512, height: 384 }),
  };
  class ImageData { constructor(data, w, h) { if (data.length !== w * h * 4) throw new Error("ImageData sai cỡ"); this.data = data; this.width = w; this.height = h; } }
  const ctx = { WebAssembly, Uint8ClampedArray, Math, ImageData, requestAnimationFrame: f => raf.push(f), addEventListener: (t, f) => (listeners[t] = f), module: undefined };
  vm.createContext(ctx);
  vm.runInContext(shellSrc + "\nthis.__e = hx(__b, __cv);", Object.assign(ctx, { __b: bytes, __cv: cv }));
  return { e: ctx.__e, cv, raf, listeners, cvListeners, puts };
}
function checkShell(shellSrc, bytes) {
  const s = runShell(shellSrc, bytes);
  if (s.cv.width !== 128 || s.cv.height !== 96) return "cỡ canvas";
  s.e.hx_key(67, 1); s.e.hx_ptr(3, 4, 1);
  s.raf.shift()(50.7);
  const p = s.puts.at(-1);
  if (!p || p.w !== 128 || p.h !== 96 || p.x !== 0 || p.y !== 0) return "không vẽ / no blit";
  const fb = new Uint8Array(s.e.memory.buffer, 0, p.data.length);
  if (!p.data.every((v, i) => v === fb[i])) return "khung chép sai / wrong copy";
  if (s.raf.length !== 1) return "không xin khung kế / no next frame";
  // chuột: (10 + 4*x, 20 + 4*y) trên canvas 512x384 hiện 128x96 / pointer scaled from a 512x384 canvas
  s.cvListeners.pointerdown({ clientX: 10 + 4 * 50 + 2, clientY: 20 + 4 * 60 + 3, buttons: 1 });
  if (new Uint8Array(s.e.memory.buffer, s.e.grid(), 128 * 96)[60 * 128 + 50] !== 1) return "chuột sai chỗ / pointer mapped wrong";
  s.listeners.keydown({ keyCode: 67 });
  if (new Uint8Array(s.e.memory.buffer, s.e.grid(), 128 * 96).some(v => v)) return "phím không tới / key not forwarded";
  return "";
}
test("vỏ vo.js: chép khung, chuyển phím và chuột / vo.js blits and forwards input", () => {
  assert.equal(checkShell(SRC.vo, build(SRC.khung)), "");
});

test("trang life.html: khớp tạo-trang, không tải gì ngoài / life.html matches its generator, loads nothing", () => {
  const cp = require("child_process");
  const fresh = cp.execFileSync(process.execPath, [path.join(DIR, "tao-trang.js")]).toString();
  assert.equal(fresh, read("life.html"));
  assert.doesNotMatch(fresh, /https?:\/\/|\bfetch\s*\(|XMLHttpRequest|WebSocket|\bimport\s*\(|<link\b|<iframe\b|\bsrc\s*=/i);
  const b64 = fresh.match(/atob\("([A-Za-z0-9+/=]+)"\)/)[1];
  assert.deepEqual(Buffer.from(b64, "base64"), Buffer.from(build(SRC.khung)));
});

// ---- Đường 2 (terminal) / path 2 ----
function runTty(bytes, args) {
  const { WASI } = require("node:wasi");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hien-thi-"));
  const out = path.join(tmp, "out"), err = path.join(tmp, "err");
  const fo = fs.openSync(out, "w"), fe = fs.openSync(err, "w");
  const t0 = process.hrtime.bigint();
  let code;
  try {
    const wasi = new WASI({ version: "preview1", args: ["life-tty", ...args], env: {}, stdout: fo, stderr: fe, returnOnExit: true });
    code = wasi.start(new WebAssembly.Instance(new WebAssembly.Module(bytes), wasi.getImportObject()));
  } finally { fs.closeSync(fo); fs.closeSync(fe); }
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  const r = { code, ms, out: fs.readFileSync(out), err: fs.readFileSync(err, "utf8") };
  fs.rmSync(tmp, { recursive: true, force: true });
  return r;
}
const CH = { " ": [0, 0], "█": [1, 1], "▀": [1, 0], "▄": [0, 1] };
function decodeFrames(buf) {
  const s = buf.toString("utf8");
  if (!s.startsWith("\x1b[2J\x1b[?25l")) throw new Error("thiếu mở đầu / missing prologue");
  if (!s.endsWith("\x1b[0m\x1b[?25h")) throw new Error("thiếu kết / missing epilogue");
  return s.slice(10, -10).split("\x1b[H").slice(1).map(f => {
    const rows = f.split("\x1b[0m\n"); if (rows.pop() !== "") throw new Error("dòng thừa / trailing text");
    if (rows.length !== 12) throw new Error(`số dòng ${rows.length}`);
    const g = new Uint8Array(40 * 24);
    rows.forEach((r, ry) => {
      if (!r.startsWith("\x1b[38;5;114;48;5;235m")) throw new Error("thiếu màu / missing colour");
      const cs = [...r.slice(20)]; if (cs.length !== 40) throw new Error(`số cột ${cs.length}`);
      cs.forEach((c, x) => { const tb = CH[c]; if (!tb) throw new Error(`ký tự lạ ${JSON.stringify(c)}`); g[2 * ry * 40 + x] = tb[0]; g[(2 * ry + 1) * 40 + x] = tb[1]; });
    });
    return g;
  });
}
function checkTty(bytes) {
  if (!WebAssembly.validate(bytes)) return "không hợp lệ";
  for (const [gens, seed] of [[0, 1], [5, 1], [25, 42], [3, 0], [8, 4000000000 % 1000000001]]) {
    const r = runTty(bytes, [String(gens), "0", String(seed)]);
    if (r.code !== 0) return `mã thoát ${r.code}`;
    let frames; try { frames = decodeFrames(r.out); } catch (e) { return e.message; }
    if (frames.length !== gens + 1) return `số khung ${frames.length}`;
    let ref = refRandom(40, 24, seed).g;
    for (let k = 0; k <= gens; k++) { if (!frames[k].every((v, i) => v === ref[i])) return `khung ${k} lệch (hạt ${seed})`; ref = refStep(ref, 40, 24); }
  }
  return "";
}
test("đường 2: chữ terminal giải ra đúng lưới từng khung / path 2 frames decode to the model grid", () => {
  assert.equal(checkTty(build(SRC.tty)), "");
});
test("đường 2: đối số mặc định, sai, ngủ thật / defaults, bad args, real sleep", () => {
  const b = build(SRC.tty);
  const d = runTty(b, []); assert.equal(d.code, 0); assert.equal(decodeFrames(d.out).length, 101);   // 100 thế hệ, 100 ms
  assert.ok(d.ms >= 9000, `100 bước x 100 ms phải >= 9 s, đo được ${d.ms} ms`);
  for (const a of [["x"], ["5", "-1"], ["1000000001"], ["99999999999"], [""], ["5", "0", "1a"], ["1a"]]) {
    const r = runTty(b, a);
    assert.equal(r.code, 2, JSON.stringify(a)); assert.match(r.err, /^Đối số sai/); assert.equal(r.out.length, 0);
  }
  assert.equal(runTty(b, ["1", "0", "1", "thừa"]).code, 0, "đối số thứ tư bị bỏ qua / 4th arg ignored");
  const s = runTty(b, ["4", "30"]); assert.equal(s.code, 0); assert.ok(s.ms >= 110, `4 x 30 ms, đo ${s.ms}`);
});

// ---- Bản cố ý hỏng phải bị bắt / deliberately broken versions must be caught ----
const mutate = (src, from, to) => { if (!src.includes(from)) throw new Error("không thấy chỗ sửa / mutation target missing: " + from); return src.replace(from, to); };
test("bản cố ý hỏng đều bị bắt / broken versions are all caught", () => {
  const loiBad = [
    ["sinh khi 3 thành 4 / birth on 4", "@32 2 @65 3 @70", "@32 2 @65 4 @70"],
    ["sống khi 2 thành 1 / survive on 1", "@32 2 @65 2 @70", "@32 2 @65 1 @70"],
    ["thiếu một hàng xóm / missing neighbour", "    @32 0 @65 1 @106 @32 1 @65 1 @106 @16 life_get @106\n", "    @65 0 @106\n"],
    ["không cuộn tròn x / no x wrap", "@32 0 @35 life_w @111 @35 life_w @106 @35 life_w @111 @106", "@32 0 @106"],
    ["gieo 1/2 thay 1/4 / seeds 1/2", "@65 3 @113 @69", "@65 1 @113 @69"],
    ["xorshift sai số dịch / wrong shift", "@65 17 @118", "@65 16 @118"],
    ["không đổi lưới / no swap", "@35 life_a @35 life_b @36 life_a @36 life_b", "@35 life_a @36 life_a"],
  ];
  for (const [name, a, b] of loiBad) {
    const bad = mutate(SRC.loi, a, b);
    let k, t; try { k = checkKhung(build(SRC.khung, bad)); } catch (e) { k = "bẫy " + e.message; }
    try { t = checkTty(build(SRC.tty, bad)); } catch (e) { t = "bẫy " + e.message; }
    assert.notEqual(k, "", `đường 1 không bắt: ${name}`); assert.notEqual(t, "", `đường 2 không bắt: ${name}`);
  }
  const khungBad = [
    ["màu sống sai một bit / alive colour off by one", "@65 -7543176", "@65 -7543175"],
    ["vẽ lệch một ô / frame off by one cell", "  @32 0 @65 2 @116\n", "  @32 0 @65 1 @106 @65 2 @116\n"],
    ["nút chuột không lọc / button ignored", "@32 2 @65 1 @113 @69 @4 64 @15 @11", ""],
    ["không chặn mép phải / no right bound", "@32 0 @35 life_w @79 @4 64 @15 @11", ""],
    ["bước mỗi 10 ms / steps every 10 ms", "@65 100 @78", "@65 10 @78"],
  ];
  const fullK = bytes => { const a = checkKhung(bytes); if (a) return a; try {
      const e = loadK(bytes); e.hx_key(67, 1); e.hx_ptr(5, 5, 0); if (gridOf(e)[645]) return "vẽ khi không bấm";
      e.hx_ptr(128, 0, 1); if (gridOf(e).some(v => v)) return "vẽ ngoài mép";
      for (const [x, y] of [[20, 20], [21, 20], [22, 20]]) e.hx_ptr(x, y, 1); const g = gridOf(e); e.hx_frame(50); if (!gridOf(e).every((v, i) => v === g[i])) return "bước sớm";
    } catch (e) { return "bẫy"; } return checkShell(SRC.vo, bytes); };
  assert.equal(fullK(build(SRC.khung)), "");
  for (const [name, a, b] of khungBad) assert.notEqual(fullK(build(mutate(SRC.khung, a, b))), "", `không bắt: ${name}`);
  const ttyBad = [
    ["▀ và ▄ đổi chỗ / top and bottom swapped", "@0:11 324 226 150 136 226 150 128 226 150 132", "@0:11 324 226 150 136 226 150 132 226 150 128"],
    ["thiếu một cột / one column short", "@32 0 @65 40 @78 @13 1", "@32 0 @65 39 @78 @13 1"],
    ["thiếu khung cuối / last frame missing", "@32 4 @32 1 @79 @13 1", "@32 4 @65 1 @106 @32 1 @79 @13 1"],
    ["hạt bị bỏ / seed ignored", "@32 3 @16 life_random", "@65 1 @16 life_random"],
  ];
  for (const [name, a, b] of ttyBad) assert.notEqual(checkTty(build(mutate(SRC.tty, a, b))), "", `không bắt: ${name}`);
  const voBad = [
    ["chép sai địa chỉ / wrong address", "e.memory.buffer, e.hx_fb()", "e.memory.buffer, e.hx_fb() + 4"],
    ["chuột không chia tỉ lệ / pointer unscaled", "(v.clientX - r.left) * w / r.width", "(v.clientX - r.left)"],
    ["không xin khung kế / no next frame", "    requestAnimationFrame(draw);\n", ""],
  ];
  for (const [name, a, b] of voBad) { let r; try { r = checkShell(mutate(SRC.vo, a, b), build(SRC.khung)); } catch (e) { r = "lỗi " + e.message; } assert.notEqual(r, "", `không bắt: ${name}`); }
});

test("kiểm tĩnh: mọi chỗ nhân, chia có lý do / static check: every multiply and divide is justified", () => {
  const cp = require("child_process");
  const files = ["life-loi.lenh", "life-khung.lenh", "life-tty.lenh"].map(f => path.join(DIR, f));
  const out = cp.execFileSync(process.execPath, [path.join(__dirname, "..", "tools", "kiem-tinh.js"), ...files]).toString();
  assert.match(out, /chưa xử lý \/ open: 0/);
});
