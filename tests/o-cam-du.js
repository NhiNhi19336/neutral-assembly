// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Bài thử ổ cắm TCP thật, dùng chung cho ARM64 và x86-64 (chương trình ở tests/o-cam.lenh). Bài thử mở một ổ cắm
// nghe trên 127.0.0.1, đưa nó vào chương trình làm fd 0 (như inetd, systemd), đóng bản của mình trước khi vòng sự kiện
// kịp nhận kết nối nào, rồi mở hai kết nối: kết nối thứ nhất gửi "xin chao\n", chờ chương trình đóng chiều gửi rồi gửi
// "bye" và đóng; kết nối thứ hai không gửi gì. Node (node:wasi 22) sập SIGSEGV ở sock_accept, sock_recv, sock_send trên
// ổ cắm đưa vào kiểu này, nên không so với Node được: so với giá trị đúng theo đặc tả WASI và Linux (KY_VONG), với
// những byte bên kia thật sự nhận, và giữa hai bộ dịch.
"use strict";
const net = require("net");
const cp = require("child_process");

// 30 kết quả theo thứ tự các bước trong tests/o-cam.lenh
const KY_VONG = [
  0, 0, 9, 0, 0, 12,          // nhận, đọc 9 byte vào 2 iovec, ro_flags 0, gửi 12 byte
  0,                          // kết nối thứ nhất không có cờ nonblock
  0, 0, 6, 4, 6,              // kết nối thứ hai nhận với cờ nonblock: fdstat ổ cắm luồng (6), cờ 4; đọc khi chưa có gì: again (6)
  0, 6,                       // đặt nonblock cho ổ đang nghe, nhận khi không còn ai: again
  53,                         // đọc trên ổ đang nghe: notconn
  58, 58,                     // đóng chiều đọc, cờ lạ khi nhận: notsup (như uvwasi)
  0, 64,                      // đóng chiều gửi; gửi sau đó: pipe (không có SIGPIPE)
  0, 3, 0, 0,                 // đọc "bye" (3 byte), rồi bên kia đóng: 0 byte
  58,                         // cờ peek: notsup
  0, 8,                       // đóng fd; gửi trên fd đã đóng: badf
  28,                         // gửi 0 iovec: inval
  0x20657962,                 // "bye " (lần đọc sau ghi đè 3 byte đầu iovec 1)
  0x6f616863,                 // "chao" (iovec 2)
  0,                          // đóng chiều gửi của ổ đang nghe: Linux cho qua
];

// chạy lệnh cmd với ổ cắm nghe làm fd 0; trả mã thoát, kết quả (mảng u32 từ stdout), stderr, byte bên kia nhận được
function chayOCam(cmd, args) {
  return new Promise((done, fail) => {
    const srv = net.createServer();
    srv.on("error", fail);
    srv.listen(0, "127.0.0.1", () => {
      const port = srv.address().port, ch = cp.spawn(cmd, args, { stdio: [srv._handle.fd, "pipe", "pipe"] });
      srv.close();                                    // ngay trong lượt này: bên này không bao giờ nhận kết nối
      const out = [], err = [], got = [];
      let c2 = null;
      const hen = setTimeout(() => ch.kill("SIGKILL"), 20000);
      ch.stdout.on("data", d => out.push(d)); ch.stderr.on("data", d => err.push(d));
      const c = net.connect({ port, host: "127.0.0.1", allowHalfOpen: true }, () => {
        c.write("xin chao\n");
        c2 = net.connect({ port, host: "127.0.0.1" }); c2.on("error", () => {});
      });
      c.on("data", d => got.push(d));
      c.on("end", () => { got.push(Buffer.from("|hết|")); c.write("bye"); c.end(); });
      c.on("error", e => got.push(Buffer.from("|lỗi " + e.code + "|")));
      ch.on("close", (code, signal) => {
        clearTimeout(hen); if (c2) c2.destroy(); c.destroy();
        const o = Buffer.concat(out), res = [];
        for (let i = 0; i + 4 <= o.length; i += 4) res.push(o.readUInt32LE(i));
        done({ code, signal, res, stderr: Buffer.concat(err).toString(), got: Buffer.concat(got).toString() });
      });
    });
  });
}

module.exports = { KY_VONG, chayOCam, NHAN: "OK:xin chao\n|hết|" };
