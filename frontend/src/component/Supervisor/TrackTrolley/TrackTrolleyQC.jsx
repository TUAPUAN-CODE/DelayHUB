import Header from "../../Layout/Header";
import Buttom from "../../Layout/Buttom";
import ParentComponent from "./Asset/ParentComponent";
import { ColdScanModeSwitch } from "../../ColdStorage/RoomTableSupervisor/Asset/flow/ColdScanGate";

const TrackTrolleyQC = () => {
  return (
    <div
      style={{ backgroundColor: "#fff" }}
      className="flex-1 overflow-auto relative z-10"
    >
      <main className="max-w-8xl mx-auto py-1 px-1 lg:px-8">
        <Header title="ตรวจสอบสถานะวัตถุดิบ" />
        {/* วิธีรับเข้า/ส่งออกห้องเย็นของทั้งระบบ — แสดงเฉพาะบัญชีที่ server อนุญาต */}
        <ColdScanModeSwitch />
      </main>
      <main className="max-w-8xl mx-auto py-1 px-1 lg:px-8">
        <ParentComponent />
      </main>
      <main className="max-w-8xl mx-auto py-1 px-1 lg:px-8">
        <Buttom title="Copyright © 2025 i-Tail Corporation Public Company Limited. All right reserved" />
      </main>
    </div>
  );
};

export default TrackTrolleyQC;
