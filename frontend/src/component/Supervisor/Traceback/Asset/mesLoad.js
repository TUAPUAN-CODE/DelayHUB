// เอกสารรับเข้า (MES) ของทุก Batch ในรายงาน — GET /api/mesdoc/by-batch ตอบครั้งละไม่เกิน 30 Batch / 200 ล็อต ส่วนที่เกินถูกตัดทิ้ง
//   จึงถามทีละชุดต่อกัน (ไม่ยิงพร้อมกัน: WISEUP เป็นฐานของสายการผลิต) แล้วรวมเป็นชุดเดียว · ที่ยังขาดบอกไว้ใน error / skipped / capped ให้หน้าจอและไฟล์แจ้งได้
export const MES_PER_CALL = 30;        // MAX_BATCHES ของ backend/routes/MesDocRoutes.js
export const MES_MAX_BATCHES = 300;    // ต่อรายงาน (10 คำขอ) — มากกว่านี้ให้ค้นแคบลง
const MES_CODE = /^[A-Za-z0-9_\-./]{1,50}$/;   // รหัสรูปแบบอื่น MES ไม่รู้จัก (backend ตัดทิ้งอยู่แล้ว)

const textOf = (e) => e?.response?.data?.error || e?.message || 'ค้นหาไม่สำเร็จ';
const newestLotFirst = (a, b) => Number(b.InspectionLotID) - Number(a.InspectionLotID);

/**
 * get(batches) → { data: { lots, features }, capped } ของ endpoint · onProgress(done, total) · isStopped() = เลิกกลางทาง (ค้นหาใหม่ / ล้างเงื่อนไข)
 * @returns {{ data: {lots, features}, error: string, done: number, total: number, skipped: string[], capped: string[] } | null} null = ถูกเลิก
 */
export async function loadMes(batches, get, { onProgress = () => {}, isStopped = () => false } = {}) {
  const codes = [...new Set(batches)].filter((b) => MES_CODE.test(b));
  const asked = codes.slice(0, MES_MAX_BATCHES);
  const queue = [];
  for (let i = 0; i < asked.length; i += MES_PER_CALL) queue.push(asked.slice(i, i + MES_PER_CALL));
  const lots = new Map();
  const features = [];
  const capped = [];                   // Batch ที่ล็อตเกินเพดานแม้ถามตัวเดียว
  let done = 0;
  let error = '';
  while (queue.length && !error) {
    const part = queue.shift();
    let res = null;
    try { res = await get(part); } catch (e) { error = textOf(e); }
    if (isStopped()) return null;
    if (!res) break;
    if (res.capped && part.length > 1) {           // ล็อตเกิน 200: ถามใหม่ทีละครึ่ง จะได้ครบ
      const half = Math.ceil(part.length / 2);
      queue.unshift(part.slice(0, half), part.slice(half));
      continue;
    }
    if (res.capped) capped.push(part[0]);
    const fresh = new Set();
    (res.data?.lots || []).forEach((l) => { if (!lots.has(l.InspectionLotID)) { lots.set(l.InspectionLotID, l); fresh.add(l.InspectionLotID); } });
    (res.data?.features || []).forEach((f) => { if (fresh.has(f.InspectionLotID)) features.push(f); });
    done += part.length;
    onProgress(done, asked.length);
  }
  return {
    data: { lots: [...lots.values()].sort(newestLotFirst), features: features.sort(newestLotFirst) },
    error, done, total: asked.length, skipped: codes.slice(MES_MAX_BATCHES), capped,
  };
}
