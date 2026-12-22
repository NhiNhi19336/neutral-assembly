// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Bàn thử vỏ UART: đọc dòng byte do may-chu.js --mo-phong ghi, gửi từng bit vào chân rx, in mỗi byte nhận ở tx ("RX hh").
// Chờ trả lời như máy chủ thật: sau 'Z' chờ 1 byte, sau 'R' chờ 11 byte, sau 'P' chờ 1 byte.
// Testbench for the UART wrapper: sends the byte stream written by may-chu.js --mo-phong bit by bit into rx and prints each
// byte seen on tx; waits for replies as the real host does.
`timescale 1ns/1ps
module tb_uart;
    localparam CPB = 4;
    reg clk = 0, rx = 1;
    wire tx, halted;
    wire [3:0] trap;
    always #5 clk = ~clk;
    atx_fpga_uart #(.ROM_AW(16), .MEM_AW(16), .VS_AW(10), .CS_AW(6), .FS_AW(6), .NF_AW(8), .TB_AW(8), .TY_AW(8), .CPB(CPB))
        dut (.clk(clk), .rx(rx), .tx(tx), .halted(halted), .trap(trap));

    reg [7:0] s [0:4194303];
    reg [8*1024-1:0] tep;
    integer n, p, i, nhan, limit;
    task gui(input [7:0] b); integer j; begin            // 8N1, bit thấp trước / LSB first
        rx = 0; repeat (CPB) @(posedge clk);
        for (j = 0; j < 8; j = j + 1) begin rx = b[j]; repeat (CPB) @(posedge clk); end
        rx = 1; repeat (CPB) @(posedge clk);
    end endtask
    task doc; integer j; reg [7:0] b; integer t; begin  // nhận một byte, in ra / receive one byte and print it
        t = 0;
        while (tx && t < limit) begin @(posedge clk); t = t + 1; end
        if (t >= limit) begin $display("HET"); $finish; end
        repeat (CPB + CPB / 2) @(posedge clk);
        for (j = 0; j < 8; j = j + 1) begin b[j] = tx; repeat (CPB) @(posedge clk); end
        $display("RX %h", b);
    end endtask
    initial begin
        if (!$value$plusargs("tep=%s", tep)) begin $display("thiếu +tep="); $finish; end
        if (!$value$plusargs("n=%d", n)) begin $display("thiếu +n="); $finish; end
        if (!$value$plusargs("limit=%d", limit)) limit = 20000000;
        $readmemh(tep, s, 0, n - 1);
        repeat (10) @(posedge clk);
        p = 0;
        while (p < n) begin
            case (s[p])
                "L": begin for (i = 0; i < 10; i = i + 1) gui(s[p + i]); p = p + 10; end
                "R": begin for (i = 0; i < 3; i = i + 1) gui(s[p + i]); p = p + 3; for (i = 0; i < 11; i = i + 1) doc; end
                "Z", "P": begin gui(s[p]); p = p + 1; doc; end
                default: begin $display("byte lạ %h ở %0d", s[p], p); $finish; end
            endcase
        end
        $display("XONG");
        $finish;
    end
endmodule
