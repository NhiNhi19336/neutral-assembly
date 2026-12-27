// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Chạy thật các hàm nhập WASI preview1 trên node:wasi: ghép một mô-đun @_x nhập đủ 46 hàm,
// mỗi hàm có một hàm bọc w_<tên> để gọi từ JS, rồi so kết quả với tệp, giờ, đối số ở máy chủ.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { WASI } = require("node:wasi");
const { assemble } = require("../src/ghep.js");
const W = require("../src/wasi.js");

process.emitWarning = () => {};                      // Node ghi WASI là thử nghiệm; tắt cảnh báo cho gọn
const ROOT = path.join(__dirname, "..");
const read = f => fs.readFileSync(path.join(ROOT, f), "utf8");
const enc = new TextEncoder(), dec = new TextDecoder();

// Mô-đun bọc: nhập đủ 46 hàm theo tests/wasi-preview1.txt, xuất "memory" và w_<tên>.
function wrapperSource() {
  let s = "@0:5 1\n@0:7 2 0 memory\n";
  for (const [n, [p, r]] of Object.entries(W.FUNCS)) s += `@0:3 ${n} ${W.MODULE} ${n} ${p.join(" ")} : ${r.join(" ")}\n`;
  for (const [n, [p, r]] of Object.entries(W.FUNCS))
    s += `@0:1 w_${n} ${p.join(" ")} : ${r.join(" ")}\n${p.map((_, i) => "@32 " + i).join(" ")} @16 ${n}\n@11\n`;
  return s;
}
const WRAP = assemble(wrapperSource()).bytes;

function tmpdir() { return fs.mkdtempSync(path.join(os.tmpdir(), "atx-wasi-")); }

// Dựng một phiên WASI: stdin/stdout là tệp tạm, thư mục cát /cat là thư mục tạm.
function session({ args = ["prog"], env = {}, stdin = "" } = {}) {
  const dir = tmpdir();
  const box = path.join(dir, "cat"); fs.mkdirSync(box);
  fs.writeFileSync(path.join(dir, "in"), stdin);
  const fin = fs.openSync(path.join(dir, "in"), "r"), fout = fs.openSync(path.join(dir, "out"), "w+");
  const wasi = new WASI({ version: "preview1", args, env, preopens: { "/cat": box }, stdin: fin, stdout: fout, returnOnExit: true });
  const x = new WebAssembly.Instance(new WebAssembly.Module(WRAP), wasi.getImportObject()).exports;
  wasi.initialize({ exports: x });
  const m = () => new DataView(x.memory.buffer), u8 = () => new Uint8Array(x.memory.buffer);
  return {
    x, dir, box, m, u8,
    put(addr, bytes) { u8().set(typeof bytes === "string" ? enc.encode(bytes) : bytes, addr); return typeof bytes === "string" ? enc.encode(bytes).length : bytes.length; },
    str(addr, len) { return dec.decode(u8().slice(addr, addr + len)); },
    out() { return fs.readFileSync(path.join(dir, "out"), "utf8"); },
    close() { fs.closeSync(fin); fs.closeSync(fout); fs.rmSync(dir, { recursive: true, force: true }); },
  };
}
const ok = (r, name) => assert.equal(r, 0, `${name} trả errno ${r} (${W.ERRNO[r]})`);

test("bảng hàm: src/wasi.js khớp tests/wasi-preview1.txt (46 hàm, đối chiếu từ witx bằng tools/doi-chieu-wasi.js)", () => {
  const lines = read("tests/wasi-preview1.txt").split("\n").filter(l => l && !l.startsWith("#"));
  assert.equal(lines.length, 46);
  for (const l of lines) {
    const [lhs, rhs] = l.split(":");
    const [name, ...p] = lhs.trim().split(/\s+/);
    assert.deepEqual(W.FUNCS[name], [p.map(Number), rhs.trim() ? rhs.trim().split(/\s+/).map(Number) : []], name);
  }
  assert.equal(Object.keys(W.FUNCS).length, 46);
  assert.equal(W.ERRNO.length, 77);
  assert.deepEqual([W.ERRNO[0], W.ERRNO[8], W.ERRNO[28], W.ERRNO[52], W.ERRNO[76]], ["success", "badf", "inval", "nosys", "notcapable"]);
});

