// แท็บ "รายงาน Batch" ของหน้า Traceback: จัดแถวจาก GET /api/traceback/batch-report + คอลัมน์ของทั้ง 3 ตาราง + การตั้งค่าคอลัมน์ (เปลี่ยนชื่อ / ซ่อน)
//   ตารางหลัก : 1 แถวต่อ (Batch ตั้งต้น, Batch 2X, Mat, Mat 2X, เอกสาร, Code, ไลน์, วันผลิต) — หลายวันที่ / หลาย Mat = แยกแถว
//               วันผลิต = วันของโรงงาน (เริ่ม 05:30) ของเวลาบรรจุเสร็จ · น้ำหนักรวม = ผลรวม weight_RM ของรายการ (mapping) ในแถว
//   Delay     : แถวรายงาน F3PFPF67 ของทุกรายการในแถว (1 แถวต่อ TB × mapping)
//   บรรจุภัณฑ์  : เอกสารใช้บรรจุภัณฑ์ที่ช่วงเวลาใช้ครอบเวลาบรรจุเสร็จของรายการ และเป็นไลน์เดียวกัน
import { factoryDay, fmtDay, fmtDT, fmtNum } from './tracebackCore';

const p2 = (n) => String(n).padStart(2, '0');
const hm = (ts) => (ts ? String(ts).slice(11, 16) : '');
const dash = (v) => (v === 0 || v ? v : '—');

/** rows of the endpoint -> the rows of the main table (TB-1, TB-2 …), with the delay lines and packaging reports of each */
export const buildReport = (data, codes = []) => {
  const rows = data?.rows || [];
  const delayById = new Map((data?.delay || []).map((d) => [d.mapping_id, d]));
  const pkgByMapping = new Map();
  (data?.packaging?.links || []).forEach((l) => {
    if (!pkgByMapping.has(l.mapping_id)) pkgByMapping.set(l.mapping_id, new Set());
    pkgByMapping.get(l.mapping_id).add(l.report_id);
  });

  const groups = new Map();
  rows.forEach((r) => {
    const day = factoryDay(r.pack_date);
    const k = [r.batch_before, r.batch_after, r.mat, r.mat_2x, r.doc_no, r.product_code, r.line, day].map((x) => x || '').join('\u0000');
    if (!groups.has(k)) {
      groups.set(k, {
        batch: r.batch_before || '', batch_2x: r.batch_after || '', mat: r.mat || '', mat_2x: r.mat_2x || '', mat_name: r.mat_name || '',
        doc_no: r.doc_no || '', product_code: r.product_code || '', line: r.line || '', day, first: '', last: '', ids: new Map(),
      });
    }
    const g = groups.get(k);
    if (!g.ids.has(r.mapping_id)) g.ids.set(r.mapping_id, Number(r.weight_RM) || 0);
    if (r.pack_date && (!g.first || r.pack_date < g.first)) g.first = r.pack_date;
    if (r.pack_date && (!g.last || r.pack_date > g.last)) g.last = r.pack_date;
  });

  // order: the searched Batch order first, then the newest production day, then line / document
  const rank = (b) => { const i = codes.indexOf(b.batch); const j = codes.indexOf(b.batch_2x); return Math.min(i < 0 ? 999 : i, j < 0 ? 999 : j); };
  const list = [...groups.values()].sort((a, b) => rank(a) - rank(b) || a.batch.localeCompare(b.batch)
    || (b.day || '').localeCompare(a.day || '') || a.line.localeCompare(b.line) || a.doc_no.localeCompare(b.doc_no) || a.mat.localeCompare(b.mat));

  return list.map((g, i) => {
    const ids = [...g.ids.keys()];
    const delay = ids.map((id) => delayById.get(id)).filter(Boolean);
    const reports = new Set();
    ids.forEach((id) => (pkgByMapping.get(id) || []).forEach((rid) => reports.add(rid)));
    return {
      no: `TB-${i + 1}`, ...g, mapping_ids: ids,
      weight: Math.round([...g.ids.values()].reduce((a, w) => a + w, 0) * 1000) / 1000,
      prod_date: g.day ? fmtDay(g.day) : 'ยังไม่บรรจุ',
      pack_time: !g.first ? '' : g.first === g.last ? hm(g.first) : g.first.slice(0, 10) === g.last.slice(0, 10) ? `${hm(g.first)} → ${hm(g.last)}` : `${fmtDT(g.first)} → ${fmtDT(g.last)}`,
      delay, delay_over: delay.filter((d) => d.over_any).length,
      report_ids: [...reports],
    };
  });
};

