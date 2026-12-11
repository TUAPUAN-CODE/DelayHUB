import { useCallback, useEffect, useRef, useState } from "react";
import axios from "axios";
import QrScanner from "qr-scanner";
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, TextField, ToggleButton, ToggleButtonGroup, Typography } from "@mui/material";
import QrCodeScannerIcon from "@mui/icons-material/QrCodeScanner";
import TouchAppOutlinedIcon from "@mui/icons-material/TouchAppOutlined";

const API_URL = import.meta.env.VITE_API_URL;

/**
 * Cold room check-in / check-out "by QR": before รับเข้า / ส่งออก of a trolley, the QR of the trolley (its number)
 * or of a slip of a material on it has to be scanned. One mode for the whole system, kept on the server (GET/PUT /api/sheet/cold-checkin-mode):
 *   "button" = old way (press the button, nothing to scan) · "scan" = the scan is required, the old way is not offered.
 * Only the accounts the server allows (Role Supervisor, and COLD_CHECKIN_MODE_USERS — default 6760011) see the switch: Supervisor first page (ตารางวัตถุดิบ) and › รถเข็น pages.
 */
let lastMode = "button"; // last mode read from the server: used when the server cannot be reached at the click

/** { mode, can_change, updated_by, updated_at } from the server */
export const fetchColdMode = async () => {
  const res = await axios.get(`${API_URL}/api/sheet/cold-checkin-mode`, { timeout: 4000 });
  const d = res.data?.data?.[0] || {};
  lastMode = d.mode === "scan" ? "scan" : "button";
  return { ...d, mode: lastMode };
};

/** what a scan is: { tro } (QR of a trolley) or { mapping } (QR of a slip: "mat | batch ... | mapping_id | weight | kg | PFCM") */
export const parseColdScan = (text) => {
  const v = String(text || "").trim();
  if (!v) return null;
  if (v.includes("|")) {
    const parts = v.split("|").map((x) => x.trim());
    // mapping_id is the 4th field from the end on every slip (QC slip has 7 fields, cold room slip 6)
    const id = parts.length >= 6 && /^pfcm$/i.test(parts[parts.length - 1]) ? parts[parts.length - 4] : parts[3];
    return /^\d+$/.test(id || "") ? { mapping: id } : null;
  }
  return /^[0-9A-Za-z-]{1,20}$/.test(v) ? { tro: v } : null;
};

const sameTro = (a, b) => String(a ?? "").trim().toUpperCase() === String(b ?? "").trim().toUpperCase();

/** null when the scan belongs to the trolley of the row, otherwise the reason (Thai) */
const scanProblem = (scan, row, rows) => {
  if (!scan) return "อ่าน QR ไม่ได้ — สแกน QR ของรถเข็นหรือของสลีปรายการ";
  if (scan.tro) return sameTro(scan.tro, row.tro_id) ? null : `รถเข็นที่สแกน (${scan.tro}) ไม่ใช่รถเข็นของรายการนี้ (${row.tro_id})`;
  if (String(scan.mapping) === String(row.mapping_id)) return null;
  const hit = (rows || []).find((m) => String(m.mapping_id) === String(scan.mapping));
  if (hit && sameTro(hit.tro_id, row.tro_id)) return null;
  return `สลีปที่สแกน (รายการ ${scan.mapping}) ไม่ได้อยู่บนรถเข็น ${row.tro_id}`;
};

/**
 * gate(row, action, label): reads the mode of the system at each click (a change by the Supervisor counts at once);
 * old mode: runs action · scan mode: opens the scan dialog first and runs action only after a matching QR.
 * rows = every material row the page knows (a slip of another material of the same trolley is accepted too).
 */
export const useColdScanGate = (rows) => {
  const [pending, setPending] = useState(null); // { row, action, label }
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const busyRef = useRef(false);

  const gate = useCallback(async (row, action, label) => {
    if (busyRef.current) return;
    busyRef.current = true;
    let mode = lastMode;
    try {
      mode = (await fetchColdMode()).mode;
    } catch (err) {
      console.error("อ่านวิธีรับเข้า/ส่งออกห้องเย็น error:", err);
    } finally {
      busyRef.current = false;
    }
    if (mode !== "scan") { action(); return; }
    setPending({ row, action, label });
  }, []);

  const close = useCallback(() => setPending(null), []);
  const passed = useCallback(() => {
    const p = pending;
    setPending(null);
    if (p) p.action();
  }, [pending]);

  const dialog = pending ? <ColdScanDialog row={pending.row} label={pending.label} rows={rowsRef.current} onCancel={close} onPass={passed} /> : null;
  return { gate, dialog };
};

