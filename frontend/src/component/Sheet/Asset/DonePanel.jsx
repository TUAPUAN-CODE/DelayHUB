import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import { Alert, Box, Button, Chip, FormControlLabel, MenuItem, Paper, Select, Switch, TextField, ToggleButton, ToggleButtonGroup } from "@mui/material";
import DataGrid from "../../Layout/DataGrid/DataGrid";
import { buildRows } from "./buildRows";
import { DEFAULT_EXT } from "./ColorSettings";
import HamsterLoader from "../../Layout/DataGrid/HamsterLoader";
import PictureAsPdfIcon from "@mui/icons-material/PictureAsPdf";
import GridOnIcon from "@mui/icons-material/GridOn";
import DoneExportDialog from "./DoneExportDialog";
import SameCodeBatchDialog from "./SameCodeBatchDialog";
import { SHIFT_COLUMN, shiftOf } from "./shift";
import useGridPrefs from "../../Layout/DataGrid/useGridPrefs";

const API_URL = import.meta.env.VITE_API_URL;
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const NO_TOOLS = { tools: () => [] };
const noKey = (r) => r.__key;
// "ดูเฉพาะวันนี้": the switch of each account (saved per user like the table settings, key below), the same on every Done page of that user
const TODAY_PREFS_KEY = "sheet-done-today";
const TODAY_PREFS_DEFAULT = { visible: [], ext: { todayOnly: false } };
// "2026-12-18 06:00:00" -> "18/12/2026 06:00"
const dmyHm = (v) => { const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}:\d{2})/.exec(v || ""); return m ? `${m[3]}/${m[2]}/${m[1]} ${m[4]}` : ""; };

/**
 * Done table: finished rows (บรรจุเสร็จ / สำเร็จ) are not part of the work table. Pick the date range (and a text) first, press the button, and only those rows are read from the database.
 * `gridProps` = the column / settings props of the work table, so both tables use the same columns and the same account settings.
 */
