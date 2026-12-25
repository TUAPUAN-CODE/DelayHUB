// Stuff Chunk: เวลายัด / เวลาอบ / เวลาเริ่มกด (Start–End) ของรถเข็น — กรอกในฟอร์ม "ใส่รถเข็น" (/prep/Sheet → Modal2 ปุ่ม Stuff Chunk)
// บันทึกพร้อมรถเข็น (POST /api/prep/manage/saveTrolleyV2, ใน transaction เดียวกัน) และแสดงในทุกสลีปที่มี Remark CS
// (GET /api/prep/remark-cs คืน `stuff` มาด้วย → frontend Layout/RemarkCs.jsx)
// ตาราง StuffChunkTime สร้างเองตอนใช้ครั้งแรก (และโดย migrations/auto/017_stuff_chunk_time.sql) — เพิ่มตารางใหม่อย่างเดียว ไม่แตะของเดิม
// + เวลาเข้า/ออกห้องเย็นใหญ่ที่พิมพ์ในฟอร์มเดียวกัน (cold1_* / cold2_*, migrations/auto/019_stuff_chunk_cold_times.sql) — กติกาอยู่ที่ lib/coldRoomTimes.js
const sql = require("mssql");
const { ensureLineageTable } = require("./mappingLineage");

const TABLE_SQL = `
IF OBJECT_ID(N'dbo.StuffChunkTime', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.StuffChunkTime (
        sct_id       INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_StuffChunkTime PRIMARY KEY,
        mapping_id   INT           NOT NULL,
        hu           INT           NULL,
        mat          NVARCHAR(50)  NULL,
        batch_before NVARCHAR(50)  NULL,
        batch_after  NVARCHAR(50)  NULL,
        stuff_start  DATETIME      NULL,
        stuff_end    DATETIME      NULL,
        bake_start   DATETIME      NULL,
        bake_end     DATETIME      NULL,
        press_start  DATETIME      NULL,
        press_end    DATETIME      NULL,
        created_by   NVARCHAR(100) NULL,
        created_at   DATETIME      NOT NULL CONSTRAINT DF_StuffChunkTime_created_at DEFAULT (GETDATE())
    );
    CREATE NONCLUSTERED INDEX IX_StuffChunkTime_mapping ON dbo.StuffChunkTime (mapping_id);
    CREATE NONCLUSTERED INDEX IX_StuffChunkTime_mat_batch ON dbo.StuffChunkTime (mat, batch_after);
    CREATE NONCLUSTERED INDEX IX_StuffChunkTime_hu ON dbo.StuffChunkTime (hu);
END`;
// (คำสั่งเดียวกับ migrations/auto/019_stuff_chunk_cold_times.sql)
const COLD_COLUMNS_SQL = `
IF COL_LENGTH(N'dbo.StuffChunkTime', N'cold1_start') IS NULL
    ALTER TABLE dbo.StuffChunkTime ADD
        cold1_start DATETIME NULL,
        cold1_end   DATETIME NULL,
        cold2_start DATETIME NULL,
        cold2_end   DATETIME NULL;`;

// worker อื่นสร้างพร้อมกัน = ไม่เป็นไร: 2714 / 1913 = มีตาราง / ดัชนีแล้ว, 2705 = มีคอลัมน์แล้ว
const ALREADY_THERE = new Set([2714, 1913, 2705]);
const runDdl = (pool, text) => pool.request().query(text).catch((err) => { if (!err || !ALREADY_THERE.has(err.number)) throw err; });

let ensured = null;
/** สร้างตาราง StuffChunkTime / เพิ่มคอลัมน์ cold* ถ้ายังไม่มี (ครั้งเดียวต่อ process) */
const ensureStuffChunkTable = (pool) => {
  if (!ensured) {
    ensured = runDdl(pool, TABLE_SQL)
      .then(() => runDdl(pool, COLD_COLUMNS_SQL))
      .catch((err) => { ensured = null; throw err; });
  }
  return ensured;
};

