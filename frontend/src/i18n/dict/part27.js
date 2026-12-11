// Dictionary: Thai source text -> [English, Burmese, Khmer]. "{x}" stands for any value the code puts in (see ../lookup.js).
// Cold room check-in / check-out by QR (ColdStorage/RoomTableSupervisor/Asset/flow/ColdScanGate.jsx).
export default {
  "แบบเดิม": ["Old way", "နည်းဟောင်း", "វិធីចាស់"],
  "สแกน QR": ["Scan QR", "QR စကင်ဖတ်ရန်", "ស្កេន QR"],
  "วิธีรับเข้า / ส่งออกห้องเย็น (ทุกคน):": ["Cold room check-in / check-out (everyone):", "အေးခန်း ဝင်/ထွက်နည်း (အားလုံး):", "វិធីទទួលចូល / បញ្ចេញពីបន្ទប់ត្រជាក់ (គ្រប់គ្នា)៖"],
  "ต้องสแกน QR รถเข็นหรือสลีปก่อนรับเข้า/ส่งออกทุกครั้ง": ["The QR of the trolley or slip must be scanned before every check-in/check-out", "ဝင်/ထွက်တိုင်း မလုပ်မီ လှည်း သို့မဟုတ် စလစ်၏ QR ကို စကင်ဖတ်ရမည်", "ត្រូវស្កេន QR រទេះ ឬស្លីបមុនរាល់ការទទួលចូល/បញ្ចេញ"],
  "กดรับเข้า/ส่งออกได้เลยเหมือนเดิม": ["Check-in/check-out by pressing the button as before", "ယခင်အတိုင်း ခလုတ်နှိပ်၍ ဝင်/ထွက်နိုင်သည်", "ចុចទទួលចូល/បញ្ចេញបានភ្លាមដូចមុន"],
  "บัญชีนี้ไม่มีสิทธิ์เปลี่ยนวิธีรับเข้า/ส่งออกห้องเย็น": ["This account may not change the cold room check-in/check-out method", "ဤအကောင့်သည် အေးခန်း ဝင်/ထွက်နည်းကို ပြောင်း၍မရပါ", "គណនីនេះគ្មានសិទ្ធិផ្លាស់ប្តូរវិធីទទួលចូល/បញ្ចេញបន្ទប់ត្រជាក់ទេ"],
  "โหมดไม่ถูกต้อง": ["Invalid mode", "မုဒ်မမှန်ပါ", "របៀបមិនត្រឹមត្រូវ"],
  "สแกน QR ก่อน": ["Scan the QR before", "မလုပ်မီ QR ကို စကင်ဖတ်ပါ", "ស្កេន QR មុននឹង"],
  "รถเข็น": ["Trolley", "လှည်း", "រទេះ"],
  "— สแกน QR ของรถเข็น หรือ QR บนสลีปของรายการบนรถเข็นคันนี้": ["— scan the QR of the trolley, or the QR on the slip of an item on this trolley", "— လှည်း၏ QR သို့မဟုတ် ဤလှည်းပေါ်ရှိ ပစ္စည်း၏ စလစ်ပေါ်ရှိ QR ကို စကင်ဖတ်ပါ", "— ស្កេន QR របស់រទេះ ឬ QR លើស្លីបនៃមុខទំនិញនៅលើរទេះនេះ"],
  "เปิดกล้องไม่ได้ — ใช้เครื่องสแกนยิงลงช่องด้านล่างแทน": ["Cannot open the camera — use a handheld scanner into the field below instead", "ကင်မရာဖွင့်၍မရပါ — အောက်ပါအကွက်ထဲသို့ စကင်နာဖြင့် ဖတ်ပါ", "មិនអាចបើកកាមេរ៉ាបានទេ — ប្រើម៉ាស៊ីនស្កេនបាញ់ចូលប្រអប់ខាងក្រោមជំនួស"],
  "หรือใช้เครื่องสแกนยิงลงช่องนี้ แล้วกด Enter": ["Or scan into this field with a handheld scanner, then press Enter", "သို့မဟုတ် ဤအကွက်ထဲသို့ စကင်နာဖြင့်ဖတ်ပြီး Enter နှိပ်ပါ", "ឬប្រើម៉ាស៊ីនស្កេនបាញ់ចូលប្រអប់នេះ រួចចុច Enter"],
  "ตรวจสอบ": ["Check", "စစ်ဆေးရန်", "ពិនិត្យ"],
  "อ่าน QR ไม่ได้ — สแกน QR ของรถเข็นหรือของสลีปรายการ": ["Cannot read the QR — scan the QR of the trolley or of the item slip", "QR ကို ဖတ်၍မရပါ — လှည်း သို့မဟုတ် ပစ္စည်းစလစ်၏ QR ကို စကင်ဖတ်ပါ", "មិនអាចអាន QR បានទេ — ស្កេន QR របស់រទេះ ឬរបស់ស្លីបមុខទំនិញ"],
  "รถเข็นที่สแกน ({x}) ไม่ใช่รถเข็นของรายการนี้ ({x})": ["The scanned trolley ({x}) is not the trolley of this item ({x})", "စကင်ဖတ်ထားသော လှည်း ({x}) သည် ဤပစ္စည်း၏ လှည်း ({x}) မဟုတ်ပါ", "រទេះដែលបានស្កេន ({x}) មិនមែនជារទេះនៃមុខទំនិញនេះ ({x}) ទេ"],
  "สลีปที่สแกน (รายการ {x}) ไม่ได้อยู่บนรถเข็น {x}": ["The scanned slip (item {x}) is not on trolley {x}", "စကင်ဖတ်ထားသော စလစ် (ပစ္စည်း {x}) သည် လှည်း {x} ပေါ်တွင် မရှိပါ", "ស្លីបដែលបានស្កេន (មុខទំនិញ {x}) មិននៅលើរទេះ {x} ទេ"],
  "บันทึกโหมดเช็กอิน/เช็กเอาต์ไม่สำเร็จ ลองใหม่อีกครั้ง": ["Could not save the check-in/check-out mode, please try again", "ဝင်/ထွက် မုဒ်ကို သိမ်း၍မရပါ၊ ထပ်စမ်းပါ", "មិនអាចរក្សាទុករបៀប Check-in/Check-out បានទេ សូមព្យាយាមម្តងទៀត"],
};