/** switch "แบบเดิม | สแกน QR" of the whole system — shown only to the accounts the server allows to change it */
export const ColdScanModeSwitch = () => {
  const [state, setState] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    fetchColdMode().then((d) => { if (alive) setState(d); }).catch((err) => console.error("อ่านวิธีรับเข้า/ส่งออกห้องเย็น error:", err));
    return () => { alive = false; };
  }, []);

  const change = async (next) => {
    if (!next || next === state.mode) return;
    setSaving(true);
    setError("");
    try {
      await axios.put(`${API_URL}/api/sheet/cold-checkin-mode`, { mode: next });
      setState(await fetchColdMode());
    } catch (err) {
      console.error("บันทึกวิธีรับเข้า/ส่งออกห้องเย็น error:", err);
      setError(err.response?.data?.error || "บันทึกโหมดเช็กอิน/เช็กเอาต์ไม่สำเร็จ ลองใหม่อีกครั้ง");
    } finally {
      setSaving(false);
    }
  };

  if (!state?.can_change) return null;
  return (
    <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 1.5, px: 2, py: 1, mx: { xs: 0.5, lg: 4 }, my: 1, border: "1px solid #E3E8F2", borderRadius: 2, bgcolor: "#F8FAFF" }}>
      <Typography variant="body2" sx={{ fontWeight: 700 }}>วิธีรับเข้า / ส่งออกห้องเย็น (ทุกคน):</Typography>
      <ToggleButtonGroup size="small" exclusive value={state.mode} disabled={saving} onChange={(_e, v) => change(v)} sx={{ "& .MuiToggleButton-root": { textTransform: "none", py: 0.25, whiteSpace: "nowrap" } }}>
        <ToggleButton value="button"><TouchAppOutlinedIcon fontSize="small" sx={{ mr: 0.5 }} />แบบเดิม</ToggleButton>
        <ToggleButton value="scan" color="primary"><QrCodeScannerIcon fontSize="small" sx={{ mr: 0.5 }} />สแกน QR</ToggleButton>
      </ToggleButtonGroup>
      <Typography variant="caption" color="text.secondary">
        {state.mode === "scan" ? "ต้องสแกน QR รถเข็นหรือสลีปก่อนรับเข้า/ส่งออกทุกครั้ง" : "กดรับเข้า/ส่งออกได้เลยเหมือนเดิม"}
      </Typography>
      {error && <Alert severity="error" sx={{ py: 0 }}>{error}</Alert>}
    </Box>
  );
};

/** camera + a field for a handheld scanner (it types the QR text and Enter) */
const ColdScanDialog = ({ row, label, rows, onCancel, onPass }) => {
  const videoRef = useRef(null);
  const doneRef = useRef(false);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [camError, setCamError] = useState("");

  const check = useCallback((value) => {
    if (doneRef.current) return;
    const problem = scanProblem(parseColdScan(value), row, rows);
    if (problem) { setError(problem); return; }
    doneRef.current = true;
    onPass();
  }, [row, rows, onPass]);
  const checkRef = useRef(check);
  checkRef.current = check;

  useEffect(() => {
    let scanner = null;
    let stopped = false;
    const start = async () => {
      if (!videoRef.current) return;
      try {
        scanner = new QrScanner(videoRef.current, (result) => { if (result?.data) checkRef.current(result.data); }, { preferredCamera: "environment", highlightScanRegion: true, highlightCodeOutline: true, maxScansPerSecond: 4 });
        await scanner.start();
        if (stopped) scanner.stop();
      } catch (err) {
        console.error("เปิดกล้องสแกน QR error:", err);
        setCamError("เปิดกล้องไม่ได้ — ใช้เครื่องสแกนยิงลงช่องด้านล่างแทน");
      }
    };
    start();
    return () => {
      stopped = true;
      if (scanner) { scanner.stop(); scanner.destroy(); }
    };
  }, []);

  // a handheld scanner types the whole slip text: check by itself once it is complete
  useEffect(() => {
    if (!/\|\s*PFCM\s*$/i.test(text)) return undefined;
    const t = setTimeout(() => checkRef.current(text), 300);
    return () => clearTimeout(t);
  }, [text]);

  const onKeyDown = (e) => { if (e.key === "Enter") { e.preventDefault(); check(text); } };

  return (
    <Dialog open fullWidth maxWidth="xs">
      <DialogTitle sx={{ pb: 1 }}>สแกน QR ก่อน{label}</DialogTitle>
      <DialogContent>
        <Typography variant="body2" sx={{ mb: 1 }}>
          รถเข็น <b>{row.tro_id}</b> — สแกน QR ของรถเข็น หรือ QR บนสลีปของรายการบนรถเข็นคันนี้
        </Typography>
        <Box sx={{ position: "relative", width: "100%", aspectRatio: "4 / 3", bgcolor: "#000", borderRadius: 1, overflow: "hidden", mb: 1 }}>
          <video ref={videoRef} muted playsInline style={{ width: "100%", height: "100%", objectFit: "cover" }} />
        </Box>
        {camError && <Alert severity="warning" sx={{ mb: 1 }}>{camError}</Alert>}
        <TextField fullWidth size="small" autoFocus label="หรือใช้เครื่องสแกนยิงลงช่องนี้ แล้วกด Enter" value={text} onChange={(e) => { setText(e.target.value); setError(""); }} onKeyDown={onKeyDown} />
        {error && <Alert severity="error" sx={{ mt: 1 }}>{error}</Alert>}
      </DialogContent>
      <DialogActions>
        <Button onClick={onCancel}>ยกเลิก</Button>
        <Button variant="contained" onClick={() => check(text)} disabled={!text.trim()}>ตรวจสอบ</Button>
      </DialogActions>
    </Dialog>
  );
};
