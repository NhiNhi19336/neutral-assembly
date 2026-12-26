// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
`timescale 1ns/1ps
// Bộ tính của lõi: mạch tổ hợp, một bộ cho cả i32 lẫn i64. Nhận mã lệnh WASM, a (số dưới), b (đỉnh ngăn xếp), trả r.
// Giá trị i32 có 32 bit cao bằng 0. Lệnh một ngôi cần a = b (lõi đọc đỉnh vào cả hai). Mã khác trả r = a.
// Để nhỏ, cả tập lệnh dùng chung: một bộ cộng (cộng, trừ, so sánh), một hàng logic (and, or, xor, so bằng), một bộ xoay phải
// kèm mặt nạ (dời, xoay, mở rộng dấu, gói). Nhân, chia, đếm bit chạy nhiều nhịp ở chia.v.
// The core's arithmetic unit: combinational, one unit for both i32 and i64. i32 values have the high 32 bits zero. Unary ops
// need a = b (the core reads the top into both). Other opcodes give r = a. To stay small the whole set shares one adder
// (add, sub, compare), one logic row (and, or, xor, equality) and one right-rotator with a mask (shifts, rotates,
// extensions, wrap). Multiply, divide and bit counts take many clocks, in chia.v.
module atx_alu #(parameter W = 64) (
    input  wire [7:0]   op,
    input  wire [W-1:0] a,
    input  wire [W-1:0] b,
    output wire [W-1:0] r
);
    wire w32 = W == 32 || (op <= 8'h78 && op[7:4] != 4'h5) || op == 8'hC0 || op == 8'hC1;   // phép i32 / an i32 op
    localparam [1:0] VA = 2'd1, HOAC = 2'd2, KHAC = 2'd3;    // hàng logic / logic row: and, or, xor
    reg [1:0] lg;
    reg       cong, tru, ss, nho, bang, dao;                 // lấy tổng, trừ; so sánh: nhỏ hơn, bằng, đảo / sum, subtract; compare: lt, eq, invert
    reg       co_dau, trai, xoay;                            // có dấu; dời trái, xoay / signed; left shift, rotate
    reg [5:0] bo;                                            // mở rộng từ 64-bo bit / extend from 64-bo bits
    always @* begin
        lg = 2'd0; {cong, tru, ss, nho, bang, dao, co_dau, trai, xoay} = 9'd0; bo = 6'd0;
        case (op)
            8'h45, 8'h50: begin lg = HOAC; {ss, bang} = 2'b11; end                          // eqz (a = b)
            8'h46, 8'h51: begin lg = KHAC; {ss, bang} = 2'b11; end                          // eq
            8'h47, 8'h52: begin lg = KHAC; {ss, bang, dao} = 3'b111; end                    // ne
            8'h48, 8'h53: {ss, tru, nho, co_dau} = 4'hF;                                    // lt_s
            8'h49, 8'h54: {ss, tru, nho} = 3'b111;                                          // lt_u
            8'h4A, 8'h55: begin lg = KHAC; {ss, tru, nho, bang, dao, co_dau} = 6'h3F; end   // gt_s = !(lt | eq)
            8'h4B, 8'h56: begin lg = KHAC; {ss, tru, nho, bang, dao} = 5'h1F; end           // gt_u
            8'h4C, 8'h57: begin lg = KHAC; {ss, tru, nho, bang, co_dau} = 5'h1F; end        // le_s
            8'h4D, 8'h58: begin lg = KHAC; {ss, tru, nho, bang} = 4'hF; end                 // le_u
            8'h4E, 8'h59: {ss, tru, nho, dao, co_dau} = 5'h1F;                              // ge_s
            8'h4F, 8'h5A: {ss, tru, nho, dao} = 4'hF;                                       // ge_u
            8'h6A, 8'h7C: cong = 1'b1;                                                      // add
            8'h6B, 8'h7D: {cong, tru} = 2'b11;                                              // sub
            8'h71, 8'h83: lg = VA;                                                          // and
            8'h72, 8'h84: lg = HOAC;                                                        // or
            8'h73, 8'h85: lg = KHAC;                                                        // xor
            8'h74, 8'h86: trai = 1'b1;                                                      // shl
            8'h75, 8'h87: co_dau = 1'b1;                                                    // shr_s (shr_u: không cờ / no flag)
            8'h77, 8'h89: {trai, xoay} = 2'b11;                                             // rotl
            8'h78, 8'h8A: xoay = 1'b1;                                                      // rotr
            8'hC0, 8'hC2: begin co_dau = 1'b1; bo = 6'd56; end                              // extend8_s
            8'hC1, 8'hC3: begin co_dau = 1'b1; bo = 6'd48; end                              // extend16_s
            8'hAC, 8'hC4: begin co_dau = 1'b1; bo = 6'd32; end                              // i64.extend_i32_s, extend32_s
            8'hA7:        bo = 6'd32;                                                       // i32.wrap_i64
`ifdef LOI_CAI_I64_MO_RONG                                                                  // lỗi cài: mở rộng có dấu / planted: sign extension
            8'hAD: begin co_dau = 1'b1; bo = 6'd32; end
