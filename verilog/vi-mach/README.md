# Bản vẽ vi mạch của lõi @_x / A chip layout of the @_x core

Lõi Verilog trong `verilog/` đi hết các bước của một con chip thật, tới tệp GDSII mà nhà máy nhận. Dừng ở bản vẽ: **chưa đúc, chưa có chip nào để cắm điện.**
The Verilog core goes through every step of a real chip, up to the GDSII file a foundry takes. It stops at the layout: **nothing has been fabricated.**

- **Công cụ / tool:** LibreLane 3.1.1 (OpenROAD, Magic, Netgen, KLayout), ảnh Docker chính thức, ghim sha256.
- **Bộ luật / PDK:** IHP SG13G2 130 nm, mã nguồn mở, ghim commit.
- **Cỡ lõi / core size:** bộ nhớ làm bằng ô nhớ rời nên cỡ nhỏ: 256 byte mã, 64 byte RAM, ngăn xếp 16 ô (`loi.json`). Memories are flip-flops, hence small.

```
librelane --manual-pdk --pdk-root <PDK> --pdk ihp-sg13g2 --run-tag kiem verilog/vi-mach/loi.json
node verilog/vi-mach/kiem.js verilog/vi-mach/runs/kiem <PDK>
```

`kiem.js` đòi mọi số lỗi của LibreLane bằng 0 (luật vẽ, bản vẽ so với sơ đồ mạch, ăng-ten, thời gian), rồi cho mạch cổng sau khi đi dây chạy các phép i32, i64, bộ nhớ, gọi hàm và các bài trong `verilog/bai/`. Kết quả, bẫy và số nhịp phải giống Verilog gốc; kết quả phải giống Node.
`kiem.js` requires every LibreLane error count to be 0, then runs the routed netlist: results, traps and clock counts must equal the RTL, and results must equal Node.

## Kết quả / Results (29/12/2026, GitHub Actions)

- 40 737 ô chuẩn, khuôn 1,30 mm²; mọi phép soát 0 lỗi. / 40,737 standard cells, 1.30 mm² die, 0 errors in every check.
- Đạt nhịp 50 MHz ở cả ba điều kiện; điều kiện xấu nhất ước được 79 MHz. / Meets 50 MHz at all three corners; the slowest is estimated at 79 MHz.
- Mạch cổng: 1 356 ca giống Verilog gốc từng nhịp, 0 lệch Node; bỏ 16 ca dài. / Netlist: 1,356 calls equal the RTL clock for clock, 0 differ from Node; 16 long calls left out.
- Lỗi cài: bộ bài rút gọn bắt được 5 trên 8. / Planted netlist faults: the reduced program set caught 5 of 8.

## Chưa chứng được gì / What this does not show

- Diện tích, tốc độ, điện năng là số ước của công cụ, chưa đo trên chip. / Area, speed and power are tool estimates.
- Mô phỏng mạch cổng không tính độ trễ dây; độ trễ do phép tính thời gian tĩnh xét. / Gate simulation has no wire delays; static timing covers them.
- Ca dài quá 300 nhịp bị bỏ khi chạy mạch cổng (có in số ca bỏ). / Calls over 300 clocks are left out of the gate run, and counted.
- Flip-flop khởi động bằng bit ngẫu nhiên, một hạt mỗi lượt. / Flip-flops power up with random bits, one seed per run.
- Một số dây tỏa nhiều nhánh hơn mức khuyên dùng (có in ra); thời gian, sườn xung và tải vẫn đạt. / Some nets exceed the advised fanout; timing, slew and load still pass.
- Chưa có vòng chân (pad), chưa qua bước duyệt của nhà máy. / No pad ring and no foundry sign-off.
