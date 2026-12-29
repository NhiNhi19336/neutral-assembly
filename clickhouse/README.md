# @_x trong câu SQL / @_x inside SQL

<div align="justify">

ClickHouse nạp tệp `.wasm` ghép từ @_x rồi gọi như một hàm SQL. Tính năng này của ClickHouse còn **thử nghiệm**, phải bật trong cấu hình (`cau-hinh.xml`).
ClickHouse loads a `.wasm` file built from @_x and calls it as an SQL function. This ClickHouse feature is **experimental** and has to be switched on (`cau-hinh.xml`).

```
node clickhouse/chay.js [hạt giống / seed]      # cần Docker / needs Docker
```

```sql
INSERT INTO system.webassembly_modules (name, code) SELECT 'luhn', base64Decode('…');   -- base64 của luhn.wasm / of luhn.wasm
CREATE FUNCTION luhn_khoi LANGUAGE WASM ABI BUFFERED_V1 FROM 'luhn' ARGUMENTS (UInt64) RETURNS UInt8 SETTINGS serialization_format = 'RowBinary';
SELECT luhn_khoi(79927398713), luhn_khoi(79927398710);   -- 1  0
```

- **Chạy gì / What runs:** `luhn.lenh` (kiểm số thẻ, IMEI; ClickHouse 26.12 không có sẵn hàm này / not built into ClickHouse 26.12), hai hàm của `lib/math.lenh`, hai hàm của `vi-du/so-thuc.lenh`; đủ bốn kiểu số i32, i64, f32, f64.
- **So gì / What is compared:** 2 triệu dòng ngẫu nhiên, từng byte, với Node; riêng Luhn so với một bản JavaScript viết riêng. Cài một lỗi thì phải báo lệch; chia cho 0 thì câu lệnh phải báo lỗi.
  2 million random rows, byte for byte, against Node (Luhn against a separate JavaScript version). A planted fault must be caught; division by zero must fail the query.

**Gọi từng dòng thì chậm / Per-row calls are slow.** Luhn trên 3 triệu số, một luồng, máy đám mây x86-64 / Luhn on 3 million numbers, one thread, x86-64 cloud machine:

| Cách / Way | Giây / Seconds |
|---|---|
| `luhn`, gọi từng dòng / one call per row (`ROW_DIRECT`) | ≈ 5 |
| Viết bằng SQL thuần / plain SQL | 0,86–1,28 |
| `luhn_khoi`, gọi cả khối / one call per block (`BUFFERED_V1`) | 0,31–0,38 |

ClickHouse giới hạn số lệnh mỗi lần gọi (`webassembly_udf_max_fuel`): khối 1 triệu dòng thì bị dừng, cỡ khối mặc định thì không sao.
ClickHouse limits the instructions per call (`webassembly_udf_max_fuel`): a 1-million-row block is stopped, the default block size is fine.

Chưa thử / Not tried: chuỗi, nhiều máy, ARM64 / strings, clusters, ARM64. Ảnh ClickHouse 26.12.10.4 chính thức, ghim sha256 / official ClickHouse 26.12.10.4 image, pinned by sha256.

</div>
