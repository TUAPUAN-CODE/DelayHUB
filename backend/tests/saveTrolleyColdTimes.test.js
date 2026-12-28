// รัน: node --test backend/tests/*.test.js
// POST /api/prep/manage/saveTrolleyV2 (ใส่รถเข็น) ตัวจริง + การตรวจชนิดค่าของ mssql / tedious ตัวจริง — แทนเฉพาะการส่งไปฐานข้อมูล (ทุก query ได้แถวตัวอย่างกลับมา)
// กันพังซ้ำ 2 เรื่องของ "เข้าห้องเย็นใหญ่ ครั้งที่ 1 / 2":
//   1) ตัวแปรชื่อ cold ทับค่า cold ที่หน้าเว็บส่งมา → Validation failed for parameter 'cold_time' ใส่รถเข็นไม่ได้ทุกคัน
//   2) เวลาที่พิมพ์ลง History.cs_* → ระบบคิดเป็นเวลาอยู่ห้องเย็นจริง ทำให้ Delay ผิด
process.env.AUTH_JWT_SECRET = process.env.AUTH_JWT_SECRET || "test-secret-for-save-trolley-only-0123456789";
const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const sql = require("mssql");
const { Request: TdsRequest, TYPES } = require("tedious");
const { Collation } = require("tedious/lib/collation");

const THAI = new Collation(0x041e, 0, 2, 0); // Thai_100_CI_AI เหมือนที่ SQL Server จริงแจ้งตอน login
const TDS = new Map([[sql.NVarChar, TYPES.NVarChar], [sql.VarChar, TYPES.VarChar], [sql.Int, TYPES.Int], [sql.BigInt, TYPES.BigInt],
  [sql.DateTime, TYPES.DateTime], [sql.Date, TYPES.Date], [sql.Bit, TYPES.Bit], [sql.Float, TYPES.Float], [sql.Decimal, TYPES.Decimal]]);
const now = new Date();
const ROWS = [
  [/SELECT tro_status/, { tro_status: "rsrv", rsrv_timestamp: now }],
  [/FROM RMForProd/, { prod_rm_id: 1, rmfp_line_name: "P696", level_eu: "-", rm_group_id: 3, hist_id_rmfp: 9, mat_2x: null }],
  [/rm_type_name/, { rm_type_name: "ปลา" }],
  [/SELECT[\s\S]*FROM History/, { withdraw_date: now, first_prod: "P696", hu: 123, remark: null }],
  [/INSERTED\.mapping_id/, { mapping_id: 777 }],
  [/INSERTED\.batch_id/, { batch_id: 1 }],
  [/INSERTED\.hist_id/, { hist_id: 555 }],
];
let ran = [];       // [{ q, p }] ทุก query ที่ผ่านการตรวจชนิดค่า
let tx = "ไม่ได้เริ่ม"; // สถานะ transaction
sql.Request.prototype._query = function _query(command, done) {
  const tds = new TdsRequest(command, () => {});
  try {
    Object.values(this.parameters).forEach((p) => {
      assert.ok(TDS.has(p.type), `ชนิดค่าใหม่ของ @${p.name}: เพิ่มใน TDS ของเทสต์นี้`);
      tds.addParameter(p.name, TDS.get(p.type), p.value, { length: p.length, scale: p.scale, precision: p.precision });
    });
    tds.validateParameters(THAI);
  } catch (err) { setImmediate(done, err); return; }
  ran.push({ q: command.replace(/\s+/g, " ").trim(), p: Object.fromEntries(Object.values(this.parameters).map((p) => [p.name, p.value])) });
  const row = (ROWS.find(([re]) => re.test(command)) || [])[1];
  setImmediate(done, null, [row ? [row] : []], {}, [1], [{}]);
};
sql.Transaction.prototype._begin = (level, done) => { tx = "เริ่ม"; setImmediate(done, null); };
sql.Transaction.prototype._commit = (done) => { tx = "commit"; setImmediate(done, null); };
sql.Transaction.prototype._rollback = (done) => { tx = "rollback"; setImmediate(done, null); };
const pool = new sql.ConnectionPool({ server: "none", user: "u", password: "p", database: "d" });
pool._connected = true;
const dbFile = require.resolve("../database/db");
require.cache[dbFile] = { id: dbFile, filename: dbFile, loaded: true, exports: { connectToDatabase: async () => pool } };

const { signToken } = require("../lib/auth");
const io = { emit: () => {}, to: () => ({ emit: () => {} }) };
const app = express();
app.use(express.json());
app.use((req, res, next) => { req.user = { user_id: 5, username: "tester", wp_id: 1, roles: [1] }; next(); });
app.use("/api", require("../routes/PreparationRoutes")(io));

const token = (typ, user_id = 5) => signToken({ typ, sub: String(user_id), user_id }, 600);
const PERMIT = { "x-cold-time-unlock": token("cold_time") }; // จากรหัส COLD_TIME_PASSWORD
const BODY = {
  license_plate: "1009", rmfpID: 11, batchAfterArray: [{ batch_before: "A", batch_after: "B" }], ntray: 3, recorder: "ผู้ทดสอบ", weightTotal: 15, Dest: "รอCheckin", Process: 2,
  cookedDateTimeNew: "2026-12-24 13:28", preparedDateTimeNew: "2026-12-24 13:28", mat: "2XA10MTN", stuffChunk: null, coldTimes: null,
};
const COLD = { cold1Start: "2026-12-20T08:00", cold1End: "2026-12-20T09:00", cold2Start: "2026-12-20T09:30", cold2End: "2026-12-20T10:00" };

