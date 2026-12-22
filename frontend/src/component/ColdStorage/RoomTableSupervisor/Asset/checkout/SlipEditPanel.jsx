import { useMemo, useState } from "react";
import axios from "axios";
import { Alert, Box, Button, TextField, Typography } from "@mui/material";

const API_URL = import.meta.env.VITE_API_URL;
const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, "0"));
const MINUTES = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, "0"));
const PARTS = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** "yyyy-MM-dd HH:mm" exactly as the slip shows the time (Asia/Bangkok, 24 h) — "" when empty / not a date */
export const toWall = (v) => {
  if (!v) return "";
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return "";
  const p = Object.fromEntries(PARTS.formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
};

/** date + hour 00-23 + minute 00-59 (no AM / PM) */
const WallTime = ({ label, value, onChange }) => {
  const [date, time] = (value || "").split(" ");
  const [hh, mm] = (time || "00:00").split(":");
  const set = (d, h, m) => onChange(d ? `${d} ${h}:${m}` : "");
  const sel = { height: 40, border: "1px solid #bbb", borderRadius: 4, padding: "0 6px", fontSize: 15, background: "#fff" };
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, flexWrap: "wrap" }}>
      <Typography sx={{ fontSize: 13, minWidth: 150 }}>{label}</Typography>
      <input type="date" value={date || ""} onChange={(e) => set(e.target.value, hh, mm)} style={{ ...sel, width: 150 }} />
      <select value={hh} onChange={(e) => set(date, e.target.value, mm)} style={sel} aria-label="ชั่วโมง">{HOURS.map((h) => <option key={h} value={h}>{h}</option>)}</select>
      <span>:</span>
      <select value={mm} onChange={(e) => set(date, hh, e.target.value)} style={sel} aria-label="นาที">{MINUTES.map((m) => <option key={m} value={m}>{m}</option>)}</select>
      <span style={{ fontSize: 12, color: "#666" }}>น.</span>
    </Box>
  );
};

// PF room rounds ↔ History columns (history = ห้องเย็น: 3 rounds · history2 = ห้องเย็น2: columns cs_…, up to 4 rounds that the edit route accepts)
const SUFFIX = ["", "_two", "_three", "_four"];
const pfColumns = (set, round) => (set === 1
  ? { come: `come_cold_date${SUFFIX[round - 1]}`, out: `out_cold_date${SUFFIX[round - 1]}` }
  : { come: `cs_come_cold_date${SUFFIX[round - 1]}`, out: `cs_out_cold_date${SUFFIX[round - 1]}` });

/** every editable value of one material: { column: { label, kind, value } } (only values that exist on the slip) */
const fieldsOf = (m) => {
  const f = {};
  if (m.weight_RM !== undefined && m.weight_RM !== null) f.weight_RM = { label: "น้ำหนักวัตถุดิบ (kg)", kind: "num", value: String(m.weight_RM) };
  if (m.tray_count !== undefined && m.tray_count !== null) f.tray_count = { label: "จำนวนถาด", kind: "int", value: String(m.tray_count) };
  [["withdraw_date", "เวลาเบิกจากห้องเย็นใหญ่"], ["cooked_date", "เวลาต้มเสร็จ/อบเสร็จ"], ["rmit_date", "เวลาเตรียมเสร็จ"]].forEach(([c, label]) => {
    const w = toWall(m[c]);
    if (w) f[c] = { label, kind: "date", value: w };
  });
  [[1, m.history, "PF"], [2, m.history2, "ห้องเย็น2"]].forEach(([set, list, name]) => {
    (list || []).forEach((e) => {
      if (e.round > 4 || e.round < 1 || (set === 1 && e.round > 3)) return;
      const c = pfColumns(set, e.round);
      const come = toWall(e.come_date), out = toWall(e.out_date);
      const r = (list || []).length > 1 ? ` (รอบ ${e.round})` : "";
      if (come) f[c.come] = { label: `เวลาเข้า ${name}${r}`, kind: "date", value: come };
      if (out) f[c.out] = { label: `เวลาออก ${name}${r}`, kind: "date", value: out };
    });
  });
  return f;
};

/**
 * Edit panel of the Check Out cold-room slip (switch "editInModal" in Sheet › Setting › สลีปห้องเย็น): weight, trays and every time of the slip,
 * hours as 00-23. "บันทึก" writes to the real data (PATCH /api/sheet/edit — Supervisor / Master, written to History + TrolleyRMMapping and to the
 * edit log) and the slip below shows the new values. Not printed.
 * materials: [{ mapping_id, name, weight_RM, tray_count, withdraw_date, cooked_date, rmit_date, history, history2 }]
 */
