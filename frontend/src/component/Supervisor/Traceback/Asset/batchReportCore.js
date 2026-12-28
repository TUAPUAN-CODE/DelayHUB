// ส่วนของแท็บ "รายงาน Batch" ที่ไม่ผูกกับหน้าจอ / ไฟล์ฟอร์ม (ทดสอบด้วย node ได้ — tests/tracebackReport.test.mjs)
//   sortGroups  : ลำดับแถวของตารางหลักตามช่อง "เรียงลำดับผลลัพธ์" (traceForm.js BACK_SORT_OPTIONS)
//   woText      : ช่อง WO ส่วนผสม / เคมี (แยก "อ่านไม่สำเร็จ" ออกจาก "ไม่ได้กรอก")
//   missingList : เหตุผลที่ Batch ที่ค้นหาไม่ขึ้นในตาราง (data.missing ของ /batch-report)
//   reportNotes / mesNotes : ทุกเรื่องที่ทำให้รายงานไม่ครบ — ใช้ข้อความเดียวกันบนหน้าจอ ใน Excel และ PDF
import { fmtDay } from './tracebackCore.js';

const text = (a, b) => String(a || '').localeCompare(String(b || ''));
const code = (a, b) => String(a || '').localeCompare(String(b || ''), 'th', { numeric: true });
const total = (g) => [...g.ids.values()].reduce((a, w) => a + w, 0);

/** the searched Batch order first, then the newest production day, then line / document (the order of the table when nothing is chosen) */
const searchOrder = (codes) => {
  const at = new Map(codes.map((c, i) => [c, i]));
  const rank = (g) => Math.min(at.get(g.batch) ?? 999, at.get(g.batch_2x) ?? 999);
  return (a, b) => rank(a) - rank(b) || text(a.batch, b.batch) || text(b.day, a.day) || text(a.line, b.line) || text(a.doc_no, b.doc_no) || text(a.mat, b.mat);
};

const FIELD = { doc_no: 'doc_no', code: 'product_code', batch: 'batch', mat_2x: 'mat_2x', batch_2x: 'batch_2x' };
/** groups = the rows of the main table before they get their TB number; rows that have no value for the chosen order stay at the end */
export const sortGroups = (groups, codes = [], sort = 'search') => {
  const base = searchOrder(codes);
  const list = [...groups].sort(base);
  const blankLast = (value, compare) => (a, b) => (value(a) ? 0 : 1) - (value(b) ? 0 : 1) || (value(a) ? compare(value(a), value(b)) : 0);
  const [, field, dir] = String(sort || '').match(/^(.*)_(asc|desc)$/) || [];
  let by = null;
  if (field === 'pack_date') by = dir === 'desc' ? blankLast((g) => g.last, (x, y) => text(y, x)) : blankLast((g) => g.first, text);
  else if (field === 'weight') by = (a, b) => total(b) - total(a);
  else if (FIELD[field]) by = blankLast((g) => g[FIELD[field]], dir === 'desc' ? (x, y) => code(y, x) : code);
  return by ? list.sort((a, b) => by(a, b) || base(a, b)) : list;
};

/** the starting Batches of the rows of the table (what the MES knows), in the order of the search — independent of the chosen sort */
export const startingBatches = (rows = [], codes = []) => {
  const seen = new Map();
  rows.forEach((r) => {
    if (!r.batch_before || !(Number(r.weight_RM) > 0)) return;
    const g = seen.get(r.batch_before) || { batch: r.batch_before, batch_2x: r.batch_after || '' };
    if (codes.includes(r.batch_after)) g.batch_2x = r.batch_after;
    seen.set(r.batch_before, g);
  });
  return [...seen.values()].sort(searchOrder(codes)).map((g) => g.batch);
};

/** the column "WO ส่วนผสม / เคมี": the WONo of the row · could not be read is not the same as "—" (none was entered) */
export const WO_UNREAD = 'อ่านไม่สำเร็จ';
export const woText = (r) => (r.wos?.length ? r.wos.map((w) => w.wo_no).join(', ') : r.wo_error ? WO_UNREAD : '—');

