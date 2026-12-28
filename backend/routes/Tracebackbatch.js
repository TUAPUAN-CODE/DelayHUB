// ─────────────────────────────────────────────────────────────────────────────
// tracebackBatch.js
//   โมดูลถอดรหัส Batch ด้วยตาราง trac_back_*  + endpoint สอบกลับจาก batch
//
//   GET /api/traceback/batch/:batch_code            → ถอดรหัส batch ตัวเดียว
//   GET /api/traceback/batch/:batch_code/trace      → สอบกลับย้อนทาง (batch → สินค้า)
//   GET /api/traceback/batch/coverage               → ภาพรวมว่าถอดได้กี่ %
//
//   ส่งออก decodeBatches() ให้ /detail เรียกใช้แบบ batch เดียวจบ
//   ไม่ใช้ stored procedure เพราะถ้าเรียกทีละ batch จะกลายเป็น N+1 query
//   (168 ล็อต = 336 round trip) จึงเขียนเป็น set-based query ยิงครั้งเดียว
// ─────────────────────────────────────────────────────────────────────────────
const express = require('express');
const sql = require('mssql');
const router = express.Router();
console.log('✅ Tracebackbatch.js loaded');

const { connectToDatabase, connectToDatabaseWC } = require('../database/db');

const S = v => (v == null ? '' : String(v).trim());
const MAX_PARAMS = 900;   // กันชน SQL Server limit 2100 parameters

// ═══════════════════════════════════════════════════════════════════════════
// เลือกโครงสร้างที่เข้ากับ batch มากที่สุด (ทำทีเดียวหลาย batch)
//
// การจัดอันดับ
//   1. กติกาจาก mat มาก่อน (mat_prefix แม่นกว่า material_type_code)
//   2. หลักที่แปลไม่ออกน้อยกว่า ดีกว่า
//   3. จำนวนหลักที่แปลได้มากกว่า ดีกว่า
// ═══════════════════════════════════════════════════════════════════════════
async function pickStructures(pool, items, asOf) {
    if (!items.length) return new Map();

    const req = pool.request();
    req.input('as_of', sql.Date, asOf || new Date());

    const values = items.map((it, i) => {
        req.input(`b${i}`, sql.VarChar(20), it.batch_code);
        req.input(`m${i}`, sql.VarChar(50), it.mat || null);
        return `(@b${i}, @m${i})`;
    }).join(',');

    const r = await req.query(`
WITH inp AS (
    SELECT batch_code, mat,
           mat_trim = LTRIM(RTRIM(mat)),
           mtype    = LEFT(mat, 2),
           mprefix  = LEFT(mat, 6)
    FROM (VALUES ${values}) v (batch_code, mat)
),
cur AS (
    SELECT s.structure_id, s.structure_code, s.name_th, s.total_digits,
           v.version_id, v.revision_no, v.effective_date,
           rn = ROW_NUMBER() OVER (PARTITION BY s.structure_id
                ORDER BY CASE WHEN v.effective_date <= @as_of THEN 0 ELSE 1 END,
                         v.effective_date DESC, v.revision_no DESC)
    FROM trac_back_batch_structure s
    JOIN trac_back_batch_structure_version v ON v.structure_id = s.structure_id
    WHERE s.is_active = 1
),
seg AS (
    SELECT i.batch_code, i.mat, i.mat_trim, i.mtype, i.mprefix,
           c.structure_id, c.structure_code, c.name_th, c.version_id, c.revision_no,
           g.digit_from, g.digit_to, g.set_id, g.is_confirmed,
           digits  = g.digit_to - g.digit_from + 1,
           raw_val = SUBSTRING(i.batch_code, g.digit_from, g.digit_to - g.digit_from + 1)
    FROM inp i
    JOIN cur c ON c.rn = 1 AND LEN(i.batch_code) = c.total_digits
    JOIN trac_back_batch_segment g ON g.version_id = c.version_id
),
hit AS (
    SELECT seg.*,
           is_hit = CASE WHEN seg.set_id IS NULL THEN NULL
                         WHEN cv.code_value_id IS NOT NULL THEN 1 ELSE 0 END
    FROM seg
    LEFT JOIN trac_back_code_value cv ON cv.set_id = seg.set_id AND cv.code = seg.raw_val
),
scored AS (
    SELECT batch_code, mat, mat_trim, mtype, mprefix,
           structure_id, structure_code, name_th, version_id, revision_no,
           checkable_digits = SUM(CASE WHEN is_hit IS NOT NULL THEN digits ELSE 0 END),
           matched_digits   = SUM(CASE WHEN is_hit = 1 THEN digits ELSE 0 END),
           mismatch_count   = SUM(CASE WHEN is_hit = 0 THEN 1 ELSE 0 END),
           unconfirmed      = SUM(CASE WHEN is_confirmed = 0 THEN 1 ELSE 0 END)
    FROM hit
    GROUP BY batch_code, mat, mat_trim, mtype, mprefix,
             structure_id, structure_code, name_th, version_id, revision_no
),
ruled AS (
    SELECT sc.*,
           -- ชั้น 0: ผูกด้วย mat เต็มจากตารางแยกประเภทวัตถุดิบ (แม่นที่สุด)
           mat_map_hit        = CASE WHEN ms.mat IS NOT NULL THEN 1 ELSE 0 END,
           mat_map_confidence = ms.confidence,
           mat_map_class      = ms.material_class,
           mat_map_source     = ms.source,
           -- ชั้น 1: กติกาเดิม ใช้ต่อสำหรับ mat ที่ยังไม่อยู่ในตารางใหม่
           rp.priority   AS rule_priority,
           rp.confidence AS rule_confidence,
           rp.match_kind
    FROM scored sc
    LEFT JOIN trac_back_mat_structure ms
           ON ms.mat = sc.mat_trim AND ms.structure_id = sc.structure_id
    OUTER APPLY (
        SELECT TOP 1 ru.priority, ru.confidence,
               match_kind = CASE WHEN ru.mat_prefix IS NOT NULL THEN 'mat_prefix' ELSE 'material_type' END
        FROM trac_back_structure_rule ru
        WHERE sc.mat IS NOT NULL
          AND ru.structure_id = sc.structure_id
          AND ( (ru.mat_prefix IS NOT NULL AND sc.mprefix LIKE ru.mat_prefix + '%')
             OR (ru.mat_prefix IS NULL AND ru.material_type_code = sc.mtype) )
        ORDER BY CASE WHEN ru.mat_prefix IS NOT NULL THEN 0 ELSE 1 END, ru.priority
    ) rp
),
best AS (
    SELECT *, rn = ROW_NUMBER() OVER (PARTITION BY batch_code
        ORDER BY
            mat_map_hit DESC,
            CASE mat_map_confidence WHEN 'confirmed' THEN 0
                                    WHEN 'probable'  THEN 1
                                    ELSE 2 END,
            CASE WHEN rule_priority IS NOT NULL THEN 0 ELSE 1 END,
            rule_priority,
            mismatch_count ASC,
            matched_digits DESC,
            checkable_digits DESC)
    FROM ruled
)
SELECT batch_code, mat, structure_code, name_th, version_id, revision_no,
       checkable_digits, matched_digits, mismatch_count, unconfirmed,
       mat_map_hit, mat_map_confidence, mat_map_class, mat_map_source,
       rule_priority, rule_confidence, match_kind,
       score_percent = CAST(100.0 * matched_digits / NULLIF(checkable_digits, 0) AS DECIMAL(5,2))
FROM best WHERE rn = 1;
    `);

    const out = new Map();
    for (const row of r.recordset) out.set(row.batch_code, row);
    return out;
}

// ═══════════════════════════════════════════════════════════════════════════
// ถอดรหัสรายหลัก ตามโครงสร้างที่เลือกไว้แล้ว
// ═══════════════════════════════════════════════════════════════════════════
async function decodeSegments(pool, pairs) {
    if (!pairs.length) return new Map();

    const req = pool.request();
    const values = pairs.map((p, i) => {
        req.input(`b${i}`, sql.VarChar(20), p.batch_code);
        req.input(`v${i}`, sql.Int, p.version_id);
        return `(@b${i}, @v${i})`;
    }).join(',');

    const r = await req.query(`
WITH inp AS (
    SELECT batch_code, version_id FROM (VALUES ${values}) v (batch_code, version_id)
),
d AS (
    SELECT i.batch_code, g.segment_id, g.digit_from, g.digit_to,
           g.group_name_th, g.meaning_th, g.value_type, g.set_id,
           g.date_group, g.date_part, g.is_confirmed, g.note,
           raw_val = SUBSTRING(i.batch_code, g.digit_from, g.digit_to - g.digit_from + 1)
    FROM inp i
    JOIN trac_back_batch_segment g ON g.version_id = i.version_id
)
SELECT
    d.batch_code, d.digit_from, d.digit_to, d.group_name_th, d.meaning_th,
    d.raw_val AS raw_value,
    resolved = CASE WHEN d.value_type IN ('NUMBER','SEQUENCE','FREE') THEN d.raw_val
                    ELSE cv.description_th END,
    numeric_value = CASE WHEN d.value_type = 'NUMBER' THEN TRY_CONVERT(INT, d.raw_val)
                         ELSE cv.numeric_value END,
    d.value_type, d.date_group, d.date_part, d.is_confirmed, d.note,
    status = CASE
        WHEN d.value_type IN ('NUMBER','SEQUENCE','FREE') THEN N'ไม่ต้องแปล'
        WHEN cv.code_value_id IS NOT NULL                 THEN N'แปลได้'
        WHEN d.set_id IS NULL                             THEN N'ยังไม่มีตารางรหัส'
        ELSE N'ไม่พบรหัสนี้ในตาราง' END
FROM d
LEFT JOIN trac_back_code_value cv ON cv.set_id = d.set_id AND cv.code = d.raw_val
ORDER BY d.batch_code, d.digit_from;
    `);

    const out = new Map();
    for (const row of r.recordset) {
        if (!out.has(row.batch_code)) out.set(row.batch_code, []);
        out.get(row.batch_code).push(row);
    }
    return out;
}

/** ประกอบวันที่จาก segment ที่มี date_group / date_part */
function assembleDates(segments) {
    const groups = {};
    for (const s of segments) {
        if (!s.date_group || !s.date_part) continue;
        (groups[s.date_group] ||= {})[s.date_part] = s.numeric_value;
    }
    const out = {};
    for (const [grp, parts] of Object.entries(groups)) {
        const { YEAR: y, MONTH: m, DAY: d } = parts;
        let iso = null;
        if (y != null && m != null && d != null) {
            const year = y < 100 ? 2000 + y : y;   // ปี 2 หลัก เช่น 26 = 2026
            const dt = new Date(Date.UTC(year, m - 1, d));
            if (!isNaN(dt) && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d) {
                iso = dt.toISOString().slice(0, 10);
            }
        }
        out[grp] = { year: y ?? null, month: m ?? null, day: d ?? null, date: iso };
    }
    return out;
}

