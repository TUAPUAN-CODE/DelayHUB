import { Navigate, Route, Routes } from "react-router-dom";
import { Suspense, lazy } from "react";

import Sidebar from "./SidebarSup";

// ใช้ Lazy Loading เพื่อลดขนาดไฟล์ที่โหลดตอนแรก
const TableUserPage = lazy(() => import("./TableUser/TableUserPage"));

// Rawmat
const RawmatTypeTable = lazy(() => import("./TableRawmat/RawmatType/RawmatTypeTable"));
const RawmatTable = lazy(() => import("./TableRawmat/Rawmat/RawmatTable"));
const ProcessingTable = lazy(() => import("./TableRawmat/Processing/ProcessingTable"));
const CookGroupTable = lazy(() => import("./TableRawmat/CookGroup/CookGroupTable"));
const RawmatGroupTable = lazy(() => import("./TableRawmat/RawmatGroup/RawmatGroupTable"));

// Production (Code): bound to every Mat automatically — the ProdRawmat page is no longer used
const ProductionTable = lazy(() => import("./TableProduction/Production/ProductionTable"));


const MDmanagepage = lazy(() => import("./MDmanage/MDmanagepage"));



const LineTable = lazy(() => import("./TableLine/AddLine/LineTable"));

const LineNameTable = lazy(() => import("./TableLine/AddLineName/LineNameTable"));

const CartTable = lazy(() => import("./CartTable/CartTable"));

const WorkplaceSelector = lazy(() => import("../User/WorkplaceSelector.jsx"));



const WorkplacePage = lazy(() => import("./Workplace/WorkplacePage"));

const TrackTrolleyQC = lazy(() => import("./TrackTrolley/TrackTrolleyQC.jsx"));
const TracebackPage = lazy(() => import("./Traceback/TracebackPage"));
const ProductRecipePage = lazy(() => import("./ProductRecipe/ProductRecipePage")); // customer · market · product → formula, mixing steps, solutions, toppings + PDF of the documents it prints
const WorkOrderPage = lazy(() => import("./WorkOrder/WorkOrderPage")); // production order (WOId) → formula, baskets x batches, solutions, weights, inspections, log
const SettingPage = lazy(() => import("./Setting/SettingPage")); // default UI of each Role (now: ดำเนินการเสร็จสิ้น = today only) — Supervisor / Master + the Setting password
const LineAlertPage = lazy(() => import("./LineAlert/LineAlertPage")); // send the LINE alerts now (no 1 hour wait)
const ReportPage = lazy(() => import("./Report/ReportPage")); // one report: %Tie / Pareto / trend / table (replaces Delay %, Delay SC, Delay IP)
const SupplierPage = lazy(() => import("./Supplier/SupplierPage")); // WISEUP: suppliers → goods receipts, incoming inspection results; customer summary
const IngredientPage = lazy(() => import("./Ingredient/IngredientPage")); // every ingredient (WC): products that use it, what was weighed, alias / remark kept in PFCMv2
const SheetPage = lazy(() => import("../Sheet/SheetPage")); // only its Done table (ดำเนินการเสร็จสิ้น) at /sup/Done — the in-process table stays removed for Supervisor


// เก็บเส้นทางทั้งหมดไว้ใน Array เพื่อลดโค้ดซ้ำซ้อน
const routes = [

  // จัดการวัตถุดิบ | Rawmat Management
  { path: "/RawmatType", element: <RawmatTypeTable /> },
  { path: "/Rawmat", element: <RawmatTable /> },
  { path: "/RawmatGroup", element: <RawmatGroupTable /> },
  { path: "/Processing", element: <ProcessingTable /> },
  // { path: "/CookGroup", element: <CookGroupTable /> },

  // จัดการการผลิต
  { path: "/Production", element: <ProductionTable /> },

  // จัดการพนักงาน
  { path: "/TableUserPage", element: <TableUserPage /> },

  // จัดการการรถเข็นรอเข้าห้องเย็น


// จัดการ Metal Detector
{ path: "/MDmanage", element: <MDmanagepage /> },


{ path: "/AddLine", element: <LineTable /> },
{ path: "/AddLineName", element: <LineNameTable /> },

{ path: "/CartMange", element: <CartTable /> },




{ path: "/WorkplaceSelector", element: <WorkplaceSelector /> },
{ path: "/Setting", element: <SettingPage /> },
{ path: "/WorkplacePage", element: <WorkplacePage /> },
{ path: "/TrackTrolley", element: <TrackTrolleyQC/> },
{ path: "/Report", element: <ReportPage /> },
{ path: "/ProductRecipe", element: <ProductRecipePage /> },
{ path: "/WorkOrder", element: <WorkOrderPage /> },
{ path: "/LineAlert", element: <LineAlertPage /> },
{ path: "/Supplier", element: <SupplierPage /> },
{ path: "/Ingredient", element: <IngredientPage /> },
{ path: "/Done", element: <SheetPage role="sup" view="done" /> },
  // // จัดการการทำงาน
  // { path: "/Table/WorkPlace", element: <TableWorkPlaceSup /> },
  // { path: "/Table/Role", element: <TableRoleSup /> },
  // { path: "/Table/Activity", element: <TableActivitySup /> },
  // { path: "/Table/PD", element: <TablePDSup /> },
];

function AppSup() {
  return (
    <div className="flex flex-col h-screen overflow-hidden">
      {/* BG */}
      <div className="fixed inset-0 z-0">
        <div className="absolute inset-0 bg-gradient-to-br opacity-80" />
        <div className="absolute inset-0 " />
      </div>

      <Sidebar />

      {/* ใช้ Suspense เพื่อรองรับ Lazy Loading */}
      <Suspense
        fallback={
          <div className="text-center mt-10 text-gray-500">Loading...</div>
        }
      >
        <Routes>
          <Route path="/Traceback" element={<TracebackPage />} />
          {/* the three old delay reports became one: old links go to the report */}
          {["/DelayTimepercentage_tie", "/DelayTimeTrackingRM", "/TrackTrolley/inprocess"].map((p) => (
            <Route key={p} path={p} element={<Navigate to="/sup/Report" replace />} />
          ))}
          {/* pages that were removed (the Sheet page กำลังดำเนินการ, ค้นหา mapping_id and ProdRawmat too): old links go to ตารางวัตถุดิบ.
              ดำเนินการเสร็จสิ้น is back on its own address /sup/Done (Done table only); the old /sup/Sheet still goes to ตารางวัตถุดิบ */}
          {["/", "/Sheet", "/Mapping", "/ProdRawmat", "/TableMainSupv", "/TableToCold", "/HisInput", "/ipscvF", "/AddPKG", "/AddIGD", "/DelayTraking", "/import/rm/csv", "/delay/report", "/delay/report/line", "/DelayTimeTrackingRMinprocess"].map((p) => (
            <Route key={p} path={p} element={<Navigate to="/sup/Rawmat" replace />} />
          ))}
          {routes.map((route, index) => (
            <Route key={index} path={route.path} element={route.element} />
          ))}
        </Routes>
      </Suspense>
    </div>
  );
}

export default AppSup;
