-- เวลาเข้า/ออกห้องเย็นใหญ่ ครั้งที่ 1 / 2 ที่พิมพ์ในฟอร์ม "ใส่รถเข็น" (ปุ่ม Stuff Chunk, /prep/Sheet) แสดงบนสลีปเท่านั้น — lib/coldRoomTimes.js, lib/stuffChunk.js
-- เก็บแยกจาก History.cs_come_cold_date / cs_out_cold_date (เวลาเข้า/ออกจริงของระบบ) เพราะคอลัมน์นั้นใช้คำนวณ Delay
-- เพิ่มคอลัมน์ว่าง (NULL) 4 ช่องในตาราง StuffChunkTime อย่างเดียว ไม่แก้ / ลบของเดิม · รันซ้ำได้ (มีแล้ว = ข้าม) · backend เพิ่มเองตอนใช้ครั้งแรกด้วย (คำสั่งเดียวกัน)
-- ย้อนกลับ: กลับไปใช้โค้ดเดิมได้ทันที คอลัมน์ที่เพิ่มไม่กระทบโค้ดเก่า ไม่ต้องลบ
IF OBJECT_ID(N'dbo.StuffChunkTime', N'U') IS NOT NULL AND COL_LENGTH(N'dbo.StuffChunkTime', N'cold1_start') IS NULL
    ALTER TABLE dbo.StuffChunkTime ADD
        cold1_start DATETIME NULL,
        cold1_end   DATETIME NULL,
        cold2_start DATETIME NULL,
        cold2_end   DATETIME NULL;
