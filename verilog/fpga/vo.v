// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
`timescale 1ns/1ps
// Vỏ để tổng hợp, đặt và đi dây lõi lên chip FPGA thật mà ít chân: nạp ROM, bảng, bộ nhớ qua một thanh ghi dịch nối tiếp,
// đọc kết quả ra nối tiếp. Chỉ để đo lõi có vừa chip không và chạy được ở tần số nào; chưa nạp lên bo thật.
// A low-pin wrapper to synthesize, place and route the core on a real FPGA: ROM, tables and memory are loaded through a
// serial shift register, the result is read out serially. Only to measure fit and frequency; never run on a board.
//
// Khung nạp 72 bit dịch vào từ sin (bit cao trước): [71:69] sel, [68:64] bỏ, [63:32] địa chỉ, [31:0] dữ liệu; ld_go nạp một ô.
// Chạy: start = 1 thì lấy start_fn = khung[39:32], nargs = khung[44:40], giữ reset tới khi start = 0.
// Load frame (72 bits, MSB first): sel, address, data; ld_go writes one word. start = 1 latches start_fn and nargs.
module atx_fpga #(
    parameter ROM_AW = 8, MEM_AW = 6, VS_AW = 4, CS_AW = 3, FS_AW = 3, NF_AW = 2, TB_AW = 2, TY_AW = 2
)(
    input  wire       clk,
    input  wire       sin,       // bit nối tiếp vào / serial in
    input  wire       sen,       // cho dịch / shift enable
    input  wire       ld_go,     // nạp khung vào lõi / write the frame into the core
    input  wire       start,     // 1: giữ reset; 0: chạy / 1: hold reset; 0: run
    output wire       halted,
    output wire [3:0] trap,
    output wire       sout       // kết quả 64 bit dịch ra khi sen = 1 sau khi dừng / result shifted out
);
    reg [71:0] fr = 72'd0;
    reg [63:0] out = 64'd0;
    reg        start_q = 1'b1, done_q = 1'b0;
    wire       has_result;
    wire [63:0] result;
    always @(posedge clk) begin
        start_q <= start;
        if (sen && !halted) fr <= {fr[70:0], sin};
        done_q <= halted;
        if (halted && !done_q) out <= has_result ? result : 64'd0;     // chốt kết quả khi vừa dừng / latch on halt
        else if (sen && halted) out <= {out[62:0], 1'b0};
    end
    assign sout = out[63];
    atx_core #(.ROM_AW(ROM_AW), .MEM_AW(MEM_AW), .VS_AW(VS_AW), .CS_AW(CS_AW), .FS_AW(FS_AW), .NF_AW(NF_AW), .TB_AW(TB_AW), .TY_AW(TY_AW)) core (
        .clk(clk), .rst_n(!start_q), .start_fn(fr[32 + NF_AW - 1:32]), .nargs(fr[40 + VS_AW:40]),
        .ld_we(ld_go), .ld_sel(fr[71:69]), .ld_addr(fr[63:32]), .ld_data(fr[31:0]),
        .halted(halted), .trap(trap), .has_result(has_result), .result(result));
endmodule
