// แท็บ "รายงาน Batch" ของหน้า Traceback: จัดแถวจาก GET /api/traceback/batch-report + คอลัมน์ + การตั้งค่าคอลัมน์ (เปลี่ยนชื่อ / ซ่อน)
//   ตารางหลัก  : 1 แถวต่อ (Batch ตั้งต้น, Batch 2X, Mat, Mat 2X, เอกสาร, Code, ไลน์, วันผลิต) — หลายวันที่ / หลาย Mat = แยกแถว
//                วันผลิต = วันของโรงงาน (เริ่ม 05:30) ของเวลาบรรจุเสร็จ · น้ำหนักรวม = ผลรวม weight_RM ของรายการ (mapping) ในแถว
//   Delay      : "เอกสาร" = วันที่บรรจุเสร็จ + กะ (DS / NS) + ไลน์ — วัตถุดิบที่ค้นเจออยู่เอกสารไหน ก็แสดงทั้งเอกสารของกะนั้น (ทุกแถว Done ของไลน์นั้น ฟอร์ม F3PFPF67)
//   บรรจุภัณฑ์   : เอกสารใช้บรรจุภัณฑ์เต็มฉบับ (ฟอร์ม F3QCSM21) ที่มีรายการใดรายการหนึ่งช่วงเวลาใช้ครอบเวลาบรรจุเสร็จของแถวในเอกสาร Delay และเป็นไลน์เดียวกัน
import { factoryDay, fmtDay, fmtDT } from './tracebackCore';
import { lineOf } from '../../../Pack/ReportRawmatNotEditTIME/Asset/delayReportExcel';

const p2 = (n) => String(n).padStart(2, '0');
const hm = (ts) => (ts ? String(ts).slice(11, 16) : '');
const dash = (v) => (v === 0 || v ? v : '—');

/** the row of the Done table -> the row of the Delay report (same fields as the Done export of the Sheet page) */
export const toReportRow = (r) => ({
  ...r,
  production: r.doc_no ?? r.production ?? '',
  detail: r.qc_detail ?? r.detail ?? '',
  color: r.qc_color ?? '',
  odor: r.qc_odor ?? '',
  texture: r.qc_texture ?? '',
});

export const docTitle = (d) => `${fmtDay(d.work_day)} · กะ ${d.shift} · ${d.line}`;

