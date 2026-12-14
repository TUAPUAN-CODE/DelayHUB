// เอกสาร QC ของ MES (WISEUP) ที่ยังใช้งานอยู่ — รายการ Template ใน BI_TemplateReport (Deleted = 0) ที่ข้อมูลต้นทางยังเกิดใหม่ทุกวัน
// แต่ละ Template ของ MES คือไฟล์ Excel บน \\192.168.5.16\WISEUP_SHARED\SCC\BITemplates ที่ MES เติมข้อมูลจาก "มิติ" (BI_Dimension):
//   · มิติ 13 Inspection Results VS Specs  (BITemp_InspectionResultVSSpec — ผลตรวจรายหัวข้อ × ตัวอย่าง + Spec)
//   · มิติ 15 Inspection Lot Usage Decision (BITemp_InspectionLotUD — ผลตัดสินรายล็อต)
// หน้านี้อ่านข้อมูลชุดเดียวกันตรงจากตารางต้นทาง (GET /api/mesdoc/by-batch) แล้วจัดเป็นเอกสารตามชนิดวัตถุดิบของแผนตรวจ
// หมายเหตุ: ไฟล์ .xlsx ต้นฉบับของ MES ยังไม่ได้นำมาใช้ — รูปแบบในหน้านี้สร้างจากโครงสร้างข้อมูล + ตัวกรองของ Template (BI_TemplateReportDataSourceFilter)

/* ═══ กลุ่มแผนตรวจ (MIP_QM25_InspectionPlan) ═══════════════════════════════ */
export const PLAN_GROUPS = {
  FISH: { label: 'ปลา (FISH Plan)', plans: ['WSI101004', 'WSI101005', 'WSI101009', 'WSI101010'] },
  VEG: { label: 'ผัก (Vegetable Plan)', plans: ['WSI101003', 'WSI101008'] },
  MEAT: { label: 'เนื้อสัตว์ / สัตว์ปีก (Meat and Poultry Plan)', plans: ['WSI101001', 'WSI101006'] },
  SHELL: { label: 'สัตว์มีเปลือก (Shellfish Plan)', plans: ['WSI101002', 'WSI101007'] },
  ING: { label: 'ส่วนผสม (Ingredient)', plans: ['WSI401001', 'WSI401002'] },
  NOSPEC: { label: 'บรรจุภัณฑ์ (NO SPEC)', prefix: 'WSI5' },
};

export const planGroupOf = (planCode) => {
  const c = String(planCode || '').toUpperCase();
  if (!c) return null;
  for (const [k, g] of Object.entries(PLAN_GROUPS)) {
    if (g.plans?.includes(c) || (g.prefix && c.startsWith(g.prefix))) return k;
  }
  return 'OTHER';
};

/* ═══ หัวเอกสาร ═══════════════════════════════════════════════════════════ */
const join = (...v) => v.filter((x) => x !== null && x !== undefined && String(x).trim() !== '').join(' ');
const qty = (l) => (l.EntryQty == null ? '' : `${Number(l.EntryQty).toLocaleString('en-US', { maximumFractionDigits: 3 })} ${l.EntryUnit || ''}`.trim());
export const matName = (l) => l.MaterialNameTH || l.MaterialNameEN || '';

const H = {
  lot: ['Inspection lot', (l) => l.InspectionLot],
  gr: ['วันที่รับ (GR date)', (l) => l.GRDate],
  mat: ['Material code', (l) => l.MaterialNumber],
  name: ['ชื่อวัตถุดิบ', matName],
  batch: ['Batch', (l) => l.Batch],
  sup: ['ผู้ขาย (Supplier)', (l) => join(l.SupplierID, l.SupplierName)],
  po: ['PO / Item', (l) => (l.PONumber ? `${l.PONumber} / ${l.POLine ?? ''}` : '')],
  qty: ['จำนวนรับ', qty],
  guide: ['ใบรับสินค้า (GR doc)', (l) => l.GuideNo],
  sloc: ['Storage location', (l) => l.StorageLocation],
  plan: ['แผนตรวจ', (l) => join(l.PlanCode, l.PlanName)],
  truck: ['ทะเบียนรถ', (l, f) => l.TruckNumber || featValue(f, 'WSZ0138') || featValue(f, 'WSZ0137')],
  mfg: ['วันผลิต', (l) => l.ManufacturingDate],
  exp: ['วันหมดอายุ', (l) => l.ExpirationDate || l.ExpirationDateMIGO],
  mv: ['Merchant vessel', (l, f) => l.MerchantVessel || featValue(f, 'WSZ0134')],
  fv: ['Fishing vessel', (l, f) => l.FishingVessel || featValue(f, 'WSZ0135')],
  hatch: ['Hatch no.', (l) => l.HatchNo],
  cont: ['Container no.', (l, f) => l.ContainerNo || featValue(f, 'WSZ0137')],
  origin: ['แหล่งที่มา (Origin)', (l) => l.Origin],
  inv: ['Invoice no.', (l, f) => l.InvoiceNo || featValue(f, 'WSZ0104')],
};
const HEAD_COMMON = ['lot', 'gr', 'mat', 'name', 'batch', 'sup', 'po', 'qty', 'guide', 'plan'];
const HEAD_FISH = [...HEAD_COMMON, 'mv', 'fv', 'hatch', 'cont', 'origin', 'inv', 'mfg', 'exp'];
const HEAD_VEG = [...HEAD_COMMON, 'truck', 'mfg', 'exp'];
const HEAD_NOSPEC = [...HEAD_COMMON, 'sloc', 'mfg', 'exp'];

