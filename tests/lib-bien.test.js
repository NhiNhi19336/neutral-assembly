// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Hai chỗ của lib/ mà node:wasi không bao giờ gây ra: máy chủ ghi thiếu, đọc lỗi (io), và khối cấp chạm mép 4 GiB (alloc).
// Máy chủ WASI ở đây là giả, viết bằng JS, cố ý khó tính. Bộ nhớ 4 GiB chỉ được giữ chỗ, máy không tốn 4 GiB RAM thật.
// Two spots of lib/ that node:wasi never triggers: short writes and read errors (io), and blocks touching 4 GiB (alloc).
// The WASI host is a deliberately difficult JS fake. The 4 GiB memory is only reserved, not filled.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { assemble } = require("../src/ghep.js");
const { join } = require("../src/noi.js");

const LIB = f => fs.readFileSync(path.join(__dirname, "..", "lib", f), "utf8");
const link = (main, libs, edit = x => x) => assemble(join({ name: "thu", text: main }, libs.map(f => ({ name: f, text: edit(LIB(f), f) }))).text).bytes;
const IO = ["mem.lenh", "str.lenh", "alloc.lenh", "io.lenh"];
const IO_MAIN = `@0:5 1
@0:7 2 0 memory
@0:1 w 127 127 127 : 127
@32 0 @32 1 @32 2 @16 io_write
@11
@0:1 line 127 127 : 127 127
@32 0 @32 1 @16 io_read_line
@11
@0:1 token 127 127 : 127 127
@32 0 @32 1 @16 io_read_token
@11
@0:1 num : 126 127
@16 io_read_i64
@11
@0:1 byte : 127
@16 io_read_byte
@11
@0:1 err : 127
@16 io_last_errno
@11
`;
// write(n) -> số byte nhận, hay lỗi âm; reads: từng lần đọc là chuỗi hay số lỗi / how many bytes to accept (negative = errno); each read is text or an errno
function host({ write = n => n, reads = [], edit }) {
  let e; const out = [], calls = { write: 0, read: 0 };
  const dv = () => new DataView(e.memory.buffer), u8 = () => new Uint8Array(e.memory.buffer);
  const wasi = {
    fd_write(fd, iov, cnt, res) {
      assert.equal(cnt, 1); calls.write++;
      const p = dv().getUint32(iov, true), n = dv().getUint32(iov + 4, true), k = write(n, calls.write);
      if (k < 0) return -k;
      out.push(...u8().slice(p, p + k)); dv().setUint32(res, k, true); return 0;
    },
    fd_read(fd, iov, cnt, res) {
      calls.read++; const r = reads.shift();
      if (typeof r === "number") return r;
      const b = Buffer.from(r || ""); assert.ok(b.length <= dv().getUint32(iov + 4, true));
      u8().set(b, dv().getUint32(iov, true)); dv().setUint32(res, b.length, true); return 0;
    },
  };
  const m = new WebAssembly.Module(link(IO_MAIN, IO, edit));
  e = new WebAssembly.Instance(m, { wasi_snapshot_preview1: new Proxy(wasi, { get: (t, k) => t[k] || (() => 52) }) }).exports;
  return { e, out, calls, text: (p, n) => Buffer.from(u8().slice(p, p + n)).toString() };
}

test("io_write: máy chủ ghi thiếu, từ chối, nhận 0 byte / short writes, errors, zero bytes", () => {
  const data = Uint8Array.from({ length: 5000 }, (_, i) => (i * 37 + 11) & 255);
  for (const [k, times] of [[1, 5000], [7, 715], [4999, 2]]) {
    const h = host({ write: n => Math.min(n, k) }); new Uint8Array(h.e.memory.buffer).set(data, 2048);
    assert.equal(h.e.w(1, 2048, 5000), 0); assert.deepEqual(Uint8Array.from(h.out), data); assert.equal(h.calls.write, times);
  }
  let h = host({ write: (n, i) => i < 3 ? 10 : -64 }); assert.equal(h.e.w(1, 2048, 100), 64); assert.equal(h.out.length, 20);   // lỗi giữa chừng / error half way
  h = host({ write: (n, i) => i < 2 ? 10 : 0 }); assert.equal(h.e.w(1, 2048, 100), 29); assert.equal(h.calls.write, 2);           // nhận 0 byte: dừng, không lặp mãi / zero bytes: stop
  h = host({}); assert.equal(h.e.w(1, 2048, 0), 0); assert.equal(h.calls.write, 0);
});

