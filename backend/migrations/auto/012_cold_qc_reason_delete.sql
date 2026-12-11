-- ลบสาเหตุของปุ่ม "QC Check" = ซ่อนออกจากรายการ (ไม่ DELETE แถว) ประวัติที่บันทึกไว้ใน ColdQcCheck ยังอ่านชื่อสาเหตุได้ — เพิ่มคอลัมน์อย่างเดียว
-- รันซ้ำได้ (มีคอลัมน์แล้ว = ข้าม) · ต้องรันหลัง 011_cold_qc_check.sql · backend/lib/coldQcCheck.js ก็เพิ่มให้เองตอนใช้ครั้งแรก
IF OBJECT_ID(N'dbo.ColdQcReason', N'U') IS NOT NULL AND COL_LENGTH(N'dbo.ColdQcReason', N'deleted_at') IS NULL
    ALTER TABLE dbo.ColdQcReason ADD deleted_at DATETIME NULL, deleted_by NVARCHAR(100) NULL;
