// หน้าต่าง "WO ส่วนผสม / เคมี" ของแท็บ "รายงาน Batch" (คอลัมน์ WO ส่วนผสม / เคมี ของตารางหลัก)
//   WONo ที่กรอกตอนยืนยันบรรจุ → GET /api/ingredient/fetchWoDetail (ทั้ง WO ไม่ต้องใส่ตะกร้า)
//   WC: หัว WO + เคมี / ส่วนผสมแต่ละรหัส × Batch (น้ำหนักที่ชั่งจริงรวมทุกตะกร้า เทียบ Std / Min / Max)
//   WISEUP / MES: Batch ของเคมี → ผู้ขาย · วันรับ · วันผลิต / หมดอายุ · ใบรับ · ล็อตตรวจรับ + ผลตรวจ QC + ผลตัดสิน (UD)
//   กดแถวเพื่อดูรายละเอียดของ Batch นั้น · Export Excel (1 Sheet ต่อ WO + Sheet ผลตรวจรับของ Batch)
import { Fragment, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import { Btn, Spinner, Tag } from './TraceAtoms';
import { T } from './tracebackUI';
import { groupFeatures, matName } from './mesDocs';
import { modelsToXlsx, downloadBlob, safeFileName } from './mesDocExport';

const API_URL = import.meta.env.VITE_API_URL;
const TH = { padding: '7px 9px', fontSize: 12, fontWeight: 600, color: T.white, background: T.blue, textAlign: 'left', whiteSpace: 'nowrap', position: 'sticky', top: 0, zIndex: 1 };
const TD = { padding: '6px 9px', fontSize: 12.5, color: T.text, borderTop: `1px solid ${T.line}`, verticalAlign: 'top' };
const mono = { fontFamily: 'ui-monospace,monospace', fontWeight: 600, letterSpacing: 0.3 };
const up = (v) => String(v ?? '').trim().toUpperCase();
const num = (v, dp = 3) => (v === null || v === undefined || v === '' ? '' : Number(v).toLocaleString('en-US', { maximumFractionDigits: dp }));
const day = (v) => (v ? String(v).slice(0, 10) : '');
const join = (...v) => v.filter((x) => x !== null && x !== undefined && String(x).trim() !== '').join(' ');

/** ผลตัดสินของ Batch: UD ของล็อตตรวจรับล่าสุด (MES) */
const udOf = (lot) => (lot ? (lot.UsageDecision || 'ยังไม่ตัดสิน') : '');
const udTone = (lot) => (!lot ? 'plain' : up(lot.UDAR) === 'R' ? 'bad' : lot.UsageDecision ? 'ok' : 'orange');

/** data ของ endpoint → { wos: [{ wo_no, found, heads, items }], byBatch } */
function buildWoView(data) {
  const heads = data?.head || [];
  const ingr = data?.ingredients || [];
  const intake = data?.intake || {};
  const lots = data?.mesLots || [];
  const feats = data?.mesFeatures || [];
  const raws = data?.rawMaterials || [];
  const featsByLot = new Map();
  feats.forEach((f) => { if (!featsByLot.has(f.InspectionLotID)) featsByLot.set(f.InspectionLotID, []); featsByLot.get(f.InspectionLotID).push(f); });
  const lotsByBatch = new Map();
  lots.forEach((l) => { const k = up(l.Batch); if (!lotsByBatch.has(k)) lotsByBatch.set(k, []); lotsByBatch.get(k).push(l); });
  const intakeByBatch = new Map(Object.entries(intake).map(([k, v]) => [up(k), v]));
  const rawByBatch = new Map();
  raws.forEach((r) => { const k = up(r.BatchNo); if (!rawByBatch.has(k)) rawByBatch.set(k, []); rawByBatch.get(k).push(r); });

  const items = ingr.slice().sort((a, b) => String(a.WONo).localeCompare(String(b.WONo)) || (a.MixType ?? 0) - (b.MixType ?? 0) || (a.SortIndex ?? 0) - (b.SortIndex ?? 0) || String(a.Code).localeCompare(String(b.Code))).map((g) => {
    const k = up(g.BatchNo);
    const myLots = (lotsByBatch.get(k) || []).slice().sort((a, b) => (up(b.MaterialNumber) === up(g.Code)) - (up(a.MaterialNumber) === up(g.Code)) || b.InspectionLotID - a.InspectionLotID);
    const lot = myLots[0] || null;
    const ik = intakeByBatch.get(k) || null;
    return {
      ...g,
      intake: ik,
      lots: myLots.map((l) => ({ ...l, result: groupFeatures(featsByLot.get(l.InspectionLotID) || []) })),
      lot,
      raw: rawByBatch.get(k) || [],
      supplier: lot?.SupplierName || ik?.supplier_name || '',
      supplierId: lot?.SupplierID || ik?.supplier_code || '',
      grDate: lot?.GRDate || day(ik?.receive_first) || '',
      mfgDate: lot?.ManufacturingDate || day(ik?.batch_date) || '',
      expDate: lot?.ExpirationDate || lot?.ExpirationDateMIGO || day(ik?.expiration_date) || '',
      over: Number(g.OutOfRange) > 0,
    };
  });
  const wos = (data?.wos || []).map((w) => ({
    ...w,
    heads: heads.filter((h) => h.WONo === w.wo_no),
    items: items.filter((x) => x.WONo === w.wo_no),
  }));
  return { wos };
}

const approvals = (h) => [h.sequenceApproved ? 'ลำดับ ✓' : 'ลำดับ ✗', h.productionApproved ? 'ผลิต ✓' : 'ผลิต ✗', h.qualityControlApproved ? 'QC ✓' : 'QC ✗'].join(' · ');

/** โมเดล Excel (mesDocExport.modelsToXlsx): 1 Sheet ต่อ WO + Sheet รายละเอียดผลตรวจรับของ Batch */
function toModels(view, woRanges) {
  const models = [];
  view.wos.filter((w) => w.found).forEach((w) => {
    const h = w.heads[0] || {};
    models.push({
      sheetName: `WO ${w.wo_no}`, title: `WO ส่วนผสม / เคมี ${w.wo_no}`, subtitle: join(h.WODate, h.shiftText, h.ProductCode, h.packLine),
      headerPairs: [
        ['WONo', w.wo_no], ['วันที่ / กะ', join(h.WODate, h.shiftText)], ['Product code', h.ProductCode || ''], ['ไลน์บรรจุ', h.packLine || ''],
        ['สูตร (Revision)', h.IngredientFormulaRevision || ''], ['อนุมัติ', approvals(h)],
        ['ตะกร้าที่ผสม', w.heads.map((x) => (x.Baskets ? `Mix ${x.MixType}: ${x.Baskets} ตะกร้า` : '')).filter(Boolean).join(' · ')],
        ['ตะกร้าที่บันทึกใน PFCM', (woRanges.get(w.wo_no) || []).join(', ')],
      ],
      table: {
        columns: [
          { key: 'mix', label: 'Mix', width: 6, align: 'center' }, { key: 'code', label: 'รหัส', width: 14 }, { key: 'name', label: 'ชื่อเคมี / ส่วนผสม', width: 30 },
          { key: 'batch', label: 'Batch', width: 14 }, { key: 'baskets', label: 'ตะกร้า', width: 10, align: 'center' }, { key: 'net', label: 'น้ำหนักรวม (kg)', width: 12, align: 'right' },
          { key: 'std', label: 'Std รวม (kg)', width: 11, align: 'right' }, { key: 'range', label: 'ต่อตะกร้า Min–Max', width: 16 }, { key: 'eval', label: 'หลุดพิกัด', width: 9, align: 'center' },
          { key: 'sup', label: 'ผู้ขาย', width: 28 }, { key: 'gr', label: 'วันรับ', width: 11 }, { key: 'exp', label: 'วันผลิต / หมดอายุ', width: 20 },
          { key: 'lot', label: 'Inspection lot', width: 15 }, { key: 'ud', label: 'ผลตัดสิน QC (UD)', width: 20 },
        ],
        rows: w.items.map((x) => ({
          mix: x.MixType, code: x.Code, name: join(x.Name, x.ShortName ? `(${x.ShortName})` : ''), batch: x.BatchNo,
          baskets: `${x.Baskets} (B${x.BasketFrom}${x.BasketTo !== x.BasketFrom ? `-${x.BasketTo}` : ''})`, net: num(x.NetWt), std: num(x.StdWt),
          range: `${num(x.MinPerBasket)} – ${num(x.MaxPerBasket)}`, eval: x.over ? `${x.OutOfRange} ครั้ง` : '', sup: join(x.supplierId, x.supplier),
          gr: x.grDate, exp: join(x.mfgDate, x.expDate ? `→ ${x.expDate}` : ''), lot: x.lot?.InspectionLot || '', ud: udOf(x.lot),
          _tone: x.over ? 'bad' : '',
        })),
      },
      footerPairs: [], note: 'ที่มา: WC (ITC.SCC.IVDB.WGTCHR — ค่าที่ชั่งจริงทุกตะกร้าของ WO) + WISEUP / MES (ผู้ขาย · ใบรับ · ล็อตตรวจรับของ Batch)', orientation: 'landscape', kind: 'flat',
    });
  });
  const rows = [];
  view.wos.forEach((w) => w.items.forEach((x) => x.lots.forEach((l) => l.result.rows.forEach((r) => rows.push({
    wo: w.wo_no, code: x.Code, name: x.Name, batch: x.BatchNo, lot: l.InspectionLot, item: r.name, spec: r.spec, result: r.result,
    eval: { pass: 'ผ่าน', fail: 'ไม่ผ่าน' }[r.eval] || '', ud: udOf(l), _tone: r.eval === 'fail' ? 'bad' : r.eval === 'pass' ? 'ok' : '',
  })))));
  if (rows.length) {
    models.push({
      sheetName: 'ผลตรวจรับ Batch', title: 'ผลตรวจรับ (MES) ของ Batch เคมี / ส่วนผสม', subtitle: `${rows.length} รายการ`, headerPairs: [],
      table: {
        columns: [
          { key: 'wo', label: 'WONo', width: 14 }, { key: 'code', label: 'รหัส', width: 12 }, { key: 'name', label: 'ชื่อ', width: 26 }, { key: 'batch', label: 'Batch', width: 14 },
          { key: 'lot', label: 'Inspection lot', width: 15 }, { key: 'item', label: 'หัวข้อตรวจ', width: 28 }, { key: 'spec', label: 'Spec', width: 16 },
          { key: 'result', label: 'ผลตรวจ', width: 24 }, { key: 'eval', label: 'ประเมิน', width: 9, align: 'center' }, { key: 'ud', label: 'UD', width: 18 },
        ],
        rows,
      },
      footerPairs: [], note: 'ที่มา: MES (WISEUP) MIP_QM01_InspectionLot / InspectionFeature', orientation: 'landscape', kind: 'flat',
    });
  }
  return models;
}

/** รายละเอียดของ 1 Batch (แถวที่กดเปิด) */
const BatchDetail = ({ x }) => (
  <div style={{ padding: '10px 12px', background: T.bg, display: 'grid', gap: 10 }}>
    <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', fontSize: 12.5, color: T.text }}>
      <span><b>ผู้ขาย:</b> {join(x.supplierId, x.supplier) || '—'}</span>
      <span><b>วันรับ:</b> {x.grDate || '—'}</span>
      <span><b>วันผลิต:</b> {x.mfgDate || '—'}</span>
      <span><b>วันหมดอายุ:</b> {x.expDate || '—'}</span>
      {x.intake?.receive_qty != null && <span><b>รับเข้ารวม:</b> {`${num(x.intake.receive_qty)} ${x.intake.receive_unit || ''} (${x.intake.receive_lines || 0} ใบ)`}</span>}
      {x.raw.map((r) => <span key={r.MaterialCode}><b>รับเข้าจุดผสม (WC):</b> {`${num(r.NetWt)} ${r.Unit || ''} · ${r.FirstAt}`}</span>)}
    </div>
    {!x.lots.length && <div style={{ fontSize: 12.5, color: T.text2 }}>ไม่พบล็อตตรวจรับของ Batch นี้ใน MES</div>}
    {x.lots.map((l) => (
      <div key={l.InspectionLotID} style={{ border: `1px solid ${T.line}`, borderRadius: 8, background: T.white, overflow: 'hidden' }}>
        <div style={{ padding: '7px 10px', display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', fontSize: 12.5, borderBottom: `1px solid ${T.line}` }}>
          <b>{`Inspection lot ${l.InspectionLot}`}</b>
          <span>{join(l.MaterialNumber, matName(l))}</span>
          <span>{join(l.PlanCode, l.PlanName)}</span>
          <span>{l.PONumber ? `PO ${l.PONumber}/${l.POLine ?? ''}` : ''}</span>
          <Tag tone={udTone(l)}>{udOf(l)}</Tag>
          <span style={{ color: T.text2 }}>{l.ClosedAt ? `ปิดล็อต ${join(l.ClosedBy, l.ClosedAt.slice(0, 16))}` : 'ยังไม่ปิดล็อต'}</span>
        </div>
        {l.result.rows.length ? (
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr>{['หัวข้อตรวจ', 'Spec', 'ผลตรวจ', 'ประเมิน', 'บันทึกโดย'].map((h) => <th key={h} style={{ ...TH, position: 'static', background: T.blueSoft, color: T.blueDeep }}>{h}</th>)}</tr></thead>
            <tbody>
              {l.result.rows.map((r) => (
                <tr key={r.key}>
                  <td style={TD}>{r.name}</td>
                  <td style={TD}>{r.spec}</td>
                  <td style={{ ...TD, whiteSpace: 'normal' }}>{r.result || '—'}</td>
                  <td style={{ ...TD, fontWeight: 700, color: r.eval === 'fail' ? T.bad : r.eval === 'pass' ? T.ok : T.text }}>{{ pass: 'ผ่าน', fail: 'ไม่ผ่าน' }[r.eval] || ''}</td>
                  <td style={TD}>{join(r.by, r.at ? r.at.slice(0, 16) : '')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <div style={{ padding: 10, fontSize: 12.5, color: T.text2 }}>ล็อตนี้ยังไม่มีผลตรวจ</div>}
        {(l.result.foot.WSZ4021 || l.result.foot.WSZ4022 || l.result.foot.WSZ4023) && (
          <div style={{ padding: '6px 10px', fontSize: 12, color: T.text2, borderTop: `1px solid ${T.line}` }}>
            {join(l.result.foot.WSZ4021 ? `หมายเหตุ: ${l.result.foot.WSZ4021}` : '', l.result.foot.WSZ4022 ? `· ผู้บันทึก: ${l.result.foot.WSZ4022}` : '', l.result.foot.WSZ4023 ? `· ผู้อนุมัติ: ${l.result.foot.WSZ4023}` : '')}
          </div>
        )}
      </div>
    ))}
  </div>
);

/** wos = [{ wo_no, ranges }] ของแถวในตารางหลัก · title = ป้ายของแถว (TB-1 …) */
const WoDetailDialog = ({ wos, title, onClose }) => {
  const [state, setState] = useState({ loading: false, error: '', data: null });
  const [open, setOpen] = useState(new Set());
  const [busy, setBusy] = useState(false);
  const key = (wos || []).map((w) => w.wo_no).join(',');

  useEffect(() => {
    if (!key) { setState({ loading: false, error: '', data: null }); return undefined; }
    let alive = true;
    setOpen(new Set());
    setState({ loading: true, error: '', data: null });
    axios.get(`${API_URL}/api/ingredient/fetchWoDetail`, { params: { wo: key } }).then((res) => {
      if (!alive) return;
      if (!res.data?.success) throw new Error(res.data?.error || 'โหลดไม่สำเร็จ');
      setState({ loading: false, error: '', data: res.data.data });
    }).catch((e) => {
      if (!alive) return;
      console.error('fetchWoDetail error:', e);
      setState({ loading: false, error: e.response?.data?.error || e.message || 'โหลดไม่สำเร็จ', data: null });
    });
    return () => { alive = false; };
  }, [key]);

  const view = useMemo(() => (state.data ? buildWoView(state.data) : { wos: [] }), [state.data]);
  const woRanges = useMemo(() => new Map((wos || []).map((w) => [w.wo_no, w.ranges || []])), [wos]);
  const toggle = (k) => setOpen((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const exportExcel = async () => {
    setBusy(true);
    try {
      await new Promise((r) => setTimeout(r, 30));
      downloadBlob(modelsToXlsx(toModels(view, woRanges)), `${safeFileName(`WO ส่วนผสม ${title || ''} ${key}`)}.xlsx`);
    } catch (e) {
      console.error('wo export error:', e);
      alert(`ส่งออกไม่สำเร็จ: ${e.message}`);
    } finally { setBusy(false); }
  };

  return (
    <Dialog open={!!key} onClose={onClose} maxWidth="xl" fullWidth>
      <DialogTitle>{`WO ส่วนผสม / เคมี${title ? ` · ${title}` : ''}`}</DialogTitle>
      <DialogContent>
        {state.loading && <div style={{ padding: 12, display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, color: T.text2 }}><Spinner size={16} />กำลังโหลดจาก WC / MES...</div>}
        {state.error && <div style={{ padding: '8px 2px', color: T.bad, fontSize: 13 }}>{state.error}</div>}
        {state.data?.wiseupError && <div style={{ padding: '4px 2px', color: T.orange, fontSize: 12.5 }}>{`${state.data.wiseupError} — แสดงเฉพาะข้อมูลจาก WC`}</div>}
        {view.wos.map((w) => {
          const h = w.heads[0];
          const total = w.items.reduce((a, x) => a + (Number(x.NetWt) || 0), 0);
          return (
            <div key={w.wo_no} style={{ marginBottom: 16 }}>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', margin: '6px 0' }}>
                <span style={{ fontSize: 15, fontWeight: 700, color: T.blueDeep, ...mono }}>{`WO ${w.wo_no}`}</span>
                {!w.found && <Tag tone="orange">ไม่พบ WONo นี้ในฐาน WC</Tag>}
                {h && <span style={{ fontSize: 12.5, color: T.text }}>{join(h.WODate, h.shiftText, '·', h.ProductCode, '·', h.packLine)}</span>}
                {h?.IngredientFormulaRevision && <Tag tone="plain">{`สูตร ${h.IngredientFormulaRevision.trim()}`}</Tag>}
                {h && <Tag tone={h.sequenceApproved && h.productionApproved && h.qualityControlApproved ? 'ok' : 'orange'}>{approvals(h)}</Tag>}
                {(woRanges.get(w.wo_no) || []).length > 0 && <Tag tone="blue">{`PFCM บันทึก: ${woRanges.get(w.wo_no).join(', ')}`}</Tag>}
              </div>
              {w.found && (
                <div style={{ fontSize: 12, color: T.text2, marginBottom: 6 }}>
                  {`${w.items.length} รายการ · น้ำหนักรวม ${num(total)} kg · `}
                  {w.heads.filter((x) => x.Baskets).map((x) => `Mix ${x.MixType}: ${x.Baskets} ตะกร้า (B${x.BasketFrom}-${x.BasketTo})`).join(' · ')}
                  {' — กดแถวเพื่อดูผู้ขาย / ใบรับ / ผลตรวจรับของ Batch'}
                </div>
              )}
              {w.items.length > 0 && (
                <div style={{ border: `1px solid ${T.line}`, borderRadius: 10, overflow: 'auto', maxHeight: 560 }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead>
                      <tr>{['Mix', 'รหัส', 'ชื่อเคมี / ส่วนผสม', 'Batch', 'ตะกร้า', 'น้ำหนักรวม (kg)', 'ต่อตะกร้า Min–Max', 'หลุดพิกัด', 'ผู้ขาย', 'วันรับ', 'หมดอายุ', 'ผลตรวจรับ (UD)'].map((t) => <th key={t} style={TH}>{t}</th>)}</tr>
                    </thead>
                    <tbody>
                      {w.items.map((x, i) => {
                        const k = `${w.wo_no}|${x.MixType}|${x.Code}|${x.BatchNo}`;
                        const isOpen = open.has(k);
                        return (
                          <Fragment key={k}>
                            <tr onClick={() => toggle(k)} style={{ cursor: 'pointer', background: isOpen ? T.blueSoft : x.over ? T.badSoft : (i % 2 ? T.bg : T.white) }}>
                              <td style={TD}>{x.MixType}</td>
                              <td style={{ ...TD, ...mono }}>{x.Code}</td>
                              <td style={{ ...TD, minWidth: 200 }}>{join(x.Name, x.ShortName ? `(${x.ShortName})` : '')}</td>
                              <td style={{ ...TD, ...mono }}>{x.BatchNo || '—'}</td>
                              <td style={TD}>{`${x.Baskets} (B${x.BasketFrom}${x.BasketTo !== x.BasketFrom ? `-${x.BasketTo}` : ''})`}</td>
                              <td style={{ ...TD, textAlign: 'right' }}>{num(x.NetWt)}</td>
                              <td style={TD}>{`${num(x.MinPerBasket)} – ${num(x.MaxPerBasket)}`}</td>
                              <td style={{ ...TD, color: x.over ? T.bad : T.text2, fontWeight: x.over ? 700 : 400 }}>{x.over ? `${x.OutOfRange} ครั้ง` : '—'}</td>
                              <td style={{ ...TD, minWidth: 160 }}>{x.supplier || '—'}</td>
                              <td style={TD}>{x.grDate || '—'}</td>
                              <td style={TD}>{x.expDate || '—'}</td>
                              <td style={TD}>{x.lot ? <Tag tone={udTone(x.lot)}>{udOf(x.lot)}</Tag> : <span style={{ color: T.text2 }}>ไม่พบใน MES</span>}</td>
                            </tr>
                            {isOpen && <tr><td colSpan={12} style={{ padding: 0, borderTop: `1px solid ${T.line}` }}><BatchDetail x={x} /></td></tr>}
                          </Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              {w.found && !w.items.length && <div style={{ fontSize: 12.5, color: T.text2 }}>WO นี้ยังไม่มีค่าที่ชั่งในฐาน WC</div>}
            </div>
          );
        })}
      </DialogContent>
      <DialogActions>
        <Btn variant="outline" disabled={busy || !view.wos.some((w) => w.found)} onClick={exportExcel}>{busy ? <Spinner size={14} /> : null}Export Excel</Btn>
        <Btn variant="ghost" onClick={onClose}>ปิด</Btn>
      </DialogActions>
    </Dialog>
  );
};

export default WoDetailDialog;
