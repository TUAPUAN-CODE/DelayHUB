-- QC Check เก็บห้องเย็น (cs_id) ที่รถเข็นอยู่ตอนกดบันทึก — ใช้ในแดชบอร์ด Delay Cold Storage ของ DocHUB (GET /api/export/cold-qc)
-- รันซ้ำได้ (มีคอลัมน์แล้ว = ข้าม) · รายการที่บันทึกไว้ก่อนหน้านี้เติมจากช่องที่รถเข็นจอดอยู่ตอนนี้ ครั้งเดียว (เฉพาะที่ยังอยู่บนรถเข็นคันเดิม)
IF COL_LENGTH(N'dbo.ColdQcCheck', N'cs_id') IS NULL
BEGIN
    ALTER TABLE dbo.ColdQcCheck ADD cs_id INT NULL;
    EXEC (N'UPDATE c SET cs_id = s.cs_id
            FROM dbo.ColdQcCheck c
            JOIN dbo.TrolleyRMMapping rmm ON rmm.mapping_id = c.mapping_id AND rmm.tro_id = c.tro_id
            CROSS APPLY (SELECT TOP 1 s2.cs_id FROM dbo.Slot s2 WHERE s2.tro_id = c.tro_id ORDER BY s2.cs_id, s2.slot_id) s');
END
