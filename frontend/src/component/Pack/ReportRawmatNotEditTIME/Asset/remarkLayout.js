// ช่องหมายเหตุ (Remark) ของรายงาน F3PFPF67: 1 บรรทัดต่อ 1 เรื่อง (หมายเหตุที่พิมพ์, แต่ละห้องเย็น / การย้ายห้อง — fishBatch.reportRemarkLines)
// แถวที่มีหลายบรรทัดสูงขึ้นเอง ส่วนแถวว่างท้ายหน้าเตี้ยลงแทน (กรอบตารางสูงเท่าเดิม) — ไม่พอ = ขึ้นหน้าใหม่
// ใช้ร่วม: PDF (delayReportPdf.js) และ Excel (delayReportExcel.js)

// Thai vowels / tone marks above or below a letter take no width of their own and never start a line
const MARK = /[\u0E31\u0E34-\u0E3A\u0E47-\u0E4E]/;
export const isMark = (ch) => MARK.test(ch);
/** width of a text in "letters": the marks above / below are not counted */
export const letterCount = (text) => Array.from(String(text ?? '')).filter((ch) => !isMark(ch)).length;

/**
 * Rows → pages of the form: heights[i] = height row i needs · slots = lines of the form on a page (17) · budget = height of those lines together
 * · minH = the least height of an empty line. A page takes rows while the rest of its lines can still get minH each.
 * → [[row indexes of page 1], [page 2], …] (no rows = one empty page)
 */
export const paginateByHeight = (heights, slots, budget, minH) => {
  const pages = [];
  let cur = []; let used = 0;
  heights.forEach((h, i) => {
    const fits = cur.length < slots && used + h + (slots - cur.length - 1) * minH <= budget + 0.01;
    if (!fits && cur.length) { pages.push(cur); cur = []; used = 0; }
    cur.push(i); used += h;
  });
  if (cur.length || !pages.length) pages.push(cur);
  return pages;
};

/** heights of all `slots` lines of one page: the rows' own heights, then the rest shared by the empty lines */
export const pageHeights = (rowHeights, slots, budget, minH) => {
  const used = rowHeights.reduce((a, h) => a + h, 0);
  const empty = slots - rowHeights.length;
  const each = empty > 0 ? Math.max(minH, (budget - used) / empty) : 0;
  return [...rowHeights, ...Array(Math.max(0, empty)).fill(each)];
};
