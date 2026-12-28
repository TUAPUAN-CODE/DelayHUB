// รัน: node --test backend/tests/*.test.js — lib/exitTimeLock.js (เปลี่ยนเวลาออกห้องเย็นต้องใส่รหัส)
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret-for-exit-time-lock-only";
const test = require("node:test");
const assert = require("node:assert/strict");
const { exitTimeLock } = require("../lib/exitTimeLock");
const { signToken } = require("../lib/auth");

const past = { text: "x", ms: Date.now() - 3600000 };
const req = (token, user) => ({ headers: token ? { "x-setting-unlock": token } : {}, user });
const permit = (user_id, typ = "setting") => signToken({ typ, sub: String(user_id), user_id }, 600);

test("ไม่ส่งเวลา หรือเวลาใกล้ตอนนี้: ไม่ต้องใส่รหัส", () => {
  assert.equal(exitTimeLock(req(), { text: null, ms: Date.now() }), null);
  assert.equal(exitTimeLock(req(), { text: "x", ms: Date.now() - 5 * 60000 }), null);
});

test("เปลี่ยนเวลาโดยไม่มีรหัส: ปฏิเสธ", () => {
  assert.equal(exitTimeLock(req(), past).reason, "admin_or_password");
  assert.equal(exitTimeLock(req("abc"), past).reason, "unlock_invalid");
  assert.equal(exitTimeLock(req(permit(5, "user")), past).reason, "unlock_invalid");
  assert.equal(exitTimeLock(req(permit(5, "cold_time")), past).reason, "unlock_invalid"); // รหัสของเวลาเข้าห้องเย็นใหญ่ ใช้ที่นี่ไม่ได้
  assert.equal(exitTimeLock(req(permit(5), { user_id: 6 }), past).reason, "unlock_other_user");
});

test("มีใบอนุญาตจากรหัส Setting: ผ่าน", () => {
  assert.equal(exitTimeLock(req(permit(5), { user_id: 5 }), past), null);
  assert.equal(exitTimeLock(req(permit(5)), past), null);
});
