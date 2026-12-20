// Excel รายงานควบคุมเวลาการผลิต ตามแบบฟอร์ม F3PFPF67 (ไฟล์ต้นฉบับ src/assets/templates/F3PFPF67.xlsx)
// เปิดไฟล์ต้นฉบับแล้วเติมค่าลงเซลล์โดยตรง (แก้ XML ในไฟล์) — รูปแบบ เส้น โลโก้ ขนาดหน้ากระดาษคงเดิมทุกอย่าง
// 1 หน้า = 17 แถว (แถว 11–27) · เกิน 17 แถว = เพิ่มชีต "F3PFPF67 (หน้า n)" ทีละหน้า
// ช่องหมายเหตุ (AD): 1 บรรทัดต่อเรื่อง (หมายเหตุที่พิมพ์, แต่ละห้องเย็น / การย้ายห้อง) — แถวนั้นสูงขึ้น แถวว่างท้ายหน้าเตี้ยลง ไม่พอ = หน้าใหม่ (remarkLayout.js)
// ชื่อชีตข้างในไฟล์ต้นฉบับยังเป็น "F3PFPV04 (2)" (ไม่แก้ไฟล์ต้นฉบับ: DocHUB ใช้ไฟล์เดียวกันและอ้างชื่อนี้) — ตอนส่งออกเปลี่ยนเป็น "F3PFPF67 (หน้า 1)"
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import templateUrl from '../../../../assets/templates/F3PFPF67.xlsx?url';
import {
  getRemappedRow, isSpecialGroup, reportColdCols, calcDBS1Minutes, calcDBS2Minutes, calcDBS3Minutes, calcDBS4Minutes, formatMinutesToTime,
} from './delayReportCore';
import { reportRemark, reportRemarkLines } from '../../../Sheet/Asset/fishBatch';
import { letterCount, pageHeights, paginateByHeight } from './remarkLayout';

export const FIRST_ROW = 11;
export const ROWS_PER_PAGE = 17;
const BATCH_COLS = ['C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L'];
export const FORM_SHEET = 'F3PFPF67';
const TEMPLATE_SHEET = 'F3PFPV04 \\(2\\)';   // the name of the form sheet inside the template file (regex)
// ช่องหมายเหตุ (AD, กว้าง 19) ตัวอักษร Angsana New 10: ≈ 24 ตัวอักษรต่อบรรทัด (ไม่นับสระบน/ล่าง), บรรทัดละ ≈ 12.5 pt — ใช้ตั้งความสูงแถว
const REMARK_FONT_SIZE = 10;
export const REMARK_LETTERS_PER_LINE = 24;
const REMARK_LINE_PT = 12.5;
const MIN_EMPTY_PT = 13;   // แถวว่างเตี้ยได้ถึงเท่านี้

const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const p2 = (n) => String(n).padStart(2, '0');
const toDate = (v) => { if (!v || v === '-') return null; const d = new Date(String(v).replace(' ', 'T')); return Number.isNaN(d.getTime()) ? null : d; };
const fmtDT = (v) => { const d = toDate(v); return d ? `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${String(d.getFullYear() + 543).slice(-2)} ${p2(d.getHours())}:${p2(d.getMinutes())}` : ''; };
const fmtD = (v) => { const d = toDate(v); return d ? `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear() + 543}` : ''; };
// ดีเลย์ในเซลล์เป็นข้อความ "2 h 13 m" เหมือนตารางหน้าเว็บ (ไม่มีค่า = เว้นว่าง)
const hm = (min) => (min === null || min === undefined || Number.isNaN(min) ? '' : formatMinutesToTime(Math.max(0, min)).replace(/^-$/, '0 m'));

const colNo = (ref) => ref.replace(/\d+$/, '').split('').reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);

