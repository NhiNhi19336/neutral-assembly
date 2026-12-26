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
    output wire [63:0]       result     // đúng khi halted = 1 / valid when halted = 1
);
    localparam VS_N = 1 << VS_AW, CS_N = 1 << CS_AW, FS_N = 1 << FS_AW;
    localparam W  = I64 ? 64 : 32;                             // độ rộng dữ liệu / data width
    localparam G0 = NF_AW > TB_AW ? NF_AW : TB_AW, G = G0 > TY_AW ? G0 : TY_AW;
    localparam KW = ROM_AW + VS_AW + 3, FW = ROM_AW + 2*(VS_AW+1) + (CS_AW+1) + NF_AW;

    // Sáu bộ nhớ, mỗi cái một cổng đọc đồng bộ và một cổng ghi, nên đều nằm trong RAM khối của FPGA. Địa chỉ đọc tính trong
    // nhịp này, dữ liệu ra ở nhịp sau. / Six memories, each with one synchronous read port and one write port, so all map to
    // FPGA block RAM. The read address is computed in this clock, the data comes out in the next.
    (* ram_style = "block" *) reg [7:0]    rom   [0:(1<<ROM_AW)-1];
    (* ram_style = "block" *) reg [7:0]    mem   [0:(1<<MEM_AW)-1];
    (* ram_style = "block" *) reg [W-1:0]  vs    [0:VS_N-1];
    (* ram_style = "block" *) reg [KW-1:0] khoi  [0:CS_N-1];   // khối / blocks: {vòng / loop, có kết quả / has result, pc, chiều cao / height}
    (* ram_style = "block" *) reg [FW-1:0] khung [0:FS_N-1];   // lời gọi / calls: {pc, lb, ob, cb, hàm / function}
    // Bảng gộp, ô 16 bit: {0, hàm, 0..3} đầu thân, số tham số, số biến thêm, số kết quả; {4, i} bảng 0 (FFFF = rỗng);
    // {5, hàm} kiểu đã gộp của hàm; {6, i} chỉ số kiểu -> kiểu đã gộp.
    // All tables in one, 16-bit words: {0, fn, 0..3} body start, params, extra locals, results; {4, i} table 0 (FFFF = null);
    // {5, fn} canonical type of a function; {6, i} type index -> canonical type.
    (* ram_style = "block" *) reg [15:0]   bang  [0:(8<<G)-1];
    reg [31:0] info [0:3];                                     // [0] giới hạn bộ nhớ (byte) / memory limit, [2] số ô bảng 0 / table 0 size

    reg [7:0]       rb, m_q;                                   // dữ liệu đọc / read data
    reg [W-1:0]     vs_q;
    reg [KW-1:0]    khoi_q;
    reg [FW-1:0]    khung_q;
    reg [15:0]      bang_q;

    reg [ROM_AW-1:0] pc;
    reg [VS_AW:0]    sp, lb, ob;                               // đỉnh, đáy khung (biến cục bộ), đáy toán hạng / top, frame base (locals), operand base
    reg [CS_AW:0]    csp, cb;                                  // đỉnh ngăn xếp khối, đáy của hàm đang chạy / block top, current function's base
    reg [FS_AW:0]    fsp;
    reg [NF_AW-1:0]  cur_fn, goi_fn;                           // hàm đang chạy, hàm sắp gọi / current function, function to call
    reg [4:0]        st;
    reg [7:0]        op;
    reg [W-1:0]      t0;                                       // đỉnh ngăn xếp / top of stack
    reg [69:0]       i70;                                      // toán hạng lệnh (10 nhóm 7 bit), cũng gom byte đọc từ bộ nhớ / immediate (ten 7-bit groups), also collects loaded bytes
    wire [W-1:0]     imm = i70[W-1:0];
    reg [3:0]        nhom;                                     // nhóm 7 bit của LEB, hay byte thứ mấy của bộ nhớ / LEB group or memory byte index
    reg              hai_leb;                                  // còn một LEB nữa sau LEB này / one more LEB after this one
    reg [ROM_AW:0]   dem;                                      // số LEB còn lại sau LEB này / LEBs left after this one
    reg [15:0]       chon;                                     // biến còn phải xóa; nhãn br_table còn phải bỏ / locals left to zero; br_table labels left to skip
    reg              da_chon, scan_if;
    reg [ROM_AW:0]   sau;                                      // số end còn phải vượt khi quét / ends still to pass while scanning
    reg [MEM_AW-1:0] ptr;

    localparam S_ZERO = 5'd0, S_FETCH = 5'd1, S_LEB = 5'd2, S_EXEC = 5'd3, S_BR = 5'd4, S_RET = 5'd5, S_SCAN = 5'd6,
               S_SKIP = 5'd7, S_HALT = 5'd8, S_BRT = 5'd9, S_SKIPC = 5'd10,
               S_NAP  = 5'd11,                                 // chốt đỉnh vào t0, đọc ô thứ hai / latch the top into t0, read the second slot
               S_CHO  = 5'd12,                                 // chờ bộ nhiều nhịp / wait for the multi-cycle unit
               S_MEM  = 5'd13,                                 // nạp, ghi bộ nhớ từng byte / load or store one byte per clock
               S_GT0  = 5'd14, S_GT1 = 5'd15, S_GT2 = 5'd16,   // call_indirect: ô bảng, kiểu hàm, so kiểu / table slot, function type, compare
               S_SKIPD = 5'd21,
               S_GOI  = 5'd17, S_G0  = 5'd18, S_G1 = 5'd19, S_G2 = 5'd20;   // gọi: đọc bảng hàm / call: read the function table

    // Loại toán hạng sau mã lệnh / immediate kind: 0 không có / none, 1 một LEB không dấu hay byte kiểu khối / one unsigned LEB
    // or block-type byte, 2 một LEB có dấu / one signed LEB, 4 hai LEB (căn lề, độ lệch; hay kiểu, bảng của call_indirect) /
    // two LEBs, 5 br_table: số nhãn rồi từng ấy + 1 LEB / a count, then count + 1 LEBs, 7 ngoài tập / outside the subset.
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
            8'h02, 8'h03, 8'h04, 8'h0C, 8'h0D, 8'h10, 8'h20, 8'h21, 8'h22: ikind = 3'd1;
            8'h41, 8'h42: ikind = 3'd2;
            8'h0E: ikind = 3'd5;
            8'h11, 8'h28, 8'h29, 8'h2C, 8'h2D, 8'h2E, 8'h2F, 8'h30, 8'h31, 8'h32, 8'h33, 8'h34, 8'h35,
            8'h36, 8'h37, 8'h3A, 8'h3B, 8'h3C, 8'h3D, 8'h3E: ikind = 3'd4;
            default: ikind = ((o >= 8'h45 && o <= 8'h5A) || (o >= 8'h67 && o <= 8'h8A) || o == 8'hA7 || o == 8'hAC || o == 8'hAD ||
                              (o >= 8'hC0 && o <= 8'hC4)) ? 3'd0 : 3'd7;
        endcase
    endfunction
    // {số ô lệnh lấy, có đẩy một ô không} / {slots popped, whether one slot is pushed}
    function [2:0] lay_day(input [7:0] o);
        case (o)
            8'h04, 8'h0D, 8'h0E, 8'h11, 8'h1A, 8'h21: lay_day = {2'd1, 1'b0};             // if, br_if, br_table, call_indirect, drop, local.set
            8'h28, 8'h29, 8'h2C, 8'h2D, 8'h2E, 8'h2F, 8'h30, 8'h31, 8'h32, 8'h33, 8'h34, 8'h35: lay_day = {2'd1, 1'b0};   // nạp: đẩy sau / load: pushed later
            8'h36, 8'h37, 8'h3A, 8'h3B, 8'h3C, 8'h3D, 8'h3E: lay_day = {2'd2, 1'b0};      // store
            8'h1B: lay_day = {2'd3, 1'b1};                                               // select
            8'h20, 8'h41, 8'h42: lay_day = {2'd0, 1'b1};                                 // local.get, const
            8'h22, 8'h45, 8'h50, 8'h67, 8'h68, 8'h69, 8'h79, 8'h7A, 8'h7B: lay_day = {2'd1, 1'b1};   // local.tee, eqz, clz, ctz, popcnt
            default: lay_day = o < 8'h45 ? 3'd0 : o >= 8'hA0 ? {2'd1, 1'b1} : {2'd2, 1'b1};   // đổi kiểu, mở rộng: 1; còn lại 2 / conversions: 1, others 2
        endcase
    endfunction
    wire [1:0] lay;
    wire       day;
    assign {lay, day} = lay_day(op);
    wire bien = op == 8'h21 || op == 8'h22;                    // ghi vào biến / writes a local
    wire isst = lay == 2'd2 && !day;                           // ghi bộ nhớ / store

    // ---- Bộ tính / arithmetic. a = ô thứ hai (lệnh một ngôi: đỉnh), b = t0 = đỉnh. / a = second slot (unary: the top), b = t0 = top.
    wire [W-1:0] alu_r, nn_r;
    wire         dai, nn_xong;
    wire [1:0]   nn_bay;
    wire         under;
    atx_alu        #(W) alu (.op(op), .a(vs_q), .b(t0), .r(alu_r));
    atx_nhieu_nhip #(W) nn  (.clk(clk), .start(st == S_EXEC), .op(op), .a(vs_q), .b(t0), .dai(dai), .xong(nn_xong), .kq(nn_r), .bay(nn_bay), .soi());
    wire [W-1:0] nn_w;                                         // phép i32: 32 bit cao về 0 / i32 ops: high 32 bits zero
    generate if (I64) assign nn_w = {nn_r[63:32] & {32{op > 8'h78}}, nn_r[31:0]};
    else assign nn_w = nn_r; endgenerate

    // ---- Ngăn xếp khối, lời gọi / block and call stacks
    wire              k_loop, k_ar;
    wire [ROM_AW-1:0] k_pc, f_pc;
    wire [VS_AW:0]    k_h, f_lb, f_ob;
    wire [CS_AW:0]    f_cb;
    wire [NF_AW-1:0]  f_fn;
    assign {k_loop, k_ar, k_pc, k_h} = khoi_q;
    assign {f_pc, f_lb, f_ob, f_cb, f_fn} = khung_q;
    wire [CS_AW:0] depth = csp - cb, lab = csp - 1'b1 - imm[CS_AW:0];
    // Ở S_EXEC khoi_q là khối trong cùng; ở S_BR là khối nhãn nhắm tới. / In S_EXEC khoi_q is the innermost block, in S_BR the label's block.
    wire [VS_AW:0] base = (csp != cb) ? k_h : ob;
    assign         under = {1'b0, sp} < {1'b0, base} + lay;    // tụt dưới đáy khối (quy tắc kiểm hợp lệ của WASM) / below the block base (WASM validation rule)
    wire ve_than = imm[CS_AW:0] == depth && imm[31:CS_AW+1] == 0;    // nhãn của thân hàm / function body label

    // ---- Ngăn xếp giá trị / value stack: đỉnh mới, có ghi không, ghi gì / new top, write enable, write data
    wire dk = t0[31:0] != 0;                                   // điều kiện / condition
    reg           ghi;
    reg [VS_AW:0] sp_n;
    always @* begin
        ghi = 1'b0; sp_n = sp;
        case (st)
            S_ZERO: begin ghi = chon != 0; sp_n = sp + ghi; end
            S_EXEC: begin ghi = (day && !dai && !(op == 8'h1B && dk)) || bien; sp_n = sp + day - lay; end
            S_CHO:  ghi = nn_xong;
            S_BR:   if (!ve_than) begin
`ifndef LOI_CAI_BR_GIA_TRI                                                   // lỗi cài: br làm rơi giá trị / planted: br drops the value
                ghi = !k_loop && k_ar;
`endif
                sp_n = k_h + (!k_loop && k_ar);
            end
            S_RET:  begin ghi = bang_q[0]; sp_n = lb + bang_q[0]; end        // kết quả về đáy khung / result to the frame base
            default: ;
        endcase
    end
    wire [VS_AW-1:0] a_bien = lb[VS_AW-1:0] + imm[VS_AW-1:0], dinh = sp_n[VS_AW-1:0] - 1'b1;
    // Lệnh hai, ba ngôi đọc ô thứ hai; local.get đọc ô biến; còn lại luôn đọc đỉnh mới.
    // Two- and three-operand ops read the second slot; local.get reads the local; otherwise always the new top.
    wire [VS_AW-1:0] vs_ra = (st == S_NAP && op == 8'h20) ? a_bien : dinh - (st == S_NAP && lay[1]);
    wire             nap_vs = ld_we && ld_sel == 3'd4;
    wire             vs_we = nap_vs || (ghi && rst_n);
    wire [VS_AW-1:0] vs_wa = nap_vs ? ld_addr[VS_AW-1:0] : (st == S_EXEC && bien) ? a_bien : dinh;
    wire [W-1:0]     vs_wd = nap_vs ? {W{1'b0}} | ld_data : st == S_ZERO ? {W{1'b0}} : st == S_CHO ? nn_w :
                             (st == S_EXEC && (op == 8'h41 || op == 8'h42)) ? imm : alu_r;     // còn lại alu trả r = a = vs_q / otherwise the unit passes a = vs_q
    always @(posedge clk) begin
        if (vs_we) vs[vs_wa] <= vs_wd;
        vs_q <= vs[vs_ra];
        if (vs_we && vs_wa == vs_ra) vs_q <= {W{1'bx}};        // không bao giờ dùng ô vừa ghi / a slot is never used right after its write
        if (st == S_NAP) t0 <= vs_q;
    end

    // ---- Bộ nhớ / memory: địa chỉ 33 bit, kiểm biên với info[0] / 33-bit address, checked against info[0]
    wire [32:0] ea = {1'b0, vs_q[31:0]} + {1'b0, imm[31:0]};
    wire        co8 = op == 8'h29 || op == 8'h37,
                co4 = op == 8'h28 || op == 8'h34 || op == 8'h35 || op == 8'h36 || op == 8'h3E,
                co2 = op == 8'h2E || op == 8'h2F || op == 8'h32 || op == 8'h33 || op == 8'h3B || op == 8'h3D;
    wire [2:0]  cuoi = {co8, co8 | co4, co8 | co4 | co2};      // số byte trừ 1 / size - 1
    wire        oob = ea[32:MEM_AW+1] != 0 || {1'b0, ea[MEM_AW:0]} + cuoi >= {1'b0, info[0][MEM_AW:0]};
    wire [MEM_AW-1:0] m_ra = st == S_EXEC ? ea[MEM_AW-1:0] : ptr + 1'b1;
    wire        nap_m = ld_we && ld_sel == 3'd3;
    wire        m_we = nap_m || (st == S_MEM && isst);
    wire [63:0] t64 = t0;
    always @(posedge clk) begin
        if (m_we) mem[nap_m ? ld_addr[MEM_AW-1:0] : ptr] <= nap_m ? ld_data[7:0] : t64[8*nhom[2:0] +: 8];
        m_q <= mem[m_ra];
        ptr <= m_ra;
    end

    // ---- imm: mỗi byte ghi nhóm của nó và điền dấu (hoặc 0) cho mọi nhóm trên, nên không cần bộ dời
    // ---- imm: each byte writes its own group and fills every higher group with the sign (or 0), so no shifter is needed
    wire nap_b = st == S_MEM && !isst;
    wire ghi_i = nap_b || st == S_SKIPC || (st == S_LEB && !(op == 8'h11 && !hai_leb)) || (st == S_BRT && !da_chon && (chon == 0 || dem == 0));
    wire nap_s = op == 8'h2C || op == 8'h2E || op == 8'h30 || op == 8'h32
`ifndef LOI_CAI_I64_LOAD32S                                                  // lỗi cài: quên mở rộng dấu / planted: no sign extension
                 || op == 8'h34
`endif
                 ;
    wire dien = nap_b ? nap_s && m_q[7]
`ifdef LOI_CAI_LOAD16S                                                       // lỗi cài: quên mở rộng dấu / planted: no sign extension
                        && op != 8'h2E
`endif
                      : (op == 8'h41 || op == 8'h42) && rb[6];
    wire cao0 = op == 8'h41 || (op >= 8'h28 && op <= 8'h2F && op != 8'h29);  // kết quả i32: 32 bit cao = 0 / i32 result: high half 0
    integer g;
    always @(posedge clk) if (ghi_i) begin
        for (g = 0; g < 8; g = g + 1) if (nap_b && nhom <= g) i70[8*g +: 8] <= nhom == g ? m_q : {8{dien}};
        for (g = 0; g < 10; g = g + 1) if (!nap_b && nhom <= g) i70[7*g +: 7] <= nhom == g ? rb[6:0] : {7{dien}};
        if (cao0) i70[69:32] <= 38'd0;
    end

    // Lệnh không rẽ đi đâu mà byte sau là mã lệnh có toán hạng: đọc luôn mã đó trong S_EXEC, bớt một nhịp S_FETCH.
    // When the op just falls through and the next byte is an opcode with an immediate, S_EXEC fetches it too, saving S_FETCH.
    wire [2:0] kieu = ikind(rb);
    wire tiep = op == 8'h01 || op == 8'h02 || op == 8'h03 || (op == 8'h04 && dk) || (op == 8'h0B && csp != cb) || (op == 8'h0D
`ifndef LOI_CAI_NOI                                                          // lỗi cài: nạp trước cả khi br_if nhảy / planted: prefetch even when br_if jumps
                 && !dk
`endif
                ) ||
                op == 8'h1A || op == 8'h1B || op == 8'h20 || bien || (op >= 8'h41 && !dai);
    wire noi = st == S_EXEC && tiep && kieu != 3'd0 && kieu != 3'd7;

    // ---- Địa chỉ đọc của ROM, bảng, hai ngăn xếp / read addresses of the ROM, the tables and both stacks
    wire an = st == S_FETCH || st == S_LEB || st == S_BRT || st == S_SCAN || st == S_SKIP || st == S_SKIPC || noi;    // nhịp này dùng byte rb / this clock consumes rb
    wire [ROM_AW-1:0] pc_n = st == S_G0 ? bang_q[ROM_AW-1:0] : st == S_RET ? f_pc : (st == S_BR && k_loop && !ve_than) ? k_pc : pc + an;
    wire [CS_AW-1:0]  khoi_ra = st == S_EXEC ? lab[CS_AW-1:0] : csp[CS_AW-1:0] - 1'b1;
    wire [FS_AW-1:0]  khung_ra = fsp[FS_AW-1:0] - 1'b1;
    reg  [G+2:0]      bang_ra;
    always @* case (st)
        S_EXEC:  bang_ra = op == 8'h11 ? {3'd4, {G{1'b0}} | t0[TB_AW-1:0]} : {1'b0, {G{1'b0}} | cur_fn, 2'd3};
        S_GT0:   bang_ra = {3'd5, {G{1'b0}} | bang_q[NF_AW-1:0]};
        S_GT1:   bang_ra = {3'd6, {G{1'b0}} | imm[TY_AW-1:0]};
        S_GOI:   bang_ra = {1'b0, {G{1'b0}} | goi_fn, 2'd0};
        S_G0:    bang_ra = {1'b0, {G{1'b0}} | goi_fn, 2'd1};
        S_G1:    bang_ra = {1'b0, {G{1'b0}} | goi_fn, 2'd2};
        default: bang_ra = {1'b0, {G{1'b0}} | cur_fn, 2'd3};
    endcase
    always @(posedge clk) begin
        if (ld_we && ld_sel == 3'd0) rom[ld_addr[ROM_AW-1:0]] <= ld_data[7:0];
        rb <= rom[pc_n];
        if (ld_we && ld_sel == 3'd1) bang[{1'b0, ld_addr[G+1:0]}] <= ld_data[15:0];
        if (ld_we && ld_sel > 3'd4) bang[{ld_sel - 3'd1, ld_addr[G-1:0]}] <= ld_data[15:0];
        bang_q <= bang[bang_ra];
        if (ld_we && ld_sel == 3'd2) info[ld_addr[1:0]] <= ld_data;
        if (st == S_EXEC && !csp[CS_AW]) khoi[csp[CS_AW-1:0]] <= {op == 8'h03, imm[1], pc, sp_n};    // chỉ có nghĩa khi csp tăng; đầy thì đừng đè ô 0 / only matters when csp grows; when full, keep slot 0
        khoi_q <= khoi[khoi_ra];
        if (st == S_G0) khung[fsp[FS_AW-1:0]] <= {pc, lb, ob, cb, cur_fn};
        khung_q <= khung[khung_ra];
    end

    assign result = has_result ? {64'd0 | vs_q} : 64'd0;

    task bay(input [3:0] ma); begin trap <= ma; st <= S_HALT; end endtask
    always @(posedge clk) begin
        pc <= pc_n; sp <= sp_n;
        if (an) nhom <= rb[7] ? nhom + 1'b1 : 4'd0;
        if (!rst_n) begin
            // Chạy hàm đầu như một lời gọi; fsp = -1 nên khung giả không bao giờ được trả về. / Start as a call; with fsp = -1 the dummy frame is never returned to.
            st <= S_GOI; goi_fn <= start_fn; sp <= nargs; csp <= 0; cb <= 0; fsp <= {(FS_AW+1){1'b1}};
            nhom <= 4'd0; halted <= 1'b0; trap <= 4'd0; has_result <= 1'b0;
        end else case (st)
            S_FETCH: begin
                op <= rb; hai_leb <= kieu == 3'd4; nhom <= 4'd0;
                if (kieu == 3'd7) bay(4'd6);
                else st <= kieu == 3'd0 ? S_NAP : S_LEB;
            end
            S_LEB: if (!rb[7]) begin                           // LEB128, mỗi nhịp một byte / one byte per clock
                hai_leb <= 1'b0;
                if (!hai_leb) st <= (lay != 0 || op == 8'h20) ? S_NAP : S_EXEC;
            end
            S_NAP: st <= S_EXEC;
            S_EXEC: if (under) bay(4'd7);
            else begin
                st <= noi ? S_LEB : S_FETCH;
                if (noi) begin op <= rb; hai_leb <= kieu == 3'd4; end
                scan_if <= op == 8'h04; sau <= 0;
                case (op)
                    8'h00: bay(4'd1);                                            // unreachable
                    8'h02, 8'h03, 8'h04:                                         // block, loop, if
                        if (csp == CS_N) bay(4'd5);
                        else begin csp <= csp + 1'b1; if (op == 8'h04 && !dk) st <= S_SCAN; end
                    8'h05: begin csp <= csp - 1'b1; st <= S_SCAN; end            // else: nhánh đúng xong / then-branch done
                    8'h0B: if (csp != cb) csp <= csp - 1'b1; else st <= S_RET;   // end
                    8'h0C: st <= S_BR;                                           // br
                    8'h0D: if (dk) st <= S_BR;                                   // br_if
                    8'h0E: begin                                                 // br_table: imm = số nhãn / label count
                        dem <= imm[ROM_AW:0]; da_chon <= 1'b0; st <= S_BRT;
`ifdef LOI_CAI_BR_TABLE                                                      // lỗi cài: chỉ số lệch một / planted: index off by one
                        chon <= (t0[31:16] != 0 ? 16'hFFFE : t0[15:0]) + 1'b1;
`else
                        chon <= t0[31:16] != 0 ? 16'hFFFF : t0[15:0];
`endif
                    end
                    8'h0F: st <= S_RET;                                          // return
                    8'h10: begin goi_fn <= imm[NF_AW-1:0]; st <= S_GOI; end      // call
                    8'h11: if (t0[31:TB_AW+1] != 0 || t0[TB_AW:0] >= info[2][TB_AW:0]) bay(4'd8); else st <= S_GT0;   // call_indirect
                    8'h20, 8'h41, 8'h42: if (sp == VS_N) bay(4'd5);              // local.get, const
                    8'h28, 8'h29, 8'h2C, 8'h2D, 8'h2E, 8'h2F, 8'h30, 8'h31, 8'h32, 8'h33, 8'h34, 8'h35,   // load, store
                    8'h36, 8'h37, 8'h3A, 8'h3B, 8'h3C, 8'h3D, 8'h3E: if (oob) bay(4'd4); else st <= S_MEM;
                    default: if (dai) st <= S_CHO;                               // nop, drop, select, local.set/tee, bộ tính / the units: xem sp_n, ghi / see sp_n, ghi
                endcase
            end
            S_CHO: if (nn_xong) begin
                st <= S_FETCH;
`ifdef LOI_CAI_DIV_TRAN                                                      // lỗi cài: quên bẫy MIN/-1 của i32 / planted: no i32 MIN/-1 trap
                if (nn_bay == 2'd3 && op <= 8'h78) ; else
`endif
`ifdef LOI_CAI_I64_TRAN                                                      // như trên, i64 / same, i64
                if (nn_bay == 2'd3 && op > 8'h78) ; else
`endif
                if (nn_bay != 0) bay({2'd0, nn_bay});
            end
            S_MEM: begin
                nhom <= nhom + 1'b1;
                if (nhom[2:0] == cuoi) begin
                    nhom <= 4'd0;
                    if (isst) st <= S_FETCH; else begin op <= 8'h42; st <= S_EXEC; end   // đọc xong: đẩy imm như i64.const / loaded: push imm like i64.const
                end
            end
            S_BRT: if (!rb[7]) begin                           // từng nhãn; giữ nhãn được chọn (hay nhãn cuối) trong imm / labels; the chosen (or last) one stays in imm
                chon <= chon - 1'b1; dem <= dem - 1'b1;
                if (chon == 0) da_chon <= 1'b1;
                if (dem == 0) begin op <= 8'h0C; st <= S_EXEC; end                       // rồi nhảy như br / then jump like br
            end
            S_BR:
                if (ve_than) st <= S_RET;
                else if (imm[31:CS_AW+1] != 0 || imm[CS_AW:0] > depth) bay(4'd7);
                else if (k_loop) begin csp <= lab + 1'b1; st <= S_FETCH; end             // vòng: về đầu / loop: back to start
                else begin csp <= lab; sau <= imm[ROM_AW:0]; st <= S_SCAN; end           // khối, if: tới sau end / block, if: past its end
            S_SCAN: begin                                      // quét tới end (hoặc else) đúng tầng / scan to the matching end (or else)
                dem <= kieu == 3'd4; nhom <= 4'd0;
                case (rb)
                    8'h02, 8'h03, 8'h04: begin
`ifdef LOI_CAI_QUET                                                          // lỗi cài: quét quên if lồng / planted: scan ignores nested if
                        if (rb != 8'h04)
`endif
                        sau <= sau + 1'b1;
                        st <= S_SKIP;
                    end
                    8'h0B: if (sau != 0) sau <= sau - 1'b1; else begin csp <= csp - scan_if; st <= S_FETCH; end
                    8'h05: if (sau == 0 && scan_if) st <= S_FETCH;               // if sai: vào nhánh else / false if: enter else
                    8'h0E: st <= S_SKIPC;
                    default: if (kieu == 3'd7) bay(4'd6); else if (kieu != 3'd0) st <= S_SKIP;
                endcase
            end
            S_SKIP: if (!rb[7]) begin dem <= dem - 1'b1; if (dem == 0) st <= S_SCAN; end           // bỏ dem + 1 LEB / skip dem + 1 LEBs
            S_SKIPC: if (!rb[7]) st <= S_SKIPD;                                                    // br_table: số nhãn vào imm, rồi bỏ số đó + 1 LEB / the count into imm,
            S_SKIPD: begin dem <= imm[ROM_AW:0]; st <= S_SKIP; end                                 // then skip count + 1
            S_RET: if (fsp == 0) begin has_result <= bang_q[0]; st <= S_HALT; end
                else begin
                    {lb, ob, cb, cur_fn} <= {f_lb, f_ob, f_cb, f_fn}; fsp <= fsp - 1'b1; st <= S_FETCH;
`ifndef LOI_CAI_KHUNG                                                        // lỗi cài: không trả ngăn xếp khối / planted: block stack not restored
                    csp <= cb;
`endif
                end
            S_GT0: if (bang_q[NF_AW]) bay(4'd10); else begin goi_fn <= bang_q[NF_AW-1:0]; st <= S_GT1; end     // ô rỗng / null slot
            S_GT1: begin chon <= bang_q; st <= S_GT2; end
            S_GT2:
`ifndef LOI_CAI_KIEU_GOI                                                     // lỗi cài: không kiểm kiểu / planted: no type check
                if (bang_q != chon) bay(4'd10); else                             // sai kiểu / type mismatch
`endif
                st <= S_GOI;
            S_GOI: st <= S_G0;
            S_G0: begin cur_fn <= goi_fn; cb <= csp; fsp <= fsp + 1'b1; if (fsp == FS_N) bay(4'd5); else st <= S_G1; end
            S_G1: begin lb <= sp - bang_q[VS_AW:0]; st <= S_G2; end
            S_G2: begin ob <= sp + bang_q[VS_AW:0]; chon <= bang_q; st <= bang_q == 0 ? S_FETCH : S_ZERO; end
            S_ZERO: if (chon == 0) st <= S_FETCH;              // biến cục bộ thêm bắt đầu bằng 0 / extra locals start at 0
                else if (sp == VS_N) bay(4'd5);
                else chon <= chon - 1'b1;
            default: halted <= 1'b1;                           // S_HALT: dừng, giữ trap / stop, keep trap
        endcase
    end
endmodule
