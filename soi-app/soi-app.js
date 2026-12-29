#!/usr/bin/env node
// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Soi một app Android (.apk, .aab) hay tệp Windows (.exe, .dll) trước khi mở. Chỉ đọc byte: không chạy, không sửa, không giải nén ra đĩa.
// Inspects an Android app or a Windows program before you open it. Reads bytes only: never runs, changes or unpacks it to disk.
//
//   node soi-app/soi-app.js app.apk              báo cáo / report
//   node soi-app/soi-app.js app.apk --json       cho máy đọc / machine-readable
//   node soi-app/soi-app.js cu.apk moi.apk       bản mới khác bản cũ chỗ nào / what changed between two versions
//
// Mỗi dấu hiệu là một lý do để xem, không phải kết luận. Mã thoát: 0 đọc trọn, 1 hỏng hoặc có chỗ không đọc được.
// A finding is a reason to look, never a verdict. Exit code: 0 fully read, 1 broken or partly unread.
"use strict";
const fs = require("fs"), path = require("path");
const { docZip, giai, loi, TRAN } = require("./doc-zip.js"), { docXml, tim } = require("./doc-xml.js"), { docDex } = require("./doc-dex.js"), { docPe } = require("./doc-pe.js");
const { kyApk, kyJar, kyPe, bam } = require("./chu-ky.js"), { soi: soiWasm, sach } = require("../soi-tep/soi.js");

// Ngưỡng chọn trên kho hiệu chỉnh, đo trên kho giữ riêng (do.js, README). / Picked on the tuning set, measured on the held-out one.
const NGUONG = { khoiMo: 65536, entropyTep: 7.95, entropyMa: 7.2, maNho: 4096, duoi: 65536 };

// [thấy gì, chưa chứng minh gì] / [what was seen, what it does not prove]
const DAU = {
  "bi-mat": ["trong tệp có chuỗi mang đúng dạng khóa bí mật", "Có thể là khóa mẫu hoặc đã hủy. Nếu là khóa thật của mình thì hủy khóa đó, vì ai có tệp cũng đọc được."],
  "chu-ky-hong": ["chữ ký sai, hoặc nội dung đã bị sửa sau khi ký", "Tải lỗi giữa chừng cũng ra thế này. Tải lại từ nguồn chính rồi soi lần nữa."],
  "zip-la": ["cấu trúc zip bất thường, kiểu làm công cụ đọc nhầm", "Vài công cụ đóng gói viết ẩu cũng sinh ra."],
  "vo-boc": ["mang tên của phần mềm bọc hoặc nén chương trình", "Nhiều hãng bọc app để chống sao chép. Mã thật bên trong thì chưa soi được."],
  "tep-an": ["có mã chạy được nằm ngoài chỗ thường", "Phần cắm thêm, thư viện tải lúc cần cũng để vậy."],
  "khoi-mo": ["có tệp lớn gần như ngẫu nhiên, không rõ loại: đã nén hoặc mã hóa", "Mô hình AI, dữ liệu nén riêng cũng gần ngẫu nhiên."],
  // Android
  "go-loi": ["bản còn bật chế độ gỡ lỗi hoặc ký bằng khóa thử", "Bình thường khi đang phát triển. Bản phát hành thì không nên có."],
  "http-tran": ["cho phép gửi dữ liệu qua HTTP không mã hóa", "Cho phép không có nghĩa là có dùng."],
  "tin-ca": ["tin cả chứng chỉ do người dùng tự cài, nên bị xem lén đường truyền dễ hơn", "Trình duyệt và công cụ gỡ lỗi cần điều này."],
  "mo-ngoai": ["có thành phần cho app khác gọi thẳng mà không đòi quyền", "Nút chia sẻ, đường dẫn mở app, đăng nhập đều cần mở. Cần xem nó có tin dữ liệu gửi vào không."],
  "quyen-nang": ["đòi quyền rất mạnh, mã độc hay xin", "App nhắn tin, trợ năng, quản lý máy cần thật."],
  "nap-ma": ["nạp thêm mã lúc đang chạy", "Thư viện quảng cáo và phần cắm thêm cũng nạp. Mã nạp sau thì không soi được từ tệp này."],
  "chay-lenh": ["chạy lệnh hệ thống", "Thư viện dò máy đã root, báo lỗi cũng gọi."],
  "web-cau": ["cho trang web trong app gọi vào mã của app", "App lai web nào cũng làm. Nguy khi trang tải từ nơi lạ."],
  "ssl-bo": ["bỏ qua kiểm tra chứng chỉ HTTPS", "Thấy hàm rỗng, chưa chắc nó được dùng tới."],
  "gui-sms": ["có mã gửi tin nhắn SMS", "App nhắn tin cần."],
  "dieu-khien": ["có mã bấm, vuốt thay người dùng qua dịch vụ trợ năng", "Công cụ tự động và trợ năng thật cũng dùng."],
  "quay-man": ["có mã quay màn hình", "Họp trực tuyến, điều khiển từ xa cần."],
  "the-nfc": ["đóng giả thẻ thanh toán, hoặc nói chuyện thẳng với thẻ chip, qua NFC", "Ví điện tử, app đọc căn cước gắn chip cũng dùng. Đừng áp thẻ hay gõ PIN vào app cài từ đường dẫn người lạ gửi."],
  "ten-bank": ["có sẵn mã gói của từ ba app ngân hàng, ví trở lên", "Cổng thanh toán, app quét QR cần danh sách này để mở đúng app ngân hàng."],
  "chiem-may": ["đủ bộ để chiếm máy: dịch vụ trợ năng cộng ít nhất hai thứ trong vẽ đè, đọc OTP, cài app, quay màn hình", "App điều khiển từ xa, trợ năng thật cũng đủ bộ. App xưng là ngân hàng hay cơ quan nhà nước mà đòi trợ năng thì đừng bật."],
  // Windows
  "nen-goi": ["phần mã gần như ngẫu nhiên, hoặc trống trên đĩa mà chỉ có khi chạy", "Tệp được nén cho nhỏ cũng vậy. Mã thật thì chưa soi được."],
  "ghi-chay": ["có vùng vừa ghi vừa chạy được", "Trình nén, vài trình dịch cũ cũng tạo ra."],
  "tiem": ["nhập đủ bộ hàm để chèn mã vào chương trình khác", "Trình gỡ lỗi, phần mềm diệt virus cũng cần."],
  "nghe-phim": ["nhập hàm có thể theo dõi phím bấm ở chương trình khác", "Phím tắt, trò chơi, bộ gõ tiếng Việt cũng dùng."],
  "tai-chay": ["nhập hàm tải tệp từ mạng kèm hàm chạy chương trình", "Trình cài đặt và tự cập nhật cũng vậy."],
  "tu-chay": ["có chữ để tự chạy khi mở máy", "Nhiều phần mềm thật tự khởi động."],
  "tat-bao-ve": ["có chữ của lệnh tắt bảo vệ hoặc xóa bản sao lưu", "Công cụ quản trị và phần mềm diệt virus cũng chứa."],
  "duoi-la": ["có dữ liệu lớn gắn sau chương trình", "Trình cài đặt và chương trình đóng gói kèm dữ liệu đều vậy."],
};