/* ═══ รายการเอกสาร (Template ของ MES ที่ยังใช้งาน) ═══════════════════════ */
// mesId = BI_TemplateReport.ID · file = ชื่อไฟล์ต้นฉบับบน BITemplates · filters = ตัวกรองที่ Template ของ MES ใช้ · groups = ชนิดแผนตรวจที่ใช้เอกสารนี้
export const MES_DOCS = [
  {
    key: 'T91', mesId: 91, code: 'F3QCRM73', title: 'Inspection report incoming TN fish', th: 'รายงานตรวจรับปลา TN',
    file: 'Test\\Inspection  report incoming TN fish.xlsx', kind: 'f3qcrm73', form: 'F3QCRM73', groups: ['FISH'], head: HEAD_FISH,
    filters: 'InspectionLot, InspectionLotCreatedDate',
  },
  {
    key: 'T63', mesId: 63, code: '', title: 'Inspection report incoming fresh fish (ocean fish)', th: 'รายงานตรวจรับปลาสด (ปลาทะเล)',
    file: 'MATERIAL  INSPECTION\\Inspection  report incoming fresh fish (ocean fish).xlsx', kind: 'form', groups: ['FISH'], head: HEAD_FISH,
    filters: 'InspectionLot',
  },
  {
    key: 'T84', mesId: 84, code: 'QCRM', title: 'Inspection Vegetable Report', th: 'รายงานตรวจรับผัก (QCRM)',
    file: 'Test\\Inspection Vegetable Report.xlsx', kind: 'form', groups: ['VEG'], head: HEAD_VEG,
    filters: 'InspectionLot',
  },
  {
    key: 'T90', mesId: 90, code: '', title: 'Vegetable report', th: 'รายงานผัก',
    file: 'Test\\รายงานผัก.xlsx', kind: 'form', groups: ['VEG'], head: HEAD_VEG,
    filters: 'InspectionLot',
  },
  {
    key: 'T89', mesId: 89, code: '', title: 'Inspection Report Poultry group', th: 'รายงานตรวจรับเนื้อสัตว์ / สัตว์ปีก',
    file: 'Test\\ Inspection Report  Poultry group.xlsx', kind: 'form', groups: ['MEAT'], head: HEAD_VEG,
    filters: 'InspectionLot',
  },
  {
    key: 'T85', mesId: 85, code: '', title: 'Material Inspection report (No spec) ver 5', th: 'รายงานตรวจรับวัสดุ (ไม่มี Spec) ver 5',
    file: 'MATERIAL  INSPECTION\\Material Inspection report (No spec) ver 5.xlsx', kind: 'form', groups: ['NOSPEC'], head: HEAD_NOSPEC,
    filters: 'GRDate, InspectionMaterial, InspectionMaterialBatch',
  },
  {
    key: 'T60', mesId: 60, code: 'F3QCXXD9-1', title: 'Material Inspection report (21.4.22)', th: 'รายงานตรวจรับวัตถุดิบ (ทุกชนิด)',
    file: 'MATERIAL  INSPECTION\\F3QCXXD9-1- 21.4.22 Material Inspection report.xlsx', kind: 'f3qcxxd9', form: 'F3QCXXD9', groups: 'ALL', head: [...HEAD_COMMON, 'sloc', 'mfg', 'exp'],
    filters: 'InspectionMaterial, InspectionMaterialBatch, InspectionLot, GRDate, ManufacturingDate, PONumber, POLine, IsManual',
  },
  {
    key: 'T70', mesId: 70, code: '', title: 'Inspection Results VS Specs Report', th: 'ผลตรวจเทียบ Spec (รายหัวข้อ)',
    file: '10 Material Receiving\\Inspection Results VS Specs Report.xlsx', kind: 'flat', groups: 'ALL',
    filters: 'GRDate, InspectionMaterial, InspectionMaterialBatch, InspectionLot',
  },
  {
    key: 'T58', mesId: 58, code: '', title: 'Usage Decision screen', th: 'ผลตัดสินการใช้ (Usage Decision)',
    file: 'MATERIAL  INSPECTION\\Usage Decision screen.xlsx', kind: 'ud', groups: 'ALL',
    filters: 'MaterialCode, PONumber, POItem, StockRelease, ClosedBy, UsageDecisionName, UDObs, Batch, GRDate',
  },
];

