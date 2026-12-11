-- ประวัติการพิมพ์สลีปในหน้า QC > ประวัติการตรวจ — 1 แถวต่อการพิมพ์ 1 ครั้ง (แสดงเวลาต่อท้ายไอคอนเครื่องพิมพ์)
-- รันซ้ำได้ (มีตารางแล้ว = ข้าม) · routes/QualityControlRoutes.js ก็สร้างให้เองตอนบันทึกครั้งแรก
IF OBJECT_ID(N'dbo.QcPrintLog', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.QcPrintLog (
        log_id     INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_QcPrintLog PRIMARY KEY,
        mapping_id INT           NOT NULL,
        printed_by NVARCHAR(100) NULL,
        printed_at DATETIME      NOT NULL CONSTRAINT DF_QcPrintLog_printed_at DEFAULT (GETDATE())
    );
    CREATE INDEX IX_QcPrintLog_mapping ON dbo.QcPrintLog (mapping_id, printed_at);
END