// Khóa có dạng riêng, nhận được mà ít nhầm. Không bao giờ in trọn. / Secrets with a distinctive shape. Never printed whole.
const KHOA = [["khóa riêng (PEM)", /-----BEGIN (?:RSA |EC |DSA |OPENSSH |ENCRYPTED )?PRIVATE KEY-----[\s\\nr]*[A-Za-z0-9+/=]{40}/g], ["AWS", /(?<![A-Za-z0-9])AKIA[0-9A-Z]{16}(?![A-Za-z0-9])/g],
  ["GitHub", /(?:gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{82})/g], ["Slack", /xox[baprs]-[0-9]{8,}-[0-9A-Za-z-]{20,}/g], ["Stripe", /[sr]k_live_[0-9A-Za-z]{24,}/g], ["Anthropic", /sk-ant-[a-z0-9]+-[A-Za-z0-9_-]{60,}/g],
  ["OpenAI", /sk-(?:proj-|svcacct-)[A-Za-z0-9_-]{60,}|sk-[A-Za-z0-9]{20}T3BlbkFJ[A-Za-z0-9]{20}/g], ["Google OAuth", /GOCSPX-[A-Za-z0-9_-]{28}/g], ["bot Telegram", /(?<![0-9])[0-9]{8,10}:AA[A-Za-z0-9_-]{33}(?![A-Za-z0-9_-])/g], ["SendGrid", /SG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}/g]];
