// รัน: npm test — หน้า Traceback (/sup/Traceback): ลำดับของตาราง, เหตุผลที่ Batch ไม่ขึ้น, เอกสารรับเข้า (MES) ให้ครบหรือบอกว่าขาดอะไร, เพดานจำนวนรหัส
import test from "node:test";
import assert from "node:assert/strict";
import { hiddenByStatus, mesNotes, missingLine, missingList, reportNotes, sortGroups, startingBatches, woText } from "../src/component/Supervisor/Traceback/Asset/batchReportCore.js";
import { loadMes, MES_MAX_BATCHES, MES_PER_CALL } from "../src/component/Supervisor/Traceback/Asset/mesLoad.js";
import { BACK_SORT_OPTIONS, MAX_CODES, defaultSort, droppedCodes, makeForm, removeCode, splitCodes, traceCodes, unusedConditions } from "../src/component/Supervisor/Traceback/Asset/traceForm.js";

/* ── เรียงลำดับผลลัพธ์ ── */
const group = (x) => ({ batch: "", batch_2x: "", mat: "", mat_2x: "", product_code: "", doc_no: "", line: "", day: "", first: "", last: "", ids: new Map([[1, 10]]), ...x });
const G = [
  group({ batch: "B2", batch_2x: "B2X", mat: "M1", mat_2x: "2A", product_code: "PC10", doc_no: "D-2", line: "Can A", day: "2026-12-16", first: "2026-12-16 08:00", last: "2026-12-16 09:00", ids: new Map([[1, 5], [2, 5]]) }),
  group({ batch: "A1", batch_2x: "A1X", mat: "M2", product_code: "PC2", doc_no: "D-10", line: "Can B", day: "2026-12-18", first: "2026-12-18 08:00", last: "2026-12-18 08:00", ids: new Map([[3, 50]]) }),
  group({ batch: "A1", batch_2x: "A1X", mat: "M1", mat_2x: "2B", product_code: "PC2", doc_no: "D-1", line: "Can A", day: "2026-12-17", first: "2026-12-17 08:00", last: "2026-12-17 21:00", ids: new Map([[4, 30]]) }),
  group({ batch: "C3", batch_2x: "", mat: "M3", ids: new Map([[5, 40]]) }),   // ยังไม่บรรจุ ไม่มีเอกสาร / Code
];
const names = (list) => list.map((g) => `${g.batch}/${g.mat}`).join(" ");

test("เริ่มต้น = ตามลำดับ Batch ที่ค้นหา แล้ววันล่าสุดก่อน — ลำดับเดิมของตารางก่อนมีช่องเรียง", () => {
  assert.equal(defaultSort("backward"), "search");
  assert.equal(BACK_SORT_OPTIONS[0].value, "search");
  assert.equal(names(sortGroups(G, ["B2X", "A1"])), "B2/M1 A1/M2 A1/M1 C3/M3");
  assert.equal(names(sortGroups(G, [])), "A1/M2 A1/M1 B2/M1 C3/M3");
  // สูตรเดิมของ buildReport (ก่อนแก้) ให้ผลเดียวกันทุกแถว กับข้อมูลสุ่ม 400 ชุด
  const old = (codes) => (a, b) => {
    const rank = (x) => { const i = codes.indexOf(x.batch); const j = codes.indexOf(x.batch_2x); return Math.min(i < 0 ? 999 : i, j < 0 ? 999 : j); };
    return rank(a) - rank(b) || a.batch.localeCompare(b.batch) || (b.day || "").localeCompare(a.day || "") || a.line.localeCompare(b.line) || a.doc_no.localeCompare(b.doc_no) || a.mat.localeCompare(b.mat);
  };
  let seed = 7;
  const pick = (list) => { seed = (seed * 1103515245 + 12345) % 2147483648; return list[seed % list.length]; };
  for (let k = 0; k < 400; k += 1) {
    const list = Array.from({ length: 12 }, () => {
      const batch = pick(["A1", "B2", "C3", "ก1", ""]);
      return group({ batch, batch_2x: batch && `${batch}X`, day: pick(["2026-12-16", "2026-12-17", ""]), line: pick(["Can A", "Can B"]), doc_no: pick(["D-1", "D-10", "D-2"]), mat: pick(["M1", "M2"]) });
    });
    const codes = [pick(["C3", "B2X"]), pick(["A1", "ZZ"])];
    assert.deepEqual(sortGroups(list, codes), [...list].sort(old(codes)));
  }
});

