-- ห้องที่วัตถุดิบจอดในห้องเย็น: 1 แถว = 1 รายการ (mapping) อยู่ใน 1 ช่องจอดของ 1 ห้อง ตั้งแต่ in_at ถึง out_at (NULL = ยังจอดอยู่)
-- ใช้: DBS2 ไม่นับเวลาที่อยู่ในห้องที่ไม่คุม Delay (lib/noDcsRooms.js), สลีป / ตาราง / Excel F3PFPF67 แสดงว่าอยู่ห้องไหน ย้ายห้องตอนกี่โมง
-- บันทึกโดย trigger บน Slot (ทุกที่ที่ใส่ / เอารถเข็นออกจากช่อง: เข้า, ย้ายห้อง, ออก, RFID, แก้ในตาราง) — ไม่ต้องแก้ route ทีละจุด
-- ข้าม 'rsrv' (จองช่อง) · ตารางใหม่ ไม่แก้ของเดิม · รันซ้ำได้ · backend/lib/coldRoomStay.js ก็สร้างให้เองตอนใช้ครั้งแรก
-- ปิดการบันทึกชั่วคราว (ไม่ลบข้อมูล): DISABLE TRIGGER dbo.trg_Slot_ColdRoomStay ON dbo.Slot
IF OBJECT_ID(N'dbo.ColdRoomStay', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.ColdRoomStay (
        stay_id    INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_ColdRoomStay PRIMARY KEY,
        mapping_id INT          NOT NULL,
        tro_id     VARCHAR(20)  NOT NULL,
        cs_id      INT          NOT NULL,
        slot_id    VARCHAR(50)  NOT NULL,
        in_at      DATETIME     NOT NULL,
        out_at     DATETIME     NULL
    );
    CREATE INDEX IX_ColdRoomStay_mapping ON dbo.ColdRoomStay (mapping_id) INCLUDE (cs_id, in_at, out_at);
    CREATE INDEX IX_ColdRoomStay_slot ON dbo.ColdRoomStay (tro_id, cs_id, slot_id) INCLUDE (out_at);
END
GO
IF OBJECT_ID(N'dbo.trg_Slot_ColdRoomStay', N'TR') IS NULL AND OBJECT_ID(N'dbo.Slot', N'U') IS NOT NULL
    EXEC (N'CREATE TRIGGER dbo.trg_Slot_ColdRoomStay ON dbo.Slot AFTER UPDATE AS
BEGIN
    SET NOCOUNT ON;
    IF NOT UPDATE(tro_id) RETURN;
    DECLARE @now DATETIME = GETDATE();
    -- the trolley left this slot (check-out, move, cleared): close its open stays here
    UPDATE s SET out_at = @now
    FROM dbo.ColdRoomStay s
    JOIN deleted d ON s.tro_id = d.tro_id AND s.cs_id = d.cs_id AND s.slot_id = d.slot_id
    LEFT JOIN inserted i ON i.cs_id = d.cs_id AND i.slot_id = d.slot_id
    WHERE s.out_at IS NULL AND d.tro_id IS NOT NULL AND d.tro_id <> ''rsrv''
      AND (i.tro_id IS NULL OR i.tro_id <> d.tro_id);
    -- a trolley came into this slot: one stay per material on it
    INSERT INTO dbo.ColdRoomStay (mapping_id, tro_id, cs_id, slot_id, in_at)
    SELECT rmm.mapping_id, i.tro_id, i.cs_id, i.slot_id, @now
    FROM inserted i
    LEFT JOIN deleted d ON d.cs_id = i.cs_id AND d.slot_id = i.slot_id
    JOIN dbo.TrolleyRMMapping rmm ON rmm.tro_id = i.tro_id
    WHERE i.tro_id IS NOT NULL AND i.tro_id <> ''rsrv'' AND i.cs_id IS NOT NULL AND i.slot_id IS NOT NULL
      AND (d.tro_id IS NULL OR d.tro_id <> i.tro_id);
END');
GO
