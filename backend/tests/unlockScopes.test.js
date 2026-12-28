// รัน: node --test backend/tests/*.test.js — POST /api/sheet/setting-unlock: รหัส Setting กับรหัสเวลาเข้าห้องเย็นใหญ่ (COLD_TIME_PASSWORD) ใช้แทนกันไม่ได้
process.env.AUTH_JWT_SECRET = process.env.AUTH_JWT_SECRET || "test-secret-for-unlock-scopes-only-0123456789";
const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const { verifyToken } = require("../lib/auth");

const SETTING = "setting-password-of-this-test";
const COLD = "cold-password-of-this-test";
let userId = 5;
const app = express();
app.use(express.json());
app.use((req, res, next) => { req.user = { user_id: userId }; next(); });
app.use("/api", require("../routes/AuthRoutes"));

let server;
test.before(() => new Promise((ok) => { server = app.listen(0, "127.0.0.1", ok); }));
test.after(() => server.close());
test.beforeEach(() => { process.env.SHEET_GLOBAL_SETTING_PASSWORD = SETTING; process.env.COLD_TIME_PASSWORD = COLD; userId += 1; }); // ผู้ใช้ใหม่ทุกเทสต์: จำนวนครั้งที่ใส่ผิดไม่ปนกัน
const unlock = async (password, scope) => {
  const quiet = console.log; const warn = console.warn; console.log = () => {}; console.warn = () => {};
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/sheet/setting-unlock`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password, scope }) });
    const json = await res.json();
    return { status: res.status, error: json.error, typ: json.unlock ? verifyToken(json.unlock).payload.typ : null };
  } finally { console.log = quiet; console.warn = warn; }
};

test("รหัสของแต่ละจุดได้ใบอนุญาตของจุดนั้น · หน้าเว็บเดิมที่ไม่ส่ง scope = รหัส Setting", async () => {
  assert.deepEqual(await unlock(COLD, "cold_time"), { status: 200, error: undefined, typ: "cold_time" });
  assert.equal((await unlock(SETTING, "setting")).typ, "setting");
  assert.equal((await unlock(SETTING)).typ, "setting");
});

test("ใช้รหัสข้ามจุดไม่ได้", async () => {
  assert.deepEqual(await unlock(SETTING, "cold_time"), { status: 401, error: "รหัสไม่ถูกต้อง", typ: null });
  assert.equal((await unlock(COLD, "setting")).status, 401);
  assert.equal((await unlock(COLD)).status, 401);
});

test("ยังไม่ตั้งรหัสใน .env: บอกชื่อรหัสที่ต้องตั้ง และรหัสว่างไม่ผ่าน", async () => {
  delete process.env.COLD_TIME_PASSWORD;
  for (const given of ["", SETTING, COLD]) {
    assert.deepEqual(await unlock(given, "cold_time"), { status: 503, error: "ยังไม่ได้ตั้งรหัส COLD_TIME_PASSWORD ใน .env ของ backend", typ: null }); // eslint-disable-line no-await-in-loop
  }
  process.env.COLD_TIME_PASSWORD = "  ";
  assert.equal((await unlock("", "cold_time")).status, 503);
  assert.equal((await unlock(SETTING)).typ, "setting"); // จุดอื่นใช้ได้ปกติ
});

test("scope ที่ไม่รู้จัก: ปฏิเสธ", async () => {
  for (const scope of ["user", "service", "__proto__", ["cold_time"], { a: 1 }]) assert.equal((await unlock(SETTING, scope)).status, 400, String(scope)); // eslint-disable-line no-await-in-loop
});

test("ใส่ผิด 10 ครั้ง: ล็อกเฉพาะจุดนั้น", async () => {
  for (let i = 0; i < 10; i += 1) assert.equal((await unlock("x", "cold_time")).status, 401); // eslint-disable-line no-await-in-loop
  assert.equal((await unlock(COLD, "cold_time")).status, 429);
  assert.equal((await unlock(SETTING)).typ, "setting");
});
