// ─────────────────────────────────────────────────────────────────────────────
// MesDocRoutes.js — เอกสาร QC จาก MES (WISEUP) ตาม Batch: ข้อมูลที่ Template รายงานของ MES (BI_TemplateReport) ใช้
//   GET /api/mesdoc/by-batch?batch=B1,B2,...   → { lots: หัว lot ตรวจรับ 1 แถว/lot, features: ผลตรวจรายหัวข้อ/รายตัวอย่าง, batches }
//
// ที่มาของข้อมูล (เหมือน BITemp_InspectionResultsVSSpecs_Proc / BITemp_InspectionLotUD_Proc ของ MES แต่ดึงเฉพาะ lot ของ Batch ที่ค้น
//   — ตาราง BITemp_* มีแค่ดัชนี ID, 51 ล้านแถว ค้นด้วย Batch ตรง ๆ จะสแกนทั้งตาราง จึงอ่านจากตารางต้นทางที่มีดัชนีแทน):
//   MIP_QM01_InspectionLot (lot ตรวจรับ: Batch, Material, PO, UD)
//     ├─ MIP_QM01_InspectionPoint   (แผนตรวจที่ใช้, ทะเบียนรถ, จำนวนปล่อย/กัก)
//     │    └─ MIP_QM01_InspectionFeature (ค่าที่ QC บันทึก รายหัวข้อ × ตัวอย่าง)
//     │         └─ MIP_QM25_InspectionOperationField (ชื่อหัวข้อ + Spec ล่าง/เป้า/บน/หน่วย ตามแผน — มีแบบเฉพาะผู้ขายได้)
//     ├─ RMM_GuideLine / RMM_Guide  (ใบรับสินค้า: วันที่รับ, ผู้ขาย, จำนวน)
//     └─ RMM_GuideBatchFeature      (เรือ / ระวาง / ตู้ / แหล่งที่มา / Invoice / วันผลิต / วันหมดอายุ ของ Batch)
//   PFCM: Batch ที่ใส่เป็น Batch 2X ได้ — แปลงเป็น batch_before ผ่าน PFCMv2.Batch ก่อน (MES รู้จักแค่ Batch ตั้งต้น)
// อ่านอย่างเดียว: SELECT + NOLOCK ทุกคำสั่ง (ไม่ล็อกตารางของ MES) · WISEUP ระดับ compat ไม่มี STRING_SPLIT จึงส่ง Batch เป็นพารามิเตอร์ทีละตัว
// ─────────────────────────────────────────────────────────────────────────────
const express = require("express");
const sql = require("mssql");
const { connectToWiseup } = require("./Tracebackwiseup");
const { connectToDatabase } = require("../database/db");

const router = express.Router();

const MAX_BATCHES = 30;
const MAX_LOTS = 200;
const BATCH_RE = /^[A-Za-z0-9_\-./]{1,50}$/;
const DB_DOWN = "ไม่สามารถเชื่อมต่อฐานข้อมูล MES (WISEUP) ได้";

const S = (v) => (v == null ? "" : String(v).trim());

/** "B1, B2 B3" → ['B1','B2','B3'] (ไม่ซ้ำ, ตัดที่ไม่ใช่รหัส) */
const readBatches = (raw) => [...new Set(S(raw).split(/[\s,;]+/).map(S).filter((b) => BATCH_RE.test(b)))].slice(0, MAX_BATCHES);

/** Batch 2X ของ PFCM → Batch ตั้งต้น (batch_before) — ใช้ไม่ได้ก็ข้ามไป (ค้นด้วยรหัสเดิม) */
async function resolveBeforeBatches(codes) {
  const map = new Map(codes.map((c) => [c, new Set([c])]));
  try {
    const pool = await connectToDatabase();
    const req = pool.request();
    const ps = codes.map((c, i) => { req.input(`c${i}`, sql.NVarChar(50), c); return `@c${i}`; });
    const r = await req.query(`
      SELECT DISTINCT b.batch_before, b.batch_after
      FROM [PFCMv2].[dbo].[Batch] b WITH (NOLOCK)
      WHERE b.batch_after IN (${ps.join(",")}) AND b.batch_before IS NOT NULL`);
    for (const row of r.recordset) {
      const after = S(row.batch_after);
      const before = S(row.batch_before);
      if (map.has(after) && BATCH_RE.test(before)) map.get(after).add(before);
    }
  } catch (err) {
    console.warn("⚠️ [mesdoc] แปลง Batch 2X → ตั้งต้น ไม่ได้:", err.message);
  }
  return map; // input → Set(MES batches)
}