const FIELDS = ["stuff_start", "stuff_end", "bake_start", "bake_end", "press_start", "press_end"];
const COLD_FIELDS = ["cold1_start", "cold1_end", "cold2_start", "cold2_end"]; // เวลาเข้า/ออกห้องเย็นใหญ่ที่พิมพ์ (lib/coldRoomTimes.js)
const ALL_FIELDS = [...FIELDS, ...COLD_FIELDS];
// ชื่อที่หน้าเว็บส่งมา (camelCase) → คอลัมน์
const BODY_KEYS = { stuffStart: "stuff_start", stuffEnd: "stuff_end", bakeStart: "bake_start", bakeEnd: "bake_end", pressStart: "press_start", pressEnd: "press_end" };

// "YYYY-MM-DD HH:mm[:ss]" / "YYYY-MM-DDTHH:mm" (เวลาที่หน้าเว็บเลือก = เวลาโรงงาน) → "YYYY-MM-DDTHH:mm:ss" · ว่าง = null · ผิดรูปแบบ = undefined
// เก็บเป็นข้อความแล้วแปลงใน SQL (CONVERT style 126) — ไม่ส่ง Date ของ JS เพราะ mssql แปลงเป็น UTC (เวลาจะเลื่อน 7 ชม.)
const toStamp = (v) => {
  if (v === undefined || v === null || String(v).trim() === "") return null;
  const m = String(v).trim().match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) return undefined;
  const [, y, mo, d, h, mi, se = "00"] = m;
  const dt = new Date(+y, +mo - 1, +d, +h, +mi, +se);
  if (dt.getFullYear() !== +y || dt.getMonth() !== +mo - 1 || dt.getDate() !== +d || +h > 23 || +mi > 59) return undefined;
  return `${y}-${mo}-${d}T${h}:${mi}:${se}`;
};

/**
 * ตรวจค่าที่หน้าเว็บส่งมา: { stuffStart, stuffEnd, bakeStart, bakeEnd, pressStart, pressEnd }
 * คืน { value: { stuff_start: "YYYY-MM-DDTHH:mm:ss"|null, ... } | null (ไม่มีค่าเลย), error: ข้อความไทย | null }
 */
const parseStuffChunk = (body) => {
  if (!body || typeof body !== "object") return { value: null, error: null };
  const value = {};
  for (const [k, col] of Object.entries(BODY_KEYS)) {
    const d = toStamp(body[k]);
    if (d === undefined) return { value: null, error: "รูปแบบเวลา Stuff Chunk ไม่ถูกต้อง" };
    value[col] = d;
  }
  if (!FIELDS.some((f) => value[f])) return { value: null, error: null };
  const pairs = [["stuff", "เวลายัด"], ["bake", "เวลาอบ"], ["press", "เวลาเริ่มกด"]];
  for (const [p, label] of pairs) {
    const s = value[`${p}_start`];
    const e = value[`${p}_end`];
    if (s && e && e < s) return { value: null, error: `${label}: เวลา End ต้องไม่น้อยกว่าเวลา Start` };
  }
  return { value, error: null };
};

/**
 * บันทึกเวลา Stuff Chunk + เวลาเข้าห้องเย็นใหญ่ที่พิมพ์ ของรถเข็น (เรียกใน transaction ของการใส่รถเข็น — ตารางต้องสร้างไว้ก่อน begin ด้วย ensureStuffChunkTable)
 * value = ค่าจาก parseStuffChunk และ / หรือ parseColdTimes รวมกัน (ช่องที่ไม่มี = NULL)
 */