// ═══════════════════════════════════════════════════════════════════════════
// ★ ฟังก์ชันหลัก — ถอดหลาย batch ทีเดียว ให้ /detail เรียกใช้
//   items: [{ batch_code, mat }]
//   คืน Map: batch_code → { structure, score, segments, dates, warnings }
// ═══════════════════════════════════════════════════════════════════════════
async function decodeBatches(pool, items, asOf) {
    // ตัดค่าที่ไม่ใช่ batch จริงออกก่อน
    const clean = [];
    const seen = new Set();
    for (const it of items) {
        const b = S(it.batch_code).toUpperCase();
        if (!b || b.length !== 10) continue;
        if (/[^A-Z0-9]/.test(b)) continue;                    // มีอักขระแปลก
        if (b === b[0].repeat(10)) continue;                  // 1111111111
        if (b.startsWith('TEST')) continue;
        if (b.includes('000000')) continue;                   // รหัส loaf
        if (it.mat && b.startsWith(S(it.mat))) continue;      // เอา mat มาใส่ช่อง batch
        const key = `${b}|${S(it.mat)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        clean.push({ batch_code: b, mat: S(it.mat) || null });
    }
    if (!clean.length) return new Map();

    const result = new Map();

    // แบ่งก้อนกัน parameter เกิน
    for (let i = 0; i < clean.length; i += MAX_PARAMS / 2) {
        const chunk = clean.slice(i, i + MAX_PARAMS / 2);
        const picked = await pickStructures(pool, chunk, asOf);

        const pairs = [...picked.values()].map(p => ({
            batch_code: p.batch_code, version_id: p.version_id,
        }));
        const segMap = await decodeSegments(pool, pairs);

        for (const [batch, info] of picked.entries()) {
            const segments = segMap.get(batch) || [];
            const dates = assembleDates(segments);

            const warnings = [];
            if (info.mat_map_hit) {
                if (info.mat_map_confidence === 'needs_confirmation') {
                    warnings.push('ผูกโครงสร้างจากตารางแยกประเภทวัตถุดิบ แต่ยังต้องให้ QA ยืนยัน');
                }
            } else if (info.rule_priority) {
                warnings.push('mat นี้ยังไม่อยู่ในตารางแยกประเภทวัตถุดิบ — เลือกจากกติกาเดิม');
            } else if (info.mat) {
                warnings.push('mat นี้ยังไม่อยู่ในตารางแยกประเภทวัตถุดิบ — เลือกจากคะแนนการถอดรหัสอย่างเดียว');
            }
            if (info.mismatch_count > 0)
                warnings.push(`มี ${info.mismatch_count} หลักที่หารหัสไม่เจอ — โครงสร้างอาจไม่ถูก`);
            if (info.checkable_digits < 4)
                warnings.push(`มีหลักให้ตรวจแค่ ${info.checkable_digits} หลัก หลักฐานอ่อน`);
            if (info.unconfirmed > 0)
                warnings.push(`${info.unconfirmed} หลักยังไม่ได้ยืนยันกับเอกสาร SOP`);

            result.set(batch, {
                batch_code: batch,
                structure_code: info.structure_code,
                structure_name: info.name_th,
                revision_no: info.revision_no,
                matched_digits: info.matched_digits,
                checkable_digits: info.checkable_digits,
                mismatch_count: info.mismatch_count,
                score_percent: info.score_percent,
                rule_confidence: info.mat_map_confidence || info.rule_confidence,
                match_kind: info.match_kind,
                decided_by: info.mat_map_hit ? 'mat_class_table'
                          : info.rule_priority ? 'legacy_rule' : 'score_only',
                material_class: info.mat_map_class || null,
                map_confidence: info.mat_map_confidence || null,
                receive_date: dates.RECEIVE?.date ?? null,
                produce_date: dates.PRODUCE?.date ?? null,
                process_2x_date: dates.PROCESS_2X?.date ?? null,
                dates,
                segments: segments.map(s => ({
                    digit_from: s.digit_from,
                    digit_to: s.digit_to,
                    group: s.group_name_th,
                    meaning: s.meaning_th,
                    raw: s.raw_value,
                    resolved: s.resolved,
                    status: s.status,
                    is_confirmed: !!s.is_confirmed,
                })),
                warnings,
            });
        }
    }
    return result;
}

// ═══════════════════════════════════════════════════════════════════════════
// GET /batch/coverage — ภาพรวมว่าถอดได้กี่ %  (ใช้ทำ dashboard คุณภาพข้อมูล)
// ═══════════════════════════════════════════════════════════════════════════
let COVERAGE_CACHE = null;
let COVERAGE_AT = 0;
const COVERAGE_TTL = 10 * 60 * 1000;   // cache 10 นาที

router.get('/batch/coverage', async (req, res) => {
    try {
        const force = S(req.query.refresh) === '1';
        if (!force && COVERAGE_CACHE && Date.now() - COVERAGE_AT < COVERAGE_TTL) {
            return res.json({ success: true, cached: true, data: COVERAGE_CACHE });
        }

        const pool = await connectToDatabase();
        if (!pool) return res.status(503).json({ success: false, error: 'เชื่อมต่อฐานข้อมูลไม่ได้' });

        const request = pool.request();
        request.timeout = 120000;   // query นี้หนัก ให้เวลามากกว่าปกติ

        const r = await request.query(`
-- นับจากตาราง Batch อย่างเดียว ไม่ join กลับไปหาล็อต/สินค้า
-- เพราะ join จะทำให้แถวบานเป็นหลายแสนก่อนจะ GROUP BY
WITH b AS (
    SELECT batch_code = batch_before, uses = COUNT(*)
    FROM Batch
    WHERE batch_before IS NOT NULL
      AND LEN(batch_before) = 10
      AND batch_before NOT LIKE '%[^A-Z0-9]%'
      AND batch_before NOT LIKE 'TEST%'
      AND batch_before NOT LIKE '%000000%'
    GROUP BY batch_before
),
cur AS (
    SELECT s.structure_id, s.structure_code, s.total_digits, v.version_id,
           rn = ROW_NUMBER() OVER (PARTITION BY s.structure_id
                ORDER BY v.effective_date DESC, v.revision_no DESC)
    FROM trac_back_batch_structure s
    JOIN trac_back_batch_structure_version v ON v.structure_id = s.structure_id
    WHERE s.is_active = 1
),
sc AS (
    SELECT b.batch_code, b.uses, c.structure_code,
           checkable = SUM(CASE WHEN g.set_id IS NOT NULL THEN g.digit_to - g.digit_from + 1 ELSE 0 END),
           matched   = SUM(CASE WHEN cv.code_value_id IS NOT NULL THEN g.digit_to - g.digit_from + 1 ELSE 0 END),
           mismatch  = SUM(CASE WHEN g.set_id IS NOT NULL AND cv.code_value_id IS NULL THEN 1 ELSE 0 END)
    FROM b
    JOIN cur c ON c.rn = 1 AND LEN(b.batch_code) = c.total_digits
    JOIN trac_back_batch_segment g ON g.version_id = c.version_id
    LEFT JOIN trac_back_code_value cv
           ON cv.set_id = g.set_id
          AND cv.code = SUBSTRING(b.batch_code, g.digit_from, g.digit_to - g.digit_from + 1)
    GROUP BY b.batch_code, b.uses, c.structure_code
),
best AS (
    SELECT *, rn = ROW_NUMBER() OVER (PARTITION BY batch_code
             ORDER BY mismatch ASC, matched DESC, checkable DESC)
    FROM sc
),
final AS (
    SELECT batch_code, uses, structure_code, checkable, matched, mismatch,
           level_th = CASE
               WHEN mismatch = 0 AND checkable >= 6 THEN N'1. ถอดได้มั่นใจ'
               WHEN mismatch = 0 AND checkable >= 3 THEN N'2. ถอดได้ หลักฐานปานกลาง'
               WHEN mismatch = 0                    THEN N'3. ถอดได้ หลักฐานอ่อน'
               WHEN mismatch = 1                    THEN N'4. เกือบตรง ผิด 1 หลัก'
               ELSE                                      N'5. ไม่มีโครงสร้างไหนตรง' END
    FROM best WHERE rn = 1
)
SELECT level_th,
       batches = COUNT(*),
       uses    = SUM(uses),
       pct     = CAST(100.0 * COUNT(*) / SUM(COUNT(*)) OVER () AS DECIMAL(5,2))
FROM final
GROUP BY level_th
ORDER BY level_th;

-- ชุดที่ 2: แยกตามโครงสร้าง
WITH b AS (
    SELECT batch_code = batch_before, uses = COUNT(*)
    FROM Batch
    WHERE batch_before IS NOT NULL
      AND LEN(batch_before) = 10
      AND batch_before NOT LIKE '%[^A-Z0-9]%'
      AND batch_before NOT LIKE 'TEST%'
      AND batch_before NOT LIKE '%000000%'
    GROUP BY batch_before
),
cur AS (
    SELECT s.structure_id, s.structure_code, s.name_th, s.total_digits, v.version_id,
           rn = ROW_NUMBER() OVER (PARTITION BY s.structure_id
                ORDER BY v.effective_date DESC, v.revision_no DESC)
    FROM trac_back_batch_structure s
    JOIN trac_back_batch_structure_version v ON v.structure_id = s.structure_id
    WHERE s.is_active = 1
),
sc AS (
    SELECT b.batch_code, b.uses, c.structure_code, c.name_th,
           checkable = SUM(CASE WHEN g.set_id IS NOT NULL THEN g.digit_to - g.digit_from + 1 ELSE 0 END),
           matched   = SUM(CASE WHEN cv.code_value_id IS NOT NULL THEN g.digit_to - g.digit_from + 1 ELSE 0 END),
           mismatch  = SUM(CASE WHEN g.set_id IS NOT NULL AND cv.code_value_id IS NULL THEN 1 ELSE 0 END)
    FROM b
    JOIN cur c ON c.rn = 1 AND LEN(b.batch_code) = c.total_digits
    JOIN trac_back_batch_segment g ON g.version_id = c.version_id
    LEFT JOIN trac_back_code_value cv
           ON cv.set_id = g.set_id
          AND cv.code = SUBSTRING(b.batch_code, g.digit_from, g.digit_to - g.digit_from + 1)
    GROUP BY b.batch_code, b.uses, c.structure_code, c.name_th
),
best AS (
    SELECT *, rn = ROW_NUMBER() OVER (PARTITION BY batch_code
             ORDER BY mismatch ASC, matched DESC, checkable DESC)
    FROM sc
)
SELECT structure_code, name_th,
       batches  = COUNT(*),
       uses     = SUM(uses),
       clean    = SUM(CASE WHEN mismatch = 0 THEN 1 ELSE 0 END),
       avg_matched = CAST(AVG(CAST(matched AS FLOAT)) AS DECIMAL(5,2))
FROM best WHERE rn = 1
GROUP BY structure_code, name_th
ORDER BY uses DESC;
        `);

        const data = {
            by_level: r.recordsets[0] || [],
            by_structure: r.recordsets[1] || [],
            generated_at: new Date().toISOString(),
        };

        COVERAGE_CACHE = data;
        COVERAGE_AT = Date.now();

        res.json({ success: true, cached: false, data });
    } catch (err) {
        console.error('❌ [traceback/batch/coverage]', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

// ═══════════════════════════════════════════════════════════════════════════
// GET /batch/:batch_code — ถอดรหัส batch ตัวเดียว
//   query: ?mat=4100415  ส่ง mat มาด้วยจะเลือกโครงสร้างแม่นขึ้นมาก
//          ?as_of=2026-01-01  ใช้รุ่นเอกสารที่บังคับใช้ ณ วันนั้น
//          ?structure=FRUIT_VEG  บังคับใช้โครงสร้างที่ระบุ
// ═══════════════════════════════════════════════════════════════════════════
router.get('/batch/:batch_code', async (req, res) => {
    try {
        const batchCode = S(req.params.batch_code).toUpperCase();
        if (batchCode.length !== 10)
            return res.status(400).json({ success: false, error: 'รหัส batch ต้องยาว 10 หลัก' });

        const pool = await connectToDatabase();
        if (!pool) return res.status(503).json({ success: false, error: 'เชื่อมต่อฐานข้อมูลไม่ได้' });

        const mat = S(req.query.mat) || null;
        const asOf = S(req.query.as_of) ? new Date(S(req.query.as_of)) : new Date();
        const forced = S(req.query.structure);

        // บังคับโครงสร้าง — ใช้ proc เดิม เพราะเป็นการเรียกครั้งเดียว
        if (forced) {
            const r = await pool.request()
                .input('batch_code', sql.VarChar(20), batchCode)
                .input('structure_code', sql.VarChar(30), forced)
                .input('as_of_date', sql.Date, asOf)
                .execute('usp_trac_back_decode_batch');
            return res.json({
                success: true,
                data: {
                    batch_code: batchCode,
                    structure_code: forced,
                    segments: r.recordsets[0] || [],
                    dates: r.recordsets[1] || [],
                    score: (r.recordsets[2] || [])[0] || null,
                },
            });
        }

        const decoded = await decodeBatches(pool, [{ batch_code: batchCode, mat }], asOf);
        const hit = decoded.get(batchCode);

        if (!hit) {
            // บอกให้ชัดว่าทำไมถอดไม่ได้
            const candidates = await pool.request()
                .input('batch_code', sql.VarChar(20), batchCode)
                .input('mat', sql.VarChar(50), mat)
                .execute('usp_trac_back_detect_structure');
            return res.json({
                success: true,
                data: {
                    batch_code: batchCode,
                    structure_code: null,
                    reason: 'ไม่มีโครงสร้างไหนเข้ากับรหัสนี้ หรือรหัสไม่ผ่านการตรวจรูปแบบ',
                    candidates: candidates.recordset || [],
                },
            });
        }

        res.json({ success: true, data: hit });
    } catch (err) {
        console.error('❌ [traceback/batch]', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

// ═══════════════════════════════════════════════════════════════════════════
// GET /batch/:batch_code/trace — สอบกลับย้อนทาง
//   ใส่เลข batch วัตถุดิบ → ได้ว่าถูกใช้ในล็อตไหน ออกไปเป็นสินค้าอะไรบ้าง
//   ใช้ตอนต้องเรียกคืนสินค้า
// ═══════════════════════════════════════════════════════════════════════════
router.get('/batch/:batch_code/trace', async (req, res) => {
    try {
        const batchCode = S(req.params.batch_code).toUpperCase();
        if (!batchCode) return res.status(400).json({ success: false, error: 'ต้องระบุ batch' });

        const pool = await connectToDatabase();
        if (!pool) return res.status(503).json({ success: false, error: 'เชื่อมต่อฐานข้อมูลไม่ได้' });

        // ล็อตที่ใช้ batch นี้
        const lots = (await pool.request()
            .input('batch', sql.VarChar(50), batchCode)
            .query(`
                SELECT
                    b.batch_id, b.mapping_id, b.batch_before, b.batch_after,
                    pr.mat, rm.mat_name,
                    p.prod_id, p.doc_no, p.code,
                    rmm.weight_RM, rmm.rmfp_id,
                    htr.rmm_line_name,
                    CONVERT(VARCHAR, htr.rmit_date, 120)    AS rmit_date,
                    CONVERT(VARCHAR, htr.sc_pack_date, 120) AS sc_pack_date,
                    DATEDIFF(MINUTE, htr.rmit_date, htr.sc_pack_date) AS delay_minutes
                FROM Batch b
                JOIN TrolleyRMMapping rmm ON rmm.mapping_id = b.mapping_id
                JOIN ProdRawMat pr        ON rmm.tro_production_id = pr.prod_rm_id
                JOIN RawMat     rm        ON pr.mat = rm.mat
                JOIN Production p         ON pr.prod_id = p.prod_id
                OUTER APPLY (SELECT TOP 1 * FROM History h
                             WHERE h.mapping_id = rmm.mapping_id ORDER BY h.hist_id DESC) htr
                WHERE b.batch_before = @batch OR b.batch_after = @batch
                ORDER BY htr.sc_pack_date DESC
            `)).recordset;

        if (!lots.length)
            return res.status(404).json({ success: false, error: 'ไม่พบล็อตที่ใช้ batch นี้' });

        // สรุปเป็นรายสินค้า สำหรับใช้เรียกคืน
        const byProduct = new Map();
        for (const l of lots) {
            const key = `${l.doc_no}|${l.code}`;
            let g = byProduct.get(key);
            if (!g) {
                g = {
                    doc_no: l.doc_no, code: l.code, prod_id: l.prod_id,
                    lots: 0, total_weight: 0, mapping_ids: [],
                    lines: new Set(),
                    pack_first: null, pack_last: null,
                };
                byProduct.set(key, g);
            }
            g.lots++;
            g.total_weight += Number(l.weight_RM) || 0;
            g.mapping_ids.push(l.mapping_id);
            if (l.rmm_line_name) g.lines.add(l.rmm_line_name);
            if (l.sc_pack_date && (!g.pack_first || l.sc_pack_date < g.pack_first)) g.pack_first = l.sc_pack_date;
            if (l.sc_pack_date && (!g.pack_last  || l.sc_pack_date > g.pack_last))  g.pack_last  = l.sc_pack_date;
        }

        const products = [...byProduct.values()].map(g => ({
            ...g,
            lines: [...g.lines],
            total_weight: Number(g.total_weight.toFixed(3)),
        }));

        // ถอดรหัส batch ด้วย mat ตัวแรกที่เจอ
        const decoded = await decodeBatches(pool, [{ batch_code: batchCode, mat: lots[0].mat }]);

        res.json({
            success: true,
            data: {
                batch_code: batchCode,
                decoded: decoded.get(batchCode) || null,
                summary: {
                    lot_count: lots.length,
                    product_count: products.length,
                    total_weight: Number(lots.reduce((a, l) => a + (Number(l.weight_RM) || 0), 0).toFixed(3)),
                    mats: [...new Set(lots.map(l => l.mat))],
                    mat_names: [...new Set(lots.map(l => l.mat_name))],
                    pack_date_first: products.reduce((a, p) => (!a || (p.pack_first && p.pack_first < a) ? p.pack_first : a), null),
                    pack_date_last: products.reduce((a, p) => (!a || (p.pack_last && p.pack_last > a) ? p.pack_last : a), null),
                },
                products,
                lots,
            },
        });
    } catch (err) {
        console.error('❌ [traceback/batch/trace]', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

// ═════════════════════════════════════════════════
// Batch ตั้งต้น ↔ Batch 2X (หน้า Traceback: ค้นหาครั้งเดียว หลายเงื่อนไข ได้ทั้งตารางคู่ Batch และสรุป Code ใช้ปลา)
//   Batch(mapping_id, batch_before = Batch ตั้งต้น, batch_after = Batch 2X) ผูกกับรายการ (mapping) → แผนผลิต/Code/ไลน์/วันที่บรรจุ
//   GET /batch-link?batch=&mat=&mat_name=&code=&doc_no=&line=&pack_status=&from=&to=&limit=
//     ทุกเงื่อนไขไม่บังคับ ใส่กี่อย่างก็ได้ (ต้องมีอย่างน้อย 1 เงื่อนไข: วันที่ก็นับ) · batch = Batch ตั้งต้น หรือ 2X (หลายตัวคั่นด้วย , หรือเว้นวรรค)
//     pack_status = packed (ค่าเริ่มต้น: บรรจุเสร็จแล้ว) | unpacked | all · ช่วงวันที่ = วันที่บรรจุ (History.sc_pack_date)
//   อ่านอย่างเดียว (NOLOCK) และจำกัดจำนวนแถว
// ═════════════════════════════════════════════════
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

router.get('/batch-link', async (req, res) => {
    try {
        const batches = [...new Set(S(req.query.batch).split(/[\s,;]+/).map((x) => x.trim().toUpperCase()).filter(Boolean))].slice(0, 50);
        const mat = S(req.query.mat);
        const matName = S(req.query.mat_name);
        const code = S(req.query.code);
        const docNo = S(req.query.doc_no);
        const line = S(req.query.line);
        const from = DATE_RE.test(S(req.query.from)) ? S(req.query.from) : '';
        const to = DATE_RE.test(S(req.query.to)) ? S(req.query.to) : from;
        const packStatus = ['packed', 'unpacked', 'all'].includes(S(req.query.pack_status)) ? S(req.query.pack_status) : 'packed';
        if (!batches.length && !mat && !matName && !code && !docNo && !line && !from) {
            return res.status(400).json({ success: false, error: 'กรุณาใส่เงื่อนไขอย่างน้อย 1 อย่าง (Batch / Mat / Code / เอกสาร / ไลน์ / วันที่)' });
        }
        const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 3000, 1), 5000);
        const pool = await connectToDatabase();
        if (!pool) return res.status(503).json({ success: false, error: 'เชื่อมต่อฐานข้อมูลไม่ได้' });

        const request = pool.request()
            .input('mat', sql.NVarChar(50), mat)
            .input('mat_name', sql.NVarChar(200), matName)
            .input('code', sql.NVarChar(50), code)
            .input('doc_no', sql.NVarChar(50), docNo)
            .input('line', sql.NVarChar(50), line)
            .input('has_range', sql.Bit, from ? 1 : 0)
            .input('from', sql.DateTime, from ? new Date(from) : new Date(0))
            .input('to', sql.DateTime, to ? new Date(to) : new Date(0))
            .input('limit', sql.Int, limit);
        batches.forEach((b, i) => request.input(`b${i}`, sql.NVarChar(50), b));
        const batchCond = batches.length
            ? `AND (bt.batch_before IN (${batches.map((_, i) => `@b${i}`).join(',')}) OR bt.batch_after IN (${batches.map((_, i) => `@b${i}`).join(',')}))`
            : '';
        const packCond = packStatus === 'packed' ? 'AND h.sc_pack_date IS NOT NULL' : packStatus === 'unpacked' ? 'AND h.sc_pack_date IS NULL' : '';
        // a day range only makes sense for packed rows: an unpacked row has no pack date, so with "all" it is kept whatever the range
        const dateCond = `AND (@has_range = 0 OR h.sc_pack_date IS NULL OR (h.sc_pack_date >= @from AND h.sc_pack_date < DATEADD(DAY, 1, @to)))`;
        const r = await request.query(`
  SELECT TOP (@limit)
      bt.batch_before, bt.batch_after, rmm.mapping_id, rmm.tro_id, rmm.weight_RM,
      rm.mat, rm.mat_name, rmg.rm_type_id, p.doc_no, p.code AS product_code, rmm.rmm_line_name AS line,
      CONVERT(VARCHAR(16), h.sc_pack_date, 120) AS pack_date
  FROM Batch bt WITH (NOLOCK)
  JOIN TrolleyRMMapping rmm WITH (NOLOCK) ON rmm.mapping_id = bt.mapping_id
  LEFT JOIN RMForProd rmf WITH (NOLOCK) ON rmf.rmfp_id = rmm.rmfp_id
  LEFT JOIN ProdRawMat pr WITH (NOLOCK) ON rmm.tro_production_id = pr.prod_rm_id
  LEFT JOIN RawMat rm WITH (NOLOCK) ON pr.mat = rm.mat
  LEFT JOIN Production p WITH (NOLOCK) ON pr.prod_id = p.prod_id
  LEFT JOIN RawMatGroup rmg WITH (NOLOCK) ON rmf.rm_group_id = rmg.rm_group_id
  OUTER APPLY (
      SELECT TOP 1 hh.sc_pack_date
      FROM History hh WITH (NOLOCK)
      WHERE hh.mapping_id = rmm.mapping_id
      ORDER BY hh.hist_id DESC
  ) h
  WHERE (@mat = '' OR rm.mat = @mat)
    AND (@mat_name = '' OR rm.mat_name = @mat_name)
    AND (@code = '' OR p.code = @code)
    AND (@doc_no = '' OR p.doc_no = @doc_no)
    AND (@line = '' OR rmm.rmm_line_name = @line)
    ${batchCond}
    ${packCond}
    ${dateCond}
  ORDER BY h.sc_pack_date DESC, rmm.mapping_id DESC`);
        const rows = r.recordset;
        res.json({ success: true, data: rows, capped: rows.length >= limit });
    } catch (err) {
        console.error('❌ [traceback/batch-link]', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

// ═════════════════════════════════════════════════
// รายงาน Batch (แท็บ "รายงาน Batch" หน้า Traceback): ทุกรายการ (mapping) ที่ใช้ Batch ตามเงื่อนไข + รายงาน Delay + เอกสารใช้บรรจุภัณฑ์ที่เกี่ยวข้อง
//   GET /batch-report?batch=&mat=&mat_name=&code=&doc_no=&line=&supplier=&pack_status=&from=&to=   (เงื่อนไขเดียวกับ /batch-link + ผู้ขาย)
//   rows      : 1 แถวต่อ (mapping × คู่ Batch) + mat_2x + เวลาบรรจุเสร็จ (หน้าเว็บจัดกลุ่ม/แยกแถวตามวันที่และ Mat เอง)
//   docs      : เอกสาร Delay (F3PFPF67) ของกะที่วัตถุดิบแต่ละตัวอยู่ = วันที่ + กะ (DS 06:00-17:30 / NS ที่เหลือ ตามเวลาบรรจุเสร็จ) + ไลน์ — ทุกแถว Done ของกะนั้นทั้งเอกสาร (แถวดิบของหน้า Done: ใช้สร้างฟอร์มได้เลย)
//   packaging : เอกสารใช้บรรจุภัณฑ์ (PackagingUsageReport) เต็มฉบับ ที่มีรายการใดรายการหนึ่งช่วงใช้ [start, stop) ครอบเวลาบรรจุเสร็จของแถวใดแถวหนึ่งในเอกสาร Delay และเป็นไลน์เดียวกัน
//               (เงื่อนไขเดียวกับใบสอบกลับ /detail); links = mapping ที่ค้นเจอ → เอกสาร
//   missing   : Batch ที่ค้นหาแต่ไม่มีแถวในตาราง + เหตุผล (whyMissing)
//   อ่านอย่างเดียว (NOLOCK) จำกัด 3000 mapping
// ═════════════════════════════════════════════════
const REPORT_MAX_MAPPINGS = 20000;
const REPORT_MAX_DOCS = 1000;       // เอกสาร Delay (วัน + กะ + ไลน์) ต่อการค้นหาหนึ่งครั้ง
const REPORT_MAX_PKG_DOCS = 2000;  // เอกสารบรรจุภัณฑ์ต่อการค้นหาหนึ่งครั้ง
const PKG_WINDOW_MIN = 720; // ช่วงใช้บรรจุภัณฑ์ที่ยาวเกิน 12 ชม. ถือว่าคีย์ผิด (เท่ากับ MAX_PKG_WINDOW_MIN ของ traceback.js)
const MISSING_MAX_ROWS = 20000;    // แถวที่อ่านเพื่อหาเหตุผลของ Batch ที่ไม่ขึ้นในตาราง

/** ช่วงวันที่ของการค้นหา: ใส่แค่ "จาก" = วันนั้นวันเดียว · ใส่แค่ "ถึง" = ทุกวันจนถึงวันนั้น · ไม่ใส่เลย = ไม่กรองวันที่ */
const readRange = (fromText, toText) => {
    const from = DATE_RE.test(S(fromText)) ? S(fromText) : '';
    const to = DATE_RE.test(S(toText)) ? S(toText) : from;
    return { from, to, error: from && from > to ? 'วันที่ "จาก" ต้องไม่เกินวันที่ "ถึง"' : '' };
};

/**
 * Batch ที่ค้นหาแต่ไม่มีแถวในตาราง (ตารางไม่แสดงแถวที่น้ำหนักเป็น 0) → เหตุผล จะได้ไม่เข้าใจว่าไม่มี Batch นี้
 * คืน 1 ตัวต่อ Batch: จำนวนรายการ (mapping) ทั้งหมด + ที่ไม่ขึ้นเพราะ unpacked (ยังไม่บรรจุ) / packed (บรรจุแล้ว แต่ดูเฉพาะที่ยังไม่บรรจุ) /
 *   other_day (บรรจุนอกช่วงวันที่: first - last) / other (ไม่ตรงเงื่อนไขอื่น) / zero (น้ำหนัก 0) · total = 0 คือไม่มี Batch นี้ใน PFCM
 */
async function whyMissing(pool, codes, f) {
    const up = (v) => S(v).toUpperCase();
    const request = pool.request()
        .input('mat', sql.NVarChar(50), f.mat)
        .input('mat_name', sql.NVarChar(200), f.matName)
        .input('code', sql.NVarChar(50), f.code)
        .input('doc_no', sql.NVarChar(50), f.docNo)
        .input('line', sql.NVarChar(50), f.line)
        .input('limit', sql.Int, MISSING_MAX_ROWS);
    const inList = codes.map((c, i) => { request.input(`b${i}`, sql.NVarChar(50), c); return `@b${i}`; }).join(',');
    const found = (await request.query(`
  SELECT TOP (@limit) bt.batch_before, bt.batch_after, rmm.mapping_id, rmm.weight_RM, CONVERT(VARCHAR(10), h.sc_pack_date, 120) AS pack_day,
      CASE WHEN (@mat = '' OR rm.mat = @mat) AND (@mat_name = '' OR rm.mat_name = @mat_name) AND (@code = '' OR p.code = @code)
            AND (@doc_no = '' OR p.doc_no = @doc_no) AND (@line = '' OR rmm.rmm_line_name = @line) THEN 1 ELSE 0 END AS fits
  FROM Batch bt WITH (NOLOCK)
  JOIN TrolleyRMMapping rmm WITH (NOLOCK) ON rmm.mapping_id = bt.mapping_id
  LEFT JOIN ProdRawMat pr WITH (NOLOCK) ON rmm.tro_production_id = pr.prod_rm_id
  LEFT JOIN RawMat rm WITH (NOLOCK) ON pr.mat = rm.mat
  LEFT JOIN Production p WITH (NOLOCK) ON pr.prod_id = p.prod_id
  OUTER APPLY (
      SELECT TOP 1 hh.sc_pack_date FROM History hh WITH (NOLOCK)
      WHERE hh.mapping_id = rmm.mapping_id ORDER BY hh.hist_id DESC
  ) h
  WHERE bt.batch_before IN (${inList}) OR bt.batch_after IN (${inList})`)).recordset;

    const bySupplier = f.supplied ? new Set(f.supplied.map(up)) : null;
    const out = new Map(codes.map((c) => [c, { batch: c, total: 0, unpacked: 0, packed: 0, other_day: 0, other: 0, zero: 0, first: null, last: null }]));
    const counted = new Set();   // Batch|mapping_id — 1 รายการมีคู่ Batch ได้หลายแถว นับครั้งเดียว
    found.forEach((x) => {
        const mine = [...new Set([up(x.batch_before), up(x.batch_after)])];
        const supplierFits = !bySupplier || mine.some((b) => bySupplier.has(b));
        mine.forEach((b) => {
            const o = out.get(b);
            if (!o || counted.has(`${b}|${x.mapping_id}`)) return;
            counted.add(`${b}|${x.mapping_id}`);
            o.total += 1;
            const day = x.pack_day;
            if (!(Number(x.weight_RM) > 0)) o.zero += 1;
            else if (!x.fits || !supplierFits) o.other += 1;
            else if (!day && f.packStatus === 'packed') o.unpacked += 1;
            else if (day && f.packStatus === 'unpacked') o.packed += 1;
            else if (day && ((f.from && day < f.from) || (f.to && day > f.to))) {
                o.other_day += 1;
                if (!o.first || day < o.first) o.first = day;
                if (!o.last || day > o.last) o.last = day;
            }
        });
    });
    return [...out.values()];
}

router.get('/batch-report', async (req, res) => {
    try {
        const batches = [...new Set(S(req.query.batch).split(/[\s,;]+/).map((x) => x.trim().toUpperCase()).filter(Boolean))].slice(0, 50);
        const mat = S(req.query.mat);
        const matName = S(req.query.mat_name);
        const code = S(req.query.code);
        const docNo = S(req.query.doc_no);
        const line = S(req.query.line);
        const supplier = S(req.query.supplier).slice(0, 200);
        const { from, to, error: rangeError } = readRange(req.query.from, req.query.to);
        const packStatus = ['packed', 'unpacked', 'all'].includes(S(req.query.pack_status)) ? S(req.query.pack_status) : 'packed';
        if (rangeError) return res.status(400).json({ success: false, error: rangeError });
        if (!batches.length && !mat && !matName && !code && !docNo && !line && !from && !supplier) {
            return res.status(400).json({ success: false, error: to
                ? 'ใส่แค่วันที่ "ถึง" อย่างเดียวกว้างเกินไป กรุณาใส่วันที่ "จาก" หรือเงื่อนไขอื่นเพิ่ม'
                : 'กรุณาใส่เงื่อนไขอย่างน้อย 1 อย่าง (Batch / Mat / Code / เอกสาร / ไลน์ / วันที่ / ผู้ขาย)' });
        }
        const pool = await connectToDatabase();
        if (!pool) return res.status(503).json({ success: false, error: 'เชื่อมต่อฐานข้อมูลไม่ได้' });

        // ผู้ขาย → Batch ที่ผู้ขายรายนี้เคยส่ง (ใบรับของ MES / WISEUP) · ถาม MES ไม่ได้ = แจ้ง error ไม่คืนผลที่ไม่ได้กรอง
        let supplied = null;
        let supplierCapped = false;
        if (supplier) {
            const { fetchBatchesOfSupplier, SUPPLIER_MAX_BATCHES } = require('./Tracebackwiseup');
            try {
                const all = await fetchBatchesOfSupplier(supplier);
                supplierCapped = all.length >= SUPPLIER_MAX_BATCHES;
                supplied = all.filter((b) => b.length <= 50 && !b.includes(','));
            } catch (e) {
                console.error('❌ [traceback/batch-report] supplier:', e.message);
                return res.status(503).json({ success: false, error: 'เชื่อมต่อระบบ MES (WISEUP) ไม่ได้ จึงกรองตามผู้ขายไม่ได้ กรุณาลองใหม่ หรือล้างช่องผู้ขายแล้วค้นหา' });
            }
        }

        const rowsQuery = (withMat2x) => {
            const request = pool.request()
                .input('mat', sql.NVarChar(50), mat)
                .input('mat_name', sql.NVarChar(200), matName)
                .input('code', sql.NVarChar(50), code)
                .input('doc_no', sql.NVarChar(50), docNo)
                .input('line', sql.NVarChar(50), line)
                .input('has_range', sql.Bit, to ? 1 : 0)
                .input('from', sql.DateTime, from ? new Date(from) : new Date(0))   // ใส่แค่ "ถึง" = ตั้งแต่ข้อมูลแรก
                .input('to', sql.DateTime, to ? new Date(to) : new Date(0))
                .input('limit', sql.Int, REPORT_MAX_MAPPINGS * 2);
            batches.forEach((b, i) => request.input(`b${i}`, sql.NVarChar(50), b));
            const inList = batches.map((_, i) => `@b${i}`).join(',');
            const batchCond = batches.length ? `AND (bt.batch_before IN (${inList}) OR bt.batch_after IN (${inList}))` : '';
            const packCond = packStatus === 'packed' ? 'AND h.sc_pack_date IS NOT NULL' : packStatus === 'unpacked' ? 'AND h.sc_pack_date IS NULL' : '';
            // Batch ของผู้ขาย (สูงสุด 8,000 ตัว) ลงตารางที่มีคีย์ก่อน — เทียบทีละแถวกับ STRING_SPLIT ตรงๆ ช้ามาก · ไม่เลือกผู้ขาย = คำสั่งเดิมทุกตัวอักษร
            if (supplied) request.input('supp_batches', sql.NVarChar(sql.MAX), supplied.join(','));
            const supplierTable = supplied ? `
  SET NOCOUNT ON;
  DECLARE @sup TABLE (b NVARCHAR(50) PRIMARY KEY);
  INSERT @sup (b) SELECT DISTINCT value FROM STRING_SPLIT(@supp_batches, N',') WHERE value <> N'';` : '';
            const supplierCond = supplied ? 'AND EXISTS (SELECT 1 FROM @sup s WHERE s.b = bt.batch_before OR s.b = bt.batch_after)' : '';
            return request.query(`${supplierTable}
  SELECT TOP (@limit)
      bt.batch_before, bt.batch_after, rmm.mapping_id, rmm.tro_id, rmm.weight_RM,
      rm.mat, rm.mat_name, rmg.rm_type_id, p.doc_no, p.code AS product_code, rmm.rmm_line_name AS line,
      ${withMat2x ? '(SELECT TOP (1) m2.mat_2x FROM Mat m2 WITH (NOLOCK) WHERE m2.mapping_id = rmm.mapping_id ORDER BY m2.mat_2x DESC)' : 'CAST(NULL AS NVARCHAR(100))'} AS mat_2x,
      CONVERT(VARCHAR(16), h.sc_pack_date, 120) AS pack_date
  FROM Batch bt WITH (NOLOCK)
  JOIN TrolleyRMMapping rmm WITH (NOLOCK) ON rmm.mapping_id = bt.mapping_id
  LEFT JOIN RMForProd rmf WITH (NOLOCK) ON rmf.rmfp_id = rmm.rmfp_id
  LEFT JOIN ProdRawMat pr WITH (NOLOCK) ON rmm.tro_production_id = pr.prod_rm_id
  LEFT JOIN RawMat rm WITH (NOLOCK) ON pr.mat = rm.mat
  LEFT JOIN Production p WITH (NOLOCK) ON pr.prod_id = p.prod_id
  LEFT JOIN RawMatGroup rmg WITH (NOLOCK) ON rmf.rm_group_id = rmg.rm_group_id
  OUTER APPLY (
      SELECT TOP 1 hh.sc_pack_date FROM History hh WITH (NOLOCK)
      WHERE hh.mapping_id = rmm.mapping_id ORDER BY hh.hist_id DESC
  ) h
  WHERE (@mat = '' OR rm.mat = @mat)
    AND (@mat_name = '' OR rm.mat_name = @mat_name)
    AND (@code = '' OR p.code = @code)
    AND (@doc_no = '' OR p.doc_no = @doc_no)
    AND (@line = '' OR rmm.rmm_line_name = @line)
    ${batchCond}
    ${supplierCond}
    ${packCond}
    AND (@has_range = 0 OR h.sc_pack_date IS NULL OR (h.sc_pack_date >= @from AND h.sc_pack_date < DATEADD(DAY, 1, @to)))
  ORDER BY h.sc_pack_date DESC, rmm.mapping_id DESC${supplied ? '\n  OPTION (RECOMPILE)' : ''}`);
        };
        let r;
        try {
            r = await rowsQuery(true);
        } catch (e) {
            // a database without the Mat table: the report still works, Mat 2X stays empty
            console.warn('⚠️ [traceback/batch-report] Mat 2x ข้าม:', e.message);
            r = await rowsQuery(false);
        }
        const rows = r.recordset;
        const matchedIds = [...new Set(rows.map((x) => x.mapping_id))].slice(0, REPORT_MAX_MAPPINGS);
        const out = { rows, docs: [], packaging: { reports: [], links: [] }, capped: rows.length >= REPORT_MAX_MAPPINGS * 2 || matchedIds.length >= REPORT_MAX_MAPPINGS, errors: {} };
        if (supplier) out.supplier = { batches: supplied.length, capped: supplierCapped };

        // ── Batch ที่ค้นหาแต่ไม่ขึ้นในตาราง → เหตุผล (ยังไม่บรรจุ / น้ำหนัก 0 / นอกช่วงวันที่ / ไม่มีในระบบ) — ถามฐานเพิ่มเฉพาะเมื่อมี Batch ที่ขาด ──
        const shown = new Set();
        rows.forEach((x) => { if (Number(x.weight_RM) > 0) { shown.add(S(x.batch_before).toUpperCase()); shown.add(S(x.batch_after).toUpperCase()); } });
        const lost = batches.filter((b) => !shown.has(b));
        out.missing = [];
        if (lost.length) {
            try {
                out.missing = await whyMissing(pool, lost, { mat, matName, code, docNo, line, supplied, packStatus, from, to });
            } catch (e) {
                console.error('❌ [traceback/batch-report] missing:', e.message);
                out.errors.missing = e.message;
            }
        }
        if (!matchedIds.length) return res.json({ success: true, data: out });

        // ── WO ส่วนผสม (WONo ที่กรอกตอนยืนยันบรรจุ — PFCMv2.HistoryIngredientWO) ของแต่ละรายการ → หน้าเว็บเปิดรายละเอียดเคมีด้วย /api/ingredient/fetchWoDetail ──
        out.wos = [];
        try {
            out.wos = (await pool.request()
                .input('ids', sql.NVarChar(sql.MAX), matchedIds.join(','))
                .query(`
        SELECT w.mapping_id, LTRIM(RTRIM(w.wo_no)) AS wo_no, MIN(w.basket_from) AS basket_from, MAX(w.basket_to) AS basket_to
        FROM HistoryIngredientWO w WITH (NOLOCK)
        WHERE w.mapping_id IN (SELECT TRY_CAST(value AS INT) FROM STRING_SPLIT(@ids, N','))
          AND w.wo_no IS NOT NULL AND LTRIM(RTRIM(w.wo_no)) <> ''
        GROUP BY w.mapping_id, LTRIM(RTRIM(w.wo_no))`)).recordset;
        } catch (e) {
            console.error('❌ [traceback/batch-report] wo:', e.message);
            out.errors.wo = e.message;
        }

        // ── เอกสาร Delay ของกะ: วันที่ + กะ + ไลน์ (วันที่/กะ ตามเวลาบรรจุเสร็จ: Sheet/Asset/shiftTime.js) ─────────────────
        //    วัตถุดิบที่ค้นเจอแต่ละตัว → เอกสารของกะนั้น → ดึงทุกแถว Done ของไลน์นั้นในกะนั้นมาทั้งเอกสาร (สูตรเดียวกับหน้า Delay / F3PFPF67)
        const { loadMods, toFormLines } = require('../lib/delayExport');
        const { shift: shiftMod } = await loadMods();
        const docOf = new Map();                       // key -> { key, work_day, shift, line, matched_ids:Set }
        const keyOf = (packTime, line) => {
            const wd = shiftMod.workDayOf(packTime);
            const sh = shiftMod.shiftOf(packTime);
            return wd && sh && line ? { key: `${wd}|${sh}|${line}`, work_day: wd, shift: sh, line } : null;
        };
        rows.forEach((x) => {
            const k = keyOf(x.pack_date, x.line);
            x.doc_key = k ? k.key : null;
            if (!k) return;
            if (!docOf.has(k.key)) docOf.set(k.key, { ...k, matched_ids: new Set() });
            docOf.get(k.key).matched_ids.add(x.mapping_id);
        });
        let docs = [...docOf.values()].sort((a, b) => a.work_day.localeCompare(b.work_day) || (a.shift === b.shift ? 0 : a.shift === 'DS' ? -1 : 1) || a.line.localeCompare(b.line, 'th', { numeric: true }));
        if (docs.length > REPORT_MAX_DOCS) { docs = docs.slice(0, REPORT_MAX_DOCS); out.docs_capped = true; out.capped = true; }
        const rowDoc = new Map();                      // mapping_id -> doc key (every row of every document, for the packaging link)
        try {
            if (docs.length) {
                const { buildMappingQuery } = require('./SheetRoutes');
                const { ensureFlowColumns } = require('../lib/flowDelay');
                const days = docs.map((d) => d.work_day).sort();
                const dayAfter = (ymd) => { const d = new Date(`${ymd}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };
                await ensureFlowColumns(pool);
                // วันที่ของเอกสารอาจห่างกันมาก (ค้นหลาย Batch คนละเดือน) → แบ่งเป็นกลุ่มวันที่ติดกัน (ห่างไม่เกิน 3 วัน, กลุ่มละไม่เกิน 14 วัน) แล้วดึงทีละกลุ่ม ไม่ดึงช่วงกว้างทีเดียว
                const dayDiff = (x, y) => (new Date(`${y}T00:00:00Z`) - new Date(`${x}T00:00:00Z`)) / 86400000;
                const clusters = [];
                [...new Set(days)].forEach((day) => {
                    const c = clusters[clusters.length - 1];
                    if (c && dayDiff(c.to, day) <= 3 && dayDiff(c.from, day) <= 14) c.to = day;
                    else clusters.push({ from: day, to: day });
                });
                const recordset = [];
                for (const c of clusters) {
                    const dTo = dayAfter(c.to);   // the night shift of the last day runs into the next calendar day
                    const d = await pool.request()
                        .input('mlimit', sql.Int, 2147483647)
                        .input('date_from', sql.Date, c.from)
                        .input('date_to', sql.Date, dTo)
                        .input('q', sql.NVarChar(100), '')
                        .input('q_like', sql.NVarChar(110), '%%')
                        .query(buildMappingQuery('done', { dated: true }));
                    recordset.push(...d.recordset);
                }
                const d = { recordset };
                const byKey = new Map(docs.map((x) => [x.key, x]));
                d.recordset.forEach((x) => {
                    const k = keyOf(x.sc_pack_date, x.rmm_line_name);
                    const doc = k && byKey.get(k.key);
                    if (!doc) return;
                    (doc.rows || (doc.rows = [])).push(x);
                });
                for (const doc of docs) {
                    doc.rows = (doc.rows || []).sort((a, b) => String(a.sc_pack_date).localeCompare(String(b.sc_pack_date)) || a.mapping_id - b.mapping_id);
                    const lines = await toFormLines(doc.rows);
                    doc.rows = doc.rows.map((x, i) => ({ ...x, over_any: !!lines[i].over_any }));
                    doc.rows.forEach((x) => rowDoc.set(x.mapping_id, doc.key));
                    doc.matched_ids = [...doc.matched_ids].filter((id) => rowDoc.get(id) === doc.key);
                }
            }
        } catch (e) {
            console.error('❌ [traceback/batch-report] delay:', e.message);
            out.errors.delay = e.message;
            docs.forEach((doc) => { doc.rows = doc.rows || []; doc.matched_ids = [...(doc.matched_ids || [])]; });
        }

        // ── เอกสารใช้บรรจุภัณฑ์: แถวใดแถวหนึ่งในเอกสาร Delay ที่ช่วงใช้ครอบเวลาบรรจุเสร็จ + ไลน์เดียวกัน → ดึงเอกสารเต็มฉบับ ──────────
        try {
            const allIds = [...new Set([...rowDoc.keys(), ...matchedIds])].slice(0, 60000);
            const links = (await pool.request()
                .input('ids', sql.NVarChar(sql.MAX), allIds.join(','))
                .query(`
        WITH H AS (
          SELECT h.mapping_id, h.rmm_line_name, h.sc_pack_date,
                 ROW_NUMBER() OVER (PARTITION BY h.mapping_id ORDER BY h.hist_id DESC) AS rn
          FROM History h WITH (NOLOCK)
          WHERE h.mapping_id IN (SELECT TRY_CAST(value AS INT) FROM STRING_SPLIT(@ids, N','))
        )
        SELECT DISTINCT H.mapping_id, d.report_id
        FROM H
        JOIN PackagingUsageDetail d WITH (NOLOCK)
          ON d.start_time <= H.sc_pack_date AND d.stop_time > H.sc_pack_date
        LEFT JOIN PackagingUsageReport r WITH (NOLOCK) ON r.report_id = d.report_id
        WHERE H.rn = 1 AND H.sc_pack_date IS NOT NULL
          AND d.start_time IS NOT NULL AND d.stop_time IS NOT NULL
          AND DATEDIFF(MINUTE, d.start_time, d.stop_time) BETWEEN 0 AND ${PKG_WINDOW_MIN}
          AND COALESCE(d.line_name, r.line_name) = H.rmm_line_name`)).recordset;
            const matchedSet = new Set(matchedIds);
            out.packaging.links = links.filter((l) => matchedSet.has(l.mapping_id));
            const reportIds = [...new Set(links.map((l) => l.report_id).filter((x) => x != null))].slice(0, REPORT_MAX_PKG_DOCS);
            if (links.length && reportIds.length >= REPORT_MAX_PKG_DOCS) out.capped = true;
            if (reportIds.length) {
                const ridText = reportIds.join(',');
                const ridCond = "IN (SELECT TRY_CAST(value AS INT) FROM STRING_SPLIT(@rids, N','))";
                const [hd, dt] = await Promise.all([
                    pool.request().input('rids', sql.NVarChar(sql.MAX), ridText).query(`
          SELECT r.report_id, CONVERT(VARCHAR(10), r.report_date, 120) AS report_date, r.shift, r.plant, r.package_type,
                 r.reported_by, r.qc_supervisor, r.line_name, r.machine_name, r.status,
                 CONVERT(VARCHAR(16), r.created_at, 120) AS created_at
          FROM PackagingUsageReport r WITH (NOLOCK) WHERE r.report_id ${ridCond}`),
                    pool.request().input('rids', sql.NVarChar(sql.MAX), ridText).query(`
          SELECT d.detail_id, d.report_id, d.code, d.material_no, d.lot_no, d.box_no, d.batch_no, d.hu_no, d.qty, d.ink, d.roll_no, d.side,
                 CONVERT(VARCHAR(19), d.produce_date, 120) AS produce_date, CONVERT(VARCHAR(10), d.receive_date, 120) AS receive_date,
                 CONVERT(VARCHAR(19), d.start_time, 120) AS start_time, CONVERT(VARCHAR(19), d.stop_time, 120) AS stop_time,
                 d.qty_received, d.qty_used, d.qty_damaged, d.qty_remaining, d.remark
          FROM PackagingUsageDetail d WITH (NOLOCK) WHERE d.report_id ${ridCond}
          ORDER BY d.report_id, d.detail_id`),
                ]);
                const det = new Map();
                dt.recordset.forEach((x) => { if (!det.has(x.report_id)) det.set(x.report_id, []); det.get(x.report_id).push(x); });
                out.packaging.reports = hd.recordset
                    .map((h) => ({ ...h, details: det.get(h.report_id) || [] }))
                    .sort((a, b) => String(a.report_date || '').localeCompare(String(b.report_date || '')) || a.report_id - b.report_id);
                const plantOf = new Map(out.packaging.reports.map((x) => [x.report_id, x.plant]));
                docs.forEach((doc) => {
                    const mine = new Set(links.filter((l) => rowDoc.get(l.mapping_id) === doc.key).map((l) => l.report_id));
                    doc.report_ids = [...mine].filter((id) => plantOf.has(id)).sort((a, b) => a - b);
                    doc.plant = [...new Set(doc.report_ids.map((id) => plantOf.get(id)).filter(Boolean))].join(', ');
                });
            }
        } catch (e) {
            console.error('❌ [traceback/batch-report] packaging:', e.message);
            out.errors.packaging = e.message;
        }
        docs.forEach((doc) => { doc.report_ids = doc.report_ids || []; doc.plant = doc.plant || ''; });
        out.docs = docs;

        res.json({ success: true, data: out });
    } catch (err) {
        console.error('❌ [traceback/batch-report]', err);
        res.status(500).json({ success: false, error: err.message });
    }
});