/** rows of the endpoint -> the rows of the main table (TB-1, TB-2 …) + the Delay documents (D-1 …) + the packaging documents */
export const buildReport = (data, codes = []) => {
  const rows = data?.rows || [];
  const docs = (data?.docs || []).map((d, i) => ({ ...d, no: `D-${i + 1}`, title: docTitle(d) }));
  const docByKey = new Map(docs.map((d) => [d.key, d]));
  const overOf = new Map();                       // mapping_id -> the Done row is over a standard
  docs.forEach((d) => d.rows.forEach((x) => overOf.set(x.mapping_id, !!x.over_any)));
  const woByMapping = new Map();                   // mapping_id -> [{ wo_no, basket_from, basket_to }] (WONo ที่กรอกตอนยืนยันบรรจุ)
  (data?.wos || []).forEach((w) => {
    if (!woByMapping.has(w.mapping_id)) woByMapping.set(w.mapping_id, []);
    woByMapping.get(w.mapping_id).push(w);
  });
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
        doc_no: r.doc_no || '', product_code: r.product_code || '', line: r.line || '', day, first: '', last: '', ids: new Map(), docKeys: new Map(),
      });
    }
    const g = groups.get(k);
    if (!g.ids.has(r.mapping_id)) g.ids.set(r.mapping_id, Number(r.weight_RM) || 0);
    if (r.doc_key && docByKey.has(r.doc_key) && !g.docKeys.has(r.doc_key)) g.docKeys.set(r.doc_key, r.mapping_id);   // doc -> the first mapping of this row in it
    if (r.pack_date && (!g.first || r.pack_date < g.first)) g.first = r.pack_date;
    if (r.pack_date && (!g.last || r.pack_date > g.last)) g.last = r.pack_date;
  });

  // order: the searched Batch order first, then the newest production day, then line / document
  const rank = (b) => { const i = codes.indexOf(b.batch); const j = codes.indexOf(b.batch_2x); return Math.min(i < 0 ? 999 : i, j < 0 ? 999 : j); };
  // a row whose Weight Total is 0 is not shown (the confirm of the packing splits the lot: the source keeps 0 kg and no pack time) — also left out of the exports
  const list = [...groups.values()].filter((g) => [...g.ids.values()].some((w) => w > 0)).sort((a, b) => rank(a) - rank(b) || a.batch.localeCompare(b.batch)
    || (b.day || '').localeCompare(a.day || '') || a.line.localeCompare(b.line) || a.doc_no.localeCompare(b.doc_no) || a.mat.localeCompare(b.mat));

  const tbRows = list.map((g, i) => {
    const ids = [...g.ids.keys()];
    const myDocs = [...g.docKeys.keys()].map((k) => docByKey.get(k)).sort((a, b) => a.no.localeCompare(b.no, 'en', { numeric: true }));
    const reports = new Set();
    ids.forEach((id) => (pkgByMapping.get(id) || []).forEach((rid) => reports.add(rid)));
    // the packaging documents found through the Delay document of the row (shift + line) belong to the row too — the tab "รายงานบรรจุภัณฑ์" and the Excel / PDF already list them
    myDocs.forEach((d) => (d.report_ids || []).forEach((rid) => reports.add(rid)));
    const wos = new Map();                         // WONo -> basket ranges recorded for the mappings of this row
    ids.forEach((id) => (woByMapping.get(id) || []).forEach((w) => {
      if (!wos.has(w.wo_no)) wos.set(w.wo_no, new Set());
      wos.get(w.wo_no).add(w.basket_from == null ? 'ทั้ง WO' : `B${w.basket_from}${w.basket_to != null && Number(w.basket_to) !== Number(w.basket_from) ? `-${w.basket_to}` : ''}`);
    }));
    return {
      no: `TB-${i + 1}`, ...g, mapping_ids: ids,
      weight: Math.round([...g.ids.values()].reduce((a, w) => a + w, 0) * 1000) / 1000,
      prod_date: g.day ? fmtDay(g.day) : 'ยังไม่บรรจุ',
      pack_time: !g.first ? '' : g.first === g.last ? hm(g.first) : g.first.slice(0, 10) === g.last.slice(0, 10) ? `${hm(g.first)} → ${hm(g.last)}` : `${fmtDT(g.first)} → ${fmtDT(g.last)}`,
      docs: myDocs, doc_nos: myDocs.map((d) => d.no),
      first_map: Object.fromEntries(myDocs.map((d) => [d.key, g.docKeys.get(d.key)])),   // doc key -> a mapping of this row in it
      delay_over: ids.filter((id) => overOf.get(id)).length,
      report_ids: [...reports].sort((a, b) => a - b),
      wos: [...wos.entries()].map(([wo_no, ranges]) => ({ wo_no, ranges: [...ranges] })).sort((a, b) => a.wo_no.localeCompare(b.wo_no)),
    };
  });

  // which TB rows each document / mapping belongs to (the screen marks the searched materials inside a whole document)
  const tbsOfDoc = new Map(docs.map((d) => [d.key, []]));
  const tbsOfMap = new Map();
  tbRows.forEach((t) => {
    t.docs.forEach((d) => tbsOfDoc.get(d.key).push(t.no));
    t.mapping_ids.forEach((id) => { if (!tbsOfMap.has(id)) tbsOfMap.set(id, []); if (!tbsOfMap.get(id).includes(t.no)) tbsOfMap.get(id).push(t.no); });
  });
  docs.forEach((d) => { d.tbs = tbsOfDoc.get(d.key); d.lines = d.rows.map((x) => ({ ...delayRowView(x), tb: (tbsOfMap.get(x.mapping_id) || []).join(', '), matched: tbsOfMap.has(x.mapping_id), over: !!x.over_any })); });

  const reports = (data?.packaging?.reports || []).map((p) => {
    const mine = docs.filter((d) => d.report_ids.includes(p.report_id));
    return { ...p, doc_nos: mine.map((d) => d.no), tbs: tbRows.filter((t) => t.report_ids.includes(p.report_id)).map((t) => t.no) };
  });
  return { rows: tbRows, docs, reports };
};

/** the printed values of one Done row in the form F3PFPF67 (the same values the Excel / PDF form gets) */
export const delayRowView = (row) => {
  const v = lineOf(toReportRow(row));
  const flag = (x) => (x === true || x === 'true' ? 'true' : x === false || x === 'false' ? 'false' : x ?? '');
  return { ...v, Q: flag(v.Q), R: flag(v.R), S: flag(v.S) };
};

