# tay-robot/that: nối não @_x với tay thật cỡ nửa / connecting the @_x brain to a real half-size arm

**Chưa ai ráp, chưa chạy trên servo thật.** Phần ở đây mới qua servo giả lập và biên dịch thử mã ESP32 bằng chân giả. Không có chứng nhận an toàn. Người rành điện và cơ khí nên xem lại trước khi cấp điện.
**Nobody has built it, and it has not run on real servos.** It has only passed simulated servos and a host compile of the ESP32 code with fake pins. No safety certification. Have someone qualified review it before power-up.

| Tệp / file | Việc / purpose |
|---|---|
| `noi-tay.js` | 50 lần mỗi giây: đọc servo và lực, hỏi não, gửi vị trí mới / 50 times a second: read servos and force, ask the brain, send new positions |
| `cam-bien.ino` | ESP32-S3 đọc cảm biến lực, nút dừng khẩn và cửa rào / reads the force sensor, the emergency stop and the guard door |
| `noi-tay.test.js` | bài thử / tests: `node --test tay-robot/that/noi-tay.test.js` |

## Linh kiện / parts

| Món / item | Số / qty |
|---|---|
| Servo ST3215 hay STS3215, bản 12 V, kèm mâm 25 răng / with 25T horn | 5 |
| Bus Servo Adapter (A), để ở chế độ USB / in USB mode | 1 |
| ESP32-S3 | 1 |
| Cảm biến lực thanh 500 g, 47 × 12 × 6 mm / 500 g bar load cell | 1 |
| HX711, chạy được 80 lần/giây / able to run at 80 samples per second | 1 |
| Nguồn 12 V 10 A, không quá 12,6 V / supply, at most 12.6 V | 1 |
| Cầu chì 10 A / fuse; rơ le 12 V hai cặp tiếp điểm từ 10 A / two-pole relay; diode 1N4007 | 1, 1, 1 |
| Nút dừng khẩn tự giữ, 2 tiếp điểm thường đóng / latching stop with 2 NC contacts; nút nhấn thường mở / NO start button | 1, 1 |
| Rào trong suốt cao hơn tay, công tắc cửa 2 tiếp điểm bật cưỡng bức / clear guard taller than the arm, two-contact forced-opening door switch | 1 bộ / set |
| Vòng bi 6806-2RS; bạc trượt LM6UU / bearings; linear bushings | 4, 8 |
| Trục thép 6 mm: dài 200 mm và 130 mm / steel rods | 2, 2 |
| Khung in PETG khoảng 1,2 kg / printed PETG frame | 19 loại, 28 miếng / 19 kinds, 28 pieces |

## Dây / wiring

| Từ / from | Tới / to |
|---|---|
| Nguồn 12 V + | cầu chì, tiếp điểm 1 của rơ le, cực + của Bus Servo Adapter / fuse, relay contact 1, adapter + |
| Nguồn 12 V − | cực − của adapter, một đầu cuộn rơ le / adapter −, relay coil |
| Sau cầu chì / after the fuse | tiếp điểm A của nút khẩn, tiếp điểm A của công tắc cửa, rồi nút khởi động song song tiếp điểm 2 của rơ le, rồi đầu còn lại của cuộn / stop contact A, door contact A, then the start button in parallel with relay contact 2, then the coil |
| Diode 1N4007 | song song cuộn rơ le, vạch về phía + / across the coil, stripe to + |
| Adapter | servo 1 → 2 → 3 → 4 → 5, dây 3 sợi nối tiếp; đường nguồn từ 0,5 mm² / daisy chain; power wires at least 0.5 mm² |
| Adapter USB, ESP32 USB | máy tính hay Raspberry Pi / computer or Raspberry Pi |
| ESP32 GPIO 6, GND | tiếp điểm B của nút khẩn / stop contact B |
| ESP32 GPIO 7, GND | tiếp điểm B của công tắc cửa, đóng cửa thì kín mạch / door contact B, closed when the door is shut |
| ESP32 3V3, GND, GPIO 4, GPIO 5 | HX711 VCC, GND, DT, SCK |
| HX711 E+, E−, A+, A− | cảm biến lực: đỏ, đen, lục, trắng / red, black, green, white |
| HX711 chân RATE | lên VCC để đọc 80 lần/giây; để 10 lần/giây thì tay báo "cảm biến lực im lặng" và dừng / to VCC for 80 SPS; at 10 SPS the arm stops |

