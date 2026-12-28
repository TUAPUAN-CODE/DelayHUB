// รัน: node --test backend/tests/*.test.js — เวลาเข้าห้องเย็นใหญ่ ครั้งที่ 1 / 2 ที่พิมพ์ในฟอร์มใส่รถเข็น: กติกาตรวจเวลา (lib/coldRoomTimes.js) + การอ่านขึ้นสลีป (lib/stuffChunk.js)
const test = require("node:test");
const assert = require("node:assert/strict");
const { parseColdTimes } = require("../lib/coldRoomTimes");
const { stuffChunkOf } = require("../lib/stuffChunk");

const NOW = Date.parse("2026-12-24T12:00:00+07:00");
const ok = { cold1Start: "2026-12-24T08:00", cold1End: "2026-12-24T09:00", cold2Start: "2026-12-24T09:30", cold2End: "2026-12-24 10:00" };
const err = (body) => { const r = parseColdTimes(body, NOW); assert.equal(r.value, null); return r.error; };

test("ไม่กรอกเลย: ผ่าน (ไม่บังคับ)", () => {
  [undefined, null, {}, { cold1Start: "", cold1End: "", cold2Start: null }].forEach((b) => assert.deepEqual(parseColdTimes(b, NOW), { value: null, error: null }));
});

test("กรอกถูกต้อง: ครบสองครั้ง / ครั้งเดียว", () => {
  assert.deepEqual(parseColdTimes(ok, NOW), {
    value: { cold1_start: "2026-12-24T08:00:00", cold1_end: "2026-12-24T09:00:00", cold2_start: "2026-12-24T09:30:00", cold2_end: "2026-12-24T10:00:00" }, error: null,
  });
  assert.deepEqual(parseColdTimes({ cold1Start: ok.cold1Start, cold1End: ok.cold1Start }, NOW).value,
    { cold1_start: "2026-12-24T08:00:00", cold1_end: "2026-12-24T08:00:00", cold2_start: null, cold2_end: null });
  assert.equal(parseColdTimes({ cold2Start: ok.cold2Start, cold2End: ok.cold2End }, NOW).value.cold2_end, "2026-12-24T10:00:00");
  assert.equal(parseColdTimes({ ...ok, cold2Start: ok.cold1End }, NOW).error, null); // ครั้งที่ 2 เริ่มพร้อมครั้งที่ 1 ออก
});

test("กรอกผิด: บอกเหตุผล", () => {
  assert.equal(err({ ...ok, cold1End: "" }), "เข้าห้องเย็นใหญ่ครั้งที่ 1: ต้องกรอกทั้ง Start และ End");
  assert.equal(err({ ...ok, cold2Start: null }), "เข้าห้องเย็นใหญ่ครั้งที่ 2: ต้องกรอกทั้ง Start และ End");
  assert.equal(err({ ...ok, cold1End: "2026-12-24T07:59" }), "เข้าห้องเย็นใหญ่ครั้งที่ 1: เวลา End ต้องไม่น้อยกว่าเวลา Start");
  assert.equal(err({ ...ok, cold2Start: "2026-12-24T08:59" }), "เข้าห้องเย็นใหญ่ครั้งที่ 2: เวลา Start ต้องไม่ก่อนเวลา End ของครั้งที่ 1");
  assert.equal(err({ ...ok, cold1Start: "24/12/2026 08:00" }), "รูปแบบเวลาเข้าห้องเย็นใหญ่ไม่ถูกต้อง");
});

test("เวลาอนาคต (เวลาโรงงาน): ไม่ผ่าน แม้มีแค่ End ที่เป็นอนาคต · นาฬิกาเครื่องเร็วไม่เกิน 1 นาที: ผ่าน", () => {
  assert.equal(err({ ...ok, cold2End: "2026-12-24T12:02" }), "ไม่สามารถเลือกเวลาอนาคตเป็นเข้าห้องเย็นใหญ่ครั้งที่ 2ได้");
  assert.equal(parseColdTimes({ ...ok, cold2End: "2026-12-24T12:01" }, NOW).error, null);
});

// pool จำลอง: คำสั่งที่อ่านตาม mapping (WITH anc) ได้แถวของ rows เรียงจากใกล้สุดเหมือนที่ SQL เรียงมา
const poolOf = (rows) => ({ request: () => ({ input() { return this; }, query: async (q) => ({ recordset: /WITH anc/.test(q) ? rows : [] }) }) });

test("อ่านขึ้นสลีป: เวลาที่พิมพ์อยู่ใน cold แยกจาก Stuff Chunk และแต่ละชุดใช้แถวใกล้สุดที่มีค่า", async () => {
  const out = await stuffChunkOf(poolOf([
    { mapping_id: 10, lvl: 0, sct_id: 9, cold1_start: "2026-12-24 08:00", cold1_end: "2026-12-24 09:00", cold2_start: null, cold2_end: null, stuff_start: null },
    { mapping_id: 10, lvl: 1, sct_id: 5, cold1_start: "2026-12-23 01:00", cold1_end: "2026-12-23 02:00", stuff_start: "2026-12-23 00:10", stuff_end: null },
    { mapping_id: 11, lvl: 0, sct_id: 7, stuff_start: "2026-12-24 06:00", cold1_start: null },
  ]), { mappingIds: "10,11" });
  assert.deepEqual(out.cold, { 10: { cold1_start: "2026-12-24 08:00", cold1_end: "2026-12-24 09:00" } });
  assert.deepEqual(out.mapping, { 10: { stuff_start: "2026-12-23 00:10" }, 11: { stuff_start: "2026-12-24 06:00" } });
});

test("หาตาม HU / mat + batch: ไม่คืนเวลาห้องเย็นใหญ่ของรถเข็นคันอื่น", async () => {
  const other = { sct_id: 3, hu: 55, mat: "M1", batch_after: "B1", stuff_start: "2026-12-24 06:00", cold1_start: "2026-12-24 08:00", cold1_end: "2026-12-24 09:00" };
  const pool = { request: () => ({ input() { return this; }, query: async (q) => ({ recordset: /FROM dbo\.StuffChunkTime/.test(q) ? [other] : [] }) }) };
  const out = await stuffChunkOf(pool, { hus: "55", keys: "M1|B1" });
  assert.deepEqual(out, { mapping: {}, hu: { 55: { stuff_start: "2026-12-24 06:00" } }, matBatch: { "M1|B1": { stuff_start: "2026-12-24 06:00" } }, cold: {} });
});
