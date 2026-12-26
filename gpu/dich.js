// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Dịch một hàm @_x (trong tệp .wasm do ghep.js sinh) ra WGSL để GPU chạy qua WebGPU. Bản thử nhỏ.
// Translates one @_x function (from the .wasm made by ghep.js) to WGSL, to run on a GPU through WebGPU. A small trial.
//
// Một hàm thành nhiều luồng / one function, many threads: mỗi luồng gọi hàm đúng một lần. Tham số đầu là số thứ tự luồng
// (0 .. n-1), các tham số sau như nhau ở mọi luồng. Kết quả ghi vào bộ nhớ. Người viết phải tự bảo đảm không luồng nào đọc
// hay ghi chỗ luồng khác ghi. / each thread calls the function once; the first parameter is the thread number, the others are
// shared. Results go to memory. The author must make sure no thread touches a word another thread writes.
//
// Có / supported: hàm chạy thẳng (không rẽ nhánh, không gọi hàm), i32, f32, 24 mã trong OPS. Gặp mã khác thì báo lỗi, không
// dịch đại. / straight-line functions only, i32 and f32, the 24 opcodes in OPS; anything else is refused with an error.
//
// Khác với CPU / where a GPU differs (đặc tả WGSL, mục Floating Point Evaluation và Out-of-Bounds Access):
//   - i32: cộng, trừ, nhân tràn thì quấn vòng 2^32, y hệt WebAssembly. / overflow wraps, same as WebAssembly.
//   - f32: WGSL cho làm tròn lên hoặc xuống, được gộp hay đổi thứ tự nhiều phép. Nên chỉ nhận tối đa một phép tính f32 trong
//     hàm: khi đó kết quả lệch nhiều nhất 1 ULP so với CPU. Không hứa gì với NaN, vô cực, tràn, dấu của 0, số dưới chuẩn.
//     WGSL may round either way and may fuse or reorder operations, so at most one f32 arithmetic operation is accepted: the
//     result is then within 1 ULP of the CPU. Nothing is promised for NaN, infinity, overflow, sign of zero, subnormals.
//   - Bộ nhớ: WebAssembly bẫy khi ra ngoài, GPU thì không. Mã sinh ra tự kiểm từng địa chỉ; sai thì ghi cờ và luồng dừng, bên
//     gọi phải bỏ kết quả. Địa chỉ không chia hết cho 4 cũng bị từ chối. / a GPU does not trap, so the generated code checks
//     every address, raises a flag and stops the thread; the caller must then drop the result. Unaligned is refused too.
"use strict";
const { readUleb, readSleb } = require("../src/leb.js");
const B = require("../src/bang-ma.js");
const { parse } = require("../src/arm64.js");           // chỉ dùng phần đọc mô-đun / only the module parser

const I32 = 127, F32 = 125, NHOM = 64;                  // NHOM: số luồng mỗi nhóm / threads per workgroup
const LOI = { 1: "địa chỉ ra ngoài bộ nhớ / address outside memory", 2: "địa chỉ không chia hết cho 4 / unaligned address" };
class WgslError extends Error { constructor(m) { super(m); this.name = "WgslError"; } }

// hai ngôi / binary: [kiểu, biểu thức WGSL]
const shift = op => (a, b) => `${a} ${op} (bitcast<u32>(${b}) & 31u)`;
const infix = op => (a, b) => `${a} ${op} ${b}`;
const BIN = {
  106: [I32, infix("+")], 107: [I32, infix("-")], 108: [I32, infix("*")], 113: [I32, infix("&")], 114: [I32, infix("|")], 115: [I32, infix("^")],
  116: [I32, shift("<<")], 117: [I32, shift(">>")], 118: [I32, (a, b) => `bitcast<i32>(bitcast<u32>(${a}) >> (bitcast<u32>(${b}) & 31u))`],
  146: [F32, infix("+")], 147: [F32, infix("-")], 148: [F32, infix("*")],
};
const LOAD = { 40: I32, 42: F32 }, STORE = { 54: I32, 56: F32 };
const OPS = [1, 11, 26, 32, 33, 34, 65, 67, ...Object.keys(LOAD), ...Object.keys(STORE), ...Object.keys(BIN)].map(Number).sort((a, b) => a - b);
const T = { [I32]: "i32", [F32]: "f32" };
const opName = c => (B.BY_CODE.get(c) ? `@${c} (${B.BY_CODE.get(c).ref})` : `@${c}`);