// ── GET /api/traceback/pkg-usage?material_no=&batch_no= ─────────────────────────────────────────────
// ค้นเอกสารรายงานการใช้บรรจุภัณฑ์ (F3QCSM21, status = done) ที่มี Material No. / Batch No. ตามที่ใส่ — ข้ามทุกวันที่ (เหมือนแท็บ "ประวัติ" ของ /packaging/UsePKG)
// คืนเอกสารเต็มฉบับ (หัวเอกสาร + ทุกรายการ) พร้อม matches = รายการที่ตรงเงื่อนไข · ใส่ได้ตัวใดตัวหนึ่งหรือทั้งสอง (ทั้งสองต้องอยู่ในรายการเดียวกัน)
const PKG_USAGE_MAX_DOCS = 500;
router.get('/pkg-usage', async (req, res) => {
    try {
        const material = String(req.query.material_no ?? '').trim().slice(0, 100);
        // Batch No. ได้หลายตัว (คั่นด้วย , หรือเว้นวรรค) — ตัวใดตัวหนึ่งตรงก็ได้ · line / date_from / date_to (วันที่ของเอกสาร) เป็นตัวกรองเพิ่ม ไม่ใส่ก็ได้
        const batches = [...new Set(String(req.query.batch_no ?? '').split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean))].slice(0, 50);
        const lineName = String(req.query.line ?? '').trim().slice(0, 100);
        const { from: dFrom, to: dTo, error: rangeError } = readRange(req.query.date_from, req.query.date_to);
        if (rangeError) return res.status(400).json({ success: false, error: rangeError });
        if (!material && !batches.length) return res.status(400).json({ success: false, error: 'กรุณาระบุ Material No. หรือ Batch No. อย่างน้อย 1 อย่าง' });
        const pool = await connectToDatabase();
        if (!pool) return res.status(503).json({ success: false, error: 'Database unavailable' });

        const like = (v) => `%${v.replace(/[\\%_[]/g, (c) => `\\${c}`)}%`;
        const request = pool.request();
        const conditions = [];
        if (material) { request.input('material_no', sql.NVarChar(210), like(material)); conditions.push("d.material_no LIKE @material_no ESCAPE '\\'"); }
        if (batches.length) {
            batches.forEach((b, i) => request.input(`batch_no${i}`, sql.NVarChar(210), like(b)));
            conditions.push(`(${batches.map((_, i) => `d.batch_no LIKE @batch_no${i} ESCAPE '\\'`).join(' OR ')})`);
        }
        if (lineName) { request.input('line_name', sql.NVarChar(100), lineName); conditions.push('r.line_name = @line_name'); }
        if (dFrom) { request.input('d_from', sql.Date, dFrom); conditions.push('r.report_date >= @d_from'); }
        if (dTo) { request.input('d_to', sql.Date, dTo); conditions.push('r.report_date <= @d_to'); }
        const found = (await request.query(`
          SELECT TOP 20000 r.report_id, d.detail_id, d.code, d.material_no, d.batch_no
          FROM PackagingUsageReport r WITH (NOLOCK)
          JOIN PackagingUsageDetail d WITH (NOLOCK) ON d.report_id = r.report_id
          WHERE r.status = 'done' AND ${conditions.join(' AND ')}
          ORDER BY r.report_date DESC, r.report_id DESC, d.detail_id ASC`)).recordset;

        const matches = new Map();
        found.forEach((m) => {
            if (!matches.has(m.report_id)) matches.set(m.report_id, []);
            matches.get(m.report_id).push({ detail_id: m.detail_id, code: m.code, material_no: m.material_no, batch_no: m.batch_no });
        });
        let ids = [...matches.keys()];
        const capped = ids.length > PKG_USAGE_MAX_DOCS || found.length >= 20000;
        ids = ids.slice(0, PKG_USAGE_MAX_DOCS);
        if (!ids.length) {
            // ไม่พบในเอกสารที่จบแล้ว: มีอยู่ในเอกสารที่ยัง "กำลังดำเนินการ" กี่ฉบับ (จะได้ไม่เข้าใจว่าไม่มีข้อมูล)
            let openDocs = 0;
            try {
                openDocs = (await request.query(`
          SELECT COUNT(DISTINCT r.report_id) AS n
          FROM PackagingUsageReport r WITH (NOLOCK)
          JOIN PackagingUsageDetail d WITH (NOLOCK) ON d.report_id = r.report_id
          WHERE r.status <> 'done' AND ${conditions.join(' AND ')}`)).recordset[0]?.n || 0;
            } catch (e) {
                console.error('❌ [traceback/pkg-usage] open documents:', e.message);
            }
            return res.json({ success: true, data: { reports: [], products: [], capped: false, open_docs: openDocs, errors: {} } });
        }

        const ridText = ids.join(',');
        const ridCond = "IN (SELECT TRY_CAST(value AS INT) FROM STRING_SPLIT(@rids, N','))";
        const [hd, dt] = await Promise.all([
            pool.request().input('rids', sql.NVarChar(sql.MAX), ridText).query(`
          SELECT r.report_id, CONVERT(VARCHAR(10), r.report_date, 120) AS report_date, r.shift, r.plant, r.package_type,
                 r.reported_by, r.qc_supervisor, r.line_name, r.machine_name, r.status,
                 CONVERT(VARCHAR(16), r.created_at, 120) AS created_at
          FROM PackagingUsageReport r WITH (NOLOCK) WHERE r.report_id ${ridCond}`),
            pool.request().input('rids', sql.NVarChar(sql.MAX), ridText).query(`
          SELECT d.detail_id, d.report_id, d.code, d.material_no, d.lot_no, d.box_no, d.batch_no, d.hu_no, d.qty, d.ink, d.roll_no, d.side,
                 CONVERT(VARCHAR(19), d.produce_date, 120) AS produce_date, CONVERT(VARCHAR(10), d.receive_date, 120) AS receive_date,
                 CONVERT(VARCHAR(19), d.start_time, 120) AS start_time, CONVERT(VARCHAR(19), d.stop_time, 120) AS stop_time,
                 d.qty_received, d.qty_used, d.qty_damaged, d.qty_remaining, d.remark
          FROM PackagingUsageDetail d WITH (NOLOCK) WHERE d.report_id ${ridCond}
          ORDER BY d.report_id, d.detail_id`),
        ]);
        const det = new Map();
        dt.recordset.forEach((x) => { if (!det.has(x.report_id)) det.set(x.report_id, []); det.get(x.report_id).push(x); });
        const order = new Map(ids.map((id, i) => [id, i]));
        const reports = hd.recordset
            .map((h) => ({ ...h, details: det.get(h.report_id) || [], matches: matches.get(h.report_id) || [] }))
            .sort((a, b) => order.get(a.report_id) - order.get(b.report_id));   // newest document first (the order of the search)
        // ── FORWARD: ผลิตภัณฑ์ที่ใช้บรรจุภัณฑ์ตัวนี้ — รายการที่ตรงเงื่อนไข (Material / Batch) มีช่วงใช้ start_time → stop_time บนไลน์หนึ่ง
        //    ผลิตภัณฑ์ที่บรรจุเสร็จ (History.sc_pack_date) ในช่วงนั้นบนไลน์เดียวกัน = ผลิตภัณฑ์ที่ใช้บรรจุภัณฑ์นั้น (หลักเดียวกับแท็บ "รายงาน Batch")
        const errors = {};
        let products = [];
        try {
            const byReport = new Map(reports.map((r) => [r.report_id, r]));
            const wins = [];
            for (const m of found) {
                const rep = byReport.get(m.report_id);
                const d = rep && rep.details.find((x) => x.detail_id === m.detail_id);
                if (!d || !d.start_time || !d.stop_time) continue;
                const mins = (new Date(d.stop_time.replace(' ', 'T')) - new Date(d.start_time.replace(' ', 'T'))) / 60000;
                if (!(mins >= 0 && mins <= PKG_WINDOW_MIN) || !rep.line_name) continue;
                wins.push({ report_id: rep.report_id, detail_id: d.detail_id, line: rep.line_name, s: d.start_time.replace(' ', 'T'), e: d.stop_time.replace(' ', 'T') });
                if (wins.length >= 3000) break;
            }
            if (wins.length) {
                const minS = wins.reduce((a, w) => (w.s < a ? w.s : a), wins[0].s);
                const maxE = wins.reduce((a, w) => (w.e > a ? w.e : a), wins[0].e);
                const r = await pool.request()
                    .input('win', sql.NVarChar(sql.MAX), JSON.stringify(wins))
                    .input('min_s', sql.NVarChar(30), minS)
                    .input('max_e', sql.NVarChar(30), maxE)
                    .query(`
          ;WITH W AS (
            SELECT detail_id, report_id, line, s, e
            FROM OPENJSON(@win) WITH (detail_id INT '$.detail_id', report_id INT '$.report_id', line NVARCHAR(100) '$.line', s DATETIME2 '$.s', e DATETIME2 '$.e')
          ),
          C AS (
            SELECT DISTINCT h.mapping_id
            FROM History h WITH (NOLOCK)
            JOIN W ON h.rmm_line_name = W.line AND h.sc_pack_date > W.s AND h.sc_pack_date <= W.e
            WHERE h.sc_pack_date >= CONVERT(DATETIME2, @min_s, 126) AND h.sc_pack_date <= CONVERT(DATETIME2, @max_e, 126)
          ),
          H AS (
            SELECT h.mapping_id, h.rmm_line_name, h.sc_pack_date,
                   ROW_NUMBER() OVER (PARTITION BY h.mapping_id ORDER BY h.hist_id DESC) AS rn
            FROM History h WITH (NOLOCK)
            WHERE h.mapping_id IN (SELECT mapping_id FROM C)
          )
          SELECT TOP 20000 W.report_id, W.detail_id, H.mapping_id, p.code AS product_code, p.doc_no,
                 bx.batch_after AS batch, bx.batch_before, rm.mat, rm.mat_name, H.rmm_line_name AS line,
                 CONVERT(VARCHAR(16), H.sc_pack_date, 120) AS pack_date
          FROM H
          JOIN W ON H.rmm_line_name = W.line AND H.sc_pack_date > W.s AND H.sc_pack_date <= W.e
          JOIN TrolleyRMMapping rmm WITH (NOLOCK) ON rmm.mapping_id = H.mapping_id
          LEFT JOIN ProdRawMat pr WITH (NOLOCK) ON rmm.tro_production_id = pr.prod_rm_id
          LEFT JOIN Production p WITH (NOLOCK) ON pr.prod_id = p.prod_id
          LEFT JOIN RawMat rm WITH (NOLOCK) ON pr.mat = rm.mat
          OUTER APPLY (SELECT STRING_AGG(bb.batch_after, ', ') AS batch_after, STRING_AGG(bb.batch_before, ', ') AS batch_before
                       FROM Batch bb WITH (NOLOCK) WHERE bb.mapping_id = rmm.mapping_id) bx
          WHERE H.rn = 1 AND H.sc_pack_date IS NOT NULL
          ORDER BY H.sc_pack_date DESC`);
                products = r.recordset;
            }
        } catch (e) {
            console.error('❌ [traceback/pkg-usage] products:', e.message);
            errors.products = e.message;
        }
        // WO ส่วนผสม / เคมี ของผลิตภัณฑ์แต่ละรายการ (กรอกตอนยืนยันบรรจุ) → หน้าเว็บเปิดรายละเอียดเคมีด้วย /api/ingredient/fetchWoDetail
        let wos = [];
        const pids = [...new Set(products.map((x) => x.mapping_id))];
        if (pids.length) {
            try { wos = await woOfMappings(pool, pids); } catch (e) {
                console.error('❌ [traceback/pkg-usage] wo:', e.message);
                errors.wo = e.message;
            }
        }
        res.json({ success: true, data: { reports, products, wos, capped, errors } });
    } catch (err) {
        console.error('❌ [traceback/pkg-usage]', err);
        res.status(500).json({ success: false, error: err.message });
    }
});


