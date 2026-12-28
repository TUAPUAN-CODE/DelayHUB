import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import Buttom from "../../Layout/Buttom";
import ForwardTrace from "./Asset/ForwardTrace";
import SearchPanel from "./Asset/SearchPanel";
import PkgUsageView from "./Asset/PkgUsageView";
import IngUsageView from "./Asset/IngUsageView";
import TracebackDetailView from "./Asset/TracebackDetailView";
import BatchReportView from "./Asset/BatchReportView";
import MesDocView from "./Asset/MesDocView";
import { Segmented, Tag } from "./Asset/TraceAtoms";
import { makeForm, defaultSort, traceCodes, unusedConditions } from "./Asset/traceForm";
import { T } from "./Asset/tracebackUI";
import { scopeFromParams, readRecent } from "./Asset/tracebackCore";


// /sup/Traceback — ONE page, ONE search form (SearchPanel): put as many conditions as you like (Batch ตั้งต้น / 2X / Lot, Mat, Code, document, line, dates — all optional),
// press ค้นหา, and read the result in the view you need (the tabs share the same conditions; a tab searches when it is opened after a new search):
//   report  : the report of the Batches (TB-1, TB-2 … one row per Mat × production day) + its Delay report + the packaging documents, Excel / PDF
//   ingusage: FORWARD from a chemical / ingredient Batch: WC baskets -> WONo -> the PFCM raw-material rows that recorded that WONo (Asset/IngUsageView.jsx)
//   mesdoc  : the QC receiving documents of MES (WISEUP) for the Batches — preview + Excel / PDF (Asset/MesDocView.jsx, mesDocs.js)
//   forward : where the Batch / Lot went next (needs a Batch / Lot)
//   ?doc_no=&code= opens that document's sheet · ?scope=1&code=&batch=&line=… the sheet of a filter · ?code=&type= opens the forward tab with that code
// (the old pages "จำลองการเรียกคืน" / "รายการกักสินค้า" were already hidden; their code stays in Asset/ — MockRecall.jsx, HoldList.jsx)
const TABS = [
  { value: "report", label: "รายงาน Batch" },
  { value: "pkgusage", label: "รายงานการใช้บรรจุภัณฑ์" },
  { value: "ingusage", label: "รายงานการใช้เคมี / ส่วนผสม" },
  // hidden for now (the views stay in the code): { value: "mesdoc", label: "เอกสาร QC (MES)" }, { value: "forward", label: "ปลายทางของ Batch / Lot" }
];

/** the conditions of a search (the order of the result is not one of them: it applies without a new search) */
const searchKey = (f) => JSON.stringify({ ...f, sort: "" });

