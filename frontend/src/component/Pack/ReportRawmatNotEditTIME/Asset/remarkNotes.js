// หมายเหตุ (Remark) ของรายงาน F3PFPF67 ที่ยาวเกินช่อง: ช่องหมายเหตุแสดงส่วนต้น + " …(ดูข้อ n)" แล้วข้อความเต็มไปอยู่หน้า "หมายเหตุเพิ่มเติม" ท้ายเอกสาร
// ใช้ร่วม: PDF (delayReportPdf.js — วัดความกว้างจริงของตัวอักษร) และ Excel (delayReportExcel.js — นับตัวอักษร)
import { reportRemark } from '../../../Sheet/Asset/fishBatch.js';

export const NOTES_TITLE = 'หมายเหตุเพิ่มเติม (ต่อจากช่องหมายเหตุ)';
export const moreText = (n) => ` …(ดูข้อ ${n})`;

// Thai vowels / tone marks above or below a letter take no width of their own and never start a line
const MARK = /[\u0E31\u0E34-\u0E3A\u0E47-\u0E4E]/;
export const isMark = (ch) => MARK.test(ch);
/** width of a text in "letters": the marks above / below are not counted */
export const letterCount = (text) => Array.from(String(text ?? '')).filter((ch) => !isMark(ch)).length;

/** the longest start of `text` that still fits with `suffix` after it — never cut between a letter and its mark */
export const cutToFit = (text, suffix, fits) => {
  const chars = Array.from(String(text));
  let lo = 0; let hi = chars.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (fits(chars.slice(0, mid).join('').trimEnd() + suffix)) lo = mid; else hi = mid - 1;
  }
  let end = lo;
  while (end > 0 && end < chars.length && isMark(chars[end])) end -= 1;
  // cut after a whole stay / part (" → ", " · ") when there is one, else at a space: never half a room name ("CHILL 1…" of "CHILL 11")
  if (end < chars.length && chars[end] !== ' ') {
    const head = chars.slice(0, end).join('');
    const part = Math.max(head.lastIndexOf(' → '), head.lastIndexOf(' · '));
    const space = head.lastIndexOf(' ');
    if (part > end * 0.3) end = Array.from(head.slice(0, part)).length;
    else if (space > end * 0.6) end = Array.from(head.slice(0, space)).length;
  }
  return chars.slice(0, end).join('').trimEnd() + suffix;
};

/**
 * rows → { cells, notes }: cells[i] = the text for the Remark cell of rows[i] · notes = [{ n, index, text }] of the rows whose remark did not fit,
 * numbered 1, 2, … in the order of the rows (index = position in rows, for "หน้า / แถว")
 */
export const remarkNotes = (rows, fits) => {
  const notes = [];
  const cells = rows.map((row, index) => {
    const full = reportRemark(row);
    if (!full || fits(full)) return full;
    const n = notes.length + 1;
    notes.push({ n, index, text: full });
    return cutToFit(full, moreText(n), fits);
  });
  return { cells, notes };
};

/** where a row is printed: page and line on the form (17 lines a page) */
export const placeOf = (index, rowsPerPage) => ({ page: Math.floor(index / rowsPerPage) + 1, line: (index % rowsPerPage) + 1 });
