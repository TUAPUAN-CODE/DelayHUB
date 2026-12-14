// Excel ของเอกสาร MES ที่มีฟอร์มจริง: เปิดไฟล์ต้นฉบับแล้วเติมค่าลงเซลล์ (แก้ XML ในไฟล์ — เส้น / หัวตาราง / ลายเซ็น / หน้ากระดาษคงเดิม)
//   F3QCRM73  INCOMING FROZEN FISH REPORT   (src/assets/templates/F3QCRM73.xlsx)  1 หน้า = แถว 8–23  (16 ล็อต)
//   F3QCXXD9  Material Inspection report    (src/assets/templates/F3QCXXD9.xlsx)  1 หน้า = แถว 4–33  (30 ค่า)
//   ข้อมูลเกิน 1 หน้า = เพิ่ม Sheet "(หน้า n)" ทีละหน้า · ค่าของแต่ละแถว = model.table.rows ของ mesDocs.js (คีย์ = ตัวอักษรคอลัมน์ของฟอร์ม)
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import rm73Url from '../../../../assets/templates/F3QCRM73.xlsx?url';
import xxd9Url from '../../../../assets/templates/F3QCXXD9.xlsx?url';
import { setCell } from '../../../Pack/ReportRawmatNotEditTIME/Asset/delayReportExcel';

export const MES_FORMS = {
  F3QCRM73: { url: rm73Url, first: 8, perPage: 16 },
  F3QCXXD9: { url: xxd9Url, first: 4, perPage: 30 },
};

const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** fill one page of the form */
const fillPage = (xml, cols, rows, form) => {
  let s = xml;
  for (let i = 0; i < form.perPage; i += 1) {
    const r = form.first + i;
    const row = rows[i];
    cols.forEach((c) => { s = setCell(s, `${c.key}${r}`, row ? (row[c.key] ?? '') : ''); });
  }
  return s;
};

/** model (mesDocs.buildRm73Model / buildXxd9Model) → Blob .xlsx ของฟอร์มจริง */
export async function mesFormToXlsx(model) {
  const form = MES_FORMS[model.form];
  if (!form) throw new Error(`ไม่มีไฟล์ต้นฉบับของฟอร์ม ${model.form}`);
  const files = unzipSync(new Uint8Array(await (await fetch(form.url)).arrayBuffer()));
  const read = (p) => strFromU8(files[p]);
  const write = (p, t) => { files[p] = strToU8(t); };
  const cols = model.table.columns;
  const rows = model.table.rows;
  const pages = Math.max(1, Math.ceil(rows.length / form.perPage));

  // the first sheet of the template (whatever its file name)
  let workbook = read('xl/workbook.xml');
  let wbRels = read('xl/_rels/workbook.xml.rels');
  let types = read('[Content_Types].xml');
  const firstSheet = workbook.match(/<sheet [^>]*name="([^"]+)"[^>]*r:id="([^"]+)"[^>]*\/>/);
  const sheetName = firstSheet[1];
  const target = wbRels.match(new RegExp(`<Relationship [^>]*Id="${firstSheet[2]}"[^>]*Target="([^"]+)"`))?.[1]
    || wbRels.match(new RegExp(`<Relationship [^>]*Target="([^"]+)"[^>]*Id="${firstSheet[2]}"`))?.[1];
  const sheetPath = `xl/${String(target).replace(/^\/?xl\//, '')}`;
  const sheetFile = sheetPath.split('/').pop();
  const relsPath = `xl/worksheets/_rels/${sheetFile}.rels`;
  const baseSheet = read(sheetPath);
  const baseRels = files[relsPath] || null;

  write(sheetPath, fillPage(baseSheet, cols, rows.slice(0, form.perPage), form));

  const usedIds = [...workbook.matchAll(/sheetId="(\d+)"/g)].map((x) => Number(x[1]));
  let nextId = Math.max(...usedIds) + 1;
  const extra = [];
  const areas = [];
  const area = workbook.match(/<definedName[^>]*name="_xlnm\.Print_Area"[^>]*>([^<]*)<\/definedName>/);
  const areaRange = area ? area[1].split('!').pop() : null;
  for (let p = 2; p <= pages; p += 1) {
    const file = `sheet${200 + p}.xml`;
    const rid = `rIdMes${p}`;
    const name = `${sheetName} (หน้า ${p})`.slice(0, 31);
    write(`xl/worksheets/${file}`, fillPage(baseSheet, cols, rows.slice((p - 1) * form.perPage, p * form.perPage), form).replace(/<sheetView([^>]*?)tabSelected="(true|1)"/, '<sheetView$1'));
    if (baseRels) files[`xl/worksheets/_rels/${file}.rels`] = baseRels;
    wbRels = wbRels.replace('</Relationships>', `<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/${file}"/></Relationships>`);
    types = types.replace('</Types>', `<Override PartName="/xl/worksheets/${file}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`);
    extra.push(`<sheet name="${esc(name)}" sheetId="${nextId}" r:id="${rid}"/>`);
    if (areaRange) areas.push(`<definedName name="_xlnm.Print_Area" localSheetId="${p - 1}">'${esc(name)}'!${areaRange}</definedName>`);
    nextId += 1;
  }
  if (extra.length) {
    workbook = workbook.replace(firstSheet[0], `${firstSheet[0]}${extra.join('')}`);
    if (areas.length) workbook = workbook.includes('</definedNames>') ? workbook.replace('</definedNames>', `${areas.join('')}</definedNames>`) : workbook.replace('</sheets>', `</sheets><definedNames>${areas.join('')}</definedNames>`);
  }
  write('xl/workbook.xml', workbook);
  write('xl/_rels/workbook.xml.rels', wbRels);
  write('[Content_Types].xml', types);
  delete files['docProps/app.xml'];   // keeps a list of sheet names: Excel rebuilds it
  types = read('[Content_Types].xml').replace(/<Override PartName="\/docProps\/app\.xml"[^>]*\/>/, '');
  write('[Content_Types].xml', types);
  const rootRels = read('_rels/.rels').replace(/<Relationship [^>]*Target="docProps\/app\.xml"[^>]*\/>/, '');
  write('_rels/.rels', rootRels);
  return new Blob([zipSync(files, { level: 6 })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
