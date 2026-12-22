// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
`timescale 1ns/1ps
// Lõi máy ngăn xếp chạy thẳng byte lệnh WebAssembly (tập i32, i64), mỗi nhịp đọc một byte ROM. Ngăn xếp rộng 64 bit;
// giá trị i32 nằm ở 32 bit thấp, 32 bit cao luôn là 0. / The stack is 64 bits wide; i32 values sit in the low 32 bits,
// the high 32 bits are always 0.
// ROM giữ đúng các byte thân hàm như trong tệp .wasm; bảng hàm và bộ nhớ đầu do verilog/nap.js dựng từ tệp .wasm.
// Nhảy tới cuối khối (br, if sai, else) thì lõi tự quét tới byte end tương ứng, không cần bảng phụ.
// A stack-machine core that runs WebAssembly instruction bytes directly (i32, i64 subset), one ROM byte per clock.
// The ROM holds the function body bytes exactly as in the .wasm file; the function table and initial memory are
// built from the .wasm file by verilog/nap.js. Jumps to the end of a block are found by scanning forward.
//
// Mã bẫy / trap codes: 1 unreachable, 2 chia 0 / divide by zero, 3 tràn khi chia / division overflow,
// 4 ngoài bộ nhớ / memory out of bounds, 5 hết ngăn xếp / stack exhausted, 6 mã lệnh ngoài tập / opcode outside
// the subset, 7 ngăn xếp tụt dưới đáy khối / stack below the block base (mã hợp lệ không bao giờ gặp / valid code never hits it),
// 8 call_indirect ngoài bảng / table index out of bounds, 10 call_indirect ô rỗng hoặc sai kiểu / null slot or type mismatch.
module atx_core #(
    parameter ROM_AW = 16,   // ROM 2^ROM_AW byte
    parameter MEM_AW = 16,   // bộ nhớ / memory 2^MEM_AW byte
    parameter VS_AW  = 12,   // ngăn xếp giá trị (cả biến cục bộ) / value stack (locals included)
    parameter CS_AW  = 8,    // ngăn xếp khối / block stack
    parameter FS_AW  = 8,    // ngăn xếp lời gọi / call stack
    parameter NF_AW  = 8,    // số hàm tối đa 2^NF_AW / max functions
    parameter TB_AW  = 8,    // bảng hàm 0 tối đa 2^TB_AW ô / table 0 entries
    parameter TY_AW  = 8,    // số kiểu tối đa 2^TY_AW / max types
`ifdef ATX_CHI_I32
    parameter I64    = 0     // 0: chỉ i32 (vừa iCE40), lệnh i64 bẫy 6 / i32 only (fits iCE40), i64 ops trap 6
