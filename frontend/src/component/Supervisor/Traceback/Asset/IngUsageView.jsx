// แท็บ "รายงานการใช้เคมี / ส่วนผสม" ของหน้า Traceback — สอบไปข้างหน้าจาก Batch ของเคมี / ส่วนผสม (ใส่ในช่อง Batch ด้านบน หลายตัวได้)
//   GET /api/traceback/ing-usage: WC (ตะกร้าที่ชั่งใส่จริง → WONo) + WISEUP (ผู้ขาย / ใบรับ) + PFCM (WONo ที่กรอกตอนยืนยันบรรจุ → รายการวัตถุดิบ)
//   มุมมอง: "วัตถุดิบที่ใช้" (1 แถวต่อรายการวัตถุดิบ × WO × Batch เคมี) · "WO ที่ใช้" (1 แถวต่อ WO × รหัสเคมี × Batch)
//   กด WONo = หน้าต่างรายละเอียด WO (เคมีทุกตัวของ WO + ผู้ขาย + ผลตรวจรับ) · Export Excel ทั้งสองตาราง
import { forwardRef, useCallback, useImperativeHandle, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import { Btn, Segmented, Spinner, Tag } from './TraceAtoms';
import { T } from './tracebackUI';
import { traceCodes } from './traceForm';
import { fmtDT } from './tracebackCore';
import { DataTable } from './BatchReportParts';
import { linkBtn, box } from './batchReportStyle';
import { modelsToXlsx, downloadBlob, safeFileName } from './mesDocExport';
import WoDetailDialog from './WoDetailDialog';

const API_URL = import.meta.env.VITE_API_URL;
const num = (v, dp = 3) => (v === null || v === undefined || v === '' ? '' : Number(v).toLocaleString('en-US', { maximumFractionDigits: dp }));
const join = (...v) => v.filter((x) => x !== null && x !== undefined && String(x).trim() !== '').join(' ');
const basketText = (from, to) => (from == null ? 'ทั้ง WO' : to == null || Number(to) === Number(from) ? `B${from}` : `B${from}-${to}`);
const day = (v) => (v ? String(v).slice(0, 10) : '');

const ROW_COLUMNS = [
  { key: 'no', label: '#', value: (r) => r.no },
  { key: 'pack', label: 'บรรจุเสร็จ', value: (r) => (r.pack_date ? fmtDT(r.pack_date) : 'ยังไม่บรรจุ') },
  { key: 'line', label: 'Line', value: (r) => r.line || '—' },
  { key: 'product_code', label: 'Product Code', value: (r) => r.product_code || '—' },
  { key: 'doc_no', label: 'เอกสาร', value: (r) => r.doc_no || '—' },
  { key: 'mat', label: 'Mat', value: (r) => r.mat || '—' },
  { key: 'mat_name', label: 'ชื่อวัตถุดิบ', value: (r) => r.mat_name || '—', wrap: true },
  { key: 'batch_before', label: 'Batch ตั้งต้น', value: (r) => r.batch_before || '—', mono: true },
  { key: 'batch_after', label: 'Batch 2X', value: (r) => r.batch_after || '—', mono: true },
  { key: 'wo', label: 'WO ส่วนผสม (ตะกร้า)', value: (r) => `${r.wo_no} (${basketText(r.basket_from, r.basket_to)})` },
  { key: 'chem', label: 'Batch เคมี / ส่วนผสม', value: (r) => join(r.batch, r.chemName ? `· ${r.chemName}` : ''), wrap: true },
];

const WO_COLUMNS = [
  { key: 'no', label: '#', value: (r) => r.no },
  { key: 'wo', label: 'WONo', value: (r) => r.WONo },
  { key: 'wodate', label: 'วันที่ / กะ (WO)', value: (r) => join(r.head?.WODate, r.head?.shiftText) || '—' },
  { key: 'product', label: 'Product (WC)', value: (r) => r.head?.ProductCode || '—' },
  { key: 'packline', label: 'ไลน์บรรจุ (WC)', value: (r) => r.head?.packLine || '—' },
  { key: 'batch', label: 'Batch เคมี', value: (r) => r.BatchNo, mono: true },
  { key: 'code', label: 'รหัส', value: (r) => r.Code || '—' },
  { key: 'name', label: 'ชื่อเคมี / ส่วนผสม', value: (r) => r.Name || '—', wrap: true },
  { key: 'mix', label: 'Mix', value: (r) => r.MixType ?? '—', align: 'center' },
  { key: 'baskets', label: 'ตะกร้าที่ใช้', value: (r) => `${r.Baskets} (B${r.BasketFrom}${r.BasketTo !== r.BasketFrom ? `-${r.BasketTo}` : ''})` },
  { key: 'net', label: 'น้ำหนักรวม (kg)', value: (r) => num(r.NetWt), align: 'right' },
  { key: 'mixtime', label: 'เวลาผสม', value: (r) => (r.MixFirst ? `${fmtDT(r.MixFirst)} - ${String(r.MixLast || '').slice(11, 16)}` : '—') },
  { key: 'rm', label: 'รายการวัตถุดิบ PFCM', value: (r) => (r.rmCount ? `${r.rmCount} รายการ` : 'ยังไม่ผูกใน PFCM'), align: 'center' },
];

/** data ของ endpoint → { cards, woRows, rmRows } */
function buildView(d) {
  const head = new Map();
  (d.woHead || []).forEach((h) => { if (!head.has(h.WONo)) head.set(h.WONo, h); });
  const nameOf = new Map();
  (d.chem || []).forEach((c) => { const k = `${c.WONo}|${c.BatchNo}`; nameOf.set(k, [...new Set([...(nameOf.get(k) || []), join(c.Code, c.Name)])]); });
  const rmOfWoBatch = new Map();
  (d.links || []).forEach((l) => { const k = `${l.wo_no}|${l.batch}`; rmOfWoBatch.set(k, (rmOfWoBatch.get(k) || new Set()).add(l.mapping_id)); });
  const woRows = (d.chem || []).map((c, i) => ({ ...c, no: i + 1, head: head.get(c.WONo), rmCount: rmOfWoBatch.get(`${c.WONo}|${c.BatchNo}`)?.size || 0 }));

  const rowOf = new Map((d.rows || []).map((r) => [r.mapping_id, r]));
  const rmRows = (d.links || [])
    .filter((l) => rowOf.has(l.mapping_id))
    .map((l) => ({ ...rowOf.get(l.mapping_id), ...l, chemName: (nameOf.get(`${l.wo_no}|${l.batch}`) || []).join(', ') }))
    .sort((a, b) => String(b.pack_date || '9').localeCompare(String(a.pack_date || '9')) || b.mapping_id - a.mapping_id)
    .map((r, i) => ({ ...r, no: i + 1 }));

  const intake = d.intake || {};
  const ikOf = (b) => intake[b] || Object.entries(intake).find(([k]) => k.toUpperCase() === b)?.[1] || null;
  const cards = [...new Set((d.chem || []).map((c) => c.BatchNo))].map((b) => {
    const cs = (d.chem || []).filter((c) => c.BatchNo === b);
    const ik = ikOf(b);
    return {
      batch: b, chem: [...new Set(cs.map((c) => join(c.Code, c.Name)))].join(', '),
      wos: new Set(cs.map((c) => c.WONo)).size, net: cs.reduce((a, c) => a + (Number(c.NetWt) || 0), 0),
      rm: new Set((d.links || []).filter((l) => l.batch === b).map((l) => l.mapping_id)).size,
      supplier: ik ? join(ik.supplier_code, ik.supplier_name) : '',
      dates: ik ? join(ik.batch_date ? `ผลิต ${day(ik.batch_date)}` : '', ik.expiration_date ? `หมดอายุ ${day(ik.expiration_date)}` : '', ik.receive_first ? `รับ ${day(ik.receive_first)}` : '') : '',
    };
  });
  return { cards, woRows, rmRows };
}

const EMPTY = { data: null, loading: false, error: '' };

const IngUsageView = forwardRef(({ form }, ref) => {
  const formRef = useRef(form);
  formRef.current = form;
  const reqId = useRef(0);                  // the newest search: the answer of an older one is dropped
  const [state, setState] = useState(EMPTY);
  const [view, setView] = useState('rm');
  const [wo, setWo] = useState(null);       // { wos, title }

  const search = useCallback(async () => {
    const codes = traceCodes(formRef.current);
    const id = ++reqId.current;
    if (!codes.length) { setState({ ...EMPTY, error: 'กรุณาใส่ Batch ของเคมี / ส่วนผสม ในช่อง Batch ด้านบน (หลายตัวได้)' }); return; }
    setState((s) => ({ ...s, loading: true, error: '' }));
    try {
      const res = await axios.get(`${API_URL}/api/traceback/ing-usage`, { params: { batch: codes.join(',') } });
      if (id !== reqId.current) return;
      if (!res.data?.success) throw new Error(res.data?.error || 'ค้นหาไม่สำเร็จ');
      setState({ ...EMPTY, data: res.data.data });
      setView('rm');
    } catch (e) {
      if (id !== reqId.current) return;
      console.error('ing-usage error:', e);
      setState({ ...EMPTY, error: e.response?.data?.error || e.message || 'ค้นหาไม่สำเร็จ' });
    }
  }, []);
  useImperativeHandle(ref, () => ({ search, reset: () => { reqId.current += 1; setState(EMPTY); setWo(null); } }), [search]);

  const v = useMemo(() => (state.data ? buildView(state.data) : null), [state.data]);

  const exportExcel = () => {
    const sheet = (sheetName, title, cols, rows) => ({
      sheetName, title, subtitle: `Batch: ${(state.data?.batches || []).join(', ')}`, headerPairs: [],
      table: { columns: cols.map((c) => ({ key: c.key, label: c.label, width: c.wrap ? 28 : 14, align: c.align })), rows: rows.map((r) => Object.fromEntries(cols.map((c) => [c.key, String(c.value(r) ?? '')]))) },
      footerPairs: [], note: 'ที่มา: WC (ITC.SCC.IVDB.WGTCHR) + WISEUP / MES + PFCM (WONo ที่กรอกตอนยืนยันบรรจุ)', orientation: 'landscape', kind: 'flat',
    });
    try {
      const models = [sheet('วัตถุดิบที่ใช้', 'วัตถุดิบที่ใช้เคมี / ส่วนผสม (FORWARD)', ROW_COLUMNS, v.rmRows), sheet('WO ที่ใช้', 'WO ที่ใช้เคมี / ส่วนผสม', WO_COLUMNS, v.woRows)];
      downloadBlob(modelsToXlsx(models), `${safeFileName(`การใช้เคมี ${(state.data?.batches || []).join(' ')}`)}.xlsx`);
    } catch (e) {
      console.error('ing-usage export error:', e);
      alert(`ส่งออกไม่สำเร็จ: ${e.message}`);
    }
  };

  const openWo = (wo_no, title) => setWo({ wos: [{ wo_no, ranges: [] }], title });
  const cell = (c, r) => {
    if (c.key === 'wo' && r.wo_no) return <button type="button" style={linkBtn} onClick={() => openWo(r.wo_no, `รายการ #${r.mapping_id}`)} title="ดูเคมีทุกตัวของ WO">{c.value(r)}</button>;
    if (c.key === 'wo' && r.WONo) return <button type="button" style={linkBtn} onClick={() => openWo(r.WONo, r.BatchNo)} title="ดูเคมีทุกตัวของ WO">{r.WONo}</button>;
    return undefined;
  };
  const d = state.data;

  return (
    <div>
      {state.loading && <div style={{ padding: 18, display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, color: T.text2 }}><Spinner size={16} />กำลังค้นหา...</div>}
      {state.error && <div style={{ padding: '8px 2px', color: T.bad, fontSize: 13 }}>{state.error}</div>}
      {d && !state.loading && (
        <>
          {d.missing?.length > 0 && <div style={{ padding: '4px 2px', color: T.orange, fontSize: 12.5 }}>{`ไม่พบในระบบชั่งส่วนผสม (WC): ${d.missing.join(', ')}`}</div>}
          {d.errors?.woHead && <div style={{ padding: '4px 2px', color: T.bad, fontSize: 12.5 }}>{`อ่านวันที่ / กะ / Product / ไลน์ ของ WO ไม่สำเร็จ: ${d.errors.woHead}`}</div>}
          {d.errors?.wiseup && <div style={{ padding: '4px 2px', color: T.orange, fontSize: 12.5 }}>{d.errors.wiseup}</div>}
          {d.capped && <div style={{ padding: '4px 2px', color: T.orange, fontSize: 12.5 }}>ผลลัพธ์ถึงเพดาน แสดงเฉพาะส่วนแรก — ใส่ Batch ให้น้อยลง</div>}
          {v.cards.length ? (
            <>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
                {v.cards.map((k) => (
                  <div key={k.batch} style={{ border: `1px solid ${T.blueLine}`, borderRadius: 10, background: T.white, padding: '9px 12px', flex: '1 1 260px', fontSize: 12.5, color: T.text }}>
                    <div style={{ fontFamily: 'ui-monospace,monospace', fontWeight: 700, color: T.blueDeep, fontSize: 13.5 }}>{k.batch}</div>
                    <div>{k.chem || '—'}</div>
                    <div><b>ผู้ขาย:</b> {k.supplier || '—'}</div>
                    {k.dates && <div style={{ color: T.text2 }}>{k.dates}</div>}
                    <div style={{ marginTop: 4, display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                      <Tag>{`${k.wos} WO`}</Tag><Tag>{`${num(k.net)} kg`}</Tag><Tag tone={k.rm ? 'ok' : 'orange'}>{`วัตถุดิบ ${k.rm} รายการ`}</Tag>
                    </div>
                  </div>
                ))}
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
                <Segmented value={view} onChange={setView} options={[
                  { value: 'rm', label: `วัตถุดิบที่ใช้ (${v.rmRows.length})` },
                  { value: 'wo', label: `WO ที่ใช้ (${v.woRows.length})` },
                ]} />
                <Btn onClick={exportExcel}>Export Excel</Btn>
              </div>
              {view === 'rm' && (v.rmRows.length
                ? <DataTable cols={ROW_COLUMNS} rows={v.rmRows} rowKey={(r) => `${r.mapping_id}|${r.wo_no}|${r.batch}`} cell={cell} maxHeight={620} />
                : <div style={box}>ยังไม่มีรายการวัตถุดิบใน PFCM ที่กรอก WONo เหล่านี้ตอนยืนยันบรรจุ — ดู WO ที่ใช้ได้ที่ "WO ที่ใช้"</div>)}
              {view === 'wo' && <DataTable cols={WO_COLUMNS} rows={v.woRows} rowKey={(r) => r.no} cell={cell} maxHeight={620} />}
              <div style={{ fontSize: 11.5, color: T.text2, marginTop: 6 }}>FORWARD: Batch เคมี → ตะกร้าที่ชั่งใส่จริง (WC) → WONo → รายการวัตถุดิบที่กรอก WONo นั้นตอนยืนยันบรรจุ (ช่วงตะกร้าที่บันทึกต้องทับตะกร้าที่ใช้ Batch นี้ · ไม่มีช่วง = ทั้ง WO)</div>
            </>
          ) : <div style={box}>ไม่พบ Batch นี้ในระบบชั่งส่วนผสม (WC)</div>}
        </>
      )}
      <WoDetailDialog wos={wo?.wos} title={wo?.title} onClose={() => setWo(null)} />
    </div>
  );
});

IngUsageView.displayName = 'IngUsageView';
export default IngUsageView;
