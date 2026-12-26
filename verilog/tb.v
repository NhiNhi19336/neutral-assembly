// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Bàn thử cho Icarus Verilog: nạp các tệp hex do verilog/nap.js ghi, chạy từng lời gọi trên lõi mới (bộ nhớ nạp lại),
// in "KQ i số", "KQ i -" (không kết quả), "BAY i mã" hoặc "HET i" (quá số nhịp).
// Testbench for Icarus Verilog: loads the hex files written by verilog/nap.js, runs each call on a fresh core
// (memory reloaded, unless +giu=1), prints "KQ i value", "KQ i -" (no result), "BAY i code" or "HET i" (cycle limit).
`timescale 1ns/1ps
module tb;
    reg clk = 0, rst_n = 0;
    reg [7:0]  start_fn = 0;
    reg [12:0] nargs = 0;
    wire halted, has_result;
    wire [3:0]  trap;
    wire [63:0] result;
    atx_core dut (.clk(clk), .rst_n(rst_n), .start_fn(start_fn), .nargs(nargs),
                  .ld_we(1'b0), .ld_sel(3'd0), .ld_addr(32'd0), .ld_data(32'd0),
                  .halted(halted), .trap(trap), .has_result(has_result), .result(result));
    always #5 clk = ~clk;

    reg [8*1024-1:0] dir;
    reg [63:0] calls [0:262143];   // mỗi ô 64 bit / 64-bit words
    integer k, p, ci, n, cyc, limit, giu;
    initial begin
        if (!$value$plusargs("dir=%s", dir)) begin $display("thiếu +dir="); $finish; end
        if (!$value$plusargs("limit=%d", limit)) limit = 2000000;
        if (!$value$plusargs("giu=%d", giu)) giu = 0;   // giu=1: giữ bộ nhớ giữa các lời gọi (như một bản chạy .wast) / keep memory between calls
        $readmemh({dir, "/rom.hex"}, dut.rom);
        $readmemh({dir, "/fn.hex"}, dut.bang, 0);
        $readmemh({dir, "/info.hex"}, dut.info);
        $readmemh({dir, "/tbl.hex"}, dut.bang, 4 << dut.G);
        $readmemh({dir, "/fty.hex"}, dut.bang, 5 << dut.G);
        $readmemh({dir, "/tyc.hex"}, dut.bang, 6 << dut.G);
        $readmemh({dir, "/calls.hex"}, calls);
        p = 1;
        for (ci = 0; ci < calls[0]; ci = ci + 1) begin
            rst_n = 0;
            if (dut.info[0] != 0 && (ci == 0 || giu == 0)) begin   // chỉ mô-đun có bộ nhớ / only modules with a memory
                for (k = 0; k < dut.info[0]; k = k + 1) dut.mem[k] = 8'd0;
                $readmemh({dir, "/mem.hex"}, dut.mem);
            end
            start_fn = calls[p]; n = calls[p + 1]; nargs = n;
            for (k = 0; k < n; k = k + 1) dut.vs[k] = calls[p + 2 + k];
            p = p + 2 + n;
            @(posedge clk); @(posedge clk); #1 rst_n = 1;
            cyc = 0;
            while (!halted && trap == 0 && cyc < limit) begin @(posedge clk); #1 cyc = cyc + 1; end
            if (trap != 0) $display("BAY %0d %0d", ci, trap);
            else if (!halted) $display("HET %0d", ci);
            else if (has_result) $display("KQ %0d %0d", ci, result);
            else $display("KQ %0d -", ci);
            $display("NHIP %0d %0d", ci, cyc);   // số nhịp của lời gọi / clocks taken by the call
        end
        $finish;
    end
endmodule