const LOTS_SQL = (params) => `
DECLARE @b TABLE (Batch VARCHAR(50) PRIMARY KEY);
INSERT @b (Batch) SELECT DISTINCT v FROM (VALUES ${params.map((p) => `(${p})`).join(",")}) t(v);
SELECT TOP (${MAX_LOTS}) il.InspectionLotID INTO #lots
FROM @b b JOIN MIP_QM01_InspectionLot il WITH (NOLOCK) ON il.Batch = b.Batch
ORDER BY il.InspectionLotID DESC;
`;

const HEAD_SQL = `
SELECT
  il.InspectionLotID, il.InspectionLot, il.MaterialNumber, il.Batch, il.StorageLocation,
  IsManual        = CASE WHEN il.IsManual = 1 THEN 'Yes' ELSE 'No' END,
  LotCreated      = CONVERT(VARCHAR(19), il.CreatedDate, 120),
  LotCreatedBy    = ucr.ShortName,
  ClosedAt        = CONVERT(VARCHAR(19), il.Closed, 120),
  ClosedBy        = ucl.ShortName,
  UsageDecision   = CASE WHEN ud.Code IS NULL THEN NULL ELSE ud.Code + ': ' + ud.DescriptionEN END,
  UDAR            = ud.AR,
  UDObs           = il.Obs,
  StockRelease    = dbo.GetStockReleaseStatus(il.InspectionLotID, il.Batch, il.MaterialNumber),
  PlanCode        = ISNULL(pt.InspectionPlanCode, pmx.InspectionPlan),
  PlanName        = ISNULL(p.DescriptionEN, p2.DescriptionEN),
  PlanFromLot     = CASE WHEN pt.InspectionPlanCode IS NULL THEN 0 ELSE 1 END,
  TruckNumber     = pt.TruckNumber,
  PointObs        = pt.Obs,
  PointReference  = pt.Reference,
  QtyUnrestricted = q.Unres,
  QtyBlocked      = q.Blk,
  GRDate          = CONVERT(VARCHAR(10), ISNULL(g.PostingDate, il.PostingDate), 120),
  GuideNo         = CASE WHEN gl.GuideNumber IS NULL THEN NULL ELSE CONCAT(gl.GuideYear, '/', gl.GuideNumber) END,
  SupplierID      = ISNULL(NULLIF(gl.SupplierID, ''), il.SupplierID),
  SupplierName    = ISNULL(s2.Name, s1.Name),
  PONumber        = ISNULL(gl.PONumber, il.PONumber),
  POLine          = ISNULL(gl.POLine, il.POLine),
  MovementType    = gl.MovementType,
  EntryQty        = ISNULL(glq.Qty, il.MIQuantity),
  EntryUnit       = ISNULL(gl.Unit, il.MIQuantityUnit),
  MaterialNameEN  = COALESCE(NULLIF(rm.DescriptionEN, ''), NULLIF(epi.DescriptionEN, ''), NULLIF(ph.DescriptionEN, ''), ap.DescriptionEN),
  MaterialNameTH  = COALESCE(NULLIF(rm.DescriptionTH, ''), NULLIF(epi.DescriptionTH, ''), NULLIF(ph.DescriptionTH, ''), ap.DescriptionTH),
  MerchantVessel  = bf.MV,
  FishingVessel   = ISNULL(vm.VesselNameEN, bf.FV),
  HatchNo         = bf.HN,
  ContainerNo     = bf.CN,
  Origin          = CASE WHEN o.Code IS NULL THEN bf.OG ELSE bf.OG + ': ' + ISNULL(o.NameEN, ISNULL(o.NameTH, '')) END,
  InvoiceNo       = bf.INV,
  ManufacturingDate  = CONVERT(VARCHAR(10), bf.MFG, 120),
  ExpirationDate     = CONVERT(VARCHAR(10), bf.EXP, 120),
  ExpirationDateMIGO = CONVERT(VARCHAR(10), gl.ExpirationDate, 120)
FROM #lots x
JOIN MIP_QM01_InspectionLot il WITH (NOLOCK) ON il.InspectionLotID = x.InspectionLotID
OUTER APPLY (SELECT TOP 1 ip.InspectionPlanCode, ip.InspectionPlanGroupCounter, ip.TruckNumber, ip.Obs, ip.Reference
             FROM MIP_QM01_InspectionPoint ip WITH (NOLOCK)
             WHERE ip.InspectionLotID = il.InspectionLotID AND ip.InspectionPlanCode IS NOT NULL ORDER BY ip.InspectionLotItem) pt
OUTER APPLY (SELECT TOP 1 pm.InspectionPlan, pm.InspectionPlanGroupCounter FROM MIP_QM25_InspectionPlanMaterial pm WITH (NOLOCK)
             WHERE pm.MaterialNumber = il.MaterialNumber AND pm.Active = 1 ORDER BY pm.EndDate DESC, pm.InspectionPlan) pmx
OUTER APPLY (SELECT SUM(ip.UnrestrictedQuantity) AS Unres, SUM(ip.BlockedQuantity) AS Blk
             FROM MIP_QM01_InspectionPoint ip WITH (NOLOCK) WHERE ip.InspectionLotID = il.InspectionLotID) q
LEFT JOIN MIP_QM25_InspectionPlan p  WITH (NOLOCK) ON p.Code = pt.InspectionPlanCode AND p.GroupCounter = pt.InspectionPlanGroupCounter
LEFT JOIN MIP_QM25_InspectionPlan p2 WITH (NOLOCK) ON p2.Code = pmx.InspectionPlan AND p2.GroupCounter = pmx.InspectionPlanGroupCounter
OUTER APPLY (SELECT TOP 1 gl.* FROM RMM_GuideLine gl WITH (NOLOCK)
             WHERE gl.ExternalCode = il.MaterialNumber AND gl.Batch = il.Batch AND gl.InspectionBatch = il.InspectionLot) gl
OUTER APPLY (SELECT SUM(gq.Quantity) AS Qty FROM RMM_GuideLine gq WITH (NOLOCK)
             WHERE gq.ExternalCode = il.MaterialNumber AND gq.Batch = il.Batch AND gq.InspectionBatch = il.InspectionLot) glq
OUTER APPLY (SELECT TOP 1 g.PostingDate FROM RMM_Guide g WITH (NOLOCK) WHERE g.GuideYear = gl.GuideYear AND g.GuideNumber = gl.GuideNumber) g
LEFT JOIN SUP_Supplier s1 WITH (NOLOCK) ON s1.SupplierID = il.SupplierID
LEFT JOIN SUP_Supplier s2 WITH (NOLOCK) ON s2.SupplierID = gl.SupplierID
LEFT JOIN MIP_Catalog_Feature ud WITH (NOLOCK) ON ud.SetCode = il.CatalogSetCode AND ud.Code = il.UsageDecisionCode
LEFT JOIN USR_User ucl WITH (NOLOCK) ON ucl.UserID = il.ClosedBy
LEFT JOIN USR_User ucr WITH (NOLOCK) ON ucr.UserID = il.CreatedBy
OUTER APPLY (SELECT TOP 1 DescriptionEN, DescriptionTH FROM PRD_RawMaterial r WITH (NOLOCK) WHERE r.ExternalCode = il.MaterialNumber) rm
OUTER APPLY (SELECT TOP 1 DescriptionEN, DescriptionTH FROM EPI_Product r WITH (NOLOCK) WHERE r.ExternalCode = il.MaterialNumber) epi
OUTER APPLY (SELECT TOP 1 DescriptionEN, DescriptionTH FROM PRD_ProductHeader r WITH (NOLOCK) WHERE r.ExternalCode = il.MaterialNumber) ph
OUTER APPLY (SELECT TOP 1 DescriptionEN, DescriptionTH FROM PRD_AtypicalProduct r WITH (NOLOCK) WHERE r.ExternalCode = il.MaterialNumber) ap
OUTER APPLY (SELECT
               MV  = MAX(CASE WHEN f.FeatureName = 'ZMERCHANT_VESSEL' THEN f.ValueTxt END),
               FV  = MAX(CASE WHEN f.FeatureName = 'ZFISHING_VESSEL'  THEN f.ValueTxt END),
               HN  = MAX(CASE WHEN f.FeatureName = 'ZHATCH'           THEN f.ValueTxt END),
               CN  = MAX(CASE WHEN f.FeatureName = 'ZCONTAINER'       THEN f.ValueTxt END),
               OG  = MAX(CASE WHEN f.FeatureName = 'ZORIGIN_FISH'     THEN f.ValueTxt END),
               INV = MAX(CASE WHEN f.FeatureName = 'ZINVOICE'         THEN f.ValueTxt END),
               MFG = MAX(CASE WHEN f.FeatureName = 'LOBM_HSDAT'       THEN f.ValueDateFrom END),
               EXP = MAX(CASE WHEN f.FeatureName = 'LOBM_VFDAT'       THEN f.ValueDateFrom END)
             FROM RMM_GuideBatchFeature f WITH (NOLOCK) WHERE f.ExternalCode = il.MaterialNumber AND f.Batch = il.Batch) bf
OUTER APPLY (SELECT TOP 1 v.VesselNameEN FROM PRD_MST_VesselName v WITH (NOLOCK) WHERE v.VesselCode = bf.FV AND v.Active = 1) vm
LEFT JOIN PRD_MST_Origin o WITH (NOLOCK) ON o.Code = bf.OG
ORDER BY il.InspectionLotID DESC;
`;