const insertStuffChunk = async (transaction, { mappingId, hu, mat, batches, value, by }) => {
  const list = (Array.isArray(batches) && batches.length ? batches : [{}]);
  const huId = Number(hu);
  for (const b of list) {
    const req = transaction.request()
      .input("mapping_id", sql.Int, mappingId)
      .input("hu", sql.Int, Number.isInteger(huId) && huId > 0 && huId <= 2147483647 ? huId : null)
      .input("mat", sql.NVarChar(50), mat ? String(mat).trim().slice(0, 50) : null)
      .input("batch_before", sql.NVarChar(50), b?.batch_before ? String(b.batch_before).trim().slice(0, 50) : null)
      .input("batch_after", sql.NVarChar(50), b?.batch_after ? String(b.batch_after).trim().slice(0, 50) : null)
      .input("created_by", sql.NVarChar(100), by ? String(by).slice(0, 100) : null);
    ALL_FIELDS.forEach((f) => req.input(f, sql.VarChar(19), value[f] ?? null));
    // eslint-disable-next-line no-await-in-loop
    await req.query(`
      INSERT INTO dbo.StuffChunkTime (mapping_id, hu, mat, batch_before, batch_after, ${ALL_FIELDS.join(", ")}, created_by)
      VALUES (@mapping_id, @hu, @mat, @batch_before, @batch_after, ${ALL_FIELDS.map((f) => `CONVERT(DATETIME, @${f}, 126)`).join(", ")}, @created_by)`);
  }
};

const MAX_KEYS = 100;
const INT_MAX = 2147483647;
const MAX_DEPTH = 8; // ย้อนรายการต้นทาง (แบ่งไปรถเข็นอื่น / ย้ายรถเข็น / กลับมาเตรียม) ได้ไม่เกิน 8 ทอด
const toIds = (raw) => [...new Set(String(raw || "").split(",").map((x) => Number(String(x).trim())).filter((n) => Number.isInteger(n) && n > 0 && n <= INT_MAX))].slice(0, MAX_KEYS);
const toPairs = (raw) => [...new Set(String(raw || "").split(",").map((x) => x.trim()).filter((x) => x.includes("|")))].slice(0, MAX_KEYS)
  .map((k) => { const [mat, batch] = k.split("|"); return { key: k, mat: mat.trim(), batch: batch.trim() }; })
  .filter((p) => p.mat && p.batch);

// ส่งกลับเป็นข้อความ "yyyy-MM-dd HH:mm" (ไม่แปลง timezone ที่หน้าเว็บ)
const colsOf = (fields) => fields.map((f) => `CONVERT(VARCHAR(16), s.${f}, 120) AS ${f}`).join(", ");
const COLS = colsOf(FIELDS);
const HAS_STUFF = `(${FIELDS.map((f) => `s.${f} IS NOT NULL`).join(" OR ")})`; // แถวที่มีแต่เวลาเข้าห้องเย็นใหญ่ ไม่บังเวลา Stuff Chunk ของแถวก่อนหน้า
const pick = (row, fields = FIELDS) => {
  const o = {};
  fields.forEach((f) => { if (row[f]) o[f] = row[f]; });
  return Object.keys(o).length ? o : null;
};

/**
 * เวลา Stuff Chunk ของแต่ละ key: { mapping: { [mapping_id]: {stuff_start, ...} }, hu: { [hu]: ... }, matBatch: { ["MAT|BATCH"]: ... }, cold: { [mapping_id]: {cold1_start, ...} } }
 * mapping → แถวของรายการนั้น ถ้าไม่มีย้อนไปรายการต้นทาง (TrolleyRMMapping.from_mapping_id, MappingLineage) ที่ใกล้ที่สุด
 * mat + batch → แถวล่าสุดของ mat นั้นที่ batch ก่อน/หลังตรงกัน · hu → แถวล่าสุดของ HU นั้น
 * cold = เวลาเข้าห้องเย็นใหญ่ที่พิมพ์: หาจาก mapping (และรายการต้นทาง) เท่านั้น — เป็นเวลาของรถเข็นคันนั้น ห้ามเอาของคันอื่นที่ HU / batch เดียวกันมาขึ้นสลีป
 */
