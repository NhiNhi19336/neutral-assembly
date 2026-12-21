// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
`timescale 1ns/1ps
// Bộ tính i32 của lõi: mạch tổ hợp, nhận mã lệnh WASM, a (số dưới), b (đỉnh ngăn xếp), trả r và mã bẫy.
// Lệnh một ngôi (eqz, clz, ctz, popcnt, extend8_s, extend16_s) chỉ dùng b.
// The i32 unit of the core: combinational, takes the WASM opcode, a (second), b (top), gives r and a trap code.
// Unary ops use b only. Trap 2 = chia cho 0 / divide by zero, 3 = tràn khi chia / division overflow.
module atx_alu (
    input  wire [7:0]  op,
    input  wire [31:0] a,
    input  wire [31:0] b,
    output reg  [31:0] r,
    output reg  [2:0]  trap,
    output wire        unary,
    output wire        known
);
    localparam [31:0] MIN = 32'h8000_0000;
    assign unary = op == 8'h45 || op == 8'h67 || op == 8'h68 || op == 8'h69 || op == 8'hC0 || op == 8'hC1;
    assign known = (op >= 8'h45 && op <= 8'h4F) || (op >= 8'h67 && op <= 8'h78) || op == 8'hC0 || op == 8'hC1;

    // Chia: một bộ chia khôi phục dùng chung cho 4 phép (chia.v), không dùng / và % của Verilog.
    // Division: one restoring divider shared by the 4 ops (chia.v), not Verilog's / and %.
    // Đầu vào bộ chia giữ 0 khi không chia: mạch không đổi trạng thái, mô phỏng nhanh hơn / inputs held at 0 when not dividing
    wire        dv = op >= 8'h6D && op <= 8'h70;
    wire [31:0] cq, cr;
    atx_chia #(32) chia (.a(dv ? a : 32'd0), .b(dv ? b : 32'd0), .sgn(op == 8'h6D || op == 8'h6F), .q(cq), .r(cr));

    integer i;
    reg [5:0] n;
    always @* begin
        r = 32'd0; trap = 3'd0; n = 6'd0;
        case (op)
            8'h45: r = {31'd0, b == 32'd0};                          // i32.eqz
            8'h46: r = {31'd0, a == b};                              // i32.eq
            8'h47: r = {31'd0, a != b};                              // i32.ne
            8'h48: r = {31'd0, $signed(a) <  $signed(b)};            // i32.lt_s
            8'h49: r = {31'd0, a <  b};                              // i32.lt_u
            8'h4A: r = {31'd0, $signed(a) >  $signed(b)};            // i32.gt_s
            8'h4B: r = {31'd0, a >  b};                              // i32.gt_u
            8'h4C: r = {31'd0, $signed(a) <= $signed(b)};            // i32.le_s
            8'h4D: r = {31'd0, a <= b};                              // i32.le_u
            8'h4E: r = {31'd0, $signed(a) >= $signed(b)};            // i32.ge_s
            8'h4F: r = {31'd0, a >= b};                              // i32.ge_u
            8'h67: begin                                             // i32.clz: số bit 0 đầu / leading zeros
                n = 6'd32;
                for (i = 0; i < 32; i = i + 1) if (b[i]) n = 6'd31 - i[5:0];
                r = {26'd0, n};
            end
            8'h68: begin                                             // i32.ctz: số bit 0 cuối / trailing zeros
                n = 6'd32;
                for (i = 31; i >= 0; i = i - 1) if (b[i]) n = i[5:0];
                r = {26'd0, n};
            end
            8'h69: begin                                             // i32.popcnt: số bit 1 / set bits
                for (i = 0; i < 32; i = i + 1) n = n + {5'd0, b[i]};
                r = {26'd0, n};
            end
            8'h6A: r = a + b;                                        // i32.add (theo mô-đun 2^32 / modulo 2^32)
            8'h6B: r = a - b;                                        // i32.sub
            8'h6C: r = a * b;                                        // i32.mul (32 bit thấp / low 32 bits)
            8'h6D: begin                                             // i32.div_s: cắt về 0 / truncate toward zero
                if (b == 32'd0) trap = 3'd2;
`ifndef LOI_CAI_DIV_TRAN                                      // lỗi cài: quên bẫy MIN/-1 / planted: no MIN/-1 trap
                else if (a == MIN && b == 32'hFFFF_FFFF) trap = 3'd3;
`endif
                else r = cq;
            end
            8'h6E: if (b == 32'd0) trap = 3'd2; else r = cq;      // i32.div_u
            8'h6F: begin                                             // i32.rem_s: dấu theo số bị chia / sign of dividend
                if (b == 32'd0) trap = 3'd2;
                else if (b == 32'hFFFF_FFFF) r = 32'd0;              // MIN rem -1 = 0, không bẫy / no trap
                else r = cr;
`ifdef LOI_CAI_REM_S                                                 // lỗi cài: dấu theo số chia / planted: sign of divisor
                if (r != 32'd0 && r[31] != b[31]) r = r + b;
`endif
            end
            8'h70: if (b == 32'd0) trap = 3'd2; else r = cr;      // i32.rem_u
            8'h71: r = a & b;                                        // i32.and
            8'h72: r = a | b;                                        // i32.or
            8'h73: r = a ^ b;                                        // i32.xor
            8'h74: r = a << b[4:0];                                  // i32.shl (số dời lấy mod 32 / shift count mod 32)
            8'h75: r = $signed(a) >>> b[4:0];                        // i32.shr_s
            8'h76: r = a >> b[4:0];                                  // i32.shr_u
            8'h77: r = (a << b[4:0]) | (a >> (6'd32 - {1'b0, b[4:0]}));  // i32.rotl
            8'h78: r = (a >> b[4:0]) | (a << (6'd32 - {1'b0, b[4:0]}));  // i32.rotr
            8'hC0: r = {{24{b[7]}}, b[7:0]};                         // i32.extend8_s
            8'hC1: r = {{16{b[15]}}, b[15:0]};                       // i32.extend16_s
            default: ;
        endcase
    end
endmodule