test("ทุกตัวเลือกเรียงจริง ค่าว่างอยู่ท้ายเสมอ และไม่แก้ลำดับของข้อมูลต้นทาง", () => {
  const by = (sort) => names(sortGroups(G, ["B2"], sort));
  assert.equal(by("pack_date_desc"), "A1/M2 A1/M1 B2/M1 C3/M3");
  assert.equal(by("pack_date_asc"), "B2/M1 A1/M1 A1/M2 C3/M3");
  assert.equal(by("weight_desc"), "A1/M2 C3/M3 A1/M1 B2/M1");
  assert.equal(by("doc_no_asc"), "A1/M1 B2/M1 A1/M2 C3/M3");   // D-1, D-2, D-10 (เทียบเป็นตัวเลข)
  assert.equal(by("doc_no_desc"), "A1/M2 B2/M1 A1/M1 C3/M3");
  assert.equal(by("code_asc"), "A1/M2 A1/M1 B2/M1 C3/M3");     // PC2, PC10
  assert.equal(by("batch_asc"), "A1/M2 A1/M1 B2/M1 C3/M3");
  assert.equal(by("batch_desc"), "C3/M3 B2/M1 A1/M2 A1/M1");
  assert.equal(by("mat_2x_asc"), "B2/M1 A1/M1 A1/M2 C3/M3");
  assert.equal(by("mat_2x_desc"), "A1/M1 B2/M1 A1/M2 C3/M3");
  assert.equal(by("batch_2x_asc"), "A1/M2 A1/M1 B2/M1 C3/M3");
  assert.equal(by("batch_2x_desc"), "B2/M1 A1/M2 A1/M1 C3/M3");
  assert.equal(by("ไม่รู้จัก"), by("search"));
  assert.equal(names(G), "B2/M1 A1/M2 A1/M1 C3/M3");
  // ไม่มีตัวเลือกที่เลือกแล้วไม่เกิดอะไร: ทุกตัวต้องมีผลเมื่อค่าของสองแถวต่างกัน
  const two = [group({ batch: "A", batch_2x: "Z", mat_2x: "1", product_code: "1", doc_no: "1", first: "2026-01-01", last: "2026-01-01" }), group({ batch: "B", batch_2x: "Y", mat_2x: "2", product_code: "2", doc_no: "2", first: "2026-01-02", last: "2026-01-02", ids: new Map([[9, 99]]) })];
  BACK_SORT_OPTIONS.slice(1).forEach(({ value }) => {
    const order = [["A", "B"], ["B", "A"]].map((codes) => sortGroups(two, codes, value).map((g) => g.batch).join(""));
    assert.equal(order[0], order[1], `${value} ต้องเรียงตามค่าของมัน ไม่ใช่ตามลำดับที่ค้นหา`);
  });
});

test("Batch ที่ส่งไปถาม MES ไม่ขึ้นกับช่องเรียงลำดับ และไม่รวมแถวน้ำหนัก 0", () => {
  const rows = [{ batch_before: "B2", batch_after: "B2X", weight_RM: 5 }, { batch_before: "A1", batch_after: "A1X", weight_RM: 0 }, { batch_before: "A1", batch_after: "A1Y", weight_RM: 7 }, { batch_before: "Z9", batch_after: "Z9X", weight_RM: 0 }, { batch_before: null, batch_after: "Q", weight_RM: 3 }];
  assert.deepEqual(startingBatches(rows, []), ["A1", "B2"]);
  assert.deepEqual(startingBatches(rows, ["B2X", "A1"]), ["B2", "A1"]);
  assert.deepEqual(startingBatches(undefined, ["A1"]), []);
});

