import { FlowNoValue } from "../../../../Layout/FlowNo";
import React, { useEffect, useMemo, useState } from "react";
import { useRef as useSlipRef } from "react";
import SlipPrintSettings from "../../../../Layout/SlipPrintSettings";
import { printSlip } from "../../../../../services/slipPrint";
import { Box, Button, Typography, Dialog, Divider, CircularProgress, Paper } from '@mui/material';
import axios from "axios";
import { QRCodeCanvas } from "qrcode.react";
import { RemarkCsLine, loadRemarkCs, StuffChunkLines, useTypedColdTimes } from "../../../../Layout/RemarkCs";
import { withTypedRounds } from "../../../../Layout/coldTimes";
import ColdStaySlip, { roundDcs } from "../../../../Layout/ColdStaySlip";
import { useSlipFlags } from "./slipFlags";
import SlipEditPanel from "./SlipEditPanel";
import UnlockDialog from "../../../../Sheet/Asset/UnlockDialog";
axios.defaults.withCredentials = true;

const API_URL = import.meta.env.VITE_API_URL;

const getEarliestComeColdDate = (data) => {
    const candidates = [
        data.come_cold_date,
        data.come_cold_date_two,
        data.come_cold_date_three,
        data.cs_come_cold_date,
        data.cs_come_cold_date_two,
        data.cs_come_cold_date_three,
    ]
        .filter(Boolean)
        .map(d => new Date(d))
        .filter(d => !isNaN(d.getTime()));

    if (candidates.length === 0) return null;

    const earliest = new Date(Math.min(...candidates));
    return earliest.toISOString();
};

