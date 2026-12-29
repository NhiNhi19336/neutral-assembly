// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Bài thử soi-app/: đọc đúng trên mẫu tự dựng, chữ ký, bản cố ý sai phải bị bắt, tệp hỏng và tệp phá không làm treo.
// Tests for soi-app/: self-built samples, signatures, planted faults, broken and hostile files. The inspected file is never run.
"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("fs"), os = require("os"), path = require("path"), zlib = require("zlib"), cp = require("child_process");
const ROOT = path.join(__dirname, ".."), SOI = path.join(ROOT, "soi-app"), read = f => fs.readFileSync(path.join(ROOT, f), "utf8"), TEP = ["soi-app.js", "doc-zip.js", "doc-xml.js", "doc-dex.js", "doc-pe.js", "chu-ky.js"];
const that = { ...require("../soi-app/soi-app.js"), ...require("../soi-app/doc-xml.js") }, M = require("../soi-app/mau.js"), { noi, u2, u4 } = M;
const K = M.khoa(), K2 = M.khoa("Nguoi Khac"), MOI = M.appMau(true), CU = M.appMau(false), ky = (m, k = K) => M.kyV2(M.zip(m), k);
const doi = (b, tu, den) => { const r = Buffer.from(b), i = r.indexOf(tu); assert.ok(i >= 0); Buffer.from(den).copy(r, i); return r; };
const ngau = n => { const b = Buffer.alloc(n); let h = 1; for (let i = 0; i < n; i++) b[i] = (h = Math.imul(h, 1103515245) + 12345 >>> 0) >>> 16; return b; };
const WASM = noi([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0, 1, 4, 1, 0x60, 0, 0, 3, 2, 1, 0, 0x0a, 4, 1, 2, 0, 0x0b]);
const them = (...x) => ky([...CU.muc, ...x]), mfKhac = (sua, ...x) => { const c = structuredClone(CU.mf); sua(c); return ky([["AndroidManifest.xml", M.axml(c)], ...CU.muc.slice(1), ...x]); }, ung = c => c.find(x => Array.isArray(x) && x[0] === "application");
const TIEM = { "KERNEL32.dll": ["OpenProcess", "WriteProcessMemory", "VirtualAllocEx", "CreateRemoteThread", 5], "USER32.dll": ["SetWindowsHookExW"], "urlmon.dll": ["URLDownloadToFileA"], "SHELL32.dll": ["ShellExecuteW"] };