export const delayText = (r) => (!r.delay.length ? '—' : r.delay_over ? `${r.delay.length} รายการ · เกิน ${r.delay_over}` : `${r.delay.length} รายการ`);
export const pkgText = (r) => (r.report_ids.length ? `${r.report_ids.length} เอกสาร` : '—');

const hours = (v) => (v == null ? '' : `${fmtNum(v, 2)} ชม.`);
const dbs = (d, i) => (d[`dbs${i}_h`] == null ? '' : `${hours(d[`dbs${i}_h`])}${d[`over${i}`] ? ' ⚠' : ''}`);

// key, label, value(row) = the text that is shown and exported, align, num = number in Excel
export const MAIN_COLUMNS = [
  { key: 'no', label: 'No', value: (r) => r.no },
  { key: 'batch', label: 'Batch', value: (r) => dash(r.batch), mono: true },
  { key: 'batch_2x', label: 'Batch 2X', value: (r) => dash(r.batch_2x), mono: true },
  { key: 'mat', label: 'Material Code', value: (r) => dash(r.mat) },
  { key: 'mat_2x', label: 'Mat 2X', value: (r) => dash(r.mat_2x) },
  { key: 'mat_name', label: 'Material Name', value: (r) => dash(r.mat_name), wrap: true },
  { key: 'doc_no', label: 'Doc No', value: (r) => dash(r.doc_no) },
  { key: 'product_code', label: 'Product Code', value: (r) => dash(r.product_code) },
  { key: 'prod_date', label: 'Production date', value: (r) => r.prod_date },
  { key: 'pack_time', label: 'เวลาบรรจุเสร็จ', value: (r) => dash(r.pack_time) },
  { key: 'line', label: 'Line', value: (r) => dash(r.line) },
  { key: 'weight', label: 'Weight Total', value: (r) => r.weight, align: 'right', num: true },
  { key: 'delay', label: 'รายงาน Delay', value: delayText, link: 'delay' },
  { key: 'pkg', label: 'รายงานบรรจุภัณฑ์', value: pkgText, link: 'pkg' },
];

export const DELAY_COLUMNS = [
  { key: 'tb', label: 'No', value: (d) => d.tb },
  { key: 'mapping_id', label: 'รายการ (mapping)', value: (d) => d.mapping_id },
  { key: 'work_day', label: 'วันทำงาน', value: (d) => (d.work_day ? fmtDay(d.work_day) : '—') },
  { key: 'shift', label: 'กะ', value: (d) => dash(d.shift) },
  { key: 'line', label: 'Line', value: (d) => dash(d.line) },
  { key: 'production', label: 'Doc No', value: (d) => dash(d.production) },
  { key: 'mat', label: 'Material Code', value: (d) => dash(d.mat) },
  { key: 'mat_name', label: 'Material Name', value: (d) => dash(d.mat_name), wrap: true },
  { key: 'batch_before', label: 'Batch', value: (d) => dash(d.batch_before) },
  { key: 'batch', label: 'Batch 2X', value: (d) => dash(d.batch) },
  { key: 'weight', label: 'น้ำหนัก', value: (d) => d.weight, align: 'right', num: true },
  { key: 'time_a', label: 'เตรียมเสร็จ (A)', value: (d) => (d.time_a ? fmtDT(d.time_a) : '—') },
  { key: 'time_b', label: 'เข้าห้องเย็น 1 (B)', value: (d) => (d.time_b ? fmtDT(d.time_b) : '—') },
  { key: 'time_c', label: 'ออกห้องเย็น 1 (C)', value: (d) => (d.time_c ? fmtDT(d.time_c) : '—') },
  { key: 'time_d', label: 'เข้าห้องเย็น 2 (D)', value: (d) => (d.time_d ? fmtDT(d.time_d) : '—') },
  { key: 'time_e', label: 'ออกห้องเย็น 2 (E)', value: (d) => (d.time_e ? fmtDT(d.time_e) : '—') },
  { key: 'time_f', label: 'บรรจุเสร็จ (F)', value: (d) => (d.time_f ? fmtDT(d.time_f) : '—') },
  { key: 'dbs1', label: 'DBS 1', value: (d) => dbs(d, 1) || '—' },
  { key: 'dbs2', label: 'DBS 2', value: (d) => dbs(d, 2) || '—' },
  { key: 'dbs3', label: 'DBS 3', value: (d) => dbs(d, 3) || '—' },
  { key: 'dbs4', label: 'DBS 4', value: (d) => dbs(d, 4) || '—' },
  { key: 'over', label: 'เกินมาตรฐาน', value: (d) => (d.over_any ? 'เกิน' : 'ไม่เกิน') },
  { key: 'remark', label: 'Remark', value: (d) => dash(d.remark), wrap: true },
];

