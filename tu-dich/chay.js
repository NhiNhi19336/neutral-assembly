// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Chạy bộ dịch .wasm ngay trong Node để thử nhanh; lúc dùng thật không cần tệp này. / Runs a translator inside Node, for tests only.
"use strict";
module.exports = wasm => {
  const mod = new WebAssembly.Module(wasm);
  return (vao, doi = []) => {                                      // -> { ma: mã thoát, ra: Buffer, loi: chữ }
    let o, i = 0;
    const ra = [[], [], []], m = () => Buffer.from(o.exports.memory.buffer), chu = ["x", ...doi].map(s => Buffer.from(s + "\0"));
    const vung = p => m().subarray(m().readUInt32LE(p), m().readUInt32LE(p) + m().readUInt32LE(p + 4)), ghi = (p, n) => { m().writeUInt32LE(n, p); return 0; };
    o = new WebAssembly.Instance(mod, { wasi_snapshot_preview1: {
      fd_read: (_, v, n, p) => { const c = vao.subarray(i, i + vung(v).length); vung(v).set(c); i += c.length; return ghi(p, c.length); },
      fd_write: (fd, v, n, p) => { ra[fd].push(Buffer.from(vung(v))); return ghi(p, vung(v).length); },
      args_sizes_get: (a, b) => { ghi(a, chu.length); return ghi(b, Buffer.concat(chu).length); },
      args_get: (a, b) => { chu.forEach((c, k) => { ghi(a + 4 * k, b); m().set(c, b); b += c.length; }); return 0; },
      proc_exit: ma => { throw { ma }; },
    } });
    let ma = 0;
    try { o.exports._start(); } catch (e) { if (e.ma === undefined) throw e; ma = e.ma; }
    return { ma, ra: Buffer.concat(ra[1]), loi: Buffer.concat(ra[2]).toString() };
  };
};
