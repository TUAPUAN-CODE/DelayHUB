import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import { Btn, Segmented, Spinner, Tag } from './TraceAtoms';
import { T, inputCss } from './tracebackUI';
import { traceCodes, PACK_STATUS_OPTIONS } from './traceForm';
import { fmtDay } from './tracebackCore';
import { buildReport, visibleColumns, readColSettings, saveColSettings, TABLES } from './batchReport';
import { startingBatches, missingList, missingLine, hiddenByStatus, mesNotes, reportNotes } from './batchReportCore';
import { loadMes, MES_PER_CALL } from './mesLoad';
import { exportReportExcel, exportReportPdf, exportDelayDocExcel, exportDelayDocPdf } from './batchReportExport';
import { DataTable, PkgDocDialog } from './BatchReportParts';
import { buildMesDocs } from './mesDocs';
import { DocCard } from './MesDocView';
import { safeFileName } from './mesDocExport';
import MesIntakeDialog from './MesIntakeDialog';
import WoDetailDialog from './WoDetailDialog';
import { linkBtn, box } from './batchReportStyle';

const API_URL = import.meta.env.VITE_API_URL;
const condText = (f) => {
  const t = [];
  const codes = traceCodes(f);
  if (codes.length) t.push(`Batch ${codes.join(', ')}`);
  if (f.doc_no) t.push(`เอกสาร ${f.doc_no}`);
  if (f.code) t.push(`Code ${f.code}`);
  if (f.mat) t.push(`Mat ${f.mat}`);
  if (f.mat_name) t.push(f.mat_name);
  if (f.rmm_line_name) t.push(`ไลน์ ${f.rmm_line_name}`);
  if (f.supplier) t.push(`ผู้ขาย ${f.supplier}`);
  if (f.from) t.push(!f.single && f.to ? `วันที่บรรจุ ${fmtDay(f.from)} - ${fmtDay(f.to)}` : `วันที่บรรจุ ${fmtDay(f.from)}`);
  else if (!f.single && f.to) t.push(`วันที่บรรจุ ถึง ${fmtDay(f.to)}`);
  if (f.pack_status !== 'packed') t.push(PACK_STATUS_OPTIONS.find((o) => o.value === f.pack_status)?.label || '');
  return t.filter(Boolean).join(' · ') || 'ทุกเงื่อนไข';
};
const EMPTY = { data: null, loading: false, error: '', codes: [], cond: '', status: '' };
const NO_MES = { loading: false, done: 0, total: 0, result: null };
/** the receiving documents of the MES of these Batches: { error, done, total, skipped, capped, groups (buildMesDocs), list } — null = stopped on the way */
const fetchMes = async (batches, options) => {
  const result = await loadMes(batches, async (part) => {
    const res = await axios.get(`${API_URL}/api/mesdoc/by-batch`, { params: { batch: part.join(',') }, timeout: 90000 });
    if (!res.data?.success) throw new Error(res.data?.error || 'ค้นหาไม่สำเร็จ');
    return res.data;
  }, options);
  if (!result) return null;
  if (result.error) console.error('mesdoc (batch report) error:', result.error);
  const groups = buildMesDocs(result.data);
  // lot = the lot of the document · one document for several lots has none (lots = all of them)
  return { ...result, groups, list: groups.flatMap((g) => g.models.map((m, i) => ({ doc: g.doc, lot: g.lots.length === g.models.length ? g.lots[i] : null, lots: g.lots, m }))) };
};

