// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Chứng hình thức bộ chia nhiều nhịp trong chia.v (lõi dùng cho cả i32, i64). Chạy: node verilog/mach.js chia
// Formal proof of the multi-cycle divider in chia.v (used by the core for i32 and i64). Run: node verilog/mach.js chia
//
// Vì sao không chứng thẳng "a = q*b + r" ở 64 bit: SAT phải gỡ một phép nhân, chạy quá 8 phút từ 16 bit. Nên chứng theo
// quy nạp, không có phép nhân nào trong mạch chứng:
// Why not prove "a = q*b + r" at 64 bits directly: SAT must untangle a multiply (over 8 minutes from 16 bits). So:
//
//  (1) chia_buoc_chung  Một bước, mọi đầu vào: nếu A = P + R, R < b thì sau bước A' = 2A + x, P' = 2P + q·b, R' < b, A' = P' + R'.
//                       One step, all inputs.
//  (2) chia_nhip        Quy nạp bằng máy (Yosys sat -tempinduct) trên chính module atx_chia_nhip của lõi, mọi a, b, sgn, mọi
//                       lúc bắt đầu: mỗi nhịp A = P + R, R < |b|; khi xong A = |a|, P = Σ q_k·|b|·2^k (định nghĩa q·b theo các bit
//                       của q), a = ±P + r theo mô-đun 2^W, số dư cùng dấu số bị chia. Machine induction on the core's own module.
//  (3) chia_tron        Kiểm chéo: sau W nhịp, q*b + r = a bằng phép * của Yosys, ở W nhỏ (BMC). Cross-check with Yosys's *.
//  (4) nhan_tron        Bộ nhân dời-cộng atx_nhan_nhip = phép * của Yosys, ở W nhỏ (BMC). The multiplier against Yosys's *.
//
// Phần viết tay, không do máy chứng / by hand: luật dấu (-x)·y = -(x·y) để từ ±(|q|·|b|) ra q·b. Bộ nhân 64 bit chỉ kiểm
// bằng mô phỏng (Node, i32.wast, i64.wast); phép chứng (4) chỉ ở W nhỏ.

