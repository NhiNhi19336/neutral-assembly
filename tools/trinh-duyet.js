// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Lái một trình duyệt thật đã cài sẵn trên máy, theo chuẩn W3C WebDriver, chỉ dùng Node: không thư viện, không tải gì. Trang lấy từ máy chủ
// nhỏ ở 127.0.0.1, chỉ đọc đúng các tệp được đưa vào.
// Drives a real, already installed browser through W3C WebDriver using only Node: no library, no download. Pages come from a small
// server on 127.0.0.1 that serves only the files it is given.
//   const td = await mo("chrome" | "edge" | "firefox" | "safari", { "/trang.html": "<đường dẫn / path>" })
//   await td.toi("/trang.html"); await td.bam("#nut"); await td.chay("return document.title")
//   await td.gui(hamTrongTrang, doi, Uint32Array)  -> { kq, ra: Uint32Array }    chép dữ liệu lớn qua HTTP / large data goes over HTTP
//   await td.dong()
"use strict";
const cp = require("child_process"), fs = require("fs"), http = require("http"), path = require("path");
const EXE = process.platform === "win32" ? ".exe" : "", GOC = process.getuid && process.getuid() === 0 ? ["--no-sandbox"] : [];
const chromium = khoa => () => ({ [khoa]: { args: ["--headless=new", ...GOC, ...(process.env.ATX_CO_TRINH_DUYET || "").split(" ").filter(Boolean)], ...(process.env.ATX_TEP_TRINH_DUYET ? { binary: process.env.ATX_TEP_TRINH_DUYET } : {}) } });
const LOAI = {                                          // [trình lái, biến chứa thư mục của nó trên máy GitHub, tên trong WebDriver, tùy chọn]
  chrome: ["chromedriver", "CHROMEWEBDRIVER", "chrome", chromium("goog:chromeOptions")],
  edge: ["msedgedriver", "EDGEWEBDRIVER", "MicrosoftEdge", chromium("ms:edgeOptions")],
  firefox: ["geckodriver", "GECKOWEBDRIVER", "firefox", () => ({ "moz:firefoxOptions": { args: ["-headless"] } })],
  safari: ["safaridriver", "", "safari", () => ({})],
};
const doi = ms => new Promise(r => setTimeout(r, ms));

async function mo(ten, tep) {
  const [lai, bien, browserName, tuyChon] = LOAI[ten] || (() => { throw new Error("trình duyệt lạ / unknown browser: " + ten); })();
  let vao = Buffer.alloc(0), ra = null;
  const may = http.createServer((q, r) => {
    if (q.url === "/vao") return r.end(vao);
    if (q.url === "/ra" && q.method === "POST") { const m = []; q.on("data", d => m.push(d)).on("end", () => { ra = Buffer.concat(m); r.end(); }); return; }
    if (!Object.hasOwn(tep, q.url)) { r.statusCode = 404; return r.end(); }
    r.setHeader("content-type", "text/html; charset=utf-8"); r.end(fs.readFileSync(tep[q.url]));
  });
  await new Promise(x => may.listen(0, "127.0.0.1", x));
  const cong = await new Promise(x => { const s = http.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => x(p)); }); });
  const con = cp.spawn(process.env[bien] ? path.join(process.env[bien], lai + EXE) : lai, ten === "safari" ? ["-p", String(cong)] : ["--port=" + cong], { stdio: "ignore" });
  let hong = null, goc = `http://127.0.0.1:${cong}`; con.on("error", e => { hong = e; });
  async function goi(method, url, body) {
    const r = await fetch(goc + url, { method, headers: { "content-type": "application/json" }, body: body && JSON.stringify(body) }), j = await r.json();
    if (!r.ok) throw new Error(`${lai}: ${j.value.error}: ${j.value.message}`.split("\n")[0]);
    return j.value;
  }
  const dong = async () => { try { await goi("DELETE", ""); } catch { /* đã đóng / already gone */ } con.kill(); may.closeAllConnections(); may.close(); };
  try {
    for (let i = 0; ; i++) { if (hong) throw hong; try { await goi("GET", "/status"); break; } catch (e) { if (hong || i > 100) throw hong || e; await doi(200); } }
    let s;                                              // máy ảo mới bật, Safari có khi mở quá 30 giây: thử tối đa 3 lần / a cold Safari may time out, try 3 times
    for (let lan = 1; !s; lan++) try { s = await goi("POST", "/session", { capabilities: { alwaysMatch: { browserName, ...tuyChon() } } }); } catch (e) { if (lan === 3 || !/session not created/.test(e.message)) throw e; }
    goc += "/session/" + s.sessionId; await goi("POST", "/timeouts", { script: 300000, pageLoad: 60000 });
    const chay = (script, ...args) => goi("POST", "/execute/sync", { script, args });
    return {
      ten: `${s.capabilities.browserName} ${s.capabilities.browserVersion}`, dong, chay,
      toi: url => goi("POST", "/url", { url: `http://127.0.0.1:${may.address().port}${url}` }),
      bam: async css => goi("POST", `/element/${Object.values(await goi("POST", "/element", { using: "css selector", value: css }))[0]}/click`, {}),
      async gui(ham, thamSo, du = new Uint32Array(0)) {
        vao = Buffer.from(du.buffer, du.byteOffset, du.byteLength); ra = null;
        const r = await goi("POST", "/execute/async", { args: [thamSo], script: `const [p, xong] = arguments; (async () => {
          const vao = new Uint32Array(await (await fetch("/vao", { cache: "no-store" })).arrayBuffer()), { ra, ...kq } = await (${ham})(p, vao);
          await fetch("/ra", { method: "POST", body: ra || new Uint32Array(0) }); return { kq };
        })().then(xong, e => xong({ loi: String(e && e.message || e) }));` });
        if (r.loi !== undefined) throw new Error(r.loi);
        return { kq: r.kq, ra: new Uint32Array(ra.buffer.slice(ra.byteOffset, ra.byteOffset + ra.length)) };
      },
    };
  } catch (e) { await dong(); throw e; }
}
module.exports = { mo };
