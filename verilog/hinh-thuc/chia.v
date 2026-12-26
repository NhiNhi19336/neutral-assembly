// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Chứng hình thức bộ nhiều nhịp trong chia.v (nhân, chia, dư, đếm bit; lõi dùng cho cả i32, i64). Chạy: node verilog/mach.js chia
// Formal proof of the multi-cycle unit in chia.v (multiply, divide, remainder, bit counts; i32 and i64). Run: node verilog/mach.js chia
//
// Vì sao không chứng thẳng "a = q*b + r" ở 64 bit: SAT phải gỡ một phép nhân, chạy quá 8 phút từ 16 bit. Nên chứng theo
// quy nạp, không có phép nhân nào trong mạch chứng:
// Why not prove "a = q*b + r" at 64 bits directly: SAT must untangle a multiply (over 8 minutes from 16 bits). So:
//
//  (1) buoc_chung  Một bước, mọi đầu vào. Chia: nếu A = P + R, R < b thì sau bước A' = 2A + y, P' = 2P + q·b, R' < b, A' = P' + R'.
//                  Nhân: r2 = 2r + y·b. / One step, all inputs, dividing and multiplying.
//  (2) nhieu_nhip  Quy nạp bằng máy (Yosys sat -tempinduct) trên chính module atx_nhieu_nhip của lõi, mọi mã lệnh, mọi a, b, mọi
//                  lúc bắt đầu. Chia: mỗi nhịp A = P + R, R < |b|; khi xong A = |a|, P = Σ q_k·|b|·2^k (định nghĩa q·b theo các bit
//                  của q), a = ±P + r, số dư cùng dấu số bị chia; bẫy 2, 3 đúng điều kiện đặc tả. Nhân: khi xong kq = Σ a_k·b·2^k.
//                  clz, ctz: kq bit 0 rồi tới bit 1. / Machine induction on the core's own module, every op, all a, b.
//  (3) kiem_cheo   Kiểm chéo ở W nhỏ (BMC từ nhịp đầu): so với phép * của Yosys và định nghĩa clz, ctz, popcnt.
//                  Cross-check at small W (BMC): against Yosys's * and the definitions of clz, ctz, popcnt.
//
// Phần viết tay, không do máy chứng / by hand: luật dấu (-x)·y = -(x·y) để từ ±(|q|·|b|) ra q·b. popcnt 64 bit chỉ kiểm bằng
// mô phỏng và BMC ở W nhỏ. / popcnt at 64 bits is checked only by simulation and by BMC at small W.

