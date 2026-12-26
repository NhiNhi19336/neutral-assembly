// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Đỉnh cho Colorlight i5: vỏ UART, thêm đèn nháy khoảng 0,75 lần mỗi giây để biết tệp nạp đang chạy.
// Top for the Colorlight i5: the UART wrapper plus an LED blinking at about 0.75 Hz to show the bitstream is alive.
`timescale 1ns/1ps
module atx_bo #(
    parameter ROM_AW = 8, MEM_AW = 6, VS_AW = 4, CS_AW = 3, FS_AW = 3, NF_AW = 2, TB_AW = 2, TY_AW = 2, CPB = 217
)(input wire clk, input wire rx, output wire tx, output wire led_n);
    reg [24:0] dem = 25'd0;
    always @(posedge clk) dem <= dem + 1'b1;
    assign led_n = dem[24];
    atx_fpga_uart #(.ROM_AW(ROM_AW), .MEM_AW(MEM_AW), .VS_AW(VS_AW), .CS_AW(CS_AW), .FS_AW(FS_AW), .NF_AW(NF_AW), .TB_AW(TB_AW), .TY_AW(TY_AW), .CPB(CPB))
        vo (.clk(clk), .rx(rx), .tx(tx), .halted(), .trap());
endmodule
