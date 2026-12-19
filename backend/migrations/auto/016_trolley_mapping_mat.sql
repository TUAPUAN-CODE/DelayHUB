-- แถวที่ "ใส่รถเข็น" (PUT /api/pack/matmanage/Add/rm/TrolleyMapping) ก่อน 2026-12-18 ไม่ได้ copy แถว Mat ไปที่ mapping ใหม่
-- → หน้าส่งออกห้องเย็น (JOIN Mat) ไม่เจอรถเข็น: "ไม่พบรถเข็น ... ในรายการส่งออก (อาจถูกส่งออกไปแล้ว)"
-- เติม Mat ให้แถวที่ยังอยู่บนรถเข็นและยังไม่บรรจุเสร็จ: copy จาก mapping ต้นทาง (from_mapping_id) ถ้าไม่มีใช้ mat ของแผนผลิต
-- รันซ้ำได้ (เฉพาะแถวที่ยังไม่มี Mat) · เพิ่มแถวอย่างเดียว ไม่แก้/ลบข้อมูลเดิม
INSERT INTO dbo.Mat (mapping_id, mat, mat_2x)
SELECT rmm.mapping_id, COALESCE(src.mat, pr.mat), COALESCE(src.mat_2x, src.mat, pr.mat)
FROM dbo.TrolleyRMMapping rmm
LEFT JOIN dbo.ProdRawMat pr ON pr.prod_rm_id = rmm.tro_production_id
OUTER APPLY (SELECT TOP (1) m.mat, m.mat_2x FROM dbo.Mat m WHERE m.mapping_id = rmm.from_mapping_id) src
WHERE rmm.from_mapping_id IS NOT NULL
  AND rmm.tro_id IS NOT NULL
  AND LTRIM(RTRIM(rmm.tro_id)) NOT IN (N'', N'0')
  AND ISNULL(rmm.dest, N'') NOT LIKE N'บรรจุเสร็จ%'
  AND COALESCE(src.mat, pr.mat) IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM dbo.Mat mx WHERE mx.mapping_id = rmm.mapping_id);
