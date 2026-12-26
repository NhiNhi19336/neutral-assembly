# Chạy @_x trên bo Colorlight i5

Lõi Verilog trong `verilog/` nằm thẳng trong chip FPGA, đọc byte @_x rồi chạy. Hướng dẫn cho người mới, máy Windows 10 trở lên.
Step-by-step guide: run @_x on the Verilog core in a Colorlight i5 FPGA board from a Windows computer.

**Chưa ai chạy trên bo thật.** Cái gì đã thử, cái gì chưa: xem mục cuối.

## Mua gì

Trọn bộ "Colorlight i5 V7.0" **kèm bo mở rộng** (extension board, có cổng USB-C). Chỉ mua module thì không có chỗ cắm cáp.

Nhìn đúng hai chỗ trên module:

- Góc dưới bên trái in chữ **V7.0**.
- Chip lớn ở giữa ghi **LFE5U-25F** và **6BG381C** (có bộ tản nhiệt che thì hỏi người bán).

Không mua i9: i9 V7.1, V7.2 dùng chip 45F, i9 V7.3 dùng vỏ chip khác, tệp nạp này không hợp.

Cần thêm một cáp USB-C **có truyền dữ liệu** (cáp chỉ sạc thì máy không thấy bo).

## Chuẩn bị, làm một lần

1. Có Node 18 trở lên và một bản của repo này trong máy, ví dụ `D:\neutral-assembly`.
2. Tải `ecpdap_windows_x86_64.exe` ở <https://github.com/adamgreig/ecpdap/releases>, đổi tên thành `ecpdap.exe`. Đây là chương trình nạp FPGA mã mở; bo dùng được ngay với driver có sẵn của Windows.
3. Tải bản mới nhất ở <https://libusb.info>, giải nén, lấy tệp `libusb-1.0.dll` trong `MinGW64\dll`, để cạnh `ecpdap.exe`.
4. Để tệp nạp `atx-colorlight-i5.bit` cùng thư mục đó. Tệp nạp không nằm trong repo; tự dựng trên Ubuntu 24.04:

```
sudo apt install yosys nextpnr-ecp5 fpga-trellis nodejs
node verilog/fpga/dung-bo.js colorlight-i5 ra
```

## Cắm và chạy

1. Cắm module vào khe trên bo mở rộng, rồi cắm cáp USB-C vào máy. Bo có nút **PWR**; đèn đỏ sáng là có điện.
2. Mở PowerShell trong thư mục có `ecpdap.exe`, gõ từng dòng:

```
.\ecpdap.exe probes
.\ecpdap.exe scan
.\ecpdap.exe program atx-colorlight-i5.bit
```

`scan` phải hiện chip LFE5U-25. Nạp xong, **đèn xanh trên module nháy chậm** (gần một lần mỗi giây) là lõi đã sống.

3. Xem bo nằm ở cổng nào:

```
[System.IO.Ports.SerialPort]::GetPortNames()
```

4. Vào thư mục repo, chạy thử (thay `COM5` bằng cổng của bạn):

```
node verilog/fpga/may-chu.js vi-du/fibonacci.lenh fib 30 --cong COM5 --bo colorlight-i5
```

Đúng thì in `bo / board: 832040` và `✓ khớp / match`: bo tính, Node trên máy tính lại, hai bên giống nhau.

Rút điện thì bo quên tệp nạp, lần sau chạy lại dòng `program`. Cách này không ghi gì lên bộ nhớ lâu dài của bo.

## Hỏng thì xem

| Thấy gì | Làm gì |
|---|---|
| `probes` không thấy gì | Đổi cáp (hay gặp cáp chỉ sạc), đổi cổng USB, bấm nút PWR |
| Báo thiếu `libusb-1.0.dll` | Để tệp đó cạnh `ecpdap.exe` |
| `scan` hiện chip khác LFE5U-25 | Sai bo, đừng nạp |
| Nạp xong đèn xanh không nháy | Nạp lại; vẫn không thì xem lại chữ V7.0 |
| `bo không trả lời sau 5 giây` | Sai cổng COM, hoặc chưa nạp lại sau khi rút điện |
| `UnauthorizedAccessException` | Có chương trình khác đang giữ cổng COM, đóng nó lại |
| `không vừa vỏ` | Bài lớn hơn cỡ dưới đây |

## Cỡ bài chạy được

Mã 4 096 byte, 64 hàm, bộ nhớ 64 KB, bảng 64 ô, gọi lồng 256 tầng, chỉ số nguyên (i32, i64); đối số truyền từ máy tính tối đa 32 bit. Cỡ này ghi trong `verilog/fpga/bo.js`, đổi thì dựng lại tệp nạp.

## Đã thử và chưa thử

- **Đã dựng:** yosys 0.33, nextpnr 0.6. Lõi chiếm 6 007/24 288 ô (24%), 42/56 RAM khối, nhịp tối đa ước 40,5 MHz; bo chạy 25 MHz.
- **Đã mô phỏng:** `may-chu.js` nói chuyện qua cổng nối tiếp ảo với chính lõi này (Icarus Verilog), kết quả khớp Node. Đường PowerShell chạy bằng PowerShell 7.4 trên Linux.
- **Chân** lấy từ [repo của hãng bán bo](https://github.com/wuxx/Colorlight-FPGA-Projects), khớp với [litex-boards](https://github.com/litex-hub/litex-boards).
- **Chưa thử:** bo thật, `ecpdap` trên Windows, `may-chu.js` trên Windows với cổng COM thật.