// Kiểm lõi, dùng lại cho bản đúng và bản hỏng. / Core checks, reused on the real and the broken versions.
function kiem({ soiApp, baoCao, soSanh, baoSoSanh, docXml }) {
  const s = b => soiApp(b), ma = b => Object.keys(s(b).soDau).sort().join(), cho = (b, m) => s(b).dau.filter(x => x.ma === m).map(x => x.cho);
  const m = s(ky(MOI.muc)), c = s(ky(CU.muc));
  assert.deepEqual(c.hong, []); assert.equal(ma(ky(CU.muc)), ""); assert.deepEqual(c.nhom["quyền"], ["INTERNET"]); assert.deepEqual([c.ky[0].kieu, c.ky[0].dung], ["v2", true]); assert.match(c.thongTin[0][1], /vn\.mau\.giavo, bản 1\.0 \(1\)/);
  assert.equal(ma(ky(MOI.muc)), "bi-mat,chay-lenh,go-loi,http-tran,mo-ngoai,quyen-nang,ssl-bo,tep-an"); assert.deepEqual(m.nhom["thành phần mở ra ngoài"], ["receiver mau.MoNgoai"]); assert.deepEqual(m.nhom["máy chủ có tên trong tệp"], ["may-chu.example.com"]);
  const g = m.dau.find(x => x.ma === "chay-lenh"); assert.match(g.cho + g.them, /Lmau\/Chinh;->chay.*Runtime;->exec, byte \d+$/); assert.equal(MOI.muc[1][1].readUInt16LE(+g.them.match(/\d+$/)[0]), 0x1071);
  // Khóa không bao giờ hiện trọn ra. / A secret is never shown whole.
  for (const t of [baoCao(m, "x"), JSON.stringify(m), baoSoSanh(c, m, "a", "b")]) assert.ok(!t.includes(M.KHOA_BIA) && !t.includes(M.KHOA_BIA.slice(4, 20)));
  // XML nhị phân và protobuf ra cùng một cây; AAB đọc được. / Both XML encodings give one tree; AABs are read.
  assert.deepEqual(docXml(M.axml(MOI.mf)), docXml(M.proto(MOI.mf))); assert.equal(docXml(M.proto(["a", { n: -100 }])).tt.n, -100);
  const aab = s(M.zip(M.kyV1([["BundleConfig.pb", Buffer.from("x")], ["base/manifest/AndroidManifest.xml", M.proto(MOI.mf)], ["base/dex/classes.dex", MOI.muc[1][1]]], K)));
  assert.equal(aab.loai, "AAB"); assert.deepEqual(aab.nhom["quyền"], ["INTERNET", "READ_SMS"]); assert.equal(aab.ky[0].dung, true); assert.ok(!aab.soDau["chu-ky-hong"] && !aab.soDau["tep-an"] && aab.soDau["chay-lenh"]);
  // Chữ ký bị phá theo từng cách. / Each way of breaking a signature.
  const tot = ky(CU.muc), v1 = M.kyV1(CU.muc, K), sua = v1.map(([t, d]) => [t, t === "assets/doc.txt" ? Buffer.from("bi sua roi") : d]);
  assert.equal(s(M.zip(v1)).ky[0].dung, true); assert.ok(!s(M.zip(v1)).soDau["chu-ky-hong"]);
  for (const [ten, b] of Object.entries({ "v2 sửa nội dung": doi(tot, "xin chao", "xin chaO"), "v2 sửa mục lục": (() => { const b = Buffer.from(tot); b[b.lastIndexOf("PK\x01\x02") + 38] ^= 1; return b; })(), "v2 khóa khác": M.kyV2(M.zip(CU.muc), { ...K, spki: K2.spki, ky: K2.ky }), "v2 chữ ký giả": M.kyV2(M.zip(CU.muc), { ...K, ky: K2.ky }),
    "v1 sửa tệp": M.zip(sua), "v1 thêm tệp": M.zip([...v1, ["them.txt", Buffer.from("x")]]), "v1 bỏ tệp": M.zip(v1.filter(([t]) => t !== "assets/doc.txt")), "v1 sửa MANIFEST": M.zip(v1.map(([t, d]) => [t, /\.MF$/.test(t) ? noi(d, "\r\n") : d])), "v1 sửa .SF": M.zip(v1.map(([t, d]) => [t, /\.SF$/.test(t) ? noi(d, "\r\n") : d])), "v1 khóa khác": M.zip(M.kyV1(CU.muc, { ...K, ky: K2.ky })) })) assert.ok(s(b).soDau["chu-ky-hong"], ten);
  const exe = M.pe({ nhap: TIEM }), ky1 = M.kyPe(exe, K); assert.equal(s(ky1).ky[0].dung, true); assert.match(s(exe).thongTin.map(String).join(), /không có trong tệp/);
  assert.ok(s(doi(ky1, Buffer.alloc(8, 0x90), "XXXXXXXX")).soDau["chu-ky-hong"]); assert.ok(s(M.kyPe(exe, { ...K, ky: K2.ky })).soDau["chu-ky-hong"]); const trong = Buffer.from(ky1); trong.fill(0, exe.length); assert.ok(s(trong).soDau["chu-ky-hong"]);
  // Windows.
  assert.equal(ma(exe), "nghe-phim,tai-chay,tiem"); assert.ok(s(exe).nhom["hàm nhập"].includes("kernel32.dll!#5")); assert.equal(ma(M.pe({ nhap: { "KERNEL32.dll": ["OpenProcess", "WriteProcessMemory", "VirtualAllocEx"] } })), "");
  assert.equal(ma(M.pe({ phan: [["UPX0", "", 0xE0000080, 9e4], ["UPX1", ngau(8192), 0xE0000040]] })), "ghi-chay,nen-goi,vo-boc"); assert.equal(ma(M.pe({ phan: [[".text", ngau(8192), 0x60000020]] })), "nen-goi"); assert.equal(ma(M.pe({ phan: [[".rsrc", ngau(8192), 0x40000040]] })), "");
  assert.equal(ma(M.pe({ duoi: ngau(70000) })), "duoi-la"); assert.equal(ma(M.pe({ duoi: ngau(60000) })), ""); assert.equal(ma(M.pe({ duoi: Buffer.from("Software\\Microsoft\\Windows\\CurrentVersion\\Run\0", "utf16le") })), "tu-chay"); assert.equal(ma(M.pe({ duoi: "vssadmin delete shadows /all" })), "tat-bao-ve");
  // .wasm nằm trong app hay trong exe đều tới tay soi-tep. / A .wasm inside is handed to soi-tep.
  for (const b of [them(["assets/a.wasm", WASM]), them(["assets/a.js", noi("var x=", WASM, "hết")]), M.pe({ duoi: noi("abc", WASM, [1, 1, 0], "het") })]) { const w = s(b).wasm; assert.deepEqual(w.map(x => [x.ham, x.hong, x.co]), [[1, 0, WASM.length]]); }
  // Khóa: đúng dạng thì báo, gần giống thì không. / Secrets: right shape fires, near misses do not.
  const jwt = r => ["eyJhbGciOiJIUzI1NiJ9", Buffer.from(JSON.stringify({ role: r, iss: "supabase" })).toString("base64url"), "a".repeat(43)].join("."), chu = t => them(["assets/cfg.json", Buffer.from(t)]);
  for (const t of ["AKIA" + "ABCDEFGHIJKLMNOP", "sk_live_" + "a1".repeat(12), "GOCSPX-" + "a".repeat(28), "123456789:AA" + "b".repeat(33), jwt("service_role"), "-----BEGIN " + "PRIVATE KEY-----\n" + "QUJD".repeat(12)]) assert.ok(s(chu(t)).soDau["bi-mat"], t.slice(0, 8));
  for (const t of ["AKIA" + "abcdefghijklmnop", "xAKIA" + "ABCDEFGHIJKLMNOP", "sk_test_" + "a1".repeat(12), jwt("anon"), "-----BEGIN " + "PRIVATE KEY-----", "-----BEGIN PUBLIC KEY-----\n" + "QUJD".repeat(12)]) assert.ok(!s(chu(t)).soDau["bi-mat"], t.slice(0, 30));
  const gg = s(chu("AIza" + "c".repeat(35))); assert.equal(gg.khoaGoogle.length, 1); assert.ok(!gg.soDau["bi-mat"] && !baoCao(gg, "x").includes("c".repeat(35)));
  // Bản khai. Tên thuộc tính ghi bậy vẫn nhận được theo số hiệu. / Manifest rules; a scrambled attribute name is still recognised by id.
  assert.equal(ma(ky([["AndroidManifest.xml", doi(M.axml(MOI.mf), Buffer.from("debuggable", "utf16le"), Buffer.from("xxxxxxxxxx", "utf16le"))], ...CU.muc.slice(1)])), "go-loi,http-tran,mo-ngoai,quyen-nang");
  assert.equal(ma(mfKhac(c => { ung(c)[1].usesCleartextTraffic = undefined; delete ung(c)[1].usesCleartextTraffic; })), ""); assert.deepEqual(cho(mfKhac(c => { delete ung(c)[1].usesCleartextTraffic; c.find(x => x[0] === "uses-sdk")[1].targetSdkVersion = 27; }), "http-tran"), ["AndroidManifest.xml"]);
  assert.deepEqual(cho(mfKhac(c => { ung(c).push(["service", { name: "mau.An" }, ["intent-filter", {}]], ["service", { name: "mau.Kin" }]); }), "mo-ngoai"), ["service mau.An"]);
  assert.deepEqual(cho(mfKhac(c => { ung(c).push(["service", { name: "mau.Tro", exported: true, permission: "android.permission.BIND_ACCESSIBILITY_SERVICE" }]); }), "quyen-nang"), ["BIND_ACCESSIBILITY_SERVICE"]);
  const net = x => mfKhac(c => { ung(c)[1].networkSecurityConfig = "@1"; }, ["res/xml/n.xml", M.axml(["network-security-config", {}, x])]);
  assert.equal(ma(net(["base-config", { cleartextTrafficPermitted: true }, ["trust-anchors", {}, ["certificates", { src: "user" }]]])), "http-tran,tin-ca"); assert.equal(ma(net(["base-config", { cleartextTrafficPermitted: false }, ["trust-anchors", {}, ["certificates", { src: "system" }]]])), ""); assert.equal(ma(net(["debug-overrides", {}, ["trust-anchors", {}, ["certificates", { src: "user" }]]])), "");
  // Mã DEX: hàm kiểm có làm gì đó thì không báo. / A check that does something does not fire.
  const dx = (...ham) => them(["classes2.dex", M.dex({ lop: ham })]), TM = "Ljavax/net/ssl/X509TrustManager;", HV = "Ljavax/net/ssl/HostnameVerifier;";
  assert.equal(ma(dx({ ten: "La;", giao: [TM], ham: [{ ten: "checkServerTrusted", ma: [0x0000, 0x0e] }] })), ""); assert.equal(ma(dx({ ten: "La;", ham: [{ ten: "checkServerTrusted", ma: [0x0e] }] })), "");
  assert.equal(ma(dx({ ten: "La;", giao: [HV], ham: [{ ten: "verify", ma: [0x1012, 0x000f] }] })), "ssl-bo"); assert.equal(ma(dx({ ten: "La;", giao: [HV], ham: [{ ten: "verify", ma: [0x0012, 0x000f] }] })), "");
  // Lời gọi thật nằm ở hàm d. Trong hàm b, 0x1071 chỉ là số và dữ liệu, không phải lệnh. / Only d really calls; in b the same bytes are data.
  assert.deepEqual(cho(dx({ ten: "La;", ham: [{ ten: "b", ma: [0x0018, 1, 2, 3, 0x1071, 0x0003, 0, 0, 0x0026, 4, 0, 0x0e, 0x0300, 1, 7, 0, 0x1071, 3, 0, 0] }, { ten: "c", ma: [0x0e] }, { ten: "d", goi: [["Ljava/lang/Runtime;", "exec"]] }] }), "chay-lenh"), ["classes2.dex: La;->d"]);
  assert.equal(ma(dx({ ten: "La;", ham: [{ ten: "b", goi: [["Ldalvik/system/DexClassLoader;", "<init>"], ["La;", "addJavascriptInterface"], ["Landroid/telephony/SmsManager;", "sendTextMessage"], ["La;", "performGlobalAction"], ["La;", "exec"]] }] })), "dieu-khien,gui-sms,nap-ma,web-cau");
  // Zip lạ, tệp mờ, vỏ bọc. / Odd zips, near-random blobs, packers.
  const la = b => s(b).dau.filter(x => x.ma === "zip-la").map(x => x.them.split(",")[0]);
  assert.deepEqual(la(M.zip([...CU.muc, ["../../x", "a"]])), ["tên muốn thoát ra ngoài thư mục"]); assert.deepEqual(la(M.zip([...CU.muc, ["a", "1"], ["a", "2"]])), ["hai mục trùng tên"]); assert.deepEqual(la(M.zip([...CU.muc, ["a", "1", { tenDau: "b" }]])), ["tên ở phần đầu khác tên trong mục lục"]);
  assert.equal(ma(them(["assets/x.bin", ngau(70000)])), "khoi-mo"); assert.equal(ma(them(["assets/x.png", noi([0x89], "PNG", ngau(70000))])), ""); assert.equal(ma(them(["lib/arm64-v8a/libjiagu.so", noi([0x7f], "ELF")])), "vo-boc"); assert.equal(ma(them(["assets/x", noi([0x7f], "ELF")])), "tep-an");
  // Kiểu mã độc ngân hàng: từng thứ riêng lẻ thì không, đủ bộ mới báo. / Banking-trojan pattern: only the full set fires.
  const tro = ["service", { name: "mau.Tro", exported: true, permission: "android.permission.BIND_ACCESSIBILITY_SERVICE" }], xin = (tn, ...q) => mfKhac(c => { c.splice(2, 0, ...q.map(x => ["uses-permission", { name: "android.permission." + x }])); if (tn) ung(c).push(tro); });
  const chiem = b => cho(b, "chiem-may").length; assert.deepEqual([xin(1, "SYSTEM_ALERT_WINDOW", "RECEIVE_SMS"), xin(1, "REQUEST_INSTALL_PACKAGES", "FOREGROUND_SERVICE_MEDIA_PROJECTION"), xin(1, "SYSTEM_ALERT_WINDOW"), xin(1, "READ_SMS", "RECEIVE_SMS"), xin(0, "SYSTEM_ALERT_WINDOW", "RECEIVE_SMS", "REQUEST_INSTALL_PACKAGES")].map(chiem), [1, 1, 0, 0, 0]);
  assert.equal(ma(dx({ ten: "La;", ham: [{ ten: "b", goi: [["Landroid/media/projection/MediaProjectionManager;", "createScreenCaptureIntent"], ["Landroid/nfc/tech/IsoDep;", "transceive"]] }] })), "quay-man,the-nfc"); assert.equal(ma(dx({ ten: "La;", ham: [{ ten: "b", goi: [["La;", "transceive"]] }] })), "");
  const bank = (...v) => ma(them(["classes2.dex", M.dex({ lop: [], chu: v })])); assert.equal(bank("com.VCB", "com.mbmobile", "com.vnpay.bidv"), "ten-bank"); assert.equal(bank("com.VCB", "com.mbmobile", "com.vnpay.bidvx", "acom.vnpay.bidv"), "");
  const the = loai => ma(them(["res/xml/h.xml", M.axml(["host-apdu-service", {}, ["aid-group", { category: loai }]])])); assert.deepEqual([the("payment"), the("other")], ["the-nfc", ""]);
  // Mẹo làm công cụ soi bỏ cuộc: khai kiểu nén bịa. Vẫn phải đọc ra quyền. / A made-up compression method must not stop the manifest from being read.
  for (const nenThat of [false, true]) {
    const d = CU.muc[0][1], b = M.zip([["AndroidManifest.xml", nenThat ? zlib.deflateRawSync(d) : d, { kieu: 12, co: d.length }], ...CU.muc.slice(1)]), g = s(b);
    assert.deepEqual(g.nhom["quyền"], ["INTERNET"]); assert.deepEqual(g.hong, []); assert.deepEqual(la(b), ["kiểu nén lạ"]);
  }
  assert.deepEqual(la(M.zip([...CU.muc, ["a".repeat(300), "1"]])), ["tên dài hơn 255 byte"]); const mh = M.zip(CU.muc); mh.writeUInt16LE(1, mh.readUInt32LE(mh.length - 6) + 8); assert.deepEqual(la(mh), ["mục đánh dấu là mã hóa"]);
  // So hai bản. / Comparing versions.
  const d = soSanh(c, m); assert.deepEqual(d["quyền"], { them: ["READ_SMS"], bot: [] }); assert.deepEqual(d["tệp"].them, ["assets/them.bin"]); assert.deepEqual(d["tệp đổi nội dung"].doi, ["AndroidManifest.xml", "classes.dex"]);
  assert.match(baoSoSanh(c, m, "a", "b"), /Cùng chứng chỉ ký/); assert.match(baoSoSanh(c, s(ky(MOI.muc, K2)), "a", "b"), /KHÁC CHỨNG CHỈ KÝ/); assert.match(baoSoSanh(c, c, "a", "b"), /giống hệt/);
  // Chữ trong tệp không điều khiển được màn hình. / Text from the file cannot drive the terminal.
  assert.doesNotMatch(baoCao(s(mfKhac(c => { c[1].versionName = "\x1b[2J\u202e"; })), "\x1b[31m"), /[\x00-\x09\x0b-\x1f\u202e]/);
}

