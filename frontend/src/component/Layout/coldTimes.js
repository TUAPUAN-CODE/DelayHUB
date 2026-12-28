// เวลาเข้า/ออกห้องเย็นใหญ่ ครั้งที่ 1 / 2 ที่พิมพ์ในฟอร์ม "ใส่รถเข็น" (/prep/Sheet → Prep/TimeStampMain/Asset/manage/Modal2.jsx, ปุ่ม Stuff Chunk)
// เก็บแยกจากเวลาที่ระบบบันทึกจริง (History.cs_*) และแสดงบนสลีป Check Out เท่านั้น ไม่ใช้คำนวณ Delay — backend/lib/coldRoomTimes.js
export const COLD_PAIRS = [
  { key: "cold1", label: "เข้าห้องเย็นใหญ่ครั้งที่ 1" },
  { key: "cold2", label: "เข้าห้องเย็นใหญ่ครั้งที่ 2" },
];
export const EMPTY_COLD = { cold1Start: "", cold1End: "", cold2Start: "", cold2End: "" };

/**
 * ข้อความ error ของเวลาที่พิมพ์ หรือ "" เมื่อถูกต้อง / ไม่ได้กรอก (กติกาเดียวกับ backend parseColdTimes)
 * cold = { cold1Start, cold1End, cold2Start, cold2End } เป็น "YYYY-MM-DDTHH:mm" (รูปแบบเดียวกันหมด จึงเทียบเป็นข้อความได้)
 */
export const coldTimesError = (cold, now = new Date()) => {
  for (const { key, label } of COLD_PAIRS) {
    const s = cold[`${key}Start`];
    const e = cold[`${key}End`];
    if (!s !== !e) return `${label}: ต้องกรอกทั้ง Start และ End`;
    if (s && (new Date(s) > now || new Date(e) > now)) return `ไม่สามารถเลือกเวลาอนาคตเป็น${label}ได้`;
    if (s && e < s) return `${label}: เวลา End ต้องไม่น้อยกว่าเวลา Start`;
  }
  if (cold.cold1End && cold.cold2Start && cold.cold2Start < cold.cold1End) return "เข้าห้องเย็นใหญ่ครั้งที่ 2: เวลา Start ต้องไม่ก่อนเวลา End ของครั้งที่ 1";
  return "";
};

/**
 * รอบ "เข้า / ออกห้องเย็นใหญ่" ที่พิมพ์บนสลีป: เวลาที่พิมพ์ก่อน (เกิดก่อนใส่รถเข็น) ต่อด้วยรอบที่ระบบบันทึกจริง แล้วนับเลขรอบต่อกัน
 *   recorded = history2 ของ GET /api/coldstorage/history: [{ round, come_date, out_date }] · times = { cold1_start: "YYYY-MM-DD HH:mm", ... } หรือ null
 * รอบที่พิมพ์มี typed: true · ไม่มีเวลาที่พิมพ์ = คืน recorded เดิม · ไม่แก้ recorded (แผงแก้ไขเวลาบนสลีปอ้างเลขรอบเดิมกับคอลัมน์จริง)
 */
export const withTypedRounds = (recorded, times) => {
  const typed = COLD_PAIRS
    .filter(({ key }) => times?.[`${key}_start`] && times?.[`${key}_end`])
    .map(({ key }) => ({ come_date: `${times[`${key}_start`]}:00`, out_date: `${times[`${key}_end`]}:00`, typed: true }));
  if (!typed.length) return recorded || [];
  return [...typed, ...(recorded || [])].map((r, i) => ({ ...r, round: i + 1 }));
};
