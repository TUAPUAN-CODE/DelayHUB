import { useEffect, useState } from "react";
import axios from "axios";
import { COLD_PAIRS } from "./coldTimes";

const API_URL = import.meta.env.VITE_API_URL;

/*
 * Remark CS on every slip: one note per HU, typed when the preparation receives the HU from the big cold room (/prep/Sheet,
 * POST /api/prep/checkin/sap). A slip line finds it from what the slip knows about its material, in this order:
 *   mapping_id (its HU)  ·  hu  ·  mat + batch (the SAP receive of that batch)
 * Shown as "Remark CS: …", or "Remark CS: -" when there is none.
 *
 * The same answer carries the Stuff Chunk times of the trolley (เวลายัด / เวลาอบ / เวลาเริ่มกด, typed in the form "ใส่รถเข็น" of /prep/Sheet):
 * every slip line prints them under the Remark CS when there are any (backend lib/stuffChunk.js).
 * It also carries the big cold room times typed in that form (cold, by mapping_id only): the two Check Out slips print them (./coldTimes.js).
 *
 * The lines of a slip ask together (one GET /api/prep/remark-cs for everything asked in the same moment) and the answers are kept
 * for a minute, so a slip that renders again does not ask again.
 */
const TTL_MS = 60 * 1000;
const cache = new Map(); // key -> { text, at }
let pending = null;      // { keys: Set, promise }: asked in this moment, not sent yet
const inflight = new Map(); // key -> promise of the request that is loading it

const norm = (v) => (v === undefined || v === null ? "" : String(v).trim());
// mapping_id and the HU of SAP_Receive are INT: anything else (e.g. the HU of a packaging slip) is not one of them
const intId = (v) => { const n = Number(norm(v)); return norm(v) !== "" && Number.isInteger(n) && n > 0 && n <= 2147483647 ? n : null; };
const keysOf = ({ mappingId, hu, mat, batch }) => {
  const out = [];
  const m = intId(mappingId);
  if (m) out.push(`m:${m}`);
  const h = intId(hu);
  if (h) out.push(`h:${h}`);
  // a batch may be "B1, B2": every batch is a key
  if (norm(mat)) norm(batch).split(",").map((b) => b.trim()).filter(Boolean).forEach((b) => out.push(`b:${norm(mat)}|${b}`));
  return out;
};
const fresh = (k) => { const c = cache.get(k); return c && Date.now() - c.at < TTL_MS; };

const MAX_KEYS = 100; // the API reads at most 100 keys of each kind per request

const fetchKeys = async (all) => {
  for (let i = 0; i < all.length; i += MAX_KEYS) await fetchChunk(all.slice(i, i + MAX_KEYS)); // eslint-disable-line no-await-in-loop
};

const fetchChunk = async (keys) => {
  const mapping = keys.filter((k) => k.startsWith("m:")).map((k) => k.slice(2));
  const hus = keys.filter((k) => k.startsWith("h:")).map((k) => k.slice(2));
  const pairs = keys.filter((k) => k.startsWith("b:")).map((k) => k.slice(2));
  try {
    const res = await axios.get(`${API_URL}/api/prep/remark-cs`, { params: { mapping_ids: mapping.join(","), hus: hus.join(","), keys: pairs.join(",") } });
    const d = res.data?.data || {};
    const at = Date.now();
    const st = d.stuff || {};
    mapping.forEach((id) => cache.set(`m:${id}`, { text: d.mapping?.[id] || "", hu: d.mappingHu?.[id] ?? null, stuff: st.mapping?.[id] || null, cold: st.cold?.[id] || null, at }));
    hus.forEach((h) => cache.set(`h:${h}`, { text: d.hu?.[h] || "", stuff: st.hu?.[h] || null, at }));
    pairs.forEach((p) => cache.set(`b:${p}`, { text: d.matBatch?.[p] || "", stuff: st.matBatch?.[p] || null, at }));
  } catch (err) {
    console.error("[RemarkCs] load error:", err);
  }
};

/** makes sure the remarks of these sources are loaded (slips that print without a click can wait for it) */
export const loadRemarkCs = (sources) => {
  const want = (sources || []).flatMap(keysOf).filter((k) => !fresh(k));
  const waits = [...new Set(want.filter((k) => inflight.has(k)).map((k) => inflight.get(k)))]; // already being loaded: wait for that request
  const ask = want.filter((k) => !inflight.has(k));
  if (ask.length) {
    if (!pending) {
      const keys = new Set();
      // the lines rendered in the same moment go in one request
      const promise = new Promise((resolve) => setTimeout(resolve, 0))
        .then(() => { pending = null; return fetchKeys([...keys]); })
        .finally(() => keys.forEach((k) => { if (inflight.get(k) === promise) inflight.delete(k); }));
      pending = { keys, promise };
    }
    ask.forEach((k) => { pending.keys.add(k); inflight.set(k, pending.promise); });
    waits.push(pending.promise);
  }
  return Promise.all(waits).then(() => undefined);
};

/** the HU whose note a mapping shows (null when it has none / is not loaded) */
export const remarkCsHu = (mappingId) => cache.get(`m:${intId(mappingId)}`)?.hu ?? null;

/** the text for these sources from what is loaded ("" when none) */
export const remarkCsText = (sources) => {
  const texts = [];
  (sources || []).forEach((s) => {
    const hit = keysOf(s).map((k) => cache.get(k)?.text).find(Boolean);
    if (hit && !texts.includes(hit)) texts.push(hit);
  });
  return texts.join(" / ");
};