/** Batch ที่ค้นหาแต่ไม่มีแถวในตาราง + เหตุผลของแต่ละตัว (+ ปุ่มค้นหาใหม่แบบทุกสถานะ เมื่อสถานะที่เลือกเป็นตัวที่ซ่อนไว้) */
const MissingBatches = ({ missing, onAllStatus }) => {
  const list = missingList(missing);
  if (!list.length) return null;
  return (
    <div style={{ border: `1px solid ${T.orangeLine}`, background: T.orangeSoft, borderRadius: 10, padding: '9px 12px', margin: '4px 0 8px', fontSize: 12.5, color: T.text }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <b>{`Batch ที่ค้นหาแต่ไม่มีในตาราง (${list.length})`}</b>
        {hiddenByStatus(missing).length > 0 && <Btn variant="outline" onClick={onAllStatus} style={{ height: 32 }}>ค้นหาใหม่แบบทุกสถานะ</Btn>}
      </div>
      <div style={{ maxHeight: 180, overflow: 'auto', marginTop: 4 }}>
        {list.map((m) => (
          <div key={m.batch} style={{ display: 'flex', gap: 8, padding: '1px 0' }}>
            <span style={{ fontFamily: 'ui-monospace,monospace', fontWeight: 700 }}>{m.batch}</span>
            <span>{m.why}</span>
          </div>
        ))}
      </div>
    </div>
  );
};

/** ตั้งค่าคอลัมน์: เปลี่ยนชื่อ / ซ่อน ของทั้ง 3 ตาราง (ใช้กับการแสดงผลและการ Export) — ปิดได้จากปุ่มเท่านั้น */
const ColumnSettingsDialog = ({ open, value, onClose, onSave }) => {
  const [draft, setDraft] = useState(value);
  const [table, setTable] = useState('main');
  const t = TABLES.find((x) => x.id === table);
  const s = draft[table] || {};
  const setCol = (key, part, v) => setDraft((d) => ({ ...d, [table]: { ...(d[table] || {}), [part]: { ...((d[table] || {})[part] || {}), [key]: v } } }));
  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth TransitionProps={{ onEnter: () => setDraft(value) }}>
      <DialogTitle>ตั้งค่าคอลัมน์</DialogTitle>
      <DialogContent>
        <div style={{ margin: '10px 0' }}><Segmented value={table} onChange={setTable} options={TABLES.map((x) => ({ value: x.id, label: x.title }))} /></div>
        <div style={{ fontSize: 12, color: T.text2, marginBottom: 8 }}>เปลี่ยนชื่อคอลัมน์หรือติ๊กออกเพื่อซ่อน — ตารางหลัก: ไฟล์ Excel / PDF ใช้ชื่อและคอลัมน์ตามนี้ · เอกสาร Delay / บรรจุภัณฑ์ในไฟล์พิมพ์ตามฟอร์ม F3PFPF67 / F3QCSM21 (ตั้งค่านี้มีผลกับตารางบนหน้าจอเท่านั้น)</div>
        {t.columns.map((c) => (
          <div key={c.key} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '4px 0' }}>
            <input type="checkbox" checked={!s.hidden?.[c.key]} onChange={(e) => setCol(c.key, 'hidden', !e.target.checked)} aria-label={c.label} />
            <span style={{ width: 150, fontSize: 12.5, color: T.text2 }}>{c.label}</span>
            <input value={s.labels?.[c.key] || ''} onChange={(e) => setCol(c.key, 'labels', e.target.value)} placeholder={c.label} style={{ ...inputCss, height: 32 }} />
          </div>
        ))}
      </DialogContent>
      <DialogActions>
        <Btn variant="ghost" onClick={() => setDraft((d) => ({ ...d, [table]: {} }))}>คืนค่าเริ่มต้น (ตารางนี้)</Btn>
        <Btn variant="ghost" onClick={onClose}>ยกเลิก</Btn>
        <Btn variant="blue" onClick={() => onSave(draft)}>บันทึก</Btn>
      </DialogActions>
    </Dialog>
  );
};