Chiều dài cắt, tính theo bản vẽ rồi cộng phần chùng, chưa đo trên tay thật / cut lengths, from the drawing plus slack, not measured on a real arm:

| Đoạn / run | cm |
|---|---|
| adapter → servo 1; servo 1 → 2 (vòng chùng cho ±165°) | 45; 75 |
| servo 2 → 3 (±125°); 3 → 4 (đi lên xuống 12 cm); 4 → 5 (cổ tay ±360°) | 40; 35; 45 |
| HX711 (dán trên kẹp) → ESP32 (dán trên cánh dưới); nút khẩn, cửa → ESP32 | 90; 150 mỗi dây / each |

Nhấn nút khẩn hay mở cửa rào là mất 12 V bằng dây, không qua phần mềm; nhả nút ra tay vẫn không tự chạy, phải nhấn khởi động và chạy lại lệnh. Mất điện thì trục nâng có thể tụt, đừng để tay dưới bàn kẹp.
The stop button and the guard door cut the 12 V by wire, not by software; releasing it does not restart the arm. Without power the lift may sink, so keep hands out from under it.

## An toàn cho người / keeping people safe

Người trước, máy sau. Mỗi lớp dưới đây được làm để lớp kia hỏng thì nó còn đỡ, nhưng không lớp nào đảm bảo hết nguy hiểm. / People first. Each layer is meant to back up the others; none of them guarantees safety.

1. Rào và công tắc cửa: mở cửa là mất điện động cơ bằng dây. / The guard door cuts motor power by wire.
2. Phần mềm: cửa mở, đứt dây cửa hay thiếu tín hiệu đều là dừng. Dừng rồi phải có người chạy lại. / An open door, a broken wire or a missing signal all stop the arm; a person must restart it.
3. Khi dừng, bốn khớp giữ ngay chỗ đang đứng chứ không đẩy tiếp tới đích; kẹp vẫn giữ đồ. / On a stop the joints hold where they are instead of pushing on; the gripper keeps its hold.
4. Lực bị giới hạn: servo vai, khuỷu 60%, tức khoảng 6 N ở đầu tay duỗi hết (tính, chưa đo). Gần trục thì lực lớn hơn nhiều, vẫn kẹp đau. / Torque is capped: about 6 N at full reach (calculated). Near the joints it is far higher and can pinch.
5. Chặn cứng bằng bu lông thép ở 168° (vai) và 128° (khuỷu), sau giới hạn phần mềm 165° và 125°. / Steel pins stop the joints just past the software limits.

Chưa có mắt nhìn người. Không có rào thì đừng chạy. / It cannot see people. Do not run it without the guard.

## Cân chỉnh / calibration

1. Cắm từng servo một, đặt số: `node noi-tay.js dat /dev/ttyUSB0 1 <1..5>`. 1 vai, 2 khuỷu, 3 nâng, 4 cổ tay, 5 kẹp. Bước này cũng ghi giới hạn lực (60, 60, 20, 40, 10%).
   One servo at a time, set its id. 1 shoulder, 2 elbow, 3 lift, 4 wrist, 5 gripper. It also stores the torque limits.
2. `node noi-tay.js tha /dev/ttyUSB0` để thả lỏng, `xem` để đọc số `b`. Bẻ tay tới từng mốc và ghi số đọc được vào `tam`: vai chỉ thẳng hướng x, khuỷu thẳng, đầu ngón chạm bàn, hai ngàm nằm dọc cánh tay, hai má khép vừa chạm.
   Release the torque, read `b`, move each axis to its mark and note the reading as `tam`: shoulder along x, elbow straight, fingertips on the table, jaws in line with the arm, jaws just closed.
