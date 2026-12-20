// รัน: node --test backend/tests/ — lib/noDcsRooms.js (ย้ายห้องเย็นใหญ่ระหว่างห้องที่คุมดีเลย์กับห้องที่ไม่คุม)
const test = require("node:test");
const assert = require("node:assert/strict");
const { hmmToMinutes, minutesToHmm, coldTimeAfterMove, isNoDcsRoom } = require("../lib/noDcsRooms");

// เวลาที่เหลือตามสูตรของทุกหน้า: cold_time - (now - เวลาเข้าห้องเย็นใหญ่ล่าสุด)
const left = (coldTime, elapsed) => hmmToMinutes(coldTime) - elapsed;

test("hours.minutes <-> minutes", () => {
  assert.equal(hmmToMinutes(1.3), 90);
  assert.equal(hmmToMinutes(-0.15), -15);
  assert.equal(hmmToMinutes(0), 0);
  assert.equal(hmmToMinutes(null), null);
  assert.equal(hmmToMinutes("x"), null);
  assert.equal(minutesToHmm(90), 1.3);
  assert.equal(minutesToHmm(-15), -0.15);
  assert.equal(minutesToHmm(59.6), 1); // ปัดเป็น 60 นาที = 1.00
});

test("ห้องคุมดีเลย์ -> ห้องไม่คุม: เก็บเวลาที่เหลือ ณ ตอนย้าย", () => {
  assert.equal(isNoDcsRoom(14), true);
  assert.equal(isNoDcsRoom(11), false);
  // มีเวลา 2 ชม. อยู่ห้อง 11 มา 60 นาที แล้วย้ายไปห้อง 14 → เหลือ 1.00
  assert.equal(coldTimeAfterMove(11, 14, 2, 60), 1);
  // เกินมาแล้ว 30 นาที → -0.30
  assert.equal(coldTimeAfterMove(11, 14, 2, 150), -0.3);
  // เกินอยู่แล้ว -0.10 แล้วอยู่ต่ออีก 20 นาที → -0.30
  assert.equal(coldTimeAfterMove(11, 14, -0.1, 20), -0.3);
});

test("ห้องไม่คุม -> ห้องคุมดีเลย์: นับต่อจากตอนย้าย (ไม่นับเวลาในห้องไม่คุม)", () => {
  // เหลือ 1.00 ตอนเข้าห้องไม่คุม อยู่ไป 300 นาที แล้วย้ายเข้าห้องคุม
  const ct = coldTimeAfterMove(14, 11, 1, 300);
  assert.equal(left(ct, 300), 60); // ตอนย้าย: ยังเหลือ 60 นาทีเท่าเดิม
  assert.equal(left(ct, 330), 30); // 30 นาทีหลังย้าย: เหลือ 30 นาที
});

test("ย้ายหลายครั้ง: คุม -> ไม่คุม -> คุม -> ไม่คุม", () => {
  let ct = 2; // 120 นาที เข้าห้อง 11 ตอนนาทีที่ 0
  ct = coldTimeAfterMove(11, 10, ct, 40); // อยู่ห้องคุม 40 นาที
  ct = coldTimeAfterMove(10, 12, ct, 500); // ห้องไม่คุม 460 นาที (ไม่นับ)
  ct = coldTimeAfterMove(12, 25, ct, 530); // ห้องคุมอีก 30 นาที
  assert.equal(hmmToMinutes(ct), 120 - 40 - 30); // นับเฉพาะ 70 นาทีในห้องคุม
});

test("ไม่ต้องปรับ: ประเภทห้องเดิม หรือไม่ใช่ห้องเย็นใหญ่", () => {
  assert.equal(coldTimeAfterMove(11, 12, 2, 60), null);
  assert.equal(coldTimeAfterMove(10, 14, 2, 60), null);
  assert.equal(coldTimeAfterMove(3, 14, 2, 60), null);
  assert.equal(coldTimeAfterMove(11, 14, "x", 60), null);
  assert.equal(coldTimeAfterMove(11, 14, null, 60), null); // ไม่มีเวลามาตรฐาน: ไม่แตะ
});
