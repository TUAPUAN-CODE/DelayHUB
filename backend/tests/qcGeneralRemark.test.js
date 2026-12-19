// รัน: node --test backend/tests/ — lib/qcGeneralRemark.js กับ pool ปลอม (ไม่ต้องมีฐานข้อมูล)
const test = require("node:test");
const assert = require("node:assert/strict");
const { fillQcGeneralRemark, cleanNote } = require("../lib/qcGeneralRemark");

// pool ปลอม: จำลองการเดิน from_mapping_id ของ NOTE_SQL บนข้อมูลในหน่วยความจำ
const fakePool = (mappings, qc, calls = []) => ({
  request() {
    const inputs = {};
    return {
      input(name, _type, value) { inputs[name] = value; return this; },
      async query() {
        const ids = JSON.parse(inputs.ids);
        calls.push(ids.length);
        const recordset = [];
        for (const id of ids) {
          let m = mappings[id];
          for (let depth = 0; m && m.qc_id == null && m.from != null && depth < 10; depth += 1) m = mappings[m.from];
          if (m && m.qc_id != null && qc[m.qc_id]) recordset.push({ mapping_id: id, general_remark: qc[m.qc_id] });
        }
        return { recordset };
      },
    };
  },
});

const mappings = {
  1: { qc_id: 10 },              // QC เอง มีหมายเหตุ
  2: { qc_id: null, from: 1 },   // copy ไม่มี qc_id → ของรายการที่ 1
  3: { qc_id: null, from: 2 },   // copy ของ copy → ของรายการที่ 1
  4: { qc_id: 11, from: 1 },     // QC ตรวจใหม่ ไม่ได้ใส่หมายเหตุ → ไม่มี (ไม่เอาของเก่า)
  5: { qc_id: 12 },              // หมายเหตุมีแต่ช่องว่าง
  6: { qc_id: null },            // ไม่มี QC เลย
};
const qc = { 10: "  งดใช้กับ Line 5  ", 11: null, 12: "   " };

test("own note, note of the mapping it was copied from, no note", async () => {
  const rows = [1, 2, 3, 4, 5, 6].map((id) => ({ mapping_id: id, general_remark: "old" }));
  await fillQcGeneralRemark(fakePool(mappings, qc), rows);
  assert.deepEqual(rows.map((r) => r.general_remark), ["งดใช้กับ Line 5", "งดใช้กับ Line 5", "งดใช้กับ Line 5", null, null, null]);
});

test("ids are sent in parts of 1000, duplicates once", async () => {
  const calls = [];
  const rows = Array.from({ length: 2500 }, (_, i) => ({ mapping_id: (i % 2100) + 1 }));
  await fillQcGeneralRemark(fakePool({}, {}, calls), rows);
  assert.deepEqual(calls, [1000, 1000, 100]);
});

test("a failing lookup keeps the rows as they are", async () => {
  const rows = [{ mapping_id: 1, general_remark: "x" }];
  const pool = { request: () => ({ input() { return this; }, query: async () => { throw new Error("db down"); } }) };
  const err = console.error; console.error = () => {};
  try { await fillQcGeneralRemark(pool, rows); } finally { console.error = err; }
  assert.equal(rows[0].general_remark, "x");
});

test("cleanNote", () => {
  assert.equal(cleanNote("  a\nb "), "a\nb");
  assert.equal(cleanNote(" "), null);
  assert.equal(cleanNote(null), null);
});
