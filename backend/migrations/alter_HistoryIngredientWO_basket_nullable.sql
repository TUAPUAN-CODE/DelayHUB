-- ให้หน้ายืนยันบรรจุบันทึก WONo ได้โดยไม่ต้องใส่ Basket (ไม่ใส่ = ทั้ง WO)
-- รันซ้ำได้ · DBA รันเองนอกกะผลิต (ไม่อยู่ใน migrations/auto) · ถ้า basket_from เป็น NULL ได้อยู่แล้ว สคริปต์นี้ไม่ทำอะไร
IF EXISTS (
  SELECT 1 FROM sys.columns c
  WHERE c.object_id = OBJECT_ID(N'dbo.HistoryIngredientWO') AND c.name = N'basket_from' AND c.is_nullable = 0
)
BEGIN
  ALTER TABLE dbo.HistoryIngredientWO ALTER COLUMN basket_from INT NULL;
END
GO