/* ── เหตุผลที่ Batch ไม่ขึ้นในตาราง ── */
const lost = (x) => ({ batch: "A1", total: 0, unpacked: 0, packed: 0, other_day: 0, other: 0, zero: 0, first: null, last: null, ...x });
test("เหตุผลของ Batch ที่ค้นหาแต่ไม่มีในตาราง", () => {
  const why = (x) => missingList([lost(x)])[0]?.why;
  assert.equal(why({}), "ไม่มี Batch นี้ใน PFCM");
  assert.equal(why({ total: 2, unpacked: 2 }), "ยังไม่บรรจุเสร็จ 2 รายการ");
  assert.equal(why({ total: 1, packed: 1 }), "บรรจุเสร็จแล้ว 1 รายการ");
  assert.equal(why({ total: 3, zero: 3 }), "น้ำหนักเป็น 0 ทั้งหมด 3 รายการ");
  assert.equal(why({ total: 1, other_day: 1, first: "2025-11-03", last: "2025-11-03" }), "บรรจุเสร็จวันอื่น 1 รายการ (03/11/2568)");
  // แถวน้ำหนัก 0 ที่เหลือจากการแยกล็อตตอนยืนยันบรรจุ ไม่ใช่เหตุผลเมื่อมีเหตุผลจริงอยู่แล้ว
  assert.equal(why({ total: 5, unpacked: 1, other_day: 2, other: 1, zero: 1, first: "2026-12-01", last: "2026-12-09" }), "ยังไม่บรรจุเสร็จ 1 รายการ · บรรจุเสร็จวันอื่น 2 รายการ (01/12/2569 - 09/12/2569) · ไม่ตรงกับเงื่อนไขอื่นที่ใส่ 1 รายการ");
  assert.equal(why({ total: 1 }), undefined);                         // ไม่รู้เหตุผล = ไม่เดา
  assert.deepEqual(missingList(undefined), []);
  assert.equal(missingLine([lost({}), lost({ batch: "B2", total: 1, unpacked: 1 })]), "Batch ที่ค้นหาแต่ไม่มีในตาราง (2): A1 = ไม่มี Batch นี้ใน PFCM | B2 = ยังไม่บรรจุเสร็จ 1 รายการ");
  assert.equal(missingLine([]), "");
  assert.deepEqual(hiddenByStatus([lost({}), lost({ batch: "B2", total: 1, unpacked: 1 }), lost({ batch: "C3", total: 1, zero: 1 })]).map((m) => m.batch), ["B2"]);
});

test("อ่าน WO ไม่สำเร็จ ต้องไม่เหมือนไม่ได้กรอก", () => {
  assert.equal(woText({ wos: [{ wo_no: "WO-1" }, { wo_no: "WO-2" }], wo_error: false }), "WO-1, WO-2");
  assert.equal(woText({ wos: [], wo_error: false }), "—");
  assert.equal(woText({ wos: [], wo_error: true }), "อ่านไม่สำเร็จ");
});

test("ทุกส่วนที่อ่านไม่ได้ / ถูกตัด ต้องมีข้อความ", () => {
  assert.deepEqual(reportNotes({ errors: {} }), { warn: [], bad: [] });
  assert.deepEqual(reportNotes(null), { warn: [], bad: [] });
  const n = reportNotes({ capped: true, supplier: { batches: 8000, capped: true }, errors: { delay: "x", packaging: "y", wo: "z", missing: "w" } });
  assert.equal(n.warn.length, 2);
  assert.match(n.warn[1], /8000 Batch/);
  assert.deepEqual(n.bad, ["โหลดรายงาน Delay ไม่สำเร็จ: x", "โหลดรายงานบรรจุภัณฑ์ไม่สำเร็จ: y", "อ่าน WO ส่วนผสม / เคมี ไม่สำเร็จ: z", "หาเหตุผลที่บาง Batch ไม่ขึ้นในตารางไม่สำเร็จ: w"]);
});

