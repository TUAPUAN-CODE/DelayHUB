import { forwardRef, useCallback, useImperativeHandle, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import { Btn, Segmented, Spinner, Tag } from './TraceAtoms';
import { T, inputCss } from './tracebackUI';
import { traceCodes } from './traceForm';
import { fmtDay } from './tracebackCore';
import {
  buildReport, delayLines, pkgReports, visibleColumns, readColSettings, saveColSettings, TABLES, PKG_DETAIL_COLUMNS,
} from './batchReport';
import { exportReportExcel, exportReportPdf, exportPkgDocExcel, exportPkgDocPdf } from './batchReportExport';

const API_URL = import.meta.env.VITE_API_URL;
const TH = { padding: '7px 10px', fontSize: 12, fontWeight: 600, color: T.white, background: T.blue, textAlign: 'left', whiteSpace: 'nowrap', position: 'sticky', top: 0, zIndex: 1 };
const TD = { padding: '6px 10px', fontSize: 12.5, color: T.text, borderTop: `1px solid ${T.line}`, whiteSpace: 'nowrap' };
const mono = { fontFamily: 'ui-monospace,monospace', fontWeight: 600, letterSpacing: 0.4 };
const linkBtn = { border: 'none', background: 'none', padding: 0, color: T.blue, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', fontSize: 12.5, textDecoration: 'underline' };
const box = { padding: 18, fontSize: 13, color: T.text2, border: `1px solid ${T.line}`, borderRadius: 10, background: T.white };

const condText = (f) => {
  const t = [];
  const codes = traceCodes(f);
  if (codes.length) t.push(`Batch ${codes.join(', ')}`);
  if (f.doc_no) t.push(`เอกสาร ${f.doc_no}`);
  if (f.code) t.push(`Code ${f.code}`);
  if (f.mat) t.push(`Mat ${f.mat}`);
  if (f.mat_name) t.push(f.mat_name);
  if (f.rmm_line_name) t.push(`ไลน์ ${f.rmm_line_name}`);
  if (f.from) t.push(!f.single && f.to ? `วันที่บรรจุ ${fmtDay(f.from)} - ${fmtDay(f.to)}` : `วันที่บรรจุ ${fmtDay(f.from)}`);
  return t.join(' · ') || 'ทุกเงื่อนไข';
};

/** a plain table from column definitions (value(row) = text); cell(c, row) may return a custom cell */
const DataTable = ({ cols, rows, rowKey, cell, tone, maxHeight = 560 }) => (
  <div style={{ border: `1px solid ${T.line}`, borderRadius: 10, overflow: 'auto', maxHeight, background: T.white }}>
    <table style={{ width: '100%', borderCollapse: 'collapse' }}>
      <thead><tr>{cols.map((c) => <th key={c.key} style={{ ...TH, textAlign: c.align || 'left' }}>{c.label}</th>)}</tr></thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={rowKey(r, i)} style={{ background: tone?.(r) || (i % 2 ? T.bg : T.white) }}>
            {cols.map((c) => (
              <td key={c.key} style={{ ...TD, textAlign: c.align || 'left', whiteSpace: c.wrap ? 'normal' : 'nowrap', ...(c.mono ? mono : null) }}>
                {cell?.(c, r) ?? c.value(r)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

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
        <div style={{ fontSize: 12, color: T.text2, marginBottom: 8 }}>เปลี่ยนชื่อคอลัมน์หรือติ๊กออกเพื่อซ่อน — ไฟล์ Excel / PDF ใช้ชื่อและคอลัมน์ตามนี้</div>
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

/** เปิดดูเอกสารใช้บรรจุภัณฑ์ 1 ใบ (หัวเอกสาร + ทุกรายการ) */
const PkgDocDialog = ({ doc, onClose }) => (
  <Dialog open={!!doc} onClose={onClose} maxWidth="lg" fullWidth>
    <DialogTitle>{doc ? `เอกสารการใช้บรรจุภัณฑ์ เลขที่ ${doc.report_id}` : ''}</DialogTitle>
    <DialogContent>
      {doc && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: '6px 16px', margin: '12px 0', fontSize: 13 }}>
            {[['วันที่รายงาน', doc.report_date ? fmtDay(doc.report_date) : '—'], ['กะ', doc.shift], ['Line', doc.line_name], ['เครื่อง', doc.machine_name],
              ['ประเภทบรรจุภัณฑ์', doc.package_type], ['Plant', doc.plant], ['ผู้รายงาน', doc.reported_by], ['QC / หัวหน้า', doc.qc_supervisor],
              ['สถานะ', doc.status], ['เกี่ยวข้องกับ', doc.tbs.join(', ')]].map(([k, v]) => (
              <div key={k}><span style={{ color: T.text2 }}>{k}: </span><b>{v || '—'}</b></div>
            ))}
          </div>
          <DataTable cols={PKG_DETAIL_COLUMNS} rows={doc.details} rowKey={(x) => x.detail_id} maxHeight={420} />
        </>
      )}
    </DialogContent>
    <DialogActions>
      <Btn variant="outline" onClick={() => exportPkgDocExcel(doc)}>Excel</Btn>
      <Btn variant="outline" onClick={() => exportPkgDocPdf(doc)}>PDF</Btn>
      <Btn variant="ghost" onClick={onClose}>ปิด</Btn>
    </DialogActions>
  </Dialog>
);

/**
 * แท็บ "รายงาน Batch": ผลค้นหาจัดเป็นตารางแบบ TB-1, TB-2 … (หลายวันที่ / หลาย Mat แยกแถว) + รายงาน Delay + เอกสารใช้บรรจุภัณฑ์ที่เกี่ยวข้อง
 * ค้นหาผ่าน ref.search() (ปุ่มค้นหาของ SearchPanel) ด้วยเงื่อนไขเดียวกับแท็บ Batch ตั้งต้น ↔ 2X
 */
const BatchReportView = forwardRef(({ form }, ref) => {
  const formRef = useRef(form);
  formRef.current = form;
  const [state, setState] = useState({ data: null, loading: false, error: '', codes: [], cond: '' });
  const [view, setView] = useState('main');
  const [focus, setFocus] = useState(null);           // TB row whose Delay / packaging is shown alone
  const [settings, setSettings] = useState(readColSettings);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [doc, setDoc] = useState(null);
  const [busy, setBusy] = useState('');

  const search = useCallback(async () => {
    const f = formRef.current;
    const codes = traceCodes(f);
    setState((s) => ({ ...s, loading: true, error: '' }));
    setFocus(null);
    try {
      const res = await axios.get(`${API_URL}/api/traceback/batch-report`, {
        params: {
          batch: codes.join(','), mat: f.mat, mat_name: f.mat_name, code: f.code, doc_no: f.doc_no, line: f.rmm_line_name,
          pack_status: f.pack_status, from: f.from, to: f.single ? f.from : f.to,
        },
      });
      if (!res.data?.success) throw new Error(res.data?.error || 'ค้นหาไม่สำเร็จ');
      setState({ data: res.data.data, loading: false, error: '', codes, cond: condText(f) });
    } catch (e) {
      console.error('batch-report error:', e);
      setState({ data: null, loading: false, error: e.response?.data?.error || e.message || 'ค้นหาไม่สำเร็จ', codes, cond: '' });
    }
  }, []);
  useImperativeHandle(ref, () => ({ search, reset: () => { setState({ data: null, loading: false, error: '', codes: [], cond: '' }); setFocus(null); setView('main'); } }), [search]);

  const rows = useMemo(() => (state.data ? buildReport(state.data, state.codes) : []), [state.data, state.codes]);
  const delay = useMemo(() => delayLines(rows), [rows]);
  const reports = useMemo(() => pkgReports(rows, state.data?.packaging?.reports), [rows, state.data]);
  const model = useMemo(() => ({ rows, delay, reports, settings, cond: state.cond }), [rows, delay, reports, settings, state.cond]);
  const mainCols = useMemo(() => visibleColumns('main', settings), [settings]);
  const delayCols = useMemo(() => visibleColumns('delay', settings), [settings]);
  const pkgCols = useMemo(() => visibleColumns('pkg', settings), [settings]);

  const shownDelay = focus ? delay.filter((d) => d.tb === focus) : delay;
  const shownReports = focus ? reports.filter((p) => p.tbs.includes(focus)) : reports;
  const openTb = (tb, kind) => { setFocus(tb); setView(kind); };
  const run = async (key, fn) => {
    setBusy(key);
    try { await fn(); } catch (e) { console.error('export error:', e); alert(`ส่งออกไม่สำเร็จ: ${e.message}`); } finally { setBusy(''); }
  };
  const onSaveSettings = (s) => { setSettings(saveColSettings(s)); setSettingsOpen(false); };

  const mainCell = (c, r) => {
    if (c.link === 'delay' && r.delay.length) return <button type="button" style={{ ...linkBtn, color: r.delay_over ? T.bad : T.blue }} onClick={() => openTb(r.no, 'delay')}>{c.value(r)}</button>;
    if (c.link === 'pkg' && r.report_ids.length) return <button type="button" style={linkBtn} onClick={() => openTb(r.no, 'pkg')}>{c.value(r)}</button>;
    if (c.key === 'prod_date' && !r.day) return <Tag tone="plain">{c.value(r)}</Tag>;
    return undefined;
  };
  const pkgCell = (c, p) => (c.key === 'report_id'
    ? <button type="button" style={linkBtn} onClick={() => setDoc(p)}>{p.report_id}</button>
    : undefined);
  const delayCell = (c, d) => (c.key === 'tb' ? <button type="button" style={linkBtn} onClick={() => { setFocus(null); setView('main'); }} title="กลับตารางหลัก">{d.tb}</button> : undefined);

  if (state.loading) return <div style={{ padding: 18, display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, color: T.text2 }}><Spinner size={16} />กำลังค้นหา...</div>;
  if (state.error) return <div style={{ padding: '8px 2px', color: T.bad, fontSize: 13 }}>{state.error}</div>;
  if (!state.data) return null;
  if (!rows.length) return <div style={box}>ไม่พบข้อมูล</div>;

  const partName = { main: 'ตารางหลัก', delay: 'Delay', pkg: 'บรรจุภัณฑ์' }[view];
  const partOnly = { main: view === 'main', delay: view === 'delay', pkg: view === 'pkg' };
  const partModel = focus ? { ...model, delay: shownDelay, reports: shownReports } : model;

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
        <Segmented value={view} onChange={(v) => { setView(v); setFocus(null); }} options={[
          { value: 'main', label: `ตารางหลัก (${rows.length})` },
          { value: 'delay', label: `รายงาน Delay (${delay.length})` },
          { value: 'pkg', label: `รายงานบรรจุภัณฑ์ (${reports.length})` },
        ]} />
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <Btn variant="ghost" onClick={() => setSettingsOpen(true)} title="เปลี่ยนชื่อ / ซ่อนคอลัมน์"><span aria-hidden="true">⚙</span>ตั้งค่าคอลัมน์</Btn>
          <Btn variant="outline" disabled={!!busy} onClick={() => run('xp', () => exportReportExcel(partModel, partOnly, `รายงานBatch_${partName}`))}>{busy === 'xp' ? <Spinner size={14} /> : null}Excel ({partName})</Btn>
          <Btn variant="outline" disabled={!!busy} onClick={() => run('pp', () => exportReportPdf(partModel, partOnly, `รายงานBatch_${partName}`))}>{busy === 'pp' ? <Spinner size={14} /> : null}PDF ({partName})</Btn>
          <Btn disabled={!!busy} onClick={() => run('xf', () => exportReportExcel(model))} title="หน้าหลัก + Delay + บรรจุภัณฑ์ แยก Sheet (คลิกเซลล์ในหน้าหลักเพื่อไปที่ Sheet นั้น)">{busy === 'xf' ? <Spinner size={14} /> : null}Full Export Excel</Btn>
          <Btn disabled={!!busy} onClick={() => run('pf', () => exportReportPdf(model))} title="หน้าหลัก + Delay + บรรจุภัณฑ์ ในไฟล์เดียว">{busy === 'pf' ? <Spinner size={14} /> : null}Full Export PDF</Btn>
        </div>
      </div>

      <div style={{ fontSize: 12.5, color: T.text2, marginBottom: 6 }}>{state.cond}</div>
      {state.data.capped && <div style={{ padding: '4px 2px', color: T.orange, fontSize: 12.5 }}>ผลลัพธ์ถึงเพดาน แสดงเฉพาะส่วนแรก — เพิ่มเงื่อนไขให้แคบลง</div>}
      {state.data.errors?.delay && <div style={{ padding: '4px 2px', color: T.bad, fontSize: 12.5 }}>{`โหลดรายงาน Delay ไม่สำเร็จ: ${state.data.errors.delay}`}</div>}
      {state.data.errors?.packaging && <div style={{ padding: '4px 2px', color: T.bad, fontSize: 12.5 }}>{`โหลดรายงานบรรจุภัณฑ์ไม่สำเร็จ: ${state.data.errors.packaging}`}</div>}
      {focus && view !== 'main' && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', margin: '4px 0 8px', fontSize: 12.5 }}>
          <Tag tone="blue">{`เฉพาะ ${focus}`}</Tag>
          <button type="button" style={linkBtn} onClick={() => setFocus(null)}>แสดงทั้งหมด</button>
          <button type="button" style={linkBtn} onClick={() => { setFocus(null); setView('main'); }}>กลับตารางหลัก</button>
        </div>
      )}

      {view === 'main' && <DataTable cols={mainCols} rows={rows} rowKey={(r) => r.no} cell={mainCell} />}
      {view === 'delay' && (shownDelay.length
        ? <DataTable cols={delayCols} rows={shownDelay} rowKey={(d, i) => `${d.tb}-${d.mapping_id}-${i}`} cell={delayCell} tone={(d) => (d.over_any ? T.badSoft : undefined)} />
        : <div style={box}>ไม่มีรายงาน Delay</div>)}
      {view === 'pkg' && (shownReports.length
        ? (
          <>
            <div style={{ fontSize: 12, color: T.text2, marginBottom: 6 }}>เอกสารที่ช่วงเวลาใช้บรรจุภัณฑ์ครอบเวลาบรรจุเสร็จของวัตถุดิบ และเป็นไลน์เดียวกัน — กดเลขที่เอกสารเพื่อเปิดดู / Export</div>
            <DataTable cols={pkgCols} rows={shownReports} rowKey={(p) => p.report_id} cell={pkgCell} />
          </>
        )
        : <div style={box}>ไม่พบเอกสารใช้บรรจุภัณฑ์ที่เกี่ยวข้อง</div>)}

      <ColumnSettingsDialog open={settingsOpen} value={settings} onClose={() => setSettingsOpen(false)} onSave={onSaveSettings} />
      <PkgDocDialog doc={doc} onClose={() => setDoc(null)} />
    </div>
  );
});

BatchReportView.displayName = 'BatchReportView';
export default BatchReportView;