export const docAppliesTo = (doc, group) => doc.groups === 'ALL' || (group && doc.groups.includes(group));

/* ═══ ผลตรวจ ══════════════════════════════════════════════════════════════ */
// หัวข้อที่เป็น "ลายเซ็น / ผลตัดสิน" ไปอยู่ท้ายเอกสาร ไม่อยู่ในตารางผลตรวจ
const FOOT_CODES = { WSZ0123: 'Decision code', WSZ4021: 'หมายเหตุ (Remark)', WSZ4022: 'ผู้บันทึก (Recorded by)', WSZ4023: 'ผู้อนุมัติ (Approved by)' };
const up = (v) => String(v || '').toUpperCase();
const blank = (v) => v === null || v === undefined || String(v).trim() === '';

function featValue(feats, code) {
  const f = (feats || []).find((x) => up(x.FeatureCode) === code && !blank(x.Value));
  return f ? String(f.Value).trim() : '';
}

const num = (v) => {
  if (blank(v)) return null;
  const n = Number(String(v).replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
};
const fmtN = (v, dp) => (v === null || v === undefined ? '' : Number(v).toLocaleString('en-US', { maximumFractionDigits: dp ?? 3 }));

/** ช่วง Spec "≥ ล่าง · เป้า · ≤ บน หน่วย" */
export const specText = (f) => {
  const parts = [];
  if (f.SpecLower != null && f.SpecUpper != null) parts.push(`${fmtN(f.SpecLower, f.DecimalPlaces)} – ${fmtN(f.SpecUpper, f.DecimalPlaces)}`);
  else if (f.SpecLower != null) parts.push(`≥ ${fmtN(f.SpecLower, f.DecimalPlaces)}`);
  else if (f.SpecUpper != null) parts.push(`≤ ${fmtN(f.SpecUpper, f.DecimalPlaces)}`);
  if (f.SpecTarget != null) parts.push(`เป้า ${fmtN(f.SpecTarget, f.DecimalPlaces)}`);
  const s = parts.join(' · ');
  return s ? `${s}${f.SpecUnit ? ` ${f.SpecUnit}` : ''}` : (f.SpecUnit ? `(${f.SpecUnit})` : '');
};

/** ค่าที่ QC บันทึกของ 1 ตัวอย่าง (แคตตาล็อก = รหัส + ความหมาย) */
const sampleText = (f) => {
  if (!blank(f.FeatureCatalogValue)) return f.CatalogName ? `${f.CatalogName}` : String(f.FeatureCatalogValue);
  return blank(f.Value) ? '' : String(f.Value).trim();
};

/** ผลประเมินของ 1 ตัวอย่าง: 'pass' | 'fail' | '' */
const sampleEval = (f) => {
  if (!blank(f.FeatureCatalogValue) && f.CatalogAR) return up(f.CatalogAR) === 'R' ? 'fail' : up(f.CatalogAR) === 'A' ? 'pass' : '';
  const v = num(f.Value);
  if (v === null || (f.SpecLower == null && f.SpecUpper == null)) return '';
  if (f.SpecLower != null && v < Number(f.SpecLower)) return 'fail';
  if (f.SpecUpper != null && v > Number(f.SpecUpper)) return 'fail';
  return 'pass';
};

/** ผลตรวจของ 1 lot → แถวของตาราง (รวมตัวอย่างของหัวข้อเดียวกัน) + ค่าท้ายเอกสาร */
export function groupFeatures(feats) {
  const rows = [];
  const foot = {};
  const byKey = new Map();
  for (const f of feats) {
    const code = up(f.FeatureCode);
    if (FOOT_CODES[code]) {
      const t = sampleText(f);
      if (t) foot[code] = foot[code] ? `${foot[code]}, ${t}` : t;
      continue;
    }
    const k = `${f.InspectionLotItem}|${f.WorkCenterCode}|${code}|${f.FeatureOrder}`;
    if (!byKey.has(k)) {
      const row = { key: k, code: f.FeatureCode, name: f.FeatureNameTH ? `${f.FeatureName} (${f.FeatureNameTH})` : f.FeatureName, spec: specText(f), critical: !!f.IsCritical, samples: [], by: '', at: '' };
      byKey.set(k, row);
      rows.push(row);
    }
    const row = byKey.get(k);
    row.samples.push({ n: f.FeatureSampleNumber, text: sampleText(f), eval: sampleEval(f), num: !blank(f.FeatureCatalogValue) ? null : num(f.Value) });
    if (f.ResultBy && !row.by) row.by = f.ResultBy;
    if (f.ResultAt && (!row.at || f.ResultAt > row.at)) row.at = f.ResultAt;
    if (f.FeatureObs && !blank(f.FeatureObs) && f.FeatureObs !== '_' && f.FeatureObs !== '-') row.obs = f.FeatureObs;
  }
  for (const r of rows) {
    const filled = r.samples.filter((s) => s.text !== '');
    const nums = filled.map((s) => s.num).filter((v) => v !== null);
    if (!filled.length) r.result = '';
    else if (filled.length === 1) r.result = filled[0].text;
    else {
      const distinct = [...new Set(filled.map((s) => s.text))];
      r.result = distinct.length === 1 ? `${distinct[0]} (×${filled.length})` : filled.map((s) => s.text).join(', ');
      if (nums.length > 1) r.result += `  [n=${nums.length} · ต่ำสุด ${fmtN(Math.min(...nums))} · สูงสุด ${fmtN(Math.max(...nums))} · เฉลี่ย ${fmtN(nums.reduce((a, b) => a + b, 0) / nums.length, 2)}]`;
    }
    const evals = r.samples.map((s) => s.eval).filter(Boolean);
    r.eval = evals.includes('fail') ? 'fail' : evals.length ? 'pass' : '';
    r.filled = filled.length;
  }
  return { rows, foot };
}

const EVAL_TEXT = { pass: 'ผ่าน', fail: 'ไม่ผ่าน', '': '' };
const udText = (l) => (l.UsageDecision ? `${l.UsageDecision}${l.UDAR ? ` (${up(l.UDAR) === 'A' ? 'ยอมรับ' : up(l.UDAR) === 'R' ? 'ปฏิเสธ' : l.UDAR})` : ''}` : 'ยังไม่ตัดสิน');

/* ═══ โมเดลเอกสาร (ใช้ร่วมกัน: ตัวอย่างบนเว็บ · Excel · PDF) ═══════════════ */
// { id, sheetName, title, subtitle, headerPairs: [[label, value]], table: { columns: [{key,label,width,align}], rows: [{...,_tone}] }, footerPairs, note, orientation }

const docTitle = (doc) => (doc.code ? `${doc.code} · ${doc.title}` : doc.title);
const sourceNote = (doc) => `ที่มา: MES (WISEUP) · Template "${doc.title}" (BI_TemplateReport ID ${doc.mesId}) · ข้อมูลอ่านตรงจาก MIP_QM01 / RMM_GuideLine ณ เวลาที่ค้น`;

const FORM_COLUMNS = [
  { key: 'no', label: '#', width: 5, align: 'center' },
  { key: 'name', label: 'หัวข้อตรวจ', width: 34 },
  { key: 'spec', label: 'Spec', width: 22 },
  { key: 'result', label: 'ผลตรวจ', width: 40 },
  { key: 'eval', label: 'ประเมิน', width: 10, align: 'center' },
  { key: 'by', label: 'บันทึกโดย / เวลา', width: 24 },
];

export function buildFormModel(doc, lot, feats) {
  const { rows, foot } = groupFeatures(feats);
  const headerPairs = doc.head.map((k) => [H[k][0], H[k][1](lot, feats) || '']);
  const tableRows = rows.map((r, i) => ({
    no: i + 1,
    name: r.critical ? `${r.name} *` : r.name,
    spec: r.spec,
    result: r.result || '—',
    eval: EVAL_TEXT[r.eval],
    by: join(r.by, r.at ? r.at.slice(0, 16) : ''),
    _tone: r.eval === 'fail' ? 'bad' : r.eval === 'pass' ? 'ok' : '',
  }));
  const footerPairs = [
    [FOOT_CODES.WSZ0123, foot.WSZ0123 || ''],
    ['ผลตัดสินการใช้ (UD)', udText(lot)],
    [FOOT_CODES.WSZ4021, foot.WSZ4021 || (lot.UDObs && lot.UDObs !== '_' ? lot.UDObs : '')],
    ['ปิดล็อตโดย / เวลา', join(lot.ClosedBy, lot.ClosedAt ? lot.ClosedAt.slice(0, 16) : '') || 'ยังไม่ปิดล็อต'],
    [FOOT_CODES.WSZ4022, foot.WSZ4022 || ''],
    [FOOT_CODES.WSZ4023, foot.WSZ4023 || ''],
    ['สถานะปล่อยของ (Stock release)', lot.StockRelease || ''],
    ['ล็อตแบบ Manual', lot.IsManual || ''],
  ];
  return {
    id: `${doc.key}-${lot.InspectionLotID}`,
    sheetName: `${doc.code || doc.key} ${lot.InspectionLot}`,
    title: docTitle(doc),
    subtitle: `${doc.th} · Inspection lot ${lot.InspectionLot} · Batch ${lot.Batch}`,
    headerPairs,
    table: { columns: FORM_COLUMNS, rows: tableRows },
    footerPairs,
    note: rows.length ? `${sourceNote(doc)} · * = หัวข้อวิกฤต (Critical)` : `${sourceNote(doc)} · * = หัวข้อวิกฤต (Critical) · ล็อตนี้ยังไม่มีผลตรวจ`,
    orientation: 'portrait', kind: 'form',
    stats: { items: rows.length, fail: rows.filter((r) => r.eval === 'fail').length, empty: rows.filter((r) => !r.filled).length },
  };
}

const FLAT_COLUMNS = [
  { key: 'InspectionLot', label: 'Inspection lot', width: 18 },
  { key: 'GRDate', label: 'GR date', width: 13 },
  { key: 'MaterialNumber', label: 'Material', width: 18 },
  { key: 'MaterialName', label: 'ชื่อวัตถุดิบ', width: 28 },
  { key: 'Batch', label: 'Batch', width: 15 },
  { key: 'Supplier', label: 'ผู้ขาย', width: 28 },
  { key: 'Plan', label: 'แผนตรวจ', width: 20 },
  { key: 'FeatureCode', label: 'รหัสหัวข้อ', width: 10 },
  { key: 'FeatureName', label: 'หัวข้อตรวจ', width: 30 },
  { key: 'Sample', label: 'ตัวอย่าง', width: 8, align: 'center' },
  { key: 'Value', label: 'ค่าที่บันทึก', width: 18 },
  { key: 'Catalog', label: 'ค่าแคตตาล็อก', width: 18 },
  { key: 'Lower', label: 'Spec ล่าง', width: 9, align: 'right' },
  { key: 'Target', label: 'เป้า', width: 9, align: 'right' },
  { key: 'Upper', label: 'Spec บน', width: 9, align: 'right' },
  { key: 'Unit', label: 'หน่วย', width: 7 },
  { key: 'Eval', label: 'ประเมิน', width: 8, align: 'center' },
  { key: 'ResultBy', label: 'บันทึกโดย', width: 16 },
  { key: 'ResultAt', label: 'เวลาบันทึก', width: 16 },
  { key: 'UD', label: 'Usage decision', width: 20 },
];

export function buildFlatModel(doc, lots, features) {
  const lotById = new Map(lots.map((l) => [l.InspectionLotID, l]));
  const rows = features.map((f) => {
    const l = lotById.get(f.InspectionLotID) || {};
    const ev = sampleEval(f);
    return {
      InspectionLot: l.InspectionLot, GRDate: l.GRDate, MaterialNumber: l.MaterialNumber, MaterialName: matName(l), Batch: l.Batch,
      Supplier: join(l.SupplierID, l.SupplierName), Plan: join(l.PlanCode, l.PlanName),
      FeatureCode: f.FeatureCode, FeatureName: f.FeatureName, Sample: f.FeatureSampleNumber,
      Value: blank(f.Value) ? '' : String(f.Value), Catalog: blank(f.FeatureCatalogValue) ? '' : join(f.FeatureCatalogValue, f.CatalogName),
      Lower: f.SpecLower ?? '', Target: f.SpecTarget ?? '', Upper: f.SpecUpper ?? '', Unit: f.SpecUnit || '',
      Eval: EVAL_TEXT[ev], ResultBy: f.ResultBy || '', ResultAt: f.ResultAt || '', UD: l.UsageDecision || '',
      _tone: ev === 'fail' ? 'bad' : '',
    };
  });
  return {
    id: `${doc.key}-all`, sheetName: doc.title, title: docTitle(doc), subtitle: `${doc.th} · ${lots.length} ล็อต · ${rows.length} แถว`,
    headerPairs: [], table: { columns: FLAT_COLUMNS, rows }, footerPairs: [], note: sourceNote(doc), orientation: 'landscape', kind: 'flat',
    stats: { items: rows.length, fail: rows.filter((r) => r._tone === 'bad').length, empty: 0 },
  };
}

const UD_COLUMNS = [
  { key: 'InspectionLot', label: 'Inspection lot', width: 18 },
  { key: 'GRDate', label: 'GR date', width: 13 },
  { key: 'MaterialNumber', label: 'Material', width: 18 },
  { key: 'MaterialName', label: 'ชื่อวัตถุดิบ', width: 28 },
  { key: 'Batch', label: 'Batch', width: 15 },
  { key: 'StorageLocation', label: 'SLoc', width: 7 },
  { key: 'Supplier', label: 'ผู้ขาย', width: 28 },
  { key: 'PONumber', label: 'PO', width: 14 },
  { key: 'POLine', label: 'Item', width: 6, align: 'right' },
  { key: 'Qty', label: 'จำนวน', width: 12, align: 'right' },
  { key: 'StockRelease', label: 'Stock release', width: 13 },
  { key: 'ClosedAt', label: 'ปิดล็อต', width: 16 },
  { key: 'ClosedBy', label: 'ปิดโดย', width: 16 },
  { key: 'UD', label: 'Usage decision', width: 24 },
  { key: 'UDObs', label: 'หมายเหตุ', width: 20 },
  { key: 'LotCreated', label: 'สร้างล็อต', width: 16 },
  { key: 'IsManual', label: 'Manual', width: 7, align: 'center' },
];

export function buildUdModel(doc, lots) {
  const rows = lots.map((l) => ({
    InspectionLot: l.InspectionLot, GRDate: l.GRDate, MaterialNumber: l.MaterialNumber, MaterialName: matName(l), Batch: l.Batch,
    StorageLocation: l.StorageLocation, Supplier: join(l.SupplierID, l.SupplierName), PONumber: l.PONumber || '', POLine: l.POLine ?? '',
    Qty: qty(l), StockRelease: l.StockRelease || '', ClosedAt: l.ClosedAt || '', ClosedBy: l.ClosedBy || '', UD: udText(l),
    UDObs: l.UDObs && l.UDObs !== '_' ? l.UDObs : '', LotCreated: l.LotCreated || '', IsManual: l.IsManual || '',
    _tone: up(l.UDAR) === 'R' ? 'bad' : !l.UsageDecision ? 'orange' : '',
  }));
  return {
    id: `${doc.key}-all`, sheetName: doc.title, title: docTitle(doc), subtitle: `${doc.th} · ${lots.length} ล็อต`,
    headerPairs: [], table: { columns: UD_COLUMNS, rows }, footerPairs: [], note: sourceNote(doc), orientation: 'landscape', kind: 'ud',
    stats: { items: rows.length, fail: rows.filter((r) => r._tone === 'bad').length, empty: rows.filter((r) => r._tone === 'orange').length },
  };
}

/* ═══ ฟอร์มจริง (ไฟล์ต้นฉบับ src/assets/templates/*.xlsx — mesFormXlsx.js เติมค่าลงไฟล์) ═══════════════════ */
/** '2026-12-11' / '2026-12-11 13:23:27' → '11/12/26' */
const dmy = (v) => { const m = String(v || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1].slice(2)}` : (v ? String(v) : ''); };
/** ค่าของหัวข้อ (ตามลำดับตัวอย่าง 1, 2, …) */
const samplesOf = (feats, code) => feats.filter((f) => up(f.FeatureCode) === code).sort((a, b) => (a.FeatureSampleNumber || 0) - (b.FeatureSampleNumber || 0)).map((f) => (blank(f.Value) ? '' : String(f.Value).trim()));
const avgOf = (vals) => { const n = vals.map(num).filter((x) => x !== null); return n.length ? fmtN(n.reduce((a, b) => a + b, 0) / n.length, 2) : ''; };
const first = (...v) => v.find((x) => !blank(x)) ?? '';

// F3QCRM73 INCOMING FROZEN FISH REPORT — 1 แถวต่อ 1 ล็อต (คอลัมน์ A–AI ของฟอร์ม)
export const RM73_COLUMNS = [
  ['A', 'Receiving Date', 9], ['B', 'Supplier', 22], ['C', 'Truck no.', 9], ['D', 'Master vessel', 12], ['E', 'Fishing vessel', 12], ['F', 'Hatching No', 8],
  ['G', 'Mat. Code', 13], ['H', 'Batch no.', 11], ['I', 'Weight (kg)', 9], ['J', 'Unloading start time', 9], ['K', 'BBT(°c) at loading', 9],
  ['L', 'Histamine Composite 1', 6], ['M', '2', 5], ['N', '3', 5], ['O', '4', 5], ['P', '5', 5], ['Q', '6', 5],
  ['R', 'Histamine Individual 1', 6], ['S', '2', 5], ['T', '3', 5],
  ['U', '% Salt 1', 5], ['V', '2', 5], ['W', '3', 5], ['X', 'AVG.', 5],
  ['Y', 'Recheck %Salt 1', 5], ['Z', '2', 5], ['AA', '3', 5], ['AB', 'AVG.', 5],
  ['AC', 'Sensory Pass', 6], ['AD', 'Sensory Fail', 6], ['AE', 'Decision Code', 7], ['AF', 'IR/NCP No.', 8],
  ['AG', 'Comment/ Corrective Action', 22], ['AH', 'Checked by/date', 14], ['AI', 'Reviewed by/date', 14],
].map(([col, label, width]) => ({ key: col, label, width, align: width <= 7 ? 'center' : undefined }));

const SENSORY = ['WSZ0111', 'WSZ0112', 'WSZ0113'];   // Texture / Color / Odor

export function rm73Row(lot, feats) {
  const temp = samplesOf(feats, 'WSZ0110').map(num).filter((x) => x !== null);
  const hist = samplesOf(feats, 'WSZ0130');
  const salt = samplesOf(feats, 'WSZ0125').slice(0, 3);
  const sens = feats.filter((f) => SENSORY.includes(up(f.FeatureCode)) && !blank(f.FeatureCatalogValue));
  const sensFail = sens.some((f) => up(f.CatalogAR) === 'R');
  const resultAt = feats.map((f) => f.ResultAt).filter(Boolean).sort().pop();
  const by = (code, at) => join(featValue(feats, code), at ? dmy(at) : '');
  const r = {
    A: dmy(lot.GRDate) || featValue(feats, 'WSZ0101'),
    B: lot.SupplierName || '',
    C: first(lot.TruckNumber, featValue(feats, 'WSZ0138')),
    D: first(featValue(feats, 'WSZ0134'), lot.MerchantVessel),
    E: first(featValue(feats, 'WSZ0135'), lot.FishingVessel),
    F: first(featValue(feats, 'WSZ0136'), lot.HatchNo),
    G: lot.MaterialNumber || '',
    H: lot.Batch || '',
    I: first(featValue(feats, 'WSZ0107'), lot.EntryQty == null ? '' : fmtN(lot.EntryQty)),
    J: '',
    K: temp.length ? (temp.length === 1 ? fmtN(temp[0], 1) : `${fmtN(Math.min(...temp), 1)} ถึง ${fmtN(Math.max(...temp), 1)}`) : '',
    U: salt[0] || '', V: salt[1] || '', W: salt[2] || '', X: avgOf(salt),
    AC: sens.length && !sensFail ? '/' : '', AD: sensFail ? '/' : '',
    AE: first(featValue(feats, 'WSZ0123'), String(lot.UsageDecision || '').split(':')[0]),
    AF: '',
    AG: featValue(feats, 'WSZ4021'),
    AH: by('WSZ4022', resultAt),
    AI: by('WSZ4023', lot.ClosedAt),
    _tone: sensFail || up(lot.UDAR) === 'R' ? 'bad' : '',
  };
  ['L', 'M', 'N', 'O', 'P', 'Q'].forEach((c, i) => { r[c] = hist[i] || ''; });
  return r;
}

export function buildRm73Model(doc, lots, featsByLot) {
  const rows = lots.slice().sort((a, b) => String(a.GRDate || '').localeCompare(String(b.GRDate || '')) || a.InspectionLotID - b.InspectionLotID)
    .map((l) => rm73Row(l, featsByLot.get(l.InspectionLotID) || []));
  return {
    id: `${doc.key}-all`, sheetName: 'F3QCRM73', title: 'F3QCRM73 · INCOMING FROZEN FISH REPORT', subtitle: `บริษัท ไอ-เทล คอร์ปอเรชั่น จำกัด (มหาชน) · ${lots.length} ล็อต (1 แถว / ล็อต) · HACCP`,
    headerPairs: [], table: { columns: RM73_COLUMNS, rows }, footerPairs: [],
    note: 'หมายเหตุ กรณีไม่มีข้อมูลในส่วนที่เกี่ยวข้อง ให้ใช้ "N/A" (Not Applicable) และ "-" สำหรับ ส่วนที่ไม่มีข้อมูล · ช่องที่ MES ไม่ได้บันทึก (Unloading start time, Histamine Individual, Recheck %Salt, IR/NCP) เว้นว่างไว้ให้กรอก',
    orientation: 'landscape', kind: 'flat', form: 'F3QCRM73',
    stats: { items: rows.length, fail: rows.filter((r) => r._tone === 'bad').length, empty: 0 },
  };
}

// F3QCXXD9-1 Material Inspection report — 1 แถวต่อ 1 ค่าที่บันทึก (หัวข้อ × ตัวอย่าง) คอลัมน์ A–O ของฟอร์ม
export const XXD9_COLUMNS = [
  ['A', 'InspectionMaterial', 18], ['B', 'InspectionMaterialBatch', 14], ['C', 'GRDate', 10], ['D', 'ManufacturingDate', 11], ['E', 'SupplierName', 22],
  ['F', 'PONumber', 11], ['G', 'POLine', 6], ['H', 'InspectionLot', 13], ['I', 'ID', 5], ['J', 'FeatureOrder', 7], ['K', 'FeatureName', 22],
  ['L', 'Value_FreeText', 14], ['M', 'Value_Quantitative', 10], ['N', 'FeatureCatalogValue', 16], ['O', 'InspectionClosedDate', 12],
].map(([col, label, width]) => ({ key: col, label, width, align: ['G', 'I', 'J'].includes(col) ? 'center' : col === 'M' ? 'right' : undefined }));

export function buildXxd9Model(doc, lots, feats) {
  const lotById = new Map(lots.map((l) => [l.InspectionLotID, l]));
  const rows = feats.map((f, i) => {
    const l = lotById.get(f.InspectionLotID) || {};
    const ev = sampleEval(f);
    return {
      A: l.MaterialNumber || '', B: l.Batch || '', C: dmy(l.GRDate), D: dmy(l.ManufacturingDate), E: l.SupplierName || '',
      F: l.PONumber || '', G: l.POLine ?? '', H: l.InspectionLot || '', I: i + 1, J: f.FeatureOrder ?? '', K: f.FeatureName || f.FeatureCode,
      L: f.IsFreeText && !blank(f.Value) ? String(f.Value) : '', M: f.IsQuantitative && !blank(f.Value) ? String(f.Value) : '',
      N: blank(f.FeatureCatalogValue) ? '' : join(`${f.FeatureCatalogValue}:`, f.CatalogName), O: dmy(l.ClosedAt),
      _tone: ev === 'fail' ? 'bad' : '',
    };
  });
  return {
    id: `${doc.key}-all`, sheetName: 'F3QCXXD9-1', title: 'F3QCXXD9-1 · Material Inspection report', subtitle: `i-Tail Corporation Public Company Limited · ${lots.length} ล็อต · ${rows.length} แถว`,
    headerPairs: [], table: { columns: XXD9_COLUMNS, rows }, footerPairs: [], note: sourceNote(doc), orientation: 'landscape', kind: 'flat', form: 'F3QCXXD9',
    stats: { items: rows.length, fail: rows.filter((r) => r._tone === 'bad').length, empty: 0 },
  };
}

/**
 * ข้อมูลจาก /api/mesdoc/by-batch → เอกสารที่ใช้ได้ทั้งหมด
 * @returns [{ doc, lots: [lot], models: [model] }] — เรียงตาม MES_DOCS, เฉพาะเอกสารที่มีล็อตเข้าเงื่อนไข
 */
export function buildMesDocs(data) {
  const lots = data?.lots || [];
  const feats = data?.features || [];
  const featsByLot = new Map();
  for (const f of feats) {
    if (!featsByLot.has(f.InspectionLotID)) featsByLot.set(f.InspectionLotID, []);
    featsByLot.get(f.InspectionLotID).push(f);
  }
  const out = [];
  for (const doc of MES_DOCS) {
    const docLots = lots.filter((l) => docAppliesTo(doc, planGroupOf(l.PlanCode)));
    if (!docLots.length) continue;
    let models;
    if (doc.kind === 'form') models = docLots.map((l) => buildFormModel(doc, l, featsByLot.get(l.InspectionLotID) || []));
    else if (doc.kind === 'f3qcrm73') models = [buildRm73Model(doc, docLots, featsByLot)];
    else if (doc.kind === 'f3qcxxd9') models = [buildXxd9Model(doc, docLots, feats.filter((f) => docLots.some((l) => l.InspectionLotID === f.InspectionLotID)))];
    else if (doc.kind === 'flat') {
      const ids = new Set(docLots.map((l) => l.InspectionLotID));
      models = [buildFlatModel(doc, docLots, feats.filter((f) => ids.has(f.InspectionLotID)))];
    } else models = [buildUdModel(doc, docLots)];
    out.push({ doc, lots: docLots, models });
  }
  return out;
}