test("bộ ghép: tên hàm WASI sai, chữ ký sai, thiếu bộ nhớ \"memory\" thì báo lỗi; đúng thì qua", () => {
  assert.throws(() => assemble("@0:3 v wasi_snapshot_preview1 fd_writ 127 127 127 127 : 127"), /không phải hàm WASI preview1/);
  assert.throws(() => assemble("@0:3 v wasi_snapshot_preview1 fd_write 127 127 127 : 127"), /chữ ký của fd_write .*"127 127 127 127 : 127"/);
  assert.throws(() => assemble("@0:3 v wasi_snapshot_preview1 clock_time_get 127 127 127 : 127"), /chữ ký của clock_time_get/);  // độ chính xác là i64
  assert.throws(() => assemble("@0:3 v wasi_snapshot_preview1 proc_exit 127 : 127"), /chữ ký của proc_exit/);                 // không trả về
  assert.ok(assemble("@0:3 v wasi_snapshot_preview1 clock_time_get 127 126 127 : 127\n@0:5 1\n@0:7 2 0 memory").bytes.length > 0);
  assert.ok(assemble("@0:3 v moi fd_writ 127 : 127").bytes.length > 0);   // mô-đun khác không bị kiểm
  assert.throws(() => assemble("@0:3 v wasi_snapshot_preview1 sched_yield : 127\n@0:5 1\n@0:7 2 0 bo_nho"), /phải xuất bộ nhớ tên "memory"/);
  assert.throws(() => assemble("@0:3 v wasi_snapshot_preview1 sched_yield : 127"), e => /phải xuất bộ nhớ/.test(e.message) && e.line === 1);
});

test("tên hàm: node:wasi cung cấp đúng 46 tên như bảng (nguồn thứ ba, độc lập với witx và wasi-libc)", () => {
  assert.deepEqual(Object.keys(new WASI({ version: "preview1" }).wasiImport).sort(), Object.keys(W.FUNCS).sort());
});

test("liên kết: mô-đun nhập đủ 46 hàm chạy được trên node:wasi; hàm nào cũng trả errno hợp lệ khi gọi với số rác", () => {
  const s = session();
  try {
    for (const [n, [p]] of Object.entries(W.FUNCS)) {
      if (n === "proc_exit") continue;
      assert.equal(typeof s.x["w_" + n], "function", n);
      const r = s.x["w_" + n](...p.map(t => (t === 126 ? 0n : 99)));
      assert.ok(Number.isInteger(r) && r >= 0 && r < 77, `${n} trả ${r}`);
    }
    assert.equal(s.x.w_fd_close(99), 8);          // badf
    assert.equal(s.x.w_clock_time_get(99, 0n, 0), 28);  // inval: đồng hồ không có
  } finally { s.close(); }
});

test("đối số và biến môi trường: args_*, environ_* ghi đúng con trỏ và chuỗi kết thúc bằng 0", () => {
  const args = ["prog", "một", ""], env = { A: "1", CHU: "tiếng Việt" };
  const s = session({ args, env });
  try {
    ok(s.x.w_args_sizes_get(0, 4), "args_sizes_get");
    assert.equal(s.m().getUint32(0, true), 3);
    assert.equal(s.m().getUint32(4, true), args.reduce((a, b) => a + enc.encode(b).length + 1, 0));
    ok(s.x.w_args_get(64, 1024), "args_get");
    const got = [0, 1, 2].map(i => { const p = s.m().getUint32(64 + 4 * i, true); let e = p; while (s.u8()[e]) e++; return s.str(p, e - p); });
    assert.deepEqual(got, args);
    ok(s.x.w_environ_sizes_get(0, 4), "environ_sizes_get");
    assert.equal(s.m().getUint32(0, true), 2);
    ok(s.x.w_environ_get(64, 2048), "environ_get");
    const ev = [0, 1].map(i => { const p = s.m().getUint32(64 + 4 * i, true); let e = p; while (s.u8()[e]) e++; return s.str(p, e - p); });
    assert.deepEqual(ev.sort(), ["A=1", "CHU=tiếng Việt"]);
  } finally { s.close(); }
});

