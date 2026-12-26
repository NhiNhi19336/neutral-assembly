// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
`timescale 1ns/1ps
// Nhân, chia, dư, clz, ctz, popcnt: nhiều nhịp, một bit mỗi nhịp, dùng chung hai thanh ghi R, X và một bộ cộng cho cả i32
// lẫn i64, không dùng toán tử * / % của Verilog. Viết tường minh để chứng hình thức được (hinh-thuc/chia.v).
// Multiply, divide, remainder, clz, ctz, popcnt: many clocks, one bit per clock, all sharing two registers R, X and one adder
// for both i32 and i64, without Verilog's * / %. Written out so it can be proven formally (hinh-thuc/chia.v).

// Một bước, u = b khi nhân, u + c = -|b| khi chia. Đưa bit y (cao nhất còn lại của X) vào từ bit cao:
// One step, u = b to multiply, u + c = -|b| to divide. Bit y (the top remaining bit of X) comes in from the high end:
//   chia / divide:  t = 2r + y; lay = t >= |b|; r2 = lay ? t - |b| : t
//   nhân / multiply: t = 2r;    lay = y;        r2 = lay ? t + b : t
module atx_buoc #(parameter W = 64) (
    input  wire [W-1:0] r, u,
    input  wire         c, y, nhan,
    output wire         lay,
    output wire [W-1:0] r2
);
    wire [W-1:0] t = {r[W-2:0], y & !nhan};
    wire [W:0]   s = {1'b0, t} + {1'b0, u} + c;
`ifdef LOI_CAI_CHIA_BUOC                                     // lỗi cài: bỏ qua t = |b| / planted: misses t = |b|
    assign lay = nhan ? y : (r[W-1] | (s[W] & s[W-1:0] != 0));
`else
    assign lay = nhan ? y : (r[W-1] | s[W]);
`endif
    assign r2 = lay ? s[W-1:0] : t;
endmodule