const SlipEditPanel = ({ materials, onSaved }) => {
  const original = useMemo(() => materials.map((m) => ({ m, fields: fieldsOf(m) })), [materials]);
  const [edits, setEdits] = useState({}); // { mapping_id: { column: value } }
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);

  const valueOf = (id, col, base) => (edits[id] && edits[id][col] !== undefined ? edits[id][col] : base);
  const setValue = (id, col, v) => { setEdits((e) => ({ ...e, [id]: { ...(e[id] || {}), [col]: v } })); setMessage(null); };

  const changesOf = (m, fields) => {
    const out = {};
    Object.entries(fields).forEach(([col, def]) => {
      const v = valueOf(m.mapping_id, col, def.value);
      if (String(v).trim() === String(def.value).trim() || v === "") return;
      out[col] = def.kind === "date" ? `${v}:00` : String(v).trim();
    });
    return out;
  };
  const dirty = original.some(({ m, fields }) => Object.keys(changesOf(m, fields)).length > 0);

  const save = async () => {
    setSaving(true); setMessage(null);
    const done = {};
    try {
      for (const { m, fields } of original) {
        const changes = changesOf(m, fields);
        if (!Object.keys(changes).length) continue;
        const res = await axios.patch(`${API_URL}/api/sheet/edit`, { mapping_id: m.mapping_id, changes, reason: "แก้ไขจากสลีป Check Out ห้องเย็น" });
        if (!res.data?.success) throw new Error(res.data?.error || "แก้ไขไม่สำเร็จ");
        done[m.mapping_id] = changes;
      }
      onSaved?.(done);
      setEdits({});
      setMessage({ ok: true, text: "บันทึกแล้ว — ข้อมูลในระบบถูกแก้ไขตามนี้" });
    } catch (err) {
      console.error("[SlipEditPanel] save error:", err);
      if (Object.keys(done).length) onSaved?.(done);
      setMessage({ ok: false, text: `${err.response?.data?.error || err.message || "แก้ไขไม่สำเร็จ"}${Object.keys(done).length ? " (บางรายการบันทึกไปแล้ว)" : ""}` });
    } finally { setSaving(false); }
  };

  return (
    <Box className="no-print" sx={{ width: "100%", border: "1px solid #F59E0B", background: "#FFFBEB", borderRadius: 2, p: 1.25, mb: 2, display: "flex", flexDirection: "column", gap: 1, "@media print": { display: "none" } }}>
      <Typography sx={{ fontWeight: 700, fontSize: 15 }}>แก้ไขข้อมูลบนสลีป (บันทึกลงข้อมูลจริงในระบบ)</Typography>
      {original.map(({ m, fields }) => (
        <Box key={m.mapping_id} sx={{ display: "flex", flexDirection: "column", gap: 0.75, pb: 1, borderBottom: "1px dashed #E5C97A" }}>
          <Typography sx={{ fontSize: 13, fontWeight: 600 }}>รายการ {m.mapping_id} · {m.name || "-"}</Typography>
          <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
            {["weight_RM", "tray_count"].filter((c) => fields[c]).map((c) => (
              <TextField key={c} size="small" label={fields[c].label} value={valueOf(m.mapping_id, c, fields[c].value)} onChange={(e) => setValue(m.mapping_id, c, e.target.value)}
                inputProps={{ inputMode: fields[c].kind === "int" ? "numeric" : "decimal" }} sx={{ width: 190, background: "#fff" }} />
            ))}
          </Box>
          {Object.entries(fields).filter(([, d]) => d.kind === "date").map(([c, d]) => (
            <WallTime key={c} label={d.label} value={valueOf(m.mapping_id, c, d.value)} onChange={(v) => setValue(m.mapping_id, c, v)} />
          ))}
        </Box>
      ))}
      <Box sx={{ display: "flex", gap: 1, alignItems: "center" }}>
        <Button variant="contained" color="warning" onClick={save} disabled={!dirty || saving}>{saving ? "กำลังบันทึก…" : "บันทึกการแก้ไข"}</Button>
        <Button onClick={() => { setEdits({}); setMessage(null); }} disabled={!dirty || saving}>ล้างที่แก้</Button>
      </Box>
      {message && <Alert severity={message.ok ? "success" : "error"} sx={{ py: 0 }}>{message.text}</Alert>}
    </Box>
  );
};

export default SlipEditPanel;