// headless: the same slip without a dialog (used by the RFID auto print: RFIDSlipPrintService renders it off screen and sends it to the Print Agent,
// so the slip of the RFID scan and the slip after a check-out on screen are the very same component). onReady(el) is called once the history is loaded.
// hideExit: the slip printed from a trolley that is still in the cold room (no exit time yet / no check-out): the "เวลาออก" lines are left out
// slipTitle: a line under the trolley number ("สลีปจัดชุด" when the slip is printed from the Sheet "ปริ้นสลีป" button)
const PrintModal = ({ open, onClose, data: dataProp, headless = false, onReady, hideExit = false, slipTitle = "" }) => {
    const flags = useSlipFlags(open);                       // Sheet › Setting › สลีปห้องเย็น: editInModal / fifoNotice
    const [patches, setPatches] = useState({});             // values saved from the edit panel: { mapping_id: { column: value } }
    const [editing, setEditing] = useState(false);          // opened with the password (asked every time the panel is opened)
    const [askPassword, setAskPassword] = useState(false);
    useEffect(() => { if (!open) { setEditing(false); setAskPassword(false); } }, [open]);
    // the saved values are shown on the slip at once; the history (PF in / out, prepare time) is read again because `data` changes
    const data = useMemo(() => {
        if (!dataProp || !Object.keys(patches).length) return dataProp;
        if (dataProp.materials && dataProp.materials.length > 0) return { ...dataProp, materials: dataProp.materials.map((m) => (patches[m.mapping_id] ? { ...m, ...patches[m.mapping_id] } : m)) };
        return patches[dataProp.mapping_id] ? { ...dataProp, ...patches[dataProp.mapping_id] } : dataProp;
    }, [dataProp, patches]);
    // the edit button follows the switch only; PATCH /api/sheet/edit checks the Role (Supervisor / Master) and the error is shown in the panel
    const mayEdit = true;
    const paperRef = useSlipRef(null); // the dialog paper: the slip that is sent to the Print Agent
    const [coldHistory, setColdHistory] = useState([]);
    const [isLoading, setIsLoading] = useState(false);
    const [historyDone, setHistoryDone] = useState(false); // history of every material has been fetched (or there is nothing to fetch)
    const [currentDateTime, setCurrentDateTime] = useState(new Date());

    useEffect(() => {
        // Update current date time when modal opens
        if (open) {
            setCurrentDateTime(new Date());
        }
    }, [open]);

    useEffect(() => {
        // Create a style element for print media
        const style = document.createElement('style');
        style.type = 'text/css';
        style.media = 'print';

        // More aggressive CSS to eliminate all margins and ensure content fits full width
        const css = `
            @page {
                size: 80mm 297mm !important;
                margin: 0mm !important;
                padding: 0mm !important;
            }
            
            html, body {
                width: 80mm !important;
                margin: 0mm !important;
                padding: 0mm !important;
                overflow: hidden !important;
            }
            
            * {
                box-sizing: border-box !important;
            }
            
            .print-container {
                width: 80mm !important;
                padding: 1mm !important;
                margin: 0mm !important;
            }
            
            @media print {
                .MuiDialog-paper {
                    margin: 0mm !important;
                    padding: 0mm !important;
                    width: 80mm !important;
                    max-width: 80mm !important;
                    box-shadow: none !important;
                }
            }
        `;

        style.appendChild(document.createTextNode(css));
        document.head.appendChild(style);

        return () => {
            document.head.removeChild(style);
        };
    }, []);

    // Fetch cold storage history for each material item when the modal opens
    useEffect(() => {
        const fetchColdHistory = async () => {
            setHistoryDone(false);
            if (!open || !data || (!data.rmfp_id && !(data.materials && data.materials.length > 0))) { if (open) setHistoryDone(true); return; }

            setIsLoading(true);

            try {
                // If there are multiple materials, fetch history for each
                if (data.materials && data.materials.length > 0) {
                    const historyPromises = data.materials.map(item =>
                        axios.get(`${API_URL}/api/coldstorage/history/test/${item.mapping_id}`)
                    );

                    // the Remark CS lines too, so a slip printed without a click (RFID) already has them
                    const [results] = await Promise.all([
                        Promise.all(historyPromises),
                        loadRemarkCs(data.materials.map((m) => ({ mappingId: m.mapping_id, mat: m.material_code || m.mat, batch: m.batch }))),
                    ]);
                    const historiesWithIndex = results.map((result, index) => ({
                        materialIndex: index,
                        history: result.data.history || [],
                        history2: result.data.history2 || [],
                        qc_date: result.data.qc_date,
                        rework_date: result.data.rework_date,
                        rework_time: result.data.rework_time,
                        mix_time: result.data.mix_time,
                        cold_to_pack_time: result.data.cold_to_pack_time,
                        cold_to_pack: result.data.cold_to_pack,
                        come_cold_date_latest: getEarliestComeColdDate(result.data),
                        rmit_date: result.data.rmit_date,
                        remark: result.data.remark,
                        summary_withdraw_date: result.data.summary_withdraw_date,
                        cold_stays: result.data.cold_stays
                    }));

                    setColdHistory(historiesWithIndex);
                } else if (data.mapping_id) {
                    // Single material case
                    const [response] = await Promise.all([
                        axios.get(`${API_URL}/api/coldstorage/history/${data.mapping_id}`),
                        loadRemarkCs([{ mappingId: data.mapping_id, mat: data.material_code || data.mat, batch: data.batch }]),
                    ]);
                    setColdHistory([{
                        materialIndex: 0,
                        history: response.data.history || [],
                        history2: response.data.history2 || [],
                        qc_date: response.data.qc_date,
                        rework_date: response.data.rework_date,
                        rework_time: response.data.rework_time,
                        mix_time: response.data.mix_time,
                        cold_to_pack_time: response.data.cold_to_pack_time,
                        cold_to_pack: response.data.cold_to_pack,
                        come_cold_date_latest: getEarliestComeColdDate(response.data),
                        rmit_date: response.data.rmit_date,
                        summary_withdraw_date: response.data.summary_withdraw_date,
                        cold_stays: response.data.cold_stays
                    }]);
                }

            } catch (error) {
                console.error("Error fetching cold storage history:", error);
            } finally {
                setIsLoading(false);
                setHistoryDone(true);
            }
        };

        fetchColdHistory();
    }, [open, data]);

    // headless: tell the owner when the slip is fully rendered (two frames after the history is in, so the DOM and the styles are settled)
    const readyOnce = useSlipRef(false);
    useEffect(() => {
        if (!headless || !open || !historyDone || readyOnce.current) return undefined;
        let r1 = 0; let r2 = 0;
        r1 = requestAnimationFrame(() => { r2 = requestAnimationFrame(() => { if (paperRef.current && !readyOnce.current) { readyOnce.current = true; onReady?.(paperRef.current); } }); });
        return () => { cancelAnimationFrame(r1); cancelAnimationFrame(r2); };
    }, [headless, open, historyDone, coldHistory, onReady, paperRef, readyOnce]);



    // Format date for display in Thai format
    const formatThaiDateTime = (utcDateTimeStr) => {
        if (!utcDateTimeStr) return "-";

        try {
            const utcDate = new Date(utcDateTimeStr);

            return utcDate.toLocaleString('th-TH', {
                timeZone: 'Asia/Bangkok',
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
                hour: '2-digit',
                minute: '2-digit',
                hour12: false
            });
        } catch (error) {
            console.error("Error formatting date:", error);
            return "-";
        }
    };

    const formatSpecialChars = (value) => {
        if (!value) return "-";
        return value === "/" ? "-" : value;
    };

    // Calculate time difference between two dates
    const calculateTimeDifference = (startDate, endDate) => {
        if (!startDate || !endDate) return "-";

        try {
            const start = new Date(startDate);
            const end = new Date(endDate);

            // Reset seconds and milliseconds to zero for both dates
            start.setSeconds(0, 0);
            end.setSeconds(0, 0);

            // Calculate difference in milliseconds
            const diffMilliseconds = end - start;

            // Convert to minutes
            const diffMinutes = diffMilliseconds / (1000 * 60);

            // Split into hours and minutes
            const hours = Math.floor(diffMinutes / 60);
            const minutes = Math.floor(diffMinutes % 60);

            // Format display string
            if (hours > 0) {
                return `${hours} ชม. ${minutes} นาที`;
            } else {
                return `${minutes} นาที`;
            }
        } catch (error) {
            console.error("Error calculating time difference:", error);
            return "-";
        }
    };

    const calculateDBSFromDate = (startDate, endDate) => {
        if (!startDate || !endDate) return "-";

        const start = new Date(startDate);
        const end = new Date(endDate);

        if (isNaN(start.getTime()) || isNaN(end.getTime())) return "-";

        const diffMs = end - start;
        if (diffMs < 0) return "-";

        const totalMinutes = Math.floor(diffMs / (1000 * 60));
        const hours = Math.floor(totalMinutes / 60);
        const minutes = totalMinutes % 60;

        return `${hours} ชม. ${minutes} นาที`;
    };


    // Calculate DBS (duration between processing and cold storage)
    const calculateDBS = (standardPtc, ptcTime) => {
        if (!standardPtc || !ptcTime) return "-";

        try {
            const standardParts = standardPtc.toString().split('.');
            const ptcParts = ptcTime.toString().split('.');

            const standardMinutes = parseInt(standardParts[0]) * 60 +
                (standardParts.length > 1 ? parseInt(standardParts[1]) : 0);
            const ptcMinutes = parseInt(ptcParts[0]) * 60 +
                (ptcParts.length > 1 ? parseInt(ptcParts[1]) : 0);

            let diffMinutes = standardMinutes - ptcMinutes;
            if (diffMinutes < 0) diffMinutes = 0;

            const hours = Math.floor(diffMinutes / 60);
            const minutes = diffMinutes % 60;

            if (hours > 0) {
                return `${hours} ชม. ${minutes} นาที`;
            } else {
                return `${minutes} นาที`;
            }
        } catch (error) {
            console.error("Error calculating DBS:", error);
            return "-";
        }
    };

    // Calculate DCS (duration in cold storage) for each round
    const calculateDCS = (comeColdDate, outColdDate) => {
        return calculateTimeDifference(comeColdDate, outColdDate);
    };

    const calculateCorrectedDBS = (qcDate) => {
        if (!qcDate) return "-";
        return calculateTimeDifference(qcDate, currentDateTime);
    };

    // Windows: browser print · Android / tablet: sent to the Print Agent (services/slipPrint.js, set per device with the printer button)
    const handlePrint = async () => {
        const err = await printSlip(paperRef.current, tro_id);
        if (err) alert(`พิมพ์สลิปไม่สำเร็จ: ${err}`);
    };

    const {
        material_code, materialName, rm_cold_status, rm_status,
        ComeColdDateTime, slot_id, tro_id, batch, mat, rmfp_id, batch_before,
        Location, operator, level_eu, cooked_date, rmit_date, remark, rmm_line_name, name_prod_edit_two, name_prod_edit_three, first_prod, two_prod, three_prod, materials, prepare_mor_night, production,
        not_fifo_ids
    } = data || {};
    // mapping_id of the materials sent out although another trolley of the same mat / Code / line entered the cold room first (CheckoutFlow)
    const notFifo = new Set((not_fifo_ids || []).map(String));

    // Define grid gap for consistent use throughout the component
    const gridGapScreen = "4px 24px";
    const gridGapPrint = "2px 16px";

    // Define consistent font sizes
    const fontSizes = {
        header: {
            screen: "22px",
            print: "14px"
        },
        section: {
            screen: "16px",
            print: "10px"
        },
        sectionMaterial: {
            screen: "14px",
            print: "11px"
        },
        materialTitle: {
            screen: "12px",
            print: "12px"
        },
        label: {
            screen: "14px",
            print: "10px"
        },
        value: {
            screen: "14px",
            print: "10px"
        }
    };

    const paperSx = {
        width: '500px',
        display: 'flex',
        maxWidth: 'none',
        margin: 0,
        '@media print': {
            width: '80mm !important',
            maxWidth: '80mm !important',
            height: 'auto',
            minHeight: '200px',
            margin: '0mm !important',
            padding: '0mm !important',
            boxShadow: 'none',
            overflow: 'visible',
        },
    };

    const slipBody = (
            <Box
                className="print-container"
                sx={{
                    backgroundColor: "#fff",
                    width: "100%",
                    padding: "3mm",
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    '@media print': {
                        width: '80mm !important',
                        padding: '1mm !important',
                        margin: '0mm !important',
                        overflow: 'visible',
                    },
                }}
            >
                {/* Action Buttons (hidden when printing) */}
                <Box sx={{
                    display: "flex",
                    width: "100%",
                    justifyContent: "space-between",
                    mb: 2,
                    '@media print': {
                        display: 'none',
                    },
                }}>
                    <Button
                        variant="contained"
                        onClick={onClose}
                        sx={{
                            width: "48%",
                            height: "40px",
                            backgroundColor: "#ff4444",
                            '&:hover': {
                                backgroundColor: "#dd3333",
                            }
                        }}
                    >
                        ยกเลิก
                    </Button>
                    <Button
                        variant="contained"
                        onClick={handlePrint}
                        sx={{
                            width: "48%",
                            height: "40px",
                            backgroundColor: "#1552F0",
                            '&:hover': {
                                backgroundColor: "#1a76b5",
                            }
                        }}
                    >
                        พิมพ์
                    </Button>
                    <SlipPrintSettings />
                </Box>

                {flags.editInModal && mayEdit && !headless && (
                    <Box className="no-print" sx={{ width: "100%", mb: 1.5, '@media print': { display: 'none' } }}>
                        <Button variant="outlined" color="warning" fullWidth onClick={() => (editing ? setEditing(false) : setAskPassword(true))} sx={{ height: 38 }}>
                            {editing ? "ปิดส่วนแก้ไข" : "แก้ไขข้อมูลบนสลีป (น้ำหนัก / จำนวนถาด / เวลา)"}
                        </Button>
                    </Box>
                )}
                <UnlockDialog open={askPassword} title="ใส่รหัสผ่านเพื่อแก้ไขข้อมูลบนสลีป" onClose={() => setAskPassword(false)}
                    onUnlocked={() => { setAskPassword(false); setEditing(true); }} />
                {editing && flags.editInModal && mayEdit && !headless && (
                    <SlipEditPanel
                        materials={((data?.materials && data.materials.length > 0) ? data.materials : [data]).map((m, i) => {
                            const h = coldHistory.find((x) => x.materialIndex === i) || coldHistory[i];
                            return { ...m, name: m.materialName || m.mat_name || m.mat, history: h?.history || [], history2: h?.history2 || [], rmit_date: h?.rmit_date ?? m.rmit_date };
                        })}
                        onSaved={(done) => setPatches((p) => {
                            const next = { ...p };
                            Object.entries(done).forEach(([id, ch]) => {
                                const shown = Object.fromEntries(Object.entries(ch).filter(([c]) => ["weight_RM", "tray_count", "withdraw_date", "cooked_date", "rmit_date"].includes(c)));
                                next[id] = { ...(next[id] || {}), ...shown };
                            });
                            return next;
                        })}
                    />
                )}

                {/* Header Section */}
                <Box sx={{
                    width: "100%",
                    mb: 1.5,
                    textAlign: 'center',
                    '@media print': {
                        marginBottom: '3px',
                    },
                }}>
                    <Typography variant="h6" sx={{
                        fontSize: fontSizes.header.screen,
                        fontWeight: "normal",
                        mb: 0.5,
                        '@media print': {
                            fontSize: fontSizes.header.print,
                            marginBottom: '2px',
                        },
                    }}>
                        ข้อมูลรถเข็นวัตถุดิบ
                    </Typography>


                    {/* License Plate and Location */}
                    <Box sx={{
                        display: "flex",
                        justifyContent: "center",
                        mb: 0.5,
                    }}>
                        <Box sx={{
                            border: "2px solid #000",
                            borderRadius: "6px",
                            overflow: "hidden",
                            display: "flex",
                            width: "100%",
                        }}>
                            <Box sx={{
                                flex: 1,
                                padding: "6px 4px",
                                textAlign: "center",
                                borderRight: "2px solid #000",
                                fontSize: "18px",
                                fontWeight: "normal",
                                '@media print': {
                                    fontSize: fontSizes.value.print,
                                    padding: '4px 2px',
                                },
                            }}>
                                ป้ายทะเบียน: {tro_id || "-"}
                            </Box>
                            <Box sx={{
                                flex: 1,
                                padding: "6px 4px",
                                textAlign: "center",
                                fontSize: "18px",
                                fontWeight: "normal",
                                '@media print': {
                                    fontSize: fontSizes.value.print,
                                    padding: '4px 2px',
                                },
                            }}>
                                สถานที่จัดส่ง: {Location === "บรรจุ" ? rmm_line_name || "-" : Location || "-"}
                            </Box>
                        </Box>
                    </Box>
                    {slipTitle && (
                        <Typography sx={{ fontWeight: 700, fontSize: "20px", mt: 0.5, '@media print': { fontSize: fontSizes.header.print, marginTop: '1px' } }}>{slipTitle}</Typography>
                    )}
                </Box>

                <Divider sx={{
                    width: "100%",
                    borderColor: "#ccc",
                    mb: 1.5,
                    '@media print': {
                        marginBottom: '3px',
                    },
                }} />

                {/* General Information Section */}
                <Box sx={{
                    width: "100%",
                    mb: 1.5,
                    backgroundColor: '#F5F8FF',
                    borderRadius: '4px',
                    padding: "6px 4px",
                    '@media print': {
                        padding: '4px 2px',
                        marginBottom: '3px',
                    },
                }}>
                    <Typography variant="subtitle1" sx={{
                        color: "#1552F0",
                        fontSize: fontSizes.section.screen,
                        mb: 0.5,
                        fontWeight: "normal",
                        '@media print': {
                            fontSize: fontSizes.section.print,
                            marginBottom: '2px',
                        },
                    }}>
                        ข้อมูลทั่วไป
                    </Typography>

                    <Box sx={{
                        display: "grid",
                        gridTemplateColumns: "1fr 1fr",
                        gap: gridGapScreen,
                        '@media print': {
                            gap: gridGapPrint,
                        },
                    }}>
                        <InfoItem label="พื้นที่จอด" value={slot_id} fontSizes={fontSizes} />
                        <InfoItem label="ผู้ดำเนินการ" value={operator} fontSizes={fontSizes} />
                        <InfoItem label="สถานะรถเข็น" value={rm_cold_status} fontSizes={fontSizes} />
                        <InfoItem label="สถานะวัตถุดิบ" value={rm_status} fontSizes={fontSizes} />
                    </Box>
                </Box>

                <Divider sx={{
                    width: "100%",
                    borderColor: "#ccc",
                    mb: 1.5,
                    '@media print': {
                        marginBottom: '3px',
                    },
                }} />

                {/* Loading indicator */}
                {isLoading && (
                    <Box sx={{ display: 'flex', justifyContent: 'center', my: 2 }}>
                        <CircularProgress size={24} />
                    </Box>
                )}

                {/* Materials List Section */}
                <Box sx={{
                    width: "100%",
                    mb: 0.5,
                }}>
                    <Typography variant="subtitle1" sx={{
                        color: "#1552F0",
                        fontSize: fontSizes.sectionMaterial.screen,
                        mb: 0.5,
                        fontWeight: "normal",
                        '@media print': {
                            fontSize: fontSizes.sectionMaterial.print,
                            marginBottom: '2px',
                        },
                    }}>
                        รายการวัตถุดิบในรถเข็น
                    </Typography>

                    {materials && materials.length > 0 ? (
                        materials.map((item, index) => {
                            const historyData = coldHistory.find(
                                hist => hist.materialIndex === index
                            );

                            const materialHistory = historyData?.history || [];
                            const materialHistory2 = historyData?.history2 || [];
                            const qcDate = historyData?.qc_date;
                            const reworkDate = historyData?.rework_date;
                            const reworkTime = historyData?.rework_time;
                            const mixTime = historyData?.mix_time;
                            const coldToPackTime = historyData?.cold_to_pack_time;
                            const coldToPack = historyData?.cold_to_pack;

                            return (
                                <MaterialItem
                                    key={index}
                                    index={index}
                                    item={{
                                        ...item,
                                        rmit_date: historyData?.rmit_date,
                                        come_cold_date_latest: historyData?.come_cold_date_latest,
                                        mix_time: mixTime,
                                        cold_to_pack_time: coldToPackTime,
                                        cold_to_pack: coldToPack,
                                        remark: historyData?.remark,
                                        summary_withdraw_date: historyData?.summary_withdraw_date
                                    }}
                                    history={materialHistory}
                                    history2={materialHistory2}
                                    coldStays={historyData?.cold_stays}
                                    qcDate={qcDate}
                                    reworkDate={reworkDate}
                                    reworkTime={reworkTime}
                                    totalItems={materials.length}
                                    calculateDBS={calculateDBS}
                                    calculateDBSFromDate={calculateDBSFromDate}
                                    calculateDCS={calculateDCS}
                                    calculateCorrectedDBS={calculateCorrectedDBS}
                                    formatThaiDateTime={formatThaiDateTime}
                                    formatSpecialChars={formatSpecialChars}
                                    gridGapScreen={gridGapScreen}
                                    gridGapPrint={gridGapPrint}
                                    fontSizes={fontSizes}
                                    Location={Location}
                                    hideExit={hideExit}
                                    notFifo={flags.fifoNotice && notFifo.has(String(item.mapping_id))}
                                />
                            );
                        })

                    ) : (
                        <MaterialItem
                            index={0}
                            item={{
                                mapping_id: data?.mapping_id,
                                material_code,
                                materialName,
                                production,
                                batch,
                                batch_before,
                                mat,
                                levelEu: level_eu,
                                cooked_date: cooked_date,
                                come_cold_date: ComeColdDateTime,
                                mix_time: coldHistory[0]?.mix_time,
                                cold_to_pack_time: coldHistory[0]?.cold_to_pack_time,
                                cold_to_pack: coldHistory[0]?.cold_to_pack,
                                remark: coldHistory[0]?.remark,
                                summary_withdraw_date: coldHistory[0]?.summary_withdraw_date,
                                name_prod_edit_two: name_prod_edit_two,
                                name_prod_edit_three: name_prod_edit_three,
                                first_prod: first_prod,
                                two_prod: two_prod,
                                three_prod: three_prod

                            }}
                            history={coldHistory[0]?.history || []}
                            history2={coldHistory[0]?.history2 || []}
                            coldStays={coldHistory[0]?.cold_stays}
                            qcDate={coldHistory[0]?.qc_date}
                            reworkDate={coldHistory[0]?.rework_date}
                            reworkTime={coldHistory[0]?.rework_time}
                            totalItems={1}
                            calculateDBS={calculateDBS}
                            calculateDBSFromDate={calculateDBSFromDate}
                            calculateDCS={calculateDCS}
                            calculateCorrectedDBS={calculateCorrectedDBS}
                            formatThaiDateTime={formatThaiDateTime}
                            formatSpecialChars={formatSpecialChars}
                            gridGapScreen={gridGapScreen}
                            gridGapPrint={gridGapPrint}
                            fontSizes={fontSizes}
                            Location={Location}
                            hideExit={hideExit}
                        />
                    )}
                </Box>
            </Box>
    );

    if (headless) {
        // off screen, no dialog (no focus trap / scroll lock on the page the user is working in); same classes as the dialog paper so the styles match
        return open ? <Paper ref={paperRef} className="MuiDialog-paper" elevation={0} sx={{ ...paperSx, flexDirection: 'column', borderRadius: 0 }}>{slipBody}</Paper> : null;
    }

    return (
        <Dialog
            PaperProps={{ ref: paperRef }}
            open={open}
            onClose={(e, reason) => {
                if (reason === 'backdropClick') return;
                onClose();
            }}
            sx={{ '& .MuiDialog-paper': paperSx }}
        >
            {slipBody}
        </Dialog>
    );
};

