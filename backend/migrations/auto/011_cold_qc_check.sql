-- ปุ่ม "QC Check" ของวัตถุดิบในห้องเย็น (Sheet): รายการสาเหตุที่ผู้ใช้เพิ่มเอง + สาเหตุที่บันทึกให้แต่ละรายการ — ตารางใหม่ ไม่แก้ของเดิม
-- รันซ้ำได้ (มีตารางแล้ว = ข้าม) · backend/lib/coldQcCheck.js ก็สร้างให้เองตอนใช้ครั้งแรก
-- reason_name ใช้ CI_AS: collation ของฐาน (CI_AI) อาจมองข้อความที่ต่างกันแค่วรรณยุกต์ว่าซ้ำกัน
IF OBJECT_ID(N'dbo.ColdQcReason', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.ColdQcReason (
        reason_id   INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_ColdQcReason PRIMARY KEY,
        reason_name NVARCHAR(200) COLLATE Thai_100_CI_AS NOT NULL,
        created_by  NVARCHAR(100) NULL,
        created_at  DATETIME      NOT NULL CONSTRAINT DF_ColdQcReason_created_at DEFAULT (GETDATE())
    );
    CREATE UNIQUE INDEX UX_ColdQcReason_name ON dbo.ColdQcReason (reason_name);
END
GO
IF OBJECT_ID(N'dbo.ColdQcCheck', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.ColdQcCheck (
        qc_check_id INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_ColdQcCheck PRIMARY KEY,
        mapping_id  INT           NOT NULL,
        tro_id      VARCHAR(4)    NULL,
        reason_id   INT           NOT NULL,
        user_id     INT           NULL,
        username    NVARCHAR(100) NULL,
        created_at  DATETIME      NOT NULL CONSTRAINT DF_ColdQcCheck_created_at DEFAULT (GETDATE())
    );
    CREATE INDEX IX_ColdQcCheck_mapping ON dbo.ColdQcCheck (mapping_id, qc_check_id DESC);
END
