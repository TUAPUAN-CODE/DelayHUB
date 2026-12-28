import { useEffect, useState } from 'react';
import axios from 'axios';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import { Btn, Spinner, Tag } from './TraceAtoms';
import { T } from './tracebackUI';
import { fmtDT, fmtNum } from './tracebackCore';
import { DataTable } from './BatchReportParts';

const API_URL = import.meta.env.VITE_API_URL;
const MAX_BATCHES = 100;   // MES_MAX_BATCHES of GET /api/traceback/mes-intake: a longer list only makes the address too long for the server
const dash = (v) => (v === 0 || v ? v : '—');
const dt = (v) => (v ? fmtDT(v) : '—');

const RECEIPT_COLS = [
  { key: 'guide_number', label: 'เลขที่ใบรับ (Guide)', value: (r) => dash(r.guide_number) },
  { key: 'guide_line', label: 'บรรทัด', value: (r) => dash(r.guide_line) },
  { key: 'quantity', label: 'จำนวน', value: (r) => fmtNum(r.quantity), align: 'right' },
  { key: 'unit', label: 'หน่วย', value: (r) => dash(r.unit) },
  { key: 'received_at', label: 'เวลารับเข้า', value: (r) => dt(r.received_at) },
];
const FEATURE_COLS = [
  { key: 'group_label', label: 'หมวด', value: (r) => dash(r.group_label) },
  { key: 'label', label: 'รายการตรวจ', value: (r) => dash(r.label) },
  { key: 'value', label: 'ค่าที่บันทึก', value: (r) => dash(r.value), wrap: true },
  { key: 'status', label: 'สถานะ', value: (r) => dash(r.status) },
];

/** one Batch: the intake data of the MES (WISEUP) */
const MesCard = ({ it }) => {
  const q = it.qc || {};
  const fields = [
    ['Material (MES)', it.mat_external], ['ผู้ขาย', [it.supplier_code, it.supplier_name].filter(Boolean).join(' · ')],
    ['ชนิดปลา', it.fish_specie], ['ขนาด', it.fish_size],
    ['วันที่ผลิต (Batch date)', it.batch_date ? dt(it.batch_date) : ''], ['วันหมดอายุ', it.expiration_date ? dt(it.expiration_date) : ''],
    ['อายุสินค้า (วัน)', it.shelf_life_days], ['จำนวนรอบที่รับ', it.receive_lines],
    ['จำนวนรับรวม', it.receive_qty == null ? '' : `${fmtNum(it.receive_qty)} ${it.receive_unit || ''}`], ['รับเข้าครั้งแรก', it.receive_first ? dt(it.receive_first) : ''],
    ['รับเข้าครั้งล่าสุด', it.receive_last ? dt(it.receive_last) : ''], ['เลขที่ใบรับ (Guide)', it.guide_numbers],
    ['ถูกเบิกใช้ (รายการ)', it.consumption_cnt], ['Inspection Lot', it.inspection_lot],
    ['วันที่ตรวจรับ', it.inspection_date ? dt(it.inspection_date) : ''], ['ผลตัดสิน', it.decision_text],
    ['วันที่ผลิต (QC)', q.produce_date], ['ทะเบียนรถ', q.truck_plate],
    ['อุณหภูมิเฉลี่ย', q.temp_avg == null ? '' : `${q.temp_avg}${q.temp_min != null ? ` (${q.temp_min} – ${q.temp_max})` : ''}`], ['สิ่งที่พบ', q.defect],
    ['ผู้ตรวจ', q.inspector], ['ผู้ทวนสอบ', q.reviewer],
  ];
  return (
    <div style={{ border: `1px solid ${T.line}`, borderRadius: 10, marginBottom: 14, background: T.white, overflow: 'hidden' }}>
      <div style={{ background: T.blue, color: T.white, padding: '8px 14px', fontWeight: 700, fontFamily: 'ui-monospace,monospace', letterSpacing: 0.4 }}>{`Batch ${it.batch_code}`}</div>
      <div style={{ padding: '12px 14px' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: '6px 18px', fontSize: 13 }}>
          {fields.map(([k, v]) => <div key={k}><span style={{ color: T.text2 }}>{`${k}: `}</span><b>{dash(v)}</b></div>)}
        </div>
        {(it.receipts || []).length > 0 && (
          <div style={{ marginTop: 12 }}>
            <div style={{ fontSize: 12.5, fontWeight: 600, color: T.blueDeep, marginBottom: 4 }}>ใบรับเข้า</div>
            <DataTable cols={RECEIPT_COLS} rows={it.receipts} rowKey={(r, i) => i} maxHeight={220} />
          </div>
        )}
        {(it.qc_features || []).length > 0 && (
          <div style={{ marginTop: 12 }}>
            <div style={{ fontSize: 12.5, fontWeight: 600, color: T.blueDeep, marginBottom: 4 }}>ผลตรวจ QC ตอนรับเข้า</div>
            <DataTable cols={FEATURE_COLS} rows={it.qc_features} rowKey={(r, i) => i} maxHeight={260} />
          </div>
        )}
      </div>
    </div>
  );
};

