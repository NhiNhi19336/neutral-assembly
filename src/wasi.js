// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// WASI preview1: bảng 46 hàm mà môi trường chạy cung cấp qua mô-đun nhập "wasi_snapshot_preview1".
// Mỗi hàm ghi chữ ký WebAssembly lõi bằng số (127 i32, 126 i64): [tham số…], [kết quả…].
// Trích từ preview1/witx của WebAssembly/WASI (nhánh wasi-0.1); tools/doi-chieu-wasi.js so lại với đặc tả.
// Trình ghép dùng bảng này để kiểm @0:3 nhập từ "wasi_snapshot_preview1": sai tên hay sai chữ ký thì báo lỗi ngay.
// Cuối tệp có mini(): một bản WASI nhỏ (không hệ tệp) cho trang demo.
(function (root) {
  "use strict";
  const MODULE = "wasi_snapshot_preview1";
  const FUNCS = {
    args_get: [[127, 127], [127]],
    args_sizes_get: [[127, 127], [127]],
    environ_get: [[127, 127], [127]],
    environ_sizes_get: [[127, 127], [127]],
    clock_res_get: [[127, 127], [127]],
    clock_time_get: [[127, 126, 127], [127]],
    fd_advise: [[127, 126, 126, 127], [127]],
    fd_allocate: [[127, 126, 126], [127]],
    fd_close: [[127], [127]],
    fd_datasync: [[127], [127]],
    fd_fdstat_get: [[127, 127], [127]],
    fd_fdstat_set_flags: [[127, 127], [127]],
    fd_fdstat_set_rights: [[127, 126, 126], [127]],
    fd_filestat_get: [[127, 127], [127]],
    fd_filestat_set_size: [[127, 126], [127]],
    fd_filestat_set_times: [[127, 126, 126, 127], [127]],
    fd_pread: [[127, 127, 127, 126, 127], [127]],
    fd_prestat_get: [[127, 127], [127]],
    fd_prestat_dir_name: [[127, 127, 127], [127]],
    fd_pwrite: [[127, 127, 127, 126, 127], [127]],
    fd_read: [[127, 127, 127, 127], [127]],
    fd_readdir: [[127, 127, 127, 126, 127], [127]],
    fd_renumber: [[127, 127], [127]],
    fd_seek: [[127, 126, 127, 127], [127]],
    fd_sync: [[127], [127]],
    fd_tell: [[127, 127], [127]],
    fd_write: [[127, 127, 127, 127], [127]],
    path_create_directory: [[127, 127, 127], [127]],
    path_filestat_get: [[127, 127, 127, 127, 127], [127]],
    path_filestat_set_times: [[127, 127, 127, 127, 126, 126, 127], [127]],
    path_link: [[127, 127, 127, 127, 127, 127, 127], [127]],
    path_open: [[127, 127, 127, 127, 127, 126, 126, 127, 127], [127]],
    path_readlink: [[127, 127, 127, 127, 127, 127], [127]],
    path_remove_directory: [[127, 127, 127], [127]],
    path_rename: [[127, 127, 127, 127, 127, 127], [127]],
    path_symlink: [[127, 127, 127, 127, 127], [127]],
    path_unlink_file: [[127, 127, 127], [127]],
    poll_oneoff: [[127, 127, 127, 127], [127]],
    proc_exit: [[127], []],
    proc_raise: [[127], [127]],
    sched_yield: [[], [127]],
    random_get: [[127, 127], [127]],
    sock_accept: [[127, 127, 127], [127]],
    sock_recv: [[127, 127, 127, 127, 127, 127], [127]],
    sock_send: [[127, 127, 127, 127, 127], [127]],
    sock_shutdown: [[127, 127], [127]],
  };
  // Mã lỗi errno (u16) theo thứ tự trong đặc tả: 0 success, 8 badf, 28 inval, 52 nosys…
  const ERRNO = ["success", "2big", "acces", "addrinuse", "addrnotavail", "afnosupport", "again", "already", "badf", "badmsg", "busy", "canceled", "child", "connaborted", "connrefused", "connreset", "deadlk", "destaddrreq", "dom", "dquot", "exist", "fault", "fbig", "hostunreach", "idrm", "ilseq", "inprogress", "intr", "inval", "io", "isconn", "isdir", "loop", "mfile", "mlink", "msgsize", "multihop", "nametoolong", "netdown", "netreset", "netunreach", "nfile", "nobufs", "nodev", "noent", "noexec", "nolck", "nolink", "nomem", "nomsg", "noprotoopt", "nospc", "nosys", "notconn", "notdir", "notempty", "notrecoverable", "notsock", "notsup", "notty", "nxio", "overflow", "ownerdead", "perm", "pipe", "proto", "protonosupport", "prototype", "range", "rofs", "spipe", "srch", "stale", "timedout", "txtbsy", "xdev", "notcapable"];

  // Bản WASI nhỏ cho trang demo (và để so chéo trong bài thử): chỉ làm phần không cần hệ tệp.
  // fd_write ra fd 1, 2; fd_read từ fd 0; args, environ; clock_time_get, clock_res_get; random_get;
  // sched_yield; proc_exit. Mọi hàm khác trả 52 (nosys), fd không có trả 8 (badf).
  // opts: { memory: () => WebAssembly.Memory, args: [], env: {}, stdin: Uint8Array, write(fd, bytes), now(), random(u8) }
  class WasiExit extends Error { constructor(code) { super("proc_exit(" + code + ")"); this.code = code; } }
  function mini(opts) {
    const enc = new TextEncoder();
    const mem = () => new DataView(opts.memory().buffer), u8 = () => new Uint8Array(opts.memory().buffer);
    const strs = list => list.map(x => enc.encode(x + "\0"));
    const args = strs(opts.args || []), env = strs(Object.entries(opts.env || {}).map(([k, v]) => k + "=" + v));
    const sizes = list => (pc, pb) => { mem().setUint32(pc, list.length, true); mem().setUint32(pb, list.reduce((n, b) => n + b.length, 0), true); return 0; };
    const fill = list => (pp, pb) => { for (const b of list) { mem().setUint32(pp, pb, true); u8().set(b, pb); pp += 4; pb += b.length; } return 0; };
    let stdinPos = 0;
    const imp = {};
    for (const name of Object.keys(FUNCS)) imp[name] = () => 52;
    Object.assign(imp, {
      args_sizes_get: sizes(args), args_get: fill(args), environ_sizes_get: sizes(env), environ_get: fill(env),
      fd_write(fd, iovs, n, pout) {
        if (fd !== 1 && fd !== 2) return 8;
        let total = 0;
        for (let i = 0; i < n; i++) {
          const p = mem().getUint32(iovs + 8 * i, true), len = mem().getUint32(iovs + 8 * i + 4, true);
          opts.write(fd, u8().slice(p, p + len)); total += len;
        }
        mem().setUint32(pout, total, true); return 0;
      },
      fd_read(fd, iovs, n, pout) {
        if (fd !== 0) return 8;
        const src = opts.stdin || new Uint8Array(0); let total = 0;
        for (let i = 0; i < n && stdinPos < src.length; i++) {
          const p = mem().getUint32(iovs + 8 * i, true), len = mem().getUint32(iovs + 8 * i + 4, true);
          const part = src.subarray(stdinPos, stdinPos + len); u8().set(part, p); stdinPos += part.length; total += part.length;
        }
        mem().setUint32(pout, total, true); return 0;
      },
      clock_res_get(id, pout) { if (id > 3) return 28; mem().setBigUint64(pout, 1000n, true); return 0; },
      clock_time_get(id, _prec, pout) { if (id > 3) return 28; mem().setBigUint64(pout, BigInt(Math.round((opts.now ? opts.now() : Date.now()) * 1e6)), true); return 0; },
      random_get(p, len) { const b = new Uint8Array(len); (opts.random || (x => crypto.getRandomValues(x)))(b); u8().set(b, p); return 0; },
      sched_yield() { return 0; },
      proc_exit(code) { throw new WasiExit(code >>> 0); },
    });
    return imp;
  }

  const api = { MODULE, FUNCS, ERRNO, mini, WasiExit };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.AtxWasi = api;
})(typeof self !== "undefined" ? self : this);
