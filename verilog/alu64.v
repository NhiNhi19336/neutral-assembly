// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
`timescale 1ns/1ps
// Bộ tính i64 của lõi: mạch tổ hợp, nhận mã lệnh WASM, a (số dưới), b (đỉnh ngăn xếp), trả r 64 bit và mã bẫy.
// Gồm cả phép so sánh i64 (kết quả i32 0/1) và đổi kiểu i32 <-> i64. Lệnh một ngôi chỉ dùng b.
// The i64 unit of the core: combinational, takes the WASM opcode, a (second), b (top), gives a 64-bit r and a trap code.
// Includes the i64 comparisons (i32 result 0/1) and the i32 <-> i64 conversions. Unary ops use b only.
// Bẫy / traps: 2 chia cho 0 / divide by zero, 3 tràn khi chia / division overflow.
module atx_alu64 (
    input  wire [7:0]  op,
    input  wire [63:0] a,
    input  wire [63:0] b,
    output reg  [63:0] r,
    output reg  [2:0]  trap,
    output wire        unary,
    output wire        known
);
    localparam [63:0] MIN = 64'h8000_0000_0000_0000, M1 = 64'hFFFF_FFFF_FFFF_FFFF;
    assign unary = op == 8'h50 || op == 8'h79 || op == 8'h7A || op == 8'h7B || op == 8'hA7 || op == 8'hAC || op == 8'hAD ||
                   op == 8'hC2 || op == 8'hC3 || op == 8'hC4;
    assign known = (op >= 8'h50 && op <= 8'h5A) || (op >= 8'h79 && op <= 8'h8A) || op == 8'hA7 || op == 8'hAC || op == 8'hAD ||
                   (op >= 8'hC2 && op <= 8'hC4);

    // Chia: dùng chung một bộ chia 64 bit cho 4 phép (chia.v) / one 64-bit divider shared by the 4 ops
    // Đầu vào bộ chia giữ 0 khi không chia: mạch không đổi trạng thái, mô phỏng nhanh hơn / inputs held at 0 when not dividing
    wire        dv = op >= 8'h7F && op <= 8'h82;
    wire [63:0] cq, cr;
    atx_chia #(64) chia (.a(dv ? a : 64'd0), .b(dv ? b : 64'd0), .sgn(op == 8'h7F || op == 8'h81), .q(cq), .r(cr));
`ifdef LOI_CAI_I64_DICH                                      // lỗi cài: số dời lấy mod 32 / planted: shift count mod 32
    wire [5:0] s = {1'b0, b[4:0]};
`else
    wire [5:0] s = b[5:0];                                   // số dời lấy mod 64 / shift count mod 64
`endif

    integer i;
    reg [6:0] n;
    always @* begin
        r = 64'd0; trap = 3'd0; n = 7'd0;
        case (op)
            8'h50: r = {63'd0, b == 64'd0};                          // i64.eqz
            8'h51: r = {63'd0, a == b};                              // i64.eq
            8'h52: r = {63'd0, a != b};                              // i64.ne
            8'h53: r = {63'd0, $signed(a) <  $signed(b)};            // i64.lt_s
            8'h54: r = {63'd0, a <  b};                              // i64.lt_u
            8'h55: r = {63'd0, $signed(a) >  $signed(b)};            // i64.gt_s
            8'h56: r = {63'd0, a >  b};                              // i64.gt_u
            8'h57: r = {63'd0, $signed(a) <= $signed(b)};            // i64.le_s
            8'h58: r = {63'd0, a <= b};                              // i64.le_u
            8'h59: r = {63'd0, $signed(a) >= $signed(b)};            // i64.ge_s
            8'h5A: r = {63'd0, a >= b};                              // i64.ge_u
            8'h79: begin                                             // i64.clz
                n = 7'd64;
                for (i = 0; i < 64; i = i + 1) if (b[i]) n = 7'd63 - i[6:0];
                r = {57'd0, n};
            end
            8'h7A: begin                                             // i64.ctz
                n = 7'd64;
                for (i = 63; i >= 0; i = i - 1) if (b[i]) n = i[6:0];
                r = {57'd0, n};
            end
            8'h7B: begin                                             // i64.popcnt
                for (i = 0; i < 64; i = i + 1) n = n + {6'd0, b[i]};
                r = {57'd0, n};
            end
            8'h7C: r = a + b;                                        // i64.add
            8'h7D: r = a - b;                                        // i64.sub
            8'h7E: r = a * b;                                        // i64.mul (64 bit thấp / low 64 bits)
            8'h7F: begin                                             // i64.div_s
                if (b == 64'd0) trap = 3'd2;
`ifndef LOI_CAI_I64_TRAN                                      // lỗi cài: quên bẫy MIN/-1 / planted: no MIN/-1 trap
                else if (a == MIN && b == M1) trap = 3'd3;
`endif
                else r = cq;
            end
            8'h80: if (b == 64'd0) trap = 3'd2; else r = cq;         // i64.div_u
            8'h81: begin                                             // i64.rem_s: MIN rem -1 = 0, không bẫy / no trap
                if (b == 64'd0) trap = 3'd2;
                else if (b == M1) r = 64'd0;
                else r = cr;
            end
            8'h82: if (b == 64'd0) trap = 3'd2; else r = cr;         // i64.rem_u
            8'h83: r = a & b;                                        // i64.and
            8'h84: r = a | b;                                        // i64.or
            8'h85: r = a ^ b;                                        // i64.xor
            8'h86: r = a << s;                                       // i64.shl
            8'h87: r = $signed(a) >>> s;                             // i64.shr_s
            8'h88: r = a >> s;                                       // i64.shr_u
            8'h89: r = (a << s) | (a >> (7'd64 - {1'b0, s}));        // i64.rotl
            8'h8A: r = (a >> s) | (a << (7'd64 - {1'b0, s}));        // i64.rotr
            8'hA7: r = {32'd0, b[31:0]};                             // i32.wrap_i64
            8'hAC: r = {{32{b[31]}}, b[31:0]};                       // i64.extend_i32_s
`ifdef LOI_CAI_I64_MO_RONG                                           // lỗi cài: mở rộng có dấu / planted: sign extension
            8'hAD: r = {{32{b[31]}}, b[31:0]};
`else
            8'hAD: r = {32'd0, b[31:0]};                             // i64.extend_i32_u
`endif
            8'hC2: r = {{56{b[7]}}, b[7:0]};                         // i64.extend8_s
            8'hC3: r = {{48{b[15]}}, b[15:0]};                       // i64.extend16_s
            8'hC4: r = {{32{b[31]}}, b[31:0]};                       // i64.extend32_s
            default: ;
        endcase
    end
endmodule
