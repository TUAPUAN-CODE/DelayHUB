-- หน้า "ประวัติตรวจ QC" (QC/HisCheck): บันทึกทุกครั้งที่กดพิมพ์สลีปของแต่ละแถว → แสดง "พิมพ์กี่ครั้ง / ล่าสุดเมื่อไร" ที่ช่องพิมพ์
-- หนึ่งแถวของตาราง = mapping_id + History.created_at (hist_key = เวลานั้นแบบ ISO UTC, ไม่มี = '')
-- รันซ้ำได้ (มีตารางแล้ว = ข้าม) · backend/lib/qcPrintLog.js ก็สร้างให้เองตอนใช้ครั้งแรก
IF OBJECT_ID(N'dbo.QcSlipPrintLog', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.QcSlipPrintLog (
        print_id    INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_QcSlipPrintLog PRIMARY KEY,
        mapping_id  INT           NOT NULL,
        hist_key    VARCHAR(30)   NOT NULL CONSTRAINT DF_QcSlipPrintLog_hist_key DEFAULT (''),
        user_id     INT           NULL,
        username    NVARCHAR(100) NULL,
        printed_at  DATETIME      NOT NULL CONSTRAINT DF_QcSlipPrintLog_printed_at DEFAULT (GETDATE())
    );
    CREATE INDEX IX_QcSlipPrintLog_mapping ON dbo.QcSlipPrintLog (mapping_id, hist_key) INCLUDE (printed_at);
END