test("in và đọc: fd_write ra màn hình (hai iovec), fd_read từ bàn phím", () => {
  const s = session({ stdin: "dòng vào\n" });
  try {
    const a = s.put(1000, "Xin chào "), b = s.put(1100, "@_x\n");
    s.m().setUint32(0, 1000, true); s.m().setUint32(4, a, true); s.m().setUint32(8, 1100, true); s.m().setUint32(12, b, true);
    ok(s.x.w_fd_write(1, 0, 2, 16), "fd_write");
    assert.equal(s.m().getUint32(16, true), a + b);
    assert.equal(s.out(), "Xin chào @_x\n");
    s.m().setUint32(0, 2000, true); s.m().setUint32(4, 100, true);
    ok(s.x.w_fd_read(0, 0, 1, 16), "fd_read");
    const n = s.m().getUint32(16, true);
    assert.equal(s.str(2000, n), "dòng vào\n");
    ok(s.x.w_fd_read(0, 0, 1, 16), "fd_read lần 2");
    assert.equal(s.m().getUint32(16, true), 0);   // hết dữ liệu: đọc 0 byte, không lỗi
  } finally { s.close(); }
});

test("giờ: clock_time_get thực khớp Date.now, đơn điệu không giảm, clock_res_get dương", () => {
  const s = session();
  try {
    for (const id of [0, 1]) { ok(s.x.w_clock_res_get(id, 0), "clock_res_get"); assert.ok(s.m().getBigUint64(0, true) > 0n); }
    ok(s.x.w_clock_time_get(0, 1n, 0), "clock_time_get thực");
    const ms = Number(s.m().getBigUint64(0, true) / 1000000n);
    assert.ok(Math.abs(ms - Date.now()) < 5000, `lệch ${ms - Date.now()} ms`);
    ok(s.x.w_clock_time_get(1, 1n, 0), "đơn điệu 1");
    const t1 = s.m().getBigUint64(0, true);
    for (let i = 0; i < 1e5; i++);
    ok(s.x.w_clock_time_get(1, 1n, 0), "đơn điệu 2");
    assert.ok(s.m().getBigUint64(0, true) >= t1);
  } finally { s.close(); }
});

test("số ngẫu nhiên: random_get điền đủ, hai lần khác nhau, không ghi tràn ra ngoài", () => {
  const s = session();
  try {
    s.u8().fill(0xEE, 0, 300);
    ok(s.x.w_random_get(100, 64), "random_get");
    const a = s.u8().slice(100, 164);
    ok(s.x.w_random_get(100, 64), "random_get 2");
    assert.notDeepEqual([...a], [...s.u8().slice(100, 164)]);
    assert.equal(s.u8()[99], 0xEE); assert.equal(s.u8()[164], 0xEE);
    assert.ok(new Set(a).size > 16);
  } finally { s.close(); }
});