/** WONo ที่กรอกตอนยืนยันบรรจุ (HistoryIngredientWO) ของรายการ (mapping) — 1 แถวต่อ mapping × WONo */
async function woOfMappings(pool, ids) {
    return (await pool.request()
        .input('ids', sql.NVarChar(sql.MAX), ids.join(','))
        .query(`
        SELECT w.mapping_id, LTRIM(RTRIM(w.wo_no)) AS wo_no, MIN(w.basket_from) AS basket_from, MAX(w.basket_to) AS basket_to
        FROM HistoryIngredientWO w WITH (NOLOCK)
        WHERE w.mapping_id IN (SELECT TRY_CAST(value AS INT) FROM STRING_SPLIT(@ids, N','))
          AND w.wo_no IS NOT NULL AND LTRIM(RTRIM(w.wo_no)) <> ''
        GROUP BY w.mapping_id, LTRIM(RTRIM(w.wo_no))`)).recordset;
}


// ── GET /api/traceback/ing-usage?batch=A,B ─────────────────────────────────────────────────────────
// สอบไปข้างหน้าจาก Batch ของเคมี / ส่วนผสม (แท็บ "รายงานการใช้เคมี / ส่วนผสม"):
//   WC (ITC.SCC.IVDB.WGTCHR): Batch เคมี → ตะกร้าที่ชั่งใส่จริง → WONo (+ วันที่ / กะ / Product / ไลน์ของ WO)
//   WISEUP: Batch เคมี → ผู้ขาย / ใบรับ (fetchIntakeByBatch — ใช้ไม่ได้ก็ยังเห็นข้อมูลส่วนอื่น)
//   PFCM: WONo → HistoryIngredientWO → รายการวัตถุดิบ (mapping) ที่ใช้ WO นั้น (ช่วงตะกร้าที่บันทึกต้องทับตะกร้าที่ใช้ Batch นี้ — ไม่มีช่วง = ทั้ง WO)
//   อ่านอย่างเดียว (NOLOCK)
const ING_MAX_BATCHES = 50;   // เท่ากับช่องค้นหาของหน้า (MAX_CODES ใน traceForm.js)
const ING_MAX_WOS = 500;
const ING_MAX_MAPPINGS = 5000;
router.get('/ing-usage', async (req, res) => {
    try {
        const asked = [...new Set(S(req.query.batch).split(/[\s,;]+/).map((x) => x.trim().toUpperCase()).filter(Boolean))].slice(0, ING_MAX_BATCHES);
        if (!asked.length) return res.status(400).json({ success: false, error: 'กรุณาใส่ Batch ของเคมี / ส่วนผสม อย่างน้อย 1 Batch' });
        const batches = asked.filter((x) => /^[A-Z0-9_\-./]{2,40}$/.test(x));   // รหัสที่ไม่ใช่รูปแบบ Batch เคมี ไม่ต้องถามฐาน แต่ตอบกลับใน missing
        if (!batches.length) return res.json({ success: true, data: { batches: asked, missing: asked, chem: [], woHead: [], intake: {}, links: [], rows: [], capped: false, errors: {} } });
        const errors = {};

        const poolWC = await connectToDatabaseWC().catch((e) => { console.error('❌ [traceback/ing-usage] WC pool:', e.message); return null; });
        if (!poolWC) return res.status(503).json({ success: false, error: 'เชื่อมต่อฐานข้อมูล WC (ระบบชั่งส่วนผสม) ไม่ได้' });

        // 1) Batch เคมี → WONo × รหัสเคมี (ตะกร้าที่ใช้ / น้ำหนักรวม / เวลาผสม)
        const rqB = poolWC.request();
        const pB = batches.map((b, i) => { rqB.input(`b${i}`, sql.NVarChar(50), b); return `@b${i}`; }).join(',');
        const chem = (await rqB.query(`
          SELECT TOP 5000 UPPER(LTRIM(RTRIM(bt.BatchNo))) AS BatchNo, w.WONo, b.MixType, i.IngdntCode AS Code, MAX(i.IngdntName) AS Name,
                 COUNT(DISTINCT a.BasketId) AS Baskets, MIN(b.BasketNumber) AS BasketFrom, MAX(b.BasketNumber) AS BasketTo,
                 STRING_AGG(CAST(b.BasketNumber AS VARCHAR(MAX)), ',') AS BasketList,
                 CAST(SUM(a.NetWt) AS DECIMAL(18,3)) AS NetWt,
                 CONVERT(VARCHAR(16), MIN(COALESCE(a.MixingTime, b.MixingTime)), 120) AS MixFirst,
                 CONVERT(VARCHAR(16), MAX(COALESCE(a.MixingEndTime, a.MixingTime, b.MixingTime)), 120) AS MixLast
          FROM dbo.TunaPackingIngredientBatches bt WITH (NOLOCK)
          JOIN dbo.TunaPackingIngredientActuals a WITH (NOLOCK) ON a.BatchId = bt.Id
          JOIN dbo.TunaPackingIngredientBaskets b WITH (NOLOCK) ON b.Id = a.BasketId
          JOIN dbo.TunaPackingWOes w WITH (NOLOCK) ON w.Id = b.WOId
          JOIN dbo.TunaPackingIngredients i WITH (NOLOCK) ON i.Id = a.IngdntId
          WHERE bt.BatchNo IN (${pB})
          GROUP BY UPPER(LTRIM(RTRIM(bt.BatchNo))), w.WONo, b.MixType, i.IngdntCode
          ORDER BY MIN(COALESCE(a.MixingTime, b.MixingTime)) DESC`)).recordset;

        const woList = [...new Set(chem.map((x) => S(x.WONo)).filter(Boolean))];
        const capped = woList.length > ING_MAX_WOS || chem.length >= 5000;
        const wos = woList.slice(0, ING_MAX_WOS);

        // 2) หัว WO (วันที่ / กะ / Product / ไลน์) — ฐาน WC ใช้ OPENJSON ไม่ได้ (compat level) จึงส่งทีละพารามิเตอร์ (≤ 500)
        let woHead = [];
        if (wos.length) {
            try {
                const rqW = poolWC.request();
                const pW = wos.map((w, i) => { rqW.input(`w${i}`, sql.NVarChar(40), w); return `@w${i}`; }).join(',');
                woHead = (await rqW.query(`
          SELECT w.WONo, CONVERT(VARCHAR(10), lw.Date, 120) AS WODate, lw.shiftText, lw.ProductCode, lw.packLine, lw.MixType
          FROM dbo.TunaPackingWOes w WITH (NOLOCK)
          LEFT JOIN dbo.vw_ngdnt_listWOes lw ON lw.Id = w.Id
          WHERE w.WONo IN (${pW})`)).recordset;
            } catch (e) {
                console.error('❌ [traceback/ing-usage] wo head:', e.message);
                errors.woHead = e.message;
            }
        }

        // 3) WISEUP: ผู้ขาย / ใบรับ ของ Batch เคมี
        const intake = {};
        const found = [...new Set(chem.map((x) => x.BatchNo))];
        if (found.length) {
            try {
                const { fetchIntakeByBatch } = require('./Tracebackwiseup');
                const im = await fetchIntakeByBatch(found, { withFeatures: false, withReceipts: false });
                for (const [b, v] of im.entries()) intake[b] = v;
            } catch (e) {
                console.error('❌ [traceback/ing-usage] WISEUP:', e.message);
                errors.wiseup = 'เชื่อมต่อ WISEUP (MES) ไม่ได้ — ไม่มีข้อมูลผู้ขาย';
            }
        }

        // 4) PFCM: WONo → รายการวัตถุดิบ
        let rows = [];
        let links = [];
        if (wos.length) {
            const pool = await connectToDatabase();
            if (!pool) return res.status(503).json({ success: false, error: 'Database unavailable' });
            const hw = (await pool.request().input('wos', sql.NVarChar(sql.MAX), wos.join(',')).query(`
          SELECT DISTINCT w.mapping_id, LTRIM(RTRIM(w.wo_no)) AS wo_no, w.basket_from, w.basket_to
          FROM HistoryIngredientWO w WITH (NOLOCK)
          WHERE w.wo_no IN (SELECT LTRIM(RTRIM(value)) FROM STRING_SPLIT(@wos, N','))`)).recordset;   // wo_no ถูก trim ตอนบันทึกแล้ว — ไม่ครอบฟังก์ชันเพื่อให้ใช้ดัชนีได้
            // ตะกร้าที่ใช้ Batch แต่ละตัวใน WO นั้น
            const basketsOf = new Map();          // `${wo}|${batch}` -> Set(basket)
            chem.forEach((c) => {
                const k = `${S(c.WONo)}|${c.BatchNo}`;
                if (!basketsOf.has(k)) basketsOf.set(k, new Set());
                String(c.BasketList || '').split(',').filter(Boolean).forEach((n) => basketsOf.get(k).add(Number(n)));
            });
            const seen = new Set();
            hw.forEach((w) => {
                const s = w.basket_from == null ? null : Number(w.basket_from);
                const e = w.basket_to == null ? s : Number(w.basket_to);
                found.forEach((batch) => {
                    const bs = basketsOf.get(`${w.wo_no}|${batch}`);
                    if (!bs) return;
                    const hit = s == null || !bs.size || [...bs].some((n) => n >= s && n <= e);
                    const k = `${w.mapping_id}|${w.wo_no}|${batch}`;
                    if (hit && !seen.has(k)) { seen.add(k); links.push({ mapping_id: w.mapping_id, wo_no: w.wo_no, batch, basket_from: w.basket_from, basket_to: w.basket_to }); }
                });
            });
            const ids = [...new Set(links.map((l) => l.mapping_id))].slice(0, ING_MAX_MAPPINGS);
            if (ids.length) {
                rows = (await pool.request().input('ids', sql.NVarChar(sql.MAX), ids.join(',')).query(`
          SELECT rmm.mapping_id, rmm.weight_RM, rm.mat, rm.mat_name, p.doc_no, p.code AS product_code, rmm.rmm_line_name AS line,
                 bx.batch_before, bx.batch_after, CONVERT(VARCHAR(16), h.sc_pack_date, 120) AS pack_date
          FROM TrolleyRMMapping rmm WITH (NOLOCK)
          LEFT JOIN ProdRawMat pr WITH (NOLOCK) ON rmm.tro_production_id = pr.prod_rm_id
          LEFT JOIN RawMat rm WITH (NOLOCK) ON pr.mat = rm.mat
          LEFT JOIN Production p WITH (NOLOCK) ON pr.prod_id = p.prod_id
          OUTER APPLY (SELECT STRING_AGG(bb.batch_before, ', ') AS batch_before, STRING_AGG(bb.batch_after, ', ') AS batch_after
                       FROM Batch bb WITH (NOLOCK) WHERE bb.mapping_id = rmm.mapping_id) bx
          OUTER APPLY (SELECT TOP 1 hh.sc_pack_date FROM History hh WITH (NOLOCK) WHERE hh.mapping_id = rmm.mapping_id ORDER BY hh.hist_id DESC) h
          WHERE rmm.mapping_id IN (SELECT TRY_CAST(value AS INT) FROM STRING_SPLIT(@ids, N','))
          ORDER BY h.sc_pack_date DESC, rmm.mapping_id DESC`)).recordset;
                const keep = new Set(ids);
                links = links.filter((l) => keep.has(l.mapping_id));
            }
        }

        res.json({
            success: true,
            data: { batches: asked, missing: asked.filter((b) => !found.includes(b)), chem, woHead, intake, links, rows, capped: capped || links.length > ING_MAX_MAPPINGS, errors },
        });
    } catch (err) {
        console.error('❌ [traceback/ing-usage]', err);
        res.status(500).json({ success: false, error: err.message });
    }
});


