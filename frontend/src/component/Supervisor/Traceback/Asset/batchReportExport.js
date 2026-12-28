// Export ของแท็บ "รายงาน Batch": Excel (หน้าหลัก + เอกสาร Delay F3PFPF67 + เอกสารบรรจุภัณฑ์ F3QCSM21 แยก Sheet — ดู batchReportXlsx.js) และ PDF (ลิงก์ไปหน้าที่เกี่ยวข้อง)
//   parts = ส่วนที่ส่งออก { main, delay, pkg } — ส่งออกทั้งชุด (Full Export) = ทั้ง 3 ส่วน · ชื่อคอลัมน์ / คอลัมน์ที่ซ่อนของ "ตารางหลัก" ตามการตั้งค่าของผู้ใช้
//   เอกสาร Delay / บรรจุภัณฑ์ พิมพ์เป็นฟอร์มจริง (F3PFPF67 / F3QCSM21) — ไม่ใช้การตั้งค่าคอลัมน์
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import logoUrl from '../../../../assets/brand/itail-logo.png';
import { addThaiFonts, drawLogo } from './tracebackExport';
import { loadImageDataUrl } from './tracebackCore';
import { visibleColumns, toReportRow, fileStamp } from './batchReport';
import { buildReportXlsx, downloadXlsx } from './batchReportXlsx';
import { drawModel } from './mesDocExport';
import { buildDelayReportPdf } from '../../../Pack/ReportRawmatNotEditTIME/Asset/delayReportPdf';

const TITLE = 'รายงานสอบกลับตาม Batch';
const ALL = { main: true, delay: true, pkg: true, mes: true };
const BLUE = [21, 82, 240];
const thaiDate = (ymd) => { const [y, m, d] = String(ymd || '').split('-'); return y ? `${d}/${m}/${Number(y) + 543}` : ''; };

/* ═══ Excel ═══════════════════════════════════════════════════════════ */
/** model = { rows, docs, reports, settings, cond, mes, notes, mesNotes } (rows / docs / reports = buildReport · notes / mesNotes = what the report lacks) */
export const exportReportExcel = async (model, parts = ALL, name = 'รายงานBatch') => {
  const bytes = await buildReportXlsx(model, parts);
  downloadXlsx(bytes, `${name}_${fileStamp()}.xlsx`);
};

/* ═══ PDF ═════════════════════════════════════════════════════════════ */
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
const pageNo = (doc) => doc.internal.getCurrentPageInfo().pageNumber;
/** what the report lacks (batchReportCore.js), under the header of the page → the y where the table can start */
const drawNotes = (doc, notes, y) => {
  if (!notes.length) return y;
  doc.setFont('Sarabun', 'bold'); doc.setFontSize(8.5); doc.setTextColor(180, 83, 9);
  const lines = notes.flatMap((t) => doc.splitTextToSize(t, doc.internal.pageSize.getWidth() - 14));
  doc.text(lines, 7, y + 2);
  doc.setFont('Sarabun', 'normal'); doc.setTextColor(0, 0, 0);
  return y + 1 + lines.length * 8.5 * doc.getLineHeightFactor() * 0.3528;
};

