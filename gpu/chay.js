// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Chạy WGSL do dich.js sinh trên một GPUDevice. Dùng chung cho trang thử và bài thử. / runs the WGSL from dich.js on a
// GPUDevice; shared by the page and the tests.
//   const g = await moGpu(device, wgsl, soTu)      soTu = số từ 4 byte của bộ nhớ / memory size in 4-byte words
//   await g.chay(n, [p1, p2..], vao, tuRa, dai)    vao: Uint32Array chép vào đầu bộ nhớ / input copied to the start of memory
//     -> { ra: Uint32Array, loi, tong, tinh }      tong = ms gồm chép lên, tính, chép về / includes both copies; tinh = chỉ tính / compute only
//   so(ra, dung, f32) -> { khac, xa, dat }         khac = số ô khác bit, xa = lệch xa nhất (ULP) / cells that differ, largest distance
async function moGpu(device, wgsl, soTu) {
  const NHOM = 64, U = { STORAGE: 128, UNIFORM: 64, COPY_DST: 8, COPY_SRC: 4, MAP_READ: 1 };
  device.pushErrorScope("validation");
  const module = device.createShaderModule({ code: wgsl });
  const sai = (await module.getCompilationInfo()).messages.filter(m => m.type === "error").map(m => `${m.lineNum}: ${m.message}`);
  const pipeline = sai.length ? null : await device.createComputePipelineAsync({ layout: "auto", compute: { module, entryPoint: "main" } }).catch(e => { sai.push(e.message); });
  const scope = await device.popErrorScope();
  if (sai.length || scope) throw new Error("WGSL bị từ chối / rejected: " + (sai.join("; ") || scope.message));
  const nho = device.createBuffer({ size: soTu * 4, usage: U.STORAGE | U.COPY_DST | U.COPY_SRC });
  const co = device.createBuffer({ size: 4, usage: U.STORAGE | U.COPY_DST | U.COPY_SRC });
  const so = device.createBuffer({ size: 64, usage: U.UNIFORM | U.COPY_DST });
  const bind = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [nho, co, so].map((buffer, binding) => ({ binding, resource: { buffer } })) });
  const xong = () => device.queue.onSubmittedWorkDone();

  async function chay(n, p, vao, tuRa, dai) {
    device.pushErrorScope("validation"); device.pushErrorScope("out-of-memory");
    const nhom = Math.ceil(n / NHOM), x = Math.min(nhom, device.limits.maxComputeWorkgroupsPerDimension), y = x && Math.ceil(nhom / x);
    const ve = device.createBuffer({ size: dai * 4 + 4, usage: U.COPY_DST | U.MAP_READ });
    const tinhGpu = enc => { const q = enc.beginComputePass(); q.setPipeline(pipeline); q.setBindGroup(0, bind); q.dispatchWorkgroups(x, y); q.end(); };
    // xóa kết quả lần trước, không tính giờ: chạy hụt thì phải lộ ra / clear old results untimed, so a run that did nothing is noticed
    const xoa = device.createCommandEncoder(); xoa.clearBuffer(nho); xoa.clearBuffer(co); device.queue.submit([xoa.finish()]);
    device.queue.writeBuffer(so, 0, Int32Array.of(n, ...p)); await xong();

    const t0 = performance.now();
    device.queue.writeBuffer(nho, 0, vao);
    const enc = device.createCommandEncoder();
    tinhGpu(enc); enc.copyBufferToBuffer(nho, tuRa * 4, ve, 0, dai * 4); enc.copyBufferToBuffer(co, 0, ve, dai * 4, 4);
    device.queue.submit([enc.finish()]);
    const loiNho = await device.popErrorScope(), loiSai = await device.popErrorScope();
    if (loiNho || loiSai) throw new Error((loiNho || loiSai).message);
    await ve.mapAsync(1);
    const ra = new Uint32Array(ve.getMappedRange().slice(0)), t1 = performance.now();
    ve.destroy();

    const lai = device.createCommandEncoder(); tinhGpu(lai);
    const t2 = performance.now(); device.queue.submit([lai.finish()]); await xong();
    return { ra: ra.subarray(0, dai), loi: ra[dai], tong: t1 - t0, tinh: performance.now() - t2 };
  }
  return { chay, dong: () => [nho, co, so].forEach(d => d.destroy()) };
}

// Khoảng cách tính bằng ULP: đổi bit f32 ra số nguyên cùng thứ tự; +0 và -0 là một / distance in ULPs, +0 equals -0
const thuTu = b => b >>> 31 ? -(b & 0x7fffffff) : b;
function so(ra, dung, f32) {
  let khac = 0, xa = 0;
  for (let i = 0; i < dung.length; i++) if (ra[i] !== dung[i]) { khac++; xa = Math.max(xa, f32 ? Math.abs(thuTu(ra[i]) - thuTu(dung[i])) : Infinity); }
  return { khac, xa, dat: xa <= 1 && ra.length === dung.length };
}
if (typeof module !== "undefined") module.exports = { moGpu, so };