test("đọc đúng trên mẫu tự dựng / right answers on self-built samples", () => kiem(that));

test("bản cố ý sai đều bị bắt / planted faults are all caught", t => {
  const LOI = [["soi-app.js", 'coQ("BIND_ACCESSIBILITY_SERVICE") &&', ""], ["soi-app.js", "Object.keys(co).length >= 2", "Object.keys(co).length >= 1"], ["soi-app.js", "r.bank.size >= 3", "r.bank.size >= 2"], ["soi-app.js", 'x.tt.category === "payment"', "true"], ["soi-app.js", '"Landroid/nfc/tech/IsoDep;"', "null"],
    ["soi-app.js", '")(?![A-Za-z0-9_.])"', '")"'], ["doc-zip.js", "{ ...m, kieu: 8 }", "{ ...m, kieu: 0 }"], ["doc-zip.js", "{ ...m, kieu: 0 }", "{ ...m, kieu: 8 }"], ["doc-zip.js", "dai > 255", "dai > 65535"], ["doc-zip.js", "| co.co_", ""],
    ["doc-zip.js", "thay.has(ten)", "false"], ["doc-zip.js", "lh + 30 + d2) !== ten", "lh + 30 + d2) === 0"], ["doc-zip.js", "\\.\\.([/\\\\]|$)", "zz"], ["doc-xml.js", "SO_HIEU[soHieu[it]] || ", ""], ["doc-xml.js", "BigInt.asIntN(64, r)", "r"], ["doc-xml.js", "kieu === 0x12 ? v !== 0", "kieu === 0x12 ? v === 1"],
    ["doc-dex.js", '[5, "18"]', '[4, "18"]'], ["doc-dex.js", "cao >= 1 && cao <= 3", "false"], ["doc-dex.js", "h += leb(); leb();", "h = leb(); leb();"], ["doc-dex.js", "at: p, trong", "at: p - tu, trong"], ["doc-pe.js", "chu(t + 2)", "chu(t + 1)"], ["doc-pe.js", "Math.max(0, het - cuoi)", "0"], ["doc-pe.js", 'ham.push("#"', 'ham.push("?"'],
    ["chu-ky.js", "x.dung = okKy && okBam && okCc", "x.dung = okKy && okCc"], ["chu-ky.js", "x.dung = okKy && okBam && okCc", "x.dung = okBam && okCc"], ["chu-ky.js", "x.dung = okKy && okBam && okCc", "x.dung = okKy && okBam"], ["chu-ky.js", "[b.subarray(0, tu), b.subarray(z.cd, z.e), cuoi]", "[b.subarray(0, tu)]"], ["chu-ky.js", "cuoi.writeUInt32LE(tu, 16)", "0"],
    ["chu-ky.js", "if (!that.equals(", "if (false && that.equals("], ["chu-ky.js", "x.dung && !(h &&", "false && !(h &&"], ["chu-ky.js", "khop = !!g &&", "khop = true || !!g &&"], ["chu-ky.js", "crypto.verify(h, duLieu, c.khoa, b.subarray(ky.tu, ky.den))", "true"], ["chu-ky.js", "if (!b.readUInt32LE(off))", "if (false)"],
    ["soi-app.js", "k.dung && lech.length", "false"], ["soi-app.js", "&& khongPhu.length)", "&& false)"], ["soi-app.js", "if (mat.length)", "if (false)"], ["soi-app.js", "s.slice(0, 4)}…", "s}…"], ["soi-app.js", 'v === "service_role"', "true"], ["soi-app.js", "(?<![A-Za-z0-9])AKIA", "AKIA"], ["soi-app.js", "!quyenCan && !chinh", "!chinh"], ["soi-app.js", "!quyenCan && !chinh", "!quyenCan"],
    ["soi-app.js", ": loc.length > 0", ": false"], ["soi-app.js", "dich < 28", "dich < 27"], ["soi-app.js", "h.n === 2 && (h.day[0] & 0xF0FF) === 0x1012", "h.n === 2"], ["soi-app.js", "rong && h.giao.concat", "h.giao.concat"], ["soi-app.js", 'y.tt.src === "user"', "true"], ["soi-app.js", 'Buffer.from(t, "utf16le")', 'Buffer.from(t, "utf8")'],
    ["soi-app.js", "entropyTep: 7.95", "entropyTep: 8"], ["soi-app.js", "entropyMa: 7.2", "entropyMa: 8"], ["soi-app.js", "x.chay && x.co >=", "x.co >="], ["soi-app.js", "duoi: 65536", "duoi: 50000"], ["soi-app.js", 'mot("CreateRemoteThread", "QueueUserAPC", "SetThreadContext", "NtUnmapViewOfSection"))', "true)"], ["soi-app.js", "[s, s2]", "[s]"], ["soi-app.js", "tt <= cu", "false"], ["soi-app.js", 'cx.some(c => cy.includes(c))', "true"], ["soi-app.js", "x.tep.get(t) !== h", "false"]];
  const goc = fs.mkdtempSync(path.join(os.tmpdir(), "soi-app-loi-")), lot = [];
  try {
    for (const d of ["soi-tep", "src"]) fs.symlinkSync(path.join(ROOT, d), path.join(goc, d), "junction");
    const nap = (i, f, tu, den) => { const d = path.join(goc, "l" + i); fs.mkdirSync(d); for (const x of TEP) { let m = fs.readFileSync(path.join(SOI, x), "utf8"); if (x === f) { assert.ok(m.includes(tu), `không còn đoạn để làm sai / nothing to break: ${tu}`); m = m.replace(tu, () => den); } fs.writeFileSync(path.join(d, x), m); } return { ...require(path.join(d, "soi-app.js")), ...require(path.join(d, "doc-xml.js")) }; };
    kiem(nap("dung"));                                     // bản chép nguyên phải qua / an untouched copy must pass
    LOI.forEach(([f, tu, den], i) => { const m = nap(i, f, tu, den); try { kiem(m); lot.push(`${f}: ${tu}`); } catch (e) { if (e instanceof SyntaxError) throw e; } });
  } finally { fs.rmSync(goc, { recursive: true, force: true }); }
  assert.deepEqual(lot, [], "lỗi cố ý lọt qua / faults not caught"); t.diagnostic(`${LOI.length} lỗi / faults`);
});

