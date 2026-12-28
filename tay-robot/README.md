# tay-robot: não của cánh tay robot ảo / brain of a simulated robot arm

Dự án phụ, tách khỏi lõi, không thêm mã nào. Tay kiểu SCARA nhìn từ trên xuống: vai ±180°, khuỷu ±145°, trục lên xuống, cổ tay ±360°, kẹp hai má theo lực. Viết bằng @_x.
A side project, separate from the core, no new opcode. A SCARA-type arm seen from above: shoulder ±180°, elbow ±145°, lift, wrist ±360° and a force-sensing two-jaw gripper, written in @_x.

**Nói thật trước / first, honestly:** đây là mô phỏng. Không động cơ, không camera, cảm biến kẹp là giả lập, độ cứng và sức chịu của đồ là số giả định, không né vật cản, không chứng nhận an toàn. Não chạy theo công thức và luật cố định, không phải AI tự học.
This is a simulation: no motors, no camera, simulated gripper sensors, assumed stiffness and strength of the objects, no obstacle avoidance, no safety certification. Fixed formulas and rules, not a learned model.

| Tệp / file | Việc / purpose |
|---|---|
| `tay.lenh` | điểm (x, y) ra góc hai khớp, giới hạn góc và tốc độ, từ chối điểm không tới được / target to joint angles, limits, refusals |
| `ban-tay.lenh` | nhấc, hạ, xoay cổ tay, siết từng chút theo lực, mở / lift, lower, turn the wrist, tighten in small steps by force, open |
| `dieu-phoi.lenh` | ghép động tác thành thao tác (nhấn, dời đồ, vặn tới trọn vòng), nhấc thử rồi siết khi trượt, việc gấp chen ngang, không bỏ quên / builds operations (press, move, twist up to a full turn), trial lift, interrupts, no starvation |
| `the-gioi.js` | bàn giả lập: đồ, lực, trượt, vỡ, rơi, dùng chung cho trang và bài thử / the simulated table: force, slip, breakage, drops; shared by page and tests |
| `khung.html`, `tao-trang.js` | sinh `tay.html` / generate `tay.html` |
| `kiem.test.js` | bài thử / tests |
| `that/` | nối não với servo thật cỡ nửa: mã, dây, cân chỉnh; chưa ai ráp / connecting to real half-size servos: code, wiring, calibration; not built yet |
| `ban-ve/` | bản vẽ khung và bốn đầu thay, chưa ai ráp; **giấy phép riêng CC BY-NC 4.0** / drawings of the frame and four tools, not built yet; **own licence, CC BY-NC 4.0** |

```
node lenh.js chay tay-robot/tay.lenh thu 0.3 0.2          # 0 = với tới / reachable
node --test tay-robot/kiem.test.js
node tay-robot/tao-trang.js > tay-robot/tay.html
```

Đã đo bằng Node 22 / measured on Node 22:

- 1 000 000 điểm ngẫu nhiên: bàn tay lệch đích tối đa 4,8e-16 m; ở đúng mép tầm với và mép giới hạn khớp 4,3e-16 m.
  1,000,000 random targets: at most 4.8e-16 m off; 4.3e-16 m exactly on the edges.
- 300 lượt thao tác ngẫu nhiên với đồ mềm, cứng, nhỏ, trơn: 10 792 việc xong đúng chỗ đúng góc (1 135 lần vặn trọn vòng), 1 660 việc không làm được đều được báo; không món nào vỡ, rơi hay bị kéo lê.
  300 random runs with soft, hard, small and slippery objects: 10,792 jobs done at the right place and angle (1,135 full turns), all 1,660 impossible ones reported; nothing broken, dropped or dragged.
- Cảm biến báo trễ tới 5 nhịp ở 50 Hz: vẫn cầm chắc trong bài thử. / Sensor readings up to 5 ticks late at 50 Hz: objects are still held in the test.
- 34/34 chỗ cố ý làm hỏng bị bài thử bắt. / 34 of 34 deliberate breaks are caught.

Giới hạn của kẹp nhẹ: mỗi nhịp má khép tối đa 0,5 mm, nên lực chạm đầu tiên tùy độ cứng của vật. Bài thử dùng vật tới 6 300 N/m và chịu được lún hơn 0,55 mm; vật cứng hay giòn hơn thì chưa kiểm.
Limits of the gentle grip: the jaws close at most 0.5 mm per tick, so the first contact force depends on stiffness. Tests cover up to 6,300 N/m and objects that survive just over 0.55 mm of squeeze; harder or more brittle ones are not checked.

Thêm thao tác = thêm một dãy động tác ở đầu `dieu-phoi.lenh`. / A new operation is one more list of moves at the top of `dieu-phoi.lenh`.

Chưa kiểm: động cơ thật, trễ và rung của tay thật, dịch ra ARM64, x86-64, RISC-V. Đường đi là thẳng trong không gian góc nên bàn tay đi cong.
Not checked: real motors, delay and vibration, the ARM64, x86-64 and RISC-V translations. Motion is straight in joint space, so the hand moves in a curve.
