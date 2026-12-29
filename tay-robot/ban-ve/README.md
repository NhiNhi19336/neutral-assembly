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
- Mang đầu nào thì tay cũng chỉ nhấc được **240 g**. Đầu nặng nhất cộng 240 g vẫn nhẹ hơn bộ kẹp cộng 240 g, servo nâng còn dư khoảng 3 lần. / With any tool the arm lifts only **240 g**; the lift servo keeps about 3 times the force it needs.

Hệ số an toàn ước tính, từng chi tiết một, nhựa PETG / estimated safety factor, one part at a time, PETG:

| Chi tiết / part | Tải / load | Hệ số / factor |
|---|---|---|
| Cánh trên / upper arm | 30 N | 3,0 |
| Cánh dưới / forearm | 73,5 N | 2,1 |
| Ngàm kẹp / gripper jaw | 20 N | 2,5 |
| Vấu chặn vai / shoulder stop | servo đẩy vào / servo pushing on it | 3,1 |
| Đầu nối chung / shared adapter | đẩy ngang 14 N, ấn 30 N / 14 N sideways, 30 N down | 2,5 |
| Vỏ khoan, thân hút, ngàm neo / drill case, suction body, hook mount | như trên / same | 4,7; 4,5; 9,2 |
| Đốt gốc, đốt đầu ngón / finger segments | một ngón kẹt, 25 N ở đầu ngón / one jammed finger, 25 N at its tip | 2,3; 4,2 |
| Lòng bàn tay, càng ngón cái / palm, thumb bracket | một gân chịu hết 147 N / one cord takes all 147 N | 2,0; 2,2 |
| Cuộn gân / cord spool | servo số 5 giới hạn 20% / servo 5 limited to 20% | 2,2 |
| Riêng cái móc / the hook alone | 2 kg một bên / 2 kg on one side | 34 |

Bàn tay phải đặt giới hạn lực servo số 5 ở 20%; cao hơn thì các số trên không còn đúng. Con số của móc chỉ nói cái móc, không nói cánh tay. / Keep servo 5 at 20% for the hand; above that these figures no longer hold. The hook's figure is about the hook, not the arm.

## Chỉ in và ráp thật mới biết / only a real build can tell

- Lớp in dính tới đâu, nhựa ẩm, ốc cấy có tuột không, mỏi khi chạy lâu, rung. / Layer bonding, damp plastic, inserts pulling out, fatigue, vibration.
- Gân bàn tay mất bao nhiêu lực vì ma sát. Mình giả định mất khoảng 70%; sai số này đổi thẳng lực nắm. / How much cord force friction eats; about 70% is assumed and it decides the grip.
- Độ rơ thật của servo, và mâm servo nhô bao nhiêu: lấy 2,6 mm theo số của hãng do người khác chép lại, phải đo con thật. / Real servo backlash, and the horn height: 2.6 mm from the maker's figures as quoted by others; measure yours.
- Động cơ 545 và tay giác hút: kích thước phải đo trên món thật rồi sửa trong tệp trước khi in. / Measure the real motor and suction holder before printing.

## Chưa có / missing

- Não chưa điều khiển bốn đầu thay: chưa có lệnh nắm bàn tay, bật khoan, bật hút. / The brain does not drive the four tools yet.
- Khoan chỉ hợp vật mềm, mỏng và phải kẹp chặt vật xuống bàn. Mất điện là giác hút rơi đồ. / The drill suits only soft, thin, clamped work; the suction cup drops its load when power is lost.