// bytes: mô-đun hợp lệ (WebAssembly.validate); name: tên xuất của hàm. Trả { wgsl, params }: params = số tham số sau số thứ tự luồng.
// bytes: a valid module; name: the exported function. Returns { wgsl, params }: params = parameters after the thread number.
function translate(bytes, name) {
  const m = parse(bytes), b = m.bytes;
  const ex = m.exports.find(e => e.kind === 0 && e.name === name);
  if (!ex) throw new WgslError(`không có hàm xuất "${name}" / no exported function "${name}"`);
  if (ex.index < m.nimp) throw new WgslError(`"${name}" là hàm nhập / is an imported function`);
  if (!m.memory) throw new WgslError("cần một bộ nhớ (@0:5) để trả kết quả / needs a memory (@0:5) to return results");
  const { params, results } = m.types[m.funcTypes[ex.index]], code = m.codes[ex.index - m.nimp];
  if (results.length) throw new WgslError("hàm không được trả giá trị, hãy ghi vào bộ nhớ / must not return a value, store it in memory");
  if (!params.length || params.some(t => t !== I32)) throw new WgslError("cần ít nhất một tham số, tất cả là i32 / needs at least one parameter, all i32");
  const types = [...params, ...code.locals];
  for (const t of types) if (!T[t]) throw new WgslError(`biến kiểu ${B.T[t]} chưa dịch được / local of type ${B.T[t]} is not supported`);

  const out = [], st = [];                              // st: ngăn xếp [tên, kiểu] / value stack
  let p = code.start, id = 0, floats = 0;
  const u = () => { const [v, q] = readUleb(b, p); p = q; return Number(v); };
  const push = (type, expr) => { const n = `t${id++}`; out.push(`let ${n}: ${T[type]} = ${expr};`); st.push(n); };
  const index = () => { u(); const off = u(), n = `k${id++}`; out.push(`let ${n} = o(${st.pop()}, ${off}u); if (${n} == HONG) { return; }`); return `nho[${n}]`; };
  while (p < code.end) {
    const c = b[p++];
    if (c === 1) continue;
    if (c === 11) break;                                // không có khối nên @11 đầu tiên là hết hàm / no blocks: the first @11 ends it
    if (c === 26) st.pop();
    else if (c === 32) { const k = u(); push(types[k], `b${k}`); }
    else if (c === 33) out.push(`b${u()} = ${st.pop()};`);
    else if (c === 34) out.push(`b${u()} = ${st[st.length - 1]};`);
    else if (c === 65) { const [v, q] = readSleb(b, p, 32); p = q; push(I32, `i32(${v})`); }
    else if (c === 67) {
      const bits = new DataView(b.buffer, b.byteOffset + p, 4).getUint32(0, true); p += 4;
      if ((bits & 0x7f800000) === 0x7f800000) throw new WgslError("hằng NaN, vô cực: WGSL không nhận / NaN and infinity constants are not allowed in WGSL");
      push(F32, `bitcast<f32>(${bits}u)`);
    }
    else if (LOAD[c]) push(LOAD[c], `bitcast<${T[LOAD[c]]}>(${index()})`);
    else if (STORE[c]) { const v = st.pop(); out.push(`${index()} = bitcast<u32>(${v});`); }
    else if (BIN[c]) {
      const [type, f] = BIN[c], y = st.pop(), x = st.pop();
      if (type === F32 && ++floats > 1) throw new WgslError(`${opName(c)}: chỉ nhận một phép tính f32 mỗi hàm, nhiều hơn thì không hứa được sai số / only one f32 operation per function, more has no error bound`);
      push(type, f(x, y));
    }
    else throw new WgslError(`${opName(c)} chưa dịch ra WGSL / is not translated to WGSL`);
  }

  const vars = types.map((t, k) => `var b${k}: ${T[t]}${k === 0 ? " = bitcast<i32>(luong)" : k < params.length ? ` = so.p${k}` : ""};`);
  const wgsl = `// sinh bởi gpu/dich.js / generated by gpu/dich.js
struct So { n: u32, ${params.slice(1).map((_, k) => `p${k + 1}: i32, `).join("")}}
@group(0) @binding(0) var<storage, read_write> nho: array<u32>;
@group(0) @binding(1) var<storage, read_write> loi: atomic<u32>;
@group(0) @binding(2) var<uniform> so: So;
const HONG = 0xffffffffu;

fn o(goc: i32, lech: u32) -> u32 {
  let g = bitcast<u32>(goc);
  let d = g + lech;
  if (d < g || (d >> 2u) >= arrayLength(&nho)) { atomicOr(&loi, 1u); return HONG; }
  if ((d & 3u) != 0u) { atomicOr(&loi, 2u); return HONG; }
  return d >> 2u;
}

@compute @workgroup_size(${NHOM})
fn main(@builtin(global_invocation_id) id: vec3u, @builtin(num_workgroups) nhom: vec3u) {
  let luong = id.x + id.y * nhom.x * ${NHOM}u;
  if (luong >= so.n) { return; }
  ${[...vars, ...out].join("\n  ")}
}
`;
  return { wgsl, params: params.length - 1 };
}

module.exports = { translate, OPS, NHOM, LOI, WgslError };
