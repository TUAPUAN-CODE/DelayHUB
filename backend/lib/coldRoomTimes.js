// "เข้าห้องเย็นใหญ่ ครั้งที่ 1 / 2" (Start = เข้า, End = ออก) typed in the form "ใส่รถเข็น" (button Stuff Chunk, /prep/Sheet → Modal2).
// Saved with the trolley (POST /api/prep/manage/saveTrolleyV2) into StuffChunkTime.cold1_* / cold2_* (lib/stuffChunk.js) and shown ONLY on the slips that print
// "เข้าห้องเย็นใหญ่ / ออกห้องเย็นใหญ่" (the two Check Out slips; frontend Layout/coldTimes.js).
// NEVER write them to History.cs_come_cold_date / cs_out_cold_date: those columns are the real entries recorded by the system, and the Delay (DBS2–DBS4), the
// colours of the table, the LINE alerts and the report F3PFPF67 are worked out from them. A typed time there counts as a stay of the trolley and gives a false Delay.
// The fields are locked in the form: typing them needs their OWN password (COLD_TIME_PASSWORD in the backend .env), used at this one place only:
// POST /api/sheet/setting-unlock with scope "cold_time" gives the permit, sent in the header x-cold-time-unlock and checked here too.
// That permit opens nothing else, and the Setting permit ("แก้ไขข้อมูล") does not open these fields.
const { toStamp } = require("./stuffChunk");
const { unlockDenied } = require("./exitTimeLock");

const ROUNDS = [
  { n: 1, start: "cold1Start", end: "cold1End", label: "เข้าห้องเย็นใหญ่ครั้งที่ 1" },
  { n: 2, start: "cold2Start", end: "cold2End", label: "เข้าห้องเย็นใหญ่ครั้งที่ 2" },
];
const NOW_TOLERANCE_MS = 60000; // a clock a little ahead of the server is not "the future"
const BANGKOK_MS = 7 * 3600000; // the times are typed as factory time (Asia/Bangkok, no daylight saving)

/**
 * body = { cold1Start, cold1End, cold2Start, cold2End } ("YYYY-MM-DD HH:mm" / "YYYY-MM-DDTHH:mm", all optional)
 * returns { value: { cold1_start, cold1_end, cold2_start, cold2_end } ("YYYY-MM-DDTHH:mm:ss" | null) | null (nothing typed), error: Thai text | null }
 * a round needs both its Start and End, and the 2nd must not start before the 1st ended (same rules as the form: frontend Layout/coldTimes.js)
 */
const parseColdTimes = (body, now = Date.now()) => {
  if (!body || typeof body !== "object") return { value: null, error: null };
  const value = {};
  for (const r of ROUNDS) {
    const s = toStamp(body[r.start]);
    const e = toStamp(body[r.end]);
    if (s === undefined || e === undefined) return { value: null, error: "รูปแบบเวลาเข้าห้องเย็นใหญ่ไม่ถูกต้อง" };
    if (!s !== !e) return { value: null, error: `${r.label}: ต้องกรอกทั้ง Start และ End` };
    if (s && e < s) return { value: null, error: `${r.label}: เวลา End ต้องไม่น้อยกว่าเวลา Start` };
    if (e && Date.parse(`${e}Z`) - BANGKOK_MS > now + NOW_TOLERANCE_MS) return { value: null, error: `ไม่สามารถเลือกเวลาอนาคตเป็น${r.label}ได้` };
    value[`cold${r.n}_start`] = s;
    value[`cold${r.n}_end`] = e;
  }
  if (!value.cold1_start && !value.cold2_start) return { value: null, error: null };
  if (value.cold1_end && value.cold2_start && value.cold2_start < value.cold1_end) {
    return { value: null, error: "เข้าห้องเย็นใหญ่ครั้งที่ 2: เวลา Start ต้องไม่ก่อนเวลา End ของครั้งที่ 1" };
  }
  return { value, error: null };
};

const COLD_TIME_PERMIT = { header: "x-cold-time-unlock", typ: "cold_time", code: "COLD_TIME_UNLOCK_REQUIRED" };
/** null = allowed, else the body of the 403 (no usable permit of COLD_TIME_PASSWORD) */
const coldTimesLock = (req) => unlockDenied(req, "ต้องใส่รหัสผ่านก่อนจึงจะกรอกเวลาเข้าห้องเย็นใหญ่ได้", COLD_TIME_PERMIT);

module.exports = { parseColdTimes, coldTimesLock };
