// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Đọc stdin và đối số, iostream, map, UTF-8 / stdin and arguments, iostream, map, UTF-8
#include <iomanip>
#include <iostream>
#include <map>
#include <sstream>
#include <string>
int main(int argc, char** argv) {
  std::map<std::string, int> count;
  std::string line;
  int lines = 0;
  while (std::getline(std::cin, line)) {
    lines++;
    std::istringstream in(line);
    for (std::string w; in >> w;) count[w]++;
  }
  for (const auto& [w, n] : count) {
    int chars = 0;
    for (unsigned char c : w) chars += (c & 0xc0) != 0x80;
    std::cout << std::setw(3) << n << ' ' << std::hex << chars << std::dec << ' ' << w << '\n';
  }
  for (int i = 1; i < argc; i++) std::cout << i << '=' << argv[i] << (i + 1 < argc ? ", " : "\n");
  std::cerr << lines << " dòng / lines\n";
  return argc;
}
