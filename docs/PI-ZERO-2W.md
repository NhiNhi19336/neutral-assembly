# Chạy @_x trên Raspberry Pi Zero 2 W

Pi Zero 2 W có chip ARM64 (Cortex-A53), nên chạy thẳng tệp ELF mà @_x dịch ra, không cần FPGA. Hướng dẫn cho người mới, máy Windows 10 trở lên, không cần màn hình rời.
Step-by-step guide: run @_x natively on a Raspberry Pi Zero 2 W, set up from a Windows computer without a monitor.

**Chưa ai chạy trên Pi thật.** Cái gì đã thử, cái gì chưa: xem mục cuối.

## Mua gì

- **Raspberry Pi Zero 2 W** (đúng số 2; Zero W đời đầu là 32 bit, không chạy được).
- **Thẻ microSD** 16 GB trở lên, kèm đầu đọc thẻ cho máy tính.
- **Nguồn micro USB** 5 V, 2,5 A.

## Ghi thẻ, làm một lần

1. Tải Raspberry Pi Imager ở <https://www.raspberrypi.com/software/>, cài và mở.
2. **Device**: Raspberry Pi Zero 2 W.
3. **OS**: Raspberry Pi OS (other), rồi **Raspberry Pi OS Lite (64-bit)**. Phải là 64-bit.
4. **Storage**: chọn đúng thẻ microSD. Thẻ sẽ bị xóa sạch.
5. **Customisation**: tên máy `atx`, tên người dùng `pi` và mật khẩu tự đặt, Wi-Fi nhà (băng tần **2,4 GHz**, Pi này không bắt 5 GHz), bật **SSH** bằng mật khẩu.
6. **Write**, chờ ghi và kiểm xong rồi rút thẻ.

## Vào Pi

1. Gắn thẻ vào Pi, cắm nguồn vào cổng micro USB ghi **PWR IN** (không phải cổng ghi USB). Lần đầu chờ vài phút.
2. Trên Windows mở PowerShell, gõ rồi nhập mật khẩu đã đặt:

```
ssh pi@atx.local
```

Không tìm thấy `atx.local` thì xem địa chỉ IP của Pi trong trang quản lý Wi-Fi, rồi gõ `ssh pi@` kèm địa chỉ đó.

## Chạy @_x

Gõ từng dòng trong cửa sổ SSH:

```
sudo apt update
sudo apt install -y git nodejs clang lld
git clone --depth 1 https://github.com/NhiNhi19336/neutral-assembly
cd neutral-assembly
node lenh.js arm64 vi-du/xin-chao-wasi.lenh -o xin-chao.s --elf xin-chao
./xin-chao
node tools/thu-chip-that.js --nhanh
```

`./xin-chao` in `Xin chào, @_x!` là chip vừa chạy mã @_x dịch ra. Dòng cuối chạy 7 bài nhanh so với Node, ghi `bao-cao-chip-arm64.txt`.

**Đừng bỏ `--nhanh`.** Trọn bộ thử cần hơn 400 MB RAM riêng cho Node, mà Pi này chỉ có 512 MB nên dễ bị treo. Muốn chạy trọn thì dùng Pi 4 hay Pi 5. Bản nhanh mỗi bước dưới 70 MB.

Tắt máy trước khi rút nguồn: `sudo poweroff`, chờ đèn tắt hẳn.

## Đã thử và chưa thử

- **Đã thử:** trọn `tests/arm64.test.js` 45/45 qua trên qemu; `xin-chao` chạy đúng trên qemu đặt mô hình Cortex-A53, đúng loại lõi của Pi này. Máy chủ ARM64 của GitHub chạy bộ thử mỗi lần đẩy.
- **Chưa thử:** Pi thật, các bước ghi thẻ và cài gói ở trên.
