import { useEffect, useMemo, useState } from "react";
import axios from "axios";
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Tooltip, Typography, CircularProgress } from "@mui/material";
import { ROOM_CONFIG } from "./largeRooms";
import { naturalSort, slotState, SLOT_LOOK } from "./slotLook";

axios.defaults.withCredentials = true;
const API_URL = import.meta.env.VITE_API_URL;

/**
 * Move a trolley that is already in a large cold room to a slot of another room (cs_id 10 - 46):
 * pick the room, then the free slot → PUT /coldstorages/move-room  { tro_id, cs_id, slot_id }
 */
const LargeMoveRoomDialog = ({ open, row, onClose, onDone }) => {
  const [slots, setSlots] = useState([]);
  const [loading, setLoading] = useState(false);
  const [csId, setCsId] = useState(null);
  const [slotId, setSlotId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const loadSlots = () => {
    setLoading(true);
    return axios.get(`${API_URL}/api/coldstorage/room`)
      .then((res) => setSlots(res.data?.slot || []))
      .catch((err) => { console.error("[LargeMoveRoomDialog] slots error:", err); setSlots([]); setError("โหลดช่องจอดไม่สำเร็จ"); })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    if (!open) return;
    setCsId(null); setSlotId(null); setError("");
    loadSlots();
  }, [open]);

  const stats = useMemo(() => {
    const m = new Map();
    slots.forEach((s) => {
      const v = m.get(s.cs_id) || { total: 0, free: 0 };
      v.total += 1;
      if (slotState(s) === "free") v.free += 1;
      m.set(s.cs_id, v);
    });
    return m;
  }, [slots]);

  const roomSlots = useMemo(() => slots.filter((s) => s.cs_id === csId).sort(naturalSort), [slots, csId]);
  const roomName = ROOM_CONFIG.find((r) => r.cs_id === csId)?.cs_name;

  const pickRoom = (id) => { setCsId(id); setSlotId(null); setError(""); };

  const submit = async () => {
    if (!csId || slotId === null) { setError("กรุณาเลือกห้องเย็นและช่องจอดปลายทาง"); return; }
    setBusy(true); setError("");
    try {
      await axios.put(`${API_URL}/api/coldstorages/move-room`, { tro_id: row.tro_id, cs_id: csId, slot_id: slotId });
      onDone?.(`ย้ายรถเข็น ${row.tro_id} จาก ${row.cs_name || "ห้องเดิม"} ไป ${roomName || `ห้อง ${csId}`} (ช่อง ${slotId}) แล้ว`);
      onClose();
    } catch (err) {
      console.error("[LargeMoveRoomDialog] move error:", err);
      setError(err.response?.data?.message || "ย้ายห้องเย็นไม่สำเร็จ");
      setSlotId(null);
      loadSlots(); // the slot may have been taken meanwhile: show the room as it is now
    } finally {
      setBusy(false);
    }
  };

  if (!row) return null;
  return (
    <Dialog open={open} onClose={(_, reason) => { if (reason !== "backdropClick" && !busy) onClose(); }} fullWidth maxWidth="md">
      <DialogTitle sx={{ fontSize: 18 }}>
        ย้ายห้องเย็น · รถเข็น {row.tro_id}
        <Typography variant="body2" color="text.secondary">
          {[row.mat_name, row.mat, row.cs_name && `ห้องเดิม ${row.cs_name}`].filter(Boolean).join(" · ") || "เลือกห้องปลายทาง แล้วเลือกช่องจอด"}
        </Typography>
      </DialogTitle>
      <DialogContent dividers>
        {error && <Alert severity="error" sx={{ mb: 1.5 }}>{error}</Alert>}
        <Typography sx={{ fontWeight: 600, mb: 1 }}>1. เลือกห้องปลายทาง</Typography>
        {loading && !slots.length ? (
          <Box sx={{ display: "grid", placeItems: "center", py: 4 }}><CircularProgress /></Box>
        ) : (
          <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(140px, 1fr))", gap: 1, mb: 2 }}>
            {ROOM_CONFIG.map((room) => {
              const st = stats.get(room.cs_id);
              const isCurrent = room.cs_id === row.cs_id;
              const full = !st || st.free === 0;
              const disabled = isCurrent || full;
              const active = csId === room.cs_id;
              return (
                <Box
                  key={room.cs_id}
                  onClick={() => !disabled && pickRoom(room.cs_id)}
                  sx={{
                    p: "8px 10px", borderRadius: "10px", textAlign: "center", fontSize: 13, cursor: disabled ? "not-allowed" : "pointer",
                    border: active ? "2px solid #1552F0" : "1.5px solid #E3E8F2",
                    background: active ? "#EAF0FF" : disabled ? "#F5F5F5" : "#fff", color: disabled ? "#B0BAC9" : "#1B2333", fontWeight: active ? 700 : 500,
                  }}
                >
                  {room.cs_name}
                  <div style={{ fontSize: 11, color: isCurrent ? "#B45309" : full ? "#E5484D" : "#6B7489", fontWeight: 400 }}>
                    {isCurrent ? "ห้องปัจจุบัน" : !st ? "ไม่มีช่องจอด" : st.free === 0 ? "เต็ม" : `ว่าง ${st.free} / ${st.total}`}
                  </div>
                </Box>
              );
            })}
          </Box>
        )}

        {csId && (
          <>
            <Typography sx={{ fontWeight: 600, mb: 1 }}>2. เลือกช่องจอดใน {roomName}</Typography>
            <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(82px, 1fr))", gap: 0.75, maxHeight: 320, overflowY: "auto", p: 0.5 }}>
              {roomSlots.map((s) => {
                const st = slotState(s);
                const look = SLOT_LOOK[st];
                const active = slotId !== null && String(slotId) === String(s.slot_id);
                return (
                  <Tooltip key={s.slot_id} title={st === "used" ? `รถเข็น ${s.tro_id}` : look.text}>
                    <span>
                      <Button
                        fullWidth disabled={st !== "free"} onClick={() => setSlotId(s.slot_id)}
                        sx={{
                          height: 50, borderRadius: 2, flexDirection: "column", lineHeight: 1.2, border: active ? "2px solid #1552F0" : `1px solid ${look.border}`,
                          bgcolor: active ? "#EAF0FF" : look.bg, color: active ? "#1552F0" : look.color,
                          "&:hover": { bgcolor: st === "free" ? "#DDF5E4" : undefined }, "&.Mui-disabled": { color: look.color },
                        }}
                      >
                        <span style={{ fontWeight: 600 }}>{s.slot_id}</span>
                        <span style={{ fontSize: 11 }}>{st === "used" ? s.tro_id : look.text}</span>
                      </Button>
                    </span>
                  </Tooltip>
                );
              })}
            </Box>
          </>
        )}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Typography variant="body2" color="text.secondary" sx={{ mr: "auto" }}>
          {csId ? `${roomName} · ${slotId === null ? "ยังไม่ได้เลือกช่อง" : `ช่อง ${slotId}`}` : "ยังไม่ได้เลือกห้อง"}
        </Typography>
        <Button onClick={onClose} disabled={busy}>ยกเลิก</Button>
        <Button variant="contained" onClick={submit} disabled={busy || !csId || slotId === null} startIcon={busy ? <CircularProgress size={16} /> : null}>
          ยืนยันย้ายห้อง
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default LargeMoveRoomDialog;
