// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Chứng hình thức bộ chia trong chia.v (dùng cho i32, i64 của lõi). Chạy: node verilog/mach.js chia
// Formal proof of the divider in chia.v (used by the core's i32 and i64). Run: node verilog/mach.js chia
//
// Vì sao không chứng thẳng "a = q*b + r" ở 32 bit: SAT phải gỡ một phép nhân 32x32, chạy quá 8 phút ở 16 bit và không
// xong ở 32 bit. Nên chứng theo quy nạp, không có phép nhân nào trong mạch chứng:
// Why not prove "a = q*b + r" at 32 bits directly: SAT must untangle a 32x32 multiply (over 8 minutes at 16 bits, no end
// at 32). So we prove it by induction, with no multiplier in the proof circuit:
//
//  (1) chia_buoc_chung  Một bước, mọi đầu vào: nếu A = P + R, R < b thì sau bước A' = 2A + x, P' = 2P + q·b, R' < b, A' = P' + R'.
//                       One step, all inputs.
//  (2) chia_quy_nap     Quy nạp bằng máy (Yosys sat -tempinduct) trên vòng lặp W bước của đúng module bước đó, cả có dấu:
//                       khi xong, A = a, P = Σ q_k·b·2^k (đây chính là định nghĩa q·b theo các bit của q), R < |b|, và
//                       a = ±P + r theo mô-đun 2^W, số dư cùng dấu số bị chia. Machine induction over W steps, signed too.
//  (3) chia_noi         Bộ chia tổ hợp atx_chia_u cho đúng thương, số dư như vòng lặp sau W bước. Bộ chia là W bản của
//                       cùng module bước nối liền (generate), nên điều này đúng theo cách dựng; máy kiểm (BMC) ở W nhỏ.
//                       The combinational divider equals W iterations; true by construction (W copies of the same step);
//                       checked by BMC at small W only: at 16 bits it ran over 8 minutes.
//  (4) chia_tron        Kiểm chéo: chứng thẳng a = q*b + r (phép * của Yosys) ở W nhỏ. Cross-check with Yosys's * at small W.
//
// Phần viết tay, không do máy chứng / done by hand, not by the machine: luật dấu (-x)·y = -(x·y) để từ ±(|q|·|b|) ra q·b;
// nối (3) ở 32, 64 bit dựa vào cách dựng generate, không có BMC ở cỡ đó.

// (1) Một bước / one step
module chia_buoc_chung #(parameter W = 32) (input wire [W-1:0] r_in, input wire [W-1:0] b, input wire x,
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

// (2) Quy nạp / induction. a, b, sgn không gán đầu nên bất kỳ / no initial value, so arbitrary.
module chia_quy_nap #(parameter W = 32) (input wire clk);
    reg [W-1:0] a, b;
    reg sgn;
    reg [W-1:0] R = 0, Q = 0;
    reg [2*W-1:0] A = 0, P = 0;
    reg [7:0] k = 0;
    wire sa = sgn & a[W-1], sb = sgn & b[W-1];
    wire [W-1:0] ua = sa ? -a : a, ub = sb ? -b : b;          // như atx_chia / as in atx_chia
    wire q; wire [W-1:0] r_out;
    atx_chia_buoc #(W) s (.r_in(R), .b(ub), .x(ua[W-1-k]), .q(q), .r_out(r_out));
    always @(posedge clk) begin
        a <= a; b <= b; sgn <= sgn;
        if (k < W) begin
            R <= r_out; Q <= {Q[W-2:0], q}; k <= k + 1'b1;
            A <= {A[2*W-2:0], ua[W-1-k]};
            P <= {P[2*W-2:0], 1'b0} + (q ? {{W{1'b0}}, ub} : {2*W{1'b0}});
        end
    end
    wire [W-1:0] rs = sa ? -R : R;                            // số dư có dấu / signed remainder
    wire [W-1:0] Ps = sa ? -P[W-1:0] : P[W-1:0];              // ±(|q|·|b|), dấu theo a / sign of a
    always @* begin
        assume (b != 0);
        assert (k <= W);
        assert (R < ub);
        assert (A == ({{W{1'b0}}, ua} >> (W - k)));
        assert (A == P + {{W{1'b0}}, R});
        if (k == W) begin
            assert (A == {{W{1'b0}}, ua});                    // không dư bit nào / no bit left over
            assert (a == Ps + rs);                             // a = ±P + r (mod 2^W)
            if (sgn) assert (rs == 0 || rs[W-1] == a[W-1]);    // số dư cùng dấu số bị chia / remainder has a's sign
        end
    end
endmodule

// (3) Nối vòng lặp với bộ chia tổ hợp / link the loop to the combinational divider (BMC, W+1 bước / steps)
module chia_noi #(parameter W = 8) (input wire clk);
    reg [W-1:0] a, b;
    reg sgn;
    reg [W-1:0] R = 0, Q = 0;
    reg [7:0] k = 0;
    wire sa = sgn & a[W-1], sb = sgn & b[W-1];
    wire [W-1:0] ua = sa ? -a : a, ub = sb ? -b : b;
    wire q; wire [W-1:0] r_out, qc, rc;
    atx_chia_buoc #(W) s (.r_in(R), .b(ub), .x(ua[W-1-k]), .q(q), .r_out(r_out));
    atx_chia #(W) d (.a(a), .b(b), .sgn(sgn), .q(qc), .r(rc));
    always @(posedge clk) begin
        a <= a; b <= b; sgn <= sgn;
        if (k < W) begin R <= r_out; Q <= {Q[W-2:0], q}; k <= k + 1'b1; end
    end
    always @* if (k == W) assert (qc == ((sa ^ sb) ? -Q : Q) && rc == (sa ? -R : R));
endmodule

// (4) Kiểm chéo với phép * của Yosys / cross-check with Yosys's *
module chia_tron #(parameter W = 8) (input wire [W-1:0] a, input wire [W-1:0] b, input wire sgn);
    wire [W-1:0] q, r;
    atx_chia #(W) d (.a(a), .b(b), .sgn(sgn), .q(q), .r(r));
    wire [W-1:0] qb = q * b;                                  // mô-đun 2^W / modulo 2^W
    wire [2*W-1:0] uqb = {{W{1'b0}}, q} * {{W{1'b0}}, b};
    always @* if (b != 0) begin
        assert (qb + r == a);
        if (!sgn) begin assert (r < b); assert (uqb + {{W{1'b0}}, r} == {{W{1'b0}}, a}); end
        else begin
            assert ((r[W-1] ? -r : r) < (b[W-1] ? -b : b));
            assert (r == 0 || r[W-1] == a[W-1]);
        end
    end
endmodule
