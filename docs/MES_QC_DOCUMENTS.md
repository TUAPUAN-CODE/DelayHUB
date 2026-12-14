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

ข้อจำกัด: ไฟล์ .xlsx ต้นฉบับของ Template อยู่บนไดรฟ์แชร์ 192.168.5.16 ยังไม่ได้นำมาใช้ — รูปแบบในแท็บนี้สร้างจากโครงสร้างข้อมูลและตัวกรองของ Template ถ้าได้ไฟล์ต้นฉบับ สามารถเติมข้อมูลลงไฟล์จริงแบบเดียวกับ F3PFPV04 (`batchReportXlsx.js`) ได้
