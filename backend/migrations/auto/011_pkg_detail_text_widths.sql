-- PackagingUsageDetail: ขยายคอลัมน์ข้อความให้กว้างอย่างน้อยเท่าที่โค้ดกำหนด (routes/PackageRoutes.js: code/material_no/lot_no/batch_no/hu_no = 100, box_no = 50)
-- อาการที่แก้: "String or binary data would be truncated in table 'PFCMv2.dbo.PackagingUsageDetail', column 'code'" ตอนสแกนสลีป Package Usage
--   (คอลัมน์ในฐานข้อมูลจริงแคบกว่าที่โค้ดสมมติ — ตารางนี้สร้างด้วยมือใน SSMS ไม่มีสคริปต์สร้างใน repo)
-- ปลอดภัย: ขยายอย่างเดียว ไม่ลดและไม่เปลี่ยนชนิดข้อมูล/NULL เดิม — ไม่แตะข้อมูลที่มี · รันซ้ำได้ (กว้างพอแล้ว = ข้าม)
-- code: ถ้า PrintMasterSlip.code กว้างกว่า (จำกัดไม่เกิน 4000) ให้กว้างเท่ากัน เพราะค่ามาจากสลีป · ถ้าต้นทางเป็น MAX ใช้ 400
IF OBJECT_ID(N'dbo.PackagingUsageDetail', N'U') IS NOT NULL
BEGIN
    DECLARE @want TABLE (col SYSNAME NOT NULL, chars INT NOT NULL);
    INSERT INTO @want (col, chars)
    VALUES (N'code', 100), (N'material_no', 100), (N'lot_no', 100), (N'box_no', 50), (N'batch_no', 100), (N'hu_no', 100);

    DECLARE @src INT, @srcMax BIT = 0;
    SELECT @src = CASE WHEN c.max_length = -1 THEN NULL WHEN ty.name IN (N'nvarchar', N'nchar') THEN c.max_length / 2 ELSE c.max_length END,
           @srcMax = CASE WHEN c.max_length = -1 THEN 1 ELSE 0 END
    FROM sys.columns c
    JOIN sys.types ty ON ty.user_type_id = c.user_type_id
    WHERE c.object_id = OBJECT_ID(N'dbo.PrintMasterSlip') AND c.name = N'code';

    UPDATE @want
    SET chars = CASE WHEN @srcMax = 1 THEN 400 WHEN @src > chars THEN @src ELSE chars END
    WHERE col = N'code';

    DECLARE @col SYSNAME, @chars INT, @type SYSNAME, @cur INT, @nullable BIT, @sql NVARCHAR(400), @err NVARCHAR(2000) = N'';

    DECLARE w CURSOR LOCAL FAST_FORWARD FOR SELECT col, chars FROM @want;
    OPEN w;
    FETCH NEXT FROM w INTO @col, @chars;
    WHILE @@FETCH_STATUS = 0
    BEGIN
        SELECT @type = ty.name,
               @cur = CASE WHEN c.max_length = -1 THEN -1 WHEN ty.name IN (N'nvarchar', N'nchar') THEN c.max_length / 2 ELSE c.max_length END,
               @nullable = c.is_nullable
        FROM sys.columns c
        JOIN sys.types ty ON ty.user_type_id = c.user_type_id
        WHERE c.object_id = OBJECT_ID(N'dbo.PackagingUsageDetail') AND c.name = @col;

        -- ข้ามถ้าไม่มีคอลัมน์ / ไม่ใช่ varchar-nvarchar / เป็น MAX อยู่แล้ว / กว้างพอแล้ว
        IF @type IN (N'nvarchar', N'varchar') AND @cur <> -1 AND @cur < @chars
        BEGIN
            SET @sql = CONCAT(N'ALTER TABLE dbo.PackagingUsageDetail ALTER COLUMN ', QUOTENAME(@col), N' ', @type, N'(', @chars, N') ',
                              CASE WHEN @nullable = 1 THEN N'NULL' ELSE N'NOT NULL' END);
            BEGIN TRY
                EXEC sys.sp_executesql @sql;
                PRINT CONCAT(N'PackagingUsageDetail.', @col, N': ', @cur, N' -> ', @chars);
            END TRY
            BEGIN CATCH
                SET @err = CONCAT(@err, N' [', @col, N': ', ERROR_MESSAGE(), N']');
            END CATCH;
        END;
        FETCH NEXT FROM w INTO @col, @chars;
    END;
    CLOSE w;
    DEALLOCATE w;

    -- ถ้าบางคอลัมน์ขยายไม่ได้ (เช่นติดดัชนี) ให้ขึ้นเป็นข้อผิดพลาดใน log ของ db-tuning เพื่อให้ DBA เห็น
    IF @err <> N'' THROW 50011, @err, 1;
END
