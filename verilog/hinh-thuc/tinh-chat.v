// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Kiểm hình thức bộ tính i32 bằng Yosys sat: mỗi tính chất đúng với MỌI a, b 32 bit (2^64 cặp), không phải vài ca thử.
// Formal check of the i32 unit with Yosys sat: every property holds for ALL 32-bit a, b (2^64 pairs), not a few samples.
//   yosys -p "read_verilog -formal verilog/alu.v verilog/hinh-thuc/tinh-chat.v; prep -flatten -top tinh_chat; sat -prove-asserts -verify"
//
// Chứng thêm: số dư rem_s cùng dấu số bị chia. Chưa chứng / not proven here: đẳng thức chia a = q·b + r ở 32 bit (SAT chạy quá 10 phút chưa xong); phần đó kiểm
// bằng mô phỏng: i32.wast, ca biên và ngẫu nhiên so với Node. / the division identity at 32 bits (SAT did not finish
// in 10 minutes); that part is checked by simulation against i32.wast and Node.
module tinh_chat (input wire [7:0] op, input wire [31:0] a, input wire [31:0] b);
    `define ALU(n, o, x, y) wire [31:0] n; wire [2:0] n``_t; wire n``_u, n``_k; \
        atx_alu i_``n (.op(o), .a(x), .b(y), .r(n), .trap(n``_t), .unary(n``_u), .known(n``_k));
    `ALU(any, op, a, b)                       // một mã lệnh bất kỳ / any opcode
    `ALU(lts, 8'h48, a, b) `ALU(gts, 8'h4A, b, a) `ALU(les, 8'h4C, a, b) `ALU(ges, 8'h4E, a, b)
    `ALU(ltu, 8'h49, a, b) `ALU(gtu, 8'h4B, b, a) `ALU(leu, 8'h4D, a, b) `ALU(geu, 8'h4F, a, b)
    `ALU(eq, 8'h46, a, b)  `ALU(ne, 8'h47, a, b)
    `ALU(sub, 8'h6B, a, b) `ALU(add, 8'h6A, sub, b) `ALU(xr, 8'h73, a, b) `ALU(xr2, 8'h73, xr, b)
    `ALU(shl, 8'h74, a, b) `ALU(shl32, 8'h74, a, b + 32'd32) `ALU(rl, 8'h77, a, b) `ALU(rr, 8'h78, rl, b)
    `ALU(pc1, 8'h69, a, b) `ALU(pc0, 8'h69, a, ~b) `ALU(cz, 8'h67, a, b) `ALU(tz, 8'h68, a, b)
    `ALU(e8, 8'hC0, a, b)  `ALU(e16, 8'hC1, a, b)
    `ALU(ds, 8'h6D, a, b)  `ALU(rs, 8'h6F, a, b) `ALU(du, 8'h6E, a, b) `ALU(ru, 8'h70, a, b)
    wire divop = op == 8'h6D || op == 8'h6E || op == 8'h6F || op == 8'h70;
    always @* begin
        // Bẫy: chỉ 4 phép chia mới bẫy được, và đúng điều kiện đặc tả. / Traps: only the 4 divisions, exactly as specified.
        if (!divop) assert (any_t == 3'd0);
        assert ((ds_t == 3'd2) == (b == 32'd0) && (du_t == 3'd2) == (b == 32'd0) && (ru_t == 3'd2) == (b == 32'd0) && (rs_t == 3'd2) == (b == 32'd0));
        assert ((ds_t == 3'd3) == (a == 32'h8000_0000 && b == 32'hFFFF_FFFF));
        assert (du_t != 3'd3 && ru_t != 3'd3 && rs_t != 3'd3);
        if (a == 32'h8000_0000 && b == 32'hFFFF_FFFF) assert (rs == 32'd0);   // MIN rem_s -1 = 0
        if (b != 32'd0) assert (rs == 32'd0 || rs[31] == a[31]);          // số dư cùng dấu số bị chia / remainder has the dividend's sign
        // Kết quả so sánh chỉ là 0 hoặc 1, và khớp nhau như quan hệ thứ tự. / Comparisons give 0/1 and agree as an order.
        assert (lts[31:1] == 0 && ltu[31:1] == 0 && eq[31:1] == 0);
        assert (lts == gts && les == (lts | eq) && ges == (lts ^ 32'd1) && eq == (ne ^ 32'd1));
        assert (ltu == gtu && leu == (ltu | eq) && geu == (ltu ^ 32'd1));
        assert (eq == {31'd0, a == b});
        // Thứ tự có dấu = thứ tự không dấu sau khi lật bit dấu. / Signed order = unsigned order with the sign bit flipped.
        assert (lts == {31'd0, (a ^ 32'h8000_0000) < (b ^ 32'h8000_0000)});
        // Vành số nguyên mod 2^32: (a - b) + b = a; xor hai lần trả lại. / Ring mod 2^32: (a - b) + b = a; xor twice is identity.
        assert (add == a && xr2 == a);
        // Số dời lấy mod 32; xoay trái rồi xoay phải trả lại. / Shift count mod 32; rotl then rotr is identity.
        assert (shl == shl32 && rr == a);
        // Đếm bit: popcnt(x) + popcnt(~x) = 32; clz, ctz trong 0..32, và = 32 đúng khi x = 0.
        assert (pc1 + pc0 == 32'd32);
        assert (cz <= 32'd32 && tz <= 32'd32 && (cz == 32'd32) == (b == 32'd0) && (tz == 32'd32) == (b == 32'd0));
        if (b != 32'd0) assert (b[31 - cz[4:0]] == 1'b1 && b[tz[4:0]] == 1'b1 && (b >> (32'd32 - cz)) == 32'd0 && (cz == 0 || (b >> (32'd31 - cz)) == 32'd1));
        // Mở rộng dấu: giữ byte thấp, các bit trên bằng bit dấu. / Sign extension: low part kept, high bits equal the sign bit.
        assert (e8[7:0] == b[7:0] && e8[31:8] == {24{b[7]}} && e16[15:0] == b[15:0] && e16[31:16] == {16{b[15]}});
    end
endmodule