/* ── เอกสารรับเข้า (MES) ── */
/** MES จำลอง: ล็อตของแต่ละ Batch, ตอบไม่เกิน limit ล็อตใหม่สุดต่อคำขอ (เหมือน /api/mesdoc/by-batch) + บันทึกว่ายิงซ้อนกันกี่คำขอ */
const fakeMes = (lotsOf, { limit = 200, failAt = 0 } = {}) => {
  const log = { calls: [], now: 0, most: 0 };
  const get = async (part) => {
    log.calls.push(part); log.now += 1; log.most = Math.max(log.most, log.now);
    await new Promise((ok) => setTimeout(ok, 1));
    log.now -= 1;
    if (failAt && log.calls.length >= failAt) throw new Error("timeout");
    assert.ok(part.length <= MES_PER_CALL);
    const lots = part.flatMap((b) => (lotsOf[b] || []).map((id) => ({ InspectionLotID: id, Batch: b }))).sort((a, b) => b.InspectionLotID - a.InspectionLotID);
    const kept = lots.slice(0, limit);
    return { capped: lots.length > limit, data: { lots: kept, features: kept.flatMap((l) => [{ InspectionLotID: l.InspectionLotID, n: 1 }, { InspectionLotID: l.InspectionLotID, n: 2 }]) } };
  };
  return { get, log };
};
const many = (n) => Array.from({ length: n }, (_, i) => `B${String(i + 1).padStart(3, "0")}`);

test("MES มากกว่า 30 Batch: ได้ครบทุก Batch ทีละ 30 ต่อกัน ไม่ยิงซ้อน", async () => {
  const codes = many(75);
  const { get, log } = fakeMes(Object.fromEntries(codes.map((b, i) => [b, [i + 1, 1000 + i]])));
  const seen = [];
  const r = await loadMes(codes, get, { onProgress: (done, total) => seen.push(`${done}/${total}`) });
  assert.deepEqual(log.calls.map((c) => c.length), [30, 30, 15]);
  assert.equal(log.most, 1);
  assert.deepEqual(seen, ["30/75", "60/75", "75/75"]);
  assert.equal(r.data.lots.length, 150);
  assert.equal(r.data.features.length, 300);
  assert.deepEqual([r.error, r.skipped, r.capped], ["", [], []]);
  assert.deepEqual(r.data.lots.map((l) => l.InspectionLotID), r.data.lots.map((l) => l.InspectionLotID).sort((a, b) => b - a));   // ใหม่สุดก่อน เหมือนคำขอเดียว
  assert.deepEqual(r.data.features.slice(0, 2), [{ InspectionLotID: 1074, n: 1 }, { InspectionLotID: 1074, n: 2 }]);            // ลำดับผลตรวจในล็อตคงเดิม
  assert.deepEqual(mesNotes(r), []);
});

test("MES ล็อตเกินเพดานของคำขอ: แบ่งครึ่งจนครบ · Batch เดียวที่ยังเกิน = แจ้งชื่อ", async () => {
  const codes = many(8);
  const lotsOf = Object.fromEntries(codes.map((b, i) => [b, [i * 10 + 1, i * 10 + 2, i * 10 + 3]]));
  lotsOf.B003 = Array.from({ length: 9 }, (_, i) => 500 + i);          // เกิน limit 7 แม้ถามตัวเดียว
  const { get } = fakeMes(lotsOf, { limit: 7 });
  const r = await loadMes(codes, get);
  assert.equal(r.data.lots.length, 7 * 3 + 7);
  assert.equal(new Set(r.data.lots.map((l) => l.InspectionLotID)).size, r.data.lots.length);
  assert.equal(r.data.features.length, r.data.lots.length * 2);
  assert.deepEqual([r.done, r.total, r.capped], [8, 8, ["B003"]]);
  assert.match(mesNotes(r)[0], /ล็อตล่าสุดส่วนแรกของ Batch B003/);
});

test("MES ล่ม: ไม่ใช่ 0 ฉบับเงียบๆ — เก็บที่ได้แล้ว และบอกว่าขาด", async () => {
  const codes = many(75);
  const lotsOf = Object.fromEntries(codes.map((b, i) => [b, [i + 1]]));
  const part = await loadMes(codes, fakeMes(lotsOf, { failAt: 2 }).get);
  assert.deepEqual([part.data.lots.length, part.done, part.total, part.error], [30, 30, 75, "timeout"]);
  assert.equal(mesNotes(part)[0], "เอกสารรับเข้า (MES) ไม่ครบ ได้ 30 จาก 75 Batch: timeout");
  const none = await loadMes(codes, async () => { const e = new Error("Request failed with status code 503"); e.response = { data: { error: "เชื่อมต่อ MES ไม่ได้" } }; throw e; });
  assert.deepEqual([none.data.lots.length, none.done], [0, 0]);
  assert.equal(mesNotes(none)[0], "ไม่มีเอกสารรับเข้า (MES) เพราะโหลดไม่สำเร็จ: เชื่อมต่อ MES ไม่ได้");
  assert.deepEqual(mesNotes(null), []);
});

