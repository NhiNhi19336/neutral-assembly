# @_x trong hộp Docker trống / @_x in an empty Docker image

<div align="justify">

Chương trình @_x dịch thẳng ra một tệp Linux tĩnh ([docs/X64.md](../docs/X64.md)), nên ảnh chỉ cần đúng tệp đó: không hệ điều hành, không thư viện, không máy WebAssembly.
An @_x program becomes one static Linux file, so the image holds only that file: no OS, no libraries, no WebAssembly runtime.

```
node --no-warnings docker/chay.js      # cần Docker, clang, lld, máy x86-64 / needs Docker, clang, lld, an x86-64 machine
```

Tự đóng một chương trình / Build one yourself:

```
mkdir -p /tmp/hop && node lenh.js x64 vi-du/xin-chao-wasi.lenh -o /tmp/xin-chao.s --exe /tmp/hop/app
docker build -t xin-chao -f docker/Dockerfile /tmp/hop
docker run --rm --network none --read-only --cap-drop ALL xin-chao
```

| `xin-chao-wasi` | Byte |
|---|---|
| Tệp Linux / Linux file | 8 976 |
| Ảnh lúc tải (nén) / image as downloaded (compressed) | 5 629 |
| Ảnh trên đĩa, theo Docker 29 / image on disk, as Docker 29 counts it | 22 013 |

`chay.js` so stdout, stderr, mã thoát của hộp với Node, trên `xin-chao-wasi` và `doi-so-wasi` (đối số có dấu tiếng Việt, có đối số rỗng). Hộp chạy không mạng, chỉ đọc, bỏ hết quyền, không phải root.
`chay.js` compares the container's stdout, stderr and exit code with Node. Containers run with no network, read-only, no capabilities, not as root.

Không dùng cách chạy `.wasm` thẳng trong Docker Desktop vì Docker ghi là sẽ bỏ. / Docker Desktop's own `.wasm` support is not used: Docker lists it as deprecated.
Chưa thử / Not tried: ARM64, Kubernetes, thư mục gắn vào / mounted folders.

</div>
