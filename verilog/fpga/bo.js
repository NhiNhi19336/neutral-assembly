// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Bo đã có sẵn tệp chân. dung-bo.js (dựng tệp nạp) và may-chu.js --bo (nói chuyện với bo) cùng đọc bảng này nên cỡ vỏ không lệch nhau.
// Boards with a pin file. dung-bo.js (bitstream) and may-chu.js --bo (host) both read this table, so the sizes always agree.
"use strict";
module.exports = {
  "colorlight-i5": {
    chip: ["--25k", "--package", "CABGA381", "--speed", "6"],   // LFE5U-25F-6BG381C
    baud: 115200, CPB: 217,                                     // 25 MHz / 115200
    thamSo: { ROM_AW: 12, MEM_AW: 16, VS_AW: 10, CS_AW: 9, FS_AW: 8, NF_AW: 6, TB_AW: 6, TY_AW: 6 },
  },
};
