// ค่าที่ผูกกับ "เครื่อง/เบราว์เซอร์นี้" ไม่ใช่กับผู้ใช้ — ต้องไม่หายตอน login/logout
// (เดิม Login.jsx และ Logout.jsx เรียก localStorage.clear() ทำให้สวิตช์ "พิมพ์สลิปอัตโนมัติ" ถูกปิดเองทุกครั้งที่มีคนออกจากระบบ/เปิดหน้า login)
export const SLIP_PRINTER_ENABLE_KEY = "pfcm_rfid_slip_printer_enabled";
// how this device prints a slip (browser print / Print Agent + printer) — services/slipPrint.js
export const SLIP_PRINT_KEY = "pfcm_slip_print_config";
// line_id: the packing line of this tablet (picked in the Sheet toolbar, no more "select line" page after every login)
const DEVICE_KEYS = [SLIP_PRINTER_ENABLE_KEY, SLIP_PRINT_KEY, "line_id"];
// settings of the tables ("gridPrefs:<user_id>:<table>") are per user and are kept on purpose: they are the copy the table uses when the server has none
// (before: logging out wiped them, so the columns an account had chosen came back to the default after the next login)
const KEEP_PREFIXES = ["gridPrefs:"];

export const clearUserLocalStorage = () => {
  const keep = [];
  try {
    for (const k of DEVICE_KEYS) {
      const v = localStorage.getItem(k);
      if (v !== null) keep.push([k, v]);
    }
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (k && KEEP_PREFIXES.some((p) => k.startsWith(p))) keep.push([k, localStorage.getItem(k)]);
    }
    localStorage.clear();
    for (const [k, v] of keep) localStorage.setItem(k, v);
    sessionStorage.removeItem("sheetSettingUnlockToken"); // the edit permit (authClient UNLOCK_KEY) belongs to the user who leaves
    sessionStorage.removeItem("coldTimeUnlockToken"); // the same for the big cold room times (authClient COLD_TIME_UNLOCK_KEY)
  } catch (err) {
    console.error("clearUserLocalStorage error:", err);
  }
};
