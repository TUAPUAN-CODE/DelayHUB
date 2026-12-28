# เอกสาร QC ใน MES (WISEUP) และแท็บ "เอกสาร QC (MES)" ในหน้า Traceback

สำรวจเมื่อ 14/12/2026 จากฐาน `WISEUP` (192.168.8.12,61678) แบบอ่านอย่างเดียว

## MES เก็บเอกสารแบบไหน

MES ไม่ได้เก็บเอกสารที่กรอกแล้วเป็นฉบับ ๆ ในฐานข้อมูล สิ่งที่มีคือ

| ส่วน | ตาราง | เก็บอะไร |
|---|---|---|
| Template รายงาน | `BI_TemplateReport` (55 แถว) | ชื่อ Template + ไฟล์ .xlsx บน `\\192.168.5.16\WISEUP_SHARED\SCC\BITemplates\...` |
| Sheet ของ Template | `BI_TemplateReportDataSource` | Sheet ไหนเติมข้อมูลจาก "มิติ" (`BI_Dimension`) ไหน |
| ตัวกรอง | `BI_TemplateReportDataSourceFilter`, `BI_TemplateReportFilterOrder` | ช่องกรอง (Batch, Material, Lot, GR date …) ↔ คอลัมน์ของมิติ |
| มิติ (ข้อมูลที่เตรียมไว้) | `BI_Dimension` → ตาราง `BITemp_*` | Proc `BITemp_*_Proc` สร้างใหม่ทุก ~30 นาที |
| รหัสเอกสาร ISO | `PRD_MST_ReportCodes` (32 แถว) | มีรหัส ISO แค่ 1 ตัว: `BTHDEC` → **F3QCRM70** (ที่เหลือ `<ISO>`) |

ไม่พบ **F3QCRM50** ในฐาน MES (สแกนทุกคอลัมน์ข้อความของตารางที่ ≤ 2 ล้านแถว)

## Template ที่ยังใช้งาน (Deleted = 0 และข้อมูลต้นทางยังเกิดใหม่)

| ID | รหัส | Template | ใช้กับแผนตรวจ | ตัวกรองใน MES |
|---|---|---|---|---|
| 91 | **F3QCRM73** | Inspection report incoming TN fish | FISH | InspectionLot, InspectionLotCreatedDate |
| 63 | – | Inspection report incoming fresh fish (ocean fish) | FISH | InspectionLot |
| 84 | QCRM | Inspection Vegetable Report | Vegetable | InspectionLot |
| 90 | – | รายงานผัก | Vegetable | InspectionLot |
| 89 | – | Inspection Report Poultry group | Meat and Poultry | InspectionLot |
| 85 | – | Material Inspection report (No spec) ver 5 (รุ่นเก่า ID 48, 49) | บรรจุภัณฑ์ NO SPEC (WSI5xx) | GRDate, Material, Batch |
| 60 | **F3QCXXD9-1** | Material Inspection report 21.4.22 (รุ่นแรก ID 59) | ทุกชนิด | Material, Batch, Lot, GR date, Mfg date, PO, Item, IsManual |
| 70 | – | Inspection Results VS Specs Report (ID 64, 82 = ชุดเดียวกัน) | ทุกชนิด | GRDate, Material, Batch, InspectionLot |
| 58 | – | Usage Decision screen (ID 62 = ชุดเดียวกัน) | ทุกชนิด | Material, PO, Item, Stock release, Closed by, UD, Obs, Batch, GRDate |

ทุกตัวข้างบนใช้มิติ 13 `BITemp_InspectionResultVSSpec` (ผลตรวจรายหัวข้อ × ตัวอย่าง + Spec) ยกเว้น 58 ใช้มิติ 15 `BITemp_InspectionLotUD` (ผลตัดสินรายล็อต)

ไม่ได้ใช้แล้ว: Template ละลายปลา/ผ่าท้อง (**F3TNTB02** ID 33, 51, Thawing Time 44/47, Thawing-Butchering 45, Cold Storage-Thawing 46, CS-Butchering 57, GI RM to Order 50) — มิติ 16/17 `BITemp_BinThawingToButchering` ไม่มีข้อมูลใหม่ตั้งแต่ 22/11/2022 · ID 22, 23, 24, 25 ไม่มีแหล่งข้อมูล/ทดสอบ · ID 83 Train

## เส้นทางข้อมูล (ที่ PFCM อ่าน)

```
PFCM Batch (batch_before)  ──=──  MIP_QM01_InspectionLot.Batch
MIP_QM01_InspectionLot         lot ตรวจรับ: Material, Batch, PO, ผู้ขาย, UD (UsageDecisionCode → MIP_Catalog_Feature)
 ├─ MIP_QM01_InspectionPoint   แผนตรวจที่ใช้ (MIP_QM25_InspectionPlan), ทะเบียนรถ, จำนวนปล่อย/กัก
 │   └─ MIP_QM01_InspectionFeature   ค่าที่ QC บันทึก (หัวข้อ × ตัวอย่าง)
 │        └─ MIP_QM25_InspectionOperationField   ชื่อหัวข้อ + Spec ล่าง/เป้า/บน/หน่วย (มีแบบเฉพาะผู้ขาย)
 ├─ RMM_GuideLine / RMM_Guide  ใบรับสินค้า: วันที่รับ, ผู้ขาย, จำนวน
 └─ RMM_GuideBatchFeature      เรือ / ระวาง / ตู้ / Origin / Invoice / วันผลิต / วันหมดอายุ
```

