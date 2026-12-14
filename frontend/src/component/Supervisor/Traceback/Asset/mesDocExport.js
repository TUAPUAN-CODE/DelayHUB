// Export เอกสาร QC ของ MES (โมเดลจาก mesDocs.js): Excel 1 ไฟล์ หลาย Sheet (1 เอกสาร × 1 ล็อต = 1 Sheet) · PDF 1 เอกสาร = 1 หน้าขึ้นไป
// Excel เขียน XML เองด้วย fflate (มีเส้นตาราง / สีหัวตาราง / ผ่าน-ไม่ผ่าน / ตั้งหน้ากระดาษพอดีความกว้าง) — SheetJS รุ่นฟรีเขียนสไตล์ไม่ได้
import { zipSync, strToU8 } from 'fflate';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { thSarabunBase64 } from '../../../../fonts/thSarabunBase64';
import { thSarabunBoldBase64 } from '../../../../fonts/thSarabunBoldBase64';

// eslint-disable-next-line no-control-regex
const esc = (v) => String(v ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const colName = (i) => { let n = i + 1; let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
const ref = (r, c) => `${colName(c)}${r + 1}`;

/* ═══ styles.xml ═══════════════════════════════════════════════════════════ */
// cellXfs index: 0 ปกติ · 1 หัวเรื่อง · 2 รอง · 3 ป้าย · 4 ค่า · 5 หัวตาราง · 6 เซลล์ · 7 ผ่าน · 8 ไม่ผ่าน · 9 หมายเหตุ · 10 เซลล์กลาง · 11 เซลล์ขวา · 12 แถวส้ม
const S = { title: 1, sub: 2, label: 3, value: 4, th: 5, td: 6, pass: 7, fail: 8, note: 9, tdC: 10, tdR: 11, warn: 12 };
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="7">
<font><sz val="10"/><name val="Tahoma"/><family val="2"/></font>
<font><b/><sz val="14"/><color rgb="FF0F3FC4"/><name val="Tahoma"/><family val="2"/></font>
<font><sz val="9"/><color rgb="FF555555"/><name val="Tahoma"/><family val="2"/></font>
<font><b/><sz val="10"/><color rgb="FF0F2740"/><name val="Tahoma"/><family val="2"/></font>
<font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Tahoma"/><family val="2"/></font>
<font><b/><sz val="10"/><color rgb="FF0A6B3D"/><name val="Tahoma"/><family val="2"/></font>
<font><b/><sz val="10"/><color rgb="FFA81E14"/><name val="Tahoma"/><family val="2"/></font>
</fonts>
<fills count="6">
<fill><patternFill patternType="none"/></fill>
<fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFEAF1FF"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FF1552F0"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFFDEBE9"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFFFF1E8"/><bgColor indexed="64"/></patternFill></fill>
</fills>
<borders count="2">
<border><left/><right/><top/><bottom/><diagonal/></border>
<border><left style="thin"><color rgb="FF9DB3D9"/></left><right style="thin"><color rgb="FF9DB3D9"/></right><top style="thin"><color rgb="FF9DB3D9"/></top><bottom style="thin"><color rgb="FF9DB3D9"/></bottom><diagonal/></border>
</borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="13">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="3" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="49" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="0" fontId="4" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf numFmtId="49" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="49" fontId="5" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="top" wrapText="1"/></xf>
<xf numFmtId="49" fontId="6" fillId="4" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="top" wrapText="1"/></xf>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf>
<xf numFmtId="49" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="top" wrapText="1"/></xf>
<xf numFmtId="49" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="top" wrapText="1"/></xf>
<xf numFmtId="49" fontId="0" fillId="5" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

/* ═══ 1 Sheet จาก 1 โมเดล ═════════════════════════════════════════════════ */
function sheetXml(model) {
  const cols = model.table.columns;
  const nCols = Math.max(cols.length, 4);
  const rows = new Map();     // r -> [{c, v, s}]
  const merges = [];
  const heights = new Map();
  const put = (r, c, v, s) => { if (!rows.has(r)) rows.set(r, []); rows.get(r).push({ c, v, s }); };
  const span = (r, c1, c2) => { if (c2 > c1) merges.push(`${ref(r, c1)}:${ref(r, c2)}`); };
  let r = 0;

  put(r, 0, model.title, S.title); span(r, 0, nCols - 1); heights.set(r, 22); r++;
  put(r, 0, model.subtitle, S.sub); span(r, 0, nCols - 1); r += 2;

  // หัวเอกสาร / ท้ายเอกสาร: 2 คู่ต่อแถว — ป้าย | ค่า (คอลัมน์แรกแคบ เช่น "#" → ป้ายรวมคอลัมน์ 1-2)
  const half = Math.floor(nCols / 2);
  const firstNarrow = (cols[0]?.width || 14) < 12;
  const pairBlock = (pairs) => {
    for (let i = 0; i < pairs.length; i += 2) {
      [pairs[i], pairs[i + 1]].forEach((p, j) => {
        const c0 = j === 0 ? 0 : half;
        const cEnd = j === 0 ? half - 1 : nCols - 1;
        const labelEnd = j === 0 && firstNarrow ? Math.min(c0 + 1, cEnd - 1) : c0;
        if (!p) { for (let c = c0; c <= cEnd; c++) put(r, c, '', S.value); return; }
        put(r, c0, p[0], S.label);
        for (let c = c0 + 1; c <= labelEnd; c++) put(r, c, '', S.label);
        span(r, c0, labelEnd);
        put(r, labelEnd + 1, p[1], S.value);
        for (let c = labelEnd + 2; c <= cEnd; c++) put(r, c, '', S.value);
        span(r, labelEnd + 1, cEnd);
      });
      r++;
    }
  };
  if (model.headerPairs.length) { pairBlock(model.headerPairs); r++; }

  // ตาราง
  cols.forEach((c, i) => put(r, i, c.label, S.th));
  heights.set(r, 20);
  r++;
  for (const row of model.table.rows) {
    cols.forEach((c, i) => {
      let s = c.align === 'center' ? S.tdC : c.align === 'right' ? S.tdR : S.td;
      if (row._tone === 'orange') s = S.warn;
      if (c.key === 'eval' || c.key === 'Eval') s = row._tone === 'bad' ? S.fail : row._tone === 'ok' ? S.pass : S.tdC;
      put(r, i, row[c.key] ?? '', s);
    });
    r++;
  }
  if (!model.table.rows.length) { put(r, 0, 'ไม่มีข้อมูล', S.td); span(r, 0, cols.length - 1); r++; }

  // ท้ายเอกสาร
  if (model.footerPairs.length) { r++; pairBlock(model.footerPairs); }
  r++;
  put(r, 0, model.note, S.note); span(r, 0, nCols - 1); heights.set(r, 30);

  const colsXml = cols.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width || 14}" customWidth="1"/>`).join('');
  const body = [...rows.keys()].sort((a, b) => a - b).map((ri) => {
    const cells = rows.get(ri).sort((a, b) => a.c - b.c)
      .map(({ c, v, s }) => `<c r="${ref(ri, c)}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`).join('');
    const h = heights.get(ri);
    return `<row r="${ri + 1}"${h ? ` ht="${h}" customHeight="1"` : ''}>${cells}</row>`;
  }).join('');
  const land = model.orientation === 'landscape';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
<sheetViews><sheetView workbookViewId="0" showGridLines="0"/></sheetViews>
<sheetFormatPr defaultRowHeight="15"/>
<cols>${colsXml}</cols>
<sheetData>${body}</sheetData>
${merges.length ? `<mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : ''}
<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>
<pageSetup paperSize="9" orientation="${land ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="0"/>
</worksheet>`;
}

/** ชื่อ Sheet: ไม่เกิน 31 ตัว, ไม่มี : \ / ? * [ ], ไม่ซ้ำ */
const sheetNames = (models) => {
  const used = new Set();
  return models.map((m) => {
    const base = String(m.sheetName || 'Sheet').replace(/[:\\/?*[\]]/g, ' ').trim().slice(0, 31) || 'Sheet';
    let name = base; let k = 2;
    while (used.has(name.toLowerCase())) { const suf = ` (${k++})`; name = base.slice(0, 31 - suf.length) + suf; }
    used.add(name.toLowerCase());
    return name;
  });
};

/** โมเดลหลายตัว → Blob .xlsx */
export function modelsToXlsx(models) {
  const names = sheetNames(models);
  const files = {
    '[Content_Types].xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
${models.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('\n')}
</Types>`),
    '_rels/.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    'xl/workbook.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets>${names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>
</workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${models.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('\n')}
<Relationship Id="rId${models.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`),
    'xl/styles.xml': strToU8(STYLES),
  };
  models.forEach((m, i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(sheetXml(m)); });
  return new Blob([zipSync(files, { level: 6 })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

/* ═══ PDF ═════════════════════════════════════════════════════════════════ */
const BLUE = [21, 82, 240];
const TONE_FILL = { bad: [253, 235, 233], ok: [255, 255, 255], orange: [255, 241, 232] };

function setupFont(doc) {
  try {
    doc.addFileToVFS('Sarabun.ttf', thSarabunBase64);
    doc.addFont('Sarabun.ttf', 'Sarabun', 'normal');
    doc.addFileToVFS('Sarabun-Bold.ttf', thSarabunBoldBase64);
    doc.addFont('Sarabun-Bold.ttf', 'Sarabun', 'bold');
    doc.setFont('Sarabun', 'normal');
    return 'Sarabun';
  } catch (e) {
    console.error('[mesDocExport] font error:', e);
    return 'helvetica';
  }
}

const pairRows = (pairs) => {
  const out = [];
  for (let i = 0; i < pairs.length; i += 2) {
    const a = pairs[i]; const b = pairs[i + 1];
    out.push([a[0], String(a[1] ?? ''), b ? b[0] : '', b ? String(b[1] ?? '') : '']);
  }
  return out;
};

/** วาด 1 โมเดลต่อท้ายเอกสาร PDF ที่มีอยู่ (first=false → เริ่มหน้าใหม่) — ใช้ใน Full Export ของหน้ารายงาน Batch */
export function drawModel(doc, model, font, first) {
  const land = model.orientation === 'landscape';
  const fmt = land ? 'a3' : 'a4'; // ตารางกว้าง (รายหัวข้อ / UD) ใช้ A3 แนวนอน คอลัมน์ไม่เบียด
  if (!first) doc.addPage(fmt, land ? 'landscape' : 'portrait');
  const W = doc.internal.pageSize.getWidth();
  const M = 10;
  doc.setFont(font, 'bold'); doc.setFontSize(15); doc.setTextColor(15, 63, 196);
  doc.text(model.title, M, 13);
  doc.setFont(font, 'normal'); doc.setFontSize(10); doc.setTextColor(85, 85, 85);
  doc.text(doc.splitTextToSize(model.subtitle, W - 2 * M), M, 19);
  let y = 24;
  const base = { font, fontSize: 9.5, cellPadding: 1.4, lineColor: [157, 179, 217], lineWidth: 0.15, textColor: [15, 39, 64], valign: 'top' };

  if (model.headerPairs.length) {
    autoTable(doc, {
      startY: y, margin: { left: M, right: M }, theme: 'grid', styles: base, body: pairRows(model.headerPairs),
      columnStyles: { 0: { fontStyle: 'bold', fillColor: [234, 241, 255], cellWidth: 34 }, 2: { fontStyle: 'bold', fillColor: [234, 241, 255], cellWidth: 34 } },
    });
    y = doc.lastAutoTable.finalY + 4;
  }

  const cols = model.table.columns;
  const totalW = cols.reduce((a, c) => a + (c.width || 14), 0);
  autoTable(doc, {
    startY: y, margin: { left: M, right: M }, theme: 'grid',
    styles: { ...base, fontSize: land ? 8.5 : 9.5, overflow: 'linebreak' },
    headStyles: { fillColor: BLUE, textColor: 255, fontStyle: 'bold', halign: 'center', valign: 'middle' },
    head: [cols.map((c) => c.label)],
    body: model.table.rows.length ? model.table.rows.map((r) => cols.map((c) => String(r[c.key] ?? ''))) : [[{ content: 'ไม่มีข้อมูล', colSpan: cols.length }]],
    columnStyles: Object.fromEntries(cols.map((c, i) => [i, { cellWidth: ((c.width || 14) / totalW) * (W - 2 * M), halign: c.align || 'left' }])),
    didParseCell: (data) => {
      if (data.section !== 'body') return;
      const row = model.table.rows[data.row.index];
      if (!row) return;
      const key = cols[data.column.index]?.key;
      if (key === 'eval' || key === 'Eval') {
        if (row._tone === 'bad') { data.cell.styles.textColor = [168, 30, 20]; data.cell.styles.fontStyle = 'bold'; data.cell.styles.fillColor = TONE_FILL.bad; }
        if (row._tone === 'ok') { data.cell.styles.textColor = [10, 107, 61]; data.cell.styles.fontStyle = 'bold'; }
      } else if (row._tone === 'orange') data.cell.styles.fillColor = TONE_FILL.orange;
      else if (row._tone === 'bad' && model.kind !== 'form') data.cell.styles.fillColor = TONE_FILL.bad;
    },
  });
  y = doc.lastAutoTable.finalY + 4;

  if (model.footerPairs.length) {
    autoTable(doc, {
      startY: y, margin: { left: M, right: M }, theme: 'grid', styles: base, body: pairRows(model.footerPairs),
      columnStyles: { 0: { fontStyle: 'bold', fillColor: [234, 241, 255], cellWidth: 40 }, 2: { fontStyle: 'bold', fillColor: [234, 241, 255], cellWidth: 40 } },
    });
    y = doc.lastAutoTable.finalY + 4;
  }
  const H = doc.internal.pageSize.getHeight();
  if (y > H - 14) { doc.addPage(fmt, land ? 'landscape' : 'portrait'); y = 14; }
  doc.setFont(font, 'normal'); doc.setFontSize(8); doc.setTextColor(110, 110, 110);
  doc.text(doc.splitTextToSize(model.note, W - 2 * M), M, y);
}

/** โมเดลหลายตัว → Blob .pdf (เอกสารละหน้า: ฟอร์ม A4 แนวตั้ง · ตารางกว้าง A3 แนวนอน) */
export function modelsToPdf(models) {
  const first = models[0];
  const land = first?.orientation === 'landscape';
  const doc = new jsPDF({ unit: 'mm', format: land ? 'a3' : 'a4', orientation: land ? 'landscape' : 'portrait' });
  const font = setupFont(doc);
  models.forEach((m, i) => drawModel(doc, m, font, i === 0));
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    const W = doc.internal.pageSize.getWidth();
    const H = doc.internal.pageSize.getHeight();
    doc.setFont(font, 'normal'); doc.setFontSize(8); doc.setTextColor(130, 130, 130);
    doc.text(`หน้า ${p}/${pages} · พิมพ์จาก PFCM ${new Date().toLocaleString('th-TH')}`, W - 10, H - 6, { align: 'right' });
  }
  return doc.output('blob');
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** ชื่อไฟล์ปลอดภัย */
export const safeFileName = (s) => String(s || 'MES').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
