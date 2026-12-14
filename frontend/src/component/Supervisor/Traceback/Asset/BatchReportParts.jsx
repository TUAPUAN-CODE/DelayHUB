// ส่วนที่ใช้ร่วมกันของแท็บ "รายงาน Batch" และ "รายงานการใช้บรรจุภัณฑ์": ตารางข้อมูล + หน้าต่างเปิดดูเอกสารใช้บรรจุภัณฑ์เต็มฉบับ
import { useEffect, useState } from 'react';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import { Btn, Spinner } from './TraceAtoms';
import { T } from './tracebackUI';
import { fmtDay } from './tracebackCore';
import { exportPkgDocExcel, exportPkgDocPdf } from './batchReportExport';

const TH = { padding: '7px 10px', fontSize: 12, fontWeight: 600, color: T.white, background: T.blue, textAlign: 'left', whiteSpace: 'nowrap', position: 'sticky', top: 0, zIndex: 1 };
const TD = { padding: '6px 10px', fontSize: 12.5, color: T.text, borderTop: `1px solid ${T.line}`, whiteSpace: 'nowrap' };
const mono = { fontFamily: 'ui-monospace,monospace', fontWeight: 600, letterSpacing: 0.4 };

/** a plain table from column definitions (value(row) = text); cell(c, row) may return a custom cell */
export const DataTable = ({ cols, rows, rowKey, cell, tone, maxHeight = 560 }) => (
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

/** เปิดดูเอกสารใช้บรรจุภัณฑ์ 1 ใบ เต็มฉบับ (ฟอร์ม F3QCSM21: หัวเอกสาร + ทุกรายการ) */
export const PkgDocDialog = ({ doc, model, onClose }) => {
  const [form, setForm] = useState(null);
  useEffect(() => {
    setForm(null);
    if (!doc) return undefined;
    let alive = true;
    import('../../../Pack/UsePKG/Asset/Table')
      .then((m) => { if (alive) setForm(m.buildReportFormRows(doc, doc.details)); })
      .catch((e) => console.error('load packaging form error:', e));
    return () => { alive = false; };
  }, [doc]);
  const cols = form ? form.pdfHeaders.map((h, i) => ({ key: String(i), label: h, value: (r) => r[i] ?? '' })) : [];
  return (
    <Dialog open={!!doc} onClose={onClose} maxWidth="lg" fullWidth>
      <DialogTitle>{doc ? `รายงานการใช้บรรจุภัณฑ์ F3QCSM21 · เอกสารเลขที่ ${doc.report_id}` : ''}</DialogTitle>
      <DialogContent>
        {doc && (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: '6px 16px', margin: '12px 0', fontSize: 13 }}>
              {[['วันที่', doc.report_date ? fmtDay(doc.report_date) : '—'], ['กะ', doc.shift], ['โรงผลิต', doc.plant], ['บรรจุภัณฑ์', doc.package_type],
                ['Line', doc.line_name], ['เครื่อง', doc.machine_name], ['รายงานโดย', doc.reported_by], ['QC Supervisor', doc.qc_supervisor],
                ...(doc.tbs ? [['เกี่ยวข้องกับ', doc.tbs.join(', ')]] : [])].map(([k, v]) => (
                <div key={k}><span style={{ color: T.text2 }}>{k}: </span><b>{v || '—'}</b></div>
              ))}
            </div>
            {form ? <DataTable cols={cols} rows={form.rows} rowKey={(r, i) => i} maxHeight={420} /> : <Spinner size={16} />}
          </>
        )}
      </DialogContent>
      <DialogActions>
        <Btn variant="outline" onClick={() => exportPkgDocExcel(model, doc)}>Excel</Btn>
        <Btn variant="outline" onClick={() => exportPkgDocPdf(model, doc)}>PDF</Btn>
        <Btn variant="ghost" onClick={onClose}>ปิด</Btn>
      </DialogActions>
    </Dialog>
  );
};