export const exportReportPdf = async (model, parts = ALL, name = 'รายงานBatch') => {
  const { rows, docs, reports, settings, cond, notes = [], mesNotes = [] } = model;
  const logo = await loadImageDataUrl(logoUrl);
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  addThaiFonts(doc);
  const mainCols = visibleColumns('main', settings);
  const rects = [];                     // link cells of the main table: { page, x, y, w, h, kind, row }
  const docPage = new Map();            // doc key -> its first page
  const reportPage = new Map();         // report_id -> its page
  let used = false;                     // the first page of a new jsPDF is already there
  const nextPage = () => { if (used) doc.addPage(); used = true; };

  if (parts.main) {
    nextPage();
    autoTable(doc, {
      head: [mainCols.map((c) => c.label)],
      body: rows.map((r) => mainCols.map((c) => String(c.value(r)))),
      startY: drawNotes(doc, [...notes, ...(parts.mes ? mesNotes : [])], 20),
      styles: { font: 'Sarabun', fontSize: mainCols.length <= 10 ? 8 : mainCols.length <= 16 ? 7 : 6, cellPadding: 1, lineColor: [203, 223, 239], lineWidth: 0.1, textColor: [15, 39, 64], overflow: 'linebreak' },
      headStyles: { font: 'Sarabun', fontStyle: 'bold', fillColor: BLUE, textColor: 255 },
      alternateRowStyles: { fillColor: [245, 249, 253] },
      columnStyles: Object.fromEntries(mainCols.map((c, i) => [i, { halign: c.align === 'right' ? 'right' : 'left' }])),
      margin: { left: 7, right: 7, top: 20, bottom: 9 },
      didDrawPage: () => pageHeader(doc, logo, TITLE, cond),
      didParseCell: (d) => {
        const c = mainCols[d.column.index];
        const r = rows[d.row.index];
        if (d.section !== 'body' || !c?.link) return;
        if ((c.link === 'delay' && parts.delay && r.docs.length) || (c.link === 'pkg' && parts.pkg && r.report_ids.length)) d.cell.styles.fontStyle = 'bold';
      },
      didDrawCell: (d) => {
        const c = mainCols[d.column.index];
        if (d.section === 'body' && (c?.link === 'delay' || c?.link === 'pkg')) rects.push({ page: pageNo(doc), x: d.cell.x, y: d.cell.y, w: d.cell.width, h: d.cell.height, kind: c.link, row: rows[d.row.index] });
      },
    });
  }
  if (parts.delay && docs.length) {
    const blankFirst = !used;           // buildDelayReportPdf always starts on a new page: the untouched first page is removed afterwards
    docs.forEach((d) => {
      docPage.set(d.key, doc.getNumberOfPages() + 1);
      buildDelayReportPdf(d.rows.map(toReportRow), {}, {
        exportDate: thaiDate(d.work_day), exportShift: d.shift, exportLine: d.line, exportPlant: d.plant || '', appendTo: doc,
      });
    });
    used = true;
    if (blankFirst) { doc.deletePage(1); docPage.forEach((v, k) => docPage.set(k, v - 1)); }
  }
  if (parts.products && model.products?.length) {          // FORWARD: the products made while the packaging was in use
    nextPage();
    const cols = ['Product Code', 'Batch', 'Mat', 'วัตถุดิบ', 'Batch ตั้งต้น', 'WO ส่วนผสม / เคมี', 'Production date', 'Line', 'Used time (Begin - End)', 'ใช้ (Material / Batch)', 'เอกสารบรรจุภัณฑ์'];
    autoTable(doc, {
      head: [cols],
      body: model.products.map((x) => [x.product_code, x.batch, x.mat || '', x.mat_name || '', x.batch_before || '', x.woText || '', x.prod_date, x.line, x.used, x.matched, String(x.report_id)]),
      startY: 20,
      styles: { font: 'Sarabun', fontSize: 8, cellPadding: 1, lineColor: [203, 223, 239], lineWidth: 0.1, textColor: [15, 39, 64], overflow: 'linebreak' },
      headStyles: { font: 'Sarabun', fontStyle: 'bold', fillColor: BLUE, textColor: 255 },
      alternateRowStyles: { fillColor: [245, 249, 253] },
      margin: { left: 7, right: 7, top: 20, bottom: 9 },
      didDrawPage: () => pageHeader(doc, logo, 'ผลิตภัณฑ์ที่ใช้บรรจุภัณฑ์ (FORWARD traceability)', cond),
    });
  }
  if (parts.pkg && reports.length) {
    const { drawReportPdf } = await import('../../../Pack/UsePKG/Asset/Table');
    reports.forEach((p) => {
      nextPage();
      reportPage.set(p.report_id, pageNo(doc));
      drawReportPdf(doc, p, p.details);
    });
  }

  if (parts.mes && !parts.main && mesNotes.length) {
    nextPage();
    pageHeader(doc, logo, 'เอกสารรับเข้าจากระบบ MES', cond);
    drawNotes(doc, mesNotes, 20);
  }
  if (parts.mes && model.mes?.length) {                  // QC documents of the MES: one document (lot) per page, forms A4 portrait / wide tables A3 landscape
    const blankFirst = !used;           // drawModel opens its own page (its own size): the untouched first page is removed afterwards
    model.mes.forEach((x) => drawModel(doc, x.m, 'Sarabun', false));
    used = true;
    if (blankFirst) doc.deletePage(1);
  }

  // links: a cell of the main table opens the first page of its Delay document / its first packaging document
  rects.forEach((r) => {
    const target = r.kind === 'delay'
      ? (parts.delay && r.row.docs.length ? docPage.get(r.row.docs[0].key) : null)
      : (parts.pkg ? r.row.report_ids.map((id) => reportPage.get(id)).filter(Boolean).sort((a, b) => a - b)[0] : null);
    if (!target) return;
    doc.setPage(r.page);
    doc.link(r.x, r.y, r.w, r.h, { pageNumber: target });
  });
  doc.save(`${name}_${fileStamp()}.pdf`);
};

/* ═══ one document ═════════════════════════════════════════════════════ */
export const exportDelayDocExcel = (model, d) => exportReportExcel({ ...model, docs: [d] }, { delay: true }, `Delay_${d.work_day}_${d.shift}_${d.line}`);
export const exportDelayDocPdf = (model, d) => exportReportPdf({ ...model, docs: [d] }, { delay: true }, `Delay_${d.work_day}_${d.shift}_${d.line}`);
export const exportPkgDocExcel = (model, p) => exportReportExcel({ ...model, reports: [p] }, { pkg: true }, `บรรจุภัณฑ์_${p.report_id}`);
export const exportPkgDocPdf = (model, p) => exportReportPdf({ ...model, reports: [p] }, { pkg: true }, `บรรจุภัณฑ์_${p.report_id}`);
