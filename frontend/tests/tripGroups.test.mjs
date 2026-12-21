// รัน: npm test — หน้าประวัติห้องเย็น: ซ่อนเวอร์ชันเก่าของรายการที่แปรสภาพ + รวมรอบที่ออกพร้อมกัน (ข้อมูลจริงรถเข็น 1275 วันที่ 21/12/2026)
import test from "node:test";
import assert from "node:assert/strict";
import { dropSupersededRows, mergeTripsByExit } from "../src/component/ColdStorage/HisInput/Asset/tripGroups.js";

const row = (id, mat, batch, enter1, w, tray, extra = {}) => ({ mapping_id: id, trolleyId: "1275", mat, batch, enterColdTime1: enter1, weight: w, trayCount: tray, ...extra });
const LEAF = { enterColdTime2: "2026-12-21 13:38:00", exitColdTime1: "2026-12-21 13:07:00", exitColdTime2: "2026-12-21 14:21:45" };

const rows = [
  // ของเดิม (ถูกแปรสภาพต่อ) — เวลาเข้ารอบ 1 เท่ากับของใหม่
  row(892368, "C", "BC7", "2026-12-21 12:28:42", 98, 17, { exitColdTime1: "2026-12-21 12:29:41" }),
  row(892446, "C", "BC7", "2026-12-21 12:28:42", 98, 17),
  row(892481, "C", "BC7", "2026-12-21 12:28:42", 98, 7, { exitColdTime1: "2026-12-21 13:07:00" }),
  row(892412, "R", "NNN", "2026-12-21 13:02:02", 56, 8, { exitColdTime1: "2026-12-21 13:06:00" }),
  row(892480, "R", "NNN", "2026-12-21 13:02:02", 56, 3, { exitColdTime1: "2026-12-21 13:07:00" }),
  // ของที่ส่งออกจริง 14:21
  row(892558, "C", "BC7", "2026-12-21 12:28:42", 56, 7, LEAF),
  row(892559, "R", "NNN", "2026-12-21 13:02:02", 28, 3, LEAF),
  row(892557, "S", "HXK", "2026-12-21 12:30:59", 7, 1, LEAF),
];

test("ซ่อนเวอร์ชันเก่า เหลือแต่รายการที่ไปไกลที่สุด", () => {
  const ids = dropSupersededRows(rows).map((r) => r.mapping_id).sort();
  assert.deepEqual(ids, [892557, 892558, 892559]);
});

test("แถวที่ไปไกลเท่ากัน (ของจริงคนละก้อน) ไม่ถูกซ่อน", () => {
  const twins = [row(1, "C", "B", "2026-12-21 10:00:00", 10, 1), row(2, "C", "B", "2026-12-21 10:00:00", 10, 1)];
  assert.equal(dropSupersededRows(twins).length, 2);
});

test("คนละรถเข็น ไม่ซ่อน (แบ่งไปรถเข็นอื่นเป็นของจริง)", () => {
  const split = [row(1, "C", "B", "2026-12-21 10:00:00", 10, 1, { ...LEAF }), { ...row(2, "C", "B", "2026-12-21 10:00:00", 10, 1), trolleyId: "1300" }];
  assert.equal(dropSupersededRows(split).length, 2);
});

test("รอบที่ออกพร้อมกันรวมเป็นสลีปใบเดียว น้ำหนักบวกครั้งเดียว", () => {
  const leaves = dropSupersededRows(rows);
  const trips = leaves.map((m, i) => ({ groupKey: `1275#${i}`, trolleyId: "1275", tripStart: 1000 * (i + 1), materials: [m], totalWeight: 0, totalTrayCount: 0 }));
  const merged = mergeTripsByExit(trips);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].materials.length, 3);
  assert.equal(merged[0].totalWeight, 56 + 28 + 7);
  assert.equal(merged[0].totalTrayCount, 7 + 3 + 1);
});
