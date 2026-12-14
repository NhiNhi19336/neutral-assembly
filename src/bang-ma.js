// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Bảng mã lệnh @: nguồn sự thật duy nhất của tầng thấp.
// Mỗi @N là đúng một byte opcode của WebAssembly (N viết ở hệ thập phân).
// Lệnh có tiền tố viết @P:k = byte tiền tố P rồi số k (LEB128 không dấu): P = 252 (0xFC) hoặc 253 (0xFD, SIMD).
// Phạm vi: trọn WebAssembly 2.0, cả SIMD. Tệp này không chứa chữ của tiếng nào ngoài chú thích.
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

  const T = { 127: "i32", 126: "i64", 125: "f32", 124: "f64", 123: "v128", 112: "funcref", 111: "externref" };
  const TYPE_CODE = { i32: 127, i64: 126, f32: 125, f64: 124, v128: 123, funcref: 112, externref: 111 };
  const PREFIXES = new Set([0xFC, 0xFD]);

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
    // --- Tiền tố 253 (0xFD): SIMD 128-bit, xếp theo số k (sinh từ bản trích đặc tả, rồi kiểm lại bằng tools/doi-chieu-dac-ta.js) ---
    [0xFD, 0, "v128.load", "mem"], [0xFD, 1, "v128.load8x8_s", "mem"], [0xFD, 2, "v128.load8x8_u", "mem"], [0xFD, 3, "v128.load16x4_s", "mem"],
    [0xFD, 4, "v128.load16x4_u", "mem"], [0xFD, 5, "v128.load32x2_s", "mem"], [0xFD, 6, "v128.load32x2_u", "mem"], [0xFD, 7, "v128.load8_splat", "mem"],
    [0xFD, 8, "v128.load16_splat", "mem"], [0xFD, 9, "v128.load32_splat", "mem"], [0xFD, 10, "v128.load64_splat", "mem"],
    [0xFD, 11, "v128.store", "mem"], [0xFD, 12, "v128.const", "v16"], [0xFD, 13, "i8x16.shuffle", "shf"], [0xFD, 14, "i8x16.swizzle"],
    [0xFD, 15, "i8x16.splat"], [0xFD, 16, "i16x8.splat"], [0xFD, 17, "i32x4.splat"], [0xFD, 18, "i64x2.splat"], [0xFD, 19, "f32x4.splat"],
    [0xFD, 20, "f64x2.splat"], [0xFD, 21, "i8x16.extract_lane_s", "ln"], [0xFD, 22, "i8x16.extract_lane_u", "ln"], [0xFD, 23, "i8x16.replace_lane", "ln"],
    [0xFD, 24, "i16x8.extract_lane_s", "ln"], [0xFD, 25, "i16x8.extract_lane_u", "ln"], [0xFD, 26, "i16x8.replace_lane", "ln"],
    [0xFD, 27, "i32x4.extract_lane", "ln"], [0xFD, 28, "i32x4.replace_lane", "ln"], [0xFD, 29, "i64x2.extract_lane", "ln"],
    [0xFD, 30, "i64x2.replace_lane", "ln"], [0xFD, 31, "f32x4.extract_lane", "ln"], [0xFD, 32, "f32x4.replace_lane", "ln"],
    [0xFD, 33, "f64x2.extract_lane", "ln"], [0xFD, 34, "f64x2.replace_lane", "ln"], [0xFD, 35, "i8x16.eq"], [0xFD, 36, "i8x16.ne"],
    [0xFD, 37, "i8x16.lt_s"], [0xFD, 38, "i8x16.lt_u"], [0xFD, 39, "i8x16.gt_s"], [0xFD, 40, "i8x16.gt_u"], [0xFD, 41, "i8x16.le_s"],
    [0xFD, 42, "i8x16.le_u"], [0xFD, 43, "i8x16.ge_s"], [0xFD, 44, "i8x16.ge_u"], [0xFD, 45, "i16x8.eq"], [0xFD, 46, "i16x8.ne"],
    [0xFD, 47, "i16x8.lt_s"], [0xFD, 48, "i16x8.lt_u"], [0xFD, 49, "i16x8.gt_s"], [0xFD, 50, "i16x8.gt_u"], [0xFD, 51, "i16x8.le_s"],
    [0xFD, 52, "i16x8.le_u"], [0xFD, 53, "i16x8.ge_s"], [0xFD, 54, "i16x8.ge_u"], [0xFD, 55, "i32x4.eq"], [0xFD, 56, "i32x4.ne"],
    [0xFD, 57, "i32x4.lt_s"], [0xFD, 58, "i32x4.lt_u"], [0xFD, 59, "i32x4.gt_s"], [0xFD, 60, "i32x4.gt_u"], [0xFD, 61, "i32x4.le_s"],
    [0xFD, 62, "i32x4.le_u"], [0xFD, 63, "i32x4.ge_s"], [0xFD, 64, "i32x4.ge_u"], [0xFD, 65, "f32x4.eq"], [0xFD, 66, "f32x4.ne"],
    [0xFD, 67, "f32x4.lt"], [0xFD, 68, "f32x4.gt"], [0xFD, 69, "f32x4.le"], [0xFD, 70, "f32x4.ge"], [0xFD, 71, "f64x2.eq"],
    [0xFD, 72, "f64x2.ne"], [0xFD, 73, "f64x2.lt"], [0xFD, 74, "f64x2.gt"], [0xFD, 75, "f64x2.le"], [0xFD, 76, "f64x2.ge"],
    [0xFD, 77, "v128.not"], [0xFD, 78, "v128.and"], [0xFD, 79, "v128.andnot"], [0xFD, 80, "v128.or"], [0xFD, 81, "v128.xor"],
    [0xFD, 82, "v128.bitselect"], [0xFD, 83, "v128.any_true"], [0xFD, 84, "v128.load8_lane", "ml"], [0xFD, 85, "v128.load16_lane", "ml"],
    [0xFD, 86, "v128.load32_lane", "ml"], [0xFD, 87, "v128.load64_lane", "ml"], [0xFD, 88, "v128.store8_lane", "ml"],
    [0xFD, 89, "v128.store16_lane", "ml"], [0xFD, 90, "v128.store32_lane", "ml"], [0xFD, 91, "v128.store64_lane", "ml"],
    [0xFD, 92, "v128.load32_zero", "mem"], [0xFD, 93, "v128.load64_zero", "mem"], [0xFD, 94, "f32x4.demote_f64x2_zero"],
    [0xFD, 95, "f64x2.promote_low_f32x4"], [0xFD, 96, "i8x16.abs"], [0xFD, 97, "i8x16.neg"], [0xFD, 98, "i8x16.popcnt"],
    [0xFD, 99, "i8x16.all_true"], [0xFD, 100, "i8x16.bitmask"], [0xFD, 101, "i8x16.narrow_i16x8_s"], [0xFD, 102, "i8x16.narrow_i16x8_u"],
    [0xFD, 103, "f32x4.ceil"], [0xFD, 104, "f32x4.floor"], [0xFD, 105, "f32x4.trunc"], [0xFD, 106, "f32x4.nearest"],
    [0xFD, 107, "i8x16.shl"], [0xFD, 108, "i8x16.shr_s"], [0xFD, 109, "i8x16.shr_u"], [0xFD, 110, "i8x16.add"], [0xFD, 111, "i8x16.add_sat_s"],
    [0xFD, 112, "i8x16.add_sat_u"], [0xFD, 113, "i8x16.sub"], [0xFD, 114, "i8x16.sub_sat_s"], [0xFD, 115, "i8x16.sub_sat_u"],
    [0xFD, 116, "f64x2.ceil"], [0xFD, 117, "f64x2.floor"], [0xFD, 118, "i8x16.min_s"], [0xFD, 119, "i8x16.min_u"], [0xFD, 120, "i8x16.max_s"],
    [0xFD, 121, "i8x16.max_u"], [0xFD, 122, "f64x2.trunc"], [0xFD, 123, "i8x16.avgr_u"], [0xFD, 124, "i16x8.extadd_pairwise_i8x16_s"],
    [0xFD, 125, "i16x8.extadd_pairwise_i8x16_u"], [0xFD, 126, "i32x4.extadd_pairwise_i16x8_s"], [0xFD, 127, "i32x4.extadd_pairwise_i16x8_u"],
    [0xFD, 128, "i16x8.abs"], [0xFD, 129, "i16x8.neg"], [0xFD, 130, "i16x8.q15mulr_sat_s"], [0xFD, 131, "i16x8.all_true"],
    [0xFD, 132, "i16x8.bitmask"], [0xFD, 133, "i16x8.narrow_i32x4_s"], [0xFD, 134, "i16x8.narrow_i32x4_u"], [0xFD, 135, "i16x8.extend_low_i8x16_s"],
    [0xFD, 136, "i16x8.extend_high_i8x16_s"], [0xFD, 137, "i16x8.extend_low_i8x16_u"], [0xFD, 138, "i16x8.extend_high_i8x16_u"],
    [0xFD, 139, "i16x8.shl"], [0xFD, 140, "i16x8.shr_s"], [0xFD, 141, "i16x8.shr_u"], [0xFD, 142, "i16x8.add"], [0xFD, 143, "i16x8.add_sat_s"],
    [0xFD, 144, "i16x8.add_sat_u"], [0xFD, 145, "i16x8.sub"], [0xFD, 146, "i16x8.sub_sat_s"], [0xFD, 147, "i16x8.sub_sat_u"],
    [0xFD, 148, "f64x2.nearest"], [0xFD, 149, "i16x8.mul"], [0xFD, 150, "i16x8.min_s"], [0xFD, 151, "i16x8.min_u"], [0xFD, 152, "i16x8.max_s"],
    [0xFD, 153, "i16x8.max_u"], [0xFD, 155, "i16x8.avgr_u"], [0xFD, 156, "i16x8.extmul_low_i8x16_s"], [0xFD, 157, "i16x8.extmul_high_i8x16_s"],
    [0xFD, 158, "i16x8.extmul_low_i8x16_u"], [0xFD, 159, "i16x8.extmul_high_i8x16_u"], [0xFD, 160, "i32x4.abs"], [0xFD, 161, "i32x4.neg"],
    [0xFD, 163, "i32x4.all_true"], [0xFD, 164, "i32x4.bitmask"], [0xFD, 167, "i32x4.extend_low_i16x8_s"], [0xFD, 168, "i32x4.extend_high_i16x8_s"],
    [0xFD, 169, "i32x4.extend_low_i16x8_u"], [0xFD, 170, "i32x4.extend_high_i16x8_u"], [0xFD, 171, "i32x4.shl"], [0xFD, 172, "i32x4.shr_s"],
    [0xFD, 173, "i32x4.shr_u"], [0xFD, 174, "i32x4.add"], [0xFD, 177, "i32x4.sub"], [0xFD, 181, "i32x4.mul"], [0xFD, 182, "i32x4.min_s"],
    [0xFD, 183, "i32x4.min_u"], [0xFD, 184, "i32x4.max_s"], [0xFD, 185, "i32x4.max_u"], [0xFD, 186, "i32x4.dot_i16x8_s"],
    [0xFD, 188, "i32x4.extmul_low_i16x8_s"], [0xFD, 189, "i32x4.extmul_high_i16x8_s"], [0xFD, 190, "i32x4.extmul_low_i16x8_u"],
    [0xFD, 191, "i32x4.extmul_high_i16x8_u"], [0xFD, 192, "i64x2.abs"], [0xFD, 193, "i64x2.neg"], [0xFD, 195, "i64x2.all_true"],
    [0xFD, 196, "i64x2.bitmask"], [0xFD, 199, "i64x2.extend_low_i32x4_s"], [0xFD, 200, "i64x2.extend_high_i32x4_s"],
    [0xFD, 201, "i64x2.extend_low_i32x4_u"], [0xFD, 202, "i64x2.extend_high_i32x4_u"], [0xFD, 203, "i64x2.shl"], [0xFD, 204, "i64x2.shr_s"],
    [0xFD, 205, "i64x2.shr_u"], [0xFD, 206, "i64x2.add"], [0xFD, 209, "i64x2.sub"], [0xFD, 213, "i64x2.mul"], [0xFD, 214, "i64x2.eq"],
    [0xFD, 215, "i64x2.ne"], [0xFD, 216, "i64x2.lt_s"], [0xFD, 217, "i64x2.gt_s"], [0xFD, 218, "i64x2.le_s"], [0xFD, 219, "i64x2.ge_s"],
    [0xFD, 220, "i64x2.extmul_low_i32x4_s"], [0xFD, 221, "i64x2.extmul_high_i32x4_s"], [0xFD, 222, "i64x2.extmul_low_i32x4_u"],
    [0xFD, 223, "i64x2.extmul_high_i32x4_u"], [0xFD, 224, "f32x4.abs"], [0xFD, 225, "f32x4.neg"], [0xFD, 227, "f32x4.sqrt"],
    [0xFD, 228, "f32x4.add"], [0xFD, 229, "f32x4.sub"], [0xFD, 230, "f32x4.mul"], [0xFD, 231, "f32x4.div"], [0xFD, 232, "f32x4.min"],
    [0xFD, 233, "f32x4.max"], [0xFD, 234, "f32x4.pmin"], [0xFD, 235, "f32x4.pmax"], [0xFD, 236, "f64x2.abs"], [0xFD, 237, "f64x2.neg"],
    [0xFD, 239, "f64x2.sqrt"], [0xFD, 240, "f64x2.add"], [0xFD, 241, "f64x2.sub"], [0xFD, 242, "f64x2.mul"], [0xFD, 243, "f64x2.div"],
    [0xFD, 244, "f64x2.min"], [0xFD, 245, "f64x2.max"], [0xFD, 246, "f64x2.pmin"], [0xFD, 247, "f64x2.pmax"], [0xFD, 248, "i32x4.trunc_sat_f32x4_s"],
    [0xFD, 249, "i32x4.trunc_sat_f32x4_u"], [0xFD, 250, "f32x4.convert_i32x4_s"], [0xFD, 251, "f32x4.convert_i32x4_u"],
    [0xFD, 252, "i32x4.trunc_sat_f64x2_s_zero"], [0xFD, 253, "i32x4.trunc_sat_f64x2_u_zero"], [0xFD, 254, "f64x2.convert_low_i32x4_s"],
    [0xFD, 255, "f64x2.convert_low_i32x4_u"],
  ];

  // Lời giải thích nghĩa theo từng tiếng không nằm ở đây: lõi chỉ có số và chữ ký ngăn xếp.
  // Bản tiếng Việt ở giai-thich/vi.json (khóa = cột key, ví dụ "106", "252:8", "253:174").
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
  const ulebHex = n => { const o = []; do { let b = n & 0x7F; n >>>= 7; if (n) b |= 0x80; o.push(hex2(b)); } while (n); return o.join(" "); };

  // ---- SIMD (tiền tố 253): chữ ký và nghĩa suy từ tên, rồi được V8 kiểm từng lệnh trong bài thử ----
  const SHAPE = { i8x16: [16, "i32", 8], i16x8: [8, "i32", 16], i32x4: [4, "i32", 32], i64x2: [2, "i64", 64], f32x4: [4, "f32", 32], f64x2: [2, "f64", 64] };
  const SIMD_UNARY = /^(not|abs|neg|popcnt|sqrt|ceil|floor|trunc|nearest|extend_|extadd_pairwise_|convert_|demote_|promote_)/;
  function describeSimd(e, name) {
    const [sh, op] = name.split(".");
    const S = SHAPE[sh];
    let m;
    const V = "v128";
    if (sh === "v128" && (m = op.match(/^load(8x8|16x4|32x2)_([su])$/))) { e.pop = ["i32"]; e.push = [V]; e.align = 3; e.bytes = 8; }
    else if (sh === "v128" && (m = op.match(/^load(8|16|32|64)_(splat|zero)$/))) { const n = +m[1]; e.pop = ["i32"]; e.push = [V]; e.align = NATURAL_ALIGN[n]; e.bytes = n / 8; }
    else if (sh === "v128" && (m = op.match(/^(load|store)(8|16|32|64)_lane$/))) {
      const n = +m[2]; e.align = NATURAL_ALIGN[n]; e.bytes = n / 8; e.lanes = 128 / n;
      e.pop = ["i32", V]; e.push = m[1] === "load" ? [V] : [];
    } else if (name === "v128.load") { e.pop = ["i32"]; e.push = [V]; e.align = 4; e.bytes = 16; }
    else if (name === "v128.store") { e.pop = ["i32", V]; e.push = []; e.align = 4; e.bytes = 16; }
    else if (name === "v128.const") { e.pop = []; e.push = [V]; }
    else if (name === "i8x16.shuffle" || name === "i8x16.swizzle") { e.pop = [V, V]; e.push = [V]; }
    else if (name === "v128.bitselect") { e.pop = [V, V, V]; e.push = [V]; }
    else if (op === "splat") { e.pop = [S[1]]; e.push = [V]; }
    else if (/^extract_lane/.test(op)) { e.pop = [V]; e.push = [S[1]]; e.lanes = S[0]; }
    else if (op === "replace_lane") { e.pop = [V, S[1]]; e.push = [V]; e.lanes = S[0]; }
    else if (/^(any_true|all_true|bitmask)$/.test(op)) { e.pop = [V]; e.push = ["i32"]; }
    else if (/^(shl|shr_s|shr_u)$/.test(op)) { e.pop = [V, "i32"]; e.push = [V]; }
    else if (SIMD_UNARY.test(op)) { e.pop = [V]; e.push = [V]; }
    else { e.pop = [V, V]; e.push = [V]; }                          // extmul, narrow, so sánh, phép hai ngôi
    if (!S && sh !== "v128") throw new Error("Không rõ dạng làn của " + name);
    return e;
  }
  function describe(name, byte, sub) {
    const [ty, op] = name.split(".");
    const pre = sub !== undefined;
    const e = { code: byte, at: "@" + byte + (pre ? ":" + sub : ""), key: String(byte) + (pre ? ":" + sub : ""),
                hex: "0x" + hex2(byte) + (pre ? " " + ulebHex(sub) : ""), ref: name };
    if (pre) e.sub = sub;
    if (byte === 0xFD) return describeSimd(e, name);
    if (name in FIXED_STACK) { const st = FIXED_STACK[name]; if (st) { e.pop = st[0]; e.push = st[1]; } return e; }
    if (!op || ty === "table" || ty === "ref") return e;
    let m;
    if ((m = op.match(/^extend(8|16|32)_s$/))) { e.pop = [ty]; e.push = [ty]; }
    else if ((m = op.match(/^trunc_sat_(f32|f64)_([su])$/))) { e.pop = [m[1]]; e.push = [ty]; }
    else if (op === "const") { e.pop = []; e.push = [ty]; }
    else if ((m = op.match(/^load(8|16|32)?(_[su])?$/))) {
      const size = m[1] ? +m[1] : bitsOf(ty);
      e.pop = ["i32"]; e.push = [ty]; e.align = NATURAL_ALIGN[size]; e.bytes = size / 8;
    } else if ((m = op.match(/^store(8|16|32)?$/))) {
      const size = m[1] ? +m[1] : bitsOf(ty);
      e.pop = ["i32", ty]; e.push = []; e.align = NATURAL_ALIGN[size]; e.bytes = size / 8;
    } else if (ty === "memory") { e.pop = op === "grow" ? ["i32"] : []; e.push = ["i32"]; }
    else if (ty === "local" || ty === "global") { /* tuỳ kiểu biến */ }
    else if ((m = op.match(/_(i32|i64|f32|f64)(_[su])?$/))) { e.pop = [m[1]]; e.push = [ty]; }   // chuyển kiểu
    else if (op === "eqz") { e.pop = [ty]; e.push = ["i32"]; }
    else if (/^(eq|ne|lt|gt|le|ge)(_[su])?$/.test(op)) { e.pop = [ty, ty]; e.push = ["i32"]; }
    else if (/^(clz|ctz|popcnt|abs|neg|ceil|floor|trunc|nearest|sqrt)$/.test(op)) { e.pop = [ty]; e.push = [ty]; }
    else { e.pop = [ty, ty]; e.push = [ty]; }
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