/** "ข้อมูลระบบ MES": the intake data (supplier, dates, receipts, QC at receiving) of the Batches of the report, read from the MES (WISEUP) — fetched when the dialog opens */
const MesIntakeDialog = ({ open, batches, onClose }) => {
  const [state, setState] = useState({ loading: false, error: '', items: [], missing: [], capped: false });
  useEffect(() => {
    if (!open) return undefined;
    let alive = true;
    setState({ loading: true, error: '', items: [], missing: [], capped: false });
    axios.get(`${API_URL}/api/traceback/mes-intake`, { params: { batch: batches.slice(0, MAX_BATCHES).join(',') } })
      .then((res) => {
        if (!alive) return;
        if (!res.data?.success) throw new Error(res.data?.error || 'โหลดข้อมูล MES ไม่สำเร็จ');
        setState({ loading: false, error: '', items: res.data.data.items || [], missing: res.data.data.missing || [], capped: batches.length > MAX_BATCHES });
      })
      .catch((e) => {
        console.error('mes-intake error:', e);
        if (alive) setState({ loading: false, error: e.response?.data?.error || e.message || 'โหลดข้อมูล MES ไม่สำเร็จ', items: [], missing: [], capped: false });
      });
    return () => { alive = false; };
  }, [open, batches]);

  return (
    <Dialog open={open} onClose={onClose} maxWidth="lg" fullWidth>
      <DialogTitle>ข้อมูลระบบ MES — ข้อมูลการรับเข้า</DialogTitle>
      <DialogContent>
        <div style={{ fontSize: 12.5, color: T.text2, margin: '6px 0 12px' }}>{`Batch วัตถุดิบในรายงานนี้ ${batches.length} ตัว — ข้อมูลจากระบบ MES (ผู้ขาย · วันที่ผลิต / หมดอายุ · ใบรับ · ผลตรวจ QC ตอนรับเข้า)`}</div>
        {state.loading && <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, color: T.text2 }}><Spinner size={16} />กำลังโหลดข้อมูลจาก MES...</div>}
        {state.error && <div style={{ color: T.bad, fontSize: 13 }}>{state.error}</div>}
        {state.capped && <div style={{ color: T.orange, fontSize: 12.5, marginBottom: 8 }}>มี Batch มากเกินไป แสดงเฉพาะส่วนแรก</div>}
        {state.items.map((it) => <MesCard key={it.batch_code} it={it} />)}
        {state.missing.length > 0 && (
          <div style={{ fontSize: 12.5, color: T.text2, display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <span>ไม่พบใน MES:</span>{state.missing.map((b) => <Tag key={b} tone="plain">{b}</Tag>)}
          </div>
        )}
      </DialogContent>
      <DialogActions><Btn variant="ghost" onClick={onClose}>ปิด</Btn></DialogActions>
    </Dialog>
  );
};

export default MesIntakeDialog;
