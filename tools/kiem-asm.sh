#!/bin/sh
# @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
# SPDX-License-Identifier: Apache-2.0
# Kiểm tra các đoạn hợp ngữ trong docs/asm: chạy thật bản x86-64 (nếu máy là x86-64 Linux),
# dịch bản ARM64 bằng clang, chạy trong bộ giả lập và trên qemu-aarch64 (nếu có). Không bắt buộc cho npm test.
set -e
cd "$(dirname "$0")/../docs/asm"
out="${TMPDIR:-/tmp}/atx-asm"; mkdir -p "$out"
if [ "$(uname -m)" = "x86_64" ] && command -v gcc >/dev/null; then
  gcc -O0 -o "$out/thu-x86" thu-x86.c x86-64.s && "$out/thu-x86"
else echo "bỏ qua x86-64 (máy không phải x86-64 hoặc thiếu gcc)"; fi
if command -v clang >/dev/null && clang --target=aarch64-linux-gnu -c arm64.s -o "$out/arm64.o" 2>/dev/null; then
  echo "ARM64: dịch được ($(wc -c < "$out/arm64.o") byte tệp .o)"
  if command -v ld.lld >/dev/null && command -v node >/dev/null; then
    clang --target=aarch64-linux-gnu -c thu-arm64.s -o "$out/thu-arm64.o"
    ld.lld -static -e _start "$out/thu-arm64.o" "$out/arm64.o" -o "$out/thu-arm64"
    echo "ARM64 chạy trong bộ giả lập tools/gia-lap-arm64.js:"
    node ../../tools/gia-lap-arm64.js "$out/thu-arm64" < /dev/null
    for q in qemu-aarch64-static qemu-aarch64; do
      if command -v $q >/dev/null; then echo "ARM64 chạy trên $q:"; $q "$out/thu-arm64" < /dev/null; break; fi
    done
  fi
else echo "bỏ qua ARM64 (thiếu clang có đích aarch64)"; fi
