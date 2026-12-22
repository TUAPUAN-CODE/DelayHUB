import { useEffect, useState } from "react";
import { Alert, Box, Button, Switch, TextField, Typography } from "@mui/material";
import axios from "axios";
import { DEFAULT_SLIP_FLAGS, resetSlipFlags } from "../../ColdStorage/RoomTableSupervisor/Asset/checkout/slipFlags";

const API_URL = import.meta.env.VITE_API_URL;

const ROWS = [
  ["editInModal", "แก้ไขข้อมูลในหน้าต่างพิมพ์สลีป Check Out ห้องเย็น", "เปิด = หน้าต่างพิมพ์สลีปมีส่วนแก้ไข น้ำหนัก จำนวนถาด และเวลาทุกช่อง (ใส่ 00–23 ไม่มี AM/PM) · กดบันทึกแล้วไปแก้ข้อมูลจริงในระบบด้วย"],
  ["fifoNotice", "แสดงข้อความ \"จ่ายไม่ FIFO\" ในสลีป Check Out ห้องเย็น", "ปิด = สลีปไม่แสดงข้อความว่าไม่ FIFO"],
];

/** switches of the Check Out cold-room slip (PUT /api/sheet/global-settings · slipFlags), saved with the setting password like the other tabs */
const SlipFlagSettings = ({ settings, onSaved }) => {
  const [flags, setFlags] = useState({ ...DEFAULT_SLIP_FLAGS, ...(settings?.slipFlags || {}) });
  const [password, setPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);

  useEffect(() => { setFlags({ ...DEFAULT_SLIP_FLAGS, ...(settings?.slipFlags || {}) }); }, [settings]);

  const toggle = (k) => { setFlags((f) => ({ ...f, [k]: !f[k] })); setMessage(null); };
  const save = async () => {
    if (!password.trim()) { setMessage({ ok: false, text: "กรุณาใส่รหัสผ่านก่อนบันทึก" }); return; }
    try {
      setSaving(true);
      const res = await axios.put(`${API_URL}/api/sheet/global-settings`, { password: password.trim(), slipFlags: flags });
      resetSlipFlags();
      onSaved?.(res.data.data);
      setPassword("");
      setMessage({ ok: true, text: "บันทึกแล้ว สลีปที่เปิดครั้งต่อไปจะเป็นไปตามนี้" });
    } catch (err) {
      console.error("[SlipFlagSettings] save error:", err);
      setMessage({ ok: false, text: err.response?.data?.error || "บันทึกไม่สำเร็จ กรุณาลองใหม่อีกครั้ง" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 2, maxWidth: 640 }}>
      <Typography sx={{ fontSize: 13, color: "text.secondary" }}>ค่ากลางของทุกบัญชี — สลีป Check Out ห้องเย็น</Typography>
      {ROWS.map(([k, title, hint]) => (
        <Box key={k} sx={{ display: "flex", alignItems: "flex-start", gap: 1, border: "1px solid #D5DFF2", borderRadius: 2, p: 1.5 }}>
          <Switch checked={!!flags[k]} onChange={() => toggle(k)} />
          <Box>
            <Typography sx={{ fontWeight: 700 }}>{title} — {flags[k] ? "ON" : "OFF"}</Typography>
            <Typography sx={{ fontSize: 12.5, color: "text.secondary" }}>{hint}</Typography>
          </Box>
        </Box>
      ))}
      <Box sx={{ display: "flex", gap: 1, alignItems: "center" }}>
        <TextField size="small" type="password" label="รหัสผ่าน" value={password} onChange={(e) => { setPassword(e.target.value); setMessage(null); }} />
        <Button variant="contained" onClick={save} disabled={saving}>บันทึก</Button>
      </Box>
      {message && <Alert severity={message.ok ? "success" : "error"}>{message.text}</Alert>}
    </Box>
  );
};

export default SlipFlagSettings;
