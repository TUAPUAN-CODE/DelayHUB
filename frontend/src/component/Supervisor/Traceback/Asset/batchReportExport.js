// Export ของแท็บ "รายงาน Batch": Excel (แยก Sheet หน้าหลัก / Delay / บรรจุภัณฑ์ — คลิกเซลล์ในหน้าหลักแล้วไปที่ Sheet นั้น) และ PDF (ลิงก์ไปหน้าที่เกี่ยวข้อง)
//   parts = ส่วนที่ส่งออก { main, delay, pkg } — ส่งออกทั้งชุด (Full Export) = ทั้ง 3 ส่วน · ชื่อคอลัมน์ / คอลัมน์ที่ซ่อน ตามการตั้งค่าของผู้ใช้
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import logoUrl from '../../../../assets/brand/itail-logo.png';
import { addThaiFonts, drawLogo, stampFooter } from './tracebackExport';
import { loadImageDataUrl, fmtDay } from './tracebackCore';
import { visibleColumns, PKG_DETAIL_COLUMNS, fileStamp } from './batchReport';

const SHEET = { main: 'หน้าหลัก', delay: 'Delay', pkg: 'บรรจุภัณฑ์' };
const TITLE = { main: 'รายงานสอบกลับตาม Batch', delay: 'รายงาน Delay (F3PFPF67)', pkg: 'รายงานการใช้บรรจุภัณฑ์ที่เกี่ยวข้อง' };
const HEAD_ROW = 4; // Excel: row 1 title, row 2 conditions, row 4 the header, data from row 5
const cellText = (c, r) => { const v = c.value(r); return v === null || v === undefined ? '' : v; };
const xlsVal = (c, r) => { const v = cellText(c, r); if (c.num && v !== '' && v !== '—' && !Number.isNaN(Number(v))) return Number(v); return v; };
const ref = (sheet, row) => `#'${sheet}'!A${row}`;

/* ═══ Excel ═══════════════════════════════════════════════════════════ */
const makeSheet = (title, cond, header, body) => {
  const ws = XLSX.utils.aoa_to_sheet([[title], [cond], [], header, ...body]);
  ws['!cols'] = header.map((h, i) => {
    const w = Math.max(String(h).length, ...body.slice(0, 500).map((r) => String(r[i] ?? '').length));
    return { wch: Math.min(Math.max(w + 2, 8), 60) };
  });
  ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: HEAD_ROW - 1, c: 0 }, e: { r: HEAD_ROW - 1 + body.length, c: header.length - 1 } }) };
  return ws;
};
const link = (ws, r, c, target, tip) => {
  const addr = XLSX.utils.encode_cell({ r, c });
  if (ws[addr]) ws[addr].l = { Target: target, Tooltip: tip };
};

/** model = { rows, delay, reports, settings, cond } (rows = buildReport, delay = delayLines, reports = pkgReports) */
export const exportReportExcel = (model, parts = { main: true, delay: true, pkg: true }, name = 'รายงานBatch') => {
  const { rows, delay, reports, settings, cond } = model;
  const wb = XLSX.utils.book_new();
  const mainCols = visibleColumns('main', settings);
  const delayCols = visibleColumns('delay', settings);
  const pkgCols = visibleColumns('pkg', settings);

  // where each TB starts in the Delay / packaging sheet (Excel row numbers, 1-based)
  const delayRowOf = new Map();
  delay.forEach((d, i) => { if (!delayRowOf.has(d.tb)) delayRowOf.set(d.tb, HEAD_ROW + 1 + i); });
  const pkgBody = [];
  const pkgRowOf = new Map();  // TB -> first row of its first document
  const reportRowOf = new Map();
  reports.forEach((p) => {
    reportRowOf.set(p.report_id, HEAD_ROW + 1 + pkgBody.length);
    const head = pkgCols.map((c) => xlsVal(c, p));
    const lines = p.details.length ? p.details : [null];
    lines.forEach((x) => pkgBody.push([...head, ...PKG_DETAIL_COLUMNS.map((c) => (x ? xlsVal(c, x) : ''))]));
  });
  rows.forEach((r) => { const first = r.report_ids.map((id) => reportRowOf.get(id)).filter(Boolean).sort((a, b) => a - b)[0]; if (first) pkgRowOf.set(r.no, first); });
  const mainRowOf = new Map(rows.map((r, i) => [r.no, HEAD_ROW + 1 + i]));

  if (parts.main) {
    const ws = makeSheet(TITLE.main, cond, mainCols.map((c) => c.label), rows.map((r) => mainCols.map((c) => xlsVal(c, r))));
    rows.forEach((r, i) => mainCols.forEach((c, j) => {
      if (c.link === 'delay' && parts.delay && delayRowOf.has(r.no)) link(ws, HEAD_ROW + i, j, ref(SHEET.delay, delayRowOf.get(r.no)), `ไปที่ ${SHEET.delay} ของ ${r.no}`);
      if (c.link === 'pkg' && parts.pkg && pkgRowOf.has(r.no)) link(ws, HEAD_ROW + i, j, ref(SHEET.pkg, pkgRowOf.get(r.no)), `ไปที่ ${SHEET.pkg} ของ ${r.no}`);
    }));
    XLSX.utils.book_append_sheet(wb, ws, SHEET.main);
  }
  if (parts.delay) {
    const ws = makeSheet(TITLE.delay, cond, delayCols.map((c) => c.label), delay.map((d) => delayCols.map((c) => xlsVal(c, d))));
    const tbCol = delayCols.findIndex((c) => c.key === 'tb');
    if (parts.main && tbCol >= 0) delay.forEach((d, i) => link(ws, HEAD_ROW + i, tbCol, ref(SHEET.main, mainRowOf.get(d.tb)), `กลับ ${SHEET.main}`));
    XLSX.utils.book_append_sheet(wb, ws, SHEET.delay);
  }
  if (parts.pkg) {
    const ws = makeSheet(TITLE.pkg, cond, [...pkgCols.map((c) => c.label), ...PKG_DETAIL_COLUMNS.map((c) => c.label)], pkgBody);
    const tbCol = pkgCols.findIndex((c) => c.key === 'tbs');
    if (parts.main && tbCol >= 0) {
      let at = 0;
      reports.forEach((p) => {
        const n = p.details.length || 1;
        for (let k = 0; k < n; k++) link(ws, HEAD_ROW + at + k, tbCol, ref(SHEET.main, mainRowOf.get(p.tbs[0])), `กลับ ${SHEET.main}`);
        at += n;
      });
    }
    XLSX.utils.book_append_sheet(wb, ws, SHEET.pkg);
  }
  XLSX.writeFile(wb, `${name}_${fileStamp()}.xlsx`);
};

