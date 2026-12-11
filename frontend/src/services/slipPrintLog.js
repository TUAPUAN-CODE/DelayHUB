// Log of each print of a QC slip / "รอกลับมาเตรียม" slip of a mapping (table QcPrintLog, POST /api/qc/History/print-log).
// Shown as the print times after the printer icon on QC > ประวัติการตรวจ. Called by every place that prints these slips
// (QC check slip QC/QCCheck/Asset/Modal3.jsx — also used by the Sheet "ตรวจ QC" flow —, the history page reprint, the prep "รอกลับมาเตรียม" slip).
// Never blocks or fails the print: an error is only logged to the console.
import axios from "axios";

const API_URL = import.meta.env.VITE_API_URL;
export const SLIP_PRINTED_EVENT = "qc-slip-printed";

export const logSlipPrint = async (mappingId) => {
  const id = Number.parseInt(mappingId, 10);
  if (!Number.isInteger(id) || id <= 0) return null;
  try {
    const res = await axios.post(`${API_URL}/api/qc/History/print-log`, { mapping_id: id });
    const at = res.data?.data?.[0]?.printed_at || null;
    if (at) window.dispatchEvent(new CustomEvent(SLIP_PRINTED_EVENT, { detail: { mapping_id: id, printed_at: at } }));
    return at;
  } catch (err) {
    console.error("บันทึกเวลาพิมพ์สลีป error:", err);
    return null;
  }
};
