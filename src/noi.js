// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Nối thư viện: gộp tệp chương trình và các tệp thư viện .lenh thành một văn bản cho ghep.js.
// Link libraries: merge a program file and library .lenh files into one text for ghep.js.
//
// Chỉ dời các dòng @0:3 (nhập hàm) lên đầu, vì ghep.js đòi nhập hàm đứng trước mọi @0:1. Không dòng nào bị sửa.
// Only @0:3 (import) lines move to the top, because ghep.js needs imports before any @0:1. No line is changed.
//
// Thứ tự / order: nhập của chương trình, nhập của thư viện, thân chương trình, thân thư viện.
// Hàm của chương trình giữ chỉ số cũ nếu thư viện không nhập gì; có nhập thì nên gọi hàm bằng tên.
// Program functions keep their indices when libraries import nothing; otherwise call functions by name.
(function (root) {
  "use strict";
  const IMPORT = /^\s*@0:3(\s|#|$)/;

  // main, libs: { name, text }. Trả về { text, where(n) }: where(dòng) = { name, line } ở tệp gốc.
  function join(main, libs) {
    const files = [main, ...libs];
    const imports = [], bodies = files.map(() => []);
    files.forEach((f, k) => {
      f.text.split(/\r?\n/).forEach((s, i) => {
        const row = { s, k, name: f.name, line: i + 1 };
        (IMPORT.test(s) ? imports : bodies[k]).push(row);
      });
    });
    const progImp = imports.filter(r => r.k === 0), libImp = imports.filter(r => r.k > 0);
    const rows = [...progImp, ...libImp, ...bodies[0], ...bodies.slice(1).flat()];
    return { text: rows.map(r => r.s).join("\n") + "\n", where: n => rows[n - 1] ? { name: rows[n - 1].name, line: rows[n - 1].line } : null };
  }

  const api = { join };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.AtxNoi = api;
})(this);
