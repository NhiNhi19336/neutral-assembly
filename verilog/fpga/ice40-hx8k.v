// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Đỉnh cho bo iCE40-HX8K Breakout: vỏ UART (12 MHz, 115200 baud) và đèn nháy. / Top for the iCE40-HX8K Breakout: the UART wrapper and a blinking LED.
module atx_hx8k(input wire clk, input wire rx, output wire tx, output wire led);
    reg [23:0] dem = 24'd0;
    always @(posedge clk) dem <= dem + 1'b1;
    assign led = dem[23];
    atx_fpga_uart #(.ROM_AW(10), .MEM_AW(10), .VS_AW(8), .CS_AW(6), .FS_AW(5), .NF_AW(5), .TB_AW(5), .TY_AW(4), .CPB(104)) vo (.clk(clk), .rx(rx), .tx(tx), .halted(), .trap());
endmodule
