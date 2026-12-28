// Full Export Excel ของแท็บ "รายงาน Batch": 1 ไฟล์ แยก Sheet
//   · "หน้าหลัก"          ตารางหลัก (ชื่อ / คอลัมน์ตามการตั้งค่า) — ช่อง "รายงาน Delay" / "รายงานบรรจุภัณฑ์" คลิกแล้วไปที่ Sheet นั้น (แถวของวัตถุดิบนั้นเลย)
//   · "D1 11-12 NS Cup1"  เอกสาร Delay ฟอร์ม F3PFPF67 ของกะนั้นทั้งเอกสาร (เปิดไฟล์ต้นแบบแล้วเติมค่า เหมือนปุ่ม Export Excel หน้า Done) — เกิน 17 แถวขึ้นหน้าใหม่ "… p2"
//   · "PKG 77 Can D"       เอกสารใช้บรรจุภัณฑ์เต็มฉบับ ฟอร์ม F3QCSM21 (คอลัมน์ / แถวเหมือน PDF ของหน้า UsePKG) — 1 เอกสาร 1 Sheet
//   (ชีต "ตาราง Delay (2)" / "ตาราง Delay" ของไฟล์ต้นแบบ ไม่อยู่ในไฟล์ส่งออก — ตัดออกทุกครั้ง)
// ไฟล์ .xlsx สร้างด้วยการแก้ XML ของไฟล์ต้นแบบโดยตรง (เหมือน Pack/ReportRawmatNotEditTIME/Asset/delayReportExcel.js) — Sheet ฟอร์มจึงมีเส้น / โลโก้ / หน้ากระดาษครบ
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import templateUrl from '../../../../assets/templates/F3PFPF67.xlsx?url';
import { fillSheet, setCell, ROWS_PER_PAGE, FIRST_ROW, normalizeDataFonts } from '../../../Pack/ReportRawmatNotEditTIME/Asset/delayReportExcel';
import { toReportRow, visibleColumns } from './batchReport';

const MAIN_SHEET = 'หน้าหลัก';
const PRODUCT_SHEET = 'ผลิตภัณฑ์ที่ใช้';   // FORWARD: the products made while the packaging was in use (tab "รายงานการใช้บรรจุภัณฑ์")
const INDEX_SHEET = 'รายการเอกสาร';   // the list of the packaging documents (tab "รายงานการใช้บรรจุภัณฑ์"): the first sheet, every document sheet links back to it
const MES_SHEET = 'เอกสารรับเข้า';   // the index of the QC documents of the MES (tab "เอกสารรับเข้า")
const NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

