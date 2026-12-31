#!/bin/sh
# @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
# SPDX-License-Identifier: Apache-2.0
#
# Cho @_x tự sinh lại tu-ghep/atx.dat từ dat/atx.nguon và hai tệp Unicode 17.0, rồi so từng byte với bản có sẵn. Kết quả nằm trong ra/.
# Let @_x regenerate tu-ghep/atx.dat from dat/atx.nguon and two Unicode 17.0 files, then compare byte by byte. Output goes to ra/.
#   sh dat/dung.sh <thư mục có UnicodeData.txt, CompositionExclusions.txt / the folder holding both>
set -eu
u=$(cd "${1:?cần thư mục chứa hai tệp Unicode / need the folder with the two Unicode files}" && pwd)
cd "$(dirname "$0")/.."
(cd "$u" && sha256sum -c) <<'HET'
2e1efc1dcb59c575eedf5ccae60f95229f706ee6d031835247d843c11d96470c  UnicodeData.txt
2f239196ef3b5b61db5cc476e9bd80f534d15aa1b74e1be1dea5d042a344c85f  CompositionExclusions.txt
HET
mkdir -p ra
ghep() { moi/atx < "$1" > "ra/$2.wasm"; moi/x64 < "ra/$2.wasm" > "ra/$2"; chmod +x "ra/$2"; }
ghep mam/mam.lenh mam
cat dat/tao.dat tu-ghep/chung.mam dat/tao.mam | ra/mam > ra/tao.lenh
ghep ra/tao.lenh tao
cat dat/atx.nguon "$u/CompositionExclusions.txt" "$u/UnicodeData.txt" | ra/tao > ra/atx.dat
if cmp -s ra/atx.dat tu-ghep/atx.dat; then echo "trùng  tu-ghep/atx.dat"; else echo "KHÁC   tu-ghep/atx.dat"; exit 1; fi
