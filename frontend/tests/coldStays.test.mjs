// รัน: npm test — ห้องที่วัตถุดิบจอด (Sheet/Asset/coldStays.js) + DBS2 ไม่นับเวลาในห้องที่ไม่คุม Delay
import test from "node:test";
import assert from "node:assert/strict";
import { noDcsMinutes, parseColdStays, roomMoveCount, roomStays, staysText } from "../src/component/Sheet/Asset/coldStays.js";
import { getDbs } from "../src/component/Sheet/Asset/dbs.js";
import { calcDBS2Minutes, calcDBS3Minutes, getRemappedRow, isSpecialGroup } from "../src/component/Pack/ReportRawmatNotEditTIME/Asset/delayReportCore.js";

// ห้องเย็นใหญ่ 13:00–15:00: ห้องคุม Delay (11) 13:00–14:00 แล้วย้ายไปห้องไม่คุม (14) 14:00–15:00
const STAYS = JSON.stringify([
  { cs_id: 11, room: "Big A", in: "2026-12-20 13:00:00", out: "2026-12-20 14:00:00", nodcs: 0 },
  { cs_id: 14, room: "Freezer 14", in: "2026-12-20 14:00:00", out: "2026-12-20 15:00:00", nodcs: 1 },
]);
const ROW = {
  rm_group_id: 1, DBS1: "1.00", DBS2: "2.00", DBS3: "1.00", DBS4: "2.00", dest: "บรรจุเสร็จ",
  rmit_date: "2026-12-20 08:00:00", come_cold_date: "2026-12-20 09:00:00", out_cold_date: "2026-12-20 10:00:00",
  cs_come_cold_date: "2026-12-20 13:00:00", cs_out_cold_date: "2026-12-20 15:00:00", sc_pack_date: "2026-12-20 16:00:00",
};

test("parse: JSON text, array, nothing", () => {
  assert.equal(parseColdStays(STAYS).length, 2);
  assert.equal(parseColdStays(JSON.parse(STAYS))[1].nodcs, true);
  assert.deepEqual(parseColdStays(null), []);
  assert.deepEqual(parseColdStays("not json"), []);
});

test("no-DCS minutes are clamped to the round", () => {
  const s = parseColdStays(STAYS);
  assert.equal(noDcsMinutes("2026-12-20 13:00:00", "2026-12-20 15:00:00", s), 60);
  assert.equal(noDcsMinutes("2026-12-20 13:00:00", "2026-12-20 14:30:00", s), 30);
  assert.equal(noDcsMinutes("2026-12-20 09:00:00", "2026-12-20 10:00:00", s), 0); // the small room round
  // a stay still open counts up to the end of the round
  const open = parseColdStays([{ cs_id: 14, in: "2026-12-20 14:00:00", out: null, nodcs: 1 }]);
  assert.equal(noDcsMinutes("2026-12-20 13:00:00", "2026-12-20 14:45:00", open), 45);
  // a double record is not counted twice
  assert.equal(noDcsMinutes("2026-12-20 13:00:00", "2026-12-20 15:00:00", [...s, ...s]), 60);
});

test("DBS2 counts only the rooms that count Delay — both formulas (work table + report / Excel / DocHUB)", () => {
  // small room 60 + large room 120 - 60 in the no-DCS room = 120
  assert.equal(getDbs({ ...ROW, cold_stays: STAYS })[1].minutes, 120);
  const r = { ...ROW, cold_stays: STAYS };
  assert.equal(calcDBS2Minutes(getRemappedRow(r), isSpecialGroup(r)), 120);
  // DBS3 (outside the cold rooms) does not change: 10:00 -> 13:00 + 15:00 -> 16:00
  assert.equal(calcDBS3Minutes(getRemappedRow(r), false), 240);
  // no stays (rows from before the table existed): the whole round, as before
  assert.equal(getDbs(ROW)[1].minutes, 180);
});

test("room text: merged slot changes, moves, no-DCS tag", () => {
  const s = parseColdStays([
    { cs_id: 11, room: "Big A", in: "2026-12-20 13:00:00", out: "2026-12-20 13:30:00", nodcs: 0 },
    { cs_id: 11, room: "Big A", in: "2026-12-20 13:30:00", out: "2026-12-20 14:00:00", nodcs: 0 }, // slot change in the same room
    { cs_id: 14, room: "Freezer 14", in: "2026-12-20 14:00:00", out: null, nodcs: 1 },
  ]);
  assert.equal(roomStays(s).length, 2);
  assert.equal(roomMoveCount(s), 1);
  assert.equal(staysText(s), "Big A 13:00–14:00 → Freezer 14 14:00–ยังอยู่ (ไม่นับ Delay)");
  assert.equal(staysText(parseColdStays([{ cs_id: 11, room: "Big A", in: "2026-12-20 23:00:00", out: "2026-12-21 01:00:00", nodcs: 0 }])), "Big A 23:00–21/12 01:00");
});