export const PKG_COLUMNS = [
  { key: 'report_id', label: 'เลขที่เอกสาร', value: (p) => p.report_id },
  { key: 'report_date', label: 'วันที่รายงาน', value: (p) => (p.report_date ? fmtDay(p.report_date) : '—') },
  { key: 'shift', label: 'กะ', value: (p) => dash(p.shift) },
  { key: 'line_name', label: 'Line', value: (p) => dash(p.line_name) },
  { key: 'machine_name', label: 'เครื่อง', value: (p) => dash(p.machine_name) },
  { key: 'package_type', label: 'ประเภทบรรจุภัณฑ์', value: (p) => dash(p.package_type) },
  { key: 'plant', label: 'Plant', value: (p) => dash(p.plant) },
  { key: 'reported_by', label: 'ผู้รายงาน', value: (p) => dash(p.reported_by) },
  { key: 'qc_supervisor', label: 'QC / หัวหน้า', value: (p) => dash(p.qc_supervisor) },
  { key: 'status', label: 'สถานะ', value: (p) => dash(p.status) },
  { key: 'lines', label: 'จำนวนรายการ', value: (p) => p.details.length, align: 'right', num: true },
  { key: 'tbs', label: 'เกี่ยวข้องกับ', value: (p) => p.tbs.join(', ') || '—', wrap: true },
];

// the lines of one packaging document (not configurable: they are the document itself)
export const PKG_DETAIL_COLUMNS = [
  { key: 'code', label: 'Code', value: (x) => dash(x.code) },
  { key: 'material_no', label: 'Material', value: (x) => dash(x.material_no) },
  { key: 'batch_no', label: 'Batch', value: (x) => dash(x.batch_no) },
  { key: 'lot_no', label: 'Lot', value: (x) => dash(x.lot_no) },
  { key: 'box_no', label: 'กล่อง', value: (x) => dash(x.box_no) },
  { key: 'hu_no', label: 'HU', value: (x) => dash(x.hu_no) },
  { key: 'start_time', label: 'เริ่มใช้', value: (x) => (x.start_time ? fmtDT(x.start_time) : '—') },
  { key: 'stop_time', label: 'ใช้ถึง', value: (x) => (x.stop_time ? fmtDT(x.stop_time) : '—') },
  { key: 'qty_received', label: 'รับ', value: (x) => dash(x.qty_received), align: 'right', num: true },
  { key: 'qty_used', label: 'ใช้', value: (x) => dash(x.qty_used), align: 'right', num: true },
  { key: 'qty_damaged', label: 'เสีย', value: (x) => dash(x.qty_damaged), align: 'right', num: true },
  { key: 'qty_remaining', label: 'คงเหลือ', value: (x) => dash(x.qty_remaining), align: 'right', num: true },
  { key: 'remark', label: 'Remark', value: (x) => dash(x.remark), wrap: true },
];

export const TABLES = [
  { id: 'main', title: 'ตารางหลัก', columns: MAIN_COLUMNS },
  { id: 'delay', title: 'รายงาน Delay', columns: DELAY_COLUMNS },
  { id: 'pkg', title: 'รายงานบรรจุภัณฑ์', columns: PKG_COLUMNS },
];

/* ── column settings (per browser): { main: { labels: { key: 'name' }, hidden: { key: true } }, delay: …, pkg: … } ── */
const SETTINGS_KEY = 'pfcm_traceback_batch_report_cols';
export const readColSettings = () => {
  try { return JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') || {}; } catch { return {}; }
};
export const saveColSettings = (s) => {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch (e) { console.error('save column settings error:', e); }
  return s;
};
/** the visible columns of a table, with the names the user gave */
export const visibleColumns = (tableId, settings) => {
  const t = TABLES.find((x) => x.id === tableId);
  const s = settings?.[tableId] || {};
  return t.columns.filter((c) => !s.hidden?.[c.key]).map((c) => ({ ...c, label: (s.labels?.[c.key] || '').trim() || c.label }));
};

/** the Delay lines in table order (one per TB × mapping) and the packaging reports with the TB rows they belong to */
export const delayLines = (rows) => rows.flatMap((r) => r.delay.map((d) => ({ ...d, tb: r.no })));
export const pkgReports = (rows, reports = []) => {
  const tbs = new Map();
  rows.forEach((r) => r.report_ids.forEach((id) => { if (!tbs.has(id)) tbs.set(id, []); tbs.get(id).push(r.no); }));
  return reports.filter((p) => tbs.has(p.report_id)).map((p) => ({ ...p, tbs: tbs.get(p.report_id) }));
};

export const fileStamp = () => { const d = new Date(); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