const DonePanel = ({ gridKey, gridProps }) => {
  const today = useMemo(() => new Date(), []);
  const [from, setFrom] = useState(() => ymd(new Date(today.getTime() - 7 * 86400000)));
  const [to, setTo] = useState(() => ymd(today));
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(2000);
  const [mappings, setMappings] = useState(null); // null = nothing searched yet
  const [info, setInfo] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [activeKey, setActiveKey] = useState(null);
  const [exportKind, setExportKind] = useState(null); // "pdf" | "excel"
  const [checkOpen, setCheckOpen] = useState(false); // ตรวจ Code/ไลน์เดียวกัน คนละ Batch (ปลา)
  const [shift, setShift] = useState("all"); // all | DS | NS — by the time packing was done (shift.jsx)
  const [gridShown, setGridShown] = useState(null); // rows the grid shows now (after its search / column filters)
  // ON = only today's working day (06:00 → 06:00 of the next day, worked out by the server's clock): no past days, the dates are not used
  const todayPrefs = useGridPrefs(TODAY_PREFS_KEY, TODAY_PREFS_DEFAULT);
  // page Setting (Supervisor): a Role can be locked to today — no switch, no dates, the server also answers with today only. null = not known yet
  const [lockedToday, setLockedToday] = useState(null);
  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const res = await axios.get(`${API_URL}/api/sheet/done-settings`);
        if (alive) setLockedToday(!!res.data?.data?.forced);
      } catch (err) {
        console.error("[Sheet] Done settings error:", err);
        if (alive) setLockedToday(false); // the setting could not be read: the page works as before
      }
    };
    load();
    return () => { alive = false; };
  }, []);
  const todayOnly = !!lockedToday || !!todayPrefs.ext?.todayOnly;
  const setTodayOnly = (on) => {
    todayPrefs.setExt({ todayOnly: on });
    // what is on screen may be from another range: clear it, the next "ดึงข้อมูล Done" reads with the new mode
    setMappings(null);
    setInfo(null);
    setGridShown(null);
    setError("");
  };

  const search = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      // a text search ignores the dates (the server looks in all finished rows); without text the dates apply
      // today only: the server takes today 06:00 → tomorrow 06:00 and the text search stays inside it
      const params = { q: q.trim(), limit };
      if (todayOnly) params.today = 1;
      else if (from && to) { params.date_from = from; params.date_to = to; }
      const res = await axios.get(`${API_URL}/api/sheet/done`, { params });
      if (!res.data?.success) throw new Error(res.data?.error || "ดึงข้อมูล Done ไม่สำเร็จ");
      setGridShown(null);
      setMappings(res.data.mappings || []);
      setInfo({ capped: !!res.data.capped, limit: res.data.limit, from: res.data.date_from, to: res.data.date_to, today: !!res.data.today, windowFrom: res.data.window_from, windowTo: res.data.window_to });
    } catch (err) {
      console.error("[Sheet] Done search error:", err);
      setError(err.response?.data?.error || err.message || "ดึงข้อมูล Done ไม่สำเร็จ");
    } finally {
      setLoading(false);
    }
  }, [from, to, q, limit, todayOnly]);

  // a Supervisor edit (ParentComponent) asks for the same search again, once the table has been searched
  const searchRef = useRef(search);
  searchRef.current = search;
  const searchedRef = useRef(false);
  searchedRef.current = mappings !== null;
  useEffect(() => {
    const again = () => { if (searchedRef.current) searchRef.current(); };
    window.addEventListener("sheet-edited", again);
    return () => window.removeEventListener("sheet-edited", again);
  }, []);

  // the shift picked above the table: the table and the exports both show only that shift
  const shiftCount = useMemo(() => {
    const n = { DS: 0, NS: 0 };
    (mappings || []).forEach((m) => { const s = shiftOf(m.sc_pack_date); if (s) n[s] += 1; });
    return n;
  }, [mappings]);
  const shown = useMemo(() => (mappings && shift !== "all" ? mappings.filter((m) => shiftOf(m.sc_pack_date) === shift) : mappings), [mappings, shift]);
  const rows = useMemo(() => (shown ? buildRows([], shown, {}, [], Date.now()) : []), [shown]);
  // the column "กะ" is only in this table: it is added once to the saved columns of every account (and can be sorted / filtered like any column)
  // in this table "Batch" is the STARTING batch (Batch.batch_before; the plan's batch when there is none): the converted batch has its own column "Batch แปลง"
  const columns = useMemo(() => [
    // Batch + Batch แปลง are frozen side by side (default of this table; accounts that saved their own frozen columns get it once, see ensureVisible)
    ...(gridProps.columns || []).map((c) => (c.key === "batch" ? { ...c, frozen: true, get: (r) => r.batch_before || r.batch_after || r.batch } : c.key === "batch_2x" ? { ...c, frozen: true } : c)),
    SHIFT_COLUMN,
  ], [gridProps.columns]);
  const ensureVisible = useMemo(() => [...(gridProps.ensureVisible || []), { key: "shift", after: "mapping_id" }, { key: "batch", move: true, pin: true }, { key: "batch_2x", after: "batch", move: true, pin: true }], [gridProps.ensureVisible]);

  // Export takes the rows of the shift picked above AND what the user narrowed the grid down to; its Date is filled from them:
  // every row packed on one day -> that day, else the fetched range when it is one day, else today
  const exportRows = useMemo(() => {
    if (!shown) return [];
    if (!gridShown) return shown;
    const ids = new Set(gridShown.map((r) => r.mapping_id).filter((v) => v !== null && v !== undefined));
    return shown.filter((m) => ids.has(m.mapping_id));
  }, [shown, gridShown]);
  const exportDate = useMemo(() => {
    const days = new Set(exportRows.map((r) => String(r.sc_pack_date || "").slice(0, 10)).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)));
    if (days.size === 1) return [...days][0];
    if (info?.from && info.from === info.to) return info.from;
    return "";
  }, [exportRows, info]);

  return (
    <Box sx={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
      <Paper variant="outlined" sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 1.25, px: 1.5, py: 1, mb: 1, flexShrink: 0 }}>
        {!lockedToday && (
          <FormControlLabel
            sx={{ mr: 0.5, "& .MuiFormControlLabel-label": { fontWeight: 700, whiteSpace: "nowrap" } }}
            control={<Switch checked={todayOnly} onChange={(e) => setTodayOnly(e.target.checked)} disabled={loading || lockedToday === null} />}
            label="ดูเฉพาะวันนี้"
            title="เปิด = ดูได้เฉพาะวันนี้ 06:00 ถึง 06:00 ของวันถัดไป (ย้อนหลังไม่ได้) · ปิด = เลือกช่วงวันที่ได้"
          />
        )}
        {todayOnly ? (
          <Chip
            color="primary" variant="outlined" sx={{ fontWeight: 600 }}
            title={lockedToday ? "Role นี้ถูกตั้งค่าให้ดูได้เฉพาะวันนี้ (หน้า Setting)" : undefined}
            label={info?.today && info.windowFrom ? `วันนี้ ${dmyHm(info.windowFrom)} – ${dmyHm(info.windowTo)}` : "วันนี้ 06:00 – 06:00 ของวันถัดไป"}
          />
        ) : (
          <>
            <TextField size="small" type="date" label="ตั้งแต่วันที่" value={from} onChange={(e) => setFrom(e.target.value)} InputLabelProps={{ shrink: true }} sx={{ width: 160 }} />
            <TextField size="small" type="date" label="ถึงวันที่" value={to} onChange={(e) => setTo(e.target.value)} InputLabelProps={{ shrink: true }} sx={{ width: 160 }} />
          </>
        )}
        <TextField
          size="small" label={todayOnly ? "ค้นหาข้อมูลของวันนี้" : "ค้นหาข้อมูลทั้งหมด"} value={q} onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") search(); }} sx={{ width: 330 }}
        />
        <Select size="small" value={limit} onChange={(e) => setLimit(Number(e.target.value))} sx={{ width: 190 }}>
          {[500, 2000, 5000, 10000].map((n) => <MenuItem key={n} value={n}>สูงสุด {n.toLocaleString()} แถว</MenuItem>)}
          <MenuItem value={0}>ทั้งหมด (ไม่จำกัดแถว)</MenuItem>
        </Select>
        <Button variant="contained" onClick={search} disabled={loading || lockedToday === null || (!todayOnly && !!from && !!to && from > to)}>{loading ? "กำลังดึง..." : "ดึงข้อมูล Done"}</Button>
        <ToggleButtonGroup size="small" exclusive value={shift} onChange={(_, v) => { if (v) setShift(v); }} sx={{ "& .MuiToggleButton-root": { textTransform: "none", px: 1.5, fontWeight: 700 } }}>
          <ToggleButton value="all">ทุกกะ{mappings ? ` (${mappings.length})` : ""}</ToggleButton>
          <ToggleButton value="DS" title="บรรจุเสร็จ 06:00–17:30">DS{mappings ? ` (${shiftCount.DS})` : ""}</ToggleButton>
          <ToggleButton value="NS" title="บรรจุเสร็จ 17:30–06:00">NS{mappings ? ` (${shiftCount.NS})` : ""}</ToggleButton>
        </ToggleButtonGroup>
        <Box sx={{ flex: 1 }} />
        <Button variant="outlined" disabled={!shown?.length || loading} onClick={() => setCheckOpen(true)}>ตรวจ Code เดียวกัน คนละ Batch (ปลา)</Button>
        <Button variant="outlined" color="error" startIcon={<PictureAsPdfIcon />} disabled={!exportRows.length || loading} onClick={() => setExportKind("pdf")}>Export PDF รายงาน Delay</Button>
        <Button variant="outlined" color="success" startIcon={<GridOnIcon />} disabled={!exportRows.length || loading} onClick={() => setExportKind("excel")}>Export Excel (F3PFPV04)</Button>
      </Paper>
      <SameCodeBatchDialog open={checkOpen} rows={shown} onClose={() => setCheckOpen(false)} />
      <DoneExportDialog open={!!exportKind} kind={exportKind} rows={exportRows} defaultDate={exportDate} onClose={() => setExportKind(null)} />
      {error && <Alert severity="error" sx={{ mb: 1 }}>{error}</Alert>}
      {info?.capped && !loading && (
        <Alert severity="warning" sx={{ mb: 1 }}>ข้อมูลถึงเพดาน {info.limit.toLocaleString()} แถว อาจยังมีแถวที่ไม่ได้แสดง — ลดช่วงวันที่หรือใส่คำค้นให้แคบลง หรือเพิ่มจำนวนสูงสุด</Alert>
      )}
      <div style={{ flex: 1, minHeight: 0, position: "relative" }}>
        <div style={{ position: "absolute", inset: 0 }}>
          {loading && !mappings?.length ? (
            <Paper variant="outlined" sx={{ height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 1, borderRadius: "16px" }}>
              <HamsterLoader />
              <span style={{ color: "#5B6B8C", fontWeight: 600 }}>กำลังดึงข้อมูลดำเนินการเสร็จสิ้น...</span>
            </Paper>
          ) : mappings === null ? (
            <Paper variant="outlined" sx={{ p: 4, textAlign: "center", color: "text.secondary" }}>
              {todayOnly
                ? "ยังไม่ได้ดึงข้อมูล — โหมดดูเฉพาะวันนี้ (06:00 ถึง 06:00 ของวันถัดไป) กด \"ดึงข้อมูล Done\""
                : "ยังไม่ได้ดึงข้อมูล — พิมพ์คำค้น (ค้นทุกคอลัมน์ ทุกวันที่) หรือเลือกช่วงวันที่ แล้วกด \"ดึงข้อมูล Done\""}
            </Paper>
          ) : (
            <DataGrid
              fill detail gridKey={gridKey} title="Done" defaultExt={DEFAULT_EXT} rows={rows} rowKey={noKey} loading={loading} hideReload ctx={NO_TOOLS}
              activeKey={activeKey} onRowClick={(r) => setActiveKey((k) => (k === r.__key ? null : r.__key))}
              searchPlaceholder="ค้นหาในผลลัพธ์ที่ดึงมา ... (คลิกแถวแล้วกด Detail → ผสมจาก เพื่อดูว่าผสมมาจากอะไร)" {...gridProps}
              columns={columns} ensureVisible={ensureVisible} onShownRowsChange={setGridShown}
            />
          )}
        </div>
      </div>
    </Box>
  );
};

export default DonePanel;
