-- WONo อย่างเดียว (ไม่ใส่ Basket) ต้องบันทึกได้: ให้ basket_from เป็น NULL ได้ — ผ่อนข้อจำกัดอย่างเดียว ไม่ลบ / ไม่แก้ข้อมูลเดิม
-- รันซ้ำได้ (เป็น NULL ได้อยู่แล้ว = ข้าม)
IF OBJECT_ID(N'dbo.HistoryIngredientWO', N'U') IS NOT NULL
   AND EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.HistoryIngredientWO') AND name = N'basket_from' AND is_nullable = 0 AND system_type_id = 56)
    ALTER TABLE dbo.HistoryIngredientWO ALTER COLUMN basket_from INT NULL;