/** set (or create) cell `ref` in the sheet XML keeping its style; value '' clears it */
export const setCell = (xml, ref, value) => {
  const rowNo = ref.replace(/^[A-Z]+/, '');
  const cellRe = new RegExp(`<c r="${ref}"([^>]*?)(/>|>[\\s\\S]*?</c>)`);
  const m = xml.match(cellRe);
  const attrs = m ? m[1].replace(/\s+t="[^"]*"/, '') : '';
  let cell;
  if (value === '' || value === null || value === undefined) cell = `<c r="${ref}"${attrs}/>`;
  else if (typeof value === 'number') cell = `<c r="${ref}"${attrs}><v>${value}</v></c>`;
  else cell = `<c r="${ref}"${attrs} t="inlineStr"><is><t xml:space="preserve">${esc(value)}</t></is></c>`;
  if (m) return xml.replace(cellRe, cell);
  // the cell does not exist yet: insert it in column order (Excel repairs the file when cells are out of order)
  const rowRe = new RegExp(`(<row r="${rowNo}"[^>]*>)([\\s\\S]*?)(</row>)`);
  const want = colNo(ref);
  return xml.replace(rowRe, (all, open, body, close) => {
    const cells = [...body.matchAll(/<c r="([A-Z]+)\d+"[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g)];
    const after = cells.find((c) => colNo(c[1]) > want);
    if (!after) return `${open}${body}${cell}${close}`;
    return `${open}${body.slice(0, after.index)}${cell}${body.slice(after.index)}${close}`;
  });
};

/** แถวหน้า Done / Report → ค่าของ 1 บรรทัดในแบบฟอร์ม · remark = ข้อความช่องหมายเหตุ (ไม่ส่ง = หมายเหตุบรรทัดเดียว) */
export const lineOf = (row, remark) => {
  const m = getRemappedRow(row);
  const sp = isSpecialGroup(row);
  const cold = reportColdCols(row, m);
  const batch = String(row.batch_after ?? '').split(',')[0].trim();
  return {
    A: row.production ?? row.doc_no ?? '',
    B: row.mat_name ?? '',
    batch,
    M: row.weight_RM === null || row.weight_RM === undefined || row.weight_RM === '' ? '' : Number(row.weight_RM),
    N: row.group_no ?? '',
    O: fmtD(row.rmit_date ?? m._A),
    P: row.detail ?? row.qc_detail ?? '',
    Q: row.color ?? row.qc_color ?? '',
    R: row.odor ?? row.qc_odor ?? '',
    S: row.texture ?? row.qc_texture ?? '',
    T: fmtDT(m._A), U: fmtDT(cold.B), V: fmtDT(cold.C), W: fmtDT(cold.D), X: fmtDT(cold.E), Y: fmtDT(m._F),
    Z: hm(calcDBS1Minutes(m, row)),
    AA: hm(calcDBS2Minutes(m, sp)),
    AB: hm(calcDBS3Minutes(m, sp)),
    AC: hm(calcDBS4Minutes(m, sp, row)),
    AD: remark === undefined ? reportRemark(row) : remark,
  };
};


/**
 * ช่องข้อมูล (แถว 11–27) ให้ใช้ตัวอักษรปกติเหมือนกันทั้งตาราง: แบบฟอร์มเดิมตั้งบางคอลัมน์ (เวลา / ดีเลย์) เป็นตัวหนา-เอียง
 * → สร้าง style ใหม่ที่เหมือนเดิมทุกอย่าง (เส้น รูปแบบตัวเลข การจัดวาง) แต่ใช้ฟอนต์ของคอลัมน์ที่เป็นตัวปกติ
 */
export const normalizeDataFonts = (sheetXml, stylesXml) => {
  const fontsBlock = stylesXml.match(/<fonts[^>]*>([\s\S]*?)<\/fonts>/);
  const xfsMatch = stylesXml.match(/(<cellXfs[^>]*>)([\s\S]*?)(<\/cellXfs>)/);
  if (!fontsBlock || !xfsMatch) return { sheetXml, stylesXml };
  const fonts = fontsBlock[1].match(/<font>[\s\S]*?<\/font>|<font\/>/g) || [];
  const xfs = xfsMatch[2].match(/<xf [^>]*?(?:\/>|>[\s\S]*?<\/xf>)/g) || [];
  const fontOf = (xf) => Number((xf.match(/fontId="(\d+)"/) || [])[1]);
  const styleOf = (ref) => { const m = sheetXml.match(new RegExp(`<c r="${ref}"[^>]*?\\ss="(\\d+)"`)); return m ? Number(m[1]) : null; };
  const baseStyle = styleOf(`V${FIRST_ROW}`);
  if (baseStyle === null || !xfs[baseStyle]) return { sheetXml, stylesXml };
  const normalFont = fontOf(xfs[baseStyle]);
  const isStyled = (fid) => /<b\/>|<i\/>|<b val="1"\/>|<i val="1"\/>/.test(fonts[fid] || '');
  const added = []; const mapped = {};
  const newStyle = (sid) => {
    if (mapped[sid] !== undefined) return mapped[sid];
    const xf = xfs[sid];
    if (!xf || !isStyled(fontOf(xf))) { mapped[sid] = sid; return sid; }
    added.push(xf.replace(/fontId="\d+"/, `fontId="${normalFont}"`));
    mapped[sid] = xfs.length + added.length - 1;
    return mapped[sid];
  };
  // ช่องหมายเหตุ (AD): ชิดซ้าย ตัดบรรทัด ตัวอักษรเล็กลง (ฟอนต์ใหม่ = ฟอนต์ของช่องนั้นขนาด REMARK_FONT_SIZE)
  const remarkSid = styleOf(`AD${FIRST_ROW}`);
  let remarkStyle = null;
  let fontsOut = fontsBlock[0];
  if (remarkSid !== null && xfs[remarkSid]) {
    const baseFont = fonts[fontOf(xfs[remarkSid])] || fonts[normalFont] || '<font/>';
    const small = baseFont.replace(/<sz val="[^"]*"\/>/, `<sz val="${REMARK_FONT_SIZE}"/>`).replace(/<b\/>|<i\/>|<b val="1"\/>|<i val="1"\/>/g, '');
    fontsOut = fontsBlock[0].replace(/<fonts count="(\d+)"/, `<fonts count="${fonts.length + 1}"`).replace('</fonts>', `${small}</fonts>`);
    const xf = xfs[remarkSid].replace(/fontId="\d+"/, `fontId="${fonts.length}"`).replace(/\s?applyAlignment="\d"/, '');
    const align = '<alignment horizontal="left" vertical="center" wrapText="1"/>';
    added.push(/<alignment[^>]*\/>/.test(xf) ? xf.replace(/<alignment[^>]*\/>/, align).replace('<xf ', '<xf applyAlignment="1" ')
      : xf.replace(/\/>$/, `>${align}</xf>`).replace('<xf ', '<xf applyAlignment="1" '));
    remarkStyle = xfs.length + added.length - 1;
  }
  const out = sheetXml.replace(/<c r="([A-Z]+)(\d+)"([^>]*?)\ss="(\d+)"/g, (all, col, row, mid, sid) => {
    const r = Number(row);
    if (r < FIRST_ROW || r >= FIRST_ROW + ROWS_PER_PAGE) return all;
    if (col === 'AD' && remarkStyle !== null) return `<c r="${col}${row}"${mid} s="${remarkStyle}"`;
    const ns = newStyle(Number(sid));
    return ns === Number(sid) ? all : `<c r="${col}${row}"${mid} s="${ns}"`;
  });
  if (!added.length) return { sheetXml, stylesXml };
  const count = xfs.length + added.length;
  const newStyles = stylesXml.replace(fontsBlock[0], fontsOut)
    .replace(xfsMatch[0], `${xfsMatch[1].replace(/count="\d+"/, `count="${count}"`)}${xfsMatch[2]}${added.join('')}${xfsMatch[3]}`);
  return { sheetXml: out, stylesXml: newStyles };
};

/** layout = { remarks: ข้อความช่องหมายเหตุของ rows (หลายบรรทัด), heights: ความสูงทั้ง 17 แถวของหน้า (pt) } — ไม่ส่ง = หมายเหตุบรรทัดเดียว ความสูงเดิม */
export const fillSheet = (xml, rows, meta, page, pages, layout = {}) => {
  const { remarks, heights } = layout;
  let s = xml;
  if (heights) {
    heights.forEach((h, i) => {
      s = s.replace(new RegExp(`(<row r="${FIRST_ROW + i}"[^>]*?)\\sht="[^"]*"`), `$1 ht="${h.toFixed(2)}"`);
    });
  }
  s = setCell(s, 'A4', `Date: ${meta.exportDate || '................'}   Shift: ${meta.exportShift || '........'}   Line: ${meta.exportLine || '................'}`);
  s = setCell(s, 'T4', `Plant: ${meta.exportPlant || '................'}`);
  s = setCell(s, 'AD4', `Page ${page} / ${pages}`);
  for (let i = 0; i < ROWS_PER_PAGE; i += 1) {
    const r = FIRST_ROW + i;
    const v = rows[i] ? lineOf(rows[i], remarks ? remarks[i] : undefined) : null;
    ['A', 'B', 'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z', 'AA', 'AB', 'AC', 'AD'].forEach((col) => { s = setCell(s, `${col}${r}`, v ? v[col] : ''); });
    BATCH_COLS.forEach((col, k) => { s = setCell(s, `${col}${r}`, v ? (v.batch[k] || '') : ''); });
  }
  if (meta.recordedBy) s = setCell(s, 'B35', meta.recordedBy);
  if (meta.reviewedBy) s = setCell(s, 'S35', meta.reviewedBy);
  if (meta.qcManager) s = setCell(s, 'AA35', meta.qcManager);
  return s;
};

/**
 * rows: แถวที่จะออกรายงาน (เรียงตามต้องการแล้ว) · meta: { exportDate, exportShift, exportLine, exportPlant, recordedBy, reviewedBy, qcManager }
 * ดาวน์โหลดไฟล์ .xlsx ทันที
 */
export const exportDelayReportExcel = async (rows, meta = {}) => {
  const buf = new Uint8Array(await (await fetch(templateUrl)).arrayBuffer());
  const files = unzipSync(buf);
  const read = (p) => strFromU8(files[p]);
  const write = (p, t) => { files[p] = strToU8(t); };

  const normalized = normalizeDataFonts(read('xl/worksheets/sheet1.xml'), read('xl/styles.xml'));
  write('xl/styles.xml', normalized.stylesXml);
  // ความสูงของแถว: หมายเหตุหลายบรรทัด = สูงขึ้น · กรอบตาราง 17 แถวสูงเท่าเดิม (แถวว่างเตี้ยลง) · ไม่พอ = หน้าใหม่
  const baseHs = Array.from({ length: ROWS_PER_PAGE }, (_, i) => Number((normalized.sheetXml.match(new RegExp(`<row r="${FIRST_ROW + i}"[^>]*?\\sht="([^"]+)"`)) || [])[1]) || 24.95);
  const budget = baseHs.reduce((a, h) => a + h, 0);
  const baseH = Math.min(...baseHs);
  const remarkLines = rows.map((row) => reportRemarkLines(row));
  const remarks = remarkLines.map((lines) => lines.join('\n'));
  const rowHs = remarkLines.map((lines) => {
    const n = lines.reduce((a, l) => a + Math.max(1, Math.ceil(letterCount(l) / REMARK_LETTERS_PER_LINE)), 0);
    return Math.max(baseH, n * REMARK_LINE_PT + 4);
  });
  const pageIdx = paginateByHeight(rowHs, ROWS_PER_PAGE, budget, MIN_EMPTY_PT);
  const pages = pageIdx.length;
  const pageRows = (p) => pageIdx[p - 1].map((k) => rows[k]);
  const layoutOf = (p) => {
    const idx = pageIdx[p - 1];
    // a page with only normal rows keeps the form's own heights
    if (idx.every((k) => rowHs[k] <= baseH)) return { remarks: idx.map((k) => remarks[k]) };
    return { remarks: idx.map((k) => remarks[k]), heights: pageHeights(idx.map((k) => rowHs[k]), ROWS_PER_PAGE, budget, MIN_EMPTY_PT) };
  };
  const baseSheet = normalized.sheetXml;
  const baseSheetRels = read('xl/worksheets/_rels/sheet1.xml.rels');
  const baseDrawing = files['xl/drawings/drawing1.xml'];
  const baseDrawingRels = files['xl/drawings/_rels/drawing1.xml.rels'];

  write('xl/worksheets/sheet1.xml', fillSheet(baseSheet, pageRows(1), meta, 1, pages, layoutOf(1)));

  let workbook = read('xl/workbook.xml');
  let wbRels = read('xl/_rels/workbook.xml.rels');
  let types = read('[Content_Types].xml');
  const usedSheetIds = [...workbook.matchAll(/sheetId="(\d+)"/g)].map((x) => Number(x[1]));
  let nextSheetId = Math.max(...usedSheetIds) + 1;
  const extraSheets = [];
  for (let p = 2; p <= pages; p += 1) {
    const sheetFile = `sheet${100 + p}.xml`;
    const drawingFile = `drawing${100 + p}.xml`;
    const rid = `rIdP${p}`;
    write(`xl/worksheets/${sheetFile}`, fillSheet(baseSheet, pageRows(p), meta, p, pages, layoutOf(p)));
    write(`xl/worksheets/_rels/${sheetFile}.rels`, baseSheetRels.replace('../drawings/drawing1.xml', `../drawings/${drawingFile}`));
    files[`xl/drawings/${drawingFile}`] = baseDrawing;
    files[`xl/drawings/_rels/${drawingFile}.rels`] = baseDrawingRels;
    wbRels = wbRels.replace('</Relationships>', `<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/${sheetFile}"/></Relationships>`);
    types = types.replace('</Types>', `<Override PartName="/xl/worksheets/${sheetFile}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/drawings/${drawingFile}" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/></Types>`);
    extraSheets.push(`<sheet name="${FORM_SHEET} (หน้า ${p})" sheetId="${nextSheetId}" r:id="${rid}"/>`);
    nextSheetId += 1;
  }
  if (extraSheets.length) {
    // ชีตหน้าถัดไปต่อจากชีตแรก (ก่อนชีตตาราง Delay อ้างอิง)
    workbook = workbook.replace(new RegExp(`(<sheet name="${TEMPLATE_SHEET}"[^>]*/>)`), `$1${extraSheets.join('')}`);
    workbook = workbook.replace(/localSheetId="(\d+)"/g, (all, n) => (Number(n) > 0 ? `localSheetId="${Number(n) + extraSheets.length}"` : all));
  }
  workbook = workbook.replace(new RegExp(`<sheet name="${TEMPLATE_SHEET}"`), `<sheet name="${FORM_SHEET} (หน้า 1)"`).replace(new RegExp(`'${TEMPLATE_SHEET}'!`, 'g'), `'${FORM_SHEET} (หน้า 1)'!`);
  write('xl/workbook.xml', workbook);
  write('xl/_rels/workbook.xml.rels', wbRels);
  write('[Content_Types].xml', types);
  // app.xml keeps a list of sheet names: Excel rebuilds it, an out-of-date list only confuses some viewers
  delete files['docProps/app.xml'];
  types = read('[Content_Types].xml').replace(/<Override PartName="\/docProps\/app\.xml"[^>]*\/>/, '');
  write('[Content_Types].xml', types);
  files['_rels/.rels'] = strToU8(read('_rels/.rels').replace(/<Relationship[^>]*docProps\/app\.xml"[^>]*\/>/, ''));

  const out = zipSync(files, { level: 6 });
  const blob = new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${FORM_SHEET}_${meta.exportDate || new Date().toISOString().slice(0, 10)}.xlsx`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
};
