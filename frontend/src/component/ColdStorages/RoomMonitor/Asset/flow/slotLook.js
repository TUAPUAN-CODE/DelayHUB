// Slot helpers shared by the large cold room dialogs (check-in, move room)
export const naturalSort = (a, b) => String(a.slot_id).localeCompare(String(b.slot_id), "en", { numeric: true });
export const slotState = (s) => {
  if (s.tro_id === "rsrv") return "reserved";
  if (s.tro_id) return "used";
  if (s.slot_status === false || s.slot_status === 0) return "off";
  return "free";
};
export const SLOT_LOOK = {
  free: { bg: "#F0FBF3", border: "#BFE8C9", color: "#16A34A", text: "ว่าง" },
  used: { bg: "#F5F7FB", border: "#E3E8F2", color: "#9AA3B5" },
  reserved: { bg: "#FFF8E6", border: "#FDE2A7", color: "#B45309", text: "จองอยู่" },
  off: { bg: "#F5F5F5", border: "#E3E8F2", color: "#B0BAC9", text: "ปิดใช้งาน" },
};
