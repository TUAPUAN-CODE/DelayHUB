// แท็บ "เอกสาร QC (MES)" ของหน้า Traceback: Batch ในช่องค้นหา → ล็อตตรวจรับใน MES (WISEUP) → เอกสาร QC ตาม Template รายงานของ MES ที่ยังใช้งาน
//   ดูตัวอย่างเอกสารบนหน้าเว็บ · Export Excel (1 Sheet ต่อเอกสาร × ล็อต) · Export PDF — ทีละเอกสาร หรือทั้งหมดในไฟล์เดียว
// Batch 2X ใส่ได้ (server แปลงเป็น Batch ตั้งต้นก่อนค้นใน MES) · รายการเอกสาร / ที่มาของข้อมูลอยู่ใน mesDocs.js
import { forwardRef, useCallback, useImperativeHandle, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import { Btn, Spinner, Tag } from './TraceAtoms';
import { T } from './tracebackUI';
import { traceCodes } from './traceForm';
import { buildMesDocs, MES_DOCS, PLAN_GROUPS, planGroupOf, matName } from './mesDocs';
import { modelsToXlsx, modelsToPdf, downloadBlob, safeFileName } from './mesDocExport';
import { mesFormToXlsx } from './mesFormXlsx';

const API_URL = import.meta.env.VITE_API_URL;
const box = { border: `1px solid ${T.line}`, borderRadius: 10, background: T.white };
const hint = { padding: 18, fontSize: 13, color: T.text2, border: `1px dashed ${T.blueLine}`, borderRadius: 12, textAlign: 'center' };

const TONE_BG = { bad: T.badSoft, ok: undefined, orange: T.orangeSoft };

/** ตัวอย่างเอกสาร 1 ฉบับ (โมเดลเดียวกับที่ Export) */
export const DocPreview = ({ model }) => {
  const cols = model.table.columns;
  const Pairs = ({ pairs }) => (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', border: `1px solid ${T.line}`, borderRadius: 8, overflow: 'hidden' }}>
      {pairs.map(([k, v]) => (
        <div key={k} style={{ display: 'flex', borderBottom: `1px solid ${T.line}`, borderRight: `1px solid ${T.line}`, fontSize: 12.5 }}>
          <div style={{ width: 150, flex: 'none', background: T.blueSoft, color: T.blueDeep, fontWeight: 600, padding: '6px 9px' }}>{k}</div>
          <div style={{ padding: '6px 9px', color: v ? T.text : T.text2, wordBreak: 'break-word' }}>{v || '—'}</div>
        </div>
      ))}
    </div>
  );
  return (
    <div style={{ ...box, padding: 14, marginTop: 8 }}>
      <div style={{ fontSize: 16, fontWeight: 700, color: T.blueDeep }}>{model.title}</div>
      <div style={{ fontSize: 12, color: T.text2, margin: '2px 0 10px' }}>{model.subtitle}</div>
      {model.headerPairs.length > 0 && <Pairs pairs={model.headerPairs} />}
      <div style={{ overflow: 'auto', maxHeight: 520, marginTop: 10, border: `1px solid ${T.line}`, borderRadius: 8 }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>{cols.map((c) => <th key={c.key} style={{ position: 'sticky', top: 0, background: T.blue, color: T.white, fontSize: 12, fontWeight: 600, padding: '7px 9px', textAlign: c.align || 'left', whiteSpace: 'nowrap' }}>{c.label}</th>)}</tr>
          </thead>
          <tbody>
            {model.table.rows.length === 0 && <tr><td colSpan={cols.length} style={{ padding: 14, fontSize: 12.5, color: T.text2 }}>ไม่มีข้อมูล</td></tr>}
            {model.table.rows.map((r, i) => (
              <tr key={i} style={{ background: model.kind === 'form' ? (i % 2 ? T.bg : T.white) : TONE_BG[r._tone] || (i % 2 ? T.bg : T.white) }}>
                {cols.map((c) => {
                  const isEval = c.key === 'eval' || c.key === 'Eval';
                  const color = isEval ? (r._tone === 'bad' ? T.bad : r._tone === 'ok' ? T.ok : T.text) : T.text;
                  return (
                    <td key={c.key} style={{
                      fontSize: 12.5, color, fontWeight: isEval && r._tone ? 700 : 400, padding: '6px 9px', borderBottom: `1px solid ${T.line}`,
                      textAlign: c.align || 'left', verticalAlign: 'top', background: isEval && r._tone === 'bad' ? T.badSoft : undefined,
                      whiteSpace: (c.width || 14) > 20 ? 'normal' : 'nowrap', minWidth: (c.width || 14) > 20 ? 160 : undefined,
                    }}>{r[c.key] === 0 || r[c.key] ? String(r[c.key]) : ''}</td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {model.footerPairs.length > 0 && <div style={{ marginTop: 10 }}><Pairs pairs={model.footerPairs} /></div>}
      <div style={{ fontSize: 11, color: T.text2, marginTop: 8 }}>{model.note}</div>
    </div>
  );
};

/** การ์ดของ 1 เอกสาร: ปุ่ม Export + เลือกล็อตที่จะดูตัวอย่าง */
export const DocCard = ({ group, busy, run, batchLabel }) => {
  const { doc, models } = group;
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState(0);
  const fails = models.reduce((a, m) => a + (m.stats?.fail || 0), 0);
  const base = safeFileName(`${doc.code || doc.title} ${batchLabel}`);
  return (
    <div style={{ ...box, padding: '12px 14px', marginBottom: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <div style={{ minWidth: 260 }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: T.text }}>
            {doc.code && <span style={{ color: T.orange, marginRight: 6 }}>{doc.code}</span>}{doc.title}
          </div>
          <div style={{ fontSize: 12, color: T.text2, marginTop: 2 }}>
            {doc.th} · {doc.kind === 'form' ? `${models.length} ฉบับ (1 ฉบับ / ล็อต)` : `${models[0].table.rows.length} แถว`} · Template MES ID {doc.mesId}
          </div>
          <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
            {doc.groups === 'ALL' ? <Tag tone="plain">ใช้กับทุกชนิด</Tag> : doc.groups.map((g) => <Tag key={g}>{PLAN_GROUPS[g]?.label || g}</Tag>)}
            {fails > 0 && <Tag tone="bad">ไม่ผ่าน {fails} รายการ</Tag>}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <Btn variant="outline" onClick={() => setOpen((o) => !o)}>{open ? 'ซ่อนตัวอย่าง' : 'ดูตัวอย่าง'}</Btn>
          <Btn variant="outline" disabled={!!busy} onClick={() => run(`x${doc.key}`, async () => downloadBlob(models[0]?.form ? await mesFormToXlsx(models[0]) : modelsToXlsx(models), `${base}.xlsx`))} title={models[0]?.form ? `ฟอร์มจริง ${models[0].form}` : undefined}>
            {busy === `x${doc.key}` ? <Spinner size={14} /> : null}Excel
          </Btn>
          <Btn variant="outline" disabled={!!busy} onClick={() => run(`p${doc.key}`, () => downloadBlob(modelsToPdf(models), `${base}.pdf`))}>
            {busy === `p${doc.key}` ? <Spinner size={14} /> : null}PDF
          </Btn>
        </div>
      </div>
      {open && (
        <div style={{ marginTop: 10 }}>
          {models.length > 1 && (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {models.map((m, i) => (
                <button key={m.id} type="button" onClick={() => setPick(i)} style={{
                  border: `1.5px solid ${i === pick ? T.blue : T.line}`, background: i === pick ? T.blueSoft : T.white, color: T.blueDeep,
                  borderRadius: 8, padding: '5px 10px', fontSize: 12, cursor: 'pointer', fontFamily: 'inherit',
                }}>{group.lots[i] ? `${group.lots[i].InspectionLot} · ${group.lots[i].Batch}` : m.sheetName}{m.stats?.fail ? ' ⚠' : ''}</button>
              ))}
            </div>
          )}
          <DocPreview model={models[Math.min(pick, models.length - 1)]} />
        </div>
      )}
    </div>
  );
};

const MesDocView = forwardRef(({ form }, ref) => {
  const [state, setState] = useState({ loading: false, error: '', data: null, capped: false, codes: [] });
  const [busy, setBusy] = useState('');
  const reqId = useRef(0);

  const search = useCallback(async () => {
    const codes = traceCodes(form);
    if (!codes.length) { setState({ loading: false, error: '', data: null, capped: false, codes }); return; }
    const id = ++reqId.current;
    setState((s) => ({ ...s, loading: true, error: '', codes }));
    try {
      const res = await axios.get(`${API_URL}/api/mesdoc/by-batch`, { params: { batch: codes.join(',') } });
      if (id !== reqId.current) return;
      if (!res.data?.success) throw new Error(res.data?.error || 'ค้นหาไม่สำเร็จ');
      setState({ loading: false, error: '', data: res.data.data, capped: !!res.data.capped, codes });
    } catch (e) {
      if (id !== reqId.current) return;
      console.error('mesdoc error:', e);
      setState({ loading: false, error: e.response?.data?.error || e.message || 'ค้นหาไม่สำเร็จ', data: null, capped: false, codes });
    }
  }, [form]);

  const reset = useCallback(() => { reqId.current++; setState({ loading: false, error: '', data: null, capped: false, codes: [] }); }, []);
  useImperativeHandle(ref, () => ({ search, reset }), [search, reset]);

  const groups = useMemo(() => (state.data ? buildMesDocs(state.data) : []), [state.data]);
  const batchLabel = state.codes.slice(0, 3).join(' ') + (state.codes.length > 3 ? ` +${state.codes.length - 3}` : '');

  const run = async (key, fn) => {
    setBusy(key);
    try { await new Promise((r) => setTimeout(r, 30)); await fn(); } catch (e) { console.error('[mesdoc export]', e); alert(`Export ไม่สำเร็จ: ${e.message}`); } finally { setBusy(''); }
  };
  const allModels = groups.flatMap((g) => g.models);

  if (!traceCodes(form).length && !state.data) {
    return <div style={hint}>ใส่ Batch (Batch ตั้งต้น หรือ Batch 2X ก็ได้ หลายรหัสได้) แล้วกดค้นหา — แสดงเอกสาร QC ตรวจรับจาก MES ของ Batch นั้น</div>;
  }
  if (state.loading) return <div style={{ padding: 18, display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, color: T.text2 }}><Spinner size={16} />กำลังค้นใน MES...</div>;
  if (state.error) return <div style={{ padding: '8px 2px', color: T.bad, fontSize: 13 }}>{state.error}</div>;
  if (!state.data) return <div style={hint}>กดค้นหาเพื่อดึงเอกสาร QC จาก MES</div>;

  const { lots, batches } = state.data;
  return (
    <div>
      <div style={{ ...box, padding: '12px 14px', marginBottom: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <div style={{ fontSize: 13, color: T.text }}>
            <b>{`ล็อตตรวจรับใน MES ${lots.length} ล็อต · เอกสาร ${groups.length} ชนิด / ${allModels.length} ฉบับ`}</b>
          </div>
          {allModels.length > 0 && (
            <div style={{ display: 'flex', gap: 6 }}>
              <Btn variant="blue" disabled={!!busy} onClick={() => run('xall', () => downloadBlob(modelsToXlsx(allModels), `${safeFileName(`เอกสาร QC MES ${batchLabel}`)}.xlsx`))}>
                {busy === 'xall' ? <Spinner size={14} /> : null}Export Excel ทั้งหมด
              </Btn>
              <Btn variant="primary" disabled={!!busy} onClick={() => run('pall', () => downloadBlob(modelsToPdf(allModels), `${safeFileName(`เอกสาร QC MES ${batchLabel}`)}.pdf`))}>
                {busy === 'pall' ? <Spinner size={14} /> : null}Export PDF ทั้งหมด
              </Btn>
            </div>
          )}
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
          {batches.map((b) => (
            <Tag key={b.input} tone={b.found ? 'ok' : 'orange'} title={b.mesBatches.length > 1 ? `ค้นใน MES ด้วย ${b.mesBatches.join(', ')}` : undefined}>
              {b.input}{b.mesBatches.length > 1 ? ` → ${b.mesBatches.filter((x) => x !== b.input).join(', ')}` : ''}{b.found ? '' : ` · ${'ไม่พบใน MES'}`}
            </Tag>
          ))}
        </div>
        {lots.length > 0 && (
          <div style={{ fontSize: 12, color: T.text2, marginTop: 8, lineHeight: 1.7 }}>
            {lots.map((l) => (
              <div key={l.InspectionLotID}>
                <b>{l.InspectionLot}</b> · {l.Batch} · {l.MaterialNumber} {matName(l)} · {PLAN_GROUPS[planGroupOf(l.PlanCode)]?.label || l.PlanName || 'ยังไม่มีแผนตรวจ'}
                {' · '}{l.UsageDecision || 'ยังไม่ตัดสิน (UD)'}
              </div>
            ))}
          </div>
        )}
        {state.capped && <div style={{ color: T.orange, fontSize: 12, marginTop: 6 }}>ล็อตถึงเพดาน 200 ล็อต แสดงเฉพาะล็อตล่าสุด — ใส่ Batch ให้น้อยลง</div>}
      </div>

      {lots.length === 0 && <div style={hint}>ไม่พบล็อตตรวจรับของ Batch นี้ใน MES (ส่วนผสม / Batch ที่ไม่ได้รับเข้าผ่าน MES จะไม่มีเอกสาร QC)</div>}
      {groups.map((g) => <DocCard key={g.doc.key} group={g} busy={busy} run={run} batchLabel={batchLabel} />)}

      <div style={{ fontSize: 11.5, color: T.text2, marginTop: 6 }}>
        {`รูปแบบเอกสารสร้างจากโครงสร้างข้อมูลและตัวกรองของ Template ใน MES (${MES_DOCS.length} Template ที่ยังใช้งาน) — ยังไม่ใช่ไฟล์ .xlsx ต้นฉบับบน BITemplates`}
      </div>
    </div>
  );
});

MesDocView.displayName = 'MesDocView';
export default MesDocView;
