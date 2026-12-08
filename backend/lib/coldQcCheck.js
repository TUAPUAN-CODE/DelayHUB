// "QC Check" of a material in a cold room (Sheet): the reasons the users add themselves (ColdQcReason) and the reason recorded on a mapping (ColdQcCheck).
// The tables are made here on first use (same script as migrations/auto/011_cold_qc_check.sql): nothing has to be run on the database by hand.
const fs = require("fs");
const path = require("path");

const SCRIPT = path.join(__dirname, "..", "migrations", "auto", "011_cold_qc_check.sql");
const MAX_REASON = 200;

let ensured = null;
/** once per process; two workers at the same time: "already exists" is fine, the next call checks again */
const ensureColdQcTables = (pool) => {
  if (!ensured) {
    ensured = (async () => {
      const batches = fs.readFileSync(SCRIPT, "utf8").split(/^\s*GO\s*;?\s*$/im).map((b) => b.trim()).filter(Boolean);
      for (const batch of batches) await pool.request().query(batch);
    })().catch((err) => {
      ensured = null;
      if (err && (err.number === 2714 || err.number === 1913)) return null; // made by another worker meanwhile
      throw err;
    });
  }
  return ensured;
};

/** one line of text: no leading / trailing / double spaces */
const cleanReason = (v) => String(v ?? "").replace(/\s+/g, " ").trim();

module.exports = { ensureColdQcTables, cleanReason, MAX_REASON };
