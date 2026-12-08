import { useEffect, useState } from "react";
import axios from "axios";
import {
  Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, LinearProgress, MenuItem,
  Table, TableBody, TableCell, TableHead, TableRow, TextField, Tooltip, Typography,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import LockOpenIcon from "@mui/icons-material/LockOpen";
import { hasUnlock } from "../UnlockDialog";
import { getUnlockToken, setUnlockToken } from "../../../../services/authClient";

const API_URL = import.meta.env.VITE_API_URL;
const MAX_REASON = 200;
const errText = (err, fallback) => err.response?.data?.error || err.message || fallback;

/**
 * "QC Check" of a material in a cold room: pick a reason from the dropdown and save it on this row.
 * The list is shared by every account and starts empty; the + button beside the box adds a new reason (and picks it).
 * The bin button removes the picked reason from the list (saved QC Checks keep its name); the bin of a saved row removes a QC Check recorded by mistake.
 * Password: the same permit as editing in "ค้นหา mapping_id" — typed once, then this browser tab may delete (and edit there) until it expires,
 * the tab is closed or the user logs out. Every delete still asks for a confirmation.
 * Mounted once per opening (key): nothing picked is reset by the table reloading; a tap outside does not close it.
 */
const QcCheckDialog = ({ row, onClose, onSaved }) => {
  const [reasons, setReasons] = useState([]);
  const [reasonId, setReasonId] = useState("");
  const [history, setHistory] = useState([]);
  const [adding, setAdding] = useState(false);
  const [newReason, setNewReason] = useState("");
  const [removing, setRemoving] = useState(null); // { kind: "reason" | "check", id, title } that waits for the password
  const [password, setPassword] = useState("");
  const [unlocked, setUnlocked] = useState(hasUnlock);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const [list, past] = await Promise.all([
          axios.get(`${API_URL}/api/sheet/qc-check/reasons`),
          axios.get(`${API_URL}/api/sheet/qc-check`, { params: { mapping_id: row.mapping_id } }),
        ]);
        if (!alive) return;
        setReasons(list.data?.data || []);
        setHistory(past.data?.data || []);
      } catch (err) {
        console.error("[QcCheckDialog] load:", err);
        if (alive) setError(errText(err, "โหลดรายการสาเหตุไม่สำเร็จ"));
      } finally {
        if (alive) setLoading(false);
      }
    };
    load();
    return () => { alive = false; };
  }, [row.mapping_id]);

  const closeAdd = () => { setAdding(false); setNewReason(""); };
  const closeRemove = () => { setRemoving(null); setPassword(""); setError(""); };
  const askRemove = (target) => {
    closeAdd();
    setPassword("");
    setError("");
    setUnlocked(hasUnlock());
    setRemoving(target);
  };
  const askRemoveReason = () => {
    const picked = reasons.find((x) => x.reason_id === reasonId);
    if (picked) askRemove({ kind: "reason", id: picked.reason_id, title: `ลบสาเหตุ "${picked.reason_name}" ออกจากรายการ?` });
  };
  const askRemoveCheck = (h) => askRemove({ kind: "check", id: h.qc_check_id, title: `ลบรายการ "${h.reason_name}" ที่บันทึกเมื่อ ${h.created_at}?` });

  const remove = async () => {
    if (!removing || busy) return;
    const permitted = hasUnlock(); // it may have expired while the question was open
    if (!permitted) {
      setUnlocked(false);
      if (!password.trim()) { setError("กรุณาใส่รหัสผ่าน"); return; }
    }
    setBusy(true);
    setError("");
    try {
      if (!permitted) {
        const res = await axios.post(`${API_URL}/api/sheet/setting-unlock`, { password: password.trim(), user_id: parseInt(localStorage.getItem("user_id"), 10) });
        setUnlockToken(res.data.unlock);
        setUnlocked(true);
        setPassword("");
      }
      const path = removing.kind === "reason" ? "qc-check/reasons" : "qc-check";
      await axios.delete(`${API_URL}/api/sheet/${path}/${removing.id}`, { headers: { "X-Setting-Unlock": getUnlockToken() } });
      if (removing.kind === "reason") {
        setReasons((list) => list.filter((x) => x.reason_id !== removing.id));
        setReasonId("");
      } else {
        setHistory((list) => list.filter((x) => x.qc_check_id !== removing.id));
      }
      closeRemove();
    } catch (err) {
      console.error("[QcCheckDialog] remove:", err.response?.status || err.message);
      // the server refused the permit: forget it, the password is asked again
      if (err.response?.data?.code === "SETTING_UNLOCK_REQUIRED") { setUnlockToken(null); setUnlocked(false); }
      setError(errText(err, "ลบไม่สำเร็จ"));
    } finally {
      setBusy(false);
    }
  };

  const addReason = async () => {
    const name = newReason.trim();
    if (!name || busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await axios.post(`${API_URL}/api/sheet/qc-check/reasons`, { reason_name: name });
      const made = res.data?.data;
      if (!made) throw new Error(res.data?.error || "เพิ่มสาเหตุไม่สำเร็จ");
      setReasons((list) => [...list.filter((x) => x.reason_id !== made.reason_id), made].sort((a, b) => a.reason_name.localeCompare(b.reason_name, "th")));
      setReasonId(made.reason_id);
      closeAdd();
    } catch (err) {
      console.error("[QcCheckDialog] add reason:", err);
      setError(errText(err, "เพิ่มสาเหตุไม่สำเร็จ"));
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!reasonId) { setError("กรุณาเลือกสาเหตุ"); return; }
    setBusy(true);
    setError("");
    try {
      const res = await axios.post(`${API_URL}/api/sheet/qc-check`, { mapping_id: row.mapping_id, reason_id: reasonId });
      if (!res.data?.success) throw new Error(res.data?.error || "บันทึก QC Check ไม่สำเร็จ");
      onSaved("บันทึก QC Check สำเร็จ");
    } catch (err) {
      console.error("[QcCheckDialog] save:", err);
      setError(errText(err, "บันทึก QC Check ไม่สำเร็จ"));
      setBusy(false);
    }
  };

  return (
    <Dialog open onClose={(e, reason) => { if (!busy && reason !== "backdropClick") onClose(); }} disableEscapeKeyDown fullWidth maxWidth="sm">
      <DialogTitle sx={{ fontSize: 17, fontWeight: 700 }}>QC Check</DialogTitle>
      <DialogContent dividers>
        {unlocked && <Chip size="small" color="success" variant="outlined" icon={<LockOpenIcon />} label="ปลดล็อกแล้ว · ลบได้" sx={{ mb: 1 }} />}
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          {[row.tro_id && `รถเข็น ${row.tro_id}`, row.mat_name || row.mat, row.batch_after || row.batch, row.mapping_id && `รายการ ${row.mapping_id}`].filter(Boolean).join(" · ")}
        </Typography>
        {loading ? <LinearProgress /> : (
          <>
            <Box sx={{ display: "flex", gap: 1, alignItems: "center" }}>
              <TextField
                select size="small" label="สาเหตุ" value={reasonId} disabled={busy} sx={{ flex: 1, minWidth: 0 }}
                onChange={(e) => { setReasonId(e.target.value); closeRemove(); }}
              >
                {!reasons.length && <MenuItem disabled value="">ยังไม่มีสาเหตุ กด + เพื่อเพิ่ม</MenuItem>}
                {reasons.map((x) => <MenuItem key={x.reason_id} value={x.reason_id} sx={{ whiteSpace: "normal" }}>{x.reason_name}</MenuItem>)}
              </TextField>
              <Tooltip title="เพิ่มสาเหตุใหม่" arrow>
                <span>
                  <IconButton aria-label="เพิ่มสาเหตุใหม่" color="primary" disabled={busy || adding} onClick={() => { closeRemove(); setAdding(true); }} sx={{ border: "1px solid", borderColor: "divider", borderRadius: 2 }}>
                    <AddIcon />
                  </IconButton>
                </span>
              </Tooltip>
              {!!reasonId && (
                <Tooltip title="ลบสาเหตุที่เลือก" arrow>
                  <span>
                    <IconButton aria-label="ลบสาเหตุที่เลือก" color="error" disabled={busy} onClick={askRemoveReason} sx={{ border: "1px solid", borderColor: "divider", borderRadius: 2 }}>
                      <DeleteOutlineIcon />
                    </IconButton>
                  </span>
                </Tooltip>
              )}
            </Box>
            {adding && (
              <Box sx={{ display: "flex", gap: 1, alignItems: "center", flexWrap: "wrap", mt: 1.5 }}>
                <TextField
                  autoFocus size="small" label="สาเหตุใหม่" value={newReason} disabled={busy} inputProps={{ maxLength: MAX_REASON }} sx={{ flex: 1, minWidth: 200 }}
                  onChange={(e) => setNewReason(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addReason(); } }}
                />
                <Button variant="contained" size="small" onClick={addReason} disabled={busy || !newReason.trim()}>เพิ่มสาเหตุ</Button>
                <Button size="small" onClick={closeAdd} disabled={busy}>ยกเลิก</Button>
              </Box>
            )}
            {removing && (
              <Box sx={{ mt: 1.5, p: 1.5, border: "1px solid", borderColor: "error.light", borderRadius: 2 }}>
                <Typography variant="body2" sx={{ fontWeight: 700, mb: 1.5, overflowWrap: "anywhere" }}>{removing.title}</Typography>
                <Box sx={{ display: "flex", gap: 1, alignItems: "center", flexWrap: "wrap" }}>
                  {!unlocked && (
                    <TextField
                      key={`${removing.kind}-${removing.id}`} autoFocus size="small" type="password" label="รหัสผ่าน" autoComplete="off" value={password} disabled={busy} sx={{ flex: 1, minWidth: 180 }}
                      onChange={(e) => { setPassword(e.target.value); setError(""); }} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); remove(); } }}
                    />
                  )}
                  <Button variant="contained" color="error" size="small" onClick={remove} disabled={busy || (!unlocked && !password.trim())}>ยืนยันการลบ</Button>
                  <Button size="small" onClick={closeRemove} disabled={busy}>ยกเลิก</Button>
                </Box>
              </Box>
            )}
            {history.length > 0 && (
              <Box sx={{ mt: 2 }}>
                <Typography variant="body2" sx={{ fontWeight: 700, mb: 0.5 }}>สาเหตุที่บันทึกไว้</Typography>
                <Box sx={{ border: "1px solid #E3E9F6", borderRadius: 1, overflow: "auto", maxHeight: 220 }}>
                  <Table size="small" stickyHeader>
                    <TableHead>
                      <TableRow><TableCell>วันเวลา</TableCell><TableCell>สาเหตุ</TableCell><TableCell>ผู้บันทึก</TableCell><TableCell padding="checkbox" /></TableRow>
                    </TableHead>
                    <TableBody>
                      {history.map((h) => (
                        <TableRow key={h.qc_check_id}>
                          <TableCell sx={{ whiteSpace: "nowrap" }}>{h.created_at}</TableCell>
                          <TableCell>{h.reason_name}</TableCell>
                          <TableCell>{h.username || "-"}</TableCell>
                          <TableCell padding="checkbox">
                            <Tooltip title="ลบรายการที่บันทึกนี้" arrow>
                              <span>
                                <IconButton aria-label="ลบรายการที่บันทึกนี้" size="small" color="error" disabled={busy} onClick={() => askRemoveCheck(h)}>
                                  <DeleteOutlineIcon fontSize="small" />
                                </IconButton>
                              </span>
                            </Tooltip>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </Box>
              </Box>
            )}
          </>
        )}
        {error && <Alert severity="error" sx={{ mt: 1.5 }}>{error}</Alert>}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>ปิด</Button>
        <Button variant="contained" onClick={save} disabled={busy || loading || !reasonId || !!removing}>บันทึก</Button>
      </DialogActions>
    </Dialog>
  );
};

export default QcCheckDialog;
