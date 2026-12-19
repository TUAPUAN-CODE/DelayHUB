// Large cold rooms (cs_id >= 10) without Delay cold (DCS): temp below -18 °C, the time in them does not count.
// Same list as NO_DCS_CS_IDS in frontend/src/component/ColdStorages/RoomMonitor/Asset/csDelay.js — change both together.
const NO_DCS_CS_IDS = [10, 14, 21, 25, 26, 37, 38];

const isLargeRoom = (csId) => Number(csId) >= 10;
const isNoDcsRoom = (csId) => NO_DCS_CS_IDS.includes(Number(csId));

// cold_time is hours.minutes (1.30 = 1 h 30 min, -0.15 = 15 min over the limit)
const hmmToMinutes = (v) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  const abs = Math.abs(n);
  const mins = Math.floor(abs) * 60 + Math.round((abs - Math.floor(abs)) * 100);
  return n < 0 ? -mins : mins;
};

const minutesToHmm = (minutes) => {
  const total = Math.round(Math.abs(minutes));
  const v = Math.floor(total / 60) + (total % 60) / 100;
  return parseFloat((minutes < 0 ? -v : v).toFixed(2));
};

/**
 * cold_time to save when a trolley moves between a large room with DCS and one without (null = leave it).
 * Every page works the delay out as: left = cold_time - (now - latest cs_come_cold_date), and the check-out of a room
 * without DCS keeps cold_time. So:
 * - DCS -> no DCS: save what is left now, the clock stops (the time spent so far in the DCS room stays counted)
 * - no DCS -> DCS: add the time since the latest entry, so the clock goes on from the move (the time in the room without DCS is not counted)
 * @param coldTime   COALESCE(rmm.cold_time, rmg.cold), hours.minutes
 * @param elapsedMin minutes since the latest cs_come_cold_date
 */
const coldTimeAfterMove = (fromCsId, toCsId, coldTime, elapsedMin) => {
  if (!isLargeRoom(fromCsId) || !isLargeRoom(toCsId)) return null;
  const fromNoDcs = isNoDcsRoom(fromCsId);
  if (fromNoDcs === isNoDcsRoom(toCsId)) return null;
  const coldMin = hmmToMinutes(coldTime);
  const elapsed = Number(elapsedMin);
  if (coldMin === null || !Number.isFinite(elapsed) || elapsed < 0) return null;
  return minutesToHmm(fromNoDcs ? coldMin + elapsed : coldMin - elapsed);
};

module.exports = { NO_DCS_CS_IDS, isLargeRoom, isNoDcsRoom, hmmToMinutes, minutesToHmm, coldTimeAfterMove };