// ── Stuff Chunk ───────────────────────────────────────────────────────────────────────────────
export const STUFF_CHUNK_PAIRS = [
  { key: "stuff", label: "เวลายัด" },
  { key: "bake", label: "เวลาอบ" },
  { key: "press", label: "เวลาเริ่มกด" },
];
// "YYYY-MM-DD HH:mm" / "YYYY-MM-DDTHH:mm" -> { date: "DD/MM/YYYY", time: "HH:mm" }
const splitStamp = (v) => {
  const m = norm(v).match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
  return m ? { date: `${m[3]}/${m[2]}/${m[1]}`, time: `${m[4]}:${m[5]}` } : null;
};
const rangeText = (start, end) => {
  const s = splitStamp(start);
  const e = splitStamp(end);
  if (!s && !e) return "";
  if (s && e) return s.date === e.date ? `${s.date} ${s.time} - ${e.time}` : `${s.date} ${s.time} - ${e.date} ${e.time}`;
  return s ? `${s.date} ${s.time} - ?` : `? - ${e.date} ${e.time}`;
};
const linesOf = (pairs, times) => (!times ? [] : pairs
  .map(({ key, label }) => ({ label, text: rangeText(times[`${key}_start`] ?? times[`${key}Start`], times[`${key}_end`] ?? times[`${key}End`]) }))
  .filter((l) => l.text));
/**
 * the lines to print of Stuff Chunk times: [{ label, text }] (only the pairs that have a time)
 *   times = { stuff_start, stuff_end, bake_start, ... } (from the server) or { stuffStart, stuffEnd, ... } (the form)
 */
export const stuffChunkLines = (times) => linesOf(STUFF_CHUNK_PAIRS, times);
/** the same for the big cold room times typed in the form (the confirm page of "ใส่รถเข็น") */
export const coldTimesLines = (times) => linesOf(COLD_PAIRS, times);

/** the Stuff Chunk times of these sources from what is loaded (the first source that has them) or null */
export const stuffChunkOf = (sources) => {
  for (const s of sources || []) {
    const hit = keysOf(s).map((k) => cache.get(k)?.stuff).find(Boolean);
    if (hit) return hit;
  }
  return null;
};

/** loads the Remark CS of these sources (with their Stuff Chunk times) and renders again when they arrive */
const useRemarkCsLoad = (sources) => {
  const list = sources || [];
  const sig = JSON.stringify(list.map(keysOf));
  const [, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    loadRemarkCs(list).then(() => { if (alive) setTick((t) => t + 1); });
    return () => { alive = false; };
  }, [sig]); // eslint-disable-line react-hooks/exhaustive-deps
  return list;
};

/** the Stuff Chunk lines of these sources ([] while loading / when none) — for a slip that shows them in its own rows */
export const useStuffChunk = (sources) => stuffChunkLines(stuffChunkOf(useRemarkCsLoad(sources)));

/** the big cold room times typed for this trolley (null while loading / when none): only its own mapping, never those of another trolley with the same HU / batch */
export const useTypedColdTimes = (mappingId) => {
  useRemarkCsLoad([{ mappingId }]);
  return cache.get(`m:${intId(mappingId)}`)?.cold || null;
};

/** the Stuff Chunk times as lines "เวลายัด: …" (nothing when there are none) */
export const StuffChunkLines = ({ sources, mappingId, hu, mat, batch, style, className }) => {
  const lines = useStuffChunk(sources || [{ mappingId, hu, mat, batch }]);
  if (!lines.length) return null;
  return (
    <>
      {lines.map((l) => (
        <div key={l.label} className={className ? `stuff-chunk-line ${className}` : "stuff-chunk-line"} style={{ margin: "2px 0", overflowWrap: "break-word", ...style }}>
          <b>{l.label}:</b> {l.text}
        </div>
      ))}
    </>
  );
};

/** the Remark CS text of these sources ("" while loading / when none) — for a slip that shows it in its own row */
export const useRemarkCs = (sources) => {
  const list = sources || [];
  const sig = JSON.stringify(list.map(keysOf));
  const [text, setText] = useState(() => remarkCsText(list));
  useEffect(() => {
    let alive = true;
    loadRemarkCs(list).then(() => { if (alive) setText(remarkCsText(list)); });
    return () => { alive = false; };
  }, [sig]); // eslint-disable-line react-hooks/exhaustive-deps
  return text;
};

/**
 * One line "Remark CS: …" for a slip.
 *   sources = [{ mappingId, hu, mat, batch }] (a material made of several: all of them) — or the same fields as props for one source
 */
export const RemarkCsLine = ({ sources, mappingId, hu, mat, batch, label = "Remark CS", style, className, stuffChunk = true }) => {
  const list = useRemarkCsLoad(sources || [{ mappingId, hu, mat, batch }]); // renders again when the answer arrives
  const text = remarkCsText(list);
  const stuff = stuffChunk ? stuffChunkLines(stuffChunkOf(list)) : []; // loaded by the same request as the remark
  return (
    <>
      <div className={className ? `remark-cs-line ${className}` : "remark-cs-line"} style={{ margin: "2px 0", overflowWrap: "break-word", ...style }}>
        <b>{label}:</b> {text || "-"}
      </div>
      {stuff.map((l) => (
        <div key={l.label} className={className ? `stuff-chunk-line ${className}` : "stuff-chunk-line"} style={{ margin: "2px 0", overflowWrap: "break-word", ...style }}>
          <b>{l.label}:</b> {l.text}
        </div>
      ))}
    </>
  );
};

export default RemarkCsLine;
