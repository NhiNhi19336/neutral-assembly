// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Kiểm hình thức bộ tính i32 bằng Yosys sat: mỗi tính chất đúng với MỌI a, b 32 bit (2^64 cặp), không phải vài ca thử.
// Formal check of the i32 unit with Yosys sat: every property holds for ALL 32-bit a, b (2^64 pairs), not a few samples.
// Bộ tính rộng 64 bit nhận i32 với 32 bit cao = 0, như trong lõi; bản chỉ i32 (W = 32) phải cho cùng kết quả ở mọi mã lệnh.
// The 64-bit unit gets i32 values with the high 32 bits zero, as in the core; the i32-only unit (W = 32) must agree on every opcode.
// Chạy / run: node verilog/mach.js hinh-thuc. Nhân, chia, dư, clz, ctz, popcnt: hinh-thuc/chia.v.
module tinh_chat (input wire [7:0] op, input wire [31:0] a, input wire [31:0] b);
    `define ALU(n, o, x, y) wire [31:0] n, n``_c; atx_alu #(64) i_``n (.op(o), .a({32'd0, x}), .b({32'd0, y}), .r({n``_c, n}));
    `ALU(any, op, a, b)                       // một mã lệnh i32 bất kỳ / any i32 opcode
    wire [31:0] any32; atx_alu #(32) i_any32 (.op(op), .a(a), .b(b), .r(any32));
    wire lenh32 = (op >= 8'h45 && op <= 8'h4F) || (op >= 8'h67 && op <= 8'h78) || op == 8'hC0 || op == 8'hC1;
    `ALU(lts, 8'h48, a, b) `ALU(gts, 8'h4A, b, a) `ALU(les, 8'h4C, a, b) `ALU(ges, 8'h4E, a, b)
    `ALU(ltu, 8'h49, a, b) `ALU(gtu, 8'h4B, b, a) `ALU(leu, 8'h4D, a, b) `ALU(geu, 8'h4F, a, b)
    `ALU(eq, 8'h46, a, b)  `ALU(ne, 8'h47, a, b)
    `ALU(sub, 8'h6B, a, b) `ALU(add, 8'h6A, sub, b) `ALU(xr, 8'h73, a, b) `ALU(xr2, 8'h73, xr, b)
    `ALU(shl, 8'h74, a, b) `ALU(shl32, 8'h74, a, b + 32'd32) `ALU(rl, 8'h77, a, b) `ALU(rr, 8'h78, rl, b)
    `ALU(e8, 8'hC0, b, b)  `ALU(e16, 8'hC1, b, b) `ALU(ez, 8'h45, b, b)
    always @* begin
        if (lenh32) assert (any == any32 && any_c == 32'd0);     // hai bề rộng khớp nhau; 32 bit cao = 0 / both widths agree, high half 0
        // Kết quả so sánh chỉ là 0 hoặc 1, và khớp nhau như quan hệ thứ tự. / Comparisons give 0/1 and agree as an order.
        assert (lts[31:1] == 0 && ltu[31:1] == 0 && eq[31:1] == 0);
        assert (lts == gts && les == (lts | eq) && ges == (lts ^ 32'd1) && eq == (ne ^ 32'd1));
        assert (ltu == gtu && leu == (ltu | eq) && geu == (ltu ^ 32'd1));
        assert (eq == {31'd0, a == b} && ez == {31'd0, b == 32'd0});
        // Thứ tự có dấu = thứ tự không dấu sau khi lật bit dấu. / Signed order = unsigned order with the sign bit flipped.
        assert (lts == {31'd0, (a ^ 32'h8000_0000) < (b ^ 32'h8000_0000)});
        // Vành số nguyên mod 2^32: (a - b) + b = a; xor hai lần trả lại. / Ring mod 2^32: (a - b) + b = a; xor twice is identity.
        assert (add == a && xr2 == a);
        // Số dời lấy mod 32; xoay trái rồi xoay phải trả lại. / Shift count mod 32; rotl then rotr is identity.
        assert (shl == shl32 && rr == a);
        // Mở rộng dấu: giữ byte thấp, các bit trên bằng bit dấu. / Sign extension: low part kept, high bits equal the sign bit.
        assert (e8[7:0] == b[7:0] && e8[31:8] == {24{b[7]}} && e16[15:0] == b[15:0] && e16[31:16] == {16{b[15]}});
    end
endmodule
