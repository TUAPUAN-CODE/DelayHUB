// ห้องที่จอดในห้องเย็นบนสลีป (ใช้ร่วม: สลีปออกห้องเย็นใหญ่ ColdStorages/CheckOut/Asset/PrintModal.jsx และสลีปจากตาราง ColdStorage/.../checkout/PrintModal.jsx)
// ข้อมูล = cold_stays ที่ GET /api/coldstorage/history[/test]/:mapping_id ส่งมา (backend lib/coldRoomStay.js)
import { Box, Typography } from "@mui/material";
import { noDcsMinutes, parseColdStays, roomMoveCount, roomStays } from "../Sheet/Asset/coldStays.js";

const p2 = (n) => String(n).padStart(2, "0");
const toDate = (v) => { const d = new Date(String(v || "").replace(" ", "T")); return Number.isNaN(d.getTime()) ? null : d; };
const dayOf = (v) => { const d = toDate(v); return d ? `${p2(d.getDate())}/${p2(d.getMonth() + 1)}` : ""; };
// "13:00" / "21/12 01:00" (the date only when it is another day than `day`)
const stayTime = (v, day) => {
  const d = toDate(v);
  if (!d) return null;
  const dm = `${p2(d.getDate())}/${p2(d.getMonth() + 1)}`;
  return `${dm !== day ? `${dm} ` : ""}${p2(d.getHours())}:${p2(d.getMinutes())}`;
};
export const minutesText = (m) => (m >= 60 ? `${Math.floor(m / 60)} ชม. ${m % 60} นาที` : `${m} นาที`);

/**
 * DCS of one cold-room round without the time in rooms that do not count Delay (same rule as DBS2).
 * → { skip, text }: skip = minutes not counted (0 = none, the slip keeps its own DCS text), text = the counted time
 */
export const roundDcs = (comeDate, outDate, coldStays) => {
  const skip = noDcsMinutes(comeDate, outDate, parseColdStays(coldStays));
  const a = toDate(comeDate); const b = toDate(outDate);
  if (!skip || !a || !b) return { skip: 0, text: null };
  const whole = Math.floor(b.getTime() / 60000) - Math.floor(a.getTime() / 60000);
  return { skip, text: minutesText(Math.max(0, whole - skip)) };
};

/** block "ห้องที่จอด (ย้ายห้อง n ครั้ง)": one line per room with its times; nothing when no stay was recorded. Item = the slip's own line component */
const ColdStaySlip = ({ coldStays, fontSizes, Item, stillIn = false }) => {
  const rooms = roomStays(parseColdStays(coldStays));
  if (!rooms.length) return null;
  const moves = roomMoveCount(rooms);
  const firstDay = dayOf(rooms[0].in);
  return (
    <Box sx={{
      mt: 1, mb: 1, borderLeft: "3px solid #4527A0", borderRadius: "4px", backgroundColor: "#F6F3FF", padding: "6px 8px",
      "@media print": { marginTop: "3px", marginBottom: "3px", padding: "3px 5px", borderLeft: "2px solid #4527A0" },
    }}>
      <Typography variant="caption" sx={{
        color: "#4527A0", fontSize: fontSizes.label.screen, fontWeight: "bold", display: "block", mb: 0.5,
        "@media print": { fontSize: fontSizes.label.print, marginBottom: "2px" },
      }}>
        {moves > 0 ? `ห้องที่จอด (ย้ายห้อง ${moves} ครั้ง)` : "ห้องที่จอด"}
      </Typography>
      {rooms.map((st, idx) => {
        const from = stayTime(st.in, firstDay) || "-";
        const to = st.out ? stayTime(st.out, dayOf(st.in)) : stillIn ? "ยังอยู่" : "-";
        return (
          <Item
            key={`stay-${idx}`}
            label={`${idx > 0 ? "ย้ายไป " : ""}${st.room}${st.nodcs ? " (ไม่นับ Delay)" : ""}`}
            value={`${from} – ${to} น.`}
            fontSizes={fontSizes}
          />
        );
      })}
    </Box>
  );
};

export default ColdStaySlip;