test("tệp: thư mục cát, tạo/ghi/tua/đọc/đo/đóng tệp, tạo và xoá thư mục, xoá tệp, không thoát khỏi cát", () => {
  const s = session();
  try {
    ok(s.x.w_fd_prestat_get(3, 0), "fd_prestat_get");
    assert.equal(s.u8()[0], 0);                                 // loại: thư mục
    const nl = s.m().getUint32(4, true);
    ok(s.x.w_fd_prestat_dir_name(3, 100, nl), "fd_prestat_dir_name");
    assert.equal(s.str(100, nl), "/cat");
    assert.equal(s.x.w_fd_prestat_get(4, 0), 8);                // không có cát thứ hai

    ok(s.x.w_fd_fdstat_get(3, 600), "fd_fdstat_get cát");
    assert.equal(s.u8()[600], 3);                               // cát là thư mục
    const ALL = s.m().getBigUint64(600 + 16, true);             // xin đúng quyền cát cho kế thừa; xin hơn thì máy trả notcapable
    assert.ok(ALL > 0n);
    let p0 = s.put(200, "b.txt");
    assert.equal(s.x.w_path_open(3, 0, 200, p0, 1, 1n << 40n, 0n, 0, 300), 76);   // quyền không tồn tại: notcapable
    let p = s.put(200, "a.txt");
    ok(s.x.w_path_open(3, 0, 200, p, 1 | 8, ALL, ALL, 0, 300), "path_open creat|trunc");   // oflags: creat=1, trunc=8
    const fd = s.m().getUint32(300, true);
    const t = s.put(1000, "chào cát");
    s.m().setUint32(0, 1000, true); s.m().setUint32(4, t, true);
    ok(s.x.w_fd_write(fd, 0, 1, 16), "fd_write tệp");
    ok(s.x.w_fd_tell(fd, 400), "fd_tell"); assert.equal(s.m().getBigUint64(400, true), BigInt(t));
    ok(s.x.w_fd_seek(fd, 0n, 0, 400), "fd_seek đầu"); assert.equal(s.m().getBigUint64(400, true), 0n);   // whence set = 0
    s.m().setUint32(0, 2000, true); s.m().setUint32(4, 100, true);
    ok(s.x.w_fd_read(fd, 0, 1, 16), "fd_read tệp"); assert.equal(s.str(2000, s.m().getUint32(16, true)), "chào cát");
    ok(s.x.w_fd_filestat_get(fd, 500), "fd_filestat_get");
    assert.equal(s.u8()[500 + 16], 4); assert.equal(s.m().getBigUint64(500 + 32, true), BigInt(t));      // filetype@16 = regular_file, size@32
    ok(s.x.w_fd_fdstat_get(fd, 600), "fd_fdstat_get"); assert.equal(s.u8()[600], 4);
    ok(s.x.w_fd_close(fd), "fd_close");
    assert.equal(s.x.w_fd_close(fd), 8);                        // đóng hai lần: badf
    assert.equal(fs.readFileSync(path.join(s.box, "a.txt"), "utf8"), "chào cát");

    ok(s.x.w_path_filestat_get(3, 0, 200, p, 500), "path_filestat_get");
    assert.equal(s.m().getBigUint64(500 + 32, true), BigInt(t));
    p = s.put(210, "thu-muc");
    ok(s.x.w_path_create_directory(3, 210, p), "path_create_directory");
    assert.ok(fs.statSync(path.join(s.box, "thu-muc")).isDirectory());
    ok(s.x.w_path_filestat_get(3, 0, 210, p, 500), "path_filestat_get thư mục"); assert.equal(s.u8()[516], 3);   // directory
    ok(s.x.w_path_remove_directory(3, 210, p), "path_remove_directory");
    assert.ok(!fs.existsSync(path.join(s.box, "thu-muc")));
    p = s.put(200, "a.txt");
    ok(s.x.w_path_unlink_file(3, 200, p), "path_unlink_file");
    assert.ok(!fs.existsSync(path.join(s.box, "a.txt")));
    assert.equal(s.x.w_path_unlink_file(3, 200, p), 44);        // noent

    p = s.put(200, "../tron.txt");
    assert.notEqual(s.x.w_path_open(3, 0, 200, p, 1, ALL, ALL, 0, 300), 0);
    assert.ok(!fs.existsSync(path.join(s.dir, "tron.txt")));
  } finally { s.close(); }
});

