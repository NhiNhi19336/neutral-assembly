// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Gọi hàm @_x từ câu SQL của ClickHouse, so từng byte với Node trên cùng số liệu. Thoát 1 nếu lệch.
// Call @_x functions from ClickHouse SQL and compare every byte with Node on the same data. Exits 1 on any difference.
//   node clickhouse/chay.js [hạt giống / seed]      cần Docker / needs Docker
"use strict";
const fs = require("fs"), os = require("os"), path = require("path"), cp = require("child_process");
const { assemble } = require("../src/ghep.js");

const IMAGE = "clickhouse/clickhouse-server@sha256:7aabfe537234c07264a0c02533ec5aa44c635bfcdb737e4437e7d544682ac08f";   // 26.12.10.4-alpine
const wasm = (f, a = /^@0:1 -/gm, b = "@0:1 ") => Buffer.from(assemble(fs.readFileSync(path.join(__dirname, "..", f), "utf8").replace(a, b)).bytes);
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "atx-clickhouse-"));
process.on("exit", () => fs.rmSync(TMP, { recursive: true, force: true }));
fs.chmodSync(TMP, 0o755);
const MOD = { luhn: wasm("clickhouse/luhn.lenh"), math: wasm("lib/math.lenh"), so_thuc: wasm("vi-du/so-thuc.lenh") };

let s = BigInt(process.argv[2] || 2912) || 1n;
const M = (1n << 64n) - 1n;
const rnd = () => (s ^= s << 13n & M, s ^= s >> 7n, s ^= s << 17n & M);      // xorshift64
const TYPE = {                                                               // [mảng, cách sinh / generator]
  UInt8: [Uint8Array],
  UInt32: [Uint32Array],
  UInt64: [BigUint64Array, () => rnd() >> (rnd() & 63n)],
  Int64: [BigInt64Array, () => BigInt.asIntN(64, rnd()) >> (rnd() & 63n) || 1n],
  Float32: [Float32Array, () => Number(rnd() >> 40n) / 4096 - 2048],
  Float64: [Float64Array, () => Number(rnd() >> 11n) / 2 ** 33 - 2 ** 19],
};
const luhnJs = n => +([...String(n)].reverse().reduce((t, c, i) => t + (i % 2 ? c * 2 - (c > 4) * 9 : +c), 0) % 10 === 0);   // viết riêng để so / written separately, to compare
const FN = [                                                                 // mô-đun, hàm, đối số, kết quả, số dòng, bản so / module, function, arguments, result, rows, reference
  ["luhn", "luhn", ["UInt64"], "UInt32", 200000, luhnJs],
  ["luhn", "luhn_khoi", ["UInt64"], "UInt8", 1000000, luhnJs],
  ["math", "u64_gcd", ["UInt64", "UInt64"], "UInt64", 200000],
  ["math", "i64_div_floor", ["Int64", "Int64"], "Int64", 200000],
  ["so_thuc", "canh_huyen", ["Float64", "Float64"], "Float64", 200000],
  ["so_thuc", "nhan_doi", ["Float32"], "Float32", 200000],
];

function sql([mod, fn, args, ret], select, code = MOD[mod]) {
  const q = `INSERT INTO system.webassembly_modules (name, code) SELECT '${mod}', base64Decode('${code.toString("base64")}');
    CREATE FUNCTION ${fn} LANGUAGE WASM ABI ${fn === "luhn_khoi" ? "BUFFERED_V1" : "ROW_DIRECT"} FROM '${mod}' ARGUMENTS (${args}) RETURNS ${ret}${fn === "luhn_khoi" ? " SETTINGS serialization_format = 'RowBinary'" : ""}; ${select}`;
  return cp.spawnSync("docker", ["run", "--rm", "--network", "none", "-v", `${__dirname}/cau-hinh.xml:/c.xml:ro`, "-v", `${TMP}:/d:ro`, "--entrypoint", "clickhouse", IMAGE,
    "local", "--config-file", "/c.xml", "--max_threads", "1", "--output-format", "RowBinary", "-q", q], { stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28 });
}

let bad = 0;
const check = (ok, text) => { bad += !ok; console.log(`${ok ? "✓" : "✗"} ${text}`); };
for (const f of FN) {
  const [mod, fn, args, ret, rows, call = new WebAssembly.Instance(new WebAssembly.Module(MOD[mod])).exports[fn]] = f;
  const cols = args.map(t => TYPE[t][0].from({ length: rows }, TYPE[t][1])), want = new TYPE[ret][0](rows);
  const wide = cols.reduce((n, c) => n + c.BYTES_PER_ELEMENT, 0), input = Buffer.alloc(rows * wide);
  let at = 0;
  for (const c of cols) { const b = new Uint8Array(c.buffer), w = c.BYTES_PER_ELEMENT; for (let i = 0; i < rows; i++) input.set(b.subarray(i * w, i * w + w), i * wide + at); at += w; }
  for (let i = 0; i < rows; i++) want[i] = call(...cols.map(c => c[i]));
  fs.writeFileSync(path.join(TMP, "so"), input);
  const select = `SELECT ${fn}(${args.map((_, i) => "a" + i)}) FROM file('/d/so', RowBinary, '${args.map((t, i) => `a${i} ${t}`)}')`;
  const node = Buffer.from(want.buffer), r = sql(f, select);
  check(node.equals(r.stdout), `${fn}(${args}): ${rows} dòng / rows, ${MOD[mod].length} byte .wasm ${r.stderr.toString().slice(0, 300)}`);
  if (mod !== "luhn") continue;
  const x = sql(f, select, wasm("clickhouse/luhn.lenh", "@107 @33 3", "@106 @33 3"));   // đổi trừ thành cộng / turn a subtraction into an addition
  check(x.status === 0 && x.stdout.length === node.length && !node.equals(x.stdout), "cài một lỗi thì bài so báo lệch / a planted fault is caught");
}
const trap = sql(FN[3], "SELECT i64_div_floor(1::Int64, 0::Int64)");
check(trap.status !== 0 && /divide by zero/.test(trap.stderr), "chia 0: ClickHouse báo lỗi câu lệnh, không ra số bừa / division by zero fails the query");
process.exit(bad ? 1 : 0);