// (1) Một bước / one step. c, u như lõi dùng: u + c = -b (chia), u = b (nhân) / as the core drives them
module buoc_chung #(parameter W = 64) (input wire [W-1:0] r_in, input wire [W-1:0] b, input wire y, input wire am,
                                       input wire [2*W-1:0] A, input wire [2*W-1:0] P);
    wire q, qn; wire [W-1:0] r_out, rn;
    // am: b lõi nhận là số âm -b, đưa thẳng vào / the core got the negative number -b and passes it as is
    atx_buoc #(W) c (.r(r_in), .u(am ? -b : ~b), .c(!am), .y(y), .nhan(1'b0), .lay(q), .r2(r_out));
    atx_buoc #(W) n (.r(r_in), .u(b), .c(1'b0), .y(y), .nhan(1'b1), .lay(qn), .r2(rn));
    wire [2*W-1:0] A2 = {A[2*W-2:0], y};
    wire [2*W-1:0] P2 = {P[2*W-2:0], 1'b0} + (q ? {{W{1'b0}}, b} : {2*W{1'b0}});
    always @* begin
        assert (rn == {r_in[W-2:0], 1'b0} + (y ? b : {W{1'b0}}));
        if (b != 0 && r_in < b && A == P + {{W{1'b0}}, r_in}) begin
            assert (r_out < b);
            assert (A2 == P2 + {{W{1'b0}}, r_out});
        end
    end
endmodule

// Bàn chứng chung: chốt op, a, b lúc start (i32: 32 bit cao = 0) và giữ nguyên tới khi xong, đúng như lõi.
// Shared bench: op, a, b are latched at start (i32: high half 0) and kept until done, exactly as the core does.
// L = 1 chỉ phép i32, 2 chỉ phép i64, 0 mọi phép: chia đôi cho nhanh. / L = 1 i32 ops only, 2 i64 ops only, 0 all: split to run faster.
module nhieu_nhip #(parameter W = 64, parameter L = 0) (input wire clk, input wire start, input wire [7:0] op_in, input wire [W-1:0] a_in, input wire [W-1:0] b_in);
    localparam H = W == 64 ? 32 : W;
    reg v = 1'b0; reg [7:0] op_q; reg [W-1:0] a_q, b_q;   // v: đã bắt đầu ít nhất một lần / started at least once
    wire i_in = W == 64 && op_in <= 8'h78;
    wire [W-1:0] che = i_in ? {W{1'b1}} >> (W - H) : {W{1'b1}};
    wire [7:0] op = start ? op_in : op_q;
    wire [W-1:0] a = start ? a_in & che : a_q, b = start ? b_in & che : b_q;
    wire dai, xong, khong, dau, thay; wire [9:0] co; wire [W-1:0] kq, R, X; wire [1:0] bay; wire [6:0] k;
    atx_nhieu_nhip #(W) d (.clk(clk), .start(start), .op(op), .a(a), .b(b), .dai(dai), .xong(xong), .kq(kq), .bay(bay), .soi({co, khong, dau, thay, k, R, X}));

    wire [7:0] o = op_q - (op_q <= 8'h78 ? 8'h67 : 8'h79);
    wire i32 = W == 64 && op_q <= 8'h78, dem = o < 3, nhan = o == 5, chia = o >= 6, sgn = o == 6 || o == 8;
    wire [6:0] N = i32 ? H : W;
    wire [W-1:0] MIN = {{W-1{1'b0}}, 1'b1} << (N - 1), M1 = {W{1'b1}} >> (W - N);
    wire sa = sgn && (a_q & MIN) != 0, sb = sgn && (b_q & MIN) != 0;
    wire [W-1:0] ua = (sa ? -a_q : a_q) & M1, ub = (sb ? -b_q : b_q) & M1, Xa = i32 ? {2{ua[H-1:0]}} : ua;   // X đầu; i32: nửa cao là |a| / the first X; i32: the high half is |a|
    // Bản sao độc lập: A = các bit của |a| đã đưa vào, P = Σ q_k·|b|·2^k, Q = thương / independent copies: bits of |a| used so far, P, quotient
    reg [W-1:0] A, Q; reg [2*W-1:0] P;
    wire q = nhan ? X[W-1] : {R, X[W-1]} >= {1'b0, ub};
    wire [6:0] j = N - k;                                                // số bit đã xét / bits used so far
    wire [W-1:0] Xj = Xa << j, lech = (X ^ Xj) >> j, nua = X >> (W - k[2:0]), duoi = A << (W - R[6:0]);
    wire [W-1:0] cao_q = j == 0 ? {W{1'b0}} : Q >> (j - 1'b1);
    always @(posedge clk) begin
        if (start) begin v <= 1'b1; op_q <= op; a_q <= a; b_q <= b; A <= 0; P <= 0; Q <= 0; end
        else if (!dau && k != 0) begin
            if (!thay && X[W-1 -: 8] == 0) begin A <= A << 8; P <= P << 8; Q <= Q << 8; end
            else begin A <= {A[W-2:0], X[W-1]}; P <= {P[2*W-2:0], 1'b0} + (q ? {{W{1'b0}}, ub} : {2*W{1'b0}}); Q <= {Q[W-2:0], q}; end
        end
    end
    always @* if (start) assume (dai && (L == 0 || (L == 1) == (op_in <= 8'h78)));
    always @* if (v) begin
        assert (co == {i32, dem, nhan, chia, o[3], o[1:0], o == 6, sa, sb});     // loại phép, dấu đã chốt / latched operation, signs
        assert ((start || dai) && (L == 0 || (L == 1) == (op_q <= 8'h78)));
        assert ((a_q & ~M1) == 0 && (b_q & ~M1) == 0);
        if (dau) assert (R == 0 && !thay && A == 0 && P == 0 && Q == 0 && X == a_q);
        else begin
            assert (k <= N);
            assert (thay == (A != 0));                                   // A: các bit đã xét, có bit 1 chưa / a 1 seen yet
            assert (thay || k[2:0] == 0 || nua != 0);                    // chỉ bỏ được byte khi k chia hết cho 8 / bytes are skipped only at k = 8m
            assert (A == (Xa >> (W - j)));
            assert (thay || dem || khong || (P == 0 && Q == 0 && R == 0));
            assert (lech == 0);                        // phần chưa xét còn nguyên / the bits still to use are intact
            if (nhan) assert (X == (Xj | A) && Q == A && R == P[W-1:0]);
            if (o < 2) begin                                             // clz, ctz: số bit 0 trong j bit đã xét / zeros in the j bits seen
                assert (R[6:0] == R && (thay || R == j));
                if (thay && o == 0) assert (R < j && (A >> (j - 1 - R[6:0])) == 1);
                if (thay && o == 1) assert (R < j && (A >> R[6:0] & 1) == 1 && duoi == 0);
            end
            assert (khong == (chia && b_q == 0));
            if (chia && b_q != 0) begin
                assert (X == (Xj | Q) && Q < ({{W{1'b0}}, 1'b1} << j));
                assert ({{W{1'b0}}, A} == P + {{W{1'b0}}, R} && P[2*W-1:W] == 0);
                assert (R < ub);
                assert (ub != 1 || Q == A);                              // để suy ra bẫy tràn / for the overflow trap:
                assert (cao_q == 0 || (ub == 1 && A >> (j - 1'b1) == 1));  // bit thương cao nhất = 1 chỉ khi |b| = 1 / the top quotient bit is 1 only if |b| = 1
            end
        end
        if (xong) begin
            assert (A == ua);                                            // đủ mọi bit / every bit used
            assert (bay == 2'd2 ? khong : !khong && (bay == 0 || o == 6));
            if (!chia) assert (kq == R);
            if (chia && b_q != 0) begin
                if (o[3]) begin                                          // dư / remainder: a = ±P + r, r cùng dấu a / r has a's sign
                    assert (((sa ? -P[W-1:0] : P[W-1:0]) + kq & M1) == a_q);
                    assert ((kq & M1) == 0 || !sgn || ((kq & MIN) != 0) == sa);
                end else assert ((kq & M1) == ((sa ^ sb ? -Q : Q) & M1));    // thương / quotient
                assert ((bay == 2'd3) == (o == 6 && a_q == MIN && b_q == M1));
            end
        end
    end
endmodule

// (3) Kiểm chéo ở W nhỏ, bắt đầu ở nhịp đầu / cross-check at small W, starting at the first clock
module kiem_cheo #(parameter W = 8) (input wire clk, input wire [3:0] l, input wire [W-1:0] a_in, input wire [W-1:0] b_in);
    reg dau = 1'b1; reg [3:0] o; reg [W-1:0] a_q, b_q;
    wire [3:0] lo = dau ? l : o; wire [W-1:0] a = dau ? a_in : a_q, b = dau ? b_in : b_q;
    wire xong; wire [W-1:0] kq; wire [1:0] bay;
    atx_nhieu_nhip #(W) d (.clk(clk), .start(dau), .op(8'h79 + lo), .a(a), .b(b), .dai(), .xong(xong), .kq(kq), .bay(bay), .soi());
    always @(posedge clk) begin dau <= 1'b0; if (dau) begin o <= l; a_q <= a_in; b_q <= b_in; end end
    integer i; reg [6:0] cz, tz, pc;
    always @* begin
        cz = W; tz = W; pc = 0;
        for (i = 0; i < W; i = i + 1) begin if (a_q[i]) cz = W - 1 - i; if (a_q[W-1-i]) tz = W - 1 - i; pc = pc + a_q[i]; end
    end
    wire [W-1:0] tich = a_q * b_q, qb = kq * b_q;
    always @* if (!dau && xong) case (o)
        4'd0: assert (kq == cz);
        4'd1: assert (kq == tz);
        4'd2: assert (kq == pc);
        4'd5: assert (kq == tich);
        4'd6: if (bay == 0) begin assert (b_q != 0); if (a_q[W-1] == 0 && b_q[W-1] == 0) assert (a_q - qb < b_q); end
        4'd7: if (bay == 0) begin assert (b_q != 0 && qb <= a_q); assert (a_q - qb < b_q); end
        default: ;
    endcase
endmodule
