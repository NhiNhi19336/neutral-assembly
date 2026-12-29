// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Bàn thử chỉ chạm vào chân của lõi (nạp qua cổng ld_*), nên chạy được cả mã Verilog gốc lẫn danh sách cổng lấy ra sau khi đi dây.
// Mỗi dòng của tệp vào là 68 bit: {0, sel, địa chỉ, dữ liệu} nạp một ô; {8, hàm, số đối số} chạy, in "R bẫy có_kết_quả kết_quả nhịp".
// A testbench that touches only the core's pins (loads through ld_*), so it runs both the RTL and the netlist extracted after
// routing. Each 68-bit input line is {0, sel, address, data}: load a word, or {8, function, argument count}: run and print.
`timescale 1ns/1ps
module tb_cong;
    parameter VS_AW = 4, NF_AW = 2, LIMIT = 200000;
    reg clk = 0, rst_n = 0, we = 0;
    reg [2:0] sel = 0;
    reg [31:0] adr = 0, dat = 0;
    wire halted, co;
    wire [3:0] trap;
    wire [63:0] kq;
    reg [67:0] v [0:1048575];
    reg [8*1024-1:0] tep;
    integer i, n, k, hat;                                       // hat: hạt giống trạng thái bật nguồn của flip-flop / seed of the power-up state
`ifndef THAM_SO
`define THAM_SO
`endif
    atx_core `THAM_SO dut (.clk(clk), .rst_n(rst_n), .start_fn(adr[NF_AW-1:0]), .nargs(dat[VS_AW:0]), .ld_we(we), .ld_sel(sel), .ld_addr(adr), .ld_data(dat),
                  .halted(halted), .trap(trap), .has_result(co), .result(kq));
    always #10 clk = ~clk;
    initial begin
        if (!$value$plusargs("hat=%d", hat)) hat = 1;
        if (!$value$plusargs("tep=%s", tep) || !$value$plusargs("n=%d", n)) begin $display("thiếu +tep= +n="); $finish; end
        $readmemh(tep, v, 0, n - 1);
        for (i = 0; i < n; i = i + 1) begin
            @(negedge clk) {sel, adr, dat} = v[i][66:0]; we = !v[i][67];
            if (v[i][67]) begin
                repeat (2) @(negedge clk); rst_n = 1; k = 0;
                while (halted !== 1 && k < LIMIT) begin @(negedge clk); k = k + 1; end
                $display("R %0d %b %0d %0d", halted === 1 ? trap : 4'd9, co, kq, k);
                rst_n = 0;
            end
        end
        $display("XONG"); $finish;
    end
endmodule