/** one Batch of data.missing → why it is not in the table ('' = nothing to say) */
export const missingReason = (m) => {
  if (!m.total) return 'ไม่มี Batch นี้ใน PFCM';
  const why = [];
  if (m.unpacked) why.push(`ยังไม่บรรจุเสร็จ ${m.unpacked} รายการ`);
  if (m.packed) why.push(`บรรจุเสร็จแล้ว ${m.packed} รายการ`);
  if (m.other_day) why.push(`บรรจุเสร็จวันอื่น ${m.other_day} รายการ (${m.first === m.last ? fmtDay(m.first) : `${fmtDay(m.first)} - ${fmtDay(m.last)}`})`);
  if (m.other) why.push(`ไม่ตรงกับเงื่อนไขอื่นที่ใส่ ${m.other} รายการ`);
  if (!why.length && m.zero) why.push(`น้ำหนักเป็น 0 ทั้งหมด ${m.zero} รายการ`);
  return why.join(' · ');
};
/** data.missing → [{ batch, why }] of the Batches that have something to say */
export const missingList = (missing = []) => missing.map((m) => ({ batch: m.batch, why: missingReason(m) })).filter((m) => m.why);
/** the same as one line, for the files */
export const missingLine = (missing) => {
  const list = missingList(missing);
  return list.length ? `Batch ที่ค้นหาแต่ไม่มีในตาราง (${list.length}): ${list.map((m) => `${m.batch} = ${m.why}`).join(' | ')}` : '';
};
/** the Batches that show up when every status is searched */
export const hiddenByStatus = (missing = []) => missing.filter((m) => m.unpacked || m.packed);

/** mes = the result of loadMes (null = not loaded) → what the receiving documents of the report lack */
export const mesNotes = (mes) => {
  if (!mes) return [];
  const out = [];
  if (mes.error) {
    out.push(mes.done
      ? `เอกสารรับเข้า (MES) ไม่ครบ ได้ ${mes.done} จาก ${mes.total} Batch: ${mes.error}`
      : `ไม่มีเอกสารรับเข้า (MES) เพราะโหลดไม่สำเร็จ: ${mes.error}`);
  }
  if (mes.skipped.length) out.push(`เอกสารรับเข้า (MES) มีเฉพาะ ${mes.total} Batch แรก ยังไม่ได้ค้นอีก ${mes.skipped.length} Batch กรุณาค้นหาให้แคบลง`);
  if (mes.capped.length) out.push(`เอกสารรับเข้า (MES) มีเฉพาะล็อตล่าสุดส่วนแรกของ Batch ${mes.capped.join(', ')}`);
  return out;
};

/** data = the answer of /batch-report → { warn, bad }: warn = the result is cut or a Batch is not in it, bad = a part could not be read */
export const reportNotes = (data) => {
  const warn = [];
  const bad = [];
  if (data?.capped) warn.push('ผลลัพธ์ถึงเพดาน แสดงเฉพาะส่วนแรก — เพิ่มเงื่อนไขให้แคบลง');
  if (data?.supplier?.capped) warn.push(`ผู้ขายรายนี้มี Batch ในระบบ MES มากกว่าเพดาน จึงกรองจาก ${data.supplier.batches} Batch เท่านั้น ผลลัพธ์อาจไม่ครบ`);
  if (data?.errors?.delay) bad.push(`โหลดรายงาน Delay ไม่สำเร็จ: ${data.errors.delay}`);
  if (data?.errors?.packaging) bad.push(`โหลดรายงานบรรจุภัณฑ์ไม่สำเร็จ: ${data.errors.packaging}`);
  if (data?.errors?.wo) bad.push(`อ่าน WO ส่วนผสม / เคมี ไม่สำเร็จ: ${data.errors.wo}`);
  if (data?.errors?.missing) bad.push(`หาเหตุผลที่บาง Batch ไม่ขึ้นในตารางไม่สำเร็จ: ${data.errors.missing}`);
  return { warn, bad };
};
