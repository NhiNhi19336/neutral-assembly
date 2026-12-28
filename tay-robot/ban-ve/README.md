# tay-robot/ban-ve: bản vẽ tay robot cỡ nửa / drawings of the half-size arm

**Giấy phép riêng: CC BY-NC 4.0, không theo Apache 2.0 của repo.** Dùng thử và sửa thoải mái, nhớ ghi tên tác giả; dùng để kiếm tiền thì phải hỏi mua phép. Xem [LICENSE](LICENSE).
**Separate licence: CC BY-NC 4.0, not the repo's Apache 2.0.** Free to try and change with credit; commercial use needs a paid licence.

**Chưa ai in, chưa ai ráp.** Mọi con số dưới đây là tính trên máy. Người rành điện và cơ khí nên xem lại trước khi cấp điện. / Nobody has printed or built it; every figure is computed. Have someone qualified review it before power-up.

| Thư mục / folder | Có gì / contents |
|---|---|
| `khung/` | tay 5 servo với tới 27,5 cm: 20 loại chi tiết in, 29 miếng, khoảng 1,2 kg PETG, chặn cứng ở vai và khuỷu, dây kèm chiều dài, các bước ráp, 2 cảnh chạy thử / 5-servo arm: 20 printed kinds, 29 pieces, hard stops, wire lengths, assembly steps, 2 simulated scenes |
| `dau-thay/` | bàn tay 5 ngón, khoan nhỏ có ống che, mỏ neo để xách, giác hút, và đầu nối chung; khoảng 0,5 kg PETG / five-finger hand, small guarded drill, anchor-shaped lifting hook, suction cup, shared adapter |

Tệp là chữ, viết bằng Partdown, mở được bằng loại trang 3D Builds của Claude: bỏ cả một thư mục vào `project/` của một bản thiết kế mới, từ đó xuất STL, STEP hoặc 3MF. / Plain-text Partdown files for Claude's 3D Builds: put one folder's files into a new design's `project/`, then export STL, STEP or 3MF.

## Đã tính / computed

- Không chi tiết nào vướng nhau ở các thế đã thử, kể cả khi gắn từng đầu thay lên tay (6 thế mỗi đầu). / No overlaps in the poses tried, each tool on the arm included.
- Hệ số an toàn ước tính: cánh trên chịu 30 N là 3,0; cánh dưới chịu 73,5 N là 2,1; vấu chặn vai 3,1; treo 2 kg một bên mỏ neo 34. Tay cỡ nửa vẫn chỉ nhấc được 240 g. / Estimated safety factors: upper arm at 30 N 3.0, forearm at 73.5 N 2.1, shoulder stop 3.1, 2 kg on one side of the hook 34. The arm itself still lifts only 240 g.

## Chưa có / missing

- Não chưa điều khiển bốn đầu thay: chưa có lệnh nắm bàn tay, bật khoan, bật hút. / The brain does not drive the four tools yet.
- Khoan chỉ hợp vật mềm, mỏng và phải kẹp chặt vật xuống bàn. Mất điện là giác hút rơi đồ. / The drill suits only soft, thin, clamped work; the suction cup drops its load when power is lost.
- Kích thước servo, động cơ 545, tay giác hút phải đo trên món thật rồi sửa trong tệp trước khi in. / Measure the real servo, motor and suction holder before printing.
