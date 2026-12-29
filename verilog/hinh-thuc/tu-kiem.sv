// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Luật tự kiểm của lõi, viết bằng SystemVerilog và gắn vào atx_core bằng bind, nên loi.v không đổi một chữ.
//   assert: lõi phải giữ ở mọi nhịp.   assume: điều kiện bên ngoài lõi phải giữ (mã đã qua bước kiểm hợp lệ của WebAssembly).
// Chứng bằng Yosys cho mọi chuỗi byte lệnh ở cỡ nhỏ (tu-kiem.js chung); chạy kèm mọi bài ở cỡ đầy đủ bằng Verilator (tu-kiem.js chay),
// ở đó assume cũng bị kiểm như assert.
// Self-check rules for the core in SystemVerilog, attached to atx_core with bind, so loi.v does not change at all. Proven with Yosys for
// every opcode byte sequence at a small size; run beside every test at full size with Verilator, where each assume is checked too.
module atx_tu_kiem #(parameter int VS_AW = 4, CS_AW = 3, FS_AW = 3, MEM_AW = 6, ROM_AW = 8, NF_AW = 2) (
    input logic clk, rst_n, ld_we, halted, has_result, m_we, nap_m, k_loop, k_ar,
    input logic [3:0] trap,
    input logic [4:0] st,
    input logic [7:0] op,
    input logic [VS_AW:0] sp, ob, nargs, k_h,
    input logic [CS_AW:0] csp, cb,
    input logic [FS_AW:0] fsp,
    input logic [MEM_AW-1:0] ptr,
    input logic [31:0] info0,
    input logic [15:0] bang_q, chon,
    input logic [2:0] cuoi,
    input logic [3:0] nhom,
    input logic scan_if,
    input logic [CS_AW:0] lab,
    input logic [VS_AW:0] lb,
    input logic [ROM_AW+VS_AW+2:0] khoi_q, khoi [1 << CS_AW],
    input logic [ROM_AW+2*VS_AW+CS_AW+NF_AW+2:0] khung_q, khung [1 << FS_AW]
);
    localparam logic [4:0] S_EXEC = 3, S_BR = 4, S_RET = 5, S_HALT = 8, S_MEM = 13, S_GOI = 17, S_G0 = 18, S_G1 = 19, S_G2 = 20, S_CUOI = 21,
        S_ZERO = 0, S_FETCH = 1, S_SCAN = 6, S_SKIP = 7, S_SKIPC = 10, S_NAP = 11;
    localparam int VS_N = 1 << VS_AW, CS_N = 1 << CS_AW, FS_N = 1 << FS_AW;
    logic da_reset = 1'b0;                                     // đã thấy reset / a reset has been seen
    always_ff @(posedge clk) da_reset <= da_reset || !rst_n;
    wire dang_chay = da_reset && rst_n && trap == 0;           // chưa bẫy / running, no trap

    always_ff @(posedge clk) begin
        if (!da_reset) dk_reset: assume (!rst_n);
        if (rst_n) dk_nap: assume (!ld_we);                                                      // không nạp khi đang chạy / no loads while running
        dk_doi_so: assume (nargs <= VS_N);
        dk_bo_nho: assume (info0 <= (1 << MEM_AW));
        if (dang_chay && st == S_G1) dk_du_doi_so: assume (fsp == 0 ? sp == bang_q : sp >= 32'(ob) + bang_q);   // gọi hàm đủ đối số / a call has its arguments
        if (dang_chay && st == S_EXEC && op == 8'h05) dk_else_trong_if: assume (csp != cb);       // else phải nằm trong if / an else sits inside an if
        if (dang_chay && st == S_BR && k_ar && !k_loop) dk_br_co_gia_tri: assume (sp > k_h);     // br mang giá trị thì có giá trị / a br that carries a value has one
        if (dang_chay && st == S_RET) dk_co_ket_qua: assume (sp >= ob + bang_q[0]);              // hàm về có kết quả / a returning function has its result

        if (dang_chay) begin
            trang_thai: assert (st <= S_CUOI);
            gia_tri_khong_tran: assert (sp <= VS_N);                                     // tràn mà không bẫy là sai / overflow without a trap is an error
            khoi_khong_tran: assert (csp <= CS_N);
            loi_goi_khong_tran: assert (fsp <= FS_N || (&fsp && (st == S_GOI || st == S_G0)));
            khoi_khong_tut: assert (cb <= csp);
            ghi_trong_bo_nho: assert (!(m_we && !nap_m) || ptr < info0);
            doc_trong_bo_nho: assert (st != S_MEM || ptr < info0);
        end
        if (da_reset && $past(rst_n && da_reset)) begin
            if ($past(trap) != 0) bay_giu_nguyen: assert (!rst_n || trap == $past(trap));
            if ($past(halted)) dung_giu_nguyen: assert (!rst_n || halted);
        end
        if (da_reset && rst_n && has_result) ket_qua_sach: assert (trap == 0 && st == S_HALT);   // có kết quả thì không có bẫy / a result never comes with a trap
    end

    // Bổ đề để phép chứng quy nạp khép lại: điều phải đúng về chỗ đã cất trong hai ngăn xếp. Chúng cũng được chứng, không phải giả thiết.
    // Lemmas that close the induction: what holds for the values saved in both stacks. They are proven too, not assumed.
    typedef struct packed { logic [ROM_AW-1:0] pc; logic [VS_AW:0] lb, ob; logic [CS_AW:0] cb; logic [NF_AW-1:0] fn; } khung_t;
    khung_t kh [FS_N];
    wire dau = &fsp || (fsp == 0 && st inside {S_G1, S_G2});                                      // chưa vào hàm đầu / the first function has not started
    wire chay_ham = dang_chay && !dau;
    for (genvar i = 0; i < CS_N; i++)
        always_ff @(posedge clk) if (dang_chay && i < csp) bd_khoi: assert (khoi[i][VS_AW:0] <= VS_N);
    for (genvar i = 0; i < FS_N; i++) begin
        assign kh[i] = khung[i];
        wire [CS_AW:0] tren = i + 1 < fsp ? kh[(i + 1) % FS_N].cb : cb;                          // khung ngay trên / the frame above
        always_ff @(posedge clk) if (dang_chay && !(&fsp) && i < fsp) bd_khung: assert (kh[i].lb <= kh[i].ob && kh[i].ob <= VS_N && kh[i].cb <= tren);
    end
    always_ff @(posedge clk) begin
        if (chay_ham) bd_lb: assert (lb <= VS_N && (st == S_G2 || lb <= ob || st == S_ZERO));
        if (chay_ham && !(st inside {S_G2, S_ZERO})) bd_ob: assert (ob <= VS_N);
        if (chay_ham && st == S_ZERO && sp <= VS_N && 32'(chon) + sp <= VS_N) bd_ob_dang_xoa: assert (32'(ob) == 32'(chon) + sp && lb <= ob);
        if (dang_chay && !(&fsp) && fsp != 0 && !(st inside {S_FETCH, S_G1})) bd_khung_doc: assert (khung_q == khung[FS_AW'(fsp - 1'b1)]);
        if (dang_chay && st == S_BR && lab >= cb && lab < csp) bd_khoi_doc: assert (khoi_q == khoi[lab[CS_AW-1:0]]);
        if (dang_chay && scan_if && st inside {S_SCAN, S_SKIP, S_SKIPC, S_CUOI}) bd_quet: assert (csp > cb);
        if (dang_chay && st inside {S_NAP, S_EXEC, S_CUOI}) bd_nhom: assert (nhom == 0);
        if (dang_chay && st == S_MEM) bd_byte: assert (nhom <= cuoi && 32'(ptr) + cuoi - nhom < info0);
        if (da_reset && rst_n && (trap != 0 || halted)) bd_dung: assert (st == S_HALT);
    end
endmodule
bind atx_core atx_tu_kiem #(.VS_AW(VS_AW), .CS_AW(CS_AW), .FS_AW(FS_AW), .MEM_AW(MEM_AW), .ROM_AW(ROM_AW), .NF_AW(NF_AW)) tu_kiem (.info0(info[0]), .*);