const MaterialItem = ({
    index,
    item,
    history,
    history2,
    coldStays,
    qcDate,
    reworkDate,
    reworkTime,
    totalItems,
    calculateDBS,
    calculateDCS,
    calculateCorrectedDBS,
    formatThaiDateTime,
    formatSpecialChars,
    gridGapScreen,
    gridGapPrint,
    fontSizes,
    Location,
    calculateDBSFromDate,
    hideExit,
    notFifo
}) => {
    // รอบห้องเย็นใหญ่บนสลีป: เวลาที่พิมพ์ตอนใส่รถเข็น (ถ้ามี) ต่อด้วยรอบที่ระบบบันทึกจริง (Layout/coldTimes.js)
    const bigRoom = withTypedRounds(history2, useTypedColdTimes(item.mapping_id));
    const generateQRValue = () => {
        return [
            item.material_code || "-",
            item.batch || "-",
            item.batch_before || "-",
            item.mapping_id || "-",
            item.weight_RM || "-",
            "kg",
            "PFCM"
        ].join(" | ");
    };
    const calculatePackagingDeadline = (history, mix_time, rework_time, cold_to_pack_time, cold_to_pack) => {
        if (!history || history.length === 0) {
            return { start: null, end: null, timeAllowed: null, timeAllowedLabel: null, isExpired: false };
        }

        // Find the latest out_date from history
        let latestOutDate = null;
        const sortedHistory = [...history].sort((a, b) => b.round - a.round);

        for (const entry of sortedHistory) {
            if (entry.out_date) {
                latestOutDate = entry.out_date;
                break;
            }
        }

        if (!latestOutDate) {
            return { start: null, end: null, timeAllowed: null, timeAllowedLabel: null, isExpired: false };
        }

        // Determine which time to use according to priority
        let timeAllowed = null;
        let timeAllowedLabel = "";

        // Priority 1: mix_time
        if (mix_time !== null && mix_time !== undefined && mix_time !== "") {
            timeAllowed = mix_time;
            timeAllowedLabel = "mix_time";
        }
        // Priority 2: rework_time
        else if (rework_time !== null && rework_time !== undefined && rework_time !== "") {
            timeAllowed = rework_time;
            timeAllowedLabel = "rework_time";
        }
        // Priority 3: cold_to_pack_time
        else if (cold_to_pack_time !== null && cold_to_pack_time !== undefined && cold_to_pack_time !== "") {
            timeAllowed = cold_to_pack_time;
            timeAllowedLabel = "cold_to_pack_time";
        }
        // Priority 4: cold_to_pack
        else if (cold_to_pack !== null && cold_to_pack !== undefined && cold_to_pack !== "") {
            timeAllowed = cold_to_pack;
            timeAllowedLabel = "cold_to_pack";
        }

        // If no valid time found, return null
        if (timeAllowed === null) {
            return {
                start: latestOutDate,
                end: null,
                timeAllowed: null,
                timeAllowedLabel: null,
                isExpired: false
            };
        }

        // Check if time is negative (already expired)
        let isExpired = false;
        if (typeof timeAllowed === 'string' && timeAllowed.startsWith('-')) {
            isExpired = true;
            timeAllowed = timeAllowed.substring(1); // Remove the negative sign
        } else if (typeof timeAllowed === 'number' && timeAllowed < 0) {
            isExpired = true;
            timeAllowed = Math.abs(timeAllowed);
        }

        // Convert timeAllowed to minutes
        let totalMinutes = 0;
        try {
            // Handle string format (e.g., "1.30" or "-1.25")
            if (typeof timeAllowed === 'string') {
                const parts = timeAllowed.split('.');
                const hours = parseInt(parts[0]) || 0;
                const minutes = parts.length > 1 ? parseInt(parts[1]) : 0;
                totalMinutes = hours * 60 + minutes;
            }
            // Handle number format (e.g., 1.5 or -1.25)
            else if (typeof timeAllowed === 'number') {
                const hours = Math.floor(timeAllowed);
                const minutes = Math.round((timeAllowed - hours) * 100);
                totalMinutes = hours * 60 + minutes;
            }
        } catch (error) {
            console.error("Error calculating time:", error);
            return {
                start: latestOutDate,
                end: null,
                timeAllowed: timeAllowed,
                timeAllowedLabel: timeAllowedLabel,
                isExpired: isExpired
            };
        }

        // Calculate end date
        const startDate = new Date(latestOutDate);
        const endDate = new Date(startDate.getTime() + totalMinutes * 60 * 1000);

        return {
            start: latestOutDate,
            end: endDate.toISOString(),
            timeAllowed: timeAllowed,
            timeAllowedLabel: timeAllowedLabel,
            isExpired: isExpired
        };
    };

    // Format time value for display
    const formatTimeAllowed = (timeValue, isExpired = false) => {
        if (timeValue === null || timeValue === undefined) return "-";

        try {
            const timeString = timeValue.toString();
            const parts = timeString.split('.');
            const hours = parseInt(parts[0]);
            const minutes = parts.length > 1 ? parseInt(parts[1]) : 0;

            if (hours > 0) {
                return `${isExpired ? 'เลยกำหนดมาแล้ว ' : ''}${hours} ชม. ${minutes} นาที`;
            } else {
                return `${isExpired ? 'เลยกำหนดมาแล้ว ' : ''}${minutes} นาที`;
            }
        } catch (error) {
            console.error("Error formatting time allowed:", error);
            return "-";
        }
    };

    // Get packaging deadline data
    const deadlineInfo = calculatePackagingDeadline(
        history,
        item.mix_time,
        reworkTime,
        item.cold_to_pack_time,
        item.cold_to_pack
    );

    return (
        <Box sx={{
            mb: 1.5,
            pb: 0.5,
            borderBottom: index < totalItems - 1 ? '1px dashed #ccc' : 'none',
            '@media print': {
                marginBottom: '3px',
                paddingBottom: '2px',
            },
        }}>
            <Typography variant="subtitle2" sx={{
                fontSize: fontSizes.materialTitle.screen,
                mb: 0.5,
                fontWeight: "normal",
                '@media print': {
                    fontSize: fontSizes.materialTitle.print,
                    marginBottom: '1px',
                    marginTop: '5px'
                },
            }}>
                วัตถุดิบที่ {index + 1}
            </Typography>

            <Box sx={{ mb: 0.5, '@media print': { marginBottom: '1px' } }}>
                <InlineInfoItem
                    label="รายการ"
                    value={item.mapping_id != null ? String(item.mapping_id) : "ไม่มีข้อมูล"}
                    fontSizes={fontSizes}
                />
            </Box>
            <FlowNoValue mappingId={item.mapping_id}>{(no, notes) => (
                <>
                    <Box sx={{ mb: 0.5, '@media print': { marginBottom: '1px' } }}>
                        <InlineInfoItem label="เลขรายการ Paste" value={no} fontSizes={fontSizes} />
                    </Box>
                    {notes.map((n) => (
                        <Box key={n.value} sx={{ mb: 0.5, '@media print': { marginBottom: '1px' } }}>
                            <InlineInfoItem label={n.label} value={n.value} fontSizes={fontSizes} />
                        </Box>
                    ))}
                </>
            )}</FlowNoValue>

            <Box sx={{
                ml: 0.5,
                '@media print': {
                    marginLeft: '1px',
                },
            }}>
                {/* Row 1 - Batch and Level EU */}
                <Box sx={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gap: gridGapScreen,
                    mb: 0.5,
                    '@media print': {
                        gap: gridGapPrint,
                        marginBottom: '1px',
                    },
                }}>
                    <InfoItem label="Batch ป้าย Tag " value={item.batch_before} fontSizes={fontSizes} />

                    <InfoItem label="Batch หลังเตรียม " value={item.batch} fontSizes={fontSizes} />
                </Box>
                <Box sx={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gap: gridGapScreen,
                    mb: 0.5,
                    '@media print': {
                        gap: gridGapPrint,
                        marginBottom: '1px',
                    },
                }}>
                    <InfoItem label="Level EU" value={item.levelEu} fontSizes={fontSizes} />
                </Box>

                <Box sx={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gap: gridGapScreen,
                    mb: 0.5,
                    '@media print': {
                        gap: gridGapPrint,
                        marginBottom: '1px',
                    },
                }}>
                    <InfoItem label="ชื่อวัตถุดิบ" value={item.materialName} fontSizes={fontSizes} />
                    <InfoItem label="แผนการผลิต" value={item.production} fontSizes={fontSizes} />
                </Box>

                <Box sx={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gap: gridGapScreen,
                    mb: 0.5,
                    '@media print': {
                        gap: gridGapPrint,
                        marginBottom: '1px',
                    },
                }}>
                    <InfoItem label="น้ำหนักวัตถุดิบ" value={item.weight_RM} fontSizes={fontSizes} />
                    <InfoItem label="จำนวนถาด" value={item.tray_count} fontSizes={fontSizes} />
                </Box>

                  {/* เวลายัด / อบ / เริ่มกด (Stuff Chunk) ต่อจากแถวจำนวนถาด — แสดงเมื่อมีข้อมูล */}
                  <Box sx={{ mb: 0.5, fontSize: fontSizes.value.screen, '@media print': { marginBottom: '1px', fontSize: fontSizes.value.print } }}>
                    <StuffChunkLines mappingId={item.mapping_id} mat={item.material_code || item.mat} batch={item.batch} />
                  </Box>

                {/* Time Information */}
                <Box sx={{
                    mb: 0.5,
                    mt: 1,
                    '@media print': {
                        marginTop: '5px',
                        marginBottom: '1px',
                    },
                }}>

                    {/* Row - เวลาต้มเสร็จ/อบเสร็จ */}
                    <Box sx={{
                        mb: 0.5,
                        '@media print': {
                            marginBottom: '1px',
                        },
                    }}>
                        <InlineInfoItem
                            label="เวลาเบิกจากห้องเย็นใหญ่"
                            value={item.withdraw_date ? formatThaiDateTime(item.withdraw_date) + " น." : "-"}
                            fontSizes={fontSizes}
                        />
                    </Box>

                    <Box sx={{
                        mb: 0.5,
                        '@media print': {
                            marginBottom: '1px',
                        },
                    }}>
                        <InlineInfoItem
                            label="วันที่สรุปเบิก"
                            value={item.summary_withdraw_date || "-"}
                            fontSizes={fontSizes}
                        />
                    </Box>

                    {/* Cooking/Processing Time */}
                    <Box sx={{
                        mb: 0.5,
                        '@media print': {
                            marginBottom: '1px',
                        },
                    }}>
                        <InlineInfoItem
                            label="เวลาต้มเสร็จ/อบเสร็จ"
                            value={item.cooked_date ? formatThaiDateTime(item.cooked_date) + " น." : "-"}
                            fontSizes={fontSizes}
                        />
                    </Box>

                    {/* Preparation Time */}
                    <Box sx={{
                        mb: 0.5,
                        '@media print': {
                            marginBottom: '1px',
                        },
                    }}>
                        <InlineInfoItem
                            label="เวลาเตรียมเสร็จ"
                            value={item.rmit_date ? formatThaiDateTime(item.rmit_date) + " น." : "-"}
                            fontSizes={fontSizes}
                        />
                    </Box>

                    {/* DBS - Time from cooking to cold storage */}
                    {item.rmit_date && item.come_cold_date_latest && (
                        <Box sx={{
                            mb: 2,
                            '@media print': {
                                marginTop: '1px',
                                marginBottom: '6px',
                                paddingTop: '1px',
                            },
                        }}>
                            <InlineInfoItem
                                label="DBS เตรียม - เข้าห้องเย็น (ช่วงที่ 1) "
                                value={calculateDBSFromDate(
                                    item.rmit_date,
                                    item.come_cold_date_latest
                                )}
                                fontSizes={fontSizes}
                            />



                            {/* Rework Information */}
                            {reworkTime && (
                                <Box sx={{
                                    mb: 0.5,
                                    '@media print': {
                                        marginBottom: '1px',
                                    },
                                }}>
                                    <InlineInfoItem
                                        label="วันที่เวลาแก้ไข"
                                        value={reworkDate ? formatThaiDateTime(reworkDate) + " น." : "-"}
                                        fontSizes={fontSizes}
                                    />
                                    <InlineInfoItem
                                        label="DBS เตรียม - เข้าห้องเย็น (วัตถุดิบแก้ไข) "
                                        value={qcDate ? calculateCorrectedDBS(qcDate) || "-" : "-"}
                                        fontSizes={fontSizes}
                                    />
                                </Box>
                            )}
                        </Box>
                    )}
                </Box>

                {/* Cold Storage History - ชุดที่ 1 (เข้าออกห้องเย็น1) */}
                {history && history.length > 0 ? (
                    history.map((entry, idx) => (
                        <Box key={idx} sx={{
                            mb: 1,
                            py: 0.5,
                            borderTop: idx > 0 ? '1px dotted #eee' : 'none',
                            '@media print': {
                                marginBottom: '2px',
                                paddingTop: '1px',
                                paddingBottom: '1px',
                            },
                        }}>
                            <Box sx={{
                                mb: 0.5,
                                '@media print': {
                                    marginBottom: '1px',
                                },
                            }}>
                                <InlineInfoItem
                                    label={`เวลาเข้า PF${history.length > 1 ? ` (รอบ ${entry.round})` : ''}`}
                                    value={entry.come_date ? formatThaiDateTime(entry.come_date) + " น." : "-"}
                                    fontSizes={fontSizes}
                                />
                            </Box>

                            {!hideExit && entry.out_date && (
                                <Box sx={{
                                    mb: 0.5,
                                    '@media print': {
                                        marginBottom: '1px',
                                    },
                                }}>
                                    <InlineInfoItem
                                        label={`เวลาออก PF${history.length > 1 ? ` (รอบ ${entry.round})` : ''}`}
                                        value={formatThaiDateTime(entry.out_date) + " น."}
                                        fontSizes={fontSizes}
                                    />
                                </Box>
                            )}

                            {entry.come_date && entry.out_date && (
                                <Box sx={{
                                    mb: 0.5,
                                    '@media print': {
                                        marginBottom: '1px',
                                    },
                                }}>
                                    <InlineInfoItem
                                        label={`DCS PF ${history.length > 1 ? `รอบ ${entry.round}` : ''}`}
                                        value={calculateDCS(entry.come_date, entry.out_date) || "-"}
                                        fontSizes={fontSizes}
                                    />
                                </Box>
                            )}
                        </Box>
                    ))
                ) : (
                    <Box sx={{
                        mb: 0.5,
                        '@media print': {
                            marginBottom: '1px',
                        },
                    }}>
                        <InlineInfoItem
                            label="เวลาเข้า PF"
                            value={item.come_cold_date ? formatThaiDateTime(item.come_cold_date) + " น." : "-"}
                            fontSizes={fontSizes}
                        />
                    </Box>
                )}

                {/* Cold Storage History - ชุดที่ 2 (เข้าออกห้องเย็นใหญ่) — แสดงเฉพาะเมื่อมีข้อมูล */}
                {bigRoom.length > 0 && (
                    <Box sx={{
                        mt: 1,
                        mb: 1,
                        borderLeft: '3px solid #1552F0',
                        borderRadius: '4px',
                        backgroundColor: '#F5F8FF',
                        padding: '6px 8px',
                        '@media print': {
                            marginTop: '3px',
                            marginBottom: '3px',
                            padding: '3px 5px',
                            borderLeft: '2px solid #1552F0',
                        },
                    }}>
                        <Typography variant="caption" sx={{
                            color: '#1552F0',
                            fontSize: fontSizes.label.screen,
                            fontWeight: 'bold',
                            display: 'block',
                            mb: 0.5,
                            '@media print': { fontSize: fontSizes.label.print, marginBottom: '2px' },
                        }}>
                            ห้องเย็นใหญ่
                        </Typography>
                        {bigRoom.map((entry, idx) => (
                            <Box key={`h2-${idx}`} sx={{
                                mb: 0.5,
                                pt: idx > 0 ? 0.5 : 0,
                                borderTop: idx > 0 ? '1px dotted #ccc' : 'none',
                                '@media print': { marginBottom: '2px', paddingTop: idx > 0 ? '2px' : 0 },
                            }}>
                                <InlineInfoItem
                                    label={`เข้าห้องเย็นใหญ่${bigRoom.length > 1 ? ` (รอบ ${entry.round})` : ''}`}
                                    value={entry.come_date ? formatThaiDateTime(entry.come_date) + " น." : "-"}
                                    fontSizes={fontSizes}
                                />
                                {(!hideExit || entry.typed) && (
                                    <InlineInfoItem
                                        label={`ออกห้องเย็นใหญ่${bigRoom.length > 1 ? ` (รอบ ${entry.round})` : ''}`}
                                        value={entry.out_date ? formatThaiDateTime(entry.out_date) + " น." : "-"}
                                        fontSizes={fontSizes}
                                    />
                                )}
                                {entry.come_date && entry.out_date && (() => {
                                    // time in a room that does not count Delay (temp < -18) is not DCS: same rule as DBS2 (Layout/ColdStaySlip.jsx)
                                    const dcs = roundDcs(entry.come_date, entry.out_date, coldStays);
                                    return (
                                        <>
                                            <InlineInfoItem
                                                label={`DCS ห้องเย็นใหญ่${bigRoom.length > 1 ? ` รอบ ${entry.round}` : ''}`}
                                                value={dcs.text || calculateDCS(entry.come_date, entry.out_date) || "-"}
                                                fontSizes={fontSizes}
                                            />
                                            {dcs.skip > 0 && <InlineInfoItem label="ไม่นับ Delay (ห้อง temp < -18)" value={`${dcs.skip} นาที`} fontSizes={fontSizes} />}
                                        </>
                                    );
                                })()}
                            </Box>
                        ))}
                    </Box>
                )}

                {/* ห้องที่จอดจริง ตามเวลา + การย้ายห้อง (บันทึกตั้งแต่มีตาราง ColdRoomStay) */}
                <ColdStaySlip coldStays={coldStays} fontSizes={fontSizes} Item={InlineInfoItem} stillIn={hideExit} />


                {item.name_edit_prod_two && item.name_edit_prod_two !== "-" && (
                    <>
                        <Typography variant="subtitle2" sx={{
                            fontSize: fontSizes.value.screen,
                            mb: 0.5,
                            fontWeight: "normal",
                            '@media print': {
                                fontSize: fontSizes.materialTitle.print,
                                marginBottom: '1px',
                                marginTop: '5px'
                            },
                        }}>
                            ประวัติการแก้ไขแผนผลิต
                        </Typography>

                        <Box sx={{
                            mb: 0.5,
                            fontSize: fontSizes.value.screen,
                            '@media print': {
                                marginBottom: '1px',
                                fontSize: fontSizes.value.print,
                            },
                        }}>
                            <span style={{ color: '#666' }}>แผนการผลิต ครั้งที่ 1:</span> {item.first_prod || '-'}
                        </Box>
                        <Box sx={{
                            mb: 0.5,
                            fontSize: fontSizes.value.screen,
                            '@media print': {
                                marginBottom: '1px',
                                fontSize: fontSizes.value.print,
                            },
                        }}>
                            <span style={{ color: '#666' }}>แผนการผลิต ครั้งที่ 2:</span> {item.two_prod || '-'}
                        </Box>
                        <Box sx={{
                            mb: 0.5,
                            fontSize: fontSizes.value.screen,
                            '@media print': {
                                marginBottom: '1px',
                                fontSize: fontSizes.value.print,
                            },
                        }}>
                            <span style={{ color: '#666' }}>ชื่อผู้อนุมัติ ครั้งที่ 2:</span> {item.name_edit_prod_two}
                        </Box>

                        {item.three_prod && (
                            <>
                                <Box sx={{
                                    mb: 0.5,
                                    fontSize: fontSizes.value.screen,
                                    '@media print': {
                                        marginBottom: '1px',
                                        fontSize: fontSizes.value.print,
                                    },
                                }}>
                                    <span style={{ color: '#666' }}>แผนการผลิต ครั้งที่ 3:</span> {item.three_prod || '-'}
                                </Box>

                                <Box sx={{
                                    mb: 0.5,
                                    fontSize: fontSizes.value.screen,
                                    '@media print': {
                                        marginBottom: '1px',
                                        fontSize: fontSizes.value.print,
                                    },
                                }}>
                                    <span style={{ color: '#666' }}>ชื่อผู้อนุมัติ ครั้งที่ 3:</span> {item.name_edit_prod_three}
                                </Box>
                            </>
                        )}


                    </>
                )}

                {/* Quality Check Information */}
                <Box sx={{
                    mb: 0.5,
                    fontSize: fontSizes.value.screen,
                    '@media print': {
                        marginBottom: '1px',
                        fontSize: fontSizes.value.print,
                    },
                }}>

                    <span style={{ color: '#666' }}>Sensory Check:</span> {item.qccheck || '-'}
                    {item.sq_acceptance === true && item.sq_remark && (
                        <span style={{ marginLeft: '4px', wordBreak: 'break-word', whiteSpace: 'pre-line' }}>
                            || <span style={{ color: '#666' }}>ยอมรับพิเศษ หมายเหตุ Sensory:</span> {item.sq_remark}
                        </span>
                    )}
                    {item.sq_remark && item.sq_acceptance !== true && (
                        <span style={{ marginLeft: '4px', wordBreak: 'break-word', whiteSpace: 'pre-line' }}>
                            || <span style={{ color: '#666' }}>หมายเหตุ Sensory:</span> {item.sq_remark}
                        </span>
                    )}
                </Box>
                <Box sx={{
                    mb: 0.5,
                    fontSize: fontSizes.value.screen,
                    wordBreak: 'break-word',
                    whiteSpace: 'pre-line',
                    '@media print': {
                        marginBottom: '1px',
                        fontSize: fontSizes.value.print,
                    },
                }}>
                    <span style={{ color: '#666' }}>MD Check:</span> {item.mdcheck || '-'}&nbsp;||&nbsp;
                    <span style={{ color: '#666' }}>หมายเหตุ MD:</span> {item.md_remark || '-'}
                </Box>
                <Box sx={{
                    mb: 0.5,
                    fontSize: fontSizes.value.screen,
                    '@media print': {
                        marginBottom: '1px',
                        fontSize: fontSizes.value.print,
                    },
                }}>
                    <span style={{ color: '#666' }}>Defect Check:</span> {item.defectcheck || '-'}
                    {item.defect_acceptance === true && item.defect_remark && (
                        <span style={{ marginLeft: '4px', wordBreak: 'break-word', whiteSpace: 'pre-line' }}>
                            || <span style={{ color: '#666' }}>ยอมรับพิเศษ หมายเหตุ Defect:</span> {item.defect_remark}
                        </span>
                    )}
                    {item.defect_remark && item.defect_acceptance !== true && (
                        <span style={{ marginLeft: '4px', wordBreak: 'break-word', whiteSpace: 'pre-line' }}>
                            || <span style={{ color: '#666' }}>หมายเหตุ Defect:</span> {item.defect_remark}
                        </span>
                    )}
                </Box>
                {/* QC "หมายเหตุทั่วไป" (QC check dialog of /qualitycontrol/Sheet): only when QC typed one */}
                {item.general_remark && String(item.general_remark).trim() && (
                    <Box sx={{
                        mb: 0.5,
                        fontSize: fontSizes.value.screen,
                        wordBreak: 'break-word',
                        whiteSpace: 'pre-line',
                        '@media print': {
                            marginBottom: '1px',
                            fontSize: fontSizes.value.print,
                        },
                    }}>
                        <span style={{ color: '#666' }}>หมายเหตุทั่วไป (QC):</span> {String(item.general_remark).trim()}
                    </Box>
                )}

                {(item.qccheck_cold || item.receiver_qc_cold || item.approver) && (
                    <>
                        <Typography variant="subtitle2" sx={{
                            fontSize: fontSizes.value.screen,
                            mb: 0.5,
                            fontWeight: "normal",
                            '@media print': {
                                fontSize: fontSizes.materialTitle.print,
                                marginBottom: '1px',
                                marginTop: '5px'
                            },
                        }}>
                            การตรวจสอบ Sensory ในห้องเย็น
                        </Typography>

                        {item.qccheck_cold && (
                            <Box sx={{
                                mb: 0.5,
                                fontSize: fontSizes.value.screen,
                                '@media print': {
                                    marginBottom: '5px',
                                    fontSize: fontSizes.value.print,
                                },
                            }}>
                                <span style={{ color: '#666', wordBreak: 'break-word', whiteSpace: 'pre-line' }}>ผลการตรวจสอบ Sensory ที่เช็คในห้องเย็น :</span> {item.qccheck_cold}
                            </Box>
                        )}

                        {item.remark_rework_cold && (
                            <Box sx={{
                                mb: 0.5,
                                fontSize: fontSizes.value.screen,
                                '@media print': {
                                    marginBottom: '5px',
                                    fontSize: fontSizes.value.print,
                                },
                            }}>
                                <span style={{ color: '#666', wordBreak: 'break-word', whiteSpace: 'pre-line' }}>หมายเหตุที่ไม่ผ่าน :</span> {item.remark_rework_cold}
                            </Box>
                        )}

                        {item.receiver_qc_cold && (
                            <Box sx={{
                                mb: 0.5,
                                fontSize: fontSizes.value.screen,
                                '@media print': {
                                    marginBottom: '5px',
                                    fontSize: fontSizes.value.print,
                                },
                            }}>
                                <span style={{ color: '#666', wordBreak: 'break-word', whiteSpace: 'pre-line' }}>ผู้ตรวจ :</span> {item.receiver_qc_cold}
                            </Box>
                        )}

                        {item.approver && (
                            <Box sx={{
                                mb: 0.5,
                                fontSize: fontSizes.value.screen,
                                '@media print': {
                                    marginBottom: '5px',
                                    fontSize: fontSizes.value.print,
                                },
                            }}>
                                <span style={{ color: '#666', wordBreak: 'break-word', whiteSpace: 'pre-line' }}>ผู้อนุมัติ :</span> {item.approver}
                            </Box>
                        )}
                    </>


                )}

                {item.remark_rework && (
                    <Box sx={{
                        mb: 0.5,
                        fontSize: fontSizes.value.screen,
                        '@media print': {
                            marginBottom: '5px',
                            fontSize: fontSizes.value.print,
                        },
                    }}>
                        <span style={{ color: '#666', wordBreak: 'break-word', whiteSpace: 'pre-line' }}>หมายเหตุแก้ไข-บรรจุ :</span> {item.remark_rework}
                    </Box>
                )}

                {item.edit_rework && (
                    <Box sx={{
                        mb: 0.5,
                        fontSize: fontSizes.value.screen,
                        '@media print': {
                            marginBottom: '5px',
                            fontSize: fontSizes.value.print,
                        },
                    }}>
                        <span style={{ color: '#666', wordBreak: 'break-word', whiteSpace: 'pre-line' }}>ประวัติการแก้ไข :</span> {item.edit_rework}
                    </Box>
                )}
                {item.remark && (
                    <Box sx={{
                        mb: 0.5,
                        mt: 1,
                        fontSize: fontSizes.value.screen,
                        padding: '8px',
                        backgroundColor: '#fff8e1',
                        borderRadius: '4px',
                        border: '1px dashed #f0cb4d',
                        wordBreak: 'break-word',
                        whiteSpace: 'pre-line',
                        '@media print': {
                            marginBottom: '3px',
                            marginTop: '4px',
                            padding: '4px',
                            fontSize: fontSizes.value.print,
                            border: '1px dashed #999',
                        },
                    }}>
                        <span style={{ color: '#666', fontWeight: 'bold' }}>Remark จากห้องเย็นใหญ่: </span>
                        {item.remark}
                    </Box>
                )}


            </Box>

            {item.prepare_mor_night && (
                <Box sx={{
                    mb: 0.5,
                    fontSize: fontSizes.value.screen,
                    '@media print': {
                        marginBottom: '1px',
                        fontSize: fontSizes.value.print,
                    },
                }}>
                    <span style={{ color: '#666' }}>เตรียมงานให้กะ:</span> {item.prepare_mor_night}
                </Box>
            )}
            <Box sx={{ mb: 0.5, fontSize: fontSizes.value.screen, '@media print': { fontSize: fontSizes.value.print } }}>
                <RemarkCsLine mappingId={item.mapping_id} mat={item.material_code || item.mat} batch={item.batch} stuffChunk={false} />
            </Box>
            {/* Comment Box — กล่องสำหรับเขียนหมายเหตุหน้างาน */}
            <Box sx={{
                mt: 1.5,
                mb: 1,
                '@media print': { marginTop: '6px', marginBottom: '4px' },
            }}>
                <Typography variant="caption" sx={{
                    color: '#666',
                    fontSize: fontSizes.label.screen,
                    display: 'block',
                    mb: 0.5,
                    '@media print': { fontSize: fontSizes.label.print, marginBottom: '2px' },
                }}>
                    หมายเหตุ / Comment
                </Typography>
                <Box sx={{
                    border: '1px solid #000',
                    borderRadius: '4px',
                    minHeight: '56px',
                    padding: '6px 8px',
                    backgroundColor: '#fafafa',
                    '@media print': {
                        minHeight: '48px',
                        padding: '4px 6px',
                        backgroundColor: '#fff',
                    },
                }} />
            </Box>

            {/* QR Code per material */}
            <Box
                sx={{
                    marginTop: "20px",
                    display: "flex",
                    justifyContent: "center",
                    alignItems: "center",
                    flexDirection: "column",
                    paddingBottom: "10px",
                    '@media print': {
                        marginTop: '5px',
                        paddingBottom: '5px',
                    },
                }}
            >
                {notFifo && (
                    <Box sx={{
                        border: "2px solid #000", borderRadius: "4px", px: 1.5, py: 0.25, mb: 1, fontWeight: 700, fontSize: "20px", color: "#000",
                        '@media print': { fontSize: '16px', marginBottom: '4px' },
                    }}>
                        จ่ายไม่ FIFO
                    </Box>
                )}
                <QRCodeCanvas
                    value={generateQRValue()}
                    size={200}
                    level="M"
                />

            </Box>
        </Box>
    );
};

