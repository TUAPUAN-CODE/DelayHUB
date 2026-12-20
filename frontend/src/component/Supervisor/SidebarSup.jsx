import { useMemo } from "react";
import { Fish, Rows3, ShoppingCart, Users, ScanEye, Timer, LogOut, Route as RouteIcon, Send, FlaskConical, ClipboardList, Truck, Beaker, CheckCircle2, Settings } from "lucide-react";
import AppSidebar from "../Layout/AppSidebar";

const SidebarSup = () => {
  const posId = parseInt(localStorage.getItem("pos_id"), 10);
  const canManageTrolley = [4, 6].includes(posId);   // "จัดการรถเข็น" and "เพิ่ม Line Type/Line name" are for pos 4 and 6 only

  const sections = useMemo(() => [
    {
      items: [
        {
          name: "วัตถุดิบ", icon: Fish,
          submenu: [
            { name: "ตารางวัตถุดิบ", href: "/sup/Rawmat" },
            { name: "ตารางประเภทวัตถุดิบ", href: "/sup/RawmatType" },
            { name: "ตารางกลุ่มเวลาวัตถุดิบ", href: "/sup/RawmatGroup" },
            { name: "ตารางการแปรรูป", href: "/sup/Processing" },
            // Production (Code) is bound to every Mat automatically, so the old "ตารางการผลิตวัตถุดิบ" (ProdRawmat) page is gone
            { name: "ตารางแผนการผลิต", href: "/sup/Production" },
          ],
        },
        ...(canManageTrolley ? [{
          name: "Line", icon: Rows3,
          submenu: [
            { name: "เพิ่ม Line Type", href: "/sup/AddLine" },
            { name: "เพิ่ม Line Name", href: "/sup/AddLineName" },
          ],
        }] : []),
        ...(canManageTrolley ? [{
          name: "รถเข็น", icon: ShoppingCart,
          submenu: [
            { name: "จัดการรถเข็น", href: "/sup/CartMange" },
            { name: "เคลียร์รถเข็น", href: "/sup/TrackTrolley" },
          ],
        }] : []),
        { name: "ดำเนินการเสร็จสิ้น", icon: CheckCircle2, href: "/sup/Done" },
        { name: "พนักงาน", icon: Users, href: "/sup/TableUserPage" },
        { name: "Metal Detector", icon: ScanEye, href: "/sup/MDmanage" },
        { name: "Report", icon: Timer, href: "/sup/Report" },
        { name: "Traceback", icon: RouteIcon, href: "/sup/Traceback" },
        { name: "สูตรการผลิต", icon: FlaskConical, href: "/sup/ProductRecipe" },
        { name: "ส่วนผสม (Ingredient)", icon: Beaker, href: "/sup/Ingredient" },
        { name: "ใบสั่งผลิต (WO)", icon: ClipboardList, href: "/sup/WorkOrder" },
        { name: "ผู้ขาย / ลูกค้า", icon: Truck, href: "/sup/Supplier" },
        { name: "แจ้งเตือน LINE", icon: Send, href: "/sup/LineAlert" },
        { name: "Setting", icon: Settings, href: "/sup/Setting" },
        { name: "ออกจากระบบ", icon: LogOut, href: "/logout" },
      ],
    },
  ], [canManageTrolley]);

  return <AppSidebar title="DelayHUB" subtitle="Supervisor" sections={sections} />;
};

export default SidebarSup;