test("tệp hỏng: chỉ báo lỗi thường, không treo / broken files: ordinary errors only, no hang", t => {
  let n = 0, h = 7, mo = 0; const nn = k => (h = Math.imul(h ^ h >>> 15, 0x2C1B3C6D) + 0x9E3779B9 | 0, (h >>> 8) % k);
  const thu = (b, ten) => { const s = process.hrtime.bigint(); try { that.baoCao(that.soiApp(b), "x"); mo++; } catch (e) { assert.ok(e.constructor === Error || e instanceof RangeError, `${ten}: ${e.stack}`); } const ms = Number(process.hrtime.bigint() - s) / 1e6; assert.ok(ms < 3000, `${ten}: ${ms} ms`); n++; };
  const kho = [M.kyV2(M.zip(MOI.muc.map(([a, d]) => [a, d, { kieu: 0 }])), K), M.zip(M.kyV1(MOI.muc, K).map(([a, d]) => [a, d, { kieu: 0 }])), M.kyPe(M.pe({ nhap: TIEM }), K)];      // không nén, để byte hỏng tới được bộ đọc bên trong / stored, so damage reaches the inner parsers
  for (const [i, b] of kho.entries()) {
    for (let k = 0; k < b.length; k += 1 + (b.length / 700 | 0)) thu(b.subarray(0, k), `mẫu ${i} cắt ở ${k}`);
    for (let k = 0; k < 2500; k++) { const c = Buffer.from(b); for (let j = 1 + nn(4); j--;) { const p = nn(c.length); if (nn(3)) c[p] = [0, 0xFF, 0x7F, 0x80, nn(256)][nn(5)]; else if (p + 4 <= c.length) c.writeUInt32LE([0xFFFFFFFF, 0x7FFFFFFF, c.length, 0xFFFF][nn(4)], p); } thu(c, `mẫu ${i} đổi ${k}`); }
  }
  for (const b of [Buffer.alloc(0), Buffer.from("MZ"), Buffer.from("PK\x05\x06"), Buffer.alloc(1 << 20), noi("MZ", Buffer.alloc(100, 0xFF))]) thu(b, "rác");
  assert.ok(mo > 1000, `chỉ ${mo} tệp vào được tới trong`); t.diagnostic(`${n} tệp hỏng, ${mo} tệp vẫn đọc được một phần / broken files`);
});