const InlineInfoItem = ({ label, value, fontSizes }) => (
    <Box sx={{
        display: 'flex',
        flexDirection: 'row',
        alignItems: 'center',
        flexWrap: 'wrap',
        '@media print': {
            marginBottom: '6px',
        },
    }}>
        <Typography variant="caption" sx={{
            color: "#666",
            fontSize: fontSizes.label.screen,
            lineHeight: 1.5,
            marginRight: '4px',
            '@media print': {
                fontSize: fontSizes.label.print,
                lineHeight: 1.3,
            },
        }}>
            {label}:
        </Typography>
        <Typography variant="body2" sx={{
            color: "#000",
            fontSize: fontSizes.value.screen,
            lineHeight: 1.5,
            fontWeight: 300,
            wordBreak: "break-word",
            '@media print': {
                fontSize: fontSizes.value.print,
                lineHeight: 1.3,
            },
        }}>
            {value || "-"}
        </Typography>
    </Box>
);

const InfoItem = ({ label, value, fontSizes }) => (
    <Box>
        <Typography variant="caption" sx={{
            color: "#666",
            fontSize: fontSizes.label.screen,
            lineHeight: 1.5,
            display: 'block',
            '@media print': {
                fontSize: fontSizes.label.print,
                lineHeight: 1.3,
            },
        }}>
            {label}
        </Typography>
        <Typography variant="body2" sx={{
            color: "#000",
            fontSize: fontSizes.value.screen,
            lineHeight: 1.5,
            fontWeight: 300,
            wordBreak: "break-word",
            '@media print': {
                fontSize: fontSizes.value.print,
                lineHeight: 1.3,
            },
        }}>
            {value || "-"}
        </Typography>
    </Box>
);

export default PrintModal;