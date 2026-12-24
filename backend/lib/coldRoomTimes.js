// "เข้าห้องเย็นใหญ่ ครั้งที่ 1 / 2" (Start = เข้า, End = ออก) typed in the form "ใส่รถเข็น" (button Stuff Chunk, /prep/Sheet → Modal2).
// Saved with the trolley (POST /api/prep/manage/saveTrolleyV2) into the new History row: cs_come_cold_date / cs_out_cold_date (round 1) and the "_two" columns (round 2),
// the same columns every slip and report already reads as the big cold room time → they show the typed times with no other change.
// The fields are locked in the form: typing them needs the Setting password (the one of "แก้ไขข้อมูล"), checked here too (permit header x-setting-unlock).
const { toStamp } = require("./stuffChunk");
const { unlockDenied } = require("./exitTimeLock");

const ROUNDS = [
  { n: 1, come: "cold1Start", out: "cold1End", label: "เข้าห้องเย็นใหญ่ ครั้งที่ 1" },
  { n: 2, come: "cold2Start", out: "cold2End", label: "เข้าห้องเย็นใหญ่ ครั้งที่ 2" },
];
const NOW_TOLERANCE_MS = 60000; // a clock a little ahead of the server is not "the future"

/**
 * body = { cold1Start, cold1End, cold2Start, cold2End } ("YYYY-MM-DD HH:mm" / "YYYY-MM-DDTHH:mm", all optional)
 * returns { value: { come1, out1, come2, out2 } ("YYYY-MM-DDTHH:mm:ss" | null) | null (nothing typed), error: Thai text | null }
 * a round needs both its Start and End (a round with only "เข้า" would show the trolley as still inside the big cold room); the 2nd must not start before the 1st ended
 */
const parseColdTimes = (body) => {
  if (!body || typeof body !== "object") return { value: null, error: null };
  const got = {};
  for (const r of ROUNDS) {
    const c = toStamp(body[r.come]);
    const o = toStamp(body[r.out]);
    if (c === undefined || o === undefined) return { value: null, error: "รูปแบบเวลาเข้าห้องเย็นใหญ่ไม่ถูกต้อง" };
    if ((c && !o) || (!c && o)) return { value: null, error: `${r.label}: ต้องกรอกทั้ง Start และ End` };
    if (c && Date.parse(`${c}Z`) > Date.now() + 7 * 3600000 + NOW_TOLERANCE_MS) return { value: null, error: `${r.label}: ไม่สามารถเลือกเวลาอนาคตได้` };
    if (c && o && o < c) return { value: null, error: `${r.label}: เวลา End ต้องไม่น้อยกว่าเวลา Start` };
    got[r.n] = { c, o };
  }
  if (got[1].c === null && got[2].c === null) return { value: null, error: null };
  if (got[1].c && got[2].c && got[2].c < got[1].o) return { value: null, error: "เข้าห้องเย็นใหญ่ ครั้งที่ 2: เวลา Start ต้องไม่ก่อนเวลา End ของครั้งที่ 1" };
  return { value: { come1: got[1].c, out1: got[1].o, come2: got[2].c, out2: got[2].o }, error: null };
};

/** null = allowed, else the body of the 403 (no usable Setting permit) */
const coldTimesLock = (req) => unlockDenied(req, "ต้องใส่รหัสผ่านก่อนจึงจะกรอกเวลาเข้าห้องเย็นใหญ่ได้");

module.exports = { parseColdTimes, coldTimesLock };