// eslint-disable-next-line no-control-regex
const esc = (v) => String(v ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const colName = (i) => { let n = i + 1; let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
const thaiDate = (ymd) => { const [y, m, d] = String(ymd || '').split('-'); return y ? `${d}/${m}/${Number(y) + 543}` : ''; };
const shortDay = (ymd) => { const [, m, d] = String(ymd || '').split('-'); return `${d}-${m}`; };

/* ═══ styles ═════════════════════════════════════════════════════════════ */
/** adds the fonts / fills / borders / cell formats of the plain sheets (main + packaging) to the styles of the template: returns { xml, ids } */
const addPlainStyles = (stylesXml) => {
  let xml = stylesXml;
  const append = (tag, items) => {
    const m = xml.match(new RegExp(`<${tag} count="(\\d+)"([^>]*)>([\\s\\S]*?)</${tag}>`));
    const base = Number(m[1]);
    xml = xml.replace(m[0], `<${tag} count="${base + items.length}"${m[2]}>${m[3]}${items.join('')}</${tag}>`);
    return base;
  };
  const font = (extra, sz, color = '<color theme="1"/>') => `<font>${extra}<sz val="${sz}"/>${color}<name val="Tahoma"/><family val="2"/></font>`;
  const f0 = append('fonts', [
    font('', 10), font('<b/>', 10), font('<b/>', 10, '<color rgb="FFFFFFFF"/>'), font('<b/>', 16), font('<u/>', 10, '<color rgb="FF0563C1"/>'), font('', 9, '<color rgb="FF555555"/>'),
    font('<b/>', 10, '<color rgb="FFB45309"/>'),
  ]);
  const fl0 = append('fills', [
    '<fill><patternFill patternType="solid"><fgColor rgb="FF1552F0"/><bgColor indexed="64"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FFF0F7FF"/><bgColor indexed="64"/></patternFill></fill>',
  ]);
  const edge = (side) => `<${side} style="thin"><color rgb="FFB4B4B4"/></${side}>`;
  const b0 = append('borders', [
    `<border>${edge('left')}${edge('right')}${edge('top')}${edge('bottom')}<diagonal/></border>`,
    '<border><left/><right/><top style="thin"><color auto="1"/></top><bottom/><diagonal/></border>',
  ]);
  const xf = (font, fill, border, align) => `<xf numFmtId="0" fontId="${f0 + font}" fillId="${fill === null ? 0 : fl0 + fill}" borderId="${border === null ? 0 : b0 + border}" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment ${align}/></xf>`;
  const list = [
    xf(3, null, null, 'horizontal="center" vertical="center"'),            // 0 title
    xf(2, 0, 0, 'horizontal="center" vertical="center" wrapText="1"'),     // 1 header
    xf(0, null, 0, 'vertical="center" wrapText="1"'),                      // 2 cell
    xf(0, null, 0, 'horizontal="right" vertical="center"'),                // 3 number
    xf(4, null, 0, 'vertical="center" wrapText="1"'),                      // 4 link in a table
    xf(4, null, null, 'vertical="center"'),                                // 5 link alone
    xf(1, 1, 0, 'vertical="center" wrapText="1"'),                         // 6 info
    xf(0, null, null, 'horizontal="center" vertical="center"'),            // 7 centered
    xf(1, null, null, 'horizontal="center" vertical="center"'),            // 8 bold centered
    xf(5, null, 1, 'horizontal="center" vertical="center"'),               // 9 signature line / label
    xf(0, null, null, 'horizontal="right" vertical="center"'),             // 10 right
    xf(1, null, null, 'vertical="center"'),                                // 11 bold
    xf(6, null, null, 'vertical="top" wrapText="1"'),                      // 12 note (what the report lacks)
  ];
  const x0 = append('cellXfs', list);
  const ids = {};
  ['title', 'head', 'cell', 'num', 'link', 'linkAlone', 'info', 'center', 'boldCenter', 'sig', 'right', 'bold', 'note'].forEach((k, i) => { ids[k] = x0 + i; });
  return { xml, ids };
};

/* ═══ a plain sheet (main table / packaging form) ════════════════════════ */
/** rows[r][c] = null | text | number | { v, s, link: { sheet, ref } } · merges = ['A1:C1'] · cols = widths */
const plainSheet = ({ rows, cols, merges = [], filter = '', freeze = 0, defaultStyle = 0, formView = false }) => {
  const sheetRows = rows.map((row, r) => {
    const cells = (row || []).map((cell, c) => {
      if (cell === null || cell === undefined) return '';
      const o = typeof cell === 'object' ? cell : { v: cell };
      const ref = `${colName(c)}${r + 1}`;
      const s = o.s ?? defaultStyle;
      if (o.v === '' || o.v === null || o.v === undefined) return `<c r="${ref}" s="${s}"/>`;
      if (typeof o.v === 'number') return `<c r="${ref}" s="${s}"><v>${o.v}</v></c>`;
      return `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${esc(o.v)}</t></is></c>`;
    }).join('');
    const h = row && row.height ? ` ht="${row.height}" customHeight="1"` : '';
    return `<row r="${r + 1}"${h}>${cells}</row>`;
  }).join('');
  const links = [];
  rows.forEach((row, r) => (row || []).forEach((cell, c) => {
    if (cell && typeof cell === 'object' && cell.link) links.push(`<hyperlink ref="${colName(c)}${r + 1}" location="'${esc(cell.link.sheet)}'!${cell.link.ref}" display="${esc(cell.v)}"/>`);
  }));
  const pane = freeze ? `<pane ySplit="${freeze}" topLeftCell="A${freeze + 1}" activePane="bottomLeft" state="frozen"/>` : '';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${NS}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView ${formView ? 'showGridLines="0" view="pageBreakPreview" zoomScale="85" zoomScaleNormal="100" zoomScaleSheetLayoutView="85" ' : ''}workbookViewId="0">${pane}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>${cols.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${sheetRows}</sheetData>${filter ? `<autoFilter ref="${filter}"/>` : ''}${merges.length ? `<mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : ''}${links.length ? `<hyperlinks>${links.join('')}</hyperlinks>` : ''}<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="landscape" fitToHeight="0"/></worksheet>`;
};
const widthOf = (header, body, min = 8, max = 40) => header.map((h, i) => {
  const w = Math.max(String(h ?? '').length, ...body.slice(0, 400).map((r) => String(r[i] && typeof r[i] === 'object' ? r[i].v : r[i] ?? '').length));
  return Math.min(Math.max(w * 1.15 + 2, min), max);
});

/* ═══ sheet names ════════════════════════════════════════════════════════ */
const nameMaker = () => {
  const used = new Set(['ตาราง delay (2)', 'ตาราง delay', MAIN_SHEET.toLowerCase(), MES_SHEET.toLowerCase(), INDEX_SHEET.toLowerCase(), PRODUCT_SHEET.toLowerCase()]);
  return (raw) => {
    const base = String(raw).replace(/[\\/?*[\]:']/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 31) || 'Sheet';
    let name = base; let n = 2;
    while (used.has(name.toLowerCase())) { const suf = ` (${n})`; name = base.slice(0, 31 - suf.length) + suf; n += 1; }
    used.add(name.toLowerCase());
    return name;
  };
};

/* ═══ back to the main sheet ═════════════════════════════════════════════ */
const BACK_TEXT = '← กลับหน้าหลัก';
const BACK_LINK = `<hyperlinks><hyperlink ref="REF" location="'${MAIN_SHEET}'!A1" display="${BACK_TEXT}"/></hyperlinks>`;
/** a form page: the link goes in Z4 (the free, styled cell next to "Plant:" of the header line) */
const backLinkOnForm = (xml) => setCell(xml, 'Z4', BACK_TEXT).replace('<printOptions', `${BACK_LINK.replace('REF', 'Z4')}<printOptions`);

/* ═══ the workbook ═══════════════════════════════════════════════════════ */
/**
 * model = { rows (TB rows), docs (Delay documents), reports (packaging documents), settings, cond, mes, notes, mesNotes } · parts = { main, delay, pkg, mes }
 *   notes / mesNotes = what the report / its MES documents lack (batchReportCore.js): written above the table, one row each
 * returns the bytes of the .xlsx
 */
export const buildReportXlsx = async (model, parts = { main: true, delay: true, pkg: true, mes: true }) => {
  const { rows, docs, reports, settings, cond, mesNotes = [] } = model;
  const buf = new Uint8Array(await (await fetch(templateUrl)).arrayBuffer());
  const files = unzipSync(buf);
  const read = (p) => strFromU8(files[p]);
  const write = (p, t) => { files[p] = strToU8(t); };
  let types = read('[Content_Types].xml');
  let wbRels = read('xl/_rels/workbook.xml.rels');
  const dropPart = (path) => {
    delete files[path];
    types = types.replace(new RegExp(`<Override PartName="/${path.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}"[^>]*/>`), '');
  };
  const dropRel = (id) => { wbRels = wbRels.replace(new RegExp(`<Relationship Id="${id}"[^>]*/>`), ''); };

  const normalized = normalizeDataFonts(read('xl/worksheets/sheet1.xml'), read('xl/styles.xml'));
  const plain = addPlainStyles(normalized.stylesXml);
  write('xl/styles.xml', plain.xml);
  const st = plain.ids;
  const baseSheet = normalized.sheetXml;
  const baseSheetRels = read('xl/worksheets/_rels/sheet1.xml.rels');
  const baseDrawing = files['xl/drawings/drawing1.xml'];
  const baseDrawingRels = files['xl/drawings/_rels/drawing1.xml.rels'];
  // the template's own pages are rebuilt below (one per document page); its empty "Sheet3" is not part of the form
  dropPart('xl/worksheets/sheet1.xml'); delete files['xl/worksheets/_rels/sheet1.xml.rels']; dropPart('xl/drawings/drawing1.xml'); delete files['xl/drawings/_rels/drawing1.xml.rels'];
  dropPart('xl/worksheets/sheet4.xml'); dropRel('rId1'); dropRel('rId4');
  // the standard-time tables of the template ("ตาราง Delay (2)" / "ตาราง Delay") are not part of the export: the form pages have no formula or validation that points to them
  dropPart('xl/worksheets/sheet2.xml'); delete files['xl/worksheets/_rels/sheet2.xml.rels']; dropPart('xl/drawings/drawing2.xml'); delete files['xl/drawings/_rels/drawing2.xml.rels'];
  dropPart('xl/worksheets/sheet3.xml'); dropRel('rId2'); dropRel('rId3');

  const makeName = nameMaker();
  const sheets = [];        // { name, rid, printArea }
  let seq = 0;
  const addSheet = (name, xml, extra = {}) => {
    seq += 1;
    const file = `sheet${200 + seq}.xml`;
    const rid = `rIdS${seq}`;
    write(`xl/worksheets/${file}`, xml);
    wbRels = wbRels.replace('</Relationships>', `<Relationship Id="${rid}" Type="${NS}/worksheet" Target="worksheets/${file}"/></Relationships>`);
    types = types.replace('</Types>', `<Override PartName="/xl/worksheets/${file}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`);
    sheets.push({ name, rid, ...extra });
    return file;
  };

  /** rows (title, conditions, link) + a merged row per note + the table header + the body → the options of plainSheet */
  const tableSheet = (top, notes, header, body) => {
    const cols = widthOf(header, body);
    const last = colName(Math.max(header.length - 1, 0));
    const perLine = Math.max(cols.reduce((a, w) => a + w, 0), 40);
    const noteRows = notes.map((t) => Object.assign([{ v: t, s: st.note }], { height: Math.min(Math.ceil(t.length / perLine) * 14 + 2, 400) }));
    const at = top.length + noteRows.length + 1;      // the row of the table header
    const tall = noteRows.reduce((a, r) => a + r.height, 0) > 120;   // frozen rows higher than the window would hide the table
    return {
      rows: [...top, ...noteRows, header.map((h) => ({ v: h, s: st.head })), ...body], cols, freeze: tall ? 0 : at,
      merges: [`A1:${last}1`, `A2:${last}2`, ...noteRows.map((_, i) => `A${top.length + 1 + i}:${last}${top.length + 1 + i}`)],
      filter: body.length ? `A${at}:${last}${at + body.length}` : '',
    };
  };

  // names first (the main table links to them)
  const docPlan = (parts.delay ? docs : []).map((d) => {
    const base = `${d.no.replace('-', '')} ${shortDay(d.work_day)} ${d.shift} ${d.line}`.slice(0, 27);
    const pages = Math.max(1, Math.ceil(d.rows.length / ROWS_PER_PAGE));
    const names = Array.from({ length: pages }, (_, i) => makeName(pages === 1 ? base : `${base} p${i + 1}`));
    return { d, pages, pageName: (p) => names[p - 1] };
  });
  const docPlanByKey = new Map(docPlan.map((x) => [x.d.key, x]));
  const pkgPlan = (parts.pkg ? reports : []).map((p) => ({ p, name: makeName(`PKG ${p.report_id} ${p.line_name || ''}`) }));
  const mesPlan = (parts.mes ? model.mes || [] : []).map((x) => ({ ...x, name: makeName(`MES ${x.doc.code || x.doc.title} ${x.lot?.Batch || ''}`.trim()) }));
  const pkgNameOf = new Map(pkgPlan.map((x) => [x.p.report_id, x.name]));

  /* ── รายการเอกสารบรรจุภัณฑ์ (แท็บ "รายงานการใช้บรรจุภัณฑ์"): ตารางเหมือนหน้าประวัติ — กดเลขที่เอกสารเพื่อไปที่ Sheet ของเอกสารนั้น ── */
  if (parts.index && pkgPlan.length) {
    const header = ['เลขที่เอกสาร', 'วันที่', 'กะ', 'โรงผลิต', 'บรรจุภัณฑ์', 'Line', 'Code', 'รายงานโดย', 'QC Supervisor', 'รายการที่ตรง (Material / Batch)'];
    const body = pkgPlan.map(({ p, name }) => {
      const codes = [...new Set(p.details.map((x) => x.code).filter(Boolean))].join(', ');
      const hits = (p.matches || []).map((m) => `${m.material_no || '-'} / ${m.batch_no || '-'}`).join('\n');
      return [
        { v: p.report_id, s: st.link, link: { sheet: name, ref: 'A1' } }, p.report_date || '', p.shift || '', p.plant || '', p.package_type || '', p.line_name || '', codes,
        p.reported_by || '', p.qc_supervisor || '', hits,
      ].map((c) => (c && typeof c === 'object' ? c : { v: c, s: st.cell }));
    });
    const sheetRows = [[{ v: 'รายงานการใช้บรรจุภัณฑ์ (F3QCSM21)', s: st.title }], [{ v: cond || '', s: st.bold }], [], header.map((h) => ({ v: h, s: st.head })), ...body];
    addSheet(INDEX_SHEET, plainSheet({
      rows: sheetRows, cols: widthOf(header, body), freeze: 4, merges: ['A1:J1', 'A2:J2'], filter: `A4:J${4 + body.length}`,
    }));
  }

  /* ── ผลิตภัณฑ์ที่ใช้บรรจุภัณฑ์ (FORWARD): Product Code / Batch / วันผลิต / Line / เวลาที่ใช้ / เอกสารอ้างอิง (กดไปที่ Sheet ของเอกสาร) ── */
  if (parts.products && model.products?.length) {
    const header = ['Product Code', 'Batch', 'Mat', 'วัตถุดิบ', 'Batch ตั้งต้น', 'WO ส่วนผสม / เคมี', 'Production date', 'Line', 'Used time (Begin - End)', 'ใช้ (Material / Batch)', 'เอกสารรายงานการใช้บรรจุภัณฑ์'];
    const body = model.products.map((x) => [x.product_code, x.batch, x.mat || '', x.mat_name || '', x.batch_before || '', x.woText || '', x.prod_date, x.line, x.used, x.matched,
      pkgNameOf.has(x.report_id) ? { v: x.report_id, s: st.link, link: { sheet: pkgNameOf.get(x.report_id), ref: 'A1' } } : x.report_id]
      .map((c) => (c && typeof c === 'object' ? c : { v: c ?? '', s: st.cell })));
    const sheetRows = [
      [{ v: 'ผลิตภัณฑ์ที่ใช้บรรจุภัณฑ์ (FORWARD traceability)', s: st.title }], [{ v: cond || '', s: st.bold }],
      [parts.index ? { v: '← กลับรายการเอกสาร', s: st.linkAlone, link: { sheet: INDEX_SHEET, ref: 'A1' } } : null],
      header.map((h) => ({ v: h, s: st.head })), ...body,
    ];
    addSheet(PRODUCT_SHEET, plainSheet({ rows: sheetRows, cols: widthOf(header, body), freeze: 4, merges: ['A1:K1', 'A2:K2'], filter: `A4:K${4 + body.length}` }));
  }

  /* ── หน้าหลัก ── */
  if (parts.main) {
    const cols = visibleColumns('main', settings);
    const header = cols.map((c) => c.label);
    const body = rows.map((r) => cols.map((c) => {
      const text = c.value(r);
      let link = null;
      if (c.link === 'delay' && parts.delay && r.docs.length) {
        const x = docPlanByKey.get(r.docs[0].key);
        if (x) {
          const at = Math.max(x.d.rows.findIndex((y) => y.mapping_id === r.first_map[x.d.key]), 0);
          link = { sheet: x.pageName(Math.floor(at / ROWS_PER_PAGE) + 1), ref: `A${FIRST_ROW + (at % ROWS_PER_PAGE)}` };
        }
      }
      if (c.link === 'pkg' && parts.pkg && r.report_ids.length && pkgNameOf.has(r.report_ids[0])) link = { sheet: pkgNameOf.get(r.report_ids[0]), ref: 'A1' };
      if (link) return { v: text, s: st.link, link };
      return { v: c.num && text !== '' && !Number.isNaN(Number(text)) ? Number(text) : text, s: c.num ? st.num : st.cell };
    }));
    const mesLink = mesPlan.length ? { v: `เอกสารรับเข้า ${mesPlan.length} ฉบับ →`, s: st.linkAlone, link: { sheet: MES_SHEET, ref: 'A1' } } : null;
    const top = [[{ v: 'รายงานสอบกลับตาม Batch', s: st.title }], [{ v: cond || '', s: st.bold }], [mesLink]];
    addSheet(MAIN_SHEET, plainSheet(tableSheet(top, [...(model.notes || []), ...(parts.mes ? mesNotes : [])], header, body)));
  }

  /* ── เอกสารรับเข้า: รายการ + 1 Sheet ต่อเอกสาร × ล็อต (หัวเอกสาร / ตาราง / ท้ายเอกสารตามเอกสารในแท็บ "เอกสารรับเข้า") ── */
  if (mesPlan.length) {
    const back = parts.main ? { v: BACK_TEXT, s: st.linkAlone, link: { sheet: MAIN_SHEET, ref: 'A1' } } : null;
    const header = ['เอกสาร', 'ชื่อเอกสาร', 'ล็อตตรวจรับ', 'Batch', 'Material', 'ไม่ผ่าน (รายการ)'];
    /** the lot's own value, or how many different ones a document of several lots holds */
    const ofLots = (x, key, unit) => { const all = [...new Set((x.lot ? [x.lot] : x.lots).map((l) => l[key]).filter(Boolean))]; return all.length > 1 ? `${all.length} ${unit}` : all[0] || ''; };
    const body = mesPlan.map((x) => [
      { v: x.doc.code || x.doc.title, s: st.link, link: { sheet: x.name, ref: 'A1' } }, x.doc.title, ofLots(x, 'InspectionLot', 'ล็อต'), ofLots(x, 'Batch', 'Batch'), ofLots(x, 'MaterialNumber', 'Material'), x.m.stats?.fail || 0,
    ].map((c) => (c && typeof c === 'object' ? c : { v: c ?? '', s: typeof c === 'number' ? st.num : st.cell })));
    const top = [[{ v: 'เอกสารรับเข้าจากระบบ MES', s: st.title }], [{ v: cond || '', s: st.bold }], [back]];
    addSheet(MES_SHEET, plainSheet(tableSheet(top, mesNotes, header, body)));
    mesPlan.forEach(({ m, name }) => {
      const cols = m.table.columns;
      const n = Math.max(cols.length, 4);
      const half = Math.floor(n / 2);
      const merges = [`A2:${colName(n - 1)}2`, `A3:${colName(n - 1)}3`];
      const rowsOut = [
        [{ v: parts.main ? BACK_TEXT : '← กลับรายการเอกสาร', s: st.linkAlone, link: { sheet: parts.main ? MAIN_SHEET : MES_SHEET, ref: 'A1' } }],
        [{ v: m.title, s: st.title }], [{ v: m.subtitle, s: st.bold }], [],
      ];
      const pairBlock = (pairs) => {
        for (let i = 0; i < pairs.length; i += 2) {
          const r = rowsOut.length + 1;
          const row = Array(n).fill(null);
          [pairs[i], pairs[i + 1]].forEach((pr, j) => {
            const c0 = j === 0 ? 0 : half;
            const cEnd = j === 0 ? half - 1 : n - 1;
            if (!pr) return;
            row[c0] = { v: pr[0], s: st.info };
            row[c0 + 1] = { v: String(pr[1] ?? ''), s: st.cell };
            for (let c = c0 + 2; c <= cEnd; c += 1) row[c] = { v: '', s: st.cell };
            if (cEnd > c0 + 1) merges.push(`${colName(c0 + 1)}${r}:${colName(cEnd)}${r}`);
          });
          rowsOut.push(row);
        }
      };
      pairBlock(m.headerPairs);
      rowsOut.push([]);
      rowsOut.push(cols.map((c) => ({ v: c.label, s: st.head })));
      m.table.rows.forEach((r) => rowsOut.push(cols.map((c) => ({ v: r[c.key] === 0 || r[c.key] ? String(r[c.key]) : '', s: st.cell }))));
      if (!m.table.rows.length) rowsOut.push([{ v: 'ไม่มีข้อมูล', s: st.cell }]);
      if (m.footerPairs.length) { rowsOut.push([]); pairBlock(m.footerPairs); }
      rowsOut.push([]);
      rowsOut.push([{ v: m.note, s: st.cell }]);
      merges.push(`A${rowsOut.length}:${colName(n - 1)}${rowsOut.length}`);
      addSheet(name, plainSheet({ rows: rowsOut, cols: Array.from({ length: n }, (_, i) => Math.max(cols[i]?.width || 14, 12)), merges }));
    });
  }

  /* ── เอกสาร Delay: ฟอร์ม F3PFPF67 ทีละหน้า ── */
  docPlan.forEach((x, k) => {
    const { d } = x;
    const meta = { exportDate: thaiDate(d.work_day), exportShift: d.shift, exportLine: d.line, exportPlant: d.plant || '' };
    const reportRows = d.rows.map(toReportRow);
    for (let p = 1; p <= x.pages; p += 1) {
      const idx = 1000 + k * 100 + p;
      const drawingFile = `drawing${idx}.xml`;
      let pageXml = fillSheet(baseSheet, reportRows.slice((p - 1) * ROWS_PER_PAGE, p * ROWS_PER_PAGE), meta, p, x.pages);
      if (parts.main) pageXml = backLinkOnForm(pageXml);
      const file = addSheet(x.pageName(p), pageXml, { printArea: true });
      write(`xl/worksheets/_rels/${file}.rels`, baseSheetRels.replace('../drawings/drawing1.xml', `../drawings/${drawingFile}`));
      files[`xl/drawings/${drawingFile}`] = baseDrawing;
      files[`xl/drawings/_rels/${drawingFile}.rels`] = baseDrawingRels;
      types = types.replace('</Types>', `<Override PartName="/xl/drawings/${drawingFile}" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/></Types>`);
    }
  });

  /* ── เอกสารบรรจุภัณฑ์: ฟอร์ม F3QCSM21 ── */
  if (pkgPlan.length) {
    const { buildReportFormRows } = await import('../../../Pack/UsePKG/Asset/Table');
    pkgPlan.forEach(({ p, name }) => {
      const f = buildReportFormRows(p, p.details);
      const n = f.pdfHeaders.length;
      const last = colName(n - 1);
      const pad = Array.from({ length: Math.max(0, 14 - f.rows.length) }, () => Array(n).fill(''));
      const body = [...f.rows, ...pad].map((r) => r.map((v) => ({ v: v === null || v === undefined ? '' : v, s: st.cell })));
      const types4 = `บรรจุภัณฑ์:  ${f.pkgTypes.map((t) => `${p.package_type === t ? '☑' : '☐'} ${t}`).join('   ')}${/sachet/i.test(p.line_name || '') && p.machine_name ? `     Machine: ${p.machine_name}` : ''}`;
      const seg = [[0, 2, `วันที่: ${f.dateText}`], [3, 5, `กะ: ${p.shift || '-'}`], [6, 8, `โรงผลิต: ${p.plant || '-'}`], [9, n - 1, types4]];
      const info = Array(n).fill(null);
      seg.forEach(([a, , text]) => { info[a] = { v: text, s: st.info }; });
      seg.forEach(([a, b]) => { for (let c = a + 1; c <= b; c += 1) info[c] = { v: '', s: st.info }; });
      const sigs = [
        { a: 2, b: 5, text: p.reported_by || '-', label: 'รายงานโดย' },
        { a: Math.max(8, n - 6), b: n - 3, text: p.qc_supervisor || '-', label: 'QC Section Manager' },
      ];
      const sigName = Array(n).fill(null); const sigLine = Array(n).fill(null); const sigLabel = Array(n).fill(null);
      const sigMerges = [];
      const nameRow = 7 + body.length + 3;   // rows: 1-6 head, 7 table header, body, blank, name, line, label
      sigs.forEach((g) => {
        sigName[g.a] = { v: g.text, s: st.center };
        for (let c = g.a; c <= g.b; c += 1) { sigLine[c] = { v: '', s: st.sig }; }
        sigLabel[g.a] = { v: g.label, s: st.center };
        sigMerges.push(`${colName(g.a)}${nameRow}:${colName(g.b)}${nameRow}`, `${colName(g.a)}${nameRow + 2}:${colName(g.b)}${nameRow + 2}`);
      });
      const rowsOut = [
        [parts.main || parts.index ? { v: parts.main ? '← กลับหน้าหลัก' : '← กลับรายการเอกสาร', s: st.linkAlone, link: { sheet: parts.main ? MAIN_SHEET : INDEX_SHEET, ref: 'A1' } } : null],
        [{ v: 'บริษัท ไอ-เทล คอร์ปอเรชั่น จำกัด (มหาชน)', s: st.boldCenter }],
        [...Array(n - 1).fill(null), { v: 'หมายเลขเอกสาร:  F3QCSM21', s: st.right }],
        [{ v: 'รายงานการใช้บรรจุภัณฑ์', s: st.title }],
        info,
        [],
        f.pdfHeaders.map((h) => ({ v: h, s: st.head })),
        ...body,
        [],
        sigName, sigLine, sigLabel,
      ];
      // like the Delay form pages: Excel's page-break preview paints the print area white and everything outside it grey
      addSheet(name, plainSheet({
        formView: true,
        rows: rowsOut,
        cols: f.pdfHeaders.map((h) => (/วันที่|เวลา/.test(h) ? 19 : /หมายเหตุ/.test(h) ? 22 : /Material|Batch|Lot/.test(h) ? 15 : 11)),
        merges: [`A2:${last}2`, `A4:${last}4`, ...seg.map(([a, b]) => `${colName(a)}5:${colName(b)}5`), ...sigMerges],
      }), { printArea: `$A$1:$${last}$${rowsOut.length}` });
    });
  }

  if (!sheets.length) addSheet('ไม่มีข้อมูล', plainSheet({ rows: [[{ v: 'ไม่มีข้อมูล', s: st.center }], ...(parts.mes ? mesNotes : []).map((t) => [{ v: t, s: st.bold }])], cols: [20] }));

  /* ── workbook.xml: ชีตตามลำดับ + พื้นที่พิมพ์ของฟอร์ม Delay ── */
  const sheetList = sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${100 + i}" r:id="${s.rid}"/>`).join('');
  const printAreas = sheets.map((s, i) => (s.printArea ? `<definedName name="_xlnm.Print_Area" localSheetId="${i}">'${esc(s.name)}'!${s.printArea === true ? '$A$1:$AD$36' : s.printArea}</definedName>` : '')).join('');
  let workbook = read('xl/workbook.xml');
  workbook = workbook.replace(/<sheets>[\s\S]*?<\/sheets>/, `<sheets>${sheetList}</sheets>`);
  workbook = workbook.replace(/<definedNames>[\s\S]*?<\/definedNames>/, printAreas ? `<definedNames>${printAreas}</definedNames>` : '');
  write('xl/workbook.xml', workbook);
  write('xl/_rels/workbook.xml.rels', wbRels);
  // app.xml keeps a list of sheet names: Excel rebuilds it, an out-of-date list only confuses some viewers
  delete files['docProps/app.xml'];
  types = types.replace(/<Override PartName="\/docProps\/app\.xml"[^>]*\/>/, '');
  write('[Content_Types].xml', types);
  files['_rels/.rels'] = strToU8(read('_rels/.rels').replace(/<Relationship[^>]*docProps\/app\.xml"[^>]*\/>/, ''));
  return zipSync(files, { level: 6 });
};

export const downloadXlsx = (bytes, filename) => {
  const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
};
