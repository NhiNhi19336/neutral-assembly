// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Chạy một công cụ .wasm viết bằng @_x (vào ở stdin, ra ở stdout) ngay trong Node để thử nhanh; lúc dùng thật không cần tệp này.
// Runs a stdin-to-stdout @_x tool inside Node, for fast tests only; real use does not need this file.
"use strict";
module.exports = wasm => {
  const mod = new WebAssembly.Module(wasm);
  return vao => {                                                  // -> { ma: mã thoát, ra: Buffer, loi: chữ }
    let o, i = 0;
    const ra = [[], [], []], dv = () => new DataView(o.exports.memory.buffer), vung = p => new Uint8Array(o.exports.memory.buffer, dv().getUint32(p, true), dv().getUint32(p + 4, true));
    const xong = (p, n) => { dv().setUint32(p, n, true); return 0; };
    o = new WebAssembly.Instance(mod, { wasi_snapshot_preview1: {
      fd_read: (_, v, n, p) => { const c = vao.subarray(i, i + vung(v).length); vung(v).set(c); i += c.length; return xong(p, c.length); },
      fd_write: (fd, v, n, p) => { ra[fd].push(Buffer.from(vung(v))); return xong(p, vung(v).length); },
      proc_exit: ma => { throw { ma }; },
    } });
    let ma = 0;
    try { o.exports._start(); } catch (e) { if (e.ma === undefined) throw e; ma = e.ma; }
    return { ma, ra: Buffer.concat(ra[1]), loi: Buffer.concat(ra[2]).toString() };
  };
};