const FEAT_SQL = `
SELECT
  f.InspectionLotID, f.InspectionLotItem, f.InspectionLotFeatureItem,
  f.WorkCenterCode, WorkCenterName = wc.DescriptionEN, f.WorkCenterOrder,
  f.FeatureCode, f.FeatureOrder,
  FeatureName   = COALESCE(NULLIF(iof.DescriptionEN, ''), NULLIF(fld.DescriptionEN, ''), f.FeatureCode),
  FeatureNameTH = COALESCE(NULLIF(iof.DescriptionTH, ''), NULLIF(fld.DescriptionTH, '')),
  f.FeatureSampleNumber, f.FeatureSampleSize,
  Value        = f.FeatureMeanValue,
  f.FeatureCatalogSet, f.FeatureCatalogValue,
  CatalogName  = COALESCE(mc.DescriptionEN, sc.DescriptionEN),
  CatalogAR    = COALESCE(mc.AR, sc.AR),
  IsQuantitative = CAST(ISNULL(iof.IsQuantitative, fld.IsQuantitative) AS INT),
  IsFreeText     = CAST(ISNULL(iof.[FreeText], fld.[FreeText]) AS INT),
  SpecTarget = CASE WHEN iof.CheckTarget = 1 THEN iof.TargetValue END,
  SpecLower  = CASE WHEN iof.CheckLowerLimit = 1 THEN iof.LowerLimitValue END,
  SpecUpper  = CASE WHEN iof.CheckUpperLimit = 1 THEN iof.UpperLimitValue END,
  SpecUnit   = uom.ShortDesc,
  DecimalPlaces = iof.DecimalPlaces,
  IsCritical = CAST(iof.IsCritical AS INT),
  FeatureObs = f.Obs,
  ResultBy   = u1.ShortName, ResultAt = CONVERT(VARCHAR(19), f.CreatedDate, 120),
  ModifiedBy = u2.ShortName, ModifiedAt = CONVERT(VARCHAR(19), f.ModifiedDate, 120)
FROM #lots x
JOIN MIP_QM01_InspectionLot il WITH (NOLOCK) ON il.InspectionLotID = x.InspectionLotID
JOIN MIP_QM01_InspectionPoint ip WITH (NOLOCK) ON ip.InspectionLotID = x.InspectionLotID
JOIN MIP_QM01_InspectionFeature f WITH (NOLOCK) ON f.InspectionLotID = ip.InspectionLotID AND f.InspectionLotItem = ip.InspectionLotItem
OUTER APPLY (SELECT TOP 1 o.* FROM MIP_QM25_InspectionOperationField o WITH (NOLOCK)
             WHERE o.InspectionPlanCode = ip.InspectionPlanCode AND o.InspectionPlanGroupCounter = ip.InspectionPlanGroupCounter
               AND o.WorkCenterCode = f.WorkCenterCode AND o.InspectionFieldCode = f.FeatureCode AND o.InspectionFieldOrder = f.FeatureOrder
               AND (o.SupplierCode IS NULL OR o.SupplierCode = il.SupplierID)
             ORDER BY CASE WHEN o.SupplierCode IS NULL THEN 1 ELSE 0 END, o.Active DESC, o.EndDate DESC) iof
LEFT JOIN MIP_QM25_InspectionField fld WITH (NOLOCK) ON fld.Code = f.FeatureCode
LEFT JOIN MIP_QM25_WorkCenter wc WITH (NOLOCK) ON wc.Code = f.WorkCenterCode
LEFT JOIN MIP_Catalog_Feature mc WITH (NOLOCK) ON mc.SetCode = f.FeatureCatalogSet AND mc.Code = f.FeatureCatalogValue
LEFT JOIN SAP_Catalog_Feature sc WITH (NOLOCK) ON sc.SetCode = f.FeatureCatalogSet AND sc.Code = f.FeatureCatalogValue
OUTER APPLY (SELECT TOP 1 u.ShortDesc FROM SAP_UOM u WITH (NOLOCK) WHERE u.IsoCode = iof.Unit) uom
LEFT JOIN USR_User u1 WITH (NOLOCK) ON u1.UserID = f.CreatedBy
LEFT JOIN USR_User u2 WITH (NOLOCK) ON u2.UserID = f.ModifiedBy
ORDER BY f.InspectionLotID DESC, f.InspectionLotItem, f.WorkCenterOrder, f.FeatureOrder, f.FeatureSampleNumber;
`;

