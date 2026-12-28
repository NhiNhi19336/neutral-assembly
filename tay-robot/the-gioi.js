// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Bàn giả lập: đồ trên bàn, lực kẹp, trượt, vỡ, rơi. Não (@_x) không thấy đồ, chỉ nhận tọa độ được giao và hai cảm biến ở kẹp.
// The simulated table: objects, grip force, slip, breakage, drops. The @_x brain sees no objects, only given coordinates and two gripper sensors.
// Mỗi món / each object: w rộng, dai dài (m), cung độ cứng (N/m), can lực đủ để không tuột (N), vo lực làm hỏng (N). Số giả định, không đo từ vật thật.
const CACH = 0.1;                                                           // hai món cách nhau ít nhất 10 cm để má kẹp không đụng / spacing so the jaws clear
function taoBan(e, dat) {
  const do_ = dat.map(d => ({ ...d, z: 0 })), viec = new Map();
  let giu = null;                                                           // món đang chạm cả hai má / the object touching both jaws
  const xa = (a, x, y) => Math.hypot(a.x - x, a.y - y);
  const lech = (a, vong) => Math.abs(a - vong * Math.round(a / vong));      // lệch, bỏ qua số vòng / difference modulo a period
  const trong = (x, y, tru) => do_.every(d => d === tru || xa(d, x, y) >= CACH) && [...viec.values()].every(v => xa(v, x, y) >= CACH);
  const duoiKep = () => do_.find(d => !d.mat && Math.abs(d.z - e.tay_z()) <= 0.002 && xa(d, e.tay_x(), e.tay_y()) < 0.003 && lech(d.g - e.tay_goc(), Math.PI) < 0.05);
  const lucKep = () => giu ? giu.cung * (giu.w - e.do_mo()) : 0;
  return {
    do: do_, viec, trong, lech, luc: lucKep,
    giu: () => giu,
    // tt: 1 nhấn, 2 dời, 3 vặn. Trả số việc; -1..-6 do não từ chối; -7 chỗ đó vướng; -8 món đó đang có việc / refused: 1..6 by the brain, 7 occupied, 8 busy
    giao(tt, d, x, y, g, gap) {
      if (tt > 1 && [...viec.values()].some(v => v.d === d)) return -8;
      if (tt < 3 && e.thu(x, y) === 0 && !trong(x, y)) return -7;
      const id = tt === 1 ? e.viec(1, x, y, 0, x, y, 0, gap) : e.viec(tt, d.x, d.y, d.g, x, y, g, gap);
      if (id > 0) viec.set(id, { id, tt, d, x: tt === 3 ? d.x : x, y: tt === 3 ? d.y : y, g, gap });
      return id;
    },
    nhip(dt) {
      e.cam_bien(lucKep(), giu && lucKep() < giu.can && e.tay_z() > giu.z ? 1 : 0);
      const z = e.tay_z(), goc = e.tay_goc(), id = e.dieu_phoi(dt), v = viec.get(Math.abs(id));
      const d = giu || duoiKep();
      giu = d && e.do_mo() < d.w ? d : null;
      if (d) {
        const luc = lucKep();
        d.maxLuc = Math.max(d.maxLuc || 0, luc);
        if (luc > d.vo) d.hong = true;
        if (giu && (luc >= d.can || d.z === 0 && e.tay_z() === 0)) { d.x = e.tay_x(); d.y = e.tay_y(); d.g += e.tay_goc() - goc; if (luc >= d.can) d.z += e.tay_z() - z; if (d.z < 1e-9) d.z = 0; }   // dưới 1 nanomet là chạm bàn / below 1 nm counts as on the table
        else if (d.z > 0 || e.tay_z() - d.z > 0.002) { if (d.z > 0) d.roi = true; giu = null; d.z = 0; }   // tuột khi đang ở trên không / slipped in mid-air
      }
      viec.delete(Math.abs(id));
      return { id, v };
    },
  };
}
if (typeof module !== "undefined") module.exports = { taoBan, CACH };
