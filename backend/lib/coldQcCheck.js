// "QC Check" of a material in a cold room (Sheet): the reasons the users add themselves (ColdQcReason) and the reason recorded on a mapping (ColdQcCheck).
// The tables are made here on first use (same scripts as migrations/auto/011 - 014): nothing has to be run on the database by hand.
const fs = require("fs");
const path = require("path");

const SCRIPTS = ["011_cold_qc_check.sql", "012_cold_qc_reason_delete.sql", "013_cold_qc_check_delete.sql", "014_cold_qc_check_room.sql"].map((f) => path.join(__dirname, "..", "migrations", "auto", f));
// table / index / column that another worker made meanwhile
const ALREADY_THERE = new Set([2714, 1913, 2705]);
const MAX_REASON = 200;

let ensured = null;
/** once per process; two workers at the same time: "already exists" is fine, the other scripts still run */
const ensureColdQcTables = (pool) => {
  if (!ensured) {
    ensured = (async () => {
      const batches = SCRIPTS.flatMap((f) => fs.readFileSync(f, "utf8").split(/^\s*GO\s*;?\s*$/im)).map((b) => b.trim()).filter(Boolean);
      for (const batch of batches) {
        try {
          await pool.request().query(batch);
        } catch (err) {
          if (!ALREADY_THERE.has(err?.number)) throw err;
        }
      }
    })().catch((err) => {
      ensured = null;
      throw err;
    });
  }
  return ensured;
};

/** one line of text: no leading / trailing / double spaces */
const cleanReason = (v) => String(v ?? "").replace(/\s+/g, " ").trim();

module.exports = { ensureColdQcTables, cleanReason, MAX_REASON };
