// รายการ QC Check ของวัตถุดิบในห้องเย็น สำหรับแดชบอร์ด "Delay Cold Storage" ของ DocHUB (GET /api/export/cold-qc) — อ่านอย่างเดียว
// DCS = เวลาที่อยู่ในห้องเย็นรวมทุกรอบ (สูตรเดียวกับ DBS2 ของหน้าเว็บ: delayReportCore.insideColdMinutes) — รอบที่ยังไม่ออกนับถึงตอนนี้
// ส่งรายการที่ถูกลบมาด้วย (record_status) เพื่อให้ปลายทางซ่อนรายการที่เคยดึงไปแล้ว
const sql = require("mssql");
const { COLD_OVERRIDE_GROUPS, COLD_OVERRIDE_CS_IDS, COLD_OVERRIDE_HOURS } = require("./coldStandard");
const { loadMods } = require("./delayExport");
const { staysColumnSql, roomCase } = require("./coldRoomStay");

// ห้องของ /coldStorage (cs_id 1-8) ไม่มีชื่อในตาราง ColdStorage — ชื่อเดียวกับ ROOM_NAMES ของ flow/coldApi.js
const ROOM_CASE = roomCase("c.cs_id");
const COLD_PAIRS = ["", "_two", "_three"].map((n) => [`come_cold_date${n}`, `out_cold_date${n}`])
  .concat(["", "_two", "_three", "_four"].map((n) => [`cs_come_cold_date${n}`, `cs_out_cold_date${n}`]));
const COLD_COLS = COLD_PAIRS.flat();

// cold_stays (lib/coldRoomStay.js, only once its table is there): DCS without the time in rooms that do not count Delay
const buildSql = () => `
  SELECT TOP (50000)
      c.qc_check_id, c.mapping_id, c.tro_id, c.username,
      CONVERT(VARCHAR(10), c.created_at, 120) AS check_date,
      CONVERT(VARCHAR(19), c.created_at, 120) AS checked_at,
      CASE WHEN c.deleted_at IS NULL THEN 0 ELSE 1 END AS is_deleted,
      q.reason_name,
      COALESCE(cs.cs_name, ${ROOM_CASE}) AS room,
      rm.mat, rm.mat_name, p.doc_no, rmm.rmm_line_name, rmm.weight_RM,
      COALESCE(NULLIF(b.batch_after, N''), NULLIF(CAST(rmm.production_batch AS NVARCHAR(200)), N''), NULLIF(CAST(rmf.batch AS NVARCHAR(200)), N'')) AS batch,
      CASE WHEN rmg.rm_group_id IN (${COLD_OVERRIDE_GROUPS.join(",")}) AND c.cs_id IN (${COLD_OVERRIDE_CS_IDS.join(",")}) THEN ${COLD_OVERRIDE_HOURS} ELSE rmg.cold END AS std_cold,
      CASE WHEN EXISTS (SELECT 1 FROM Slot s WITH (NOLOCK) WHERE s.tro_id = rmm.tro_id) THEN 1 ELSE 0 END AS in_cold,
      ${COLD_COLS.map((col) => `CONVERT(VARCHAR(19), h.${col}, 120) AS ${col}`).join(", ")}${staysColumnSql("rmm")}
  FROM ColdQcCheck c WITH (NOLOCK)
  JOIN ColdQcReason q WITH (NOLOCK) ON q.reason_id = c.reason_id
  LEFT JOIN TrolleyRMMapping rmm WITH (NOLOCK) ON rmm.mapping_id = c.mapping_id
  LEFT JOIN RMForProd rmf WITH (NOLOCK) ON rmf.rmfp_id = rmm.rmfp_id
  LEFT JOIN ProdRawMat pr WITH (NOLOCK) ON pr.prod_rm_id = rmm.tro_production_id
  LEFT JOIN RawMat rm WITH (NOLOCK) ON rm.mat = pr.mat
  LEFT JOIN Production p WITH (NOLOCK) ON p.prod_id = pr.prod_id
  LEFT JOIN RawMatGroup rmg WITH (NOLOCK) ON rmg.rm_group_id = rmf.rm_group_id
  LEFT JOIN ColdStorage cs WITH (NOLOCK) ON cs.cs_id = c.cs_id
  OUTER APPLY (SELECT STRING_AGG(bb.batch_after, ', ') AS batch_after FROM Batch bb WITH (NOLOCK) WHERE bb.mapping_id = c.mapping_id) b
  OUTER APPLY (SELECT TOP 1 ${COLD_COLS.map((col) => `hh.${col}`).join(", ")} FROM History hh WITH (NOLOCK) WHERE hh.mapping_id = c.mapping_id ORDER BY hh.hist_id DESC) h
  WHERE c.created_at >= @date_from AND c.created_at < DATEADD(DAY, 1, @date_to)
  ORDER BY c.qc_check_id`;

const hours = (min) => (min === null || min === undefined || Number.isNaN(min) ? null : Math.round((min / 60) * 100) / 100);
const text = (v) => (v === null || v === undefined ? null : String(v).trim() || null);
const num = (v) => { if (v === null || v === undefined || v === "") return null; const n = Number(v); return Number.isFinite(n) ? n : null; };

/** 1 แถวจาก SQL → 1 แถวของ API · now = เวลาที่ใช้นับรอบที่ยังอยู่ในห้องเย็น */
const toLine = (r, core, now) => {
  const mapped = core.getRemappedRow(r);
  if (Number(r.in_cold) === 1) mapped._now = now;
  const dcs = hours(core.insideColdMinutes(mapped));
  const std = num(r.std_cold);
  return {
    qc_check_id: r.qc_check_id,
    check_date: r.check_date,
    checked_at: r.checked_at,
    room: text(r.room),
    mat: text(r.mat),
    mat_name: text(r.mat_name),
    code: text(r.doc_no),
    line: text(r.rmm_line_name),
    reason: text(r.reason_name),
    dcs_h: dcs,
    std_h: std,
    over_h: dcs === null || std === null ? null : Math.max(0, Math.round((dcs - std) * 100) / 100),
    cold_status: Number(r.in_cold) === 1 ? "อยู่ในห้องเย็น" : "ออกจากห้องเย็นแล้ว",
    record_status: Number(r.is_deleted) === 1 ? "ลบแล้ว" : "ปกติ",
    batch: text(r.batch),
    weight: num(r.weight_RM),
    tro_id: text(r.tro_id),
    recorded_by: text(r.username),
    mapping_id: r.mapping_id,
  };
};

const fetchColdQc = async (pool, dateFrom, dateTo, now = new Date()) => {
  const result = await pool.request()
    .input("date_from", sql.Date, dateFrom)
    .input("date_to", sql.Date, dateTo)
    .query(buildSql());
  const { core } = await loadMods();
  return result.recordset.map((r) => toLine(r, core, now));
};

module.exports = { fetchColdQc, toLine, buildSql };