/** เอกสาร Delay 1 กะ (ฟอร์ม F3PFPF67) — ทุกแถว Done ของวัน / กะ / ไลน์นั้น แถวที่ค้นเจอมีป้าย TB กำกับ แถวเกินมาตรฐานสีแดง */
const DelayDocSection = ({ d, cols, model, busy, run }) => (
  <div style={{ marginBottom: 16 }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
      <div style={{ fontSize: 13.5, fontWeight: 700, color: T.text }}>
        {`${d.no} · F3PFPF67 · ${d.title}`}{d.plant ? ` · Plant ${d.plant}` : ''}
        <span style={{ fontWeight: 400, color: T.text2 }}>{` · ${d.rows.length} แถว${d.tbs.length ? ` · เกี่ยวข้อง ${d.tbs.join(', ')}` : ''}`}</span>
      </div>
      <div style={{ display: 'flex', gap: 6 }}>
        <Btn variant="outline" disabled={!!busy} onClick={() => run(`dx${d.no}`, () => exportDelayDocExcel(model, d))}>Excel</Btn>
        <Btn variant="outline" disabled={!!busy} onClick={() => run(`dp${d.no}`, () => exportDelayDocPdf(model, d))}>PDF</Btn>
      </div>
    </div>
    <DataTable
      cols={cols}
      rows={d.lines}
      rowKey={(x, i) => `${d.key}-${i}`}
      maxHeight={420}
      tone={(x) => (x.over ? T.badSoft : x.matched ? T.blueSoft : undefined)}
    />
  </div>
);

/**
 * แท็บ "รายงาน Batch": ผลค้นหาจัดเป็นตารางแบบ TB-1, TB-2 … (หลายวันที่ / หลาย Mat แยกแถว) + รายงาน Delay + เอกสารใช้บรรจุภัณฑ์ที่เกี่ยวข้อง
 * ค้นหาผ่าน ref.search() (ปุ่มค้นหาของ SearchPanel) ด้วยเงื่อนไขเดียวกับแท็บ Batch ตั้งต้น ↔ 2X + ผู้ขาย · ช่อง "เรียงลำดับผลลัพธ์" มีผลทันทีไม่ต้องค้นใหม่
 * onAllStatus = ตั้งสถานะเป็น "ทุกสถานะวัตถุดิบ" แล้วค้นหาใหม่
 */
const BatchReportView = forwardRef(({ form, onAllStatus }, ref) => {
  const formRef = useRef(form);
  formRef.current = form;
  const reqId = useRef(0);                            // the newest search: the answer of an older one is dropped
  const [state, setState] = useState(EMPTY);
  const [view, setView] = useState('main');
  const [focus, setFocus] = useState(null);           // TB row whose Delay / packaging is shown alone
  const [settings, setSettings] = useState(readColSettings);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [doc, setDoc] = useState(null);
  const [mesOpen, setMesOpen] = useState(false);
  const [woRow, setWoRow] = useState(null);           // the main-table row whose ingredient WOs are shown
  const [busy, setBusy] = useState('');
  const [mes, setMes] = useState(NO_MES);
  const mesJob = useRef(null);                        // the loading of the receiving documents of the report on the screen: { key, stopped, failed, promise }

  const search = useCallback(async () => {
    const f = formRef.current;
    const codes = traceCodes(f);
    const id = ++reqId.current;
    setState((s) => ({ ...s, loading: true, error: '' }));
    setFocus(null);
    try {
      const res = await axios.get(`${API_URL}/api/traceback/batch-report`, {
        params: {
          batch: codes.join(','), mat: f.mat, mat_name: f.mat_name, code: f.code, doc_no: f.doc_no, line: f.rmm_line_name, supplier: f.supplier,
          pack_status: f.pack_status, from: f.from, to: f.single ? f.from : f.to,
        },
      });
      if (id !== reqId.current) return;
      if (!res.data?.success) throw new Error(res.data?.error || 'ค้นหาไม่สำเร็จ');
      setState({ data: res.data.data, loading: false, error: '', codes, cond: condText(f), status: f.pack_status });
    } catch (e) {
      if (id !== reqId.current) return;
      console.error('batch-report error:', e);
      setState({ ...EMPTY, error: e.response?.data?.error || e.message || 'ค้นหาไม่สำเร็จ', codes });
    }
  }, []);
  useImperativeHandle(ref, () => ({ search, reset: () => { reqId.current += 1; setState(EMPTY); setFocus(null); setView('main'); } }), [search]);

  const { sort } = form;
  const built = useMemo(() => (state.data ? buildReport(state.data, state.codes, sort) : { rows: [], docs: [], reports: [] }), [state.data, state.codes, sort]);
  const { rows, docs, reports } = built;
  useEffect(() => { setFocus(null); }, [sort]);        // the TB numbers follow the order of the table

  /* ── เอกสารรับเข้าจาก MES ของ Batch ตั้งต้นในรายงาน: ไม่เกิน 1 คำขอ (30 Batch) = โหลดมาพร้อมผลค้นหา · มากกว่านั้น = โหลดเมื่อเปิดแท็บ "เอกสารรับเข้า" หรือกด Full Export (mesLoad.js) ── */
  const mesKey = useMemo(() => startingBatches(state.data?.rows, state.codes).join('\n'), [state.data, state.codes]);
  const mesBatches = useMemo(() => (mesKey ? mesKey.split('\n') : []), [mesKey]);
  /** the running / finished load of this report, started when there is none (again = once more after a failure); resolves to null when a new search replaced it */
  const loadMesDocs = useCallback((again = false) => {
    if (mesJob.current && !again) return mesJob.current.promise;
    if (mesJob.current) mesJob.current.stopped = true;
    const job = { key: mesKey, stopped: false, failed: false, promise: null };
    mesJob.current = job;
    setMes({ ...NO_MES, loading: true, total: mesBatches.length });
    job.promise = fetchMes(mesBatches, {
      isStopped: () => job.stopped,
      onProgress: (done, total) => { if (!job.stopped) setMes((m) => ({ ...m, done, total })); },
    }).then((result) => {
      if (!result || job.stopped) return null;
      job.failed = !!result.error;
      setMes({ loading: false, done: result.done, total: result.total, result });
      return result;
    });
    return job.promise;
  }, [mesKey, mesBatches]);
  useEffect(() => {                                    // a new report: what was loaded for the one before it is dropped
    const job = mesJob.current;
    if (!job || (job.key === mesKey && !job.failed)) return;   // the same Batches: the documents (loaded or still loading) are right for this report too
    job.stopped = true;
    mesJob.current = null;
    setMes(NO_MES);
  }, [state.data, mesKey]);
  useEffect(() => {
    if (mesBatches.length && (mesBatches.length <= MES_PER_CALL || view === 'mes')) loadMesDocs();
  }, [state.data, mesBatches, view, loadMesDocs]);
  useEffect(() => () => { if (mesJob.current) mesJob.current.stopped = true; }, []);
  const mesGroups = mes.result?.groups || [];
  const mesCount = mes.result?.list.length || 0;
  const mesLack = useMemo(() => mesNotes(mes.result), [mes.result]);
  const mesLabel = mes.loading ? (mes.total > MES_PER_CALL ? `${mes.done}/${mes.total} Batch` : '…')
    : !mes.result && mesBatches.length ? 'กดเพื่อโหลด'
      : mes.result?.error && !mesCount ? 'โหลดไม่สำเร็จ' : `${mesCount} ฉบับ`;

  const notes = useMemo(() => reportNotes(state.data), [state.data]);
  const model = useMemo(() => ({
    rows, docs, reports, settings, cond: state.cond, mes: mes.result?.list || [], mesNotes: mesNotes(mes.result),
    notes: [...notes.warn, ...notes.bad, missingLine(state.data?.missing)].filter(Boolean),
  }), [rows, docs, reports, settings, state.cond, state.data, mes.result, notes]);
  const mainCols = useMemo(() => visibleColumns('main', settings), [settings]);
  const delayCols = useMemo(() => visibleColumns('delay', settings), [settings]);
  const pkgCols = useMemo(() => visibleColumns('pkg', settings), [settings]);

  const shownDocs = focus ? docs.filter((d) => d.tbs.includes(focus)) : docs;
  const shownReports = focus ? reports.filter((p) => p.tbs.includes(focus)) : reports;
  const openTb = (tb, kind) => { setFocus(tb); setView(kind); };
  const run = async (key, fn) => {
    setBusy(key);
    try { await fn(); } catch (e) { console.error('export error:', e); alert(`ส่งออกไม่สำเร็จ: ${e.message}`); } finally { setBusy(''); }
  };
  // a file with the receiving documents waits until they are all here; what could not be loaded is written in the file
  const runWithMes = (key, m, write) => run(key, async () => {
    const result = await loadMesDocs();
    if (result) await write({ ...m, mes: result.list, mesNotes: mesNotes(result) });   // null: another search took the place of this report
  });
  const onSaveSettings = (s) => { setSettings(saveColSettings(s)); setSettingsOpen(false); };

  const mainCell = (c, r) => {
    if (c.link === 'delay' && r.docs.length) return <button type="button" style={linkBtn} onClick={() => openTb(r.no, 'delay')}>{c.value(r)}</button>;
    if (c.link === 'pkg' && r.report_ids.length) return <button type="button" style={linkBtn} onClick={() => openTb(r.no, 'pkg')}>{c.value(r)}</button>;
    if (c.link === 'wo' && r.wos?.length) return <button type="button" style={{ ...linkBtn, whiteSpace: 'normal', textAlign: 'left' }} onClick={() => setWoRow(r)} title="ดูเคมี / ส่วนผสม · Batch · ผู้ขาย · ผลตรวจรับ">{c.value(r)}</button>;
    if (c.key === 'prod_date' && !r.day) return <Tag tone="plain">{c.value(r)}</Tag>;
    return undefined;
  };
  const pkgCell = (c, p) => (c.key === 'report_id'
    ? <button type="button" style={linkBtn} onClick={() => setDoc(p)}>{p.report_id}</button>
    : undefined);

  if (state.loading) return <div style={{ padding: 18, display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, color: T.text2 }}><Spinner size={16} />กำลังค้นหา...</div>;
  if (state.error) return <div style={{ padding: '8px 2px', color: T.bad, fontSize: 13 }}>{state.error}</div>;
  if (!state.data) return null;
  const noteLines = [...notes.warn.map((t) => [t, T.orange]), ...notes.bad.map((t) => [t, T.bad])]
    .map(([t, color]) => <div key={t} style={{ padding: '4px 2px', color, fontSize: 12.5 }}>{t}</div>);
  if (!rows.length) {
    const missing = state.data.missing || [];
    return (
      <div>
        <div style={{ fontSize: 12.5, color: T.text2, marginBottom: 6 }}>{state.cond}</div>
        {noteLines}
        <div style={box}>
          <div style={{ fontWeight: 600, color: T.text }}>ไม่พบข้อมูล</div>
          {state.data.supplier?.batches === 0 && <div style={{ marginTop: 4 }}>ระบบ MES ไม่มีใบรับเข้าของผู้ขายรายนี้</div>}
          {!state.codes.length && state.status === 'packed' && (
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginTop: 4 }}>
              <span>กำลังดูเฉพาะวัตถุดิบที่บรรจุเสร็จแล้ว</span>
              <Btn variant="outline" onClick={onAllStatus} style={{ height: 32 }}>ค้นหาใหม่แบบทุกสถานะ</Btn>
            </div>
          )}
          {missing.some((m) => !m.total) && <div style={{ marginTop: 4 }}>ถ้ารหัสที่ค้นหาเป็น Lot บรรจุภัณฑ์ หรือ Batch เคมี ให้เปิดแท็บของรายงานนั้นด้านบน</div>}
        </div>
        <div style={{ marginTop: 8 }}><MissingBatches missing={missing} onAllStatus={onAllStatus} /></div>
      </div>
    );
  }

  const partName = { main: 'ตารางหลัก', delay: 'Delay', pkg: 'บรรจุภัณฑ์', mes: 'เอกสารรับเข้า' }[view];
  const partOnly = { main: view === 'main', delay: view === 'delay', pkg: view === 'pkg', mes: view === 'mes' };
  const partModel = focus ? { ...model, docs: shownDocs, reports: shownReports } : model;
  const runPart = (key, write) => (view === 'mes' ? runWithMes(key, partModel, write) : run(key, () => write(partModel)));

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
        <Segmented value={view} onChange={(v) => { setView(v); setFocus(null); }} options={[
          { value: 'main', label: `ตารางหลัก (${rows.length})` },
          { value: 'delay', label: `รายงาน Delay (${docs.length} เอกสาร)` },
          { value: 'pkg', label: `รายงานบรรจุภัณฑ์ (${reports.length} เอกสาร)` },
          { value: 'mes', label: `เอกสารรับเข้า (${mesLabel})` },
        ]} />
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <Btn variant="outline" onClick={() => setMesOpen(true)} title="ข้อมูลการรับเข้าของ Batch วัตถุดิบในรายงานนี้ จากระบบ MES">ข้อมูลระบบ MES</Btn>
          <Btn variant="ghost" onClick={() => setSettingsOpen(true)} title="เปลี่ยนชื่อ / ซ่อนคอลัมน์"><span aria-hidden="true">⚙</span>ตั้งค่าคอลัมน์</Btn>
          <Btn variant="outline" disabled={!!busy} onClick={() => runPart('xp', (m) => exportReportExcel(m, partOnly, `รายงานBatch_${partName}`))}>{busy === 'xp' ? <Spinner size={14} /> : null}Excel ({partName})</Btn>
          <Btn variant="outline" disabled={!!busy} onClick={() => runPart('pp', (m) => exportReportPdf(m, partOnly, `รายงานBatch_${partName}`))}>{busy === 'pp' ? <Spinner size={14} /> : null}PDF ({partName})</Btn>
          <Btn disabled={!!busy} onClick={() => runWithMes('xf', model, exportReportExcel)} title="หน้าหลัก + Delay + บรรจุภัณฑ์ + เอกสารรับเข้า แยก Sheet (คลิกเซลล์ในหน้าหลักเพื่อไปที่ Sheet นั้น)">{busy === 'xf' ? <Spinner size={14} /> : null}Full Export Excel</Btn>
          <Btn disabled={!!busy} onClick={() => runWithMes('pf', model, exportReportPdf)} title="หน้าหลัก + Delay + บรรจุภัณฑ์ + เอกสารรับเข้า ในไฟล์เดียว">{busy === 'pf' ? <Spinner size={14} /> : null}Full Export PDF</Btn>
        </div>
      </div>

      {(busy === 'xf' || busy === 'pf') && mes.loading && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12.5, color: T.blueDeep, marginBottom: 6 }}>
          <Spinner size={14} /><span>{`กำลังรอเอกสารรับเข้าจาก MES (${mes.done}/${mes.total} Batch) แล้วจะสร้างไฟล์ให้`}</span>
        </div>
      )}
      <div style={{ fontSize: 12.5, color: T.text2, marginBottom: 6 }}>{state.cond}</div>
      {noteLines}
      {(view === 'main' || view === 'mes') && mesLack.length > 0 && (
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', padding: '4px 2px', color: T.bad, fontSize: 12.5 }}>
          <div>{mesLack.map((t) => <div key={t}>{t}</div>)}</div>
          {mes.result?.error && <Btn variant="outline" onClick={() => loadMesDocs(true)} style={{ height: 30 }}>ลองโหลดอีกครั้ง</Btn>}
        </div>
      )}
      {view === 'main' && <MissingBatches missing={state.data.missing} onAllStatus={onAllStatus} />}
      {focus && view !== 'main' && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', margin: '4px 0 8px', fontSize: 12.5 }}>
          <Tag tone="blue">{`เฉพาะ ${focus}`}</Tag>
          <button type="button" style={linkBtn} onClick={() => setFocus(null)}>แสดงทั้งหมด</button>
          <button type="button" style={linkBtn} onClick={() => { setFocus(null); setView('main'); }}>กลับตารางหลัก</button>
        </div>
      )}

      {view === 'main' && <DataTable cols={mainCols} rows={rows} rowKey={(r) => r.no} cell={mainCell} />}
      {view === 'delay' && (shownDocs.length
        ? (
          <>
            <div style={{ fontSize: 12, color: T.text2, marginBottom: 8 }}>เอกสาร Delay ทั้งกะ (วันที่บรรจุเสร็จ + กะ + ไลน์) ของวัตถุดิบที่ค้นเจอ — แถวพื้นฟ้า = วัตถุดิบที่ค้นเจอ · แถวแดง = เกินมาตรฐาน</div>
            {shownDocs.map((d) => <DelayDocSection key={d.key} d={d} cols={delayCols} model={model} busy={busy} run={run} />)}
          </>
        )
        : <div style={box}>ไม่มีรายงาน Delay</div>)}
      {view === 'pkg' && (shownReports.length
        ? (
          <>
            <div style={{ fontSize: 12, color: T.text2, marginBottom: 6 }}>เอกสารเต็มฉบับที่มีรายการช่วงเวลาใช้ครอบเวลาบรรจุเสร็จของเอกสาร Delay และเป็นไลน์เดียวกัน — กดเลขที่เอกสารเพื่อเปิดดู / Export</div>
            <DataTable cols={pkgCols} rows={shownReports} rowKey={(p) => p.report_id} cell={pkgCell} />
          </>
        )
        : <div style={box}>ไม่พบเอกสารใช้บรรจุภัณฑ์ที่เกี่ยวข้อง</div>)}

      {view === 'mes' && (
        mes.loading ? <div style={{ padding: 12, display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, color: T.text2 }}><Spinner size={16} />{mes.total > MES_PER_CALL ? `กำลังค้นใน MES... ${mes.done}/${mes.total} Batch` : 'กำลังค้นใน MES...'}</div>
          : mesGroups.length ? (
              <>
                <div style={{ fontSize: 12, color: T.text2, marginBottom: 8 }}>{`เอกสารรับเข้า (QC ตรวจรับ) จาก MES ของ Batch ตั้งต้น ${mes.done} รหัสในรายงานนี้ — Export ทีละเอกสารจากการ์ด หรือรวมทั้งหมดด้วยปุ่ม Excel / PDF (เอกสารรับเข้า) / Full Export`}</div>
                {mesGroups.map((g) => <DocCard key={g.doc.key} group={g} busy={busy} run={run} batchLabel={safeFileName(mesBatches.slice(0, 3).join(' '))} />)}
              </>
            ) : !mes.result?.error && <div style={box}>ไม่พบเอกสารรับเข้าของ Batch เหล่านี้ใน MES</div>
      )}

      <ColumnSettingsDialog open={settingsOpen} value={settings} onClose={() => setSettingsOpen(false)} onSave={onSaveSettings} />
      <MesIntakeDialog open={mesOpen} batches={mesBatches} onClose={() => setMesOpen(false)} />
      <WoDetailDialog wos={woRow?.wos} title={woRow ? `${woRow.no} · ${woRow.batch || woRow.batch_2x || ''}` : ''} onClose={() => setWoRow(null)} />
      <PkgDocDialog doc={doc} model={model} onClose={() => setDoc(null)} />
    </div>
  );
});

BatchReportView.displayName = 'BatchReportView';
export default BatchReportView;