const GOOGLE = /AIza[0-9A-Za-z_-]{35}(?![0-9A-Za-z_-])/g, JWT = /(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{10,1000}\.(eyJ[A-Za-z0-9_-]{10,4000})\.[A-Za-z0-9_-]{20,1000}/g;
const che = s => `${s.slice(0, 4)}…(${s.length} ký tự, mã nhận ${bam("sha256", s).toString("hex").slice(0, 8)})`;

// Vân tay khóa "testkey" trong mã nguồn mở của Android. / The "testkey" published in the Android source tree.
const KHOA_MAU = "a40da80a59d170caa950cf15c18c454d47a39b26989d8b640ecd745ba71bf5dc";
const VO = [[/libjiagu/, "Qihoo 360"], [/libDexHelper|libsecexe|libSecShell/, "Bangcle/SecNeo"], [/libshell(a|x)?[-.]|libtosprotection|libshell-super/, "Tencent"], [/libexecmain|ijiami/i, "Ijiami"], [/libdexprotector/i, "DexProtector"], [/libbaiduprotect/, "Baidu"], [/libcovault|libAppGuard/i, "AppSealing/AppGuard"]];
const VO_PE = [[/^UPX\d|^UPX!/, "UPX"], [/^\.aspack|^\.adata/, "ASPack"], [/^\.MPRESS/, "MPRESS"], [/^\.themida|^\.winlice/i, "Themida"], [/^\.vmp\d/, "VMProtect"], [/^\.petite/, "Petite"], [/^\.enigma/, "Enigma"]];

// Quyền đáng nói, bằng lời thường. / Permissions worth naming, in plain words.
const QUYEN = { READ_SMS: "đọc tin nhắn", RECEIVE_SMS: "nhận tin nhắn (thấy mã OTP)", SEND_SMS: "gửi tin nhắn (có thể mất tiền)", READ_CONTACTS: "đọc danh bạ", WRITE_CONTACTS: "sửa danh bạ", READ_CALL_LOG: "đọc nhật ký gọi", CALL_PHONE: "tự gọi điện", READ_PHONE_STATE: "đọc trạng thái điện thoại", RECORD_AUDIO: "ghi âm", CAMERA: "máy ảnh",
  ACCESS_FINE_LOCATION: "vị trí chính xác", ACCESS_COARSE_LOCATION: "vị trí gần đúng", ACCESS_BACKGROUND_LOCATION: "vị trí cả khi không mở app", READ_EXTERNAL_STORAGE: "đọc bộ nhớ chung", WRITE_EXTERNAL_STORAGE: "ghi bộ nhớ chung", MANAGE_EXTERNAL_STORAGE: "đọc ghi mọi tệp trong máy", READ_MEDIA_IMAGES: "xem ảnh", READ_MEDIA_VIDEO: "xem video", READ_CALENDAR: "đọc lịch", GET_ACCOUNTS: "xem danh sách tài khoản",
  SYSTEM_ALERT_WINDOW: "vẽ đè lên app khác", REQUEST_INSTALL_PACKAGES: "cài app khác", QUERY_ALL_PACKAGES: "xem mọi app đã cài", INTERNET: "mạng", POST_NOTIFICATIONS: "gửi thông báo", RECEIVE_BOOT_COMPLETED: "tự chạy khi mở máy", PACKAGE_USAGE_STATS: "xem bạn dùng app nào", BLUETOOTH_CONNECT: "Bluetooth", WAKE_LOCK: "giữ máy thức", BODY_SENSORS: "cảm biến cơ thể",
  BIND_ACCESSIBILITY_SERVICE: "dịch vụ trợ năng: đọc màn hình, bấm thay", BIND_DEVICE_ADMIN: "quản trị máy: khóa, xóa máy", BIND_NOTIFICATION_LISTENER_SERVICE: "đọc mọi thông báo", BIND_VPN_SERVICE: "dẫn hết mạng qua app", BIND_INPUT_METHOD: "bàn phím: thấy mọi chữ gõ" };
const MANH = /^(READ_SMS|RECEIVE_SMS|SEND_SMS|READ_CALL_LOG|MANAGE_EXTERNAL_STORAGE|SYSTEM_ALERT_WINDOW|REQUEST_INSTALL_PACKAGES|PACKAGE_USAGE_STATS|ACCESS_BACKGROUND_LOCATION|BIND_ACCESSIBILITY_SERVICE|BIND_DEVICE_ADMIN|BIND_NOTIFICATION_LISTENER_SERVICE)$/;
const ngan = s => String(s).replace(/^android\.permission\./, "");

// Tên hàm đủ lạ thì không cần xét lớp, vì lớp con ghi tên của nó. / Rare names match on any class, since subclasses use their own.
const GOI = { exec: ["chay-lenh", "Ljava/lang/Runtime;"], start: ["chay-lenh", "Ljava/lang/ProcessBuilder;"], addJavascriptInterface: ["web-cau"], sendTextMessage: ["gui-sms", "Landroid/telephony/SmsManager;"], sendMultipartTextMessage: ["gui-sms", "Landroid/telephony/SmsManager;"], performGlobalAction: ["dieu-khien"], dispatchGesture: ["dieu-khien"], createScreenCaptureIntent: ["quay-man"], transceive: ["the-nfc", "Landroid/nfc/tech/IsoDep;"] };
const xetGoi = (lop, ten) => ten === "<init>" ? (/^Ldalvik\/system\/(Dex|InMemoryDex|BaseDex|DelegateLast|Path)ClassLoader;$/.test(lop) ? "nap-ma" : null) : Object.hasOwn(GOI, ten) && (!GOI[ten][1] || GOI[ten][1] === lop) ? GOI[ten][0] : null;

// Mã gói app ngân hàng, ví: danh sách mục tiêu Cyble công bố trong bài về Remo. / Bank and wallet packages, from the target list in Cyble's Remo report.
const BANK = new RegExp("(?<![A-Za-z0-9_.])(?:" + `com.VCB com.vnpay.bidv com.vietinbank.ipay com.vnpay.Agribank3g vn.com.techcombank.bb.app mobile.acb.com.vn com.vnpay.vpbankonline com.tpb.mb.gprsandroid src.com.sacombank com.mbmobile com.vnpay.hdbank
  vn.com.msb.smartBanking com.ocb.omniextra vn.shb.mbanking com.mservice.momotransfer com.bplus.vtpay vn.com.vng.zalopay com.bca com.bca.mybca.omni.android id.bmri.livin src.com.bni com.jago.digitalBanking com.bsm.activity2 com.ocbcnisp.onemobileapp
  com.dbs.id.pt.digitalbank com.bbl.mobilebanking com.kasikorn.retail.mbanking.wap com.scb.phone com.krungsri.kma com.TMBTOUCH.PRODUCTION com.uob.mighty.app com.ktb.customer.qr im.token.app com.bitpie io.metamask com.binance.dev pro.huobi
  com.bybit.app com.okinc.okex.gp vip.mytokenpocket`.split(/\s+/).map(x => x.replace(/\./g, "\\.")).join("|") + ")(?![A-Za-z0-9_.])", "g");

function entropy(b) { const c = new Uint32Array(256); for (let i = 0; i < b.length; i++) c[b[i]]++; let e = 0; for (const n of c) if (n) e -= n / b.length * Math.log2(n / b.length); return e; }
const DAU_TEP = [["dex", "6465780a30"], ["elf", "7f454c46"], ["zip", "504b0304"], ["wasm", "0061736d01000000"], ["png", "89504e47"], ["jpg", "ffd8ff"], ["gif", "47494638"], ["riff", "52494646"], ["ogg", "4f676753"], ["mp3", "494433"], ["mp3", "fffb"], ["mp3", "fff3"], ["gz", "1f8b"], ["7z", "377abcaf"], ["xz", "fd377a585a"], ["zstd", "28b52ffd"], ["bz2", "425a68"],
  ["woff", "774f46"], ["flac", "664c6143"], ["lz4", "04224d18"], ["pdf", "25504446"], ["sqlite", "53514c69"], ["mkv", "1a45dfa3"], ["pe", "4d5a"]].map(([t, h]) => [t, Buffer.from(h, "hex")]);
const loaiTep = b => b.toString("latin1", 4, 8) === "ftyp" ? "mp4" : (DAU_TEP.find(([, h]) => b.subarray(0, h.length).equals(h)) || [""])[0];

function hopDau() {
  const dau = [], soDau = {};
  return { dau, soDau, them(ma, cho, them = "") { soDau[ma] = (soDau[ma] || 0) + 1; if (soDau[ma] <= 200) dau.push({ ma, cho, them }); } };
}

// Khóa, tên máy chủ, đường dẫn máy dựng, trong một khối chữ. / Secrets, hosts and build paths in a block of text.
function soiChu(s, cho, r, thay) {
  for (const [ten, re] of KHOA) for (const m of s.matchAll(re)) if (thay.size < 500 && !thay.has(m[0])) { thay.add(m[0]); r.them("bi-mat", cho, `${ten}: ${ten.startsWith("khóa") ? "(không in)" : che(m[0])}`); }
  if (r.bank) for (const m of s.matchAll(BANK)) r.bank.add(m[0]);
  for (const m of s.matchAll(GOOGLE)) if (thay.size < 500 && !thay.has(m[0])) { thay.add(m[0]); r.khoaGoogle.push(`${che(m[0])} ở ${cho}`); }
  for (const m of s.matchAll(JWT)) if (thay.size < 500 && !thay.has(m[0])) { thay.add(m[0]); let v = ""; try { v = JSON.parse(Buffer.from(m[1], "base64url").toString("utf8")).role; } catch { } if (v === "service_role") r.them("bi-mat", cho, `Supabase service_role: ${che(m[0])}`); }
  for (const m of s.matchAll(/(?:https?|wss?):\/\/([A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63}){1,6})/g)) if (r.mayChu.size < 5000) r.mayChu.add(m[1].toLowerCase());
  for (const m of s.matchAll(/(?:\/home\/|\/Users\/|[A-Z]:\\Users\\)[A-Za-z0-9._-]{2,30}[\\/]/g)) if (r.duongDan.size < 50) r.duongDan.add(m[0]);
}

