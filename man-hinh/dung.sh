#!/bin/sh
# @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
# SPDX-License-Identifier: Apache-2.0
#
# sh man-hinh/dung.sh [x64|arm64] [tep.wasm ...]
# Dựng bộ dịch có thư mục, tải phần mềm trong kho.tsv (đúng sha256 mới dùng), dịch hết ra ra/may-<chip>/. Máy dựng: Linux x86-64.
# Build the folder-aware translator, fetch the programs in kho.tsv (sha256 checked), translate everything into ra/may-<chip>/.
set -eu
chip=${1:-x64}; [ $# = 0 ] || shift
case $chip in x64) phan="hop-ngu x64-ma elf pe" ;; arm64) phan="hop-ngu ma4 elf" ;; *) echo "x64 hay arm64 / x64 or arm64"; exit 2 ;; esac
for t; do case $t in *.wasm) [ -f "$t" ] || { echo "không có tệp / no such file: $t"; exit 2; } ;; *) echo "cần tệp .wasm / not a .wasm: $t"; exit 2 ;; esac; done
goc=$PWD; cd "$(dirname "$0")/.."
[ -x ra/mam ] && [ -x ra/atx ] && [ -x ra/x64 ] || sh dung.sh > /dev/null
m=ra/may-$chip; mkdir -p "$m/bin" "$m/nha" ra/tai

# Bộ dịch: các phần của tu-dich/, thay chinh.mam. Trần bộ nhớ của chính nó lên 3 GiB để nuốt được .wasm 10 MB.
# The translator: the parts of tu-dich/ with another chinh.mam, its own memory cap raised to 3 GiB for a 10 MB .wasm.
for t in doc kiem cau di du-lieu "$chip" $phan; do cat "tu-dich/$t.mam"; done |
  sed 's/^fn place_label(kind, x) .*/fn place_label(kind, x) { dat_nhan(kind, x); }/
       s/^  let x = u32\[p\];$/&\n  if k == F_XA { nhay_xa(p, d); return 0; }/' > ra/tm-$chip.mam
[ "$chip" = x64 ] || [ "$(grep -c 'dat_nhan\|nhay_xa' ra/tm-$chip.mam)" = 2 ] || { echo "tu-dich/arm64.mam đã đổi / has changed"; exit 1; }
cat "tu-dich/$chip.dat" tu-ghep/chung.mam ra/tm-$chip.mam "man-hinh/$chip.mam" man-hinh/chinh.mam |
  sed 's/want > 0x10000000 /want > 0xC0000000 /; s/256 MiB/3 GiB/g' | ra/mam > ra/tm-$chip.lenh
sed 's/^\(@0:5 [0-9]*\) 4096$/\1 49152/' ra/tm-$chip.lenh | ra/atx > ra/tm-$chip.wasm
ra/x64 < ra/tm-$chip.wasm > "ra/$chip-tm"; chmod +x "ra/$chip-tm"; rm ra/tm-$chip.mam ra/tm-$chip.lenh ra/tm-$chip.wasm

dich() { "ra/$chip-tm" < "$1" > "$2.tam"; chmod +x "$2.tam"; mv "$2.tam" "$2"; }
cat man-hinh/tach.dat tu-ghep/chung.mam man-hinh/tach.mam | ra/mam | ra/atx > ra/tach-$chip.wasm
dich ra/tach-$chip.wasm "$m/tach"
cp man-hinh/man-hinh.sh "$m/"

grep -v '^#' man-hinh/kho.tsv | while IFS='	' read -r ten sha url trong ten_khac; do
  f=ra/tai/${url##*/}
  [ -f "$f" ] || { echo "tải $url"; curl -fsSL -o "$f.tam" "$url"; mv "$f.tam" "$f"; }
  echo "$sha  $f" | sha256sum -c --quiet || { echo "SAI sha256, không dùng / wrong sha256, not used: $f"; exit 1; }
  case $f in *.tar.gz) tar -xzOf "$f" "$trong" > "ra/tai/$ten.wasm" ;; *) cp "$f" "ra/tai/$ten.wasm" ;; esac
  echo "dịch $ten"; dich "ra/tai/$ten.wasm" "$m/bin/$ten"
  for k in $ten_khac; do ln -sf "$ten" "$m/bin/$k"; done
done
for t; do
  case $t in /*) ;; *) t=$goc/$t ;; esac
  ten=${t##*/}; ten=${ten%.wasm}; echo "dịch $ten"; dich "$t" "$m/bin/$ten"
done
echo "xong, gõ / done, run:  sh $m/man-hinh.sh"