/** Batch ของ MES (ตั้งต้น) → { lots, features } (ล็อตตรวจรับ + ผลตรวจ) — ใช้ร่วมกับ /api/ingredient/fetchWoDetail (Batch ของเคมี / ส่วนผสม) */
async function fetchMesByBatches(mesBatches) {
  const list = [...new Set((mesBatches || []).map(S).filter((b) => BATCH_RE.test(b)))].slice(0, MAX_BATCHES * 4);
  if (!list.length) return { lots: [], features: [], capped: false };
  const pool = await connectToWiseup();
  const request = pool.request();
  const ps = list.map((b, i) => { request.input(`b${i}`, sql.VarChar(50), b); return `@b${i}`; });
  // one batch: #lots lives for the whole batch, so both result sets read the same lots
  const result = await request.query(`SET NOCOUNT ON;
${LOTS_SQL(ps)}
${HEAD_SQL}
${FEAT_SQL}
DROP TABLE #lots;`);
  const [lots = [], features = []] = result.recordsets;
  return { lots, features, capped: lots.length >= MAX_LOTS };
}

// ───────────────────────────────────────────── เอกสาร QC ของ Batch
router.get("/by-batch", async (req, res) => {
  const inputs = readBatches(req.query.batch);
  if (!inputs.length) return res.status(400).json({ success: false, error: "ใส่ Batch อย่างน้อย 1 รหัส" });

  const map = await resolveBeforeBatches(inputs);
  const mesBatches = [...new Set([...map.values()].flatMap((s) => [...s]))].slice(0, MAX_BATCHES * 2);

  try {
    await connectToWiseup();
  } catch (err) {
    console.error("❌ [mesdoc] WISEUP connect error:", err.message);
    return res.status(503).json({ success: false, error: DB_DOWN });
  }

  try {
    const { lots, features, capped } = await fetchMesByBatches(mesBatches);
    const found = new Set(lots.map((l) => S(l.Batch)));
    const batches = inputs.map((input) => {
      const mes = [...map.get(input)];
      return { input, mesBatches: mes, found: mes.some((b) => found.has(b)) };
    });
    res.json({ success: true, data: { lots, features, batches }, capped });
  } catch (err) {
    console.error("❌ [mesdoc/by-batch]", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
module.exports.fetchMesByBatches = fetchMesByBatches;