test("đọc: từng mẩu nhỏ, lỗi giữa chừng ra mã 3 và errno / reading: tiny chunks, an error gives code 3 and errno", () => {
  let h = host({ reads: ["ab", "c\nd", "e", 29] });
  assert.deepEqual(h.e.line(2048, 100), [3, 0]); assert.equal(h.text(2048, 3), "abc"); assert.equal(h.e.err(), 0);
  assert.deepEqual(h.e.line(2048, 100), [2, 3]); assert.equal(h.text(2048, 2), "de"); assert.equal(h.e.err(), 29);      // giữ phần đã đọc / keeps what was read
  assert.deepEqual(h.e.line(2048, 100), [0, 3]); assert.equal(h.e.byte(), -1); assert.equal(h.calls.read, 4);             // lỗi thì không đọc nữa / no reads after an error
  h = host({ reads: ["xy", 8] }); assert.deepEqual(h.e.line(2048, 2), [2, 3]); assert.equal(h.e.err(), 8);                  // lỗi khi nhìn trước lúc đầy / error while peeking at cap
  h = host({ reads: ["  \n", 8] }); assert.deepEqual(h.e.token(2048, 9), [0, 3]);
  h = host({ reads: ["-1", "2 ", 8] }); assert.deepEqual(h.e.num(), [-12n, 1]); assert.deepEqual(h.e.num(), [0n, -1]); assert.equal(h.e.err(), 8);
  h = host({ reads: ["z"] }); assert.deepEqual(h.e.line(2048, 9), [1, 2]); assert.equal(h.e.err(), 0);                      // hết dữ liệu khác với lỗi / end of input is not an error
});

test("bản io cố ý hỏng phải bị bắt / broken io versions are caught", () => {
  const MUT = {
    "quên dời con trỏ sau khi ghi thiếu / pointer not advanced": ["@32 1 @32 4 @106 @33 1", "@1"],
    "coi ghi thiếu là xong / a short write counts as done": ["@32 2 @32 4 @107 @33 2\n  @12 0", "@65 0 @33 2\n  @12 0"],
  };
  const data = Uint8Array.from({ length: 50 }, (_, i) => i);
  for (const [name, [from, to]] of Object.entries(MUT)) {
    assert.equal(LIB("io.lenh").split(from).length, 2, name);
    const h = host({ write: n => Math.min(n, 7), edit: (x, f) => f === "io.lenh" ? x.replace(from, to) : x });
    new Uint8Array(h.e.memory.buffer).set(data, 2048); h.e.w(1, 2048, 50);
    assert.notDeepEqual(Uint8Array.from(h.out), data, name);
  }
  const from = "@4 64 @32 1 @36 io_errno @65 1 @36 io_reof"; assert.equal(LIB("io.lenh").split(from).length, 2);
  const h = host({ reads: [29], edit: (x, f) => f === "io.lenh" ? x.replace(from, "@4 64 @65 1 @36 io_reof") : x });
  assert.notDeepEqual(h.e.line(2048, 9), [0, 3]);
});

test("alloc: khối chạm mép 4 GiB trả 0, khối cuối dùng được / blocks touching 4 GiB return 0, the last one works", t => {
  const main = `@0:5 1 65536
@0:7 2 0 memory
@0:1 init 127
@32 0 @16 alloc_init
@11
@0:1 a 127 127 : 127
@32 0 @32 1 @16 alloc_aligned
@11
@0:1 ensure : 127
@16 alloc_ensure
@11
`;
  const make = edit => new WebAssembly.Instance(new WebAssembly.Module(link(main, ["alloc.lenh"], edit))).exports;
  const run = e => {
    const r = []; e.init(0xFFFF0000 | 0);
    r.push(e.a(65536, 16) >>> 0, e.a(65535, 1) >>> 0, e.a(1, 1) >>> 0, e.a(0, 1) >>> 0, e.a(-1, 1) >>> 0, e.memory.buffer.byteLength);
    e.init(0xFFFF0000 | 0); r.push(e.a(65520, 16) >>> 0, e.a(1, 16) >>> 0, e.a(1, 16) >>> 0, e.a(1, 0x80000000 | 0) >>> 0);
    e.init(0); r.push(e.ensure());                          // bộ nhớ đã đủ 65536 trang / memory already at 65536 pages
    return r;
  };
  // e = p + n phải nhỏ hơn 2^32: khối kết thúc đúng 2^32 bị từ chối vì đỉnh 32 bit không ghi được số đó
  // e = p + n must stay below 2^32: a block ending exactly there is refused, since a 32-bit top cannot hold it
  const want = [0, 0xFFFF0000, 0, 0xFFFFFFFF, 0, 2 ** 32, 0xFFFF0000, 0xFFFFFFF0, 0, 0, 0];
  let e; try { e = make(); e.init(0xFFFF0000 | 0); if (!e.a(1, 1)) return t.skip("máy không giữ chỗ được 4 GiB / cannot reserve 4 GiB"); } catch (err) { return t.skip(String(err)); }
  assert.deepEqual(run(make()), want);
  const u = new Uint8Array(e.memory.buffer, 0xFFFF0000, 65536); u[65535] = 7; assert.equal(u[65535], 7);
  const src = LIB("alloc.lenh"), at = src.lastIndexOf("@66 4294967296 @90"); assert.ok(at > 0);                                // >= thành > phải bị bắt / >= changed to > is caught
  assert.notDeepEqual(run(make(() => src.slice(0, at) + "@66 4294967296 @86" + src.slice(at + 18))), want);
});