/** one packaging document (header + all its lines) */
export const exportPkgDocExcel = (p) => {
  const info = pkgInfo(p);
  const ws = XLSX.utils.aoa_to_sheet([
    [`เอกสารการใช้บรรจุภัณฑ์ เลขที่ ${p.report_id}`], [],
    ...info.map(([k, v]) => [k, v]), [],
    PKG_DETAIL_COLUMNS.map((c) => c.label),
    ...p.details.map((x) => PKG_DETAIL_COLUMNS.map((c) => xlsVal(c, x))),
  ]);
  ws['!cols'] = PKG_DETAIL_COLUMNS.map(() => ({ wch: 18 }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, `เอกสาร ${p.report_id}`.slice(0, 31));
  XLSX.writeFile(wb, `บรรจุภัณฑ์_${p.report_id}_${fileStamp()}.xlsx`);
};

const pkgInfo = (p) => [
  ['เลขที่เอกสาร', p.report_id], ['วันที่รายงาน', p.report_date ? fmtDay(p.report_date) : '—'], ['กะ', p.shift || '—'],
  ['Line', p.line_name || '—'], ['เครื่อง', p.machine_name || '—'], ['ประเภทบรรจุภัณฑ์', p.package_type || '—'], ['Plant', p.plant || '—'],
  ['ผู้รายงาน', p.reported_by || '—'], ['QC / หัวหน้า', p.qc_supervisor || '—'], ['สถานะ', p.status || '—'],
  ['เกี่ยวข้องกับ', (p.tbs || []).join(', ') || '—'],
];

/* ═══ PDF ═════════════════════════════════════════════════════════════ */
const BLUE = [21, 82, 240];
const LINK = [15, 63, 196];
const fontFor = (n) => (n <= 10 ? 8 : n <= 16 ? 7 : 6);

const newDoc = async () => {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  addThaiFonts(doc);
  const logo = await loadImageDataUrl(logoUrl);
  return { doc, logo };
};
const pageHeader = (doc, logo, title, sub) => {
  const W = doc.internal.pageSize.getWidth();
  drawLogo(doc, logo, 8, 4, 11);
  doc.setFont('Sarabun', 'bold'); doc.setFontSize(13); doc.setTextColor(8, 62, 107);
  doc.text(title, W / 2, 9.5, { align: 'center' });
  doc.setFont('Sarabun', 'normal'); doc.setFontSize(8.5); doc.setTextColor(39, 72, 102);
  if (sub) doc.text(doc.splitTextToSize(sub, W - 70)[0], W / 2, 14.5, { align: 'center' });
  doc.setDrawColor(242, 107, 29); doc.setLineWidth(0.5); doc.line(8, 17, W - 8, 17);
  doc.setTextColor(0, 0, 0);
};
const table = (doc, logo, title, sub, cols, body, extra = {}) => autoTable(doc, {
  head: [cols.map((c) => c.label)],
  body,
  startY: 20,
  styles: { font: 'Sarabun', fontSize: fontFor(cols.length), cellPadding: 1, lineColor: [203, 223, 239], lineWidth: 0.1, textColor: [15, 39, 64], overflow: 'linebreak' },
  headStyles: { font: 'Sarabun', fontStyle: 'bold', fillColor: BLUE, textColor: 255 },
  alternateRowStyles: { fillColor: [245, 249, 253] },
  columnStyles: Object.fromEntries(cols.map((c, i) => [i, { halign: c.align === 'right' ? 'right' : 'left' }])),
  margin: { left: 7, right: 7, top: 20, bottom: 9 },
  didDrawPage: () => pageHeader(doc, logo, title, sub),
  ...extra,
});

export const exportReportPdf = async (model, parts = { main: true, delay: true, pkg: true }, name = 'รายงานBatch') => {
  const { rows, delay, reports, settings, cond } = model;
  const { doc, logo } = await newDoc();
  const mainCols = visibleColumns('main', settings);
  const delayCols = visibleColumns('delay', settings);
  const pkgCols = visibleColumns('pkg', settings);
  const rects = [];                 // the link cells of the main table: { page, x, y, w, h, kind, tb }
  const delayPage = new Map();      // TB -> page of its first Delay line
  const reportPage = new Map();     // report_id -> page of the document
  let first = true;
  const nextSection = () => { if (!first) doc.addPage(); first = false; };

  if (parts.main) {
    nextSection();
    table(doc, logo, TITLE.main, cond, mainCols, rows.map((r) => mainCols.map((c) => String(cellText(c, r)))), {
      didParseCell: (d) => {
        const c = mainCols[d.column.index];
        const r = rows[d.row.index];
        if (d.section !== 'body' || !c?.link) return;
        if ((c.link === 'delay' && parts.delay && r.delay.length) || (c.link === 'pkg' && parts.pkg && r.report_ids.length)) { d.cell.styles.textColor = LINK; d.cell.styles.fontStyle = 'bold'; }
      },
      didDrawCell: (d) => {
        const c = mainCols[d.column.index];
        if (d.section === 'body' && c?.link) rects.push({ page: doc.internal.getCurrentPageInfo().pageNumber, x: d.cell.x, y: d.cell.y, w: d.cell.width, h: d.cell.height, kind: c.link, tb: rows[d.row.index].no });
      },
    });
  }
  if (parts.delay) {
    nextSection();
    table(doc, logo, TITLE.delay, cond, delayCols, delay.map((d) => delayCols.map((c) => String(cellText(c, d)))), {
      didParseCell: (d) => { if (d.section === 'body' && delay[d.row.index]?.over_any) d.cell.styles.fillColor = [253, 235, 233]; },
      didDrawCell: (d) => { if (d.section === 'body' && d.column.index === 0) { const tb = delay[d.row.index].tb; if (!delayPage.has(tb)) delayPage.set(tb, doc.internal.getCurrentPageInfo().pageNumber); } },
    });
  }
  if (parts.pkg) {
    nextSection();
    table(doc, logo, TITLE.pkg, cond, pkgCols, reports.map((p) => pkgCols.map((c) => String(cellText(c, p)))));
    reports.forEach((p) => {
      doc.addPage();
      reportPage.set(p.report_id, doc.internal.getCurrentPageInfo().pageNumber);
      drawPkgDoc(doc, logo, p);
    });
  }

  // links: a cell of the main table opens the page of its Delay lines / its first packaging document
  rects.forEach((r) => {
    const row = rows.find((x) => x.no === r.tb);
    const target = r.kind === 'delay' ? (parts.delay ? delayPage.get(r.tb) : null)
      : (parts.pkg ? row.report_ids.map((id) => reportPage.get(id)).filter(Boolean).sort((a, b) => a - b)[0] : null);
    if (!target) return;
    doc.setPage(r.page);
    doc.link(r.x, r.y, r.w, r.h, { pageNumber: target });
  });
  stampFooter(doc);
  doc.save(`${name}_${fileStamp()}.pdf`);
};

const drawPkgDoc = (doc, logo, p) => {
  const title = `เอกสารการใช้บรรจุภัณฑ์ เลขที่ ${p.report_id}`;
  const sub = `Line ${p.line_name || '—'} · ${p.report_date ? fmtDay(p.report_date) : '—'} · กะ ${p.shift || '—'}`;
  pageHeader(doc, logo, title, sub);
  const info = pkgInfo(p);
  const half = Math.ceil(info.length / 2);
  autoTable(doc, {
    body: info.slice(0, half).map(([k, v], i) => [k, String(v), info[half + i]?.[0] || '', String(info[half + i]?.[1] ?? '')]),
    startY: 20,
    theme: 'plain',
    styles: { font: 'Sarabun', fontSize: 8.5, cellPadding: 0.8 },
    columnStyles: { 0: { fontStyle: 'bold', cellWidth: 32 }, 2: { fontStyle: 'bold', cellWidth: 32 } },
    margin: { left: 7, right: 7 },
  });
  table(doc, logo, title, sub, PKG_DETAIL_COLUMNS, p.details.map((x) => PKG_DETAIL_COLUMNS.map((c) => String(cellText(c, x)))), { startY: doc.lastAutoTable.finalY + 3 });
};

export const exportPkgDocPdf = async (p) => {
  const { doc, logo } = await newDoc();
  drawPkgDoc(doc, logo, p);
  stampFooter(doc);
  doc.save(`บรรจุภัณฑ์_${p.report_id}_${fileStamp()}.pdf`);
};