test("report remark (F3PFPF67 PDF / Excel / DocHUB): rooms + times the form has no column for", async () => {
  const { reportRemark } = await import("../src/component/Sheet/Asset/fishBatch.js");
  assert.equal(reportRemark({ ...ROW, cold_stays: STAYS, remark_dalay: "รอคิว" }), "รอคิว · ห้องเย็น: Big A 13:00–14:00 → Freezer 14 14:00–15:00 (ไม่นับ Delay)");
  // only a small room, no move: nothing added
  assert.equal(reportRemark({ cold_stays: [{ cs_id: 3, room: "Chill 4", in: "2026-12-20 09:00:00", out: "2026-12-20 10:00:00", nodcs: 0 }] }), "");
  // rows from before the stays were recorded: round 3 + the large-room rounds
  assert.equal(reportRemark({ ...ROW, come_cold_date_three: "2026-12-20 11:00:00", out_cold_date_three: "2026-12-20 11:30:00" }), "ห้องเย็น 3 11:00–11:30, ห้องเย็นใหญ่ 1 13:00–15:00");
});

test("F3PFPF67 Remark cell: one line per room, '→' for a move; tall rows take height from the empty lines", async () => {
  const { reportRemarkLines } = await import("../src/component/Sheet/Asset/fishBatch.js");
  const { paginateByHeight, pageHeights, letterCount } = await import("../src/component/Pack/ReportRawmatNotEditTIME/Asset/remarkLayout.js");
  const stays = JSON.stringify([
    { cs_id: 3, room: "Chill 4", in: "2026-12-20 09:00:00", out: "2026-12-20 10:00:00", nodcs: 0 },
    { cs_id: 11, room: "CHILL 11", in: "2026-12-20 13:00:00", out: "2026-12-20 14:00:00", nodcs: 0 },
    { cs_id: 14, room: "CSR 10", in: "2026-12-20 14:00:00", out: "2026-12-20 15:00:00", nodcs: 1 },
  ]);
  assert.deepEqual(reportRemarkLines({ ...ROW, remark_dalay: "รอคิว", cold_stays: stays }),
    ["รอคิว", "Chill 4 09:00–10:00", "CHILL 11 13:00–14:00", "→ CSR 10 14:00–15:00 (ไม่นับ Delay)"]);
  assert.deepEqual(reportRemarkLines({}), []);
  // 17 lines of 25: normal rows fill one page exactly; a tall row pushes the last rows to the next page
  assert.deepEqual(paginateByHeight(Array(17).fill(25), 17, 425, 13).map((p) => p.length), [17]);
  assert.deepEqual(paginateByHeight([60, ...Array(16).fill(25)], 17, 425, 13).map((p) => p.length), [14, 3]);
  const hs = pageHeights([60, 25], 17, 425, 13);
  assert.equal(hs.length, 17);
  assert.equal(Math.round(hs.reduce((a, h) => a + h, 0)), 425);
  assert.equal(letterCount("ห้องเย็น"), 6);
});

test("ช่องห้องเย็น 1 / 2 ของ F3PFPF67 = รอบห้องเย็นเล็ก + ใหญ่ เรียงตามเวลาเข้า", async () => {
  const { reportColdCols } = await import("../src/component/Pack/ReportRawmatNotEditTIME/Asset/delayReportCore.js");
  const base = { rm_group_id: 1, rmit_date: "2026-12-20 07:00:00", sc_pack_date: "2026-12-20 16:00:00" };
  // ห้องเย็นเล็กรอบเดียว + ห้องเย็นใหญ่รอบเดียว → ห้องเย็น 2 = ห้องเย็นใหญ่
  assert.deepEqual(reportColdCols({ ...base, come_cold_date: "2026-12-20 09:00:00", out_cold_date: "2026-12-20 10:00:00",
    cs_come_cold_date: "2026-12-20 13:00:00", cs_out_cold_date: "2026-12-20 15:00:00" }),
  { B: "2026-12-20 09:00:00", C: "2026-12-20 10:00:00", D: "2026-12-20 13:00:00", E: "2026-12-20 15:00:00" });
  // ห้องเย็นใหญ่เกิดก่อนห้องเย็นเล็ก → ห้องเย็นใหญ่เป็นรอบ 1
  assert.deepEqual(reportColdCols({ ...base, come_cold_date: "2026-12-20 12:00:00", out_cold_date: "2026-12-20 13:00:00",
    cs_come_cold_date: "2026-12-20 08:00:00", cs_out_cold_date: "2026-12-20 09:00:00" }),
  { B: "2026-12-20 08:00:00", C: "2026-12-20 09:00:00", D: "2026-12-20 12:00:00", E: "2026-12-20 13:00:00" });
  // มีแต่ห้องเย็นใหญ่ (ยังไม่ออก) → รอบ 1 ไม่มีเวลาออก, รอบ 2 ว่าง
  assert.deepEqual(reportColdCols({ ...base, cs_come_cold_date: "2026-12-20 08:00:00", cs_out_cold_date: "-" }),
  { B: "2026-12-20 08:00:00", C: null, D: null, E: null });
  // กลุ่มพิเศษ (55) ใช้ค่าเดิมของกลุ่ม
  assert.deepEqual(reportColdCols({ rm_group_id: 55, start_mixed_date: "x", rmit_date: "y", cs_come_cold_date: "2026-12-20 08:00:00" }),
  { B: "x", C: "y", D: null, E: null });
});