// Tìm tệp .wasm (đứng riêng hay nằm lẫn), đo đúng độ dài rồi giao cho soi-tep. / Find .wasm modules and hand them to soi-tep.
const DAU_WASM = Buffer.from("0061736d01000000", "hex");
function timWasm(b, cho, r) {
  for (let i = b.indexOf(DAU_WASM), lan = 0; i >= 0 && lan < 50; i = b.indexOf(DAU_WASM, i + 8), lan++) {
    let p = i + 8, cu = 0;
    while (p < b.length) { const id = b[p]; let q = p + 1, n = 0, k = 0; do { n += (b[q] & 0x7F) * 2 ** (7 * k); } while (b[q++] & 0x80 && ++k < 5); const tt = [0, 1, 2, 3, 4, 5, 7, 8, 9, 10, 12, 13, 11, 6][id]; if (tt === undefined || k > 4 || q + n > b.length || (id && tt <= cu)) break; if (id) cu = tt; p = q + n; }
    if (p === i + 8) continue;
    const dau = i, co = p - i; i = p - 8;
    if ((r.coWasm = (r.coWasm || 0) + co) > TRAN.tong / 4 || r.wasm.length >= 20) { r.hong.push(`${cho}: quá nhiều .wasm, phần còn lại chưa soi`); return; }
    const w = soiWasm(b.subarray(dau, p));
    r.wasm.push({ cho: dau ? `${cho} (byte ${dau})` : cho, co, ham: w.than, hong: w.soHong, dau: w.soDau, nhap: w.nhap.map(x => `${x.mo}.${x.ten}`) });
  }
}

function moi(loai, b) { return { loai, co: b.length, sha256: bam("sha256", b).toString("hex"), thongTin: [], nhom: {}, hong: [], ky: [], wasm: [], khoaGoogle: [], mayChu: new Set(), bank: new Set(), duongDan: new Set(), ...hopDau() }; }
const chuoiGon = v => [...new Set(v)].sort();

