#!/bin/sh
# @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
# SPDX-License-Identifier: Apache-2.0
# Kiểm tra các đoạn hợp ngữ trong docs/asm: chạy thật bản x86-64 (nếu máy là x86-64 Linux),
# dịch thử bản ARM64 bằng clang (nếu có). Không bắt buộc cho npm test.
set -e
cd "$(dirname "$0")/../docs/asm"
out="${TMPDIR:-/tmp}/atx-asm"; mkdir -p "$out"
if [ "$(uname -m)" = "x86_64" ] && command -v gcc >/dev/null; then
  gcc -O0 -o "$out/thu-x86" thu-x86.c x86-64.s && "$out/thu-x86"
else echo "bỏ qua x86-64 (máy không phải x86-64 hoặc thiếu gcc)"; fi
if command -v clang >/dev/null && clang --target=aarch64-linux-gnu -c arm64.s -o "$out/arm64.o" 2>/dev/null; then
  echo "ARM64: dịch được ($(wc -c < "$out/arm64.o") byte tệp .o)"
else echo "bỏ qua ARM64 (thiếu clang có đích aarch64)"; fi
