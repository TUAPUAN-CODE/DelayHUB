// "หมายเหตุทั่วไป" that QC types in the QC check dialog (/qualitycontrol/Sheet → POST /api/qc/check → QC.general_remark, linked by
// TrolleyRMMapping.qc_id), printed on the cold room slips: the slip of a trolley in the room (ปริ้นสลีป, also after จัดชุด) and the
// check-out slip (ส่งออก). The export lists call fillQcGeneralRemark() on their rows.
//
// Which note a mapping gets:
//   - it has its own qc_id: the note of that QC row (empty = no note, even when an older mapping had one: QC checked it again)
//   - no qc_id: the note of the nearest mapping it was made from (TrolleyRMMapping.from_mapping_id, up to MAX_DEPTH steps) that has a
//     qc_id. Some copies keep no qc_id (e.g. ผสมรถเข็น of the packaging, POST /pack/mixtrolley/Add/rm/TrolleyMapping).
const sql = require("mssql");

const INT_MAX = 2147483647;
const MAX_DEPTH = 10;
const CHUNK = 1000;

const toIds = (rows) => [...new Set((rows || []).map((r) => Number(r && r.mapping_id)).filter((n) => Number.isInteger(n) && n > 0 && n <= INT_MAX))];

/** trimmed note, null when empty */
const cleanNote = (v) => {
  if (v === undefined || v === null) return null;
  const t = String(v).trim();
  return t === "" ? null : t;
};

const NOTE_SQL = `
WITH ids AS (
    SELECT DISTINCT CAST(j.[value] AS INT) AS id FROM OPENJSON(@ids) j
),
walk AS (
    SELECT i.id AS start_id, m.qc_id, m.from_mapping_id, 0 AS depth
    FROM ids i
    JOIN TrolleyRMMapping m WITH (NOLOCK) ON m.mapping_id = i.id
    UNION ALL
    SELECT w.start_id, p.qc_id, p.from_mapping_id, w.depth + 1
    FROM walk w
    JOIN TrolleyRMMapping p WITH (NOLOCK) ON p.mapping_id = w.from_mapping_id
    WHERE w.qc_id IS NULL AND w.from_mapping_id IS NOT NULL AND w.depth < ${MAX_DEPTH}
)
SELECT w.start_id AS mapping_id, q.general_remark
FROM walk w
JOIN QC q WITH (NOLOCK) ON q.qc_id = w.qc_id
OPTION (MAXRECURSION ${MAX_DEPTH + 2})`;

/** { mapping_id: note } for the given mapping ids (only the ids that have a note) */
const loadQcGeneralRemarks = async (pool, ids) => {
  const notes = new Map();
  for (let i = 0; i < ids.length; i += CHUNK) {
    const part = ids.slice(i, i + CHUNK);
    const result = await pool.request().input("ids", sql.NVarChar(sql.MAX), JSON.stringify(part)).query(NOTE_SQL);
    for (const r of result.recordset || []) {
      const note = cleanNote(r.general_remark);
      if (note) notes.set(Number(r.mapping_id), note);
    }
  }
  return notes;
};

/**
 * Puts general_remark (QC "หมายเหตุทั่วไป", or null) on every row (rows with mapping_id). Best effort: when the lookup fails the rows keep
 * the value they came with, so the slip is still printed.
 */
const fillQcGeneralRemark = async (pool, rows) => {
  const list = Array.isArray(rows) ? rows : [];
  const ids = toIds(list);
  if (!ids.length || !pool) return list;
  try {
    const notes = await loadQcGeneralRemarks(pool, ids);
    for (const r of list) r.general_remark = notes.get(Number(r.mapping_id)) || null;
  } catch (err) {
    console.error("❌ [qcGeneralRemark] lookup error:", err.message);
  }
  return list;
};

module.exports = { fillQcGeneralRemark, loadQcGeneralRemarks, cleanNote, NOTE_SQL };