test("tệp 2: ghi đọc có độ lệch, cắt cỡ, đặt giờ, đồng bộ, đổi số fd, đổi quyền, đổi tên, liên kết, đọc thư mục", () => {
  const s = session();
  try {
    ok(s.x.w_fd_fdstat_get(3, 600), "fd_fdstat_get cát");
    const ALL = s.m().getBigUint64(616, true);
    const name = str => [s.put(200, str), 200];
    const open = (str, ofl = 1) => { const [n, a] = name(str); ok(s.x.w_path_open(3, 0, a, n, ofl, ALL, ALL, 0, 300), "path_open " + str); return s.m().getUint32(300, true); };
    const iov = (addr, len) => { s.m().setUint32(0, addr, true); s.m().setUint32(4, len, true); };
    const host = f => path.join(s.box, f);

    const fd = open("b.txt", 1 | 8);
    iov(1000, s.put(1000, "XYZ"));
    ok(s.x.w_fd_pwrite(fd, 0, 1, 3n, 16), "fd_pwrite");
    assert.equal(s.m().getUint32(16, true), 3);
    assert.deepEqual([...fs.readFileSync(host("b.txt"))], [0, 0, 0, 88, 89, 90]);
    ok(s.x.w_fd_tell(fd, 400), "fd_tell sau pwrite"); assert.equal(s.m().getBigUint64(400, true), 0n);   // pwrite không dời con trỏ
    iov(2000, 10);
    ok(s.x.w_fd_pread(fd, 0, 1, 4n, 16), "fd_pread"); assert.equal(s.str(2000, s.m().getUint32(16, true)), "YZ");
    ok(s.x.w_fd_filestat_set_size(fd, 2n), "fd_filestat_set_size"); assert.equal(fs.statSync(host("b.txt")).size, 2);
    ok(s.x.w_fd_allocate(fd, 0n, 100n), "fd_allocate"); assert.ok(fs.statSync(host("b.txt")).size >= 100);
    ok(s.x.w_fd_sync(fd), "fd_sync");
    ok(s.x.w_fd_datasync(fd), "fd_datasync");
    ok(s.x.w_fd_advise(fd, 0n, 0n, 0), "fd_advise");
    const T1 = 1700000000n * 1000000000n, T2 = 1600000000n * 1000000000n;
    ok(s.x.w_fd_filestat_set_times(fd, T1, T1, 1 | 4), "fd_filestat_set_times");          // fst_flags: atim=1, mtim=4
    assert.equal(Math.round(fs.statSync(host("b.txt")).mtimeMs), 1700000000000);
    let [n, a] = name("b.txt");
    ok(s.x.w_path_filestat_set_times(3, 0, a, n, T2, T2, 1 | 4), "path_filestat_set_times");
    assert.equal(Math.round(fs.statSync(host("b.txt")).mtimeMs), 1600000000000);
    if (process.platform === "win32") assert.equal(s.x.w_fd_fdstat_set_flags(fd, 1), 52);   // uvwasi của Node trên Windows chưa có hàm này, luôn trả nosys / not implemented in Node's uvwasi on Windows
    else {
      ok(s.x.w_fd_fdstat_set_flags(fd, 1), "fd_fdstat_set_flags append");                  // fdflags: append=1
      ok(s.x.w_fd_seek(fd, 0n, 0, 400), "fd_seek đầu");
      const before = fs.statSync(host("b.txt")).size;
      iov(1000, s.put(1000, "Q"));
      ok(s.x.w_fd_write(fd, 0, 1, 16), "fd_write khi append");
      const buf = fs.readFileSync(host("b.txt"));
      // Kiểm append bằng hành vi: đã tua về đầu mà chữ vẫn ghi vào cuối. Không kiểm bằng fd_fdstat_get vì Node 22
      // trả cờ mở tệp của Linux (O_RDWR, O_LARGEFILE…) thay cho cờ fdflags của WASI (đã thử: không cờ vẫn ra 32770).
      assert.equal(buf.length, before + 1); assert.equal(buf[buf.length - 1], 81); assert.equal(buf[0], 0);
    }

    const fd2 = open("c.txt");
    ok(s.x.w_fd_renumber(fd, fd2), "fd_renumber");
    assert.equal(s.x.w_fd_close(fd), 8);                      // số cũ đã đóng
    ok(s.x.w_fd_filestat_get(fd2, 500), "fd_filestat_get sau renumber");
    assert.ok(s.m().getBigUint64(532, true) >= 100n);         // fd2 giờ trỏ vào b.txt
    ok(s.x.w_fd_fdstat_set_rights(fd2, 1n << 1n, 0n), "fd_fdstat_set_rights chỉ đọc");  // bit 1 = fd_read
    iov(1000, 1);
    assert.equal(s.x.w_fd_write(fd2, 0, 1, 16), 76);          // bỏ quyền ghi thì ghi bị từ chối: notcapable
    assert.notEqual(s.x.w_fd_fdstat_set_rights(fd2, ALL, 0n), 0);   // không xin lại quyền đã bỏ được
    ok(s.x.w_fd_close(fd2), "fd_close");

    const two = (x, y) => { const n1 = s.put(200, x), n2 = s.put(260, y); return [200, n1, 260, n2]; };
    let [a1, n1, a2, n2] = two("b.txt", "d.txt");
    ok(s.x.w_path_rename(3, a1, n1, 3, a2, n2), "path_rename");
    assert.ok(!fs.existsSync(host("b.txt")) && fs.existsSync(host("d.txt")));
    [a1, n1, a2, n2] = two("d.txt", "lk");
    ok(s.x.w_path_symlink(a1, n1, 3, a2, n2), "path_symlink");
    assert.equal(fs.readlinkSync(host("lk")), "d.txt");
    ok(s.x.w_path_readlink(3, a2, n2, 2000, 100, 16), "path_readlink");
    assert.equal(s.str(2000, s.m().getUint32(16, true)), "d.txt");
    [a1, n1, a2, n2] = two("d.txt", "cung");
    ok(s.x.w_path_link(3, 0, a1, n1, 3, a2, n2), "path_link");
    assert.equal(fs.statSync(host("d.txt")).nlink, 2);

    if (process.platform === "win32") return assert.equal(s.x.w_fd_readdir(3, 4096, 4096, 0n, 16), 52);   // như trên: uvwasi trên Windows chưa có / likewise
    ok(s.x.w_fd_readdir(3, 4096, 4096, 0n, 16), "fd_readdir");
    const used = s.m().getUint32(16, true), names = [];
    for (let o = 4096; o + 24 <= 4096 + used;) {             // dirent 24 byte: d_next@0 d_ino@8 d_namlen@16 d_type@20, tên đi liền sau
      const len = s.m().getUint32(o + 16, true);
      names.push([s.str(o + 24, len), s.u8()[o + 20]]);
      o += 24 + len;
    }
    const got = Object.fromEntries(names);
    assert.equal(got["d.txt"], 4); assert.equal(got["cung"], 4); assert.equal(got["lk"], 7);   // 4 regular_file, 7 symbolic_link
    assert.ok(!("b.txt" in got));
  } finally { s.close(); }
});