// Tệp cố ý phá, chạy trong tiến trình riêng để đo cả bộ nhớ. / Hostile files, each in its own process so memory is measured too.
const MB = 1 << 20, PHA = {
  "bom: 200 mục chồng lên một khối 150 MB": () => { const o = {}, d = Buffer.alloc(150 * MB), nen = zlib.deflateRawSync(d).length, m = [...CU.muc, ["b", d, o]]; M.zip(m); return M.zip([...m, ...Array.from({ length: 200 }, (_, i) => ["c" + i, "", { lap: o.p, co: d.length, nen, kieu: 8 }])]); },
  "bom: khai nhỏ, bung lớn": () => M.zip([...CU.muc, ["b", Buffer.alloc(100 * MB), { co: 10 }]]),
  "khai 4 GB": () => M.zip([...CU.muc, ["b", Buffer.alloc(99), { co: 0xFFFFFFFE }]]),
  "XML 65 535 thuộc tính mỗi phần tử": () => { const x = Buffer.from(M.axml(["manifest", {}, ...Array.from({ length: 40000 }, () => ["a", {}])])); for (let p = x.indexOf(noi(u2(0x102), u2(16))); p >= 0; p = x.indexOf(noi(u2(0x102), u2(16)), p + 1)) x.writeUInt16LE(65535, p + 28); return M.zip([["AndroidManifest.xml", x]]); },
  "XML lồng 100 000 tầng": () => { let x = [], t = Buffer.from(M.axml(["manifest", {}])); const i = t.indexOf(noi(u2(0x102), u2(16))), mo = t.subarray(i, i + 36), r = noi(t.subarray(0, i), Array(100000).fill(mo)); r.writeUInt32LE(r.length, 4); return M.zip([["AndroidManifest.xml", r]]); },
  "DEX: 1 triệu chữ trỏ một chỗ dài": () => { const d = noi(M.dex({ lop: [] }), Buffer.alloc(4 * MB)), p = d.length; const r = noi(d, [0x80, 0x80, 4], Buffer.alloc(8 * MB, 0x61), [0]); r.fill(u4(p), 112, 112 + 4 * MB); r.writeUInt32LE(MB, 56); r.writeUInt32LE(112, 60); return M.zip([["AndroidManifest.xml", CU.muc[0][1]], ["classes.dex", r]]); },
  "PE: 1 000 phần cùng trỏ 60 MB": () => { const b = M.pe({ phan: Array.from({ length: 15 }, () => [".t", "", 0x60000020]), duoi: Buffer.alloc(60 * MB, 0x90) }), o = b.readUInt32LE(60); b.writeUInt16LE(65535, o + 6); for (let i = 0; i < 65535; i++) { const p = o + 24 + 240 + i * 40; b.writeUInt32LE(60 * MB, p + 16); b.writeUInt32LE(0, p + 20); b.writeUInt32LE(0x60000020, p + 36); } return b; },
  "PE: bảng nhập vòng": () => { const b = M.pe({ nhap: { "a.dll": Array(5000).fill("x".repeat(400)) }, duoi: Buffer.alloc(MB) }); return b; },
  "chữ gần giống token, 60 MB": () => M.zip([...CU.muc, ["a.txt", Buffer.alloc(60 * MB, "eyJeyJeyJ")], ["b.txt", Buffer.alloc(60 * MB, "http://a.a.a.a.")], ["c.txt", Buffer.alloc(60 * MB, "-----BEGIN " + "PRIVATE KEY-----   ")]]),
  "40 MB phần .wasm rỗng": () => M.zip([...CU.muc, ["a.wasm", noi([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0], Buffer.alloc(40 * MB))]]),
};
if (process.argv[2] === "--pha") { const b = PHA[process.argv[3]](), s = Date.now(); let r; try { r = that.soiApp(b); that.baoCao(r, "x"); } catch (e) { r = { hong: [e.message], soDau: {} }; } console.log(JSON.stringify({ ms: Date.now() - s, mb: process.resourceUsage().maxRSS >> 10, hong: r.hong.slice(0, 2), so: r.hong.length, dau: r.soDau })); process.exit(0); }
test("tệp cố ý phá: không treo, không ngốn hết bộ nhớ, không ghi ra đĩa / hostile files: no hang, no runaway memory, nothing written", async t => {
  const kq = await Promise.all(Object.keys(PHA).map((k, i) => new Promise(r => setTimeout(() => cp.execFile(process.execPath, [__filename, "--pha", k], { timeout: 120000, env: { ...process.env, NODE_TEST_CONTEXT: "" } }, (e, o) => r([k, e, o])), i * 300))));
  for (const [k, e, o] of kq) { assert.ok(!e, `${k}: ${e}`); const x = JSON.parse(o.trim().split("\n").pop()); assert.ok(x.ms < 60000 && x.mb < 3000, `${k}: ${o}`); if (!/^(PE: bảng nhập|chữ gần|40 MB)/.test(k)) assert.ok(x.so, `${k}: phải báo có chỗ không đọc được / must be reported`); t.diagnostic(`${k}: ${x.ms} ms, ${x.mb} MB ${x.hong[0] || ""}`); }
});

