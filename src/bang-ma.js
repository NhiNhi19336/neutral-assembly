// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Bảng mã lệnh @: nguồn sự thật duy nhất của tầng thấp.
// Mỗi @N là đúng một byte opcode của WebAssembly (N viết ở hệ thập phân).
// Lệnh có tiền tố viết @P:k = byte tiền tố P rồi số k (LEB128 không dấu). Hiện có P = 252 (0xFC).
// Phạm vi: WebAssembly 1.0 (MVP) và các lệnh thêm ở 2.0, trừ SIMD (tiền tố 253).
// Cột "tên tham chiếu" là tên trong đặc tả WebAssembly, chỉ để đối chiếu, không phải lớp gốc.
//
// Loại toán hạng (imm):
//   bt  = kiểu khối: một byte (64 rỗng, 127..124, 112, 111) hoặc chữ ký "tham số : kết quả" (chỉ số kiểu, s33)
//   lbl = chỉ số nhãn          brt = danh sách nhãn + nhãn mặc định
//   fn  = chỉ số/tên hàm       ci  = chữ ký hàm gọi gián tiếp, rồi chỉ số bảng (mặc định 0)
//   loc = chỉ số biến cục bộ   glb = chỉ số/tên biến toàn cục
//   mem = memarg (căn lề, độ lệch)   z = byte dành riêng 0x00
//   i32/i64/f32/f64 = hằng số
//   rt  = kiểu tham chiếu (112 funcref, 111 externref)   vt = danh sách kiểu (select có kiểu)
//   tbl = chỉ số bảng          tt = bảng đích, bảng nguồn
//   dat = chỉ số dữ liệu       dz = chỉ số dữ liệu + byte 0x00
//   elm = chỉ số phần tử       et = chỉ số phần tử, chỉ số bảng
//   zz  = hai byte dành riêng 0x00
(function (root) {
  "use strict";

  const T = { 127: "i32", 126: "i64", 125: "f32", 124: "f64", 112: "funcref", 111: "externref" };
  const TYPE_CODE = { i32: 127, i64: 126, f32: 125, f64: 124, funcref: 112, externref: 111 };
  const PREFIXES = new Set([0xFC]);

  // [byte, tên tham chiếu, loại toán hạng]
  const RAW = [
    // --- Điều khiển ---
    [0x00, "unreachable"], [0x01, "nop"],
    [0x02, "block", "bt"], [0x03, "loop", "bt"], [0x04, "if", "bt"], [0x05, "else"],
    [0x0B, "end"], [0x0C, "br", "lbl"], [0x0D, "br_if", "lbl"], [0x0E, "br_table", "brt"],
    [0x0F, "return"], [0x10, "call", "fn"], [0x11, "call_indirect", "ci"],
    // --- Tham số ---
    [0x1A, "drop"], [0x1B, "select"],
    // --- Biến ---
    [0x20, "local.get", "loc"], [0x21, "local.set", "loc"], [0x22, "local.tee", "loc"],
    [0x23, "global.get", "glb"], [0x24, "global.set", "glb"],
    // --- Bộ nhớ ---
    [0x28, "i32.load", "mem"], [0x29, "i64.load", "mem"], [0x2A, "f32.load", "mem"], [0x2B, "f64.load", "mem"],
    [0x2C, "i32.load8_s", "mem"], [0x2D, "i32.load8_u", "mem"], [0x2E, "i32.load16_s", "mem"], [0x2F, "i32.load16_u", "mem"],
    [0x30, "i64.load8_s", "mem"], [0x31, "i64.load8_u", "mem"], [0x32, "i64.load16_s", "mem"], [0x33, "i64.load16_u", "mem"],
    [0x34, "i64.load32_s", "mem"], [0x35, "i64.load32_u", "mem"],
    [0x36, "i32.store", "mem"], [0x37, "i64.store", "mem"], [0x38, "f32.store", "mem"], [0x39, "f64.store", "mem"],
    [0x3A, "i32.store8", "mem"], [0x3B, "i32.store16", "mem"],
    [0x3C, "i64.store8", "mem"], [0x3D, "i64.store16", "mem"], [0x3E, "i64.store32", "mem"],
    [0x3F, "memory.size", "z"], [0x40, "memory.grow", "z"],
    // --- Hằng số ---
    [0x41, "i32.const", "i32"], [0x42, "i64.const", "i64"], [0x43, "f32.const", "f32"], [0x44, "f64.const", "f64"],
    // --- So sánh i32 ---
    [0x45, "i32.eqz"], [0x46, "i32.eq"], [0x47, "i32.ne"], [0x48, "i32.lt_s"], [0x49, "i32.lt_u"],
    [0x4A, "i32.gt_s"], [0x4B, "i32.gt_u"], [0x4C, "i32.le_s"], [0x4D, "i32.le_u"], [0x4E, "i32.ge_s"], [0x4F, "i32.ge_u"],
    // --- So sánh i64 ---
    [0x50, "i64.eqz"], [0x51, "i64.eq"], [0x52, "i64.ne"], [0x53, "i64.lt_s"], [0x54, "i64.lt_u"],
    [0x55, "i64.gt_s"], [0x56, "i64.gt_u"], [0x57, "i64.le_s"], [0x58, "i64.le_u"], [0x59, "i64.ge_s"], [0x5A, "i64.ge_u"],
    // --- So sánh f32, f64 ---
    [0x5B, "f32.eq"], [0x5C, "f32.ne"], [0x5D, "f32.lt"], [0x5E, "f32.gt"], [0x5F, "f32.le"], [0x60, "f32.ge"],
    [0x61, "f64.eq"], [0x62, "f64.ne"], [0x63, "f64.lt"], [0x64, "f64.gt"], [0x65, "f64.le"], [0x66, "f64.ge"],
    // --- Số học i32 ---
    [0x67, "i32.clz"], [0x68, "i32.ctz"], [0x69, "i32.popcnt"], [0x6A, "i32.add"], [0x6B, "i32.sub"], [0x6C, "i32.mul"],
    [0x6D, "i32.div_s"], [0x6E, "i32.div_u"], [0x6F, "i32.rem_s"], [0x70, "i32.rem_u"],
    [0x71, "i32.and"], [0x72, "i32.or"], [0x73, "i32.xor"], [0x74, "i32.shl"], [0x75, "i32.shr_s"], [0x76, "i32.shr_u"],
    [0x77, "i32.rotl"], [0x78, "i32.rotr"],
    // --- Số học i64 ---
    [0x79, "i64.clz"], [0x7A, "i64.ctz"], [0x7B, "i64.popcnt"], [0x7C, "i64.add"], [0x7D, "i64.sub"], [0x7E, "i64.mul"],
    [0x7F, "i64.div_s"], [0x80, "i64.div_u"], [0x81, "i64.rem_s"], [0x82, "i64.rem_u"],
    [0x83, "i64.and"], [0x84, "i64.or"], [0x85, "i64.xor"], [0x86, "i64.shl"], [0x87, "i64.shr_s"], [0x88, "i64.shr_u"],
    [0x89, "i64.rotl"], [0x8A, "i64.rotr"],
    // --- Số học f32 ---
    [0x8B, "f32.abs"], [0x8C, "f32.neg"], [0x8D, "f32.ceil"], [0x8E, "f32.floor"], [0x8F, "f32.trunc"], [0x90, "f32.nearest"],
    [0x91, "f32.sqrt"], [0x92, "f32.add"], [0x93, "f32.sub"], [0x94, "f32.mul"], [0x95, "f32.div"],
    [0x96, "f32.min"], [0x97, "f32.max"], [0x98, "f32.copysign"],
    // --- Số học f64 ---
    [0x99, "f64.abs"], [0x9A, "f64.neg"], [0x9B, "f64.ceil"], [0x9C, "f64.floor"], [0x9D, "f64.trunc"], [0x9E, "f64.nearest"],
    [0x9F, "f64.sqrt"], [0xA0, "f64.add"], [0xA1, "f64.sub"], [0xA2, "f64.mul"], [0xA3, "f64.div"],
    [0xA4, "f64.min"], [0xA5, "f64.max"], [0xA6, "f64.copysign"],
    // --- Chuyển kiểu ---
    [0xA7, "i32.wrap_i64"], [0xA8, "i32.trunc_f32_s"], [0xA9, "i32.trunc_f32_u"], [0xAA, "i32.trunc_f64_s"], [0xAB, "i32.trunc_f64_u"],
    [0xAC, "i64.extend_i32_s"], [0xAD, "i64.extend_i32_u"],
    [0xAE, "i64.trunc_f32_s"], [0xAF, "i64.trunc_f32_u"], [0xB0, "i64.trunc_f64_s"], [0xB1, "i64.trunc_f64_u"],
    [0xB2, "f32.convert_i32_s"], [0xB3, "f32.convert_i32_u"], [0xB4, "f32.convert_i64_s"], [0xB5, "f32.convert_i64_u"],
    [0xB6, "f32.demote_f64"],
    [0xB7, "f64.convert_i32_s"], [0xB8, "f64.convert_i32_u"], [0xB9, "f64.convert_i64_s"], [0xBA, "f64.convert_i64_u"],
    [0xBB, "f64.promote_f32"],
    [0xBC, "i32.reinterpret_f32"], [0xBD, "i64.reinterpret_f64"], [0xBE, "f32.reinterpret_i32"], [0xBF, "f64.reinterpret_i64"],
    // ===== Thêm ở WebAssembly 2.0 (trừ SIMD) =====
    // --- Nới dấu (sign extension) ---
    [0xC0, "i32.extend8_s"], [0xC1, "i32.extend16_s"], [0xC2, "i64.extend8_s"], [0xC3, "i64.extend16_s"], [0xC4, "i64.extend32_s"],
    // --- Tham chiếu ---
    [0xD0, "ref.null", "rt"], [0xD1, "ref.is_null"], [0xD2, "ref.func", "fn"],
    // --- select có kiểu, bảng ---
    [0x1C, "select", "vt"], [0x25, "table.get", "tbl"], [0x26, "table.set", "tbl"],
    // --- Tiền tố 252 (0xFC): đổi kiểu bão hòa ---
    [0xFC, 0, "i32.trunc_sat_f32_s"], [0xFC, 1, "i32.trunc_sat_f32_u"], [0xFC, 2, "i32.trunc_sat_f64_s"], [0xFC, 3, "i32.trunc_sat_f64_u"],
    [0xFC, 4, "i64.trunc_sat_f32_s"], [0xFC, 5, "i64.trunc_sat_f32_u"], [0xFC, 6, "i64.trunc_sat_f64_s"], [0xFC, 7, "i64.trunc_sat_f64_u"],
    // --- Tiền tố 252: bộ nhớ khối, bảng ---
    [0xFC, 8, "memory.init", "dz"], [0xFC, 9, "data.drop", "dat"], [0xFC, 10, "memory.copy", "zz"], [0xFC, 11, "memory.fill", "z"],
    [0xFC, 12, "table.init", "et"], [0xFC, 13, "elem.drop", "elm"], [0xFC, 14, "table.copy", "tt"],
    [0xFC, 15, "table.grow", "tbl"], [0xFC, 16, "table.size", "tbl"], [0xFC, 17, "table.fill", "tbl"],
  ];

  // ---- Nghĩa tiếng Việt (mô tả, không phải từ khóa) ----
  const STEM_VI = {
    eqz: "bằng 0 thì ra 1, khác thì ra 0", eq: "bằng nhau", ne: "khác nhau",
    lt_s: "nhỏ hơn (có dấu)", lt_u: "nhỏ hơn (không dấu)", gt_s: "lớn hơn (có dấu)", gt_u: "lớn hơn (không dấu)",
    le_s: "nhỏ hơn hoặc bằng (có dấu)", le_u: "nhỏ hơn hoặc bằng (không dấu)",
    ge_s: "lớn hơn hoặc bằng (có dấu)", ge_u: "lớn hơn hoặc bằng (không dấu)",
    lt: "nhỏ hơn", gt: "lớn hơn", le: "nhỏ hơn hoặc bằng", ge: "lớn hơn hoặc bằng",
    clz: "đếm số bit 0 đầu", ctz: "đếm số bit 0 cuối", popcnt: "đếm số bit 1",
    add: "cộng", sub: "trừ", mul: "nhân", div_s: "chia (có dấu)", div_u: "chia (không dấu)", div: "chia",
    rem_s: "lấy dư (có dấu)", rem_u: "lấy dư (không dấu)",
    and: "VÀ từng bit", or: "HOẶC từng bit", xor: "HOẶC LOẠI TRỪ từng bit",
    shl: "dịch bit sang trái", shr_s: "dịch bit sang phải (giữ dấu)", shr_u: "dịch bit sang phải (điền 0)",
    rotl: "xoay bit sang trái", rotr: "xoay bit sang phải",
    abs: "giá trị tuyệt đối", neg: "đổi dấu", ceil: "làm tròn lên", floor: "làm tròn xuống",
    trunc: "bỏ phần thập phân", nearest: "làm tròn tới số nguyên gần nhất (hòa về chẵn)", sqrt: "căn bậc hai",
    min: "số nhỏ hơn", max: "số lớn hơn", copysign: "lấy độ lớn của số thứ nhất, dấu của số thứ hai",
  };
  const FIXED_VI = {
    unreachable: "dừng ngay, báo lỗi (bẫy)", nop: "không làm gì",
    block: "mở khối; nhảy tới nhãn của khối = ra khỏi khối", loop: "mở vòng lặp; nhảy tới nhãn của vòng = quay lại đầu vòng",
    if: "lấy số trên đỉnh: khác 0 thì chạy nhánh đầu", else: "bắt đầu nhánh còn lại của @4", end: "đóng khối, vòng, nhánh hoặc thân hàm",
    br: "nhảy tới nhãn thứ n tính từ khối trong cùng", br_if: "lấy số trên đỉnh: khác 0 thì nhảy tới nhãn n",
    br_table: "nhảy theo bảng: chỉ số trên đỉnh chọn nhãn, ngoài bảng thì dùng nhãn mặc định",
    return: "trả về từ hàm", call: "gọi hàm theo chỉ số", call_indirect: "gọi hàm qua bảng, kiểm tra chữ ký lúc chạy",
    drop: "bỏ giá trị trên đỉnh", select: "lấy điều kiện trên đỉnh: khác 0 chọn giá trị thứ nhất, bằng 0 chọn giá trị thứ hai",
    "local.get": "đọc biến cục bộ (tham số là các biến đầu tiên)", "local.set": "ghi đỉnh vào biến cục bộ",
    "local.tee": "ghi đỉnh vào biến cục bộ và giữ lại trên ngăn xếp",
    "global.get": "đọc biến toàn cục", "global.set": "ghi đỉnh vào biến toàn cục (biến phải cho phép đổi)",
    "memory.size": "số trang bộ nhớ hiện có (1 trang = 65536 byte)", "memory.grow": "nới bộ nhớ thêm n trang, trả số trang cũ hoặc -1",
    "i32.wrap_i64": "cắt số 64-bit lấy 32 bit thấp",
    "i64.extend_i32_s": "nới số 32-bit thành 64-bit (giữ dấu)", "i64.extend_i32_u": "nới số 32-bit thành 64-bit (điền 0)",
    "f32.demote_f64": "hạ số thực 64-bit xuống 32-bit", "f64.promote_f32": "nâng số thực 32-bit lên 64-bit",
    "ref.null": "nạp tham chiếu rỗng của kiểu đã cho", "ref.is_null": "tham chiếu rỗng thì ra 1, không thì ra 0",
    "ref.func": "nạp tham chiếu tới hàm (hàm phải được khai báo ngoài thân hàm, ví dụ trong @0:9 hay được xuất)",
    "table.get": "đọc ô của bảng", "table.set": "ghi tham chiếu vào ô của bảng",
    "table.size": "số ô hiện có của bảng", "table.grow": "nới bảng thêm n ô điền sẵn một tham chiếu, trả số ô cũ hoặc -1",
    "table.fill": "điền một tham chiếu vào n ô liên tiếp của bảng",
    "table.init": "chép n tham chiếu từ một đoạn phần tử vào bảng", "elem.drop": "bỏ một đoạn phần tử, không dùng được nữa",
    "table.copy": "chép n ô từ bảng nguồn sang bảng đích (cho phép chồng lấn)",
    "memory.init": "chép n byte từ một đoạn dữ liệu vào bộ nhớ", "data.drop": "bỏ một đoạn dữ liệu, không dùng được nữa",
    "memory.copy": "chép n byte trong bộ nhớ (cho phép chồng lấn)", "memory.fill": "điền một byte vào n byte liên tiếp của bộ nhớ",
  };
  // Ngăn xếp cố định của các lệnh mới (lệnh phụ thuộc kiểu bảng thì để trống, như local.get)
  const FIXED_STACK = {
    "ref.is_null": null, "ref.null": null, "ref.func": [[], ["funcref"]],
    "memory.init": [["i32", "i32", "i32"], []], "memory.copy": [["i32", "i32", "i32"], []], "memory.fill": [["i32", "i32", "i32"], []],
    "data.drop": [[], []], "elem.drop": [[], []], "table.init": [["i32", "i32", "i32"], []], "table.copy": [["i32", "i32", "i32"], []],
    "table.size": [[], ["i32"]],
  };

  const NATURAL_ALIGN = { 8: 0, 16: 1, 32: 2, 64: 3 };
  const bitsOf = t => (t === "i64" || t === "f64") ? 64 : 32;

  const hex2 = n => n.toString(16).toUpperCase().padStart(2, "0");
  function describe(name, byte, sub) {
    const [ty, op] = name.split(".");
    const pre = sub !== undefined;
    const e = { code: byte, at: "@" + byte + (pre ? ":" + sub : ""), key: String(byte) + (pre ? ":" + sub : ""),
                hex: "0x" + hex2(byte) + (pre ? " " + hex2(sub) : ""), ref: name };
    if (pre) e.sub = sub;
    if (FIXED_VI[name]) e.vi = FIXED_VI[name];
    if (byte === 0x1C) e.vi = FIXED_VI.select + " (ghi rõ kiểu, bắt buộc với kiểu tham chiếu)";
    if (name in FIXED_STACK) { const st = FIXED_STACK[name]; if (st) { e.pop = st[0]; e.push = st[1]; } return e; }
    if (!op || ty === "table" || ty === "ref") return e;
    let m;
    if ((m = op.match(/^extend(8|16|32)_s$/))) { e.pop = [ty]; e.push = [ty]; e.vi = `lấy ${m[1]} bit thấp, nới dấu ra đủ ${bitsOf(ty)} bit`; }
    else if ((m = op.match(/^trunc_sat_(f32|f64)_([su])$/))) {
      e.pop = [m[1]]; e.push = [ty];
      e.vi = `cắt phần thập phân của ${m[1]} thành ${ty} ${m[2] === "s" ? "(có dấu)" : "(không dấu)"}; vượt khoảng thì lấy giá trị biên, NaN ra 0, không bẫy`;
    }
    else if (op === "const") { e.pop = []; e.push = [ty]; e.vi = `nạp hằng số ${ty}`; }
    else if ((m = op.match(/^load(8|16|32)?(_[su])?$/))) {
      const size = m[1] ? +m[1] : bitsOf(ty);
      e.pop = ["i32"]; e.push = [ty]; e.align = NATURAL_ALIGN[size]; e.bytes = size / 8;
      e.vi = `đọc ${size / 8} byte từ bộ nhớ thành ${ty}` + (m[2] === "_s" ? " (giữ dấu)" : m[2] === "_u" ? " (điền 0)" : "");
    } else if ((m = op.match(/^store(8|16|32)?$/))) {
      const size = m[1] ? +m[1] : bitsOf(ty);
      e.pop = ["i32", ty]; e.push = []; e.align = NATURAL_ALIGN[size]; e.bytes = size / 8;
      e.vi = `ghi ${size / 8} byte thấp của ${ty} vào bộ nhớ`;
    } else if (ty === "memory") { e.pop = op === "grow" ? ["i32"] : []; e.push = ["i32"]; }
    else if (ty === "local" || ty === "global") { /* tuỳ kiểu biến */ }
    else if ((m = op.match(/_(i32|i64|f32|f64)(_[su])?$/))) {           // chuyển kiểu
      e.pop = [m[1]]; e.push = [ty];
      if (!e.vi) {
        const kind = op.split("_")[0];
        const sign = m[2] === "_s" ? " (có dấu)" : m[2] === "_u" ? " (không dấu)" : "";
        e.vi = { trunc: `cắt phần thập phân của ${m[1]} thành ${ty}${sign}`, convert: `đổi ${m[1]}${sign} thành số thực ${ty}`,
                 reinterpret: `giữ nguyên 32/64 bit, đọc lại ${m[1]} như ${ty}` }[kind];
      }
    } else if (op === "eqz") { e.pop = [ty]; e.push = ["i32"]; e.vi = STEM_VI.eqz; }
    else if (/^(eq|ne|lt|gt|le|ge)(_[su])?$/.test(op)) { e.pop = [ty, ty]; e.push = ["i32"]; e.vi = "so sánh " + STEM_VI[op] + ": đúng ra 1, sai ra 0"; }
    else if (/^(clz|ctz|popcnt|abs|neg|ceil|floor|trunc|nearest|sqrt)$/.test(op)) { e.pop = [ty]; e.push = [ty]; e.vi = STEM_VI[op]; }
    else { e.pop = [ty, ty]; e.push = [ty]; e.vi = STEM_VI[op]; }
    if (!e.vi) throw new Error("Thiếu nghĩa cho " + name);
    return e;
  }

  const OPS = RAW.map(r => {
    const pre = PREFIXES.has(r[0]);
    const [byte, sub, name, imm] = pre ? r : [r[0], undefined, r[1], r[2]];
    return Object.assign(describe(name, byte, sub), { imm: imm || null });
  });
  // BY_CODE: lệnh một byte, khóa là số. BY_KEY: mọi lệnh, khóa "106" hay "252:8".
  const BY_CODE = new Map(OPS.filter(o => o.sub === undefined).map(o => [o.code, o]));
  const BY_KEY = new Map(OPS.map(o => [o.key, o]));
  if (BY_KEY.size !== OPS.length) throw new Error("Bảng mã có khóa trùng");
  for (const p of PREFIXES) if (BY_CODE.has(p)) throw new Error("Byte tiền tố trùng với lệnh một byte");

  const api = { OPS, BY_CODE, BY_KEY, PREFIXES, T, TYPE_CODE, BLOCK_EMPTY: 64 };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.AtxBangMa = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