test("MES: เกินเพดานต่อรายงาน = แจ้งจำนวนที่ยังไม่ได้ค้น · รหัสที่ MES ไม่รู้จักไม่ถูกส่ง · ซ้ำส่งครั้งเดียว", async () => {
  const codes = many(MES_MAX_BATCHES + 12);
  const { get, log } = fakeMes({});
  const r = await loadMes([...codes, "B001", "กขค", "A B", ""], get);
  assert.equal(log.calls.flat().length, MES_MAX_BATCHES);
  assert.equal(r.skipped.length, 12);
  assert.match(mesNotes(r)[0], new RegExp(`${MES_MAX_BATCHES} Batch แรก ยังไม่ได้ค้นอีก 12 Batch`));
  const nothing = await loadMes(["กขค"], async () => assert.fail("ไม่มีรหัสที่ถามได้ ต้องไม่ยิงคำขอ"));
  assert.deepEqual([nothing.data.lots, nothing.total, nothing.error], [[], 0, ""]);
});

test("MES: ค้นหาใหม่ระหว่างโหลด = เลิกทันที ไม่คืนผลเก่า", async () => {
  const codes = many(90);
  const { get, log } = fakeMes({});
  let stop = false;
  const r = await loadMes(codes, get, { onProgress: () => { stop = true; }, isStopped: () => stop });
  assert.equal(r, null);
  assert.equal(log.calls.length, 2);
});

/* ── ช่องค้นหา ── */
test("เกิน 50 รหัส: ค้นได้ 50 ตัวแรก ที่เหลือแสดงให้เห็น และการลบ 1 ตัวไม่ทำตัวที่เกินหาย", () => {
  const codes = many(53);
  const text = codes.join("\n").toLowerCase();
  assert.equal(MAX_CODES, 50);
  assert.deepEqual(splitCodes(text), codes.slice(0, 50));
  assert.deepEqual(traceCodes({ trace: text }), codes.slice(0, 50));
  assert.deepEqual(droppedCodes(text), ["B051", "B052", "B053"]);
  const less = removeCode(text, "B002");
  assert.deepEqual(droppedCodes(less), ["B052", "B053"]);
  assert.equal(splitCodes(less).at(-1), "B051");
  assert.deepEqual(droppedCodes("a b a, b"), []);
  assert.deepEqual([splitCodes(null), droppedCodes(undefined)], [[], []]);
});

test("แท็บที่ไม่ได้ใช้เงื่อนไขที่ใส่ไว้ ต้องบอก", () => {
  const f = { ...makeForm("backward"), trace: "A1", mat: "M1", supplier: "S", doc_no: "D-1", from: "2026-12-16", pack_status: "all" };
  assert.deepEqual(unusedConditions(f, "report"), []);
  assert.deepEqual(unusedConditions(f, "pkgusage"), ["เลขเอกสาร (doc_no)", "ผู้ขาย / ซัพพลายเออร์", "สถานะวัตถุดิบที่แสดง"]);
  assert.deepEqual(unusedConditions(f, "ingusage"), ["เลขเอกสาร (doc_no)", "รหัสวัตถุดิบ (Mat)", "ผู้ขาย / ซัพพลายเออร์", "สถานะวัตถุดิบที่แสดง", "วันที่บรรจุ"]);
  assert.deepEqual(unusedConditions(makeForm("backward"), "ingusage"), []);
  assert.deepEqual(unusedConditions({ ...makeForm("backward"), to: "2026-12-16" }, "ingusage"), ["วันที่บรรจุ"]);
  assert.deepEqual(unusedConditions({ ...makeForm("backward"), single: true, to: "2026-12-16" }, "ingusage"), []);   // วันเดียว: ช่อง "ถึง" ไม่แสดง
});
