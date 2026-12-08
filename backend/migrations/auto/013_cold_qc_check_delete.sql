-- ลบรายการ QC Check ที่บันทึกผิด = ซ่อนจากหน้าจอ (ไม่ DELETE แถว) ยังตรวจย้อนหลังได้ว่าใครลบเมื่อไร — เพิ่มคอลัมน์อย่างเดียว
-- รันซ้ำได้ (มีคอลัมน์แล้ว = ข้าม) · ต้องรันหลัง 011_cold_qc_check.sql · backend/lib/coldQcCheck.js ก็เพิ่มให้เองตอนใช้ครั้งแรก
IF OBJECT_ID(N'dbo.ColdQcCheck', N'U') IS NOT NULL AND COL_LENGTH(N'dbo.ColdQcCheck', N'deleted_at') IS NULL
    ALTER TABLE dbo.ColdQcCheck ADD deleted_at DATETIME NULL, deleted_by NVARCHAR(100) NULL;
