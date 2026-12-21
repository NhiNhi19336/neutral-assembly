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

// Chia không dấu: W bản của cùng một bước, nối liền, bit cao của a vào trước. b = 0 cho kết quả vô nghĩa (lõi bẫy trước).
// Unsigned division: W copies of the same step chained, high bit of a first. b = 0 gives garbage (the core traps first).
module atx_chia_u #(parameter W = 32) (
    input  wire [W-1:0] a,
    input  wire [W-1:0] b,
    output wire [W-1:0] q,
    output wire [W-1:0] r
);
    wire [W-1:0] rr [0:W];
    assign rr[0] = {W{1'b0}};
    genvar k;
    generate for (k = 0; k < W; k = k + 1) begin : buoc
        atx_chia_buoc #(W) s (.r_in(rr[k]), .b(b), .x(a[W-1-k]), .q(q[W-1-k]), .r_out(rr[k+1]));
    end endgenerate
    assign r = rr[W];
endmodule

// Chia có dấu hoặc không dấu: sgn = 1 thì chia trị tuyệt đối rồi đặt dấu (thương cắt về 0, số dư theo dấu số bị chia).
// Signed or unsigned: with sgn = 1 divide the magnitudes, then fix the signs (truncate toward zero, remainder takes the
// dividend's sign).
module atx_chia #(parameter W = 32) (
    input  wire [W-1:0] a,
    input  wire [W-1:0] b,
    input  wire         sgn,
    output wire [W-1:0] q,
    output wire [W-1:0] r
);
    wire sa = sgn & a[W-1], sb = sgn & b[W-1];
    wire [W-1:0] ua = sa ? -a : a, ub = sb ? -b : b;
    wire [W-1:0] uq, ur;
    atx_chia_u #(W) u (.a(ua), .b(ub), .q(uq), .r(ur));
    assign q = (sa ^ sb) ? -uq : uq;
`ifdef LOI_CAI_CHIA_DAU                                       // lỗi cài: số dư theo dấu số chia / planted: remainder takes the divisor sign
    assign r = sb ? -ur : ur;
`else
    assign r = sa ? -ur : ur;
`endif
endmodule
