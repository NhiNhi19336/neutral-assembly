// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// libc++ của Ubuntu cho wasm không kèm phần ném ngoại lệ; hết bộ nhớ thì dừng luôn. Chỉ ghép vào bản .wasm.
// Ubuntu's libc++ for wasm ships without the exception runtime; running out of memory simply aborts. Linked into the .wasm only.
#include <cstdlib>
extern "C" void* __cxa_allocate_exception(std::size_t) noexcept { std::abort(); }
extern "C" void __cxa_throw(void*, void*, void (*)(void*)) { std::abort(); }