PFCM อ่านจากตารางต้นทางโดยตรง (มีดัชนีตาม InspectionLotID / Batch) ไม่อ่าน `BITemp_InspectionResultVSSpec` เพราะตารางนั้นมี 51 ล้านแถวและมีดัชนีแค่ ID (ค้นด้วย Batch = สแกนทั้งตาราง)

## ในโค้ด

- `backend/routes/MesDocRoutes.js` — `GET /api/mesdoc/by-batch?batch=…` (SELECT + NOLOCK, ≤ 30 Batch, ≤ 200 ล็อต; Batch 2X แปลงเป็น batch_before ผ่าน PFCMv2.Batch)
- `frontend/.../Traceback/Asset/mesDocs.js` — รายการ Template + การจัดเอกสาร (หัว / ตารางผลตรวจ / ท้าย)
- `frontend/.../Traceback/Asset/mesDocExport.js` — Excel (1 Sheet ต่อเอกสาร × ล็อต) และ PDF (ฟอร์ม A4 แนวตั้ง, ตารางกว้าง A3 แนวนอน)
- `frontend/.../Traceback/Asset/MesDocView.jsx` — แท็บ "เอกสาร QC (MES)"
- `frontend/.../Traceback/Asset/mesLoad.js` — แท็บ "รายงาน Batch" โหลดเอกสารรับเข้าทีละ 30 Batch ต่อกัน (แบ่งครึ่งเมื่อเกิน 200 ล็อต, ไม่เกิน 300 Batch ต่อรายงาน); ส่วนที่ขาดแจ้งบนหน้าจอและในไฟล์ Excel / PDF (`mesNotes` ใน `batchReportCore.js`)

ข้อจำกัด: ไฟล์ .xlsx ต้นฉบับของ Template อยู่บนไดรฟ์แชร์ 192.168.5.16 ยังไม่ได้นำมาใช้ — รูปแบบในแท็บนี้สร้างจากโครงสร้างข้อมูลและตัวกรองของ Template ถ้าได้ไฟล์ต้นฉบับ สามารถเติมข้อมูลลงไฟล์จริงแบบเดียวกับ F3PFPF67 (`batchReportXlsx.js`) ได้

## ฟอร์มจริง (ไฟล์ต้นฉบับใน `frontend/src/assets/templates`)

| ฟอร์ม | แถวข้อมูล / หน้า | ค่าที่เติม |
|---|---|---|
| **F3QCRM73** INCOMING FROZEN FISH REPORT | แถว 8–23 (16 ล็อต) | 1 แถว / ล็อต: วันรับ, ผู้ขาย, ทะเบียนรถ, เรือ, ระวาง, Mat, Batch, น้ำหนัก, BBT (ต่ำสุด–สูงสุดของอุณหภูมิ), Histamine Composite 1–6, %Salt 1–3 + เฉลี่ย, Sensory Pass/Fail (Texture/Color/Odor), Decision code, Remark, ผู้บันทึก/วันที่, ผู้อนุมัติ/วันปิดล็อต — ช่องที่ MES ไม่บันทึก (Unloading start time, Histamine Individual, Recheck %Salt, IR/NCP) เว้นว่าง |
| **F3QCXXD9-1** Material Inspection report | แถว 4–33 (30 ค่า) | 1 แถว / ค่าที่บันทึก (หัวข้อ × ตัวอย่าง): InspectionMaterial … InspectionClosedDate |

เกิน 1 หน้า = เพิ่ม Sheet "(หน้า n)" · ปุ่ม Excel ของการ์ดเอกสารใช้ไฟล์ต้นฉบับ (`mesFormXlsx.js`) · ตัวอย่างบนเว็บ / PDF ใช้คอลัมน์เดียวกับฟอร์ม

## WO ส่วนผสม / เคมี (รายงาน Batch → คอลัมน์ "WO ส่วนผสม / เคมี")

WONo ที่กรอกตอนยืนยันบรรจุ (`HistoryIngredientWO`, Basket ไม่บังคับ — ไม่ใส่ = ทั้ง WO; ฐานที่ `basket_from` ยังเป็น NOT NULL ให้ DBA รัน `backend/migrations/alter_HistoryIngredientWO_basket_nullable.sql`)
→ `GET /api/ingredient/fetchWoDetail?wo=` อ่านจาก WC (ITC.SCC.IVDB.WGTCHR):
`TunaPackingWOes` (หัว WO, สูตร Revision) · `vw_ngdnt_listWOes` (วัน / กะ / สินค้า / ไลน์ / การอนุมัติ ต่อ MixType) ·
`TunaPackingIngredientBaskets` → `TunaPackingIngredientActuals` (น้ำหนักที่ชั่งจริงทุกตะกร้า) → `TunaPackingIngredients` (รหัส / ชื่อ / Std-Min-Max) → `TunaPackingIngredientBatches` (Batch ของเคมี) ·
`TunaPackingIngredientRawMaterials` (รับเข้าจุดผสม)
แล้ว Batch ของเคมี → WISEUP: ผู้ขาย / วันรับ / วันผลิต / หมดอายุ / ใบรับ (`fetchIntakeByBatch`) + ล็อตตรวจรับและผลตรวจ QC + UD (`fetchMesByBatches`)
