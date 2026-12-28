import { forwardRef, useCallback, useImperativeHandle, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import { Btn, Segmented, Spinner } from './TraceAtoms';
import { T } from './tracebackUI';
import { traceCodes } from './traceForm';
import { fmtDay, fmtDT, factoryDay } from './tracebackCore';
import { exportReportExcel, exportReportPdf } from './batchReportExport';
import { WO_UNREAD } from './batchReportCore';
import { DataTable, PkgDocDialog } from './BatchReportParts';
import { linkBtn, box } from './batchReportStyle';
import WoDetailDialog from './WoDetailDialog';

const API_URL = import.meta.env.VITE_API_URL;
const SHOW_HITS = 3;   // matched lines shown in the table (the rest: "… +n")

const COLUMNS = [
  { key: 'no', label: '#', value: (r) => r.no },
  { key: 'report_date', label: 'วันที่', value: (r) => (r.report_date ? fmtDay(r.report_date) : '—') },
  { key: 'shift', label: 'กะ', value: (r) => r.shift || '—' },
  { key: 'plant', label: 'โรงผลิต', value: (r) => r.plant || '—' },
  { key: 'package_type', label: 'บรรจุภัณฑ์', value: (r) => r.package_type || '—' },
  { key: 'line_name', label: 'Line', value: (r) => r.line_name || '—' },
  { key: 'code', label: 'Code', value: (r) => r.codes || '—' },
  { key: 'reported_by', label: 'รายงานโดย', value: (r) => r.reported_by || '—' },
  { key: 'qc_supervisor', label: 'QC Supervisor', value: (r) => r.qc_supervisor || '—' },
  { key: 'hits', label: 'รายการที่ตรง (Material / Batch)', value: (r) => r.hits.join(' ') },
];

// FORWARD traceability: the products made while the packaging was in use (Product Code / Batch / Production date / Line / Used time / the document it comes from)
const PRODUCT_COLUMNS = [
  { key: 'no', label: '#', value: (r) => r.no },
  { key: 'product_code', label: 'Product Code', value: (r) => r.product_code || '—' },
  { key: 'batch', label: 'Batch', value: (r) => r.batch || '—', mono: true },
  { key: 'mat', label: 'Mat', value: (r) => r.mat || '—' },
  { key: 'mat_name', label: 'วัตถุดิบ', value: (r) => r.mat_name || '—', wrap: true },
  { key: 'batch_before', label: 'Batch ตั้งต้น', value: (r) => r.batch_before || '—', mono: true },
  { key: 'wo', label: 'WO ส่วนผสม / เคมี', value: (r) => r.woText || '—', wrap: true },
  { key: 'prod_date', label: 'Production date', value: (r) => r.prod_date },
  { key: 'line', label: 'Line', value: (r) => r.line || '—' },
  { key: 'used', label: 'Used time (Begin - End)', value: (r) => r.used },
  { key: 'matched', label: 'ใช้ (Material / Batch)', value: (r) => r.matched || '—' },
  { key: 'report_id', label: 'เอกสารรายงานการใช้บรรจุภัณฑ์', value: (r) => r.report_id },
];
const hm = (ts) => String(ts || '').slice(11, 16);
const usedText = (a, b) => (!a ? '—' : String(a).slice(0, 10) === String(b || '').slice(0, 10) ? `${fmtDT(a)} - ${hm(b)}` : `${fmtDT(a)} - ${fmtDT(b)}`);

/** the products of the endpoint -> one row per (product, batch, raw material, production day, line, document, used time) + the ingredient WOs of its mappings
 *  (woError = the WOs could not be read: a row says so instead of looking like nothing was entered) */
const buildProducts = (products, reports, wos, woError) => {
  const woOf = new Map();
  (wos || []).forEach((w) => { if (!woOf.has(w.mapping_id)) woOf.set(w.mapping_id, []); woOf.get(w.mapping_id).push(w); });
  const detail = new Map();
  reports.forEach((r) => r.details.forEach((d) => detail.set(d.detail_id, d)));
  const groups = new Map();
  (products || []).forEach((x) => {
    const d = detail.get(x.detail_id);
    if (!d) return;
    const day = factoryDay(x.pack_date);
    const k = [x.product_code, x.batch, x.mat, x.batch_before, day, x.line, x.report_id, d.start_time, d.stop_time].join('\u0000');
    if (!groups.has(k)) {
      groups.set(k, {
        product_code: x.product_code || '', batch: x.batch || '', mat: x.mat || '', mat_name: x.mat_name || '', batch_before: x.batch_before || '', wos: new Map(), day, prod_date: day ? fmtDay(day) : '—', line: x.line || '', report_id: x.report_id,
        start: d.start_time, used: usedText(d.start_time, d.stop_time), matched: `${d.material_no || '-'} / ${d.batch_no || '-'}`,
      });
    }
    (woOf.get(x.mapping_id) || []).forEach((w) => {
      const g = groups.get(k).wos;
      if (!g.has(w.wo_no)) g.set(w.wo_no, new Set());
      g.get(w.wo_no).add(w.basket_from == null ? 'ทั้ง WO' : w.basket_to == null || w.basket_to === w.basket_from ? `B${w.basket_from}` : `B${w.basket_from}-${w.basket_to}`);
    });
  });
  return [...groups.values()]
    .map((r) => {
      const list = [...r.wos.entries()].map(([wo_no, ranges]) => ({ wo_no, ranges: [...ranges] })).sort((a, b) => a.wo_no.localeCompare(b.wo_no));
      return { ...r, wos: list, woText: list.length ? list.map((w) => w.wo_no).join(', ') : woError ? WO_UNREAD : '' };
    })
    .sort((a, b) => (b.day || '').localeCompare(a.day || '') || String(b.start).localeCompare(String(a.start)) || a.product_code.localeCompare(b.product_code))
    .map((r, i) => ({ ...r, no: i + 1 }));
};

const condText = (f) => {
  const t = [];
  const codes = traceCodes(f);
  if (codes.length) t.push(`Batch No. ${codes.join(', ')}`);
  if (f.mat) t.push(`Material No. ${f.mat}`);
  if (f.rmm_line_name) t.push(`Line ${f.rmm_line_name}`);
  if (f.from) t.push(!f.single && f.to ? `วันที่ ${fmtDay(f.from)} - ${fmtDay(f.to)}` : `วันที่ ${fmtDay(f.from)}`);
  else if (!f.single && f.to) t.push(`วันที่ ถึง ${fmtDay(f.to)}`);
  return t.join(' · ');
};
const EMPTY = { reports: null, products: [], wos: [], productsError: '', woError: '', openDocs: 0, loading: false, error: '', capped: false, cond: '' };

/**
 * แท็บ "รายงานการใช้บรรจุภัณฑ์": ค้นจากช่องค้นหาด้านบนของหน้า (Batch / Lot บรรจุภัณฑ์ หลายตัวได้ · รหัสวัตถุดิบ (Mat) = Material No. · ไลน์ · วันที่ — ไม่ใส่วันที่ก็ได้) → ทุกเอกสารรายงานการใช้บรรจุภัณฑ์ (F3QCSM21) ที่มีข้อมูลนี้
 * แสดงเป็นตารางแบบหน้าประวัติ (กดแถวเพื่อเปิดเอกสารเต็มฉบับ) · Export Excel = 1 เอกสาร 1 Sheet (+ Sheet รายการเอกสาร) · Export PDF = 1 เอกสารต่อ 1 หน้า
 */
const PkgUsageView = forwardRef(({ form }, ref) => {
  const formRef = useRef(form);
  formRef.current = form;
  const reqId = useRef(0);                            // the newest search: the answer of an older one is dropped
  const [state, setState] = useState(EMPTY);
  const [doc, setDoc] = useState(null);
  const [view, setView] = useState('docs');
  const [busy, setBusy] = useState('');
  const [woRow, setWoRow] = useState(null);

  const search = useCallback(async () => {
    const f = formRef.current;
    const codes = traceCodes(f);
    const material = String(f.mat || '').trim();
    const id = ++reqId.current;
    if (!codes.length && !material) { setState({ ...EMPTY, error: 'กรุณาใส่ Batch / Lot บรรจุภัณฑ์ หรือรหัสวัตถุดิบ (Mat) อย่างน้อย 1 อย่าง' }); return; }
    setState((s) => ({ ...s, loading: true, error: '' }));
    try {
      const res = await axios.get(`${API_URL}/api/traceback/pkg-usage`, {
        params: {
          material_no: material || undefined, batch_no: codes.join(',') || undefined, line: f.rmm_line_name || undefined,
          date_from: f.from || undefined, date_to: (f.single ? f.from : f.to) || undefined,
        },
      });
      if (id !== reqId.current) return;
      if (!res.data?.success) throw new Error(res.data?.error || 'ค้นหาไม่สำเร็จ');
      const d = res.data.data;
      setState({
        ...EMPTY, reports: d.reports || [], products: d.products || [], wos: d.wos || [], productsError: d.errors?.products || '', woError: d.errors?.wo || '',
        openDocs: d.open_docs || 0, capped: !!d.capped, cond: condText(f),
      });
      setView('docs');
    } catch (e) {
      if (id !== reqId.current) return;
      console.error('pkg-usage error:', e);
      setState({ ...EMPTY, error: e.response?.data?.error || e.message || 'ค้นหาไม่สำเร็จ' });
    }
  }, []);
  useImperativeHandle(ref, () => ({ search, reset: () => { reqId.current += 1; setState(EMPTY); setDoc(null); } }), [search]);

  const rows = useMemo(() => (state.reports || []).map((p, i) => {
    const hits = (p.matches || []).map((m) => `${m.material_no || '-'} / ${m.batch_no || '-'}`);
    return {
      ...p, no: i + 1, codes: [...new Set(p.details.map((x) => x.code).filter(Boolean))].join(', '),
      hits: hits.length > SHOW_HITS ? [...hits.slice(0, SHOW_HITS), `… +${hits.length - SHOW_HITS}`] : hits,
    };
  }), [state.reports]);
  const products = useMemo(() => buildProducts(state.products, rows, state.wos, state.woError), [state.products, rows, state.wos, state.woError]);
  const model = useMemo(() => ({ rows: [], docs: [], reports: rows, products, settings: {}, cond: state.cond }), [rows, products, state.cond]);

  const run = async (key, fn) => {
    setBusy(key);
    try { await fn(); } catch (e) { console.error('export error:', e); alert(`ส่งออกไม่สำเร็จ: ${e.message}`); } finally { setBusy(''); }
  };
  const cell = (c, r) => {
    if (c.key === 'wo') return r.wos?.length ? <button type="button" style={linkBtn} onClick={() => setWoRow(r)} title="ดูเคมี / ส่วนผสมของ WO">{r.woText}</button> : c.value(r);
    if (c.key === 'hits') return <div>{r.hits.map((h, i) => <div key={i} style={{ fontSize: 12 }}>{h}</div>)}</div>;
    if (c.key === 'report_id') return <button type="button" style={linkBtn} onClick={() => setDoc(rows.find((x) => x.report_id === r.report_id) || null)} title="เปิดเอกสารอ้างอิง">{r.report_id}</button>;
    if (c.key === 'no' && r.hits === undefined) return r.no;
    if (c.key === 'no') return <button type="button" style={linkBtn} onClick={() => setDoc(r)} title="เปิดเอกสารเต็มฉบับ">{r.no}</button>;
    return undefined;
  };

  return (
    <div>
      {state.loading && <div style={{ padding: 18, display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, color: T.text2 }}><Spinner size={16} />กำลังค้นหา...</div>}
      {state.error && <div style={{ padding: '8px 2px', color: T.bad, fontSize: 13 }}>{state.error}</div>}
      {state.capped && <div style={{ padding: '4px 2px', color: T.orange, fontSize: 12.5 }}>ผลลัพธ์ถึงเพดาน แสดงเฉพาะเอกสารล่าสุดส่วนแรก — เพิ่มเงื่อนไขให้แคบลง</div>}
      {state.reports && !state.loading && (rows.length ? (
        <>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: T.text }}>{`พบ ${rows.length} เอกสาร`}</div>
            <div style={{ display: 'flex', gap: 6 }}>
              <Btn disabled={!!busy} onClick={() => run('x', () => exportReportExcel(model, { index: true, products: true, pkg: true }, 'รายงานการใช้บรรจุภัณฑ์'))} title="1 เอกสาร 1 Sheet (+ Sheet รายการเอกสาร)">{busy === 'x' ? <Spinner size={14} /> : null}Export Excel</Btn>
              <Btn disabled={!!busy} onClick={() => run('p', () => exportReportPdf(model, { products: true, pkg: true }, 'รายงานการใช้บรรจุภัณฑ์'))} title="1 เอกสารต่อ 1 หน้า (ฟอร์ม F3QCSM21)">{busy === 'p' ? <Spinner size={14} /> : null}Export PDF</Btn>
            </div>
          </div>
          <div style={{ marginBottom: 8 }}><Segmented value={view} onChange={setView} options={[
            { value: 'docs', label: `เอกสารรายงานการใช้บรรจุภัณฑ์ (${rows.length})` },
            { value: 'products', label: `ผลิตภัณฑ์ที่ใช้ (${products.length})` },
          ]} /></div>
          {view === 'docs' && <DataTable cols={COLUMNS} rows={rows} rowKey={(r) => r.report_id} cell={cell} maxHeight={620} />}
          {view === 'products' && (
            <>
              <div style={{ fontSize: 12, color: T.text2, marginBottom: 6 }}>FORWARD: ผลิตภัณฑ์ที่บรรจุเสร็จในช่วงที่ใช้บรรจุภัณฑ์นี้ บน Line เดียวกัน — กดเลขที่เอกสารเพื่อดูเอกสารรายงานการใช้บรรจุภัณฑ์ที่เป็นที่มาของข้อมูล</div>
              {state.productsError && <div style={{ padding: '4px 2px', color: T.bad, fontSize: 12.5 }}>{`โหลดรายการผลิตภัณฑ์ไม่สำเร็จ: ${state.productsError}`}</div>}
              {state.woError && <div style={{ padding: '4px 2px', color: T.bad, fontSize: 12.5 }}>{`อ่าน WO ส่วนผสม / เคมี ไม่สำเร็จ: ${state.woError}`}</div>}
              {products.length
                ? <DataTable cols={PRODUCT_COLUMNS} rows={products} rowKey={(r) => r.no} cell={cell} maxHeight={620} />
                : <div style={box}>ไม่พบผลิตภัณฑ์ที่บรรจุเสร็จในช่วงที่ใช้บรรจุภัณฑ์นี้</div>}
            </>
          )}
        </>
      ) : (
        <div style={box}>
          <div>ไม่พบเอกสารที่มีข้อมูลนี้</div>
          {state.openDocs > 0 && <div style={{ marginTop: 4, color: T.orange }}>{`มีข้อมูลนี้ในเอกสารที่ยังกำลังดำเนินการ ${state.openDocs} ฉบับ — จะแสดงที่นี่เมื่อเอกสารเสร็จสิ้น`}</div>}
        </div>
      ))}

      <PkgDocDialog doc={doc} model={model} onClose={() => setDoc(null)} />
      <WoDetailDialog wos={woRow?.wos} title={woRow ? `${woRow.product_code} ${woRow.mat || ''}` : ''} onClose={() => setWoRow(null)} />
    </div>
  );
});

PkgUsageView.displayName = 'PkgUsageView';
export default PkgUsageView;
