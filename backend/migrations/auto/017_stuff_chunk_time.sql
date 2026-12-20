-- Stuff Chunk (เวลายัด / เวลาอบ / เวลาเริ่มกด Start–End) ของรถเข็น กรอกตอน "ใส่รถเข็น" (/prep/Sheet) แสดงในทุกสลีป — lib/stuffChunk.js
-- เพิ่มตารางใหม่อย่างเดียว ไม่แก้ / ลบของเดิม · รันซ้ำได้ (มีแล้ว = ข้าม) · backend สร้างเองตอนใช้ครั้งแรกด้วย (คำสั่งเดียวกัน)
IF OBJECT_ID(N'dbo.StuffChunkTime', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.StuffChunkTime (
        sct_id       INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_StuffChunkTime PRIMARY KEY,
        mapping_id   INT           NOT NULL,
        hu           INT           NULL,
        mat          NVARCHAR(50)  NULL,
        batch_before NVARCHAR(50)  NULL,
        batch_after  NVARCHAR(50)  NULL,
        stuff_start  DATETIME      NULL,
        stuff_end    DATETIME      NULL,
        bake_start   DATETIME      NULL,
        bake_end     DATETIME      NULL,
        press_start  DATETIME      NULL,
        press_end    DATETIME      NULL,
        created_by   NVARCHAR(100) NULL,
        created_at   DATETIME      NOT NULL CONSTRAINT DF_StuffChunkTime_created_at DEFAULT (GETDATE())
    );
    CREATE NONCLUSTERED INDEX IX_StuffChunkTime_mapping ON dbo.StuffChunkTime (mapping_id);
    CREATE NONCLUSTERED INDEX IX_StuffChunkTime_mat_batch ON dbo.StuffChunkTime (mat, batch_after);
    CREATE NONCLUSTERED INDEX IX_StuffChunkTime_hu ON dbo.StuffChunkTime (hu);
END
