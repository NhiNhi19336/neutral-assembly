// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// LEB128: mỗi byte giữ 7 bit, bit cao = "còn byte nữa". Dùng BigInt để đúng cả số 64-bit.
(function (root) {
  "use strict";
  function uleb(n) {
    let v = BigInt(n);
    if (v < 0n) throw new RangeError("LEB128 không dấu không nhận số âm: " + n);
    const out = [];
    do { let b = Number(v & 0x7Fn); v >>= 7n; if (v) b |= 0x80; out.push(b); } while (v);
    return out;
  }
  function sleb(n) {
    let v = BigInt(n);
    const out = [];
    for (;;) {
      const b = Number(v & 0x7Fn); v >>= 7n;          // >> của BigInt là dịch số học (giữ dấu)
      if ((v === 0n && !(b & 0x40)) || (v === -1n && (b & 0x40))) { out.push(b); return out; }
      out.push(b | 0x80);
    }
  }
  // Đọc: trả [giá trị BigInt, vị trí kế tiếp]
  function readUleb(buf, i) {
    let v = 0n, shift = 0n, b;
    do { if (i >= buf.length) throw new RangeError("LEB128 bị cụt"); b = buf[i++]; v |= BigInt(b & 0x7F) << shift; shift += 7n; } while (b & 0x80);
    return [v, i];
  }
  function readSleb(buf, i, bits) {
    let v = 0n, shift = 0n, b;
    do { if (i >= buf.length) throw new RangeError("LEB128 bị cụt"); b = buf[i++]; v |= BigInt(b & 0x7F) << shift; shift += 7n; } while (b & 0x80);
    if (b & 0x40) v -= 1n << shift;
    return [BigInt.asIntN(bits || 64, v), i];
  }
  const api = { uleb, sleb, readUleb, readSleb };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.AtxLeb = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
