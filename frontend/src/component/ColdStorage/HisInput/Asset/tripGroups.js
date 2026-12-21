// รายการของรถเข็นเดียวกันในหน้าประวัติห้องเย็น: ซ่อนเวอร์ชันเก่าของรายการที่ถูกสร้างต่อ + รวมรอบที่ออกพร้อมกัน
// (ใช้ใน Table.jsx — แยกไฟล์เพื่อทดสอบได้: frontend/tests/tripGroups.test.mjs)

const TIME_FIELDS = ["enterColdTime1", "enterColdTime2", "enterColdTime3", "exitColdTime1", "exitColdTime2", "exitColdTime3"];
const EXIT_FIELDS = ["exitColdTime1", "exitColdTime2", "exitColdTime3"];

const toMs = (t) => (t ? new Date(String(t).replace(" ", "T")).getTime() : NaN);

/** กี่ช่องเวลาเข้า/ออกห้องเย็น (รอบ 1–3) ที่มีค่า — ยิ่งมากยิ่งไปไกลกว่า */
const progressOf = (row) => TIME_FIELDS.filter((f) => row[f]).length;

/** เวลาออกห้องเย็นล่าสุดของรายการ (ปัดเป็นนาที) — NaN ถ้ายังไม่ออก */
const lastExitMinute = (row) => {
  const times = EXIT_FIELDS.map((f) => toMs(row[f])).filter((n) => !Number.isNaN(n));
  return times.length ? Math.floor(Math.max(...times) / 60000) : NaN;
};

/**
 * แปรสภาพ / แบ่งรายการ สร้าง mapping ใหม่ที่คัดลอกเวลาเข้าห้องเย็นรอบแรกมาเท่าเดิม ทำให้ของชิ้นเดียวขึ้นหลายแถวบนรถเข็นเดียวกัน
 * (น้ำหนักในสลีปถูกบวกซ้ำ) — ซ่อนแถวที่มีรายการเดียวกัน (วัตถุดิบ + Batch + เวลาเข้ารอบ 1 + รถเข็นเดียวกัน) ที่ "ไปไกลกว่า" อยู่แล้ว
 * แถวที่ไปไกลเท่ากันถือเป็นของจริงคนละก้อน — ไม่ซ่อน
 */
export const dropSupersededRows = (rows) => {
  const keyOf = (r) => (r.mat && r.enterColdTime1 ? [r.trolleyId, r.mat, r.batch, r.enterColdTime1].join("|") : null);
  const best = new Map();
  rows.forEach((r) => {
    const k = keyOf(r);
    if (k && progressOf(r) > (best.get(k) ?? -1)) best.set(k, progressOf(r));
  });
  return rows.filter((r) => {
    const k = keyOf(r);
    return !k || progressOf(r) >= best.get(k);
  });
};

/** รวมรอบ (trip) ของรถเข็นเดียวกันที่มีรายการออกห้องเย็นพร้อมกัน (ภายในนาทีเดียวกัน) — ส่งออกครั้งเดียวต้องได้สลีปใบเดียว */
export const mergeTripsByExit = (trips) => {
  const merged = [];
  trips.forEach((trip) => {
    const exits = new Set(trip.materials.map(lastExitMinute).filter((n) => !Number.isNaN(n)));
    const target = merged.find((m) => m.trolleyId === trip.trolleyId && m.materials.some((x) => exits.has(lastExitMinute(x))));
    if (!target) { merged.push({ ...trip, materials: [...trip.materials] }); return; }
    target.materials.push(...trip.materials);
    target.tripStart = [target.tripStart, trip.tripStart].filter(Boolean).sort((a, b) => a - b)[0] ?? null;
    target.cold_dest = target.cold_dest ?? trip.cold_dest;
    target.prepare_mor_night = target.prepare_mor_night ?? trip.prepare_mor_night;
  });
  merged.forEach((m) => {
    m.totalWeight = m.materials.reduce((s, x) => s + parseFloat(x.weight || 0), 0);
    m.totalTrayCount = m.materials.reduce((s, x) => s + parseInt(x.trayCount || 0, 10), 0);
  });
  return merged;
};