`else
            8'hAD:        bo = 6'd32;                                                       // i64.extend_i32_u
`endif
            default: ;
        endcase
    end

    // Bộ cộng, hàng logic, so sánh / adder, logic row, comparisons
    wire [W:0]   s  = {1'b0, a} + {1'b0, b ^ {W{tru}}} + tru;            // trừ: s[W] = 1 khi a >= b / sub: s[W] = 1 when a >= b
    wire [W-1:0] l  = lg == VA ? a & b : lg == HOAC ? a | b : lg == KHAC ? a ^ b : {W{1'b0}};
    wire         na = w32 ? a[31] : a[W-1], nb = w32 ? b[31] : b[W-1];
    wire         lt = (co_dau && na != nb) ? na : !s[W];
    wire         kq = ss & (((nho & lt) | (bang & l == 0)) ^ dao);

    // Xoay phải n rồi che: bit i giữ khi i >= c (dời trái) hay 63-i >= c (dời phải, mở rộng), chỗ khác điền dấu.
    // i32: chép đôi 32 bit thấp, số bước lấy mod 32, che thêm 32 bit cao.
    // Rotate right by n, then mask: keep bit i when i >= c (left) or 63-i >= c (right, extension), fill the rest with the
    // sign. i32: the low half is duplicated, counts taken mod 32, the high half masked too.
    wire         dx  = (op >= 8'h74 && op <= 8'h78) || (op >= 8'h86 && op <= 8'h8A);        // dời, xoay / shift, rotate
    wire         nen = !(ss || cong || lg != 0);                         // lấy kết quả bộ xoay / take the rotator's result
`ifdef LOI_CAI_I64_DICH                                                  // lỗi cài: số dời lấy mod 32 / planted: count mod 32
    wire [5:0]   d = dx ? {1'b0, b[4:0]} : 6'd0;
`else
    wire [5:0]   d = dx ? {b[5] & !w32, b[4:0]} : 6'd0;
`endif
    wire [5:0]   n = trai ? 6'd0 - d : d;
    wire [5:0]   c = d | bo | {dx & w32 & !trai, 5'd0};
    wire         fill = nen & co_dau & (bo[4] ? (bo[3] ? a[7] : a[15]) : (bo[5] | w32) ? a[31] : a[W-1]);
    reg  [W-1:0] q;
    integer i;
    always @* begin
        q = a;
        if (dx & w32) q[W-1:W-32] = a[31:0];
        for (i = W == 64 ? 5 : 4; i >= 0; i = i - 1) if (n[i]) q = (q >> (1 << i)) | (q << (W - (1 << i)));
    end
    wire [W-1:0] cao = {W{1'b1}} >> (w32 ? W - 32 : 0);                  // phép i32: 32 bit cao luôn 0 / i32 ops: high half always 0
    // Mặt nạ tách theo byte: byte giữ trọn, byte giữ một phần, phần giữ. / The mask split by byte: whole bytes, the partial byte, its part.
    wire [7:0]   be  = {{4{!(dx & w32)}}, 4'hF} & {8{nen}};
    wire [7:0]   hon   = be & (xoay ? 8'hFF : trai ? 8'hFE << c[5:3] : 8'h7F >> c[5:3]),
                 ngang = be & (trai ? 8'h01 << c[5:3] : 8'h80 >> c[5:3]),
                 le    = trai ? 8'hFF << c[2:0] : 8'hFF >> c[2:0];
    wire [W-1:0] giu;
    generate genvar g; for (g = 0; g < W/8; g = g + 1) begin : byte_
        assign giu[8*g +: 8] = {8{hon[g]}} | ({8{ngang[g]}} & le);
    end endgenerate
    assign r = (q & giu) | ({W{fill}} & cao & ~giu) | (s[W-1:0] & {W{cong}} & cao) | (l & {W{!ss}}) | kq;
endmodule
