// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// hien-thi/vo.js: vỏ cố định cho đường 1. Mọi logic vẽ nằm trong .wasm; vỏ chỉ chép khung lên canvas và chuyển phím, chuột.
// Fixed shell for path 1. All drawing logic lives in the .wasm; the shell only copies the frame to a canvas and forwards input.
// Quy ước xuất / export contract: memory, hx_w(), hx_h(), hx_fb() (địa chỉ RGBA w*h*4), tùy chọn / optional:
// hx_frame(t ms), hx_key(keyCode, 1|0), hx_ptr(x, y, nút / buttons). Không nhập gì / no imports. Xem README.md.
function hx(bytes, cv) {
  const e = new WebAssembly.Instance(new WebAssembly.Module(bytes), {}).exports;
  const w = e.hx_w(), h = e.hx_h(), g = cv.getContext("2d");
  cv.width = w; cv.height = h;
  if (e.hx_key) for (const t of ["keydown", "keyup"]) addEventListener(t, v => e.hx_key(v.keyCode, t == "keydown" ? 1 : 0));
  if (e.hx_ptr) for (const t of ["pointerdown", "pointermove", "pointerup"]) cv.addEventListener(t, v => {
    const r = cv.getBoundingClientRect();
    e.hx_ptr(Math.floor((v.clientX - r.left) * w / r.width), Math.floor((v.clientY - r.top) * h / r.height), v.buttons);
  });
  const draw = t => {
    if (e.hx_frame) e.hx_frame(t | 0);
    g.putImageData(new ImageData(new Uint8ClampedArray(e.memory.buffer, e.hx_fb(), w * h * 4), w, h), 0, 0);
    requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);
  return e;
}
if (typeof module != "undefined") module.exports = { hx };