test("chưa chạy được trên node:wasi: proc_raise trả nosys; sock_* cần ổ cắm mở sẵn mà Node không cho", () => {
  const s = session();
  try {
    assert.equal(s.x.w_proc_raise(0), 52);
    for (const [f, a] of [["sock_accept", [1, 0, 16]], ["sock_shutdown", [1, 3]]]) assert.notEqual(s.x["w_" + f](...a), 0, f);
  } finally { s.close(); }
});

test("lịch: sched_yield, poll_oneoff chờ đồng hồ 5 ms rồi trả đúng sự kiện", () => {
  const s = session();
  try {
    ok(s.x.w_sched_yield(), "sched_yield");
    const sub = 0, ev = 100;
    s.u8().fill(0, 0, 200);
    s.m().setBigUint64(sub, 0x1234567890ABCDEFn, true);        // userdata
    s.u8()[sub + 8] = 0;                                        // loại: clock
    s.m().setUint32(sub + 16, 1, true);                         // đồng hồ đơn điệu
    s.m().setBigUint64(sub + 24, 5000000n, true);               // 5 ms, tương đối (hẹn giờ của Node có lúc trả sớm tới 1 ms)
    const t0 = process.hrtime.bigint();
    ok(s.x.w_poll_oneoff(sub, ev, 1, 180), "poll_oneoff");
    assert.ok(process.hrtime.bigint() - t0 >= 4000000n, "chờ chưa đủ 4 ms");
    assert.equal(s.m().getUint32(180, true), 1);
    assert.equal(s.m().getBigUint64(ev, true), 0x1234567890ABCDEFn);
    assert.equal(s.m().getUint16(ev + 8, true), 0);             // error
    assert.equal(s.u8()[ev + 10], 0);                           // type: clock
  } finally { s.close(); }
});

