// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Luật "đúng từng lệnh": đặc tả WebAssembly viết lại thành từng bước nhỏ, gắn vào atx_core bằng bind, loi.v không đổi một chữ.
// Ở mỗi mốc (lõi sắp làm bước mới) tính sẵn trạng thái phải tới, tới mốc sau thì so: pc, hai ngăn xếp, khung lời gọi, bộ nhớ, mã bẫy.
//   assert: lõi phải đúng.   dk_*: assume, điều mà bước kiểm hợp lệ của WebAssembly đã bảo đảm cho mã đem nạp.
// Chứng (dung-lenh.js chung): mốc đầu là MỌI trạng thái thỏa bất biến, sau một bước phải khớp và giữ bất biến, nên đúng với mọi độ dài.
// Mô phỏng (dung-lenh.js chay): so ở mọi mốc của mọi bài, cỡ đầy đủ; dk_* và bất biến lúc đó cũng bị kiểm.
// Instruction-level correctness: the WebAssembly semantics as small steps, attached to atx_core with bind. At each milestone (the core
// is about to start a step) the state it must reach is computed, and compared at the next one. The proof starts from EVERY state that
// meets the invariants and shows that one step matches and keeps them, so it holds for programs of any length.
module atx_dung_lenh #(parameter int ROM_AW = 8, MEM_AW = 6, VS_AW = 4, CS_AW = 3, FS_AW = 3, NF_AW = 2, TB_AW = 2, TY_AW = 2, W = 64, G = 2) (
    input logic clk, rst_n, ld_we, halted, has_result, hai_leb, da_chon, scan_if, nn_xong,
    input logic [3:0] trap, nhom,
    input logic [4:0] st,
    input logic [7:0] op, rb,
    input logic [1:0] nn_bay,
    input logic [ROM_AW-1:0] pc,
    input logic [VS_AW:0] sp, lb, ob, nargs,
    input logic [CS_AW:0] csp, cb,
    input logic [FS_AW:0] fsp,
    input logic [NF_AW-1:0] cur_fn, goi_fn, start_fn,
    input logic [W-1:0] imm, t0, vs_q, nn_w,
    input logic [ROM_AW:0] dem, sau,
    input logic [15:0] chon,
    input logic [63:0] result,
    input logic [31:0] info [4],
    input logic [7:0] rom [1 << ROM_AW], mem [1 << MEM_AW],
    input logic [W-1:0] vs [1 << VS_AW],
    input logic [ROM_AW+VS_AW+2:0] khoi [1 << CS_AW],
    input logic [ROM_AW+2*VS_AW+CS_AW+NF_AW+2:0] khung [1 << FS_AW],
    input logic [15:0] bang [8 << G]
);
    localparam int VS_N = 1 << VS_AW, CS_N = 1 << CS_AW, FS_N = 1 << FS_AW, LAU_NHAT = 24;         // số nhịp nhiều nhất của một bước / most clocks a step may take
    typedef enum logic [3:0] { CHAY, QUET, BO, NHAN, CHO, GOI, XOA, DUNG } buoc_t;                 // sắp chạy lệnh; quét tìm end; bỏ nhãn br_table khi quét; đọc nhãn br_table; chờ nhân chia; vào hàm; xóa biến; dừng
    typedef struct packed { logic vong, co_kq; logic [ROM_AW-1:0] pc; logic [VS_AW:0] cao; } khoi_t;
    typedef struct packed { logic [ROM_AW-1:0] pc; logic [VS_AW:0] lb, ob; logic [CS_AW:0] cb; logic [NF_AW-1:0] fn; } khung_t;
    typedef struct packed {
        buoc_t b; logic [3:0] bay; logic co_kq;
        logic [ROM_AW-1:0] pc; logic [VS_AW:0] sp, lb, ob; logic [CS_AW:0] csp, cb; logic [FS_AW:0] fsp; logic [NF_AW-1:0] fn, goi;
        logic [ROM_AW:0] con, tang; logic nhanh_if, da_chon; logic [15:0] so; logic [31:0] nhan;    // riêng từng loại bước / per-step registers
    } may_t;

    // ---- Trạng thái máy ảo đọc ra từ lõi, và lúc nào là mốc / the abstract machine read from the core, and when it is a milestone
    logic truoc_exec, het_leb;                                 // nhịp trước ở S_EXEC; byte trước kết thúc một LEB / the previous clock
    logic trong_bo;                                            // đang bỏ nhãn của một br_table / skipping the labels of a br_table
    wire noi = st == 2 && truoc_exec;                          // S_EXEC đã đọc luôn mã lệnh sau / S_EXEC already took the next opcode
    may_t m; logic moc;
    always_comb begin
        m = '0; moc = 1'b1; m.b = CHAY;
        case (st)
            1: ;
            2: moc = noi;
            6: begin m.b = QUET; m.tang = sau; m.nhanh_if = scan_if; end
            7: begin m.b = BO; m.con = dem; m.tang = sau; m.nhanh_if = scan_if; moc = trong_bo && het_leb; end
            9: begin m.b = NHAN; m.con = dem; m.da_chon = da_chon; if (da_chon) m.nhan = imm[31:0]; else m.so = chon; moc = het_leb; end
            12: m.b = CHO;
            17: begin m.b = GOI; m.goi = goi_fn; end
            0: begin m.b = XOA; m.so = chon; end
            8: begin m.b = DUNG; m.bay = trap; m.co_kq = has_result; end
            default: moc = 1'b0;
        endcase
        m.pc = noi ? pc - 1'b1 : pc; m.sp = sp; m.lb = lb; m.ob = ob; m.csp = csp; m.cb = cb; m.fsp = fsp; m.fn = cur_fn;
    end

    // ---- Đọc mã lệnh / decoding
    typedef struct packed { logic [3:0] dai; logic [69:0] u, s; } leb_t;                            // số byte; giá trị không dấu, có dấu / length, unsigned, signed
    function automatic leb_t leb(input logic [79:0] b);
        leb = '0;
        for (int i = 9; i >= 0; i--) if (!b[8*i + 7]) leb.dai = 4'(i + 1);                       // byte đầu có bit cao = 0 là byte cuối / the first byte with a clear top bit is the last
        for (int i = 0; i < 10; i++) begin
            leb.u[7*i +: 7] = i < leb.dai ? b[8*i +: 7] : 7'd0;
            leb.s[7*i +: 7] = i < leb.dai ? b[8*i +: 7] : {7{b[8*(leb.dai - 1) + 6]}};
        end
    endfunction
    function automatic logic trong(input logic [7:0] o, input int a, b); trong = o >= a && o <= b; endfunction
    // Số LEB sau mã lệnh; 7: ngoài tập; 6: br_table / LEBs after the opcode; 7: outside the subset; 6: br_table
    function automatic logic [2:0] so_leb(input logic [7:0] o);
        logic i64 = o == 8'h29 || trong(o, 'h30, 'h35) || o == 8'h37 || trong(o, 'h3C, 'h3E) || o == 8'h42 || trong(o, 'h50, 'h5A) || trong(o, 'h79, 'h8A) ||
                    o == 8'hA7 || o == 8'hAC || o == 8'hAD || trong(o, 'hC2, 'hC4);
        if (i64 && W != 64) so_leb = 7;
        else if (trong(o, 'h02, 'h04) || o == 8'h0C || o == 8'h0D || o == 8'h10 || trong(o, 'h20, 'h22) || o == 8'h41 || o == 8'h42) so_leb = 1;
        else if (o == 8'h11 || o == 8'h28 || o == 8'h29 || trong(o, 'h2C, 'h37) || trong(o, 'h3A, 'h3E)) so_leb = 2;
        else if (o == 8'h0E) so_leb = 6;
        else if (o == 8'h00 || o == 8'h01 || o == 8'h05 || o == 8'h0B || o == 8'h0F || o == 8'h1A || o == 8'h1B || trong(o, 'h45, 'h5A) || trong(o, 'h67, 'h8A) ||
                 o == 8'hA7 || o == 8'hAC || o == 8'hAD || trong(o, 'hC0, 'hC4)) so_leb = 0;
        else so_leb = 7;
    endfunction
    logic [7:0] ma; logic [79:0] sau_ma, sau_leb; leb_t l0, l1, l2;                              // mã lệnh, LEB ngay tại pc, LEB thứ nhất và thứ hai sau mã
    function automatic logic [79:0] doc10(input logic [ROM_AW-1:0] a); for (int i = 0; i < 10; i++) doc10[8*i +: 8] = rom[ROM_AW'(a + i)]; endfunction
    assign ma = rom[m.pc];
    assign sau_ma = doc10(ROM_AW'(m.pc + 1)), l1 = leb(sau_ma), l0 = leb(doc10(m.pc));
    assign sau_leb = doc10(ROM_AW'(m.pc + 1 + l1.dai)), l2 = leb(sau_leb);

    // ---- Phép tính theo đặc tả, viết bằng toán tử của SystemVerilog / the arithmetic, written with SystemVerilog operators
    function automatic logic [63:0] tinh(input logic [7:0] o, input logic [63:0] a, b);            // a: số dưới, b: đỉnh; lệnh một ngôi dùng b
        logic i32 = trong(o, 'h45, 'h4F) || trong(o, 'h67, 'h78) || o == 8'hC0 || o == 8'hC1;
        logic [31:0] x = a[31:0], y = b[31:0], r = '0; logic [4:0] d = b[4:0]; logic [5:0] e = b[5:0];
        case (o)
            8'h45: r = y == 0;  8'h46: r = x == y;  8'h47: r = x != y;
            8'h48: r = $signed(x) < $signed(y);   8'h49: r = x < y;   8'h4A: r = $signed(x) > $signed(y);   8'h4B: r = x > y;
            8'h4C: r = $signed(x) <= $signed(y);  8'h4D: r = x <= y;  8'h4E: r = $signed(x) >= $signed(y);  8'h4F: r = x >= y;
            8'h50: r = b == 0;  8'h51: r = a == b;  8'h52: r = a != b;
            8'h53: r = $signed(a) < $signed(b);   8'h54: r = a < b;   8'h55: r = $signed(a) > $signed(b);   8'h56: r = a > b;
            8'h57: r = $signed(a) <= $signed(b);  8'h58: r = a <= b;  8'h59: r = $signed(a) >= $signed(b);  8'h5A: r = a >= b;
            8'h6A: r = x + y;  8'h6B: r = x - y;  8'h71: r = x & y;  8'h72: r = x | y;  8'h73: r = x ^ y;
            8'h74: r = x << d;  8'h75: r = 32'($signed(x) >>> d);  8'h76: r = x >> d;
            8'h77: r = 32'({x, x} >> (6'd32 - d));  8'h78: r = 32'({x, x} >> d);
            8'hC0: r = {{24{y[7]}}, y[7:0]};  8'hC1: r = {{16{y[15]}}, y[15:0]};  8'hA7: r = y;
            default: ;
        endcase
        tinh = 64'(r);
        case (o)
            8'h7C: tinh = a + b;  8'h7D: tinh = a - b;  8'h83: tinh = a & b;  8'h84: tinh = a | b;  8'h85: tinh = a ^ b;
            8'h86: tinh = a << e;  8'h87: tinh = 64'($signed(a) >>> e);  8'h88: tinh = a >> e;
            8'h89: tinh = 64'({a, a} >> (7'd64 - e));  8'h8A: tinh = 64'({a, a} >> e);
            8'hAC, 8'hC4: tinh = {{32{b[31]}}, b[31:0]};  8'hAD: tinh = {32'd0, y};
            8'hC2: tinh = {{56{b[7]}}, b[7:0]};  8'hC3: tinh = {{48{b[15]}}, b[15:0]};
            default: ;
        endcase
    endfunction
    function automatic logic nhieu_nhip(input logic [7:0] o); nhieu_nhip = trong(o, 'h67, 'h69) || trong(o, 'h6C, 'h70) || trong(o, 'h79, 'h7B) || trong(o, 'h7E, 'h82); endfunction
    // Số ô lấy khỏi ngăn xếp / slots popped
    function automatic logic [1:0] lay(input logic [7:0] o);
        if (o == 8'h1B) lay = 3;
        else if (trong(o, 'h36, 'h3E) || (trong(o, 'h45, 'h8A) && o != 8'h45 && o != 8'h50 && !trong(o, 'h67, 'h69) && !trong(o, 'h79, 'h7B))) lay = 2;
        else if (o == 8'h04 || o == 8'h0D || o == 8'h0E || o == 8'h11 || o == 8'h1A || o == 8'h21 || o == 8'h22 || trong(o, 'h28, 'h35) || o >= 8'h45) lay = 1;
        else lay = 0;
    endfunction

    // ---- Một bước của máy ảo / one step of the abstract machine
    function automatic logic [VS_AW-1:0] o(input logic [VS_AW:0] i); o = i[VS_AW-1:0]; endfunction
    may_t n;                                                   // trạng thái phải tới / the state to reach
    logic ghi_vs, ghi_khoi, ghi_khung; logic [VS_AW:0] vs_o; logic [63:0] vs_gt; khoi_t khoi_gt; khung_t khung_gt;
    logic [3:0] ghi_mem; logic [32:0] ea;                      // số byte ghi vào bộ nhớ / bytes written to memory
    logic [63:0] d1, d2, d3, nap; logic [VS_AW:0] day; khoi_t kd; khung_t kh; logic [3:0] rong; logic [1:0] sl; logic [15:0] kq_ham, o_bang; logic [31:0] nhan;
    logic re, ve;                                              // rẽ tới nhãn, về khỏi hàm / branch to a label, return
    khoi_t kn; logic [CS_AW:0] tang_mo;
    always_comb begin
        n = m; {ghi_vs, ghi_khoi, ghi_khung, ghi_mem, re, ve} = '0; vs_o = '0; vs_gt = '0; khoi_gt = '0; khung_gt = '0; nap = '0; nhan = '0; rong = '0; o_bang = '0;
        d1 = vs[o(m.sp - 1'b1)]; d2 = vs[o(m.sp - 2'd2)]; d3 = vs[o(m.sp - 2'd3)];               // đỉnh, ô thứ hai, ô thứ ba / top, second, third
        kd = khoi[CS_AW'(m.csp - 1'b1)]; kh = khung[FS_AW'(m.fsp - 1'b1)]; day = m.csp != m.cb ? kd.cao : m.ob; sl = lay(ma);
        kq_ham = bang[{1'b0, G'(m.fn), 2'd3}]; tang_mo = m.csp - m.cb;
        ea = 33'(d1[31:0]) + l2.u[31:0];
        case (m.b)
        CHAY: begin
            n.pc = m.pc + 1'b1 + (so_leb(ma) == 1 || so_leb(ma) == 6 ? l1.dai : so_leb(ma) == 2 ? l1.dai + l2.dai : 0);
            n.sp = m.sp - sl;
            if (so_leb(ma) == 7) n.bay = 6;
            else if (m.sp < (VS_AW+2)'(day) + sl) n.bay = 7;
            else if (ma == 8'h00) n.bay = 1;
            else if (trong(ma, 'h02, 'h04)) begin                                                 // block, loop, if
                ghi_khoi = 1'b1; khoi_gt = '{ma == 8'h03, l1.u[7:0] != 8'h40, n.pc, n.sp}; n.csp = m.csp + 1'b1;
                if (m.csp == CS_N) n.bay = 5;
                else if (ma == 8'h04 && d1[31:0] == 0) begin n.b = QUET; n.nhanh_if = 1'b1; end
            end
            else if (ma == 8'h05) begin n.csp = m.csp - 1'b1; n.b = QUET; end                     // else: nhánh đúng đã xong / the then-branch is done
            else if (ma == 8'h0B) begin if (m.csp == m.cb) ve = 1'b1; else n.csp = m.csp - 1'b1; end
            else if (ma == 8'h0C || (ma == 8'h0D && d1[31:0] != 0)) begin re = 1'b1; nhan = l1.u[31:0]; end
            else if (ma == 8'h0E) begin n.b = NHAN; n.con = l1.u[ROM_AW:0]; n.so = d1[31:0] > 32'hFFFF ? 16'hFFFF : d1[15:0]; end
            else if (ma == 8'h0F) ve = 1'b1;
            else if (ma == 8'h10) begin n.b = GOI; n.goi = l1.u[NF_AW-1:0]; end
            else if (ma == 8'h11) begin                                                          // call_indirect
                o_bang = bang[{3'd4, G'(d1[TB_AW-1:0])}]; n.b = GOI; n.goi = o_bang[NF_AW-1:0];
                if (d1[31:0] >= info[2]) n.bay = 8;
                else if (o_bang == 16'hFFFF) n.bay = 10;
                else if (bang[{3'd5, G'(o_bang[NF_AW-1:0])}] != bang[{3'd6, G'(l1.u[TY_AW-1:0])}]) n.bay = 10;
            end
            else if (ma == 8'h1B) begin ghi_vs = 1'b1; vs_o = m.sp - 2'd3; vs_gt = d1[31:0] != 0 ? d3 : d2; n.sp = m.sp - 2'd2; end          // select
            else if (ma == 8'h20 || ma == 8'h41 || ma == 8'h42) begin                             // local.get, const
                ghi_vs = 1'b1; vs_o = m.sp; n.sp = m.sp + 1'b1; if (m.sp == VS_N) n.bay = 5;
                vs_gt = ma == 8'h20 ? vs[o(m.lb + l1.u[VS_AW:0])] : ma == 8'h41 ? 64'(l1.s[31:0]) : l1.s[63:0];
            end
            else if (ma == 8'h21 || ma == 8'h22) begin ghi_vs = 1'b1; vs_o = m.lb + l1.u[VS_AW:0]; vs_gt = d1; n.sp = m.sp - (ma == 8'h21); end
            else if (trong(ma, 'h28, 'h3E)) begin                                                 // nạp, ghi bộ nhớ / load, store
                case (ma) 8'h29, 8'h37: rong = 8;  8'h28, 8'h34, 8'h35, 8'h36, 8'h3E: rong = 4;  8'h2E, 8'h2F, 8'h32, 8'h33, 8'h3B, 8'h3D: rong = 2;  default: rong = 1; endcase
                if (ma >= 8'h36) ea = 33'(d2[31:0]) + l2.u[31:0];
                if (34'(ea) + rong > info[0]) n.bay = 4;
                else if (ma >= 8'h36) ghi_mem = rong;
                else begin
                    for (int i = 0; i < 8; i++) if (i < rong) nap[8*i +: 8] = mem[MEM_AW'(ea + i)];
                    if (ma == 8'h2C || ma == 8'h30) nap = 64'($signed(nap[7:0])); else if (ma == 8'h2E || ma == 8'h32) nap = 64'($signed(nap[15:0])); else if (ma == 8'h34) nap = 64'($signed(nap[31:0]));
                    if (ma == 8'h2C || ma == 8'h2E) nap[63:32] = '0;                                // kết quả i32 / an i32 result
                    ghi_vs = 1'b1; vs_o = m.sp - 1'b1; vs_gt = nap; n.sp = m.sp;
                end
            end
            else if (nhieu_nhip(ma)) begin n.b = CHO; n.sp = m.sp - sl + 1'b1; end                  // hai số vẫn còn, chia.v tính / both operands stay, chia.v computes
            else if (ma >= 8'h45) begin ghi_vs = 1'b1; vs_o = m.sp - sl; vs_gt = tinh(ma, d2, d1); n.sp = m.sp - sl + 1'b1; end
        end
        QUET: begin                                            // một lệnh bị bỏ qua / one skipped instruction
            n.pc = m.pc + 1'b1 + (so_leb(ma) == 1 || so_leb(ma) == 6 ? l1.dai : so_leb(ma) == 2 ? l1.dai + l2.dai : 0);
            if (so_leb(ma) == 7) n.bay = 6;
            else if (trong(ma, 'h02, 'h04)) n.tang = m.tang + 1'b1;
            else if (ma == 8'h0B && m.tang != 0) n.tang = m.tang - 1'b1;
            else if (ma == 8'h0B) begin n.b = CHAY; n.csp = m.csp - m.nhanh_if; end
            else if (ma == 8'h05 && m.tang == 0 && m.nhanh_if) n.b = CHAY;
            else if (ma == 8'h0E) begin n.b = BO; n.con = l1.u[ROM_AW:0]; end
        end
        BO: begin n.pc = m.pc + l0.dai; n.con = m.con - 1'b1; if (m.con == 0) n.b = QUET; end
        NHAN: begin                                            // nhãn thứ min(so, con) là nhãn được chọn / label number min(so, con) is the chosen one
            n.pc = m.pc + l0.dai; n.con = m.con - 1'b1; n.so = m.so - 1'b1;
            nhan = m.da_chon ? m.nhan : l0.u[31:0]; n.da_chon = m.da_chon || m.so == 0; n.nhan = nhan;
            re = m.con == 0;
        end
        CHO: if (nn_xong) begin n.b = CHAY; n.bay = 4'(nn_bay); ghi_vs = 1'b1; vs_o = m.sp - 1'b1; vs_gt = nn_w; end
        GOI: begin                                             // {đầu thân, số tham số, số biến thêm} / {body, params, extra locals}
            ghi_khung = !(&m.fsp); khung_gt = '{m.pc, m.lb, m.ob, m.cb, m.fn};
            n.fsp = m.fsp + 1'b1; n.fn = m.goi; n.cb = m.csp; n.pc = bang[{1'b0, G'(m.goi), 2'd0}][ROM_AW-1:0];
            n.lb = m.sp - bang[{1'b0, G'(m.goi), 2'd1}][VS_AW:0]; n.so = bang[{1'b0, G'(m.goi), 2'd2}]; n.ob = m.sp + n.so[VS_AW:0];
            n.b = n.so == 0 ? CHAY : XOA;
            if (m.fsp == FS_N) n.bay = 5;
        end
        XOA: if (m.so == 0) n.b = CHAY;
            else begin ghi_vs = 1'b1; vs_o = m.sp; n.sp = m.sp + 1'b1; n.so = m.so - 1'b1; if (m.sp == VS_N) n.bay = 5; end
        default: ;
        endcase
        // Rẽ tới nhãn: bỏ (nhãn + 1) khối, giữ giá trị nếu khối có kết quả; vòng thì về đầu, khối thì quét tới sau end của nó.
        // Branch: leave (label + 1) blocks, keep the value if the block has a result; a loop restarts, a block scans past its end.
        kn = khoi[CS_AW'(m.csp - 1'b1 - nhan[CS_AW:0])];
        if (re && nhan == 32'(tang_mo)) ve = 1'b1;
        else if (re && nhan > 32'(tang_mo)) n.bay = 7;
        else if (re) begin
            if (!kn.vong && kn.co_kq) begin ghi_vs = 1'b1; vs_o = kn.cao; vs_gt = vs[o(n.sp - 1'b1)]; end
            n.sp = kn.cao + (!kn.vong && kn.co_kq);
            if (kn.vong) begin n.b = CHAY; n.pc = kn.pc; n.csp = m.csp - nhan[CS_AW:0]; end
            else begin n.b = QUET; n.tang = nhan[ROM_AW:0]; n.nhanh_if = 1'b0; n.csp = m.csp - nhan[CS_AW:0] - 1'b1; end
        end
        if (ve) begin                                          // về: kết quả xuống đáy khung / return: the result goes to the frame base
            if (kq_ham[0]) begin ghi_vs = 1'b1; vs_o = m.lb; vs_gt = vs[o(n.sp - 1'b1)]; end
            n.sp = m.lb + kq_ham[0]; n.csp = m.cb;
            if (m.fsp == 0) begin n.b = DUNG; n.co_kq = kq_ham[0]; end
            else begin n.b = CHAY; n.pc = kh.pc; n.lb = kh.lb; n.ob = kh.ob; n.cb = kh.cb; n.fn = kh.fn; n.fsp = m.fsp - 1'b1; end
        end
        if (m.b != DUNG && n.bay != 0) begin n.b = DUNG; ghi_mem = '0; end
        // Thanh ghi riêng chỉ có nghĩa ở loại bước dùng nó / the per-step registers matter only in their own step
        if (n.b != QUET && n.b != BO) {n.tang, n.nhanh_if} = '0;
        if (n.b != BO && n.b != NHAN) n.con = '0;
        if (n.b != NHAN) {n.da_chon, n.nhan} = '0; else if (n.da_chon) n.so = '0; else n.nhan = '0;
        if (n.b != NHAN && n.b != XOA) n.so = '0;
        if (n.b != GOI) n.goi = '0;
        if (W != 64) vs_gt[63:32] = '0;
    end

    // ---- Điều mà bước kiểm hợp lệ bảo đảm, và cỡ của vỏ / what validation guarantees, and the shell's limits
    wire can_kieu32 = trong(ma, 'h45, 'h4F) || trong(ma, 'h67, 'h78) || ma == 8'hC0 || ma == 8'hC1;                 // toán hạng i32: 32 bit cao = 0
    function automatic logic leb32(input leb_t l); leb32 = l.dai <= 5 && l.dai != 0 && l.u[69:32] == 0; endfunction
    logic hop_le;
    always_comb begin
        hop_le = info[0] <= (1 << MEM_AW) && info[2] <= (1 << TB_AW);
        if (m.b == CHAY || m.b == QUET) case (so_leb(ma))
            1: hop_le &= ma == 8'h42 ? l1.dai != 0 : ma == 8'h41 ? l1.dai != 0 && l1.dai <= 5 : leb32(l1);
            2: hop_le &= leb32(l1) && leb32(l2);
            6: hop_le &= leb32(l1) && l1.u[31:0] < (1 << ROM_AW) && l1.u[31:0] < 32'hFFFF;                          // mỗi nhãn ít nhất một byte ROM / every label takes a ROM byte
            default: ;
        endcase
        if (m.b == BO || m.b == NHAN) hop_le &= leb32(l0);
        if (m.b == CHAY) case (ma)
            8'h02, 8'h03, 8'h04: hop_le &= l1.dai == 1 && (l1.u[7:0] == 8'h40 || l1.u[7:0] == 8'h7F || l1.u[7:0] == 8'h7E);
            8'h05: hop_le &= m.csp != m.cb;                                                        // else nằm trong if / an else sits in an if
            8'h10: hop_le &= l1.u[31:0] < (1 << NF_AW);
            8'h11: hop_le &= l1.u[31:0] < (1 << TY_AW) && (d1[31:0] >= info[2] || bang[{3'd4, G'(d1[TB_AW-1:0])}] inside {16'hFFFF, [16'd0 : 16'((1 << NF_AW) - 1)]});
            8'h20, 8'h21, 8'h22: hop_le &= l1.u[31:0] < 32'(m.ob) - m.lb;                          // biến có thật / the local exists
            default: ;
        endcase
        if (m.b == CHAY && can_kieu32 && W == 64) hop_le &= d1[W-1:W/2] == 0 && (sl == 1 || d2[W-1:W/2] == 0);
        if (re && !ve && nhan < 32'(tang_mo) && !kn.vong && kn.co_kq) hop_le &= m.sp - (m.b == CHAY ? sl : 2'd0) > kn.cao;   // rẽ mang giá trị / a branch that carries a value
        if (ve) hop_le &= 32'(m.sp) - (m.b == CHAY ? sl : 2'd0) >= 32'(m.ob) + kq_ham[0];           // hàm về có kết quả / a returning function has its result
        if (m.b == GOI) hop_le &= m.sp >= bang[{1'b0, G'(m.goi), 2'd1}] && (&m.fsp ? m.sp == bang[{1'b0, G'(m.goi), 2'd1}] : m.sp - bang[{1'b0, G'(m.goi), 2'd1}] >= m.ob);   // đủ đối số / enough arguments
    end

    // ---- Bất biến ở mỗi mốc: giả thiết ở mốc đầu, phải chứng ở mốc sau / invariants: assumed at the first milestone, proven at the next
    logic bat_bien; khoi_t kd2; khung_t kt, kt2;
    always_comb begin
        kd2 = '0; kt = '0; kt2 = '0;
        bat_bien = m.b == GOI || rb == rom[pc];
        if (m.b != DUNG) begin
            bat_bien &= trap == 0 && !halted && !has_result;
            for (int i = 0; i < CS_N; i++) if (i < m.csp) begin kd2 = khoi[i]; bat_bien &= kd2.cao <= VS_N; end
            for (int i = 0; i < FS_N; i++) if (i < m.fsp && !(&m.fsp)) begin
                kt = khung[i]; kt2 = khung[(i + 1) % FS_N];
                bat_bien &= kt.lb <= kt.ob && kt.ob <= VS_N && kt.cb <= (i + 1 < m.fsp ? kt2.cb : m.cb);
            end
            bat_bien &= m.sp <= VS_N && m.csp <= CS_N && m.cb <= m.csp && (m.b == GOI && &m.fsp || m.fsp <= FS_N);
            if (!(m.b == GOI && &m.fsp)) bat_bien &= m.lb <= VS_N && (m.b == XOA ? m.lb <= m.sp && (32'(m.sp) + m.so > VS_N || m.ob == 32'(m.sp) + m.so) : m.lb <= m.ob && m.ob <= VS_N);
        end
        if (m.b == CHAY && noi) bat_bien &= op == ma && nhom == 0 && hai_leb == (so_leb(op) == 2) && so_leb(op) != 0 && so_leb(op) != 7;
        if (m.b == QUET || m.b == BO) bat_bien &= op inside {8'h04, 8'h05, 8'h0C, 8'h0D} && (!m.nhanh_if || m.csp != m.cb);
        if (m.b == NHAN) bat_bien &= op == 8'h0E && nhom == 0 && m.sp >= day;
        if (m.b == CHO) bat_bien &= vs_q == vs[o(m.sp - 1'b1)] && nhieu_nhip(op) && nhom == 0;
        if (m.b == DUNG) bat_bien &= !has_result || (trap == 0 && m.sp != 0 && m.sp <= VS_N);
    end

    // Chia việc chứng theo loại bước và nhóm lệnh; hàm trả đủ 0 tới 26 nên chứng đủ 27 nhóm là đủ mọi trường hợp.
    // The proof is split by kind of step and group of opcodes; every state falls in one of the 27 groups.
`ifndef NHOM
    `define NHOM 0
`endif
    localparam logic [4:0] NHOM = `NHOM;
    function automatic logic [4:0] nhom_viec(input buoc_t b, input logic [7:0] o);
        if (b != CHAY) nhom_viec = 5'(b) - 1'b1;                                                // 0 tới 6: quét, bỏ nhãn, đọc nhãn, chờ, vào hàm, xóa biến, dừng
        else if (so_leb(o) == 7) nhom_viec = 7;
        else if (trong(o, 'h02, 'h04)) nhom_viec = 8;
        else if (o == 8'h05 || o == 8'h0B || o == 8'h0F) nhom_viec = 9;
        else if (o == 8'h0C || o == 8'h0D) nhom_viec = 10;
        else if (o == 8'h0E) nhom_viec = 11;
        else if (o == 8'h10 || o == 8'h11) nhom_viec = 12;
        else if (o < 8'h20) nhom_viec = 13;
        else if (o < 8'h28) nhom_viec = 14;
        else if (o == 8'h41 || o == 8'h42) nhom_viec = 15;
        else if (o < 8'h36) nhom_viec = o == 8'h29 || o >= 8'h30 ? 17 : 16;
        else if (o < 8'h40) nhom_viec = 18;
        else if (nhieu_nhip(o)) nhom_viec = 19;
        else if (o <= 8'h4F) nhom_viec = 20;
        else if (o <= 8'h5A) nhom_viec = 21;
        else if (o <= 8'h73) nhom_viec = 22;
        else if (o <= 8'h78 || o == 8'hC0 || o == 8'hC1) nhom_viec = 23;
        else if (o <= 8'h85) nhom_viec = 24;
        else if (o <= 8'h8A) nhom_viec = 25;
        else nhom_viec = 26;
    endfunction

    // ---- So ở mốc sau. Bốn ô xem là số bất kỳ, nên so chúng là so cả ngăn xếp, cả bộ nhớ.
    // ---- Compare at the next milestone. The four watched slots are arbitrary, so this compares whole stacks and memory.
    logic [VS_AW-1:0] x_vs; logic [CS_AW-1:0] x_khoi; logic [FS_AW-1:0] x_khung; logic [MEM_AW-1:0] x_mem;
    logic co = 1'b0, mot = 1'b0, vua_xoa = 1'b0;                               // đã có trạng thái phải tới; (khi chứng) đã so xong một bước / armed; (proof) one step done
    logic [4:0] nhip = '0;
    may_t c; logic [63:0] c_vs, c_a, c_t0; khoi_t c_khoi; khung_t c_khung; logic [7:0] c_mem, c_op; logic c_dung; logic [VS_AW:0] c_nargs; logic [NF_AW-1:0] c_ham;
    wire [MEM_AW:0] cach = {1'b0, MEM_AW'(x_mem - ea[MEM_AW-1:0])};
`ifdef MO_PHONG
    // Mô phỏng: ô xem đổi theo từng mốc, rải quanh đỉnh và chỗ vừa ghi / simulation: the watched slots move around the tops and the last write
    logic [15:0] ngau = 16'hACE1;
    always_ff @(posedge clk) begin ngau <= {ngau[14:0], ngau[15] ^ ngau[13] ^ ngau[12] ^ ngau[10]}; end
    assign x_vs = ghi_vs && ngau[0] ? o(vs_o) : o(n.sp - 1'b1 - ngau[3:1]), x_khoi = CS_AW'(n.csp - 1'b1 - ngau[5:4]), x_khung = FS_AW'(n.fsp - 1'b1 - ngau[6]),
        x_mem = MEM_AW'(ea + ngau[9:7] - ngau[11]);
`endif                                                     // khi chứng: để trống, tức là giá trị bất kỳ / in the proof: undriven, any value
    logic [VS_AW-1:0] cx_vs; logic [CS_AW-1:0] cx_khoi; logic [FS_AW-1:0] cx_khung; logic [MEM_AW-1:0] cx_mem;
    wire song = c.b != DUNG;                                   // chưa dừng thì mọi thứ phải đúng / unless halted, everything must match
    always_ff @(posedge clk) begin
        truoc_exec <= st == 3; het_leb <= !(st inside {7, 9}) || !rb[7];
        trong_bo <= st == 21 || (st == 7 && trong_bo);
        vua_xoa <= !rst_n; dk_doi_so: assume (nargs <= VS_N);
        if (rst_n) begin
            dk_nap: assume (!ld_we);
            if (vua_xoa) mo_may: assert (moc && bat_bien && m.b == GOI && &m.fsp && m.sp == c_nargs && m.goi == c_ham && m.csp == 0 && m.cb == 0 && !has_result);   // sau reset / after a reset
`ifndef MO_PHONG
            else if (!co) dk_moc_dau: assume (moc && bat_bien);
            if (!co) dk_nhom: assume (nhom_viec(m.b, ma) == NHOM);
`endif
            if (moc && !mot) begin
`ifndef MO_PHONG
                if (!co)                                       // chỉ ở mốc đầu, để không che lỗi ở mốc đang so / only at the first milestone, so it cannot hide an error at the compared one
`endif
                dk_hop_le: assume (hop_le);
                if (co) begin
                    buoc_ke:    assert (m.b == c.b && m.bay == c.bay);                             // đúng loại bước, đúng mã bẫy / right kind of step, right trap
                    dem_lenh:   assert (!song || m.pc == c.pc);
                    dinh:       assert ((!song && !c.co_kq) || m.sp == c.sp);
                    khung_ham:  assert (!song || (m.lb == c.lb && m.ob == c.ob && m.cb == c.cb && m.csp == c.csp && m.fsp == c.fsp && m.fn == c.fn));
                    rieng_buoc: assert (!song || m.con == c.con && m.tang == c.tang && m.nhanh_if == c.nhanh_if && m.da_chon == c.da_chon && m.so == c.so && m.nhan == c.nhan && m.goi == c.goi);
                    gia_tri:    assert (cx_vs >= c.sp || !(song || c.co_kq) || 64'(vs[cx_vs]) == c_vs);
                    khoi_mo:    assert (!song || cx_khoi >= c.csp || khoi[cx_khoi] == c_khoi);
                    khung_cat:  assert (!song || cx_khung >= c.fsp || &c.fsp || khung[cx_khung] == c_khung);
                    bo_nho:     assert (mem[cx_mem] == c_mem);
                    ket_qua:    assert (c.b != DUNG || (m.co_kq == c.co_kq && (!halted || result == (c.co_kq ? 64'(vs[o(c.sp - 1'b1)]) : 64'd0)) && (!c_dung || halted)));
                    cho_tinh:   assert (c.b != CHO || (op == c_op && 64'(t0) == c_t0 && 64'(vs_q) == c_a));   // chia.v nhận đúng mã, đúng hai số, giữ nguyên / the unit gets the right op and operands, held still
                    bat_bien_giu: assert (bat_bien);
                end
            end
`ifdef CHAM_DICH
            if (co && moc && !mot) cham_dich: assert (1'b0);                                // phải sai, để chắc giả thiết không tự mâu thuẫn / must fail: the assumptions are satisfiable
`endif
            if (co && !mot && c.b == CHO && st == 3) dua_so: assert (op == c_op && 64'(t0) == c_t0 && 64'(vs_q) == c_a);   // chia.v chốt hai số ngay nhịp này / the unit latches both operands in this clock
            if (!mot) kip: assert (moc || nhip < LAU_NHAT);                                              // mỗi bước đều xong / every step ends
        end
        if (!rst_n) begin c_nargs <= nargs; c_ham <= start_fn; end
        nhip <= moc || !rst_n ? '0 : nhip + 1'b1;
`ifdef MO_PHONG
        co <= rst_n && (co || moc);
`else
        co <= rst_n; if (co) dk_khong_xoa: assume (rst_n); if (co && moc) mot <= 1'b1;
`endif
        if (moc) begin
            c <= n; cx_vs <= x_vs; cx_khoi <= x_khoi; cx_khung <= x_khung; cx_mem <= x_mem;
            c_vs <= ghi_vs && o(vs_o) == x_vs ? vs_gt : 64'(vs[x_vs]);
            c_khoi <= ghi_khoi && CS_AW'(m.csp) == x_khoi ? khoi_gt : khoi[x_khoi];
            c_khung <= ghi_khung && FS_AW'(m.fsp) == x_khung ? khung_gt : khung[x_khung];
            c_mem <= cach < (MEM_AW+1)'(ghi_mem) ? d1[8*cach[2:0] +: 8] : mem[x_mem];
            c_op <= m.b == CHO ? op : ma; c_t0 <= m.b == CHO ? 64'(t0) : d1; c_a <= m.b == CHO ? 64'(vs[o(m.sp - 1'b1)]) : sl == 2 ? d2 : d1; c_dung <= m.b == DUNG;
        end
    end
endmodule
bind atx_core atx_dung_lenh #(.ROM_AW(ROM_AW), .MEM_AW(MEM_AW), .VS_AW(VS_AW), .CS_AW(CS_AW), .FS_AW(FS_AW), .NF_AW(NF_AW), .TB_AW(TB_AW), .TY_AW(TY_AW), .W(W), .G(G)) dung_lenh (.*);
