// ห้องที่วัตถุดิบจอดในห้องเย็น (row.cold_stays จาก backend lib/coldRoomStay.js: JSON [{ cs_id, room, in, out, nodcs }], เรียงตามเวลาเข้า)
// ใช้ร่วม: DBS2 (delayReportCore.js, dbs.js — ไม่นับเวลาในห้องที่ไม่คุม Delay), คอลัมน์ "ห้อง / ย้ายห้อง" ของตาราง, สลีป, หมายเหตุใน Excel F3PFPV04
// ไฟล์นี้ต้องเป็น JS ล้วน (ไม่มี JSX): backend โหลดผ่าน delayReportCore.js (lib/delayExport.js)

const toMin = (v) => {
  if (v === null || v === undefined || v === "" || v === "-") return null;
  const d = v instanceof Date ? v : new Date(typeof v === "string" ? v.replace(" ", "T") : v);
  const t = d.getTime();
  return Number.isNaN(t) ? null : Math.floor(t / 60000); // whole minutes, like calculateMinutesDifference
};

/** row.cold_stays (JSON text or array) → [{ cs_id, room, in, out, nodcs }] ; nothing / bad text → [] */
export const parseColdStays = (value) => {
  let list = value;
  if (typeof list === "string") {
    try { list = JSON.parse(list); } catch { return []; }
  }
  if (!Array.isArray(list)) return [];
  return list
    .filter((s) => s && s.in)
    .map((s) => ({ cs_id: Number(s.cs_id), room: s.room || (s.cs_id != null ? `ห้อง ${s.cs_id}` : "-"), in: s.in, out: s.out || null, nodcs: Number(s.nodcs) === 1 || s.nodcs === true }));
};

/**
 * Minutes of [pairIn, pairOut] spent in rooms that do not count Delay (nodcs). A stay still open ends at pairOut.
 * The stays are clamped to the round: a stay recorded outside the round (e.g. a trolley left in a slot after its check-out) changes nothing.
 */
export const noDcsMinutes = (pairIn, pairOut, stays) => {
  const a = toMin(pairIn);
  const b = toMin(pairOut);
  if (a === null || b === null || b <= a || !stays?.length) return 0;
  // the union of the no-DCS stays inside [a, b] (two stays never overlap in practice, but a double record must not count twice)
  const parts = stays
    .filter((s) => s.nodcs)
    .map((s) => [Math.max(a, toMin(s.in) ?? a), Math.min(b, s.out ? toMin(s.out) ?? b : b)])
    .filter(([x, y]) => y > x)
    .sort((p, q) => p[0] - q[0]);
  let total = 0; let end = -Infinity;
  parts.forEach(([x, y]) => {
    if (y <= end) return;
    total += y - Math.max(x, end);
    end = y;
  });
  return total;
};

/** consecutive stays in the same room (a slot change inside the room) become one stay */
export const roomStays = (stays) => {
  const out = [];
  (stays || []).forEach((s) => {
    const last = out[out.length - 1];
    if (last && last.cs_id === s.cs_id && last.out && last.out.slice(0, 16) === String(s.in).slice(0, 16)) last.out = s.out;
    else out.push({ ...s });
  });
  return out;
};

const p2 = (n) => String(n).padStart(2, "0");
const hhmm = (v) => { const m = toMin(v); if (m === null) return "-"; const d = new Date(m * 60000); return `${p2(d.getHours())}:${p2(d.getMinutes())}`; };
const ddmm = (v) => { const m = toMin(v); if (m === null) return ""; const d = new Date(m * 60000); return `${p2(d.getDate())}/${p2(d.getMonth() + 1)}`; };

/** number of room changes (a slot change in the same room is not counted) */
export const roomMoveCount = (stays) => Math.max(0, roomStays(stays).length - 1);

/**
 * "Chill 4 13:00–14:00 → ห้อง 14 14:00–15:00 (ไม่นับ Delay)" — the date (dd/mm) is written when a stay starts on another day than the first one.
 * opts.open = text of a stay that is still open (default "ยังอยู่")
 */
export const staysText = (stays, opts = {}) => {
  const list = roomStays(stays);
  if (!list.length) return "";
  const firstDay = ddmm(list[0].in);
  return list.map((s) => {
    const day = ddmm(s.in);
    const from = `${day !== firstDay ? `${day} ` : ""}${hhmm(s.in)}`;
    const to = s.out ? `${ddmm(s.out) !== day ? `${ddmm(s.out)} ` : ""}${hhmm(s.out)}` : (opts.open ?? "ยังอยู่");
    return `${s.room} ${from}–${to}${s.nodcs ? " (ไม่นับ Delay)" : ""}`;
  }).join(" → ");
};

/** the row's stays, or [] (rows read before the table existed have none) — parsed once per row (the table asks for every render / sort / filter) */
const PARSED = new WeakMap();
export const rowColdStays = (row) => {
  if (!row || typeof row !== "object") return [];
  const hit = PARSED.get(row);
  if (hit && hit.src === row.cold_stays) return hit.list;
  const list = parseColdStays(row.cold_stays);
  PARSED.set(row, { src: row.cold_stays, list });
  return list;
};

const timeOf = (v) => (v && v !== "-" ? hhmm(v) : null);
const round = (label, a, b) => (timeOf(a) ? `${label} ${timeOf(a)}–${timeOf(b) ?? "ยังอยู่"}` : null);

/**
 * Cold-room part of the Remark of the Delay report (PDF F3PFPF67, Excel F3PFPV04, DocHUB): the form has columns only for cold room rounds 1–2,
 * so the rest of the time DBS2 counts is written here.
 *  - with recorded stays: the rooms in order with their times, "(ไม่นับ Delay)" on rooms DBS2 does not count — when the row was in a large room,
 *    changed room, or stayed in a room that does not count
 *  - rows from before the stays were recorded: cold room round 3 and the large-room rounds, which have no column in the form
 */
export const coldRemark = (row) => {
  const stays = rowColdStays(row);
  if (stays.length) {
    const show = stays.some((s) => s.cs_id >= 10 || s.nodcs) || roomMoveCount(stays) > 0;
    return show ? `ห้องเย็น: ${staysText(stays)}` : "";
  }
  if (!row) return "";
  const parts = [
    round("ห้องเย็น 3", row.come_cold_date_three, row.out_cold_date_three),
    round("ห้องเย็นใหญ่ 1", row.cs_come_cold_date, row.cs_out_cold_date),
    round("ห้องเย็นใหญ่ 2", row.cs_come_cold_date_two, row.cs_out_cold_date_two),
    round("ห้องเย็นใหญ่ 3", row.cs_come_cold_date_three, row.cs_out_cold_date_three),
    round("ห้องเย็นใหญ่ 4", row.cs_come_cold_date_four, row.cs_out_cold_date_four),
  ].filter(Boolean);
  return parts.join(", ");
};