// (1) Một bước / one step
module chia_buoc_chung #(parameter W = 64) (input wire [W-1:0] r_in, input wire [W-1:0] b, input wire x,
                                          input wire [2*W-1:0] A, input wire [2*W-1:0] P);
    wire q; wire [W-1:0] r_out;
    atx_chia_buoc #(W) s (.r_in(r_in), .b(b), .x(x), .q(q), .r_out(r_out));
    wire [2*W-1:0] A2 = {A[2*W-2:0], x};
    wire [2*W-1:0] P2 = {P[2*W-2:0], 1'b0} + (q ? {{W{1'b0}}, b} : {2*W{1'b0}});
    always @* if (b != 0 && r_in < b && A == P + {{W{1'b0}}, r_in}) begin
        assert (r_out < b);
        assert (A2 == P2 + {{W{1'b0}}, r_out});
    end
endmodule

// (2) Quy nạp trên module thật / induction on the real module. start, a, b, sgn là đầu vào tự do mọi nhịp / free inputs.
module chia_nhip #(parameter W = 64) (input wire clk, input wire start, input wire [W-1:0] a_in, input wire [W-1:0] b_in, input wire sgn_in);
    wire busy; wire [W-1:0] q, r, R, Q, X, ub; wire [7:0] k; wire sa, sb;
    atx_chia_nhip #(W) d (.clk(clk), .start(start), .a(a_in), .b(b_in), .sgn(sgn_in), .busy(busy), .q(q), .r(r),
                          .dbg_R(R), .dbg_Q(Q), .dbg_X(X), .dbg_ub(ub), .dbg_k(k), .dbg_sa(sa), .dbg_sb(sb));
    reg v = 1'b0, sgn;                                     // v: đã bắt đầu ít nhất một lần / started at least once
    reg [W-1:0] a, b, Qs;
    reg [2*W-1:0] A, P;
    wire qb; wire [W-1:0] rn;
    atx_chia_buoc #(W) s (.r_in(R), .b(ub), .x(X[W-1]), .q(qb), .r_out(rn));   // bước của nhịp này / this clock's step
    always @(posedge clk) begin
        if (start) begin v <= 1'b1; a <= a_in; b <= b_in; sgn <= sgn_in; A <= 0; P <= 0; Qs <= 0; end
        else if (busy) begin
            A <= {A[2*W-2:0], X[W-1]};
            P <= {P[2*W-2:0], 1'b0} + (qb ? {{W{1'b0}}, ub} : {2*W{1'b0}});
            Qs <= {Qs[W-2:0], qb};
        end
    end
    wire          sa0 = sgn & a[W-1], sb0 = sgn & b[W-1];
    wire [W-1:0]  ua = sa0 ? -a : a, ub0 = sb0 ? -b : b;
    always @* begin
        if (start) assume (b_in != 0);
        if (v) begin
            assert (sa == sa0 && sb == sb0 && ub == ub0 && Q == Qs);
            assert (busy ? k < W : k == W);
            assert (X == (ua << k));
            assert (A == ({{W{1'b0}}, ua} >> (W - k)));
            assert (A == P + {{W{1'b0}}, R});
            assert (R < ub);
            if (!busy) begin
                assert (A == {{W{1'b0}}, ua});                               // đủ mọi bit / every bit used
                assert (a == (sa ? -P[W-1:0] : P[W-1:0]) + r);               // a = ±P + r (mod 2^W)
                if (sgn) assert (r == 0 || r[W-1] == a[W-1]);                // số dư cùng dấu số bị chia / remainder has a's sign
                assert (q == ((sa ^ sb) ? -Q : Q));
            end
        end
    end
endmodule

// (3) Kiểm chéo bộ chia với phép * / divider cross-check (BMC W+2 nhịp, bắt đầu ở nhịp đầu / starts at the first clock)
module chia_tron #(parameter W = 8) (input wire clk, input wire [W-1:0] a_in, input wire [W-1:0] b_in, input wire sgn_in);
    reg first = 1'b1, sgn; reg [W-1:0] a, b;
    wire busy; wire [W-1:0] q, r;
    atx_chia_nhip #(W) d (.clk(clk), .start(first), .a(a_in), .b(b_in), .sgn(sgn_in), .busy(busy), .q(q), .r(r),
                          .dbg_R(), .dbg_Q(), .dbg_X(), .dbg_ub(), .dbg_k(), .dbg_sa(), .dbg_sb());
    always @(posedge clk) begin first <= 1'b0; if (first) begin a <= a_in; b <= b_in; sgn <= sgn_in; end end
    wire [W-1:0] qb = q * b;
    always @* begin
        if (first) assume (b_in != 0);
        if (!first && !busy) begin
            assert (qb + r == a);
            if (!sgn) assert (r < b);
            else begin assert ((r[W-1] ? -r : r) < (b[W-1] ? -b : b)); assert (r == 0 || r[W-1] == a[W-1]); end
        end
    end
endmodule

// (4) Bộ nhân với phép * / multiplier against Yosys's * (BMC W+2 nhịp)
module nhan_tron #(parameter W = 8) (input wire clk, input wire [W-1:0] a_in, input wire [W-1:0] b_in);
    reg first = 1'b1; reg [W-1:0] a, b;
    wire busy; wire [W-1:0] p;
    atx_nhan_nhip #(W) m (.clk(clk), .start(first), .a(a_in), .b(b_in), .busy(busy), .p(p));
    always @(posedge clk) begin first <= 1'b0; if (first) begin a <= a_in; b <= b_in; end end
    wire [W-1:0] ab = a * b;
    always @* if (!first && !busy) assert (p == ab);
endmodule
