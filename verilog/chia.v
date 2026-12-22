// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
`timescale 1ns/1ps
// Bộ chia khôi phục (restoring), W bước, mỗi bước một bit thương, không dùng toán tử / hay % của Verilog.
// Viết tường minh để chứng hình thức được (xem hinh-thuc/chia.v): một bước chứng đúng với mọi đầu vào, rồi quy nạp.
// A restoring divider, W steps, one quotient bit per step, without Verilog's / or %. Written out so it can be
// proven formally (see hinh-thuc/chia.v): one step is proven for all inputs, then induction over the steps.

// Một bước: t = 2·r_in + x; nếu t >= b thì q = 1, r_out = t - b; không thì q = 0, r_out = t.
// One step: t = 2·r_in + x; if t >= b then q = 1, r_out = t - b, else q = 0, r_out = t.
module atx_chia_buoc #(parameter W = 32) (
    input  wire [W-1:0] r_in,
    input  wire [W-1:0] b,
    input  wire         x,
    output wire         q,
    output wire [W-1:0] r_out
);
    wire [W:0] t = {r_in, x};
`ifdef LOI_CAI_CHIA_BUOC                                     // lỗi cài: so sánh lệch một / planted: off-by-one compare
    assign q = t > {1'b0, b};
`else
    assign q = t >= {1'b0, b};
`endif
    wire [W:0] d = t - {1'b0, b};
    assign r_out = q ? d[W-1:0] : t[W-1:0];
endmodule

// Chia nhiều nhịp: mỗi nhịp đúng một bước atx_chia_buoc, W nhịp. start = 1 thì chốt toán hạng; busy = 1 tới khi xong,
// sau đó q, r giữ kết quả. sgn = 1: chia trị tuyệt đối rồi đặt dấu (thương cắt về 0, số dư theo dấu số bị chia).
// Các cổng dbg_* chỉ để bàn chứng nhìn trạng thái (hinh-thuc/chia.v); lõi không nối, tổng hợp tự bỏ.
// b = 0 cho kết quả vô nghĩa (lõi bẫy trước).
// Multi-cycle divider: exactly one atx_chia_buoc step per clock, W clocks. start latches the operands; busy stays 1
// until done, then q, r hold the result. dbg_* ports only let the proof see the state; the core leaves them open.
module atx_chia_nhip #(parameter W = 64) (
    input  wire         clk,
    input  wire         start,
    input  wire [W-1:0] a,
    input  wire [W-1:0] b,
    input  wire         sgn,
    output reg          busy,
    output wire [W-1:0] q,
    output wire [W-1:0] r,
    output wire [W-1:0] dbg_R, dbg_Q, dbg_X, dbg_ub,
    output wire [7:0]   dbg_k,
    output wire         dbg_sa, dbg_sb
);
    reg  [W-1:0] R, Q, X, ub;          // số dư, thương, bit số bị chia còn lại, |b| / remainder, quotient, dividend bits left, |b|
    reg  [7:0]   k;
    reg          sa, sb;
    initial begin busy = 1'b0; k = 8'd0; end
    wire         qb;
    wire [W-1:0] rn;
    atx_chia_buoc #(W) s (.r_in(R), .b(ub), .x(X[W-1]), .q(qb), .r_out(rn));
    always @(posedge clk) begin
        if (start) begin
            sa <= sgn & a[W-1]; sb <= sgn & b[W-1];
            X  <= (sgn & a[W-1]) ? -a : a;
            ub <= (sgn & b[W-1]) ? -b : b;
            R <= {W{1'b0}}; Q <= {W{1'b0}}; k <= 8'd0; busy <= 1'b1;
        end else if (busy) begin
            R <= rn; Q <= {Q[W-2:0], qb}; X <= {X[W-2:0], 1'b0}; k <= k + 1'b1;
            if (k == W - 1) busy <= 1'b0;
        end
    end
    assign q = (sa ^ sb) ? -Q : Q;
`ifdef LOI_CAI_CHIA_DAU                                       // lỗi cài: số dư theo dấu số chia / planted: remainder takes the divisor sign
    assign r = sb ? -R : R;
`else
    assign r = sa ? -R : R;
`endif
    assign dbg_R = R; assign dbg_Q = Q; assign dbg_X = X; assign dbg_ub = ub; assign dbg_k = k; assign dbg_sa = sa; assign dbg_sb = sb;
endmodule

// Nhân nhiều nhịp kiểu dời-cộng: mỗi nhịp xét một bit thấp của b, cộng a (đã dời) vào P; dừng sớm khi b còn lại = 0.
// Kết quả = W bit thấp của a·b. Result = the low W bits of a·b. Multi-cycle shift-and-add multiplier, stops early when the remaining b is 0.
module atx_nhan_nhip #(parameter W = 64) (
    input  wire         clk,
    input  wire         start,
    input  wire [W-1:0] a,
    input  wire [W-1:0] b,
    output reg          busy,
    output reg  [W-1:0] p
);
    reg [W-1:0] x, y;
    initial busy = 1'b0;
    always @(posedge clk) begin
        if (start) begin x <= a; y <= b; p <= {W{1'b0}}; busy <= 1'b1; end
        else if (busy) begin
`ifdef LOI_CAI_NHAN                                            // lỗi cài: bỏ bit 1 cao nhất của b / planted: drops the highest set bit of b
            if (y[0] && y != 1) p <= p + x;
`else
            if (y[0]) p <= p + x;
`endif
            x <= {x[W-2:0], 1'b0}; y <= {1'b0, y[W-1:1]};
            if (y[W-1:1] == 0) busy <= 1'b0;
        end
    end
endmodule
