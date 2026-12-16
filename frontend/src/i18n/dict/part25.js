// Dictionary: Thai source text -> [English, Burmese, Khmer]. "{x}" stands for any value the code puts in (see ../lookup.js).
// Ingredient page /sup/Ingredient (Supervisor/Ingredient) and its API /api/ingredient (backend/routes/IngredientRoutes.js): ingredients from the WC recipes + the alias / remark kept in PFCMv2.
// English only for now: the Burmese / Khmer screens show the English text until someone adds the translations here.
export default {
  // sidebar
  "ส่วนผสม (Ingredient)": ["Ingredients"],

  // list
  "ค้นหารหัส / ชื่อ / ชื่อเรียกส่วนผสม": ["Search code / name / alias"],
  "โหลดรายการส่วนผสมไม่สำเร็จ": ["Could not load the ingredients"],
  "ไม่พบส่วนผสม": ["No ingredient found"],
  "ใช้ใน {x} สินค้า": ["Used in {x} products"],

  // detail: header + alias / remark form
  "เลือกส่วนผสมทางซ้ายเพื่อดูรายละเอียด": ["Pick an ingredient on the left to see the details"],
  "โหลดข้อมูลส่วนผสมไม่สำเร็จ": ["Could not load the ingredient"],
  "ชื่อเรียก": ["Alias"],
  "ชื่อที่หน้างานเรียก": ["The name used on the floor"],
  "เช่น ข้อควรระวัง วิธีเก็บ ผู้ขายที่ใช้": ["e.g. precautions, storage, supplier used"],
  "แก้ไขล่าสุด {x}": ["Last edited {x}"],
  "ยังไม่ได้สร้างตารางเก็บชื่อเรียก/หมายเหตุ (IngredientNote) — ให้ DBA รัน backend/migrations/create_IngredientNote.sql ก่อน จึงจะบันทึกได้": [
    "The table for aliases / remarks (IngredientNote) has not been created yet — ask the DBA to run backend/migrations/create_IngredientNote.sql before saving",
  ],

  // products tab
  "ใช้ในสินค้า": ["Used in products"],
  "ลูกค้า / ตลาด": ["Customer / market"],
  "ประเภทการผสม": ["Mix type"],
  "Std (กก.)": ["Std (kg)"],
  "ไม่มีสินค้าที่ใช้ส่วนผสมนี้": ["No product uses this ingredient"],

  // usage tab
  "การใช้งานจริง": ["Actual usage"],
  "ช่วงวันที่ผสม": ["Mixing date range"],
  "ชั่งทั้งหมด (ครั้ง)": ["Weighings"],
  "นอกช่วง Min / Max": ["Outside Min / Max"],
  "แสดง {x} รายการล่าสุด — เลือกช่วงวันที่ให้แคบลงเพื่อดูรายการอื่น": ["Showing the latest {x} rows — narrow the date range to see others"],
  "ชั่งจริง": ["Weighed"],
  "ไม่มีการชั่งส่วนผสมนี้ในช่วงนี้": ["This ingredient was not weighed in this period"],

  // batch / supplier tab
  "Batch / ผู้ขาย": ["Batch / supplier"],
  "โหลดข้อมูล Batch ไม่สำเร็จ": ["Could not load the batches"],
  "ไม่พบใน WISEUP": ["Not found in WISEUP"],
  "{x} — แสดงเฉพาะ Batch จาก WC ยังไม่มีข้อมูลผู้ขาย": ["{x} — showing the Batches from WC only, without supplier data"],
  "พบข้อมูลรับเข้าใน WISEUP {x} จาก {x} Batch": ["Goods receipt found in WISEUP for {x} of {x} Batches"],
  "· แสดง {x} Batch ล่าสุด เลือกช่วงวันที่ให้แคบลงเพื่อดูรายการอื่น": [" · showing the latest {x} Batches — narrow the date range to see others"],
  "วันรับเข้า": ["Received"],
  "ปริมาณรับ": ["Quantity received"],
  "วันที่ผลิต": ["Production date"],
  "หมดอายุ": ["Expires"],
  "ชั่ง (ครั้ง)": ["Weighings"],
  "น้ำหนักรวม (กก.)": ["Total weight (kg)"],
  "ผสมล่าสุด": ["Last mixed"],
  "ไม่มี Batch ของส่วนผสมนี้ในช่วงนี้": ["No Batch of this ingredient in this period"],
  "ไม่สามารถเชื่อมต่อฐานข้อมูล WISEUP ได้": ["Cannot connect to the WISEUP database"],

  // lots in PFCM tab
  "Lot ใน PFCM": ["Lots in PFCM"],
  "ช่วงวันที่บันทึก WO": ["WO saved between"],
  "โหลดข้อมูล lot ไม่สำเร็จ": ["Could not load the lots"],
  "lot จะแสดงที่นี่เมื่อมีการกรอก WONo + Basket ในหน้ายืนยันบรรจุ — ตอนนี้ผูก WO ไว้แล้ว {x} lot{x}": ["Lots appear here when WONo + Basket are typed in the packing confirm screen — {x} lots are linked to a WO now{x}"],
  "(ล่าสุด {x})": [" (latest {x})"],
  "· อ่านรายการผูก WO ล่าสุด {x} รายการ เลือกช่วงวันที่ให้แคบลงเพื่อดูรายการอื่น": [" · read the latest {x} WO links — narrow the date range to see others"],
  "บันทึก WO": ["WO saved"],
  "เลขแผน": ["Plan no."],
  "สินค้า": ["Product"],
  "ไลน์": ["Line"],
  "WO / ตะกร้า": ["WO / basket"],
  "Batch ส่วนผสม": ["Ingredient Batch"],
  "ตะกร้า": ["Baskets"],
  "น้ำหนักส่วนผสม (กก.)": ["Ingredient weight (kg)"],
  "บรรจุ": ["Packed"],
  "ใบสอบกลับ": ["Traceback sheet"],
  "ไม่มี lot ที่ผูก WO และใช้ส่วนผสมนี้ในช่วงนี้": ["No lot linked to a WO used this ingredient in this period"],

  // switch: WONo required in the packing page
  "โหลดการตั้งค่าไม่สำเร็จ": ["Could not load the setting"],
  "เปิดการบังคับแล้ว": ["Requirement turned on"],
  "ปิดการบังคับแล้ว": ["Requirement turned off"],
  "เฉพาะ Supervisor / Master เปลี่ยนได้": ["Only a Supervisor / Master can change this"],
  "บันทึกไม่สำเร็จ": ["Could not save"],
  "บังคับกรอก WONo": ["Require WONo"],
  "เปิดอยู่ — ยืนยันบรรจุไม่ได้ถ้าไม่กรอก WONo + Basket": ["On — packing cannot be confirmed without a WONo + Basket"],
  "ปิดอยู่ — กรอกหรือไม่กรอกก็ได้": ["Off — typing it is optional"],
  "พนักงานจะกดยืนยันบรรจุไม่ได้ ถ้าไม่กรอก WONo — ยืนยันเปิดการบังคับ?": ["Staff will not be able to confirm packing without a WONo — turn the requirement on?"],
  "· เปลี่ยนล่าสุด {x}": [" · last changed {x}"],
  "required ต้องเป็น true หรือ false": ["required must be true or false"],
  "ยืนยัน": ["Confirm"],
  "ยกเลิก": ["Cancel"],
  "ต้องกรอก WONo และ Basket (จาก) อย่างน้อย 1 ชุด (หัวหน้าเปิดการบังคับไว้)": ["Please enter at least 1 set of WONo and Basket (from) — required by the supervisor"],

  // UsePKG (/packaging/UsePKG): create a document for any date while the edit mode is on
  "โหมดแก้ไขเปิดอยู่ — เลือกวันที่ใดก็ได้": ["Edit mode is on — any date can be picked"],
  "เอกสารที่เลยเวลาตัดกะแล้วจะถูกย้ายไปแท็บ \"เสร็จสิ้น\" อัตโนมัติ — เปิดโหมดแก้ไขไว้เพื่อเพิ่ม/แก้แถวต่อได้": ["A document past its shift cut-off moves to the \"Done\" tab automatically — keep edit mode on to add / edit its rows"],

  // packing confirm: the confirm is saved but the WONo is not
  "{x} แต่บันทึก WONo ไม่สำเร็จ {x} รายการ: {x}": ["{x} but the WONo could not be saved for {x} rows: {x}"],

  // messages from the API
  "เลือกช่วงวันที่ได้ไม่เกิน {x} วัน": ["You can pick at most {x} days"],
  "กรุณาระบุรหัสส่วนผสม": ["Please give the ingredient code"],
  "ไม่พบส่วนผสมนี้": ["Ingredient not found"],
};
