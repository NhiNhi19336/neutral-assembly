#!/bin/sh
# @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
# SPDX-License-Identifier: Apache-2.0
#
# Dựng lại tất cả từ hai tệp mồi moi/atx, moi/x64 rồi so từng byte với tệp có sẵn. Kết quả nằm trong ra/.
# Rebuild everything from the two seeds moi/atx and moi/x64, then compare with the committed files byte by byte. Output goes to ra/.
set -eu
cd "$(dirname "$0")"
mkdir -p ra
sai=0
so() { if cmp -s "$1" "$2"; then echo "trùng  $2"; else echo "KHÁC   $2"; sai=1; fi; }
# .lenh -> .wasm -> chương trình x86-64 / native program
ghep() { moi/atx < "$1" > "ra/$2.wasm"; moi/x64 < "ra/$2.wasm" > "ra/$2"; chmod +x "ra/$2"; }
# .dat + .mam -> .lenh
sinh() { ten=$1; shift; cat "$ten.dat" tu-ghep/chung.mam "$@" | ra/mam > "ra/${ten##*/}.lenh"; so "ra/${ten##*/}.lenh" "$ten.lenh"; }

ghep mam/mam.lenh mam
sinh mam/mam mam/mam.mam
sinh tu-ghep/atx tu-ghep/atx.mam
sinh soi/soi soi/soi.mam
for chip in "x64: x64 hop-ngu x64-ma elf pe" "arm64: arm64 hop-ngu ma4 elf" "riscv64: riscv64 hop-ngu ma4 riscv64-ma elf"; do
  set --
  for t in doc kiem cau di du-lieu ${chip#*: } chinh; do set -- "$@" "tu-dich/$t.mam"; done
  sinh "tu-dich/${chip%%:*}" "$@"
done

cp ra/mam ra/mam.cu
for t in mam atx x64 soi; do ghep "ra/$t.lenh" "$t"; done
so ra/mam ra/mam.cu; so ra/atx moi/atx; so ra/x64 moi/x64
rm ra/mam.cu
[ $sai = 0 ] && echo "XONG: tất cả trùng từng byte / everything identical"
exit $sai
