// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Vỏ UART: máy tính nói chuyện với lõi qua cáp USB nối tiếp (8N1, mỗi bit CPB nhịp). Chương trình máy chủ: verilog/fpga/may-chu.js.
// UART wrapper: a computer talks to the core over a USB serial cable (8N1, CPB clocks per bit). Host program: verilog/fpga/may-chu.js.
//
// Lệnh (byte đầu) / commands (first byte):
//   'L' sel a0 a1 a2 a3 d0 d1 d2 d3  ghi một ô qua cổng nạp của lõi (địa chỉ, dữ liệu little-endian) / write one word through the load port
//   'Z'                              xóa bộ nhớ về 0, xong trả '.' / clear memory, then reply '.'
//   'R' fn nargs                     chạy hàm fn với nargs đối số đã nạp; khi dừng hoặc bẫy trả 11 byte:
//                                    'K' trap has_result r0..r7 (kết quả little-endian) / run; on halt or trap reply 11 bytes
//   'P'                              hỏi thăm, trả 'p' / ping, reply 'p'
// Lõi giữ reset khi không chạy, nên ROM, bảng, bộ nhớ nạp lúc nghỉ. / The core is held in reset when idle; loads happen then.
`timescale 1ns/1ps
module atx_uart_rx #(parameter CPB = 104) (input wire clk, input wire rx, output reg [7:0] d = 8'd0, output reg ok = 1'b0);
    reg [1:0]  s = 2'b11;                // đồng bộ chân vào / input synchronizer
    reg [15:0] c = 16'd0;
    reg [3:0]  n = 4'd0;                 // 0 nghỉ, 1 bit đầu, 2..9 dữ liệu, 10 bit dừng / 0 idle, 1 start, 2..9 data, 10 stop
    always @(posedge clk) begin
        s <= {s[0], rx};
        ok <= 1'b0;
        if (n == 4'd0) begin
            if (!s[1]) begin n <= 4'd1; c <= CPB / 2; end
        end else if (c != 16'd0) c <= c - 1'b1;
        else begin
            c <= CPB - 1;
            case (n)
                4'd1:    n <= s[1] ? 4'd0 : 4'd2;                    // nhiễu thì bỏ / glitch: back to idle
                4'd10:   begin n <= 4'd0; ok <= s[1]; end           // bit dừng phải là 1 / stop bit must be 1
                default: begin d <= {s[1], d[7:1]}; n <= n + 1'b1; end
            endcase
        end
    end
endmodule

module atx_uart_tx #(parameter CPB = 104) (input wire clk, input wire go, input wire [7:0] d, output wire tx, output wire busy);
    reg [9:0]  sh = 10'h3FF;
    reg [15:0] c = 16'd0;
    reg [3:0]  n = 4'd0;
    assign tx = sh[0];
    assign busy = n != 4'd0;
    always @(posedge clk)
        if (n == 4'd0) begin
            if (go) begin sh <= {1'b1, d, 1'b0}; n <= 4'd10; c <= CPB - 1; end
        end else if (c != 16'd0) c <= c - 1'b1;
        else begin sh <= {1'b1, sh[9:1]}; n <= n - 1'b1; c <= CPB - 1; end
endmodule

module atx_fpga_uart #(
    parameter ROM_AW = 8, MEM_AW = 6, VS_AW = 4, CS_AW = 3, FS_AW = 3, NF_AW = 2, TB_AW = 2, TY_AW = 2,
    parameter CPB = 104                  // nhịp mỗi bit: 12 MHz / 115200 ≈ 104; 25 MHz: 217 / clocks per bit
)(
    input  wire       clk,
    input  wire       rx,
    output wire       tx,
    output wire       halted,
    output wire [3:0] trap
);
    wire [7:0] rd; wire rok, tbusy;
    reg  [7:0] td = 8'd0; reg tgo = 1'b0;
    atx_uart_rx #(CPB) urx (.clk(clk), .rx(rx), .d(rd), .ok(rok));
    atx_uart_tx #(CPB) utx (.clk(clk), .go(tgo), .d(td), .tx(tx), .busy(tbusy));

    localparam IDLE = 3'd0, NHAN = 3'd1, XOA = 3'd2, CHAY0 = 3'd3, CHAY = 3'd4, TRA = 3'd5;
    reg [2:0]  st = IDLE;
    reg [7:0]  cmd = 8'd0;
    reg [3:0]  k = 4'd0;                 // số byte đã nhận hoặc đã gửi / bytes received or sent
    reg [71:0] buf_ = 72'd0;             // sel, địa chỉ, dữ liệu / sel, address, data
    reg        rst_n = 1'b0, we = 1'b0;
    reg [2:0]  sel = 3'd0;
    reg [31:0] adr = 32'd0, dat = 32'd0;
    reg [MEM_AW:0] za = 0;
    reg [7:0]  fn = 8'd0, na = 8'd0;
    reg [87:0] rep = 88'd0;              // 11 byte trả về, byte đầu ở bit thấp / reply, first byte in the low bits
    wire       has_result;
    wire [63:0] result;

    always @(posedge clk) begin
        we <= 1'b0; tgo <= 1'b0;
        case (st)
            IDLE: if (rok) begin
                cmd <= rd; k <= 4'd0;
                case (rd)
                    "L": st <= NHAN;
                    "R": st <= NHAN;
                    "Z": begin za <= 0; st <= XOA; end
                    "P": begin rep <= {80'd0, "p"}; k <= 4'd10; st <= TRA; end
                    default: ;                                       // byte lạ: bỏ / unknown byte: ignored
                endcase
            end
            NHAN: if (rok) begin
                buf_ <= {rd, buf_[71:8]}; k <= k + 1'b1;
                if (cmd == "L" && k == 4'd8) begin
                    sel <= buf_[10:8];                              // byte 0 đã dời tới [15:8] / byte 0 now at [15:8]
                    adr <= buf_[47:16]; dat <= {rd, buf_[71:48]};
                    we <= 1'b1; st <= IDLE;
                end
                if (cmd == "R" && k == 4'd1) begin fn <= buf_[71:64]; na <= rd; st <= CHAY0; end
            end
            XOA: begin                                               // một byte mỗi nhịp / one byte per clock
                if (za[MEM_AW]) begin rep <= {80'd0, "."}; k <= 4'd10; st <= TRA; end
                else begin sel <= 3'd3; adr <= za; dat <= 32'd0; we <= 1'b1; za <= za + 1'b1; end
            end
            CHAY0: begin rst_n <= 1'b1; st <= CHAY; end              // fn, na đã vững một nhịp / fn, na stable for a clock
            CHAY: if (halted || trap != 4'd0) begin
                rep <= {has_result ? result : 64'd0, 7'd0, has_result, 4'd0, trap, "K"};
                rst_n <= 1'b0; k <= 4'd0; st <= TRA;
            end
            TRA: if (!tbusy && !tgo) begin                           // gửi rep từng byte; k = 10 nghĩa là chỉ một byte / k = 10: one byte only
                td <= rep[7:0]; rep <= {8'd0, rep[87:8]}; tgo <= 1'b1;
                if (k == 4'd10) st <= IDLE; else k <= k + 1'b1;
            end
            default: st <= IDLE;
        endcase
    end

    wire [NF_AW-1:0] fn_w = fn;          // mở rộng hoặc cắt theo tham số / widened or cut to the parameter
    wire [VS_AW:0]   na_w = na;
    atx_core #(.ROM_AW(ROM_AW), .MEM_AW(MEM_AW), .VS_AW(VS_AW), .CS_AW(CS_AW), .FS_AW(FS_AW), .NF_AW(NF_AW), .TB_AW(TB_AW), .TY_AW(TY_AW)) core (
        .clk(clk), .rst_n(rst_n), .start_fn(fn_w), .nargs(na_w),
        .ld_we(we), .ld_sel(sel), .ld_addr(adr), .ld_data(dat),
        .halted(halted), .trap(trap), .has_result(has_result), .result(result));
endmodule