test("không chạy tệp, không ra mạng, không ghi gì / never runs the file, no network, writes nothing", () => {
  for (const f of TEP) assert.doesNotMatch(read("soi-app/" + f), /WebAssembly\.\w|\beval\s*\(|new Function|child_process|require\("(node:)?(https?|net|dns|vm|tls|dgram|worker_threads)"\)|writeFile|createWriteStream|mkdir|appendFile|openSync/, f);
  assert.throws(() => that.nap(os.tmpdir()), /tệp thường/); if (fs.existsSync("/dev/zero")) assert.throws(() => that.nap("/dev/zero"), /tệp thường/);
});

test("tỉ lệ trong ti-le.json và README khớp danh sách đo / rates match the measured list", () => {
  const D = require("../soi-app/do.js"), kq = D.tomTat(D.docKho(path.join(SOI, "kho-lanh.tsv"))), rm = read("soi-app/README.md"); assert.deepEqual(JSON.parse(read("soi-app/ti-le.json")), kq);
  for (const k in kq) for (const m in kq[k]) assert.ok(rm.includes(`| \`${m}\` | ${kq[k][m].hieuChinh.join("/")} | ${kq[k][m].giuRieng.join("/")} |`), m); for (const m in that.DAU) assert.ok(rm.includes(`\`${m}\``), m);
});