3. `dau` là 1 nếu số tăng khi: vai, khuỷu, cổ tay quay ngược kim đồng hồ nhìn từ trên; trục nâng đi lên; hai má mở ra. Ngược lại là -1.
   `dau` is 1 if the reading grows when the joint turns counter-clockwise seen from above, the lift rises, the jaws open; otherwise -1.
4. `khong` là số `tho` khi không kẹp gì. Để ngón có cảm biến nằm ngang, treo 100 g vào đầu ngón: `he = 0.981 / (tho - khong)`.
   `khong` is the raw reading with nothing held; with the sensing finger horizontal, hang 100 g from its tip.

Ghi vào `can-chinh.json` cạnh `noi-tay.js` (số dưới chỉ là ví dụ) / save as `can-chinh.json` (example numbers only):

```json
{ "truc": [{ "tam": 2048, "dau": 1 }, { "tam": 2048, "dau": 1 }, { "tam": 4011, "dau": -1 }, { "tam": 2048, "dau": -1 }, { "tam": 1233, "dau": 1 }],
  "luc": { "khong": 84000, "he": 0.00002 } }
```

Cổ tay mất nhớ số vòng khi tắt điện: trước khi bật, xoay nó về đúng mốc. / The wrist forgets its turns at power-off: turn it back to its mark first.

## Chạy / run

`viec.json`, mét, radian, kg / metres, radians, kg:

```json
[{ "loai": "doi", "tu": [0.2, 0.05, 0], "den": [0.05, 0.2, 0], "nang": 0.05 }]
```

`node tay-robot/that/noi-tay.js chay /dev/ttyUSB0 /dev/ttyACM0 viec.json`. Lần đầu tháo hai ngón ra, tay luôn để ở nút khẩn. / For the first run take the fingers off and keep a hand on the stop.

Tầm với 12,9 tới 27,5 cm, má mở 6 cm, vật tối đa 240 g. Mỗi việc trong bản giả lập mất chừng 25 giây. / Reach 12.9 to 27.5 cm, jaws open to 6 cm, objects up to 240 g, about 25 s per job in simulation.

## Đã thử và chưa thử / tested and not

- Servo giả lập trễ 50 ms, rơ 0,25°, cảm biến trễ tới 3 nhịp: 120/120 món tới nơi, lệch tối đa 2,2 mm, không vỡ, không rơi. / Simulated 50 ms lag, 0.25° backlash, readings up to 3 ticks late: 120 of 120 delivered, at most 2.2 mm off.
- Trễ 150 ms, rơ 1°: chỉ 19/60 món tới nơi, 41 lần gắp hụt đều được báo. Rơ là thứ phải đo đầu tiên trên tay thật. / With 150 ms lag and 1° backlash only 19 of 60 arrive; the other 41 misses are all reported. Measure backlash first on a real arm.
- Đứt liên lạc, lỗi servo, nóng, sai áp, cảm biến im, kẹt, rơi đồ, nút khẩn, cửa mở, thiếu tín hiệu cửa: tay đứng yên, thôi đẩy và nói lý do. Mất liên lạc servo thì không gửi được lệnh mới, servo giữ đích cũ. / Each fault stops the arm, ends the push and names the reason. If the servo link itself is lost, the servos keep their last target.
- Chưa có cảm biến trượt: lực giữ tính từ khối lượng khai trong `nang` với hệ số ma sát 0,5. Khai thiếu là có thể tuột. / No slip sensor: the grip force comes from the declared mass and friction 0.5; declare too little and it may slip.
- Chưa thử: servo và cổng USB thật, độ nhô mâm servo (khung giả định 2 mm), rung, né vật cản. Không né người hay vật. / Not tested: real servos and ports, horn height (2 mm assumed), vibration. It avoids neither people nor obstacles.