const stuffChunkOf = async (pool, { mappingIds = "", hus = "", keys = "" }) => {
  const out = { mapping: {}, hu: {}, matBatch: {}, cold: {} };
  const ids = toIds(mappingIds);
  const huList = toIds(hus);
  const pairs = toPairs(keys);
  if (!ids.length && !huList.length && !pairs.length) return out;
  await ensureStuffChunkTable(pool);

  if (ids.length) {
    await ensureLineageTable(pool);
    const req = pool.request().input("depth", sql.Int, MAX_DEPTH);
    const ph = ids.map((id, i) => { req.input(`m${i}`, sql.Int, id); return `(@m${i})`; }).join(",");
    const r = await req.query(`
      WITH anc AS (
        SELECT CAST(v.id AS INT) AS root, CAST(v.id AS INT) AS cur, CAST(0 AS INT) AS lvl FROM (VALUES ${ph}) v(id)
        UNION ALL
        SELECT a.root, CAST(rmm.from_mapping_id AS INT), a.lvl + 1
        FROM anc a JOIN TrolleyRMMapping rmm WITH (NOLOCK) ON rmm.mapping_id = a.cur
        WHERE rmm.from_mapping_id IS NOT NULL AND rmm.from_mapping_id <> a.cur AND a.lvl < @depth
        UNION ALL
        SELECT a.root, CAST(ml.from_mapping_id AS INT), a.lvl + 1
        FROM anc a JOIN dbo.MappingLineage ml WITH (NOLOCK) ON ml.to_mapping_id = a.cur
        WHERE ml.from_mapping_id <> a.cur AND a.lvl < @depth
      )
      SELECT a.root AS mapping_id, a.lvl, s.sct_id, ${colsOf(ALL_FIELDS)}
      FROM anc a JOIN dbo.StuffChunkTime s WITH (NOLOCK) ON s.mapping_id = a.cur
      ORDER BY a.root, a.lvl, s.sct_id DESC
      OPTION (MAXRECURSION 100)`);
    // เรียงจากแถวใกล้สุด: แถวแรกที่มีค่าของแต่ละชุด (Stuff Chunk กับห้องเย็นใหญ่ อาจอยู่คนละแถว)
    r.recordset.forEach((row) => {
      const id = row.mapping_id;
      if (!out.mapping[id]) { const v = pick(row); if (v) out.mapping[id] = v; }
      if (!out.cold[id]) { const v = pick(row, COLD_FIELDS); if (v) out.cold[id] = v; }
    });
  }

  if (huList.length) {
    const req = pool.request();
    const ph = huList.map((h, i) => { req.input(`h${i}`, sql.Int, h); return `@h${i}`; }).join(",");
    const r = await req.query(`
      SELECT x.hu, ${FIELDS.join(", ")} FROM (
        SELECT s.hu, ${COLS}, ROW_NUMBER() OVER (PARTITION BY s.hu ORDER BY s.sct_id DESC) AS rn
        FROM dbo.StuffChunkTime s WITH (NOLOCK) WHERE s.hu IN (${ph}) AND ${HAS_STUFF}
      ) x WHERE x.rn = 1`);
    r.recordset.forEach((row) => { const v = pick(row); if (v) out.hu[row.hu] = v; });
  }

  if (pairs.length) {
    const req = pool.request();
    const where = pairs.map((p, i) => {
      req.input(`pm${i}`, sql.NVarChar(50), p.mat).input(`pb${i}`, sql.NVarChar(50), p.batch);
      return `(s.mat = @pm${i} AND (s.batch_after = @pb${i} OR s.batch_before = @pb${i}))`;
    }).join(" OR ");
    const r = await req.query(`
      SELECT s.sct_id, s.mat, s.batch_before, s.batch_after, ${COLS}
      FROM dbo.StuffChunkTime s WITH (NOLOCK)
      WHERE (${where}) AND ${HAS_STUFF}
      ORDER BY s.sct_id DESC`);
    pairs.forEach((p) => {
      const mat = p.mat.toUpperCase();
      const batch = p.batch.toUpperCase();
      const row = r.recordset.find((x) => String(x.mat || "").trim().toUpperCase() === mat
        && [x.batch_after, x.batch_before].some((b) => String(b || "").trim().toUpperCase() === batch));
      const v = row && pick(row);
      if (v) out.matBatch[p.key] = v;
    });
  }
  return out;
};

module.exports = { ensureStuffChunkTable, parseStuffChunk, insertStuffChunk, stuffChunkOf, toStamp };
