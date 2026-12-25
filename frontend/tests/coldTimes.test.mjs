// รัน: npm test  — เวลาเข้าห้องเย็นใหญ่ ครั้งที่ 1 / 2 ที่พิมพ์ในฟอร์มใส่รถเข็น (src/component/Layout/coldTimes.js)
import test from "node:test";
import assert from "node:assert/strict";
import { EMPTY_COLD, coldTimesError, withTypedRounds } from "../src/component/Layout/coldTimes.js";
import coldRoomTimes from "../../backend/lib/coldRoomTimes.js";

const p2 = (n) => String(n).padStart(2, "0");
const at = (minutesAgo) => { // "YYYY-MM-DDTHH:mm" เวลาโรงงาน ย้อนหลังจากตอนนี้
  const d = new Date(Date.now() - minutesAgo * 60000 + 7 * 3600000);
  return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}T${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`;
};
const nowThai = new Date(`${at(0)}`); // ตอนนี้ในโซนเวลาเดียวกับที่ new Date("YYYY-MM-DDTHH:mm") อ่าน (เทสต์ได้ทุกโซนเวลาของเครื่อง)
const ok = { cold1Start: at(300), cold1End: at(240), cold2Start: at(200), cold2End: at(180) };

test("กติกาในฟอร์มตรงกับ backend ทุกกรณี (ข้อความ error เดียวกัน)", () => {
  const cases = {
    ว่าง: EMPTY_COLD, ครบ: ok, ครั้งเดียว: { ...ok, cold2Start: "", cold2End: "" }, "เฉพาะครั้งที่ 2": { ...ok, cold1Start: "", cold1End: "" },
    ขาด_End: { ...ok, cold1End: "" }, ขาด_Start: { ...ok, cold2Start: "" }, End_ก่อน_Start: { ...ok, cold1End: at(301) },
    "ครั้งที่ 2 ก่อนครั้งที่ 1 ออก": { ...ok, cold2Start: at(250) }, อนาคต: { ...ok, cold2End: at(-30) }, "อนาคตทั้งคู่": { ...ok, cold1Start: at(-10), cold1End: at(-20) },
  };
  Object.entries(cases).forEach(([name, body]) => {
    assert.equal(coldTimesError(body, nowThai), coldRoomTimes.parseColdTimes(body).error || "", name);
  });
  assert.equal(coldTimesError(ok, nowThai), "");
  assert.match(coldTimesError(cases["อนาคต"], nowThai), /เวลาอนาคต/);
});

const real = [{ round: 1, come_date: "2026-12-24 12:30:15", out_date: "2026-12-24 13:30:20" }, { round: 2, come_date: "2026-12-24 15:00:00", out_date: null }];
const typed = { cold1_start: "2026-12-24 08:00", cold1_end: "2026-12-24 09:00", cold2_start: "2026-12-24 09:30", cold2_end: "2026-12-24 10:00" };

test("สลีป: เวลาที่พิมพ์ขึ้นก่อน ต่อด้วยรอบที่ระบบบันทึกจริง นับเลขรอบต่อกัน", () => {
  const before = JSON.stringify(real);
  assert.deepEqual(withTypedRounds(real, typed), [
    { round: 1, come_date: "2026-12-24 08:00:00", out_date: "2026-12-24 09:00:00", typed: true },
    { round: 2, come_date: "2026-12-24 09:30:00", out_date: "2026-12-24 10:00:00", typed: true },
    { round: 3, come_date: "2026-12-24 12:30:15", out_date: "2026-12-24 13:30:20" },
    { round: 4, come_date: "2026-12-24 15:00:00", out_date: null },
  ]);
  assert.equal(JSON.stringify(real), before); // แผงแก้ไขเวลาบนสลีปใช้เลขรอบเดิมกับคอลัมน์จริง
});

test("สลีป: ไม่ได้พิมพ์เวลา = เหมือนเดิมทุกอย่าง · ยังไม่เคยเข้าห้องเย็นจริง = เห็นเฉพาะที่พิมพ์", () => {
  assert.equal(withTypedRounds(real, null), real);
  assert.equal(withTypedRounds(real, {}), real);
  assert.deepEqual(withTypedRounds(undefined, null), []);
  assert.deepEqual(withTypedRounds([], { cold2_start: typed.cold2_start, cold2_end: typed.cold2_end }),
    [{ round: 1, come_date: "2026-12-24 09:30:00", out_date: "2026-12-24 10:00:00", typed: true }]);
});
