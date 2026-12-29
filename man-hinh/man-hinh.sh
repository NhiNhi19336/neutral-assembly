#!/bin/sh
# @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
# SPDX-License-Identifier: Apache-2.0
#
# Màn hình đen trắng: gõ tên là chạy phần mềm .wasm đã dịch trong bin/. Phần mềm chỉ thấy thư mục đang đứng, trong nha/.
# A black and white screen: type a name to run a translated .wasm program from bin/. Programs only see the current folder, inside nha/.
unset CDPATH ENV
may=$(cd "$(dirname "$0")" && pwd -P) || exit 1
nha=$may/nha
mkdir -p "$nha" && cd "$nha" || exit 1
trap ngat=1 INT

giup() {
  echo "Có / programs:"; ls "$may/bin" | tr '\n' ' ' | fold -s -w 78; echo
  echo "Của màn hình / built in:  cd  pwd  xoa  giup  thoat        Nối / joining:  |  >  >>  <"
}
chay() {
  ten=$1; shift
  case $ten in
    thoat|exit) exit 0 ;;
    giup|help) giup; return ;;
    xoa|clear) printf '\033[2J\033[H'; return ;;
    pwd) echo "/${PWD#"$nha"}" | sed 's|^//|/|'; return ;;
    cd)
      d=$(cd -P -- "${1:-$nha}" 2>/dev/null && pwd) || { echo "cd: không có thư mục / no such folder: $1" >&2; return 1; }
      case $d/ in "$nha"/*) cd "$d" ;; *) echo "cd: ngoài nhà / outside the home folder" >&2; return 1 ;; esac
      return ;;
  esac
  case $ten in ''|.*|*/*) ten= ;; esac
  if [ -z "$ten" ] || ! [ -x "$may/bin/$ten" ]; then echo "không có lệnh này, gõ giup / no such command, type giup" >&2; return 127; fi
  env -i TERM="${TERM:-dumb}" LANG=C.UTF-8 "$may/bin/$ten" "$@"
}

[ -t 1 ] && den=$(printf '\033[0;97;40m') tat=$(printf '\033[0m') || den= tat=
[ -z "$den" ] || printf '%s\033[2J\033[H' "$den"
echo "@_x  gõ giup để xem lệnh, thoat để ra / giup for help, thoat to leave"
while :; do
  [ "$PWD" = "$nha" ] && o= || o=${PWD#"$nha"/}
  printf '%s%s> ' "$den" "$o"
  dong=; ngat=; IFS= read -r dong; ma=$?
  [ -z "$ngat" ] || { echo; continue; }                           # Ctrl-C
  [ $ma = 0 ] || [ -n "$dong" ] || { echo; break; }               # hết đầu vào, Ctrl-D / end of input
  lenh=$(printf '%s\n' "$dong" | "$may/tach") && eval "$lenh"
  [ $ma = 0 ] || break
done
printf '%s' "$tat"