// ---- bài mẫu: chạy trọn như chương trình, so node:wasi với mini() ----
function runNode(file, args) {
  const dir = tmpdir(), out = path.join(dir, "out");
  const fd = fs.openSync(out, "w");
  const wasi = new WASI({ version: "preview1", args, env: {}, stdout: fd, returnOnExit: true });
  const inst = new WebAssembly.Instance(new WebAssembly.Module(assemble(read(file)).bytes), wasi.getImportObject());
  const code = wasi.start(inst);
  fs.closeSync(fd);
  const text = fs.readFileSync(out, "utf8"); fs.rmSync(dir, { recursive: true, force: true });
  return { code, text };
}
function runMini(file, args) {
  let mem, text = "", code = 0;
  const imp = W.mini({ memory: () => mem, args, write: (fd, b) => { text += dec.decode(b); } });
  const inst = new WebAssembly.Instance(new WebAssembly.Module(assemble(read(file)).bytes), { [W.MODULE]: imp });
  mem = inst.exports.memory;
  try { inst.exports._start(); } catch (e) { if (e instanceof W.WasiExit) code = e.code; else throw e; }
  return { code, text };
}

test("bài mẫu xin-chao-wasi: in đúng chuỗi UTF-8, mã thoát 0, node:wasi và mini() như nhau", () => {
  const a = runNode("vi-du/xin-chao-wasi.lenh", ["x"]);
  assert.deepEqual(a, { code: 0, text: "Xin chào, @_x!\n" });
  assert.deepEqual(runMini("vi-du/xin-chao-wasi.lenh", ["x"]), a);
});

test("bài mẫu doi-so-wasi: in từng đối số, mã thoát = số đối số; đối số rỗng và có dấu", () => {
  for (const args of [["p"], ["p", "mot", "hai ba"], ["p", "", "chữ có dấu", "x".repeat(300)]]) {
    const a = runNode("vi-du/doi-so-wasi.lenh", args);
    assert.deepEqual(a, { code: args.length, text: args.map(s => s + "\n").join("") });
    assert.deepEqual(runMini("vi-du/doi-so-wasi.lenh", args), a);
  }
});

test("proc_exit: mã thoát đi ra ngoài đúng, kể cả 0 và 255; lệnh sau proc_exit không chạy", () => {
  for (const c of [0, 1, 42, 255]) {
    const src = `@0:3 thoat ${W.MODULE} proc_exit 127 :\n@0:5 1\n@0:7 2 0 memory\n@0:1 _start\n@65 ${c} @16 thoat @0\n@11`;   // @0 = unreachable
    const wasi = new WASI({ version: "preview1", returnOnExit: true });
    assert.equal(wasi.start(new WebAssembly.Instance(new WebAssembly.Module(assemble(src).bytes), wasi.getImportObject())), c);
  }
});
