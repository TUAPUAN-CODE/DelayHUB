import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import { Btn, Segmented, Spinner, Tag } from './TraceAtoms';
import { T, inputCss } from './tracebackUI';
import { traceCodes } from './traceForm';
import { fmtDay } from './tracebackCore';
import { buildReport, visibleColumns, readColSettings, saveColSettings, TABLES } from './batchReport';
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
  if (f.from) t.push(!f.single && f.to ? `วันที่บรรจุ ${fmtDay(f.from)} - ${fmtDay(f.to)}` : `วันที่บรรจุ ${fmtDay(f.from)}`);
  return t.join(' · ') || 'ทุกเงื่อนไข';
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
  const [mesOpen, setMesOpen] = useState(false);
  const [woRow, setWoRow] = useState(null);           // the main-table row whose ingredient WOs are shown
  const [busy, setBusy] = useState('');
  const [mesState, setMesState] = useState({ loading: false, error: '', data: null });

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

  const built = useMemo(() => (state.data ? buildReport(state.data, state.codes) : { rows: [], docs: [], reports: [] }), [state.data, state.codes]);
  const { rows, docs, reports } = built;
  const mesBatches = useMemo(() => [...new Set(rows.map((r) => r.batch).filter(Boolean))], [rows]);   // the Batches the MES (intake) knows = the starting Batch of each row
  const mesKey = mesBatches.join(',');
  useEffect(() => {
    if (!mesKey) { setMesState({ loading: false, error: '', data: null }); return undefined; }
    let alive = true;
    setMesState({ loading: true, error: '', data: null });
    axios.get(`${API_URL}/api/mesdoc/by-batch`, { params: { batch: mesKey } }).then((res) => {
      if (!alive) return;
      if (!res.data?.success) throw new Error(res.data?.error || 'ค้นหาไม่สำเร็จ');
      setMesState({ loading: false, error: '', data: res.data.data });
    }).catch((e) => {
      if (!alive) return;
      console.error('mesdoc (batch report) error:', e);
      setMesState({ loading: false, error: e.response?.data?.error || e.message || 'ค้นหาไม่สำเร็จ', data: null });
    });
    return () => { alive = false; };
  }, [mesKey]);
  const mesGroups = useMemo(() => (mesState.data ? buildMesDocs(mesState.data) : []), [mesState.data]);
  const mesList = useMemo(() => mesGroups.flatMap((g) => g.models.map((m, i) => ({ doc: g.doc, lot: g.lots[i], m }))), [mesGroups]);
  const model = useMemo(() => ({ rows, docs, reports, settings, cond: state.cond, mes: mesList }), [rows, docs, reports, settings, state.cond, mesList]);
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
  if (!rows.length) return <div style={box}>ไม่พบข้อมูล</div>;

  const partName = { main: 'ตารางหลัก', delay: 'Delay', pkg: 'บรรจุภัณฑ์', mes: 'เอกสารรับเข้า' }[view];
  const partOnly = { main: view === 'main', delay: view === 'delay', pkg: view === 'pkg', mes: view === 'mes' };
  const partModel = focus ? { ...model, docs: shownDocs, reports: shownReports } : model;

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
        <Segmented value={view} onChange={(v) => { setView(v); setFocus(null); }} options={[
          { value: 'main', label: `ตารางหลัก (${rows.length})` },
          { value: 'delay', label: `รายงาน Delay (${docs.length} เอกสาร)` },
          { value: 'pkg', label: `รายงานบรรจุภัณฑ์ (${reports.length} เอกสาร)` },
          { value: 'mes', label: `เอกสารรับเข้า (${mesState.loading ? '…' : `${mesList.length} ฉบับ`})` },
        ]} />
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <Btn variant="outline" onClick={() => setMesOpen(true)} title="ข้อมูลการรับเข้าของ Batch วัตถุดิบในรายงานนี้ จากระบบ MES">ข้อมูลระบบ MES</Btn>
          <Btn variant="ghost" onClick={() => setSettingsOpen(true)} title="เปลี่ยนชื่อ / ซ่อนคอลัมน์"><span aria-hidden="true">⚙</span>ตั้งค่าคอลัมน์</Btn>
          <Btn variant="outline" disabled={!!busy} onClick={() => run('xp', () => exportReportExcel(partModel, partOnly, `รายงานBatch_${partName}`))}>{busy === 'xp' ? <Spinner size={14} /> : null}Excel ({partName})</Btn>
          <Btn variant="outline" disabled={!!busy} onClick={() => run('pp', () => exportReportPdf(partModel, partOnly, `รายงานBatch_${partName}`))}>{busy === 'pp' ? <Spinner size={14} /> : null}PDF ({partName})</Btn>
          <Btn disabled={!!busy} onClick={() => run('xf', () => exportReportExcel(model))} title="หน้าหลัก + Delay + บรรจุภัณฑ์ + เอกสารรับเข้า แยก Sheet (คลิกเซลล์ในหน้าหลักเพื่อไปที่ Sheet นั้น)">{busy === 'xf' ? <Spinner size={14} /> : null}Full Export Excel</Btn>
          <Btn disabled={!!busy} onClick={() => run('pf', () => exportReportPdf(model))} title="หน้าหลัก + Delay + บรรจุภัณฑ์ + เอกสารรับเข้า ในไฟล์เดียว">{busy === 'pf' ? <Spinner size={14} /> : null}Full Export PDF</Btn>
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
        mesState.loading ? <div style={{ padding: 12, display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, color: T.text2 }}><Spinner size={16} />กำลังค้นใน MES...</div>
          : mesState.error ? <div style={{ padding: '8px 2px', color: T.bad, fontSize: 13 }}>{mesState.error}</div>
            : mesGroups.length ? (
              <>
                <div style={{ fontSize: 12, color: T.text2, marginBottom: 8 }}>{`เอกสารรับเข้า (QC ตรวจรับ) จาก MES ของ Batch ตั้งต้น ${mesBatches.length} รหัสในรายงานนี้ — Export ทีละเอกสารจากการ์ด หรือรวมทั้งหมดด้วยปุ่ม Excel / PDF (เอกสารรับเข้า) / Full Export`}</div>
                {mesGroups.map((g) => <DocCard key={g.doc.key} group={g} busy={busy} run={run} batchLabel={safeFileName(mesBatches.slice(0, 3).join(' '))} />)}
              </>
            ) : <div style={box}>ไม่พบเอกสารรับเข้าของ Batch เหล่านี้ใน MES</div>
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
