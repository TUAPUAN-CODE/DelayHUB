// ห้องที่วัตถุดิบจอดในห้องเย็น (ตาราง ColdRoomStay + trigger บน Slot: migrations/auto/018_cold_room_stay.sql)
// - ensureColdRoomStay(pool): สร้างตาราง / trigger ครั้งแรกที่ใช้ (ไม่ต้องรอ dbTuning — อาจปิดด้วย DB_TUNING=off) · ไม่ throw: ล้มเหลว = ลองใหม่ใน 10 นาที
//   ระหว่างนั้น query ทั้งหลายไม่อ่านตารางนี้ (staysColumnSql คืน "") → DBS2 คิดแบบเดิม
// - staysColumnSql(alias): คอลัมน์ cold_stays (JSON: [{ cs_id, room, in, out, nodcs }]) ของรายการ alias.mapping_id
const fs = require("fs");
const sql = require("mssql");
const path = require("path");
const { NO_DCS_CS_IDS } = require("./noDcsRooms");
const { splitBatches } = require("./dbTuning");

const SCRIPT = path.join(__dirname, "..", "migrations", "auto", "018_cold_room_stay.sql");
const ALREADY_THERE = new Set([2714, 1913]); // another worker made it meanwhile
const RETRY_MS = 10 * 60 * 1000;

// ห้องของ /coldStorage (cs_id 1-8) ไม่มีชื่อในตาราง ColdStorage — ชื่อเดียวกับ ROOM_NAMES ของ flow/coldApi.js
const roomCase = (col) => `CASE ${col} WHEN 1 THEN N'CSR 3' WHEN 2 THEN N'Chill 2' WHEN 3 THEN N'Chill 4' WHEN 4 THEN N'Chill 5' WHEN 5 THEN N'Chill 6' WHEN 6 THEN N'4C' WHEN 7 THEN N'Ante' WHEN 8 THEN N'LargeRoom' END`;

let ready = false;
let pending = null;
let retryAt = 0;

const ensureColdRoomStay = (pool) => {
  if (ready) return Promise.resolve(true);
  if (pending) return pending;
  if (Date.now() < retryAt || !pool) return Promise.resolve(false);
  pending = (async () => {
    try {
      // CREATE TRIGGER needs a short schema lock on Slot: wait at most 5 s for the transactions in flight, never queue the production line behind it
      for (const batch of splitBatches(fs.readFileSync(SCRIPT, "utf8"))) {
        try {
          // (the setting stays on the pooled connection: put it back in the same request, also when the batch fails)
          await pool.request().query(`SET LOCK_TIMEOUT 5000;\nBEGIN TRY\n${batch}\nEND TRY\nBEGIN CATCH\n    SET LOCK_TIMEOUT -1;\n    THROW;\nEND CATCH;\nSET LOCK_TIMEOUT -1;`);
        } catch (err) {
          if (!ALREADY_THERE.has(err?.number)) throw err;
        }
      }
      const r = await pool.request().query("SELECT CASE WHEN OBJECT_ID(N'dbo.ColdRoomStay', N'U') IS NOT NULL THEN 1 ELSE 0 END AS ok");
      ready = r.recordset[0]?.ok === 1;
      if (!ready) retryAt = Date.now() + RETRY_MS;
      return ready;
    } catch (err) {
      console.error("❌ [coldRoomStay] create table / trigger failed (retry in 10 min):", err.message);
      retryAt = Date.now() + RETRY_MS;
      return false;
    } finally {
      pending = null;
    }
  })();
  return pending;
};

/** `, (...) AS cold_stays` for the rows of `alias` (a TrolleyRMMapping alias), or "" while the table is not there */
const staysColumnSql = (alias) => (ready ? `,
      (SELECT st.cs_id, COALESCE(cst.cs_name, ${roomCase("st.cs_id")}) AS room,
              CONVERT(VARCHAR(19), st.in_at, 120) AS [in], CONVERT(VARCHAR(19), st.out_at, 120) AS [out],
              CASE WHEN st.cs_id IN (${NO_DCS_CS_IDS.join(",")}) THEN 1 ELSE 0 END AS nodcs
       FROM ColdRoomStay st WITH (NOLOCK)
       LEFT JOIN ColdStorage cst WITH (NOLOCK) ON cst.cs_id = st.cs_id
       WHERE st.mapping_id = ${alias}.mapping_id
       ORDER BY st.in_at, st.stay_id
       FOR JSON PATH) AS cold_stays` : "");

/** stays of one mapping as JSON text (same shape as the cold_stays column), or null — never throws (the slip prints without it) */
const fetchStaysJson = async (pool, mappingId) => {
  try {
    const id = parseInt(mappingId, 10);
    if (!Number.isInteger(id) || id <= 0 || !(await ensureColdRoomStay(pool))) return null;
    const r = await pool.request().input("mapping_id", sql.Int, id).query(`SELECT x.mapping_id${staysColumnSql("x")} FROM (SELECT @mapping_id AS mapping_id) x`);
    return r.recordset[0]?.cold_stays ?? null;
  } catch (err) {
    console.error("❌ [coldRoomStay] read stays failed:", err.message);
    return null;
  }
};

module.exports = { ensureColdRoomStay, staysColumnSql, fetchStaysJson, roomCase, isReady: () => ready };