export const delayText = (r) => (r.docs.length ? `${r.docs.length} เอกสาร` : '—');
export const pkgText = (r) => (r.report_ids.length ? `${r.report_ids.length} เอกสาร` : '—');
export const woText = (r) => (r.wos?.length ? r.wos.map((w) => w.wo_no).join(', ') : '—');

// key, label, value(row) = the text that is shown and exported, align, num = number in Excel, link = opens the Delay / packaging documents of the row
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
  { key: 'wo', label: 'WO ส่วนผสม / เคมี', value: woText, link: 'wo', wrap: true },
];

// the Delay table on the screen = the columns of the form F3PFPF67 (the Excel / PDF form itself is printed as the form, not by these settings)
export const DELAY_COLUMNS = [
  { key: 'tb', label: 'ที่ค้นเจอ', value: (d) => d.tb || '' },
  { key: 'A', label: 'โค๊ด', value: (d) => dash(d.A) },
  { key: 'B', label: 'วัตถุดิบ', value: (d) => dash(d.B), wrap: true },
  { key: 'batch', label: 'Batch', value: (d) => dash(d.batch), mono: true },
  { key: 'M', label: 'น้ำหนัก (กก.)', value: (d) => dash(d.M), align: 'right' },
  { key: 'N', label: 'ชุดที่', value: (d) => dash(d.N) },
  { key: 'O', label: 'วันที่เตรียม', value: (d) => dash(d.O) },
  { key: 'P', label: 'Hist. / ความหนืด / อุณหภูมิ', value: (d) => dash(d.P) },
  { key: 'Q', label: 'สี', value: (d) => dash(d.Q) },
  { key: 'R', label: 'กลิ่น', value: (d) => dash(d.R) },
  { key: 'S', label: 'เนื้อ', value: (d) => dash(d.S) },
  { key: 'T', label: 'เตรียมเสร็จ (A)', value: (d) => dash(d.T) },
  { key: 'U', label: 'เข้าห้องเย็น 1 (B)', value: (d) => dash(d.U) },
  { key: 'V', label: 'ออกห้องเย็น 1 (C)', value: (d) => dash(d.V) },
  { key: 'W', label: 'เข้าห้องเย็น 2 (D)', value: (d) => dash(d.W) },
  { key: 'X', label: 'ออกห้องเย็น 2 (E)', value: (d) => dash(d.X) },
  { key: 'Y', label: 'บรรจุเสร็จ (F)', value: (d) => dash(d.Y) },
  { key: 'Z', label: 'ดีเลย์ 1', value: (d) => dash(d.Z) },
  { key: 'AA', label: 'ดีเลย์ 2', value: (d) => dash(d.AA) },
  { key: 'AB', label: 'ดีเลย์ 3', value: (d) => dash(d.AB) },
  { key: 'AC', label: 'ดีเลย์ 4', value: (d) => dash(d.AC) },
  { key: 'AD', label: 'หมายเหตุ', value: (d) => dash(d.AD), wrap: true },
];

export const PKG_COLUMNS = [
  { key: 'report_id', label: 'เลขที่เอกสาร', value: (p) => p.report_id },
  { key: 'report_date', label: 'วันที่', value: (p) => (p.report_date ? fmtDay(p.report_date) : '—') },
  { key: 'shift', label: 'กะ', value: (p) => dash(p.shift) },
  { key: 'plant', label: 'โรงผลิต', value: (p) => dash(p.plant) },
  { key: 'package_type', label: 'บรรจุภัณฑ์', value: (p) => dash(p.package_type) },
  { key: 'line_name', label: 'Line', value: (p) => dash(p.line_name) },
  { key: 'machine_name', label: 'เครื่อง', value: (p) => dash(p.machine_name) },
  { key: 'reported_by', label: 'รายงานโดย', value: (p) => dash(p.reported_by) },
  { key: 'qc_supervisor', label: 'QC Supervisor', value: (p) => dash(p.qc_supervisor) },
  { key: 'lines', label: 'จำนวนรายการ', value: (p) => p.details.length, align: 'right', num: true },
  { key: 'docs', label: 'เอกสาร Delay', value: (p) => p.doc_nos.join(', ') || '—', wrap: true },
  { key: 'tbs', label: 'เกี่ยวข้องกับ', value: (p) => p.tbs.join(', ') || '—', wrap: true },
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

export const fileStamp = () => { const d = new Date(); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
