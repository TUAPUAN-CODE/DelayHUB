import { useEffect, useState } from "react";
import axios from "axios";

const API_URL = import.meta.env.VITE_API_URL;

/**
 * The two switches of the Check Out cold-room slip (Sheet › Setting › "สลีปห้องเย็น", saved in /api/sheet/global-settings · slipFlags):
 *   editInModal — the slip dialog has an edit panel (weight, trays, times 00-23) that writes to the real data
 *   fifoNotice  — the slip prints "จ่ายไม่ FIFO" when the material left out of order (OFF = never printed)
 * Defaults = how the slip behaved before the switches existed.
 */
export const DEFAULT_SLIP_FLAGS = { editInModal: false, fifoNotice: true };

let cache = null; // { at, flags }
let inflight = null;
const TTL = 30_000;

export const loadSlipFlags = (force = false) => {
  if (!force && cache && Date.now() - cache.at < TTL) return Promise.resolve(cache.flags);
  if (!inflight) {
    inflight = axios.get(`${API_URL}/api/sheet/global-settings`)
      .then((res) => {
        const f = res.data?.data?.slipFlags || {};
        cache = { at: Date.now(), flags: { ...DEFAULT_SLIP_FLAGS, ...(typeof f.editInModal === "boolean" ? { editInModal: f.editInModal } : {}), ...(typeof f.fifoNotice === "boolean" ? { fifoNotice: f.fifoNotice } : {}) } };
        return cache.flags;
      })
      .catch((err) => { console.error("slip flags error:", err); return cache?.flags || DEFAULT_SLIP_FLAGS; })
      .finally(() => { inflight = null; });
  }
  return inflight;
};

/** the cache is dropped when the setting page saves, so the next slip already follows it */
export const resetSlipFlags = () => { cache = null; };

export const useSlipFlags = (active = true) => {
  const [flags, setFlags] = useState(cache?.flags || DEFAULT_SLIP_FLAGS);
  useEffect(() => {
    if (!active) return undefined;
    let live = true;
    loadSlipFlags().then((f) => { if (live) setFlags(f); });
    return () => { live = false; };
  }, [active]);
  return flags;
};