`else
    parameter I64    = 1     // 1: đủ i32 và i64 / both i32 and i64
`endif
)(
    input  wire              clk,
    input  wire              rst_n,     // xóa đồng bộ / synchronous reset
    input  wire [NF_AW-1:0]  start_fn,  // hàm chạy đầu / function to run
    input  wire [VS_AW:0]    nargs,     // số đối số, đã đặt sẵn ở vs[0..] / argument count, already in vs[0..]
    // Cổng nạp / load port: sel 0 ROM, 1 bảng hàm / function table, 2 info, 3 bộ nhớ / memory, 4 ngăn xếp / value stack,
    // 5 bảng 0 (call_indirect) / table 0, 6 kiểu của từng hàm / per-function type, 7 kiểu theo chỉ số kiểu / type index map
    input  wire              ld_we,
    input  wire [2:0]        ld_sel,
    input  wire [31:0]       ld_addr,
    input  wire [31:0]       ld_data,
    output reg               halted,
    output reg  [3:0]        trap,
    output reg               has_result,
    output reg  [63:0]       result
);
    localparam VS_N = 1 << VS_AW, CS_N = 1 << CS_AW, FS_N = 1 << FS_AW;

    reg [7:0]  rom  [0:(1<<ROM_AW)-1];
    reg [31:0] fnt  [0:(4<<NF_AW)-1];   // mỗi hàm 4 ô / 4 words per function: đầu thân / body start, số tham số / params, số biến thêm / extra locals, số kết quả / results
    reg [31:0] info [0:3];              // [0] giới hạn bộ nhớ (byte) / memory limit in bytes, [1] số hàm / function count, [2] số ô bảng 0 / table 0 size
    reg [31:0] tbl  [0:(1<<TB_AW)-1];   // ô bảng 0: chỉ số hàm, FFFFFFFF = rỗng / table 0: function index, FFFFFFFF = null
    reg [31:0] fty  [0:(1<<NF_AW)-1];   // kiểu (đã gộp kiểu trùng) của từng hàm / canonical type of each function
    reg [31:0] tyc  [0:(1<<TY_AW)-1];   // chỉ số kiểu -> kiểu đã gộp / type index -> canonical type
    // Bộ nhớ và ngăn xếp giá trị: mỗi cái một cổng đọc đồng bộ, một cổng ghi, để tổng hợp ra RAM khối của FPGA.
    // Memory and value stack: one synchronous read port and one write port each, so they map to FPGA block RAM.
    (* ram_style = "block" *) reg [7:0]  mem  [0:(1<<MEM_AW)-1];
    localparam VW = I64 ? 64 : 32;      // độ rộng một ô ngăn xếp / stack slot width
    localparam DW = I64 ? 64 : 32;      // độ rộng bộ chia, bộ nhân / divider, multiplier width
    (* ram_style = "block" *) reg [VW-1:0] vs [0:VS_N-1];
    reg              c_loop [0:CS_N-1];
    reg              c_ar   [0:CS_N-1];
    reg [ROM_AW-1:0] c_pc   [0:CS_N-1];
    reg [VS_AW:0]    c_h    [0:CS_N-1];
    reg [ROM_AW-1:0] f_ret  [0:FS_N-1];
    reg [VS_AW:0]    f_lb   [0:FS_N-1];
    reg [VS_AW:0]    f_ob   [0:FS_N-1];
    reg [CS_AW:0]    f_cb   [0:FS_N-1];
    reg [NF_AW-1:0]  f_fn   [0:FS_N-1];

    reg [ROM_AW-1:0] pc;
    reg [VS_AW:0]    sp, lb, ob;          // đỉnh, đáy khung (biến cục bộ), đáy toán hạng / top, frame base (locals), operand base
    reg [CS_AW:0]    csp, cb;             // đỉnh ngăn xếp khối, đáy của hàm đang chạy / block top, current function's base
    reg [FS_AW:0]    fsp;
    reg [NF_AW-1:0]  cur_fn;
    reg [4:0]        st;
    reg [63:0]       t0, t1, t2;          // ba ô đỉnh ngăn xếp, đọc lại ở S_NAP / the top three stack slots, reloaded in S_NAP
    reg [1:0]        napc;                // bước đọc trong S_NAP / read step in S_NAP
    reg [4:0]        nap_sau;             // trạng thái sau S_NAP / state after S_NAP
    reg [3:0]        mi;                  // byte thứ mấy của lệnh nạp, ghi bộ nhớ / byte index of a memory access
    reg [63:0]       ldv;                 // các byte đã đọc / bytes read so far
    reg              vw_en;               // yêu cầu ghi ngăn xếp, ghi ở nhịp sau / stack write request, done next clock
    reg [VS_AW-1:0]  vw_a;
    reg [VW-1:0]     vw_d;
    reg [VW-1:0]     vs_qn;               // dữ liệu đọc ngăn xếp / stack read data
    wire [63:0]      vs_q = vs_qn;
    reg [7:0]        m_q;                 // dữ liệu đọc bộ nhớ / memory read data
    reg [7:0]        op;
    reg [63:0]       imm;                 // toán hạng; i64.const cần đủ 64 bit / immediate; i64.const needs all 64 bits
    reg [31:0]       imm2;                // LEB đầu của lệnh hai LEB / first LEB of a two-LEB op
    reg [6:0]        sh;
    reg [31:0]       nleb;                // số LEB còn phải đọc, bỏ / LEBs left to read or skip
    reg              brt_ph;              // br_table: 0 đang đọc số nhãn / reading the count, 1 đang đọc nhãn / reading labels
    reg [31:0]       brt_n, brt_i, brt_sel, brt_lab;
    reg              sgn, scan_if;
    reg [CS_AW:0]    scan_in;             // độ sâu khối lồng khi quét / nesting depth while scanning
    reg [31:0]       scan_rem;            // số end còn phải vượt / ends still to pass
    reg [31:0]       zcnt;

    localparam S_START = 5'd0, S_ZERO = 5'd1, S_FETCH = 5'd2, S_LEB = 5'd3, S_EXEC = 5'd4, S_BR = 5'd5,
               S_RET = 5'd6, S_CALL = 5'd7, S_SCAN = 5'd8, S_SKIP = 5'd9, S_HALT = 5'd10, S_BRT = 5'd11, S_SKIPC = 5'd12,
               S_CHO = 5'd13,                     // chờ bộ nhân, bộ chia nhiều nhịp / wait for the multi-cycle units
               S_NAP = 5'd14,                     // đọc ba ô đỉnh ngăn xếp vào t0, t1, t2 / load the top three slots
               S_LGET = 5'd15,                    // local.get: đọc ô biến / read the local
               S_MEM = 5'd16;                     // nạp, ghi bộ nhớ từng byte / load or store one byte per clock

    // Loại toán hạng sau mã lệnh / immediate kind: 0 không có / none, 1 một LEB không dấu / one unsigned LEB,
    // 2 một LEB có dấu / one signed LEB, 3 một byte kiểu khối / one block-type byte, 4 hai LEB (căn lề, độ lệch; hay kiểu,
    // bảng của call_indirect) / two LEBs, 5 br_table: số nhãn rồi từng ấy + 1 LEB / a count, then count + 1 LEBs.
    // 7 = ngoài tập / outside the subset.
    // Lệnh dùng i64 (hằng, nạp, ghi, tính, đổi kiểu); bản chỉ i32 coi là lệnh lạ.
    // Ops that use i64 (const, load, store, arithmetic, conversion); the i32-only build treats them as unknown.
    function op64(input [7:0] o);
        op64 = o == 8'h29 || (o >= 8'h30 && o <= 8'h35) || o == 8'h37 || (o >= 8'h3C && o <= 8'h3E) || o == 8'h42 ||
               (o >= 8'h50 && o <= 8'h5A) || (o >= 8'h79 && o <= 8'h8A) || o == 8'hA7 || o == 8'hAC || o == 8'hAD ||
               (o >= 8'hC2 && o <= 8'hC4);
    endfunction
    function [2:0] ikind(input [7:0] o);
        if (!I64 && op64(o)) ikind = 3'd7;
        else case (o)
            8'h00, 8'h01, 8'h05, 8'h0B, 8'h0F, 8'h1A, 8'h1B: ikind = 3'd0;
            8'h02, 8'h03, 8'h04: ikind = 3'd3;
            8'h0C, 8'h0D, 8'h10, 8'h20, 8'h21, 8'h22: ikind = 3'd1;
            8'h0E: ikind = 3'd5;
            8'h11: ikind = 3'd4;
            8'h41, 8'h42: ikind = 3'd2;
            8'h28, 8'h29, 8'h2C, 8'h2D, 8'h2E, 8'h2F, 8'h30, 8'h31, 8'h32, 8'h33, 8'h34, 8'h35,
            8'h36, 8'h37, 8'h3A, 8'h3B, 8'h3C, 8'h3D, 8'h3E: ikind = 3'd4;
            default: ikind = ((o >= 8'h45 && o <= 8'h5A) || (o >= 8'h67 && o <= 8'h8A) || o == 8'hA7 || o == 8'hAC || o == 8'hAD ||
                              (o >= 8'hC0 && o <= 8'hC4)) ? 3'd0 : 3'd7;
        endcase
    endfunction

    wire [31:0] alu_r;
    wire [63:0] a64_r;
    wire [2:0]  alu_t, a64_t;
    wire        alu_un, alu_k, a64_un, a64_k;
    atx_alu   alu   (.op(op), .a(t1[31:0]), .b(t0[31:0]), .r(alu_r), .trap(alu_t), .unary(alu_un), .known(alu_k));
    generate if (I64) begin : g64
        atx_alu64 alu64 (.op(op), .a(t1), .b(t0), .r(a64_r), .trap(a64_t), .unary(a64_un), .known(a64_k));
    end else begin : g32
        assign a64_r = 64'd0; assign a64_t = 3'd0; assign a64_un = 1'b0; assign a64_k = 1'b0;
    end endgenerate
    // Kết quả i32 ghi kèm 32 bit cao bằng 0 / i32 results are written with the high 32 bits zero
    wire [63:0] au_r  = a64_k ? a64_r : {32'd0, alu_r};
    wire [2:0]  au_t  = a64_k ? a64_t : alu_t;
    wire        au_un = a64_k ? a64_un : alu_un;
    wire        au_ok = a64_k | alu_k;

    // Nhân, chia, dư (i32 và i64) chạy trên bộ nhân, bộ chia nhiều nhịp dùng chung, rộng 64 bit (chia.v). Toán hạng i32
    // mở rộng lên 64 bit (có dấu cho div_s, rem_s), kết quả lấy 32 bit thấp. Bẫy vẫn do bộ tính quyết trước khi chạy.
    // mul, div, rem (i32 and i64) run on shared 64-bit multi-cycle units (chia.v). i32 operands are extended to 64 bits
    // (sign-extended for div_s, rem_s), the result is the low 32 bits. Traps are still decided by the units above first.
    wire        is_mul = op == 8'h6C || op == 8'h7E;
    wire        is_div = (op >= 8'h6D && op <= 8'h70) || (op >= 8'h7F && op <= 8'h82);
    wire        is_rem = op == 8'h6F || op == 8'h70 || op == 8'h81 || op == 8'h82;
    wire        w32    = op <= 8'h78;                                         // phép i32 / an i32 op
    wire        dsgn   = op == 8'h6D || op == 8'h6F || op == 8'h7F || op == 8'h81;
    wire [63:0] ma64   = w32 ? (dsgn ? {{32{t1[31]}}, t1[31:0]} : {32'd0, t1[31:0]}) : t1;
    wire [63:0] mb64   = w32 ? (dsgn ? {{32{t0[31]}}, t0[31:0]} : {32'd0, t0[31:0]}) : t0;
    wire        go     = st == S_EXEC && !under && au_ok && au_t == 3'd0 && (is_mul || is_div);
    wire        d_busy, m_busy;
    wire [DW-1:0] d_q, d_r, m_p;
    atx_chia_nhip #(DW) chia (.clk(clk), .start(go && is_div), .a(ma64[DW-1:0]), .b(mb64[DW-1:0]), .sgn(dsgn), .busy(d_busy), .q(d_q), .r(d_r),
                              .dbg_R(), .dbg_Q(), .dbg_X(), .dbg_ub(), .dbg_k(), .dbg_sa(), .dbg_sb());
    atx_nhan_nhip #(DW) nhan (.clk(clk), .start(go && is_mul), .a(ma64[DW-1:0]), .b(mb64[DW-1:0]), .busy(m_busy), .p(m_p));
    wire [DW-1:0] cham_n = is_mul ? m_p : is_rem ? d_r : d_q;
    wire [63:0]   cham   = cham_n;                                            // kết quả chậm / slow result

    // Số giá trị lệnh lấy khỏi ngăn xếp, để kiểm không tụt dưới đáy khối (đúng quy tắc kiểm hợp lệ của WASM).
    // Values an opcode pops, to check the stack never goes below the block base (the WASM validation rule).
    function [1:0] pops(input [7:0] o, input un);
        case (o)
            8'h04, 8'h0D, 8'h0E, 8'h11, 8'h1A, 8'h21, 8'h22, 8'h28, 8'h29, 8'h2C, 8'h2D, 8'h2E, 8'h2F,
            8'h30, 8'h31, 8'h32, 8'h33, 8'h34, 8'h35: pops = 2'd1;
            8'h36, 8'h37, 8'h3A, 8'h3B, 8'h3C, 8'h3D, 8'h3E: pops = 2'd2;
            8'h1B: pops = 2'd3;
            default: pops = (o >= 8'h45 && o <= 8'hC4 && ikind(o) == 3'd0) ? (un ? 2'd1 : 2'd2) : 2'd0;
        endcase
    endfunction
    wire [VS_AW:0] base = (csp > cb) ? c_h[csp - 1'b1] : ob;
    wire           under = (sp < base) || (sp - base < {{(VS_AW-1){1'b0}}, pops(op, au_un)});

    // Bộ nhớ: địa chỉ hiệu dụng 33 bit, kiểm biên theo giới hạn trong info[0].
    // Memory: 33-bit effective address, bounds checked against info[0].
    wire        isst = op == 8'h36 || op == 8'h37 || (op >= 8'h3A && op <= 8'h3E);
    wire [32:0] ea = (isst ? {1'b0, t1[31:0]} : {1'b0, t0[31:0]}) + {1'b0, imm[31:0]};
    wire [3:0]  msz = (op == 8'h29 || op == 8'h37) ? 4'd8 :
                      (op == 8'h28 || op == 8'h34 || op == 8'h35 || op == 8'h36 || op == 8'h3E) ? 4'd4 :
                      (op == 8'h2E || op == 8'h2F || op == 8'h32 || op == 8'h33 || op == 8'h3B || op == 8'h3D) ? 4'd2 : 4'd1;
    wire        oob = ({1'b0, ea} + {30'd0, msz}) > {2'b0, info[0]};
    wire [MEM_AW-1:0] ma = ea[MEM_AW-1:0];
    wire [7:0]  m0 = ldv[7:0], m1 = ldv[15:8], m2 = ldv[23:16], m3 = ldv[31:24],
                m4 = ldv[39:32], m5 = ldv[47:40], m6 = ldv[55:48], m7 = ldv[63:56];

    // Cổng đọc ngăn xếp: địa chỉ theo trạng thái, dữ liệu ra ở nhịp sau. / Stack read port: address by state, data next clock.
    // Ngoài S_NAP luôn đọc sp-1, nên khi vào S_NAP từ S_FETCH, S_LEB thì t0 đã sẵn ở vs_q.
    // Outside S_NAP the port always reads sp-1, so on entry from S_FETCH, S_LEB the top is already in vs_q.
    wire [VS_AW-1:0] vs_ra = (st == S_LGET) ? (lb[VS_AW-1:0] + imm[VS_AW-1:0]) :
                             (st != S_NAP || napc == 2'd3) ? (sp[VS_AW-1:0] - 1'b1) :
                             (napc == 2'd0) ? (sp[VS_AW-1:0] - 2'd2) : (sp[VS_AW-1:0] - 2'd3);
    wire [1:0]       can = (pops(op, au_un) == 2'd0) ? 2'd1 : pops(op, au_un);   // số ô đỉnh lệnh cần / top slots the opcode needs
    // Cổng ghi ngăn xếp: cổng nạp (ld_sel 4) hoặc yêu cầu từ nhịp trước. / Stack write port: load port or last clock's request.
    wire             vs_we = (ld_we && ld_sel == 3'd4) || (vw_en && rst_n);   // không ghi khi đặt lại / no write in reset
    wire [VS_AW-1:0] vs_wa = (ld_we && ld_sel == 3'd4) ? ld_addr[VS_AW-1:0] : vw_a;
    wire [63:0]      vs_wd = (ld_we && ld_sel == 3'd4) ? {32'd0, ld_data} : vw_d;
    always @(posedge clk) begin
        if (vs_we) vs[vs_wa] <= vs_wd;
        vs_qn <= (vs_we && vs_wa == vs_ra) ? vs_wd[VW-1:0] : vs[vs_ra];   // ghi rồi đọc cùng ô: lấy dữ liệu mới / same slot: new data
    end
    // Cổng đọc, ghi bộ nhớ: một byte mỗi nhịp. / Memory ports: one byte per clock.
    wire [MEM_AW-1:0] miw = mi;              // mở rộng hoặc cắt theo MEM_AW / widened or cut to MEM_AW
    wire [MEM_AW-1:0] m_ra = ma + miw;
    wire [2:0]        mi1 = mi - 1'b1;          // byte mi-1 vừa về / byte mi-1 just arrived
    wire              m_we = (ld_we && ld_sel == 3'd3) || (st == S_MEM && isst && mi < msz);
    wire [MEM_AW-1:0] m_wa = (ld_we && ld_sel == 3'd3) ? ld_addr[MEM_AW-1:0] : m_ra;
    wire [7:0]        m_wd = (ld_we && ld_sel == 3'd3) ? ld_data[7:0] : t0[8*mi[2:0] +: 8];
    always @(posedge clk) begin
        if (m_we) mem[m_wa] <= m_wd;
        m_q <= mem[m_ra];
    end
    reg  [63:0] ld;                       // giá trị đọc, đã mở rộng / loaded value, extended
    always @* case (op)
        8'h28:   ld = {32'd0, m3, m2, m1, m0};                               // i32.load
        8'h2C:   ld = {32'd0, {24{m0[7]}}, m0};                              // i32.load8_s
        8'h2D:   ld = {56'd0, m0};                                           // i32.load8_u, i64.load8_u
        8'h2E:   ld =
`ifdef LOI_CAI_LOAD16S                                                       // lỗi cài: quên mở rộng dấu / planted: no sign extension
                      {48'd0, m1, m0};
`else
                      {32'd0, {16{m1[7]}}, m1, m0};                          // i32.load16_s
`endif
        8'h2F:   ld = {48'd0, m1, m0};                                       // i32.load16_u
        8'h29:   ld = {m7, m6, m5, m4, m3, m2, m1, m0};                      // i64.load
        8'h30:   ld = {{56{m0[7]}}, m0};                                     // i64.load8_s
        8'h31:   ld = {56'd0, m0};                                           // i64.load8_u
        8'h32:   ld = {{48{m1[7]}}, m1, m0};                                 // i64.load16_s
        8'h33:   ld = {48'd0, m1, m0};                                       // i64.load16_u
`ifdef LOI_CAI_I64_LOAD32S                                                   // lỗi cài: quên mở rộng dấu / planted: no sign extension
        8'h34:   ld = {32'd0, m3, m2, m1, m0};
`else
        8'h34:   ld = {{32{m3[7]}}, m3, m2, m1, m0};                         // i64.load32_s
`endif
        default: ld = {32'd0, m3, m2, m1, m0};                               // i64.load32_u
    endcase

    wire [7:0]       rb  = rom[pc];
    wire [63:0]      lebv = imm | ({57'd0, rb[6:0]} << sh);
    wire [6:0]       sh7 = sh + 7'd7;
    wire [CS_AW:0]   depth = csp - cb;
    wire [CS_AW:0]   lab = csp - 1'b1 - imm[CS_AW:0];
    wire [NF_AW-1:0] cf = imm[NF_AW-1:0];

    always @(posedge clk) begin
        if (ld_we) case (ld_sel)
            3'd0: rom[ld_addr[ROM_AW-1:0]] <= ld_data[7:0];
            3'd1: fnt[ld_addr[NF_AW+1:0]] <= ld_data;
            3'd2: info[ld_addr[1:0]] <= ld_data;
            3'd3, 3'd4: ;                                  // bộ nhớ, ngăn xếp: ở cổng ghi riêng / own write ports above
            3'd5: tbl[ld_addr[TB_AW-1:0]] <= ld_data;
            3'd6: fty[ld_addr[NF_AW-1:0]] <= ld_data;
            default: tyc[ld_addr[TY_AW-1:0]] <= ld_data;
        endcase
        vw_en <= 1'b0;
        if (!rst_n) begin
            st <= S_START; halted <= 1'b0; trap <= 4'd0; has_result <= 1'b0; result <= 64'd0;
            sp <= nargs; lb <= 0; cb <= 0; csp <= 0; fsp <= 0; cur_fn <= start_fn; mi <= 4'd0; napc <= 2'd0;
        end else case (st)
            S_START: begin
                ob <= nargs + fnt[{cur_fn, 2'd2}][VS_AW:0];
                zcnt <= fnt[{cur_fn, 2'd2}];
                pc <= fnt[{cur_fn, 2'd0}][ROM_AW-1:0];
                st <= S_ZERO;
            end
            S_ZERO: if (zcnt == 0) st <= S_FETCH;            // biến cục bộ thêm bắt đầu bằng 0 / extra locals start at 0
                else if (sp == VS_N) begin trap <= 4'd5; st <= S_HALT; end
                else begin vw_en <= 1'b1; vw_a <= sp[VS_AW-1:0]; vw_d <= 64'd0; sp <= sp + 1'b1; zcnt <= zcnt - 1'b1; end
            S_FETCH: begin
                op <= rb; pc <= pc + 1'b1; imm <= 64'd0; sh <= 7'd0; sgn <= ikind(rb) == 3'd2;
                case (ikind(rb))
                    3'd7: begin trap <= 4'd6; st <= S_HALT; end
                    3'd1, 3'd2: begin nleb <= 32'd1; st <= S_LEB; end
                    3'd4: begin nleb <= 32'd2; st <= S_LEB; end
                    3'd5: begin brt_ph <= 1'b0; napc <= 2'd0; nap_sau <= S_BRT; st <= S_NAP; end
                    default: begin napc <= 2'd0; nap_sau <= S_EXEC; st <= S_NAP; end
                endcase
            end
            S_LEB: begin                                     // đọc LEB128 từng byte / read LEB128 one byte at a time
                pc <= pc + 1'b1;
                if (rb[7]) begin imm <= lebv; sh <= sh7; end
                else if (nleb == 32'd2) begin imm2 <= lebv[31:0]; imm <= 64'd0; sh <= 7'd0; nleb <= 32'd1; end   // LEB đầu vào imm2 / first LEB into imm2
                else begin
                    imm <= (sgn && sh7 < 7'd64 && rb[6]) ? (lebv | ({64{1'b1}} << sh7)) : lebv;
                    napc <= 2'd0; nap_sau <= S_EXEC; st <= S_NAP;
                end
            end
            S_CHO: if (!d_busy && !m_busy) begin                 // xong: ghi kết quả như phép hai ngôi / done: write as a binary op
                vw_en <= 1'b1; vw_a <= sp[VS_AW-1:0] - 2'd2; vw_d <= w32 ? {32'd0, cham[31:0]} : cham; sp <= sp - 1'b1; st <= S_FETCH;
            end
            S_NAP: begin                                     // nạp t0, t1, t2 theo số ô lệnh cần / load as many top slots as needed
                case (napc)                                  // napc 3: chờ đọc sp-1 (sp vừa đổi) / wait for the read of sp-1
                    2'd3: napc <= 2'd0;
                    2'd0: begin t0 <= vs_q; if (can == 2'd1) st <= nap_sau; else napc <= 2'd1; end
                    2'd1: begin t1 <= vs_q; if (can == 2'd2) begin napc <= 2'd0; st <= nap_sau; end else napc <= 2'd2; end
                    default: begin t2 <= vs_q; napc <= 2'd0; st <= nap_sau; end
                endcase
            end
            S_LGET: begin                                    // local.get: địa chỉ đã gửi ở nhịp trước / address sent last clock
                if (napc == 2'd0) napc <= 2'd1;
                else begin vw_en <= 1'b1; vw_a <= sp[VS_AW-1:0]; vw_d <= vs_q; sp <= sp + 1'b1; napc <= 2'd0; st <= S_FETCH; end
            end
            S_MEM: begin                                     // nạp, ghi từng byte; byte mi về ở nhịp mi+1 / byte mi arrives at clock mi+1
                mi <= mi + 1'b1;
                if (isst) begin
                    if (mi + 1'b1 == msz) begin sp <= sp - 2'd2; mi <= 4'd0; st <= S_FETCH; end
                end else begin
                    if (mi != 4'd0 && mi <= msz) ldv[8*mi1 +: 8] <= m_q;
                    if (mi == msz + 1'b1) begin
                        vw_en <= 1'b1; vw_a <= sp[VS_AW-1:0] - 1'b1; vw_d <= ld; mi <= 4'd0; st <= S_FETCH;
                    end
                end
            end
            S_BRT: begin                                     // br_table: đọc số nhãn, rồi từng nhãn, giữ nhãn được chọn / read the count, then the labels
                pc <= pc + 1'b1;
                if (rb[7]) begin imm <= lebv; sh <= sh7; end
                else begin
                    imm <= 64'd0; sh <= 7'd0;
                    if (!brt_ph) begin
                        brt_ph <= 1'b1; brt_n <= lebv[31:0]; brt_i <= 32'd0;
`ifdef LOI_CAI_BR_TABLE                                                      // lỗi cài: chỉ số lệch một / planted: index off by one
                        brt_sel <= (t0[31:0] < lebv[31:0]) ? t0[31:0] + 1'b1 : lebv[31:0];
`else
                        brt_sel <= (t0[31:0] < lebv[31:0]) ? t0[31:0] : lebv[31:0];  // ngoài bảng: nhãn mặc định / out of range: the default label
`endif
                    end else begin
                        if (brt_i == brt_sel) brt_lab <= lebv[31:0];
                        if (brt_i == brt_n) begin imm <= (brt_i == brt_sel) ? lebv : {32'd0, brt_lab}; st <= S_EXEC; end
                        brt_i <= brt_i + 1'b1;
                    end
                end
            end
            S_EXEC: if (under) begin trap <= 4'd7; st <= S_HALT; end
            else begin
                st <= S_FETCH;
                case (op)
                    8'h00: begin trap <= 4'd1; st <= S_HALT; end                 // unreachable
                    8'h01: ;                                                     // nop
                    8'h02, 8'h03, 8'h04: begin                                   // block, loop, if
                        pc <= pc + 1'b1;
                        if (csp == CS_N) begin trap <= 4'd5; st <= S_HALT; end
                        else begin
                            c_loop[csp[CS_AW-1:0]] <= op == 8'h03;
                            c_ar[csp[CS_AW-1:0]]   <= rb == 8'h7F || rb == 8'h7E;
                            c_pc[csp[CS_AW-1:0]]   <= pc + 1'b1;
                            c_h[csp[CS_AW-1:0]]    <= (op == 8'h04) ? sp - 1'b1 : sp;
                            csp <= csp + 1'b1;
                            if (op == 8'h04) begin
                                sp <= sp - 1'b1;
                                if (t0[31:0] == 32'd0) begin scan_if <= 1'b1; scan_in <= 0; scan_rem <= 0; st <= S_SCAN; end
                            end
                        end
                    end
                    8'h05: begin csp <= csp - 1'b1; scan_if <= 1'b0; scan_in <= 0; scan_rem <= 0; st <= S_SCAN; end  // else: nhánh đúng xong / then-branch done
                    // end, br, return: sp chưa đổi nên t0 vẫn đúng; br_if, br_table vừa lấy một ô nên đọc lại đỉnh (S_NAP).
                    // end, br, return: sp unchanged, t0 still right; br_if, br_table just popped, so the top is reloaded (S_NAP).
                    8'h0B: if (csp > cb) csp <= csp - 1'b1; else st <= S_RET;   // end
                    8'h0C: st <= S_BR;                                            // br
                    8'h0D: begin sp <= sp - 1'b1; if (t0[31:0] != 32'd0) begin napc <= 2'd3; nap_sau <= S_BR; st <= S_NAP; end end  // br_if
                    8'h0E: begin sp <= sp - 1'b1; napc <= 2'd3; nap_sau <= S_BR; st <= S_NAP; end   // br_table: nhãn đã chọn ở imm / label chosen, in imm
                    8'h11:                                                       // call_indirect: imm2 kiểu, imm bảng (0) / type, table
                        if (t0[31:0] >= info[2]) begin trap <= 4'd8; st <= S_HALT; end // ngoài bảng / table index out of bounds
                        else if (tbl[t0[TB_AW-1:0]] == 32'hFFFF_FFFF
`ifndef LOI_CAI_KIEU_GOI                                                     // lỗi cài: không kiểm kiểu / planted: no type check
                                 || fty[tbl[t0[TB_AW-1:0]][NF_AW-1:0]] != tyc[imm2[TY_AW-1:0]]
`endif
                                ) begin trap <= 4'd10; st <= S_HALT; end         // ô rỗng hoặc sai kiểu / null or type mismatch
                        else begin sp <= sp - 1'b1; imm <= {32'd0, tbl[t0[TB_AW-1:0]]}; st <= S_CALL; end
                    8'h0F: st <= S_RET;                                          // return
                    8'h10: st <= S_CALL;                                         // call
                    8'h1A: sp <= sp - 1'b1;                                      // drop
                    8'h1B: begin vw_en <= 1'b1; vw_a <= sp[VS_AW-1:0] - 2'd3; vw_d <= (t0[31:0] != 32'd0) ? t2 : t1; sp <= sp - 2'd2; end  // select
                    8'h20: if (sp == VS_N) begin trap <= 4'd5; st <= S_HALT; end // local.get
                           else begin napc <= 2'd0; st <= S_LGET; end            // đọc ô biến ở S_LGET / read in S_LGET
                    8'h21: begin vw_en <= 1'b1; vw_a <= lb[VS_AW-1:0] + imm[VS_AW-1:0]; vw_d <= t0; sp <= sp - 1'b1; end  // local.set
                    8'h22: begin vw_en <= 1'b1; vw_a <= lb[VS_AW-1:0] + imm[VS_AW-1:0]; vw_d <= t0; end                   // local.tee
                    8'h41, 8'h42: if (sp == VS_N) begin trap <= 4'd5; st <= S_HALT; end // i32.const, i64.const
                           else begin vw_en <= 1'b1; vw_a <= sp[VS_AW-1:0]; vw_d <= (op == 8'h41) ? {32'd0, imm[31:0]} : imm; sp <= sp + 1'b1; end
                    8'h28, 8'h29, 8'h2C, 8'h2D, 8'h2E, 8'h2F, 8'h30, 8'h31, 8'h32, 8'h33, 8'h34, 8'h35:   // load
                        if (oob) begin trap <= 4'd4; st <= S_HALT; end
                        else begin mi <= 4'd0; st <= S_MEM; end                  // từng byte ở S_MEM / byte by byte in S_MEM
                    8'h36, 8'h37, 8'h3A, 8'h3B, 8'h3C, 8'h3D, 8'h3E:             // store
                        if (oob) begin trap <= 4'd4; st <= S_HALT; end
                        else begin mi <= 4'd0; st <= S_MEM; end
                    default:                                                     // bộ tính i32, i64 / i32, i64 units
                        if (!au_ok) begin trap <= 4'd6; st <= S_HALT; end
                        else if (au_t != 3'd0) begin trap <= {1'b0, au_t}; st <= S_HALT; end
                        else if (is_mul || is_div) st <= S_CHO;                  // bộ nhân, bộ chia bắt đầu ở nhịp này / units start now
                        else if (au_un) begin vw_en <= 1'b1; vw_a <= sp[VS_AW-1:0] - 1'b1; vw_d <= au_r; end
                        else begin vw_en <= 1'b1; vw_a <= sp[VS_AW-1:0] - 2'd2; vw_d <= au_r; sp <= sp - 1'b1; end
                endcase
            end
            S_BR: begin                                      // nhãn imm / label imm
                st <= S_FETCH;
                if (imm[CS_AW:0] == depth && imm[31:CS_AW+1] == 0) st <= S_RET;      // nhãn của thân hàm / function body label
                else if (imm >= {{(31-CS_AW){1'b0}}, depth}) begin trap <= 4'd7; st <= S_HALT; end
                else if (c_loop[lab[CS_AW-1:0]]) begin                                // vòng: về đầu / loop: back to start
                    sp <= c_h[lab[CS_AW-1:0]]; csp <= lab + 1'b1; pc <= c_pc[lab[CS_AW-1:0]];
                end else begin                                                       // khối, if: tới sau end / block, if: past its end
`ifndef LOI_CAI_BR_GIA_TRI                                                   // lỗi cài: br làm rơi giá trị / planted: br drops the value
                    if (c_ar[lab[CS_AW-1:0]]) begin vw_en <= 1'b1; vw_a <= c_h[lab[CS_AW-1:0]][VS_AW-1:0]; vw_d <= t0; end
`endif
                    sp <= c_h[lab[CS_AW-1:0]] + c_ar[lab[CS_AW-1:0]];
                    csp <= lab; scan_if <= 1'b0; scan_in <= 0; scan_rem <= imm[31:0]; st <= S_SCAN;
                end
            end
            S_SCAN: begin                                    // quét tới end (hoặc else) đúng tầng / scan to the matching end (or else)
                pc <= pc + 1'b1;
                case (rb)
`ifdef LOI_CAI_QUET                                                         // lỗi cài: quét quên if lồng / planted: scan ignores nested if
                    8'h04: pc <= pc + 2'd2;
`endif
                    8'h02, 8'h03, 8'h04: begin scan_in <= scan_in + 1'b1; pc <= pc + 2'd2; end
                    8'h0B: if (scan_in != 0) scan_in <= scan_in - 1'b1;
                           else if (scan_rem != 0) scan_rem <= scan_rem - 1'b1;
                           else begin if (scan_if) csp <= csp - 1'b1; st <= S_FETCH; end
                    8'h05: if (scan_in == 0 && scan_if) st <= S_FETCH;              // if sai: vào nhánh else / false if: enter else
                    8'h0E: begin imm <= 64'd0; sh <= 7'd0; st <= S_SKIPC; end       // br_table: đọc số nhãn rồi bỏ / read the count, then skip
                    default: case (ikind(rb))
                        3'd1, 3'd2: begin nleb <= 32'd1; st <= S_SKIP; end
                        3'd4: begin nleb <= 32'd2; st <= S_SKIP; end
                        3'd7: begin trap <= 4'd6; st <= S_HALT; end
                        default: ;
                    endcase
                endcase
            end
            S_SKIP: begin                                    // bỏ qua LEB khi quét / skip LEBs while scanning
                pc <= pc + 1'b1;
                if (!rb[7]) begin if (nleb == 32'd1) st <= S_SCAN; nleb <= nleb - 1'b1; end
            end
            S_SKIPC: begin                                   // số nhãn của br_table khi quét: bỏ tiếp số đó + 1 LEB / br_table count while scanning
                pc <= pc + 1'b1;
                if (rb[7]) begin imm <= lebv; sh <= sh7; end
                else begin nleb <= lebv[31:0] + 1'b1; st <= S_SKIP; end
            end
            S_RET: begin                                     // trả về: kết quả về đáy khung / return: result to the frame base
                if (fnt[{cur_fn, 2'd3}] != 0) begin vw_en <= 1'b1; vw_a <= lb[VS_AW-1:0]; vw_d <= t0; end
                sp <= lb + fnt[{cur_fn, 2'd3}][VS_AW:0];
                if (fsp == 0) begin
                    halted <= 1'b1; has_result <= fnt[{cur_fn, 2'd3}] != 0; result <= t0; st <= S_HALT;
                end else begin
                    pc <= f_ret[fsp - 1'b1]; lb <= f_lb[fsp - 1'b1]; ob <= f_ob[fsp - 1'b1]; cb <= f_cb[fsp - 1'b1];
                    cur_fn <= f_fn[fsp - 1'b1]; fsp <= fsp - 1'b1; st <= S_FETCH;
`ifndef LOI_CAI_KHUNG                                                        // lỗi cài: không trả ngăn xếp khối / planted: block stack not restored
                    csp <= cb;
`endif
                end
            end
            S_CALL: begin
                if (imm >= info[1]) begin trap <= 4'd6; st <= S_HALT; end
                else if (fsp == FS_N || {1'b0, sp} + {1'b0, fnt[{cf, 2'd2}][VS_AW:0]} > VS_N) begin trap <= 4'd5; st <= S_HALT; end
                else begin
                    f_ret[fsp[FS_AW-1:0]] <= pc; f_lb[fsp[FS_AW-1:0]] <= lb; f_ob[fsp[FS_AW-1:0]] <= ob;
                    f_cb[fsp[FS_AW-1:0]] <= cb; f_fn[fsp[FS_AW-1:0]] <= cur_fn; fsp <= fsp + 1'b1;
                    lb <= sp - fnt[{cf, 2'd1}][VS_AW:0];
                    ob <= sp + fnt[{cf, 2'd2}][VS_AW:0];
                    cb <= csp; cur_fn <= cf;
                    zcnt <= fnt[{cf, 2'd2}]; pc <= fnt[{cf, 2'd0}][ROM_AW-1:0]; st <= S_ZERO;
                end
            end
            default: halted <= 1'b1;                         // S_HALT: dừng, giữ trap / stop, keep trap
        endcase
    end
endmodule
