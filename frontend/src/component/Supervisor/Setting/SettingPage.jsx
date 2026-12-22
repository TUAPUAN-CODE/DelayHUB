import { useCallback, useEffect, useMemo, useState } from "react";
import axios from "axios";
import { Alert, Box, Button, CircularProgress, Paper, Switch, TextField, Typography } from "@mui/material";
import SaveIcon from "@mui/icons-material/Save";
import Header from "../../Layout/Header";
import Buttom from "../../Layout/Buttom";
import SlipFlagSettings from "../../Sheet/Asset/SlipFlagSettings";

const API_URL = import.meta.env.VITE_API_URL;

/**
 * Supervisor: Setting — the default UI of the Roles.
 * "ดำเนินการเสร็จสิ้น": a Role switched ON can see only today (06:00 → 06:00 of the next day; DS 06:00–17:30, NS 17:30–06:00): the date range and the
 * "ดูเฉพาะวันนี้" switch are not shown to it and the server answers with today only. OFF = as before (pick a date range). The button ALL sets every Role at once.
 * Saving needs the Setting password (SHEET_GLOBAL_SETTING_PASSWORD) on top of the Role Supervisor / Master.
 */
const SettingPage = () => {
  const [workplaces, setWorkplaces] = useState([]); // [{ wp_id, wp_name }]
  const [saved, setSaved] = useState({});            // { "<wp_id>": true } as stored
  const [draft, setDraft] = useState({});            // what the switches show now
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState(null);        // { severity, text }
  const [globalSettings, setGlobalSettings] = useState(null); // GET /api/sheet/global-settings (slipFlags = switches of the cold-room Check Out slip)

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [wp, cfg, gs] = await Promise.all([
        axios.get(`${API_URL}/api/get/workplaces`),
        axios.get(`${API_URL}/api/sheet/done-settings`),
        axios.get(`${API_URL}/api/sheet/global-settings`).catch((err) => { console.error("Setting global-settings load error:", err); return null; }),
      ]);
      setGlobalSettings(gs?.data?.data ?? null);
      const list = (wp.data?.data ?? []).map((w) => ({ wp_id: Number(w.wp_id), wp_name: w.wp_name })).sort((a, b) => a.wp_id - b.wp_id);
      const roles = cfg.data?.data?.roles ?? {};
      setWorkplaces(list);
      setSaved(roles);
      setDraft(roles);
    } catch (err) {
      console.error("Setting load error:", err);
      setResult({ severity: "error", text: err.response?.data?.error || err.message || "โหลดการตั้งค่าไม่สำเร็จ" });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const keyOf = (id) => String(id);
  const allOn = useMemo(() => workplaces.length > 0 && workplaces.every((w) => draft[keyOf(w.wp_id)] === true), [workplaces, draft]);
  const changed = useMemo(() => workplaces.some((w) => (draft[keyOf(w.wp_id)] === true) !== (saved[keyOf(w.wp_id)] === true)), [workplaces, draft, saved]);

  const toggleRole = (id, on) => setDraft((prev) => ({ ...prev, [keyOf(id)]: on }));
  const setAll = (on) => setDraft(Object.fromEntries(workplaces.map((w) => [keyOf(w.wp_id), on])));

  const save = async () => {
    if (saving) return;
    if (!password) { setResult({ severity: "error", text: "กรุณากรอกรหัสผ่าน Setting" }); return; }
    setSaving(true);
    setResult(null);
    try {
      const roles = Object.fromEntries(workplaces.map((w) => [keyOf(w.wp_id), draft[keyOf(w.wp_id)] === true]));
      const res = await axios.put(`${API_URL}/api/sheet/done-settings`, { password, roles });
      if (!res.data?.success) throw new Error(res.data?.error || "บันทึกไม่สำเร็จ");
      setSaved(res.data.data?.roles ?? {});
      setDraft(res.data.data?.roles ?? {});
      setPassword("");
      setResult({ severity: "success", text: "บันทึกการตั้งค่าสำเร็จ (ผู้ใช้ Role ที่เปลี่ยนจะเห็นผลเมื่อเปิดหน้าใหม่หรือภายในไม่กี่วินาที)" });
    } catch (err) {
      console.error("Setting save error:", err);
      setResult({ severity: "error", text: err.response?.data?.error || err.message || "บันทึกไม่สำเร็จ" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ backgroundColor: "#fff" }} className="flex-1 overflow-auto relative z-10">
      <main className="max-w-8xl mx-auto py-1 px-1 lg:px-8">
        <Header title="Setting | ค่าเริ่มต้น UI ของแต่ละ Role" />
      </main>
      <main className="max-w-3xl mx-auto py-2 px-2 lg:px-8">
        <Paper variant="outlined" sx={{ p: 3 }}>
          <Typography sx={{ fontSize: 17, fontWeight: 700, mb: 0.5 }}>หน้า ดำเนินการเสร็จสิ้น</Typography>
          <Typography sx={{ fontSize: 14, color: "text.secondary", mb: 2 }}>
            เปิด = Role นั้นค้นหาได้เฉพาะ &quot;วันนี้&quot; (06:00 ถึง 06:00 ของวันถัดไป · กะ DS 06:00–17:30, NS 17:30–06:00) และไม่แสดงช่องเลือกช่วงวันที่ ·
            ปิด = เหมือนเดิม (เลือกช่วงวันที่ได้)
          </Typography>

          {loading ? (
            <Box sx={{ display: "flex", justifyContent: "center", py: 4 }}><CircularProgress /></Box>
          ) : (
            <>
              <Box sx={{ display: "flex", gap: 1, mb: 1.5, alignItems: "center" }}>
                <Typography sx={{ fontWeight: 700, mr: 1 }}>ALL</Typography>
                <Button size="small" variant={allOn ? "contained" : "outlined"} onClick={() => setAll(true)} sx={{ textTransform: "none" }}>เปิดทุก Role</Button>
                <Button size="small" variant="outlined" color="inherit" onClick={() => setAll(false)} sx={{ textTransform: "none" }}>ปิดทุก Role</Button>
              </Box>
              <Box sx={{ border: "1px solid #E3E8F2", borderRadius: "8px", mb: 2 }}>
                {workplaces.map((w, i) => {
                  const on = draft[keyOf(w.wp_id)] === true;
                  return (
                    <Box key={w.wp_id} sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", px: 2, py: 0.5, borderTop: i ? "1px solid #E3E8F2" : "none" }}>
                      <Typography sx={{ fontWeight: 600 }}>{w.wp_name} <span style={{ color: "#8A94A6", fontWeight: 400 }}>(Role {w.wp_id})</span></Typography>
                      <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                        <Typography sx={{ fontSize: 14, color: on ? "primary.main" : "text.secondary", minWidth: 150, textAlign: "right" }}>
                          {on ? "เฉพาะวันนี้" : "เลือกช่วงวันที่ได้"}
                        </Typography>
                        <Switch checked={on} onChange={(e) => toggleRole(w.wp_id, e.target.checked)} disabled={saving} />
                      </Box>
                    </Box>
                  );
                })}
              </Box>

              <Box sx={{ display: "flex", gap: 1.5, alignItems: "center", flexWrap: "wrap" }}>
                <TextField
                  size="small" type="password" label="รหัสผ่าน Setting" value={password} autoComplete="off"
                  onChange={(e) => setPassword(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && changed) save(); }}
                  sx={{ width: 240 }}
                />
                <Button
                  variant="contained" startIcon={saving ? <CircularProgress size={18} color="inherit" /> : <SaveIcon />}
                  onClick={save} disabled={saving || !changed}
                >
                  {saving ? "กำลังบันทึก..." : "บันทึก"}
                </Button>
                {changed && <Typography sx={{ fontSize: 13, color: "warning.main" }}>มีการเปลี่ยนแปลงที่ยังไม่ได้บันทึก</Typography>}
              </Box>
            </>
          )}
          {result && <Alert severity={result.severity} sx={{ mt: 2 }}>{result.text}</Alert>}
        </Paper>
        {!loading && (
          <Paper variant="outlined" sx={{ p: 3, mt: 2 }}>
            <Typography sx={{ fontSize: 17, fontWeight: 700, mb: 0.5 }}>สลีป Check Out ห้องเย็น</Typography>
            <SlipFlagSettings settings={globalSettings} onSaved={setGlobalSettings} />
          </Paper>
        )}
      </main>
      <main className="max-w-8xl mx-auto py-1 px-1 lg:px-8">
        <Buttom title="Copyright © 2025 i-Tail Corporation Public Company Limited. All right reserved" />
      </main>
    </div>
  );
};

export default SettingPage;
