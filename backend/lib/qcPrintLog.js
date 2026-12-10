// Slip prints of the QC history page (QC/HisCheck): one row per press of "พิมพ์" in the slip, so the table can show how many times
// a row was printed and when it was printed last. Table QcSlipPrintLog is made here on first use (same script as migrations/auto/015).
const fs = require("fs");
const path = require("path");
const sql = require("mssql");

const SCRIPT = path.join(__dirname, "..", "migrations", "auto", "015_qc_slip_print_log.sql");
const ALREADY_THERE = new Set([2714, 1913]); // table / index made by another worker meanwhile
const INT_MAX = 2147483647;

let ensured = null;
/** once per process */
const ensureQcPrintLog = (pool) => {
  if (!ensured) {
    ensured = pool.request().query(fs.readFileSync(SCRIPT, "utf8"))
      .catch((err) => {
        if (ALREADY_THERE.has(err?.number)) return null;
        ensured = null;
        throw err;
      });
  }
  return ensured;
};

/** History.created_at of a row -> the key it is logged under: ISO time in UTC (as the JSON of the page has it), none = '' */
const histKeyOf = (v) => {
  if (v === undefined || v === null || v === "") return "";
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString();
};

const toMappingId = (v) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 && n <= INT_MAX ? n : null;
};

/** logs one print; returns { print_count, last_printed_at } of that row after it */
const logQcPrint = async (pool, { mappingId, createdAt, user }) => {
  await ensureQcPrintLog(pool);
  const r = await pool.request()
    .input("mapping_id", sql.Int, mappingId)
    .input("hist_key", sql.VarChar(30), histKeyOf(createdAt))
    .input("user_id", sql.Int, toMappingId(user?.user_id))
    .input("username", sql.NVarChar(100), String(user?.name || user?.username || "").slice(0, 100) || null)
    .query(`
      INSERT INTO QcSlipPrintLog (mapping_id, hist_key, user_id, username) VALUES (@mapping_id, @hist_key, @user_id, @username);
      SELECT COUNT(*) AS print_count, FORMAT(MAX(printed_at), 'yyyy-MM-dd HH:mm') AS last_printed_at
      FROM QcSlipPrintLog WITH (NOLOCK)
      WHERE mapping_id = @mapping_id AND hist_key = @hist_key;`);
  return r.recordset[0] || { print_count: 0, last_printed_at: null };
};

/** adds print_count / last_printed_at to each row (rows of GET /qc/History/ByDate: mapping_id + created_at) */
const attachQcPrints = async (pool, rows) => {
  const ids = [...new Set(rows.map((x) => toMappingId(x.mapping_id)).filter(Boolean))];
  rows.forEach((x) => { x.print_count = 0; x.last_printed_at = null; });
  if (!ids.length) return rows;
  await ensureQcPrintLog(pool);
  const r = await pool.request()
    .input("ids", sql.VarChar(sql.MAX), ids.join(","))
    .query(`
      SELECT l.mapping_id, l.hist_key, COUNT(*) AS print_count, FORMAT(MAX(l.printed_at), 'yyyy-MM-dd HH:mm') AS last_printed_at
      FROM QcSlipPrintLog l WITH (NOLOCK)
      WHERE l.mapping_id IN (SELECT TRY_CONVERT(INT, value) FROM STRING_SPLIT(@ids, ','))
      GROUP BY l.mapping_id, l.hist_key`);
  const byKey = new Map(r.recordset.map((x) => [`${x.mapping_id}_${x.hist_key}`, x]));
  rows.forEach((x) => {
    const hit = byKey.get(`${x.mapping_id}_${histKeyOf(x.created_at)}`);
    if (hit) { x.print_count = hit.print_count; x.last_printed_at = hit.last_printed_at; }
  });
  return rows;
};

module.exports = { ensureQcPrintLog, logQcPrint, attachQcPrints, toMappingId };