// start = 1 một nhịp để bắt đầu; a, b giữ nguyên tới khi xong = 1, lúc đó kq, bay đúng. Nhịp đầu (dau) lấy X = |a| (i32 dời
// lên nửa cao để chỉ chạy 32 bước) bằng chính bộ đặt dấu của kết quả, và bước với t = 0: lay = 1 đúng khi b = 0.
// start = 1 for one clock; a, b stay the same until xong = 1, then kq and bay are valid. The first clock (dau) makes X = |a|
// (i32 moved to the high half, so 32 steps are enough) with the result's own negator, and steps with t = 0: lay = 1 exactly
// when b = 0.
module atx_nhieu_nhip #(parameter W = 64) (
    input  wire         clk, start,
    input  wire [7:0]   op,
    input  wire [W-1:0] a, b,
    output wire         dai,       // op thuộc bộ này / op belongs to this unit
    output wire         xong,
    output wire [W-1:0] kq,
    output wire [1:0]   bay,       // 2 chia 0 / divide by zero, 3 tràn MIN/-1 / overflow
    output wire [2*W+19:0] soi      // trạng thái, chỉ cho bàn chứng / internal state, for the proofs only
);
    localparam H = W == 64 ? 32 : W;                          // độ rộng phép i32 / width of an i32 op
    wire       i32 = W == 64 && op <= 8'h78;                  // phép i32 trong bộ 64 bit / an i32 op in the 64-bit unit
    wire [7:0] o = op - (op <= 8'h78 ? 8'h67 : 8'h79);                // 0 clz, 1 ctz, 2 popcnt, 5 mul, 6 div_s, 7 div_u, 8 rem_s, 9 rem_u
    wire       cd = o[3:0] > 5;
    wire       sgn = cd && !o[0];
    assign     dai = (op >= 8'h67 && op <= 8'h70 || op >= 8'h79 && op <= 8'h82) && o[3:0] != 3 && o[3:0] != 4;

    reg          w32, dem, nhan, chia, du, xet_tran, sa, sb;      // loại phép, dấu; chốt lúc start / operation and signs, latched at start
    reg  [1:0]   loai;                                        // clz, ctz, popcnt
    reg  [W-1:0] R, X;
    reg  [6:0]   k;                                           // số bước còn lại / steps left
    reg          dau, khong, thay;                            // nhịp đầu, b = 0, đã gặp bit 1 / first clock, b = 0, a 1 was seen
    initial begin dau = 1'b0; k = 7'd0; end
    assign xong = !dau && k == 0;

    wire         lay;
    wire         tru = chia & !sb;
    wire         y = X[W-1] & !dau;                           // bit đang xét / the bit in turn
    wire [W-1:0] u, r2;
    assign u = (b ^ {W{tru}}) | ({W{chia & w32}} & ~({W{1'b1}} >> (W - H)));     // chia i32: mở rộng dấu / i32 division: sign-extend
`ifdef LOI_CAI_NHAN                                           // lỗi cài: bỏ bit 1 cao nhất của số nhân / planted: drops the multiplier's top set bit
    wire yb = y & !(nhan & !thay);
`else
    wire yb = y;
`endif
    atx_buoc #(W) buoc (.r(R), .u(u), .c(tru), .y(yb), .nhan(nhan), .lay(lay), .r2(r2));

    // Đếm bit nằm ở R[6:0] / the bit count lives in R[6:0]
    wire [6:0] d2 = (loai[0] & y) ? 7'd0 : R[6:0] + (loai[1] ? y : loai[0] | !(thay | y));
    // Các byte 0 đầu của X không đổi R (vẫn 0): bỏ cả byte một nhịp. / Leading zero bytes of X leave R at 0: skip a byte per clock.
`ifdef LOI_CAI_BO_BYTE                                        // lỗi cài: bỏ cả byte 0 ở giữa / planted: skips zero bytes in the middle too
    wire       nhay = k >= 8 && X[W-1 -: 8] == 8'd0;
`else
    wire       nhay = !thay && k != 0 && X[W-1 -: 8] == 8'd0;
`endif
    always @(posedge clk) begin
        if (start) begin
            {w32, dem, nhan, chia, du, loai} <= {i32, o[3:0] < 4'd3, o[3:0] == 4'd5, cd, o[3], o[1:0]};
            sa <= sgn & (i32 ? a[H-1] : a[W-1]); sb <= sgn & (i32 ? b[H-1] : b[W-1]); xet_tran <= sgn & !o[3];
            X <= a; R <= 0; thay <= 1'b0; dau <= 1'b1;
        end else if (dau) begin
            X <= kq; if (w32) X[W-1:W-H] <= kq[H-1:0];
            khong <= lay & chia; k <= w32 ? H : W; dau <= 1'b0;
        end else if (nhay) begin
            X <= X << 8; k[6:3] <= k[6:3] - 1'b1;
            if (dem & !loai[1]) R[6:3] <= R[6:3] + 1'b1;
        end else if (k != 0) begin
            X <= {X[W-2:0], lay};
            if (dem) R[6:0] <= d2; else R <= r2;
            thay <= thay | y; k <= k - 1'b1;
        end
    end

    assign soi = {w32, dem, nhan, chia, du, loai, xet_tran, sa, sb, khong, dau, thay, k, R, X};

    // Đặt dấu: |a| ở nhịp đầu, kết quả lúc xong / the sign: |a| in the first clock, the result at the end
`ifdef LOI_CAI_CHIA_DAU                                       // lỗi cài: số dư theo dấu số chia / planted: remainder takes the divisor sign
    wire am = dau ? sa : du ? sb : sa ^ sb;
`else
    wire am = sa ^ (sb & !dau & !du);
`endif
    assign kq  = ((dau | (chia & !du) ? X : R) ^ {W{am}}) + am;
    assign bay = khong ? 2'd2 : (xet_tran & sa == sb & (w32 ? X[H-1] : X[W-1])) ? 2'd3 : 2'd0;
endmodule