// ── GET /api/traceback/mes-intake?batch=A,B,C ───────────────────────────────────────────────────────
// ข้อมูลรับเข้าจากระบบ MES (WISEUP) ของ Batch วัตถุดิบ: ผู้ขาย / ชนิด-ขนาด / วันที่ผลิต-หมดอายุ / ใบรับ (Guide) / จำนวนรับ / ผลตรวจ QC ตอนรับเข้า
// Batch ที่ MES ไม่รู้จัก = อยู่ใน missing (ไม่ใช่ error) · เชื่อมต่อ MES ไม่ได้ = 502 พร้อมข้อความ
const MES_MAX_BATCHES = 100;
router.get('/mes-intake', async (req, res) => {
    try {
        const batches = [...new Set(S(req.query.batch).split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean))].slice(0, MES_MAX_BATCHES);
        if (!batches.length) return res.status(400).json({ success: false, error: 'กรุณาระบุ Batch อย่างน้อย 1 ตัว' });
        const { fetchIntakeByBatch, CATALOG } = require('./Tracebackwiseup');
        let map;
        try {
            map = await fetchIntakeByBatch(batches);
        } catch (e) {
            console.error('❌ [traceback/mes-intake] MES:', e.message);
            return res.status(502).json({ success: false, error: `เชื่อมต่อระบบ MES ไม่ได้: ${e.message}` });
        }
        const items = batches.filter((b) => map.has(b)).map((b) => {
            const it = map.get(b);
            return { ...it, batch_code: b, decision_text: it.decision_code ? (CATALOG[it.decision_code] || it.decision_code) : null };
        });
        res.json({ success: true, data: { items, missing: batches.filter((b) => !map.has(b)), capped: S(req.query.batch).split(/[\s,;]+/).filter(Boolean).length > MES_MAX_BATCHES } });
    } catch (err) {
        console.error('❌ [traceback/mes-intake]', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

module.exports = router;
module.exports.decodeBatches = decodeBatches;