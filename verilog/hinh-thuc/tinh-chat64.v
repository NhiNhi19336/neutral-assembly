// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Kiểm hình thức bộ tính i64 bằng Yosys sat: mỗi tính chất đúng với MỌI a, b 64 bit. Chạy: node verilog/mach.js hinh-thuc64
// Formal check of the i64 unit with Yosys sat: every property holds for ALL 64-bit a, b. Đẳng thức chia: hinh-thuc/chia.v.
module tinh_chat64 (input wire [7:0] op, input wire [63:0] a, input wire [63:0] b);
    `define A64(n, o, x, y) wire [63:0] n; wire [2:0] n``_t; wire n``_u, n``_k; \
        atx_alu64 i_``n (.op(o), .a(x), .b(y), .r(n), .trap(n``_t), .unary(n``_u), .known(n``_k));
    localparam [63:0] MIN = 64'h8000_0000_0000_0000, M1 = 64'hFFFF_FFFF_FFFF_FFFF;
    `A64(any, op, a, b)
    `A64(lts, 8'h53, a, b) `A64(gts, 8'h55, b, a) `A64(les, 8'h57, a, b) `A64(ges, 8'h59, a, b)
    `A64(ltu, 8'h54, a, b) `A64(gtu, 8'h56, b, a) `A64(leu, 8'h58, a, b) `A64(geu, 8'h5A, a, b)
    `A64(eq, 8'h51, a, b)  `A64(ne, 8'h52, a, b)  `A64(ez, 8'h50, a, b)
    `A64(sub, 8'h7D, a, b) `A64(add, 8'h7C, sub, b) `A64(xr, 8'h85, a, b) `A64(xr2, 8'h85, xr, b)
    `A64(shl, 8'h86, a, b) `A64(shl64, 8'h86, a, b + 64'd64) `A64(shl1_32, 8'h86, 64'd1, 64'd32) `A64(rl, 8'h89, a, b) `A64(rr, 8'h8A, rl, b)
    `A64(pc1, 8'h7B, a, b) `A64(pc0, 8'h7B, a, ~b) `A64(cz, 8'h79, a, b) `A64(tz, 8'h7A, a, b)
    `A64(e8, 8'hC2, a, b)  `A64(e16, 8'hC3, a, b) `A64(e32, 8'hC4, a, b)
    `A64(xs, 8'hAC, a, b)  `A64(xu, 8'hAD, a, b)  `A64(wr, 8'hA7, a, b) `A64(wxu, 8'hA7, a, xu)
    `A64(ds, 8'h7F, a, b)  `A64(rs, 8'h81, a, b)  `A64(du, 8'h80, a, b) `A64(ru, 8'h82, a, b)
    wire divop = op >= 8'h7F && op <= 8'h82;
    always @* begin
        // Bẫy: chỉ 4 phép chia, đúng điều kiện đặc tả. / Traps: only the 4 divisions, exactly as specified.
        if (!divop) assert (any_t == 3'd0);
        assert ((ds_t == 3'd2) == (b == 64'd0) && (du_t == 3'd2) == (b == 64'd0) && (ru_t == 3'd2) == (b == 64'd0) && (rs_t == 3'd2) == (b == 64'd0));
        assert ((ds_t == 3'd3) == (a == MIN && b == M1));
        assert (du_t != 3'd3 && ru_t != 3'd3 && rs_t != 3'd3);
        if (a == MIN && b == M1) assert (rs == 64'd0);
        if (b != 64'd0) assert (rs == 64'd0 || rs[63] == a[63]);
        // So sánh: 0 hay 1 (kết quả i32, 63 bit cao bằng 0), khớp nhau như quan hệ thứ tự. / Comparisons: 0/1, an order.
        assert (lts[63:1] == 0 && ltu[63:1] == 0 && eq[63:1] == 0 && ez[63:1] == 0);
        assert (lts == gts && les == (lts | eq) && ges == (lts ^ 64'd1) && eq == (ne ^ 64'd1));
        assert (ltu == gtu && leu == (ltu | eq) && geu == (ltu ^ 64'd1));
        assert (eq == {63'd0, a == b} && ez == {63'd0, b == 64'd0});
        assert (lts == {63'd0, (a ^ MIN) < (b ^ MIN)});
        // Vành mod 2^64; dời lấy mod 64; xoay trái rồi phải trả lại. / Ring mod 2^64; shift count mod 64; rotl/rotr inverse.
        assert (add == a && xr2 == a && shl == shl64 && rr == a);
        assert (shl1_32 == 64'h1_0000_0000);                               // dời 32 không bị lấy mod 32 / a shift by 32 is not taken mod 32
        // Đếm bit / bit counts
        assert (pc1 + pc0 == 64'd64);
        assert (cz <= 64'd64 && tz <= 64'd64 && (cz == 64'd64) == (b == 64'd0) && (tz == 64'd64) == (b == 64'd0));
        if (b != 64'd0) assert (b[63 - cz[5:0]] == 1'b1 && b[tz[5:0]] == 1'b1 && (cz == 0 || (b >> (64'd63 - cz)) == 64'd1));
        // Mở rộng dấu, đổi kiểu i32 <-> i64; gói rồi mở rộng không dấu trả lại 32 bit thấp. / Extensions and conversions.
        assert (e8[7:0] == b[7:0] && e8[63:8] == {56{b[7]}} && e16[15:0] == b[15:0] && e16[63:16] == {48{b[15]}});
        assert (e32[31:0] == b[31:0] && e32[63:32] == {32{b[31]}} && xs == e32);
        assert (xu == {32'd0, b[31:0]} && wr == {32'd0, b[31:0]} && wxu == xu);
    end
endmodule
