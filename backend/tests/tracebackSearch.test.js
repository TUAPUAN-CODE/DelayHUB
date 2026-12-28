// รัน: node --test backend/tests/*.test.js
// หน้า Traceback: GET /api/traceback/batch-report, /pkg-usage, /ing-usage ตัวจริง — แทนเฉพาะฐานข้อมูลและ MES (WISEUP)
// กันพังซ้ำ: กรองตามผู้ขายไม่มีผล · ใส่แค่วันที่ "ถึง" แล้วถูกทิ้งเงียบๆ · Batch ที่ไม่ขึ้นในตารางไม่บอกเหตุผล · เพดานจำนวน Batch เคมี
const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");

let ran = [];        // [{ q, p }] ทุก query ที่ route ส่งไปฐาน
let answers = [];    // [RegExp, แถว | ฟังก์ชัน(p) | Error] ตัวแรกที่ตรงกับ query
const request = () => {
  const p = {};
  const r = {
    input: (name, a, b) => { assert.ok(!(name in p), `ส่งพารามิเตอร์ @${name} ซ้ำ`); p[name] = b === undefined ? a : b; return r; },
    query: async (text) => {
      const q = text.replace(/\s+/g, " ").trim();
      (q.match(/@[a-z_]\w*/gi) || []).forEach((v) => assert.ok(v.slice(1) in p || v === "@sup", `query ใช้ ${v} แต่ไม่ได้ส่งค่า`));
      ran.push({ q, p: { ...p } });
      const hit = answers.find(([re]) => re.test(q));
      if (hit && hit[1] instanceof Error) throw hit[1];
      return { recordset: hit ? (typeof hit[1] === "function" ? hit[1](p) : hit[1]) : [] };
    },
  };
  return r;
};
const pool = { connected: true, request };
let suppliers = {};  // ชื่อผู้ขาย → Batch · null = ต่อ MES ไม่ได้
const stub = (file, exports) => { const id = require.resolve(file); require.cache[id] = { id, filename: id, loaded: true, exports }; };
stub("../database/db", { connectToDatabase: async () => pool, connectToDatabaseWC: async () => pool });
stub("../routes/Tracebackwiseup", {
  SUPPLIER_MAX_BATCHES: 3, CATALOG: {}, fetchIntakeByBatch: async () => new Map(),
  fetchBatchesOfSupplier: async (name) => { if (!suppliers) throw new Error("connect ETIMEDOUT"); return suppliers[name] || []; },
});