let server;
test.before(() => new Promise((ok) => { server = app.listen(0, "127.0.0.1", ok); }));
test.after(() => server.close());
const save = async (body, headers = {}) => {
  ran = []; tx = "ไม่ได้เริ่ม";
  const quiet = {};
  ["log", "warn", "error"].forEach((k) => { quiet[k] = console[k]; console[k] = () => {}; });
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/prep/manage/saveTrolleyV2`,
      { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ ...BODY, ...body }) });
    return { status: res.status, json: await res.json() };
  } finally { Object.assign(console, quiet); }
};
const mapping = () => ran.find((x) => /INSERT INTO \[dbo\]\.\[TrolleyRMMapping\]/.test(x.q));
const typedRows = () => ran.filter((x) => /INSERT INTO dbo\.StuffChunkTime/.test(x.q));
const writesRealColdTimes = () => ran.filter((x) => /\b(INSERT|UPDATE)\b/.test(x.q) && /cs_(come|out)_cold_date/.test(x.q));

test("ใส่รถเข็นโดยไม่กรอกเวลาห้องเย็นใหญ่: บันทึกได้", async () => {
  const r = await save({});
  assert.equal(r.status, 200, r.json.error);
  assert.equal(tx, "commit");
  assert.equal(mapping().p.cold_time, null);
  assert.equal(typedRows().length, 0);
});

test("ค่า cold ที่หน้าเว็บส่งมา ยังลง cold_time เหมือนเดิม แม้กรอกเวลาห้องเย็นใหญ่ด้วย", async () => {
  for (const coldTimes of [null, COLD]) {
    const r = await save({ cold: 1.3, coldTimes }, PERMIT); // eslint-disable-line no-await-in-loop
    assert.equal(r.status, 200, r.json.error);
    assert.equal(mapping().p.cold_time, 1.3);
  }
});

test("กรอกเวลาห้องเย็นใหญ่: เก็บที่ StuffChunkTime ไม่แตะเวลาเข้า/ออกจริงใน History (ใช้คำนวณ Delay)", async () => {
  const r = await save({ coldTimes: COLD }, PERMIT);
  assert.equal(r.status, 200, r.json.error);
  assert.equal(tx, "commit");
  assert.equal(typedRows().length, 1);
  const { p } = typedRows()[0];
  assert.deepEqual([p.mapping_id, p.cold1_start, p.cold1_end, p.cold2_start, p.cold2_end],
    [777, "2026-12-20T08:00:00", "2026-12-20T09:00:00", "2026-12-20T09:30:00", "2026-12-20T10:00:00"]);
  assert.deepEqual([p.stuff_start, p.bake_start, p.press_end], [null, null, null]);
  assert.deepEqual(writesRealColdTimes(), []);
});

test("กรอกทั้ง Stuff Chunk และห้องเย็นใหญ่: อยู่แถวเดียวกัน 1 แถวต่อ batch", async () => {
  const r = await save({
    batchAfterArray: [{ batch_before: "A", batch_after: "B" }, { batch_before: "C", batch_after: "D" }],
    stuffChunk: { stuffStart: "2026-12-20T06:00", stuffEnd: "2026-12-20T07:00" }, coldTimes: { ...COLD, cold2Start: "", cold2End: "" },
  }, PERMIT);
  assert.equal(r.status, 200, r.json.error);
  assert.deepEqual(typedRows().map(({ p }) => [p.batch_after, p.stuff_start, p.cold1_end, p.cold2_start]),
    [["B", "2026-12-20T06:00:00", "2026-12-20T09:00:00", null], ["D", "2026-12-20T06:00:00", "2026-12-20T09:00:00", null]]);
});

test("Stuff Chunk อย่างเดียว: ไม่ต้องใส่รหัส และช่องห้องเย็นใหญ่ว่าง", async () => {
  const r = await save({ stuffChunk: { stuffStart: "2026-12-20T06:00" } });
  assert.equal(r.status, 200, r.json.error);
  assert.deepEqual([typedRows()[0].p.stuff_start, typedRows()[0].p.cold1_start], ["2026-12-20T06:00:00", null]);
});

test("กรอกเวลาห้องเย็นใหญ่โดยไม่ใส่รหัส หรือกรอกผิด: ไม่บันทึกอะไรเลย", async () => {
  assert.equal((await save({ coldTimes: COLD })).status, 403);
  assert.deepEqual([ran.length, tx], [0, "ไม่ได้เริ่ม"]);
  assert.equal((await save({ coldTimes: { ...COLD, cold1End: "" } }, PERMIT)).status, 400);
  assert.deepEqual([ran.length, tx], [0, "ไม่ได้เริ่ม"]);
});

test("ใบอนุญาตจากรหัส Setting (เมนูแก้ไขข้อมูล) หรือของคนอื่น: กรอกเวลาห้องเย็นใหญ่ไม่ได้", async () => {
  for (const [headers, reason] of [
    [{ "x-setting-unlock": token("setting") }, "admin_or_password"],
    [{ "x-cold-time-unlock": token("setting") }, "unlock_invalid"],
    [{ "x-cold-time-unlock": token("cold_time", 6) }, "unlock_other_user"],
  ]) {
    const r = await save({ coldTimes: COLD }, headers); // eslint-disable-line no-await-in-loop
    assert.deepEqual([r.status, r.json.code, r.json.reason, ran.length], [403, "COLD_TIME_UNLOCK_REQUIRED", reason, 0]);
  }
});