function soiAndroid(b) {
  const z = docZip(b), ten = z.muc.map(m => m.ten), aab = ten.includes("BundleConfig.pb") || ten.includes("base/manifest/AndroidManifest.xml"), theoTen = new Map(z.muc.map(m => [m.ten, m]).reverse());
  const mf = ten.filter(t => aab ? /^[^/]+\/manifest\/AndroidManifest\.xml$/.test(t) : t === "AndroidManifest.xml");
  if (!mf.length) throw new Error("là tệp zip nhưng không có AndroidManifest.xml. Nếu là .xapk hay .apks thì lấy các tệp .apk bên trong ra rồi soi từng tệp");
  const r = moi(aab ? "AAB" : "APK", b), lay = t => giai(b, z, theoTen.get(t)), thu = (cho, f) => { try { return f(); } catch (e) { r.hong.push(`${cho}: ${loi(e)}`); return null; } }, thayKhoa = new Set();
  for (const x of z.la) r.them("zip-la", x.viDu.join(", "), `${x.loai}, ${x.so} chỗ`);

  // Bản khai. / Manifest.
  const quyen = [], mo = [], net = []; let app = {}, sdk = {}, gocMf = {};
  for (const t of new Set(mf)) thu(t, () => {
    const g = docXml(lay(t)), a = tim(g, "application")[0], s = tim(g, "uses-sdk")[0]; if (g.ten !== "manifest") throw new Error("phần tử gốc không phải manifest");
    if (a && (!aab || t.startsWith("base/"))) { app = a.tt; gocMf = g.tt; } if (s && !sdk.targetSdkVersion) sdk = s.tt;
    for (const x of g.con) if (/^uses-permission(-sdk-23)?$/.test(x.ten)) quyen.push(String(x.tt.name));
    const dich = Number(sdk.targetSdkVersion ?? sdk.minSdkVersion ?? 1);
    for (const x of a ? a.con : []) if (/^(activity|activity-alias|service|receiver|provider)$/.test(x.ten)) {
      const loc = tim(x, "intent-filter"), quyenCan = x.tt.permission ?? a.tt.permission ?? (x.ten === "provider" ? x.tt.readPermission && x.tt.writePermission : undefined);
      if (/^android\.permission\.BIND_/.test(quyenCan)) quyen.push(quyenCan);
      if (x.tt.enabled === false) continue;
      const moRa = typeof x.tt.exported === "boolean" ? x.tt.exported : x.ten === "provider" ? dich < 17 : loc.length > 0;
      const chinh = loc.some(l => tim(l, "category").some(c => /^android\.intent\.category\.(LAUNCHER|LEANBACK_LAUNCHER)$/.test(c.tt.name)));
      if (moRa && !quyenCan && !chinh) mo.push(`${x.ten} ${x.tt.name}`);
    }
  });
  const dich = Number(sdk.targetSdkVersion ?? sdk.minSdkVersion ?? 1);
  // Quyền Android tự thêm cho app đời cũ. / Permissions Android adds by itself for old apps.
  const Q = "android.permission.", them = (khi, ...v) => khi && quyen.push(...v.map(x => Q + x)), coQ = x => quyen.includes(Q + x);
  them(dich < 4, "WRITE_EXTERNAL_STORAGE", "READ_PHONE_STATE"); them(coQ("WRITE_EXTERNAL_STORAGE"), "READ_EXTERNAL_STORAGE"); them(dich < 16 && coQ("READ_CONTACTS"), "READ_CALL_LOG"); them(dich < 16 && coQ("WRITE_CONTACTS"), "WRITE_CALL_LOG");
  r.thongTin.push(["Gói", `${gocMf.package}, bản ${gocMf.versionName ?? "?"} (${gocMf.versionCode ?? "?"})`], ["Android", `tối thiểu API ${sdk.minSdkVersion ?? 1}, nhắm API ${dich}`]);
  if (app.debuggable === true) r.them("go-loi", mf[0], "debuggable=true"); if (app.testOnly === true) r.them("go-loi", mf[0], "testOnly=true");
  for (const x of chuoiGon(mo)) r.them("mo-ngoai", x);
  for (const x of chuoiGon(quyen)) if (MANH.test(ngan(x))) r.them("quyen-nang", ngan(x), QUYEN[ngan(x)] || "");
  for (const k of ["debuggable", "usesCleartextTraffic"]) if (typeof app[k] === "string") r.hong.push(`${k} trỏ vào tài nguyên ${app[k]}, chưa tra được`);

  // Chữ ký. / Signatures.
  if (!aab) r.ky.push(...thu("chữ ký v2/v3", () => kyApk(b, z)) || []);
  const jar = thu("chữ ký v1", () => kyJar(ten, lay)); let lech = [], khongPhu = [];
  if (jar) r.ky.push(...jar.ky);

  // Từng tệp: mỗi tệp giải nén một lần. / Each entry is inflated once.
  const tep = new Map(), lib = new Set(), dexGoi = [];
  for (const m of z.muc) {
    if (m.ten.endsWith("/")) continue;
    let d; try { d = giai(b, z, m); } catch (e) { r.hong.push(`${m.ten}: ${e.message}`); if (/quá trần/.test(e.message)) break; continue; }
    tep.set(m.ten, bam("sha256", d).toString("hex").slice(0, 16));
    if (jar && !/^META-INF\/([^/]+\.(SF|RSA|DSA|EC)|MANIFEST\.MF)$/i.test(m.ten)) { const v = jar.muc.get(m.ten); if (!v) khongPhu.push(m.ten); else if (bam(v[0], d).toString("base64") !== v[1]) lech.push(m.ten); }
    const loai = loaiTep(d), l = m.ten.match(/(?:^|\/)lib\/([^/]+)\/([^/]+)$/), maChinh = aab ? /^[^/]+\/dex\/classes\d*\.dex$/.test(m.ten) : /^classes\d*\.dex$/.test(m.ten);
    if (l) { lib.add(l[1]); const v = VO.find(([re]) => re.test(l[2])); if (v) r.them("vo-boc", m.ten, v[1]); }
    if (loai === "dex") thu(m.ten, () => {
      if (!maChinh) r.them("tep-an", m.ten, "mã Android (DEX)");
      const x = docDex(d, xetGoi, { than(h) {
        const rong = h.day[0] === 0x0e && h.n === 1;
        if (h.ten === "checkServerTrusted" && rong && h.giao.concat(h.cha).some(k => /X509(Extended)?TrustManager;$/.test(k))) r.them("ssl-bo", `${m.ten}: ${h.lop}->${h.ten}`, `hàm rỗng, byte ${h.at}`);
        if (h.ten === "verify" && h.giao.includes("Ljavax/net/ssl/HostnameVerifier;") && h.n === 2 && (h.day[0] & 0xF0FF) === 0x1012 && (h.day[1] & 0xFF) === 0x0f) r.them("ssl-bo", `${m.ten}: ${h.lop}->${h.ten}`, `luôn trả đúng, byte ${h.at}`);
      } });
      for (const g of x.goi) { r.them(g.ma, `${m.ten}: ${g.trong}`, `gọi ${g.toi}, byte ${g.at}`); dexGoi.push(`${g.trong} gọi ${g.toi}`); }
      r.hong.push(...x.hong.slice(0, 20).map(h => `${m.ten}: ${h}`)); r.soHam = (r.soHam || 0) + x.soHam; r.soLenh = (r.soLenh || 0) + x.soLenh;
      soiChu(x.chu.join("\0"), m.ten, r, thayKhoa);
    }); else {
      if ((loai === "elf" && !l) || (loai === "pe" && docDuocPe(d)) || (loai === "zip" && d.indexOf("classes.dex") >= 0)) r.them("tep-an", m.ten, { elf: "mã máy (ELF)", pe: "chương trình Windows", zip: "gói có mã Android bên trong" }[loai]);
      if (!loai && d.length >= NGUONG.khoiMo && !/^META-INF\//.test(m.ten)) { const e = entropy(d); if (e > NGUONG.entropyTep) r.them("khoi-mo", m.ten, `${so(d.length)} byte, ${e.toFixed(2)} bit/byte`); }
      if (!/^(png|jpg|gif|riff|ogg|mp3|mp4|woff|mkv|flac)$/.test(loai)) { soiChu(d.toString("latin1"), m.ten, r, thayKhoa); thu(m.ten, () => timWasm(d, m.ten, r)); }
      if (/\.xml$/.test(m.ten) && d.length < 1e6 && !mf.includes(m.ten) && ["network-security-config", "host-apdu-service"].some(t => d.indexOf(t) >= 0 || d.indexOf(Buffer.from(t, "utf16le")) >= 0)) thu(m.ten, () => {
        const g = docXml(d); if (g.ten === "network-security-config") net.push([m.ten, g]);
        if (g.ten === "host-apdu-service" && tim(g, "aid-group").some(x => x.tt.category === "payment")) r.them("the-nfc", m.ten, "khai là thẻ thanh toán");
      });
    }
  }
  const nen = !net.length || app.networkSecurityConfig === undefined;
  if (nen ? app.usesCleartextTraffic === true || (app.usesCleartextTraffic === undefined && dich < 28) : false) r.them("http-tran", mf[0], app.usesCleartextTraffic === true ? "usesCleartextTraffic=true" : `mặc định của API ${dich}`);
  if (!nen) for (const [t, g] of net) {
    const mien = c => tim(c, "domain").length, so1 = v => v === true || v === "true";
    for (const c of [...tim(g, "base-config"), ...tim(g, "domain-config")]) {
      if (so1(c.tt.cleartextTrafficPermitted)) r.them("http-tran", t, c.ten === "base-config" ? "mọi máy chủ" : `${mien(c)} tên miền`);
      if (c.con.some(x => x.ten === "trust-anchors" && x.con.some(y => y.tt.src === "user"))) r.them("tin-ca", t, c.ten);
    }
  }
  for (const k of r.ky) { if (k.kieu === "v1" && k.dung && lech.length) { k.dung = false; k.vi = `${lech.length} tệp bị sửa sau khi ký: ${lech.slice(0, 3).join(", ")}`; } if (k.dung === false) r.them("chu-ky-hong", k.kieu, k.vi); }
  if (r.ky.length && r.ky.every(k => k.kieu === "v1") && khongPhu.length) r.them("chu-ky-hong", "v1", `${khongPhu.length} tệp không được chữ ký che: ${khongPhu.slice(0, 3).join(", ")}`);
  if (jar) { const mat = [...jar.muc.keys()].filter(t => !theoTen.has(t) && !t.endsWith("/")); if (mat.length) r.them("chu-ky-hong", "v1", `${mat.length} tệp có lúc ký nay đã bị bỏ: ${mat.slice(0, 3).join(", ")}`); }
  if (r.ky.some(k => /[23]/.test(k.daKy || "")) && r.ky.every(k => k.kieu === "v1")) r.them("chu-ky-hong", "v1", "lúc ký có chữ ký v2 hoặc v3, nay không còn");
  const cc = [...new Map(r.ky.filter(k => k.cc).map(k => [k.cc.vanTay, k.cc])).values()];
  if (cc.some(c => /CN=Android Debug/.test(c.chuThe))) r.them("go-loi", "chữ ký", "ký bằng khóa thử (Android Debug)");
  if (cc.some(c => c.vanTay === KHOA_MAU)) r.them("go-loi", "chữ ký", "ký bằng khóa mẫu công khai của Android, ai cũng ký giống được");
  if (!r.ky.length) r.thongTin.push(["Chữ ký", aab ? "chưa ký" : "không có, Android sẽ không cho cài"]);
  else if (!aab && r.ky.every(k => k.kieu === "v1")) r.thongTin.push(["Chữ ký", "chỉ có kiểu cũ v1, yếu hơn v2 và v3"]);
  if (app.allowBackup !== false && dich < 31) r.thongTin.push(["Sao lưu", "allowBackup không tắt: dữ liệu app lấy ra được qua sao lưu"]);
  if (lib.size) r.thongTin.push(["Mã máy cho", [...lib].join(", ")]);
  if (r.soHam) r.thongTin.push(["Đã đọc", `${so(r.soHam)} hàm, ${so(r.soLenh)} lệnh DEX, ${so(tep.size)} tệp`]);
  r.bank.delete(gocMf.package); if (r.bank.size >= 3) r.them("ten-bank", `${r.bank.size} app`, chuoiGon(r.bank).slice(0, 8).join(", "));
  const co = {}; for (const [k, ...v] of [["vẽ đè lên app khác", "SYSTEM_ALERT_WINDOW"], ["đọc OTP", "READ_SMS", "RECEIVE_SMS", "BIND_NOTIFICATION_LISTENER_SERVICE"], ["cài app khác", "REQUEST_INSTALL_PACKAGES"], ["quay màn hình", "FOREGROUND_SERVICE_MEDIA_PROJECTION"]]) if (v.some(coQ)) co[k] = 1;
  if (r.soDau["quay-man"]) co["quay màn hình"] = 1;
  if (coQ("BIND_ACCESSIBILITY_SERVICE") && Object.keys(co).length >= 2) r.them("chiem-may", mf[0], `trợ năng, ${Object.keys(co).join(", ")}`);
  r.nhom = { "quyền": chuoiGon(quyen.map(ngan)), "thành phần mở ra ngoài": chuoiGon(mo), "chứng chỉ ký": chuoiGon(cc.map(c => c.vanTay)), "lời gọi đáng xem": chuoiGon(dexGoi), "app ngân hàng có tên trong tệp": chuoiGon(r.bank), "máy chủ có tên trong tệp": chuoiGon(r.mayChu), "khóa": r.dau.filter(x => x.ma === "bi-mat").map(x => x.them) };
  r.tep = tep; return r;
}
const docDuocPe = b => { try { docPe(b); return true; } catch { return false; } };

const TU_CHAY = /CurrentVersion\\Run(Once)?\b|schtasks(\.exe)? \/create/i, TAT = /vssadmin(\.exe)? delete shadows|DisableAntiSpyware|DisableRealtimeMonitoring|wbadmin delete|bcdedit(\.exe)? \/set .{0,40}recoveryenabled no|netsh advfirewall set .{0,20}state off/i;
const GOI_KEM = [["trình cài NSIS", "NullsoftInst"], ["trình cài Inno Setup", "Inno Setup"], ["Python đóng gói (PyInstaller)", "MEI\x0c\x0b\x0a\x0b\x0e"], ["tệp zip", "PK\x05\x06"], ["tệp 7z", "7z\xbc\xaf\x27\x1c"], ["tệp CAB", "MSCF"]];
function soiPe(b) {
  const pe = docPe(b), r = moi(pe.loai, b); r.hong.push(...pe.hong);
  const ham = new Set(pe.nhap.flatMap(x => x.ham.map(h => h.replace(/(?<=[a-z])[AW]$/, "")))), co = (...v) => v.every(h => ham.has(h)), mot = (...v) => v.find(h => ham.has(h)), thu = f => { try { return f(); } catch (e) { r.hong.push(loi(e)); return null; } };
  r.thongTin.push(["Loại", `${pe.loai} ${pe.may}, ${pe.net ? ".NET (hàm nhập ở đây không nói lên gì, mã nằm ở dạng khác)" : pe.manHinh}`]);
  const vo = pe.phan.map(x => VO_PE.find(([re]) => re.test(x.ten))).find(Boolean); if (vo) r.them("vo-boc", "tên các phần", vo[1]);
  let quy = b.length * 4;                                                                 // nhiều phần trỏ cùng một chỗ / many sections over the same bytes
  pe.phan.forEach((x, i) => {
    if ((quy -= x.co) < 0) { if (quy + x.co >= 0) r.hong.push("các phần chồng lên nhau quá nhiều, dừng đo"); x.entropy = 0; return; }
    x.entropy = x.co ? entropy(b.subarray(x.tu, x.tu + x.co)) : 0; const cho = `phần ${i} "${x.ten}"`;
    if (x.chay && x.co >= NGUONG.maNho && x.entropy > NGUONG.entropyMa) r.them("nen-goi", cho, `${x.entropy.toFixed(2)} bit/byte`);
    if (x.chay && !x.co && x.ao >= NGUONG.maNho) r.them("nen-goi", cho, "trống trên đĩa, chỉ có khi chạy");
    if (x.chay && x.ghi) r.them("ghi-chay", cho);
  });
  if (co("OpenProcess", "WriteProcessMemory") && mot("VirtualAllocEx", "NtMapViewOfSection") && mot("CreateRemoteThread", "QueueUserAPC", "SetThreadContext", "NtUnmapViewOfSection")) r.them("tiem", "hàm nhập", "OpenProcess, WriteProcessMemory, " + mot("CreateRemoteThread", "QueueUserAPC", "SetThreadContext", "NtUnmapViewOfSection"));
  if (mot("SetWindowsHookEx", "GetAsyncKeyState", "RegisterRawInputDevices")) r.them("nghe-phim", "hàm nhập", mot("SetWindowsHookEx", "GetAsyncKeyState", "RegisterRawInputDevices"));
  const tai = mot("URLDownloadToFile", "InternetReadFile", "WinHttpReadData"), chay = mot("CreateProcess", "ShellExecute", "ShellExecuteEx", "WinExec"); if (tai && chay) r.them("tai-chay", "hàm nhập", `${tai}, ${chay}`);

  // Chữ thường và chữ UTF-16 của Windows. / Plain text and Windows UTF-16 text.
  const s = b.toString("latin1"), rong = []; let n = 0; for (const m of s.matchAll(/(?:[\x20-\x7e]\0){6,4000}/g)) { rong.push(m[0].replace(/\0/g, "")); if ((n += m[0].length) > 64e6) break; }
  const s2 = rong.join("\n"), thayKhoa = new Set();
  for (const x of [s, s2]) { soiChu(x, "chuỗi trong tệp", r, thayKhoa); for (const [ma, re] of [["tu-chay", TU_CHAY], ["tat-bao-ve", TAT]]) { const m = re.exec(x); if (m) r.them(ma, x === s ? `byte ${m.index}` : "chữ UTF-16", m[0]); } }
  thu(() => timWasm(b, "trong tệp", r));
  const quyen = /requestedExecutionLevel[^>]{0,80}?level\s*=\s*["'](\w+)/.exec(s); if (quyen) r.thongTin.push(["Quyền khi mở", { asInvoker: "như người mở", highestAvailable: "cao nhất có thể", requireAdministrator: "đòi quyền quản trị" }[quyen[1]] || sach(quyen[1])]);
  const lay = k => { const i = rong.indexOf(k); return i >= 0 && rong[i + 1] ? rong[i + 1] : ""; };
  for (const [k, t] of [["CompanyName", "Tự khai là của"], ["OriginalFilename", "Tên gốc tự khai"]]) if (lay(k)) r.thongTin.push([t, lay(k)]);
  if (pe.pdb) { r.thongTin.push(["Đường dẫn lúc dựng", pe.pdb]); }
  if (pe.tls) r.thongTin.push(["Chạy trước điểm vào", `${pe.tls} hàm (TLS), nhiều trình dịch sinh sẵn`]);
  if (pe.duoi.co >= NGUONG.duoi) { const d = b.subarray(pe.duoi.tu, pe.duoi.tu + pe.duoi.co), g = GOI_KEM.find(([, m]) => d.indexOf(m, 0, "latin1") >= 0) || (s.includes("Inno Setup") ? GOI_KEM[1] : null); r.them("duoi-la", `byte ${pe.duoi.tu}`, `${so(pe.duoi.co)} byte${g ? ", giống " + g[0] : ""}`); }

  const ky = pe.cc.co ? (() => { try { return kyPe(b, pe); } catch (e) { const sai = /không khớp|để trống/.test(e.message); if (!sai) r.hong.push("chữ ký: " + loi(e)); return { kieu: "Authenticode", dung: sai ? false : null, vi: loi(e) }; } })() : null;
  if (ky) { r.ky.push(ky); if (ky.dung === false) r.them("chu-ky-hong", "Authenticode", ky.vi); if (ky.thua || ky.sauBang) r.thongTin.push(["Dữ liệu kèm trong chỗ chữ ký", `${ky.thua || ky.sauBang} byte, chữ ký không che phần này`]); }
  else r.thongTin.push(["Chữ ký", "không có trong tệp. Tệp của Windows có thể ký ở danh mục riêng, soi tệp này không thấy được"]);
  r.nhom = { "hàm nhập": chuoiGon(pe.nhap.flatMap(x => x.ham.map(h => `${x.dll.toLowerCase()}!${h}`))), "thư viện nhập": chuoiGon(pe.nhap.map(x => x.dll.toLowerCase())), "phần": pe.phan.map(x => x.ten), "chứng chỉ ký": ky && ky.cc ? [ky.cc.vanTay] : [], "máy chủ có tên trong tệp": chuoiGon(r.mayChu), "khóa": r.dau.filter(x => x.ma === "bi-mat").map(x => x.them) };
  r.phan = pe.phan.map(({ co_, ...x }) => x); return r;
}

const soiApp = b => b.length > 1 && b.toString("latin1", 0, 2) === "MZ" ? soiPe(b) : soiAndroid(b);
const so = n => String(n).replace(/\B(?=(\d{3})+$)/g, " ");

function baoCao(r, ten, tiLe) {
  const o = [], p = s => o.push(s), kho = r.loai === "APK" || r.loai === "AAB" ? "android" : "windows", ke = (v, n = 8) => v.slice(0, n).map(x => sach(x, 100)).join(", ") + (v.length > n ? ` và ${v.length - n} nữa` : "");
  p(`${sach(ten)}: ${r.loai}, ${so(r.co)} byte, sha256 ${r.sha256}`);
  for (const [k, v] of r.thongTin) p(`${k}: ${sach(v, 200)}`);
  for (const k of r.ky) { p(`Chữ ký ${k.kieu}: ${k.dung ? "khớp, tệp chưa bị sửa từ lúc ký" : k.dung === false ? "SAI: " + sach(k.vi, 200) : "chưa kiểm được: " + sach(k.vi, 200)}`); if (k.cc) p(`  chứng chỉ: ${sach(k.cc.chuThe, 160)}\n  vân tay SHA-256: ${k.cc.vanTay}`); }
  if (r.ky.length) p("  Tên trong chứng chỉ chưa được đối chiếu với nơi cấp. Vân tay thì so được với bản chính hãng.");
  if (r.hong.length) { p(`\nCHỖ KHÔNG ĐỌC ĐƯỢC (${r.hong.length}), phần này chưa được soi:`); for (const h of r.hong.slice(0, 5)) p("  " + sach(h, 200)); }
  if (kho === "android") { const q = r.nhom["quyền"]; p(`\nQuyền nó đòi (${q.length}):`); for (const x of q.filter(x => QUYEN[x])) p(`  ${x}: ${QUYEN[x]}`); const con = q.filter(x => !QUYEN[x]); if (con.length) p(`  khác: ${ke(con, 12)}`); }
  else { p(`\nNhập ${r.nhom["hàm nhập"].length} hàm từ: ${ke(r.nhom["thư viện nhập"], 12) || "không gì cả"}`); p("Các phần: " + r.phan.slice(0, 16).map(x => `${sach(x.ten)} ${x.entropy.toFixed(1)}${x.chay ? " chạy" : ""}${x.ghi ? " ghi" : ""}`).join(", ") + " (số là bit/byte, 8 là ngẫu nhiên)"); }
  if (r.khoaGoogle.length) p(`Khóa Google (AIza): ${ke(r.khoaGoogle, 5)}\n  Khóa Firebase, Maps thì lộ là bình thường nếu đã giới hạn theo app. Khóa Gemini thì là bí mật, không được để đây.`);
  if (r.duongDan.size) p(`Lộ thư mục máy dựng: ${ke([...r.duongDan], 5)}`);
  if (r.mayChu.size) p(`Tên máy chủ có trong tệp (${r.mayChu.size}, chưa chắc đều được gọi): ${ke([...r.mayChu].sort(), 10)}`);
  for (const w of r.wasm) p(`Tệp .wasm ${sach(w.cho)}: ${w.ham} hàm, dấu hiệu: ${Object.keys(w.dau).join(", ") || "không thấy"}${w.hong ? `, ${w.hong} chỗ không đọc được` : ""}. Soi kỹ bằng soi-tep/soi.js.`);
  p(`\nDấu hiệu (lý do để xem, không phải kết luận):${r.dau.length ? "" : " không thấy. Không thấy không có nghĩa là an toàn."}`);
  for (const ma of Object.keys(DAU)) {
    const v = r.dau.filter(x => x.ma === ma); if (!v.length) continue;
    p(`\n[${ma}] ${DAU[ma][0]}`); for (const x of v.slice(0, 5)) p(`  ${sach(x.cho, 160)}${x.them ? "; " + sach(x.them, 160) : ""}`);
    if (r.soDau[ma] > 5) p(`  và ${r.soDau[ma] - 5} chỗ nữa (--json để xem thêm)`);
    const t = tiLe && tiLe[kho] && tiLe[kho][ma]; p(`  Chưa chứng minh gì: ${DAU[ma][1]}${t ? ` Cũng báo ở ${t.giuRieng.join("/")} gói lành.` : ""}`);
  }
  return o.join("\n");
}

// Bản mới khác bản cũ chỗ nào. / What the new version changes.
function soSanh(x, y) {
  const kq = {}, cap = (k, a, z) => { const A = new Set(a), Z = new Set(z), t = z.filter(v => !A.has(v)), m = a.filter(v => !Z.has(v)); if (t.length || m.length) kq[k] = { them: t, bot: m }; };
  for (const k of new Set([...Object.keys(x.nhom), ...Object.keys(y.nhom)])) cap(k, x.nhom[k] || [], y.nhom[k] || []);
  cap("loại dấu hiệu", Object.keys(x.soDau), Object.keys(y.soDau));
  if (x.tep && y.tep && x.loai === y.loai) { cap("tệp", [...x.tep.keys()], [...y.tep.keys()]); kq["tệp đổi nội dung"] = { doi: [...y.tep].filter(([t, h]) => x.tep.has(t) && x.tep.get(t) !== h).map(([t]) => t) }; }
  return kq;
}
function baoSoSanh(x, y, tx, ty) {
  const o = [`Cũ: ${sach(tx)}, sha256 ${x.sha256}`, `Mới: ${sach(ty)}, sha256 ${y.sha256}`], kq = soSanh(x, y), cx = x.nhom["chứng chỉ ký"], cy = y.nhom["chứng chỉ ký"];
  if (x.sha256 === y.sha256) return o.concat("Hai tệp giống hệt nhau.").join("\n");
  o.push(!cx.length || !cy.length ? "Ít nhất một bản không có chứng chỉ ký, không so được người ký." : cx.some(c => cy.includes(c)) ? "Cùng chứng chỉ ký." : "KHÁC CHỨNG CHỈ KÝ: hai bản không do cùng một khóa ký ra.");
  if (x.loai !== y.loai) o.push(`Một bên ${x.loai}, một bên ${y.loai}: không so danh sách tệp hay phần, vì cách đóng gói khác nhau.`);
  for (const [r, t] of [[x, "Bản cũ"], [y, "Bản mới"]]) { if (r.ky.some(k => k.dung === false)) o.push(`${t}: chữ ký SAI.`); if (r.hong.length) o.push(`${t}: ${r.hong.length} chỗ không đọc được, so sánh này có thể thiếu.`); }
  for (const [k, v] of Object.entries(kq)) for (const [n, d] of [["thêm", v.them], ["bớt", v.bot], ["đổi", v.doi]]) if (d && d.length) o.push(`\n${k}, ${n} ${d.length}:`, ...d.slice(0, 15).map(s => "  " + sach(s, 200)), ...(d.length > 15 ? [`  và ${d.length - 15} nữa`] : []));
  return o.join("\n");
}

function nap(tep) {
  const st = fs.statSync(tep);
  if (!st.isFile()) throw new Error("không phải tệp thường");
  if (st.size > TRAN.tep) throw new Error(`tệp ${so(st.size)} byte, quá trần ${so(TRAN.tep)}`);
  return fs.readFileSync(tep);
}
module.exports = { soiApp, baoCao, soSanh, baoSoSanh, nap, DAU, NGUONG };

if (require.main === module) {
  const av = process.argv.slice(2), json = av.includes("--json"), tep = av.filter(x => x !== "--json"), ra = r => JSON.stringify(r, (k, v) => v instanceof Set ? [...v] : v instanceof Map ? Object.fromEntries(v) : k === "khoa" ? undefined : v, 1);
  if (!tep.length || tep.length > 2) { console.error("Dùng: node soi-app/soi-app.js app.apk [ban-moi.apk] [--json]"); process.exit(1); }
  try {
    const [x, y] = tep.map(t => soiApp(nap(t))), tl = path.join(__dirname, "ti-le.json");
    if (y) console.log(json ? ra(soSanh(x, y)) : baoSoSanh(x, y, ...tep.map(t => path.basename(t))));
    else console.log(json ? ra(x) : baoCao(x, path.basename(tep[0]), fs.existsSync(tl) ? JSON.parse(fs.readFileSync(tl, "utf8")) : null));
    process.exitCode = x.hong.length || (y && y.hong.length) ? 1 : 0;
  } catch (e) { console.error("Lỗi: " + sach(loi(e), 300)); process.exitCode = 1; }
}