const app = express();
app.use("/api/traceback", require("../routes/Tracebackbatch"));
let server;
test.before(() => new Promise((ok) => { server = app.listen(0, "127.0.0.1", ok); }));
test.after(() => server.close());
const get = async (path, params, use = []) => {
  ran = []; answers = use;
  const quiet = console.error;
  console.error = () => {};
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/traceback/${path}?${new URLSearchParams(params)}`);
    return { status: res.status, ...(await res.json()) };
  } finally { console.error = quiet; }
};
const MAIN = /AS mat_2x|mat_2x/;                 // query หลักของตาราง
const WHY = /AS fits/;                           // query หาเหตุผลของ Batch ที่ไม่ขึ้น
const main = () => ran.find((x) => MAIN.test(x.q) && !WHY.test(x.q));
const ROW = { batch_before: "A1", batch_after: "A1X", mapping_id: 1, weight_RM: 10, line: "Can A", pack_date: "2026-12-16 08:00" };

test("เงื่อนไขที่ค้นไม่ได้ ต้องบอก ไม่ใช่ค้นแบบไม่กรอง (และไม่แตะฐาน)", async () => {
  for (const [params, text] of [
    [{}, /อย่างน้อย 1 อย่าง .*ผู้ขาย/],
    [{ to: "2026-12-16" }, /ใส่แค่วันที่ "ถึง" อย่างเดียวกว้างเกินไป/],
    [{ batch: "A1", from: "2026-12-20", to: "2026-12-01" }, /"จาก" ต้องไม่เกินวันที่ "ถึง"/],
  ]) {
    const r = await get("batch-report", params);
    assert.equal(r.status, 400);
    assert.match(r.error, text);
    assert.equal(ran.length, 0);
  }
  const pkg = await get("pkg-usage", { batch_no: "L1", date_from: "2026-12-20", date_to: "2026-12-01" });
  assert.equal(pkg.status, 400);
  assert.match(pkg.error, /"จาก" ต้องไม่เกินวันที่ "ถึง"/);
});

test("ผู้ขายอย่างเดียวค้นได้ และกรองด้วย Batch ที่ผู้ขายรายนั้นส่ง", async () => {
  suppliers = { "Thai Fish": ["A1", "B2"], Big: ["A1", "B2", "C3"] };
  const r = await get("batch-report", { supplier: "Thai Fish" }, [[MAIN, [ROW]]]);
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.supplier, { batches: 2, capped: false });
  assert.equal(main().p.supp_batches, "A1,B2");
  assert.match(main().q, /AND EXISTS \(SELECT 1 FROM @sup s WHERE s\.b = bt\.batch_before OR s\.b = bt\.batch_after\)/);
  assert.equal((await get("batch-report", { supplier: "Big" }, [[MAIN, [ROW]]])).data.supplier.capped, true);
  // ผู้ขายที่ไม่มีใบรับ = กรองเหลือศูนย์ ไม่ใช่ไม่กรอง
  const none = await get("batch-report", { batch: "A1", supplier: "ไม่มี" });
  assert.deepEqual(none.data.supplier, { batches: 0, capped: false });
  assert.equal(main().p.supp_batches, "");
  assert.match(main().q, /EXISTS \(SELECT 1 FROM @sup/);
  // ไม่ใส่ผู้ขาย: query เดิม ไม่มีส่วนนี้
  const plain = await get("batch-report", { batch: "A1" }, [[MAIN, [ROW]]]);
  assert.ok(!/@sup|RECOMPILE/.test(main().q));
  assert.equal(plain.data.supplier, undefined);
});

test("ต่อ MES ไม่ได้ตอนกรองผู้ขาย: แจ้ง ไม่คืนผลที่ไม่ได้กรอง", async () => {
  suppliers = null;
  const r = await get("batch-report", { batch: "A1", supplier: "Thai Fish" }, [[MAIN, [ROW]]]);
  assert.equal(r.status, 503);
  assert.match(r.error, /กรองตามผู้ขายไม่ได้/);
  assert.equal(ran.length, 0);
  suppliers = {};
});

test('วันที่: ใส่แค่ "ถึง" = ทุกวันจนถึงวันนั้น · แค่ "จาก" = วันนั้นวันเดียว', async () => {
  await get("batch-report", { batch: "A1", to: "2026-12-16" });
  assert.deepEqual([main().p.has_range, main().p.from.getTime(), main().p.to.toISOString().slice(0, 10)], [1, 0, "2026-12-16"]);
  await get("batch-report", { batch: "A1", from: "2026-12-16" });
  assert.deepEqual([main().p.has_range, main().p.from.toISOString().slice(0, 10), main().p.to.toISOString().slice(0, 10)], [1, "2026-12-16", "2026-12-16"]);
  await get("batch-report", { batch: "A1" });
  assert.equal(main().p.has_range, 0);
  await get("pkg-usage", { batch_no: "L1", date_to: "2026-12-16" });
  assert.match(ran[0].q, /r\.report_date <= @d_to/);
  assert.ok(!("d_from" in ran[0].p));
});

test("Batch ที่ค้นหาแต่ไม่ขึ้นในตาราง: บอกเหตุผลครบทุกตัว", async () => {
  const why = (batch, mapping_id, x = {}) => ({ batch_before: batch, batch_after: `${batch}X`, mapping_id, weight_RM: 10, pack_day: null, fits: 1, ...x });
  const found = [
    why("WIP1", 10), why("WIP1", 11), why("WIP1", 11, { batch_after: "WIP1Y" }),                  // รายการเดียวมี 2 คู่ Batch = นับครั้งเดียว
    why("ZERO1", 20, { weight_RM: 0 }),
    why("OLD1", 30, { pack_day: "2026-12-01" }), why("OLD1", 31, { pack_day: "2025-11-03" }),
    why("LINE1", 40, { fits: 0, pack_day: "2026-12-16" }),
  ];
  const ask = { batch: "a1 wip1,zero1 old1 line1 nope", from: "2026-12-16", to: "2026-12-31", line: "Can A" };
  const r = await get("batch-report", ask, [[WHY, found], [MAIN, [ROW]]]);
  const by = Object.fromEntries(r.data.missing.map((m) => [m.batch, m]));
  assert.deepEqual(Object.keys(by), ["WIP1", "ZERO1", "OLD1", "LINE1", "NOPE"]);                    // A1 มีในตารางแล้ว จึงไม่อยู่ในนี้
  const zero = { unpacked: 0, packed: 0, other_day: 0, other: 0, zero: 0, first: null, last: null };
  assert.deepEqual(by.WIP1, { batch: "WIP1", total: 2, ...zero, unpacked: 2 });
  assert.deepEqual(by.ZERO1, { batch: "ZERO1", total: 1, ...zero, zero: 1 });
  assert.deepEqual(by.OLD1, { batch: "OLD1", total: 2, ...zero, other_day: 2, first: "2025-11-03", last: "2026-12-01" });
  assert.deepEqual(by.LINE1, { batch: "LINE1", total: 1, ...zero, other: 1 });
  assert.deepEqual(by.NOPE, { batch: "NOPE", total: 0, ...zero });
  assert.equal(ran.find((x) => WHY.test(x.q)).p.b0, "WIP1");
  // ขึ้นครบทุกตัว = ไม่ต้องถามฐานเพิ่ม
  assert.deepEqual((await get("batch-report", { batch: "A1X" }, [[MAIN, [ROW]]])).data.missing, []);
  assert.ok(!ran.some((x) => WHY.test(x.q)));
  // แถวน้ำหนัก 0 ตารางไม่แสดง จึงถือว่าไม่ขึ้น
  const hidden = await get("batch-report", { batch: "A1", pack_status: "all" }, [[WHY, [why("A1", 1, { weight_RM: 0 })]], [MAIN, [{ ...ROW, weight_RM: 0 }]]]);
  assert.deepEqual(hidden.data.missing, [{ batch: "A1", total: 1, ...zero, zero: 1 }]);
  // หาเหตุผลไม่สำเร็จ ผลค้นหายังต้องขึ้น
  const broken = await get("batch-report", { batch: "A1 WIP1" }, [[WHY, new Error("timeout")], [MAIN, [ROW]]]);
  assert.deepEqual([broken.status, broken.data.rows.length, broken.data.missing, broken.data.errors.missing], [200, 1, [], "timeout"]);
});

test("อ่าน WO ไม่สำเร็จ: ผลค้นหายังขึ้น และแจ้งใน errors.wo", async () => {
  const r = await get("batch-report", { batch: "A1" }, [[/HistoryIngredientWO/, new Error("Invalid object name")], [MAIN, [ROW]]]);
  assert.deepEqual([r.status, r.data.rows.length, r.data.errors.wo], [200, 1, "Invalid object name"]);
});

test("บรรจุภัณฑ์: ไม่พบในเอกสารที่เสร็จแล้ว = บอกจำนวนเอกสารที่ยังดำเนินการอยู่ ด้วยเงื่อนไขเดียวกัน", async () => {
  const r = await get("pkg-usage", { batch_no: "L1", material_no: "PK1", line: "Can A", date_from: "2026-12-16" }, [[/r\.status <> 'done'/, [{ n: 2 }]]]);
  assert.deepEqual([r.data.reports, r.data.open_docs], [[], 2]);
  const [done, open] = ran.map((x) => x.q.replace(/^.* WHERE r\.status (=|<>) 'done' AND /, "").replace(/ ORDER BY.*$/, ""));
  assert.equal(done, open);
  assert.deepEqual(ran[0].p, ran[1].p);
});

test("เคมี: รับ 50 Batch เท่าช่องค้นหา · รหัสที่ไม่ใช่รูปแบบ Batch เคมีอยู่ใน missing ไม่หายเงียบๆ", async () => {
  const codes = Array.from({ length: 48 }, (_, i) => `CH${i + 10}`);
  const r = await get("ing-usage", { batch: [...codes, "X", "ก"].join(" ") }, [[/TunaPackingIngredientBatches/, [{ BatchNo: "CH10", WONo: "WO-1", BasketList: "1" }]]]);
  assert.equal(r.status, 200);
  assert.equal(r.data.batches.length, 50);
  assert.equal(Object.values(ran[0].p).filter((v) => /^CH\d+$/.test(v)).length, 48);
  assert.deepEqual(r.data.missing, [...codes.slice(1), "X", "ก"]);
  const none = await get("ing-usage", { batch: "ก" });
  assert.deepEqual([none.status, none.data.missing, ran.length], [200, ["ก"], 0]);
  assert.equal((await get("ing-usage", { batch: " , " })).status, 400);
});