const TracebackPage = () => {
  const [params, setParams] = useSearchParams();
  const docNo = params.get("doc_no");
  // ?scope=1&code=&batch=&line=... = ใบสอบกลับตามตัวกรองของหน้าค้นหา (ไม่ผูกกับเอกสารเดียว)
  const scope = scopeFromParams(params);
  const fromForwardLink = !!(params.get("code") && (params.get("mode") === "forward" || params.get("type")));
  // ใบสอบกลับแสดงใต้ตารางผลในหน้านี้เลย (ลิงก์ ?doc_no= / ?scope=1 เปิดมาพร้อมใบนั้น)
  const [record, setRecord] = useState(() => scope || (docNo ? { doc_no: docNo, code: params.get("code") || "" } : null));
  const recordRef = useRef(null);
  useEffect(() => {
    if (record) recordRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [record]);

  const [form, setForm] = useState(() => makeForm("backward", fromForwardLink ? { trace: (params.get("code") || "").split(",").join(" ") } : {}));
  const formRef = useRef(form);
  formRef.current = form;
  const [tab, setTab] = useState("report");
  const [searchVer, setSearchVer] = useState(fromForwardLink ? 1 : 0);   // +1 at every press of ค้นหา
  const ran = useRef({});                                                // tab -> the searchVer it was searched for
  const running = useRef({});                                            // tab -> { key } of the search that is running in it
  const [runningKeys, setRunningKeys] = useState({});                    // the same for the screen: tab -> the key
  const fwdRef = useRef(null);
  const reportRef = useRef(null);
  const pkgRef = useRef(null);
  const ingRef = useRef(null);
  const mesRef = useRef(null);
  const [recentTick, setRecentTick] = useState(0);
  const recent = useMemo(() => readRecent().filter((r) => r.kind === "fwd"), [recentTick]); // eslint-disable-line react-hooks/exhaustive-deps

  // a tab searches when it is shown and has not been searched for the current ค้นหา
  useEffect(() => {
    if (searchVer === 0 || ran.current[tab] === searchVer) return;
    ran.current[tab] = searchVer;
    if (tab === "forward" && !traceCodes(formRef.current).length) return;
    const view = { report: reportRef, pkgusage: pkgRef, ingusage: ingRef, mesdoc: mesRef, forward: fwdRef }[tab].current;
    const job = { key: searchKey(formRef.current) };
    running.current[tab] = job;
    setRunningKeys((r) => ({ ...r, [tab]: job.key }));
    Promise.resolve(view?.search()).finally(() => {
      if (running.current[tab] !== job) return;      // a newer search of this tab (or "ล้างเงื่อนไข") took its place
      delete running.current[tab];
      setRunningKeys((r) => ({ ...r, [tab]: "" }));
    });
  }, [tab, searchVer]);

  // the queries are heavy: a second press (or Enter) while the same conditions are still being searched does nothing
  const onSearch = () => {
    if (running.current[tab]?.key === searchKey(formRef.current)) return;
    setRecord(null); ran.current = {}; setSearchVer((v) => v + 1);
  };
  const onReset = () => {
    setRecord(null); ran.current = {}; running.current = {}; setRunningKeys({}); setSearchVer(0); setForm(makeForm("backward"));
    fwdRef.current?.reset(); reportRef.current?.reset(); pkgRef.current?.reset(); ingRef.current?.reset(); mesRef.current?.reset();
  };

  /** change some conditions and search at once */
  const searchWith = (part) => {
    formRef.current = { ...formRef.current, ...part };
    setForm(formRef.current);
    onSearch();
  };
  const pickRecent = (r) => searchWith({ trace: r.code.split(",").join(" ") });
  const searchAllStatus = () => searchWith({ pack_status: "all" });

  const openRecord = useCallback((doc_no, code) => setRecord({ doc_no, code }), []);
  const onForwardQuery = useCallback(({ code, type }) => {
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete("mode"); next.set("code", code); next.set("type", type);
      return next;
    }, { replace: true });
  }, [setParams]);

  // the forward trace keeps its own order (day, newest first) and shows every status
  const fwdForm = useMemo(() => ({ ...form, sort: defaultSort("forward"), pack_status: "all" }), [form]);
  const show = (v) => ({ display: tab === v ? "block" : "none" });
  const hasCodes = traceCodes(form).length > 0;
  const unused = unusedConditions(form, tab);

  return (
    <div style={{ backgroundColor: T.bg }} className="flex-1 overflow-auto relative z-10">
      <main className="max-w-8xl mx-auto py-1 px-1 lg:px-8">
        <style>{`@keyframes tbSpin { to { transform: rotate(360deg) } }`}</style>

        <SearchPanel form={form} setForm={setForm} onSearch={onSearch} onReset={onReset} loading={runningKeys[tab] === searchKey(form)} recent={recent} onPickRecent={pickRecent} />

        <div style={{ margin: "14px 0 10px" }}><Segmented value={tab} onChange={setTab} options={TABS} /></div>
        {unused.length > 0 && (
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", margin: "0 2px 10px", fontSize: 12.5, color: T.text2 }}>
            <span>แท็บนี้ไม่ได้ใช้เงื่อนไข:</span>{unused.map((label) => <Tag key={label} tone="orange">{label}</Tag>)}
          </div>
        )}

        <div style={{ paddingBottom: 12 }}>
          <div style={show("report")}>
            {searchVer === 0 && <div style={{ padding: 18, fontSize: 13, color: T.text2, border: `1px dashed ${T.blueLine}`, borderRadius: 12, textAlign: "center" }}>ใส่ Batch (หลาย Batch ได้) หรือเงื่อนไขอื่น แล้วกดค้นหา</div>}
            <BatchReportView ref={reportRef} form={form} onAllStatus={searchAllStatus} />
          </div>

          <div style={show("pkgusage")}>
            {searchVer === 0 && <div style={{ padding: 18, fontSize: 13, color: T.text2, border: `1px dashed ${T.blueLine}`, borderRadius: 12, textAlign: "center" }}>ใส่ Batch / Lot บรรจุภัณฑ์ (หลายตัวได้) หรือรหัสวัตถุดิบ (Mat) ในช่องค้นหาด้านบน แล้วกดค้นหา — วันที่ไม่ใส่ก็ได้</div>}
            <PkgUsageView ref={pkgRef} form={form} />
          </div>

          <div style={show("ingusage")}>
            {searchVer === 0 && <div style={{ padding: 18, fontSize: 13, color: T.text2, border: `1px dashed ${T.blueLine}`, borderRadius: 12, textAlign: "center" }}>ใส่ Batch ของเคมี / ส่วนผสม (หลายตัวได้) ในช่องค้นหาด้านบน แล้วกดค้นหา — ดูว่า WO ไหนและวัตถุดิบรายการไหนใช้ Batch นี้</div>}
            <IngUsageView ref={ingRef} form={form} />
          </div>

          <div style={show("mesdoc")}>
            <MesDocView ref={mesRef} form={form} />
          </div>

          <div style={{ ...show("forward"), paddingTop: 8 }}>
            {!hasCodes && <div style={{ padding: 18, fontSize: 13, color: T.text2, border: `1px dashed ${T.blueLine}`, borderRadius: 12, textAlign: "center" }}>ใส่ Batch / Lot ในช่องค้นหา เพื่อดูว่าไปที่ไหนต่อ</div>}
            <div style={{ display: hasCodes ? "block" : "none" }}>
              <ForwardTrace
                ref={fwdRef}
                initialCode={params.get("code") || ""}
                initialType={params.get("type") || "auto"}
                onOpenRecord={openRecord}
                onQueryChange={onForwardQuery}
                onRan={() => setRecentTick((n) => n + 1)}
                form={fwdForm}
              />
            </div>
          </div>
        </div>

        {record && (
          <div ref={recordRef} style={{ paddingBottom: 12 }}>
            <TracebackDetailView
              docNo={record.doc_no} code={record.code} scope={record.scope ? record : null}
              onClose={() => setRecord(null)}
            />
          </div>
        )}
      </main>
      <main className="max-w-8xl mx-auto py-1 px-1 lg:px-8">
        <Buttom title="Copyright © 2025 i-Tail Corporation Public Company Limited. All right reserved" />
      </main>
    </div>
  );
};

export default TracebackPage;
