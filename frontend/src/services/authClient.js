// ส่ง token ยืนยันตัวตนไปกับ "ทุก" request ที่เรียก API ของระบบ (axios ทั้งตัวหลักและ axios.create + fetch ที่โค้ดเดิมใช้ ~245 จุด) โดยไม่ต้องแก้ทีละหน้า
//  - เก็บ token ไว้ใน localStorage "auth_token" (ได้จาก POST /api/login) — logout / เปิดหน้า login จะถูกล้างพร้อมข้อมูลผู้ใช้อื่น (clearUserLocalStorage)
//  - ส่งเฉพาะไปที่ API ของเรา (VITE_API_URL) ไม่ส่งให้โดเมนอื่น เช่น print agent
//  - server ตอบ 401 (ไม่มี token / หมดอายุ) → ล้างข้อมูลผู้ใช้แล้วกลับหน้า login
//  - token ใกล้หมดอายุ → ต่ออายุอัตโนมัติ (ต่อเนื่องได้ไม่เกิน 7 วัน)
//  - Socket.IO: ทุก socket (187 จุดที่เรียก io(...) เอง) ส่ง token ใน auth.token ตอนเชื่อมต่อ โดยไม่ต้องแก้ทีละไฟล์
//  - เปิดเว็บด้วยบัญชีที่ login ไว้ก่อนมีระบบ token (มีข้อมูลผู้ใช้แต่ไม่มี token) → พาไป login ใหม่ทันที เพื่อให้ได้ token ก่อนระบบเริ่มบังคับ
import axios from "axios";
import { Socket } from "socket.io-client";
import { clearUserLocalStorage } from "./localStorageUtil";

const API_URL = import.meta.env.VITE_API_URL || "";
export const TOKEN_KEY = "auth_token";
export const UNLOCK_KEY = "sheetSettingUnlockToken"; // ใบอนุญาตปลดล็อกหน้า Setting (sessionStorage = เฉพาะแท็บนี้)
export const COLD_TIME_UNLOCK_KEY = "coldTimeUnlockToken"; // ใบอนุญาตกรอกเวลาเข้าห้องเย็นใหญ่ในฟอร์ม "ใส่รถเข็น" จุดเดียว (รหัสแยกจากหน้า Setting)
const PUBLIC_PAGES = ["/", "/login", "/signup", "/forgot-password", "/logout"];

export const getToken = () => { try { return localStorage.getItem(TOKEN_KEY); } catch { return null; } };
export const setToken = (token) => { try { if (token) localStorage.setItem(TOKEN_KEY, token); else localStorage.removeItem(TOKEN_KEY); } catch (err) { console.error("[auth] token store error:", err.message); } };
export const getUnlockToken = (key = UNLOCK_KEY) => { try { return sessionStorage.getItem(key); } catch { return null; } };
export const setUnlockToken = (token, key = UNLOCK_KEY) => { try { if (token) sessionStorage.setItem(key, token); else sessionStorage.removeItem(key); } catch (err) { console.error("[auth] unlock store error:", err.message); } };

/** วันหมดอายุ (ms) ของ token — อ่านจาก payload เพื่อดูเฉยๆ (การตรวจจริงทำที่ server) */
export const tokenExpiresAt = (token) => {
  try {
    const part = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const payload = JSON.parse(atob(part.padEnd(Math.ceil(part.length / 4) * 4, "=")));
    return typeof payload.exp === "number" ? payload.exp * 1000 : 0;
  } catch { return 0; }
};

let apiOrigin = null;
const originOfApi = () => {
  if (apiOrigin) return apiOrigin;
  try { apiOrigin = new URL(API_URL || window.location.origin, window.location.href).origin; } catch { apiOrigin = window.location.origin; }
  return apiOrigin;
};
const isApiUrl = (url) => {
  try { return new URL(String(url), window.location.href).origin === originOfApi(); } catch { return false; }
};
const pathOf = (url) => { try { return new URL(String(url), window.location.href).pathname; } catch { return ""; } };

let redirecting = false;
const handleUnauthorized = (raw) => {
  let data = raw;
  if (typeof raw === "string") { try { data = JSON.parse(raw); } catch { data = null; } } // ที่ระดับ adapter body ยังเป็นข้อความดิบ
  const code = data && data.code;
  if (code !== "AUTH_REQUIRED" && code !== "TOKEN_EXPIRED") return;
  if (redirecting || PUBLIC_PAGES.includes(window.location.pathname)) return;
  redirecting = true;
  console.error("[auth] session ends:", code);
  clearUserLocalStorage();
  window.location.assign("/login");
};

const addHeaders = (headersLike, url, method) => {
  const token = getToken();
  if (token && !headersLike.has("Authorization")) headersLike.set("Authorization", `Bearer ${token}`);
  // Role ที่กำลังใช้งาน (ปุ่มสลับ Role) — server ใช้เรียนรู้ว่า route ไหนถูกใช้โดย Role ใด ไม่ได้ใช้เพิ่มสิทธิ์
  try { const wp = localStorage.getItem("wp_id"); if (wp && !headersLike.has("X-Active-Role")) headersLike.set("X-Active-Role", wp); } catch { /* storage blocked */ }
  const unlock = getUnlockToken();
  const m = String(method).toUpperCase();
  const path = pathOf(url);
  // the Setting permit goes with saving the table settings, with editing table data (button "แก้ไขข้อมูล" in the top bar / page "ค้นหา mapping_id")
  // and with reading the edit history (GET /api/sheet/edit-log needs it too: without it a Role other than Supervisor / Master got 403 right after
  // unlocking, and that 403 threw the permit away — the next edit was refused although the page said "ปลดล็อกแล้ว")
  if (unlock && ((m === "PUT" && path.endsWith("/api/sheet/prefs")) || (m === "PATCH" && path.endsWith("/api/sheet/edit")) || (m === "GET" && path.endsWith("/api/sheet/edit-log"))
    || (m === "PUT" && /\/api\/traceback\/holds\/\d+\/release$/.test(path)) || (m === "PUT" && /\/api\/other\/edit\//.test(path)) || (m === "POST" && path.endsWith("/api/pack/pkg/details"))
    || (m === "PUT" && path.endsWith("/api/coldstorage/outcoldstorage"))) && !headersLike.has("X-Setting-Unlock")) {
    headersLike.set("X-Setting-Unlock", unlock);
  }
  // the big cold room times typed in the form "ใส่รถเข็น" have their own password and permit (backend lib/coldRoomTimes.js)
  if (m === "POST" && path.endsWith("/api/prep/manage/saveTrolleyV2")) {
    const coldUnlock = getUnlockToken(COLD_TIME_UNLOCK_KEY);
    if (coldUnlock) headersLike.set("X-Cold-Time-Unlock", coldUnlock);
  }
};

// ── axios: ที่ระดับ adapter เพื่อให้ครอบคลุม axios.create() ที่สร้างทีหลังด้วย ──
// the server refused the Setting permit that was SENT (expired / typed by another user in this tab): drop it, so the page shows "locked" and asks
// the password again. A request that went without the permit (reason "admin_or_password") does not drop the permit this tab holds.
const handleForbidden = (raw) => {
  let data = raw;
  if (typeof raw === "string") { try { data = JSON.parse(raw); } catch { data = null; } }
  if (!data || !String(data.reason || "").startsWith("unlock_")) return;
  if (data.code === "COLD_TIME_UNLOCK_REQUIRED") setUnlockToken(null, COLD_TIME_UNLOCK_KEY); // the form reads it again when it opens
  if (data.code === "SETTING_UNLOCK_REQUIRED") {
    setUnlockToken(null);
    try { window.dispatchEvent(new Event("setting-unlock-dropped")); } catch { /* old browser */ }
  }
};

const baseAdapter = axios.getAdapter(axios.defaults.adapter);
axios.defaults.adapter = (config) => {
  const url = `${config.baseURL || ""}${config.url || ""}`;
  if (isApiUrl(url)) addHeaders(config.headers, url, config.method || "get");
  return baseAdapter(config).catch((err) => {
    if (err && err.response && err.response.status === 401) handleUnauthorized(err.response.data);
    if (err && err.response && err.response.status === 403) handleForbidden(err.response.data);
    throw err;
  });
};

// ── fetch ──
if (typeof window !== "undefined" && typeof window.fetch === "function" && !window.fetch.__pfcmAuth) {
  const nativeFetch = window.fetch.bind(window);
  const patched = (input, init) => {
    const url = typeof input === "string" ? input : (input && input.url) || "";
    if (!isApiUrl(url)) return nativeFetch(input, init);
    const headers = new Headers((init && init.headers) || (typeof input !== "string" && input ? input.headers : undefined));
    addHeaders(headers, url, (init && init.method) || (typeof input !== "string" && input && input.method) || "GET");
    return nativeFetch(input, { ...(init || {}), headers }).then((res) => {
      if (res.status === 401) res.clone().json().then(handleUnauthorized).catch((e) => { console.error('authClient: อ่านผลตอบกลับ 401 ไม่ได้', e); });
      if (res.status === 403) res.clone().json().then(handleForbidden).catch((e) => { console.error('authClient: อ่านผลตอบกลับ 403 ไม่ได้', e); });
      return res;
    });
  };
  patched.__pfcmAuth = true;
  window.fetch = patched;
}

// ── Socket.IO: ทุก socket ส่ง token ตอนเชื่อมต่อ (เป็นฟังก์ชัน = อ่าน token ล่าสุดทุกครั้งที่เชื่อมใหม่) ถ้าโค้ดส่ง opts.auth เองจะใช้ของโค้ดนั้น ──
const socketAuth = (cb) => cb({ token: getToken() });
if (!Object.getOwnPropertyDescriptor(Socket.prototype, "auth")) {
  Object.defineProperty(Socket.prototype, "auth", {
    configurable: true,
    get() { return this.__pfcmAuth !== undefined ? this.__pfcmAuth : socketAuth; },
    set(value) { this.__pfcmAuth = value; },
  });
}

// ── ต่ออายุ token ──
const REFRESH_WHEN_LEFT_MS = 3 * 3600 * 1000;
const refreshIfNeeded = async () => {
  const token = getToken();
  if (!token) return;
  const left = tokenExpiresAt(token) - Date.now();
  if (left > REFRESH_WHEN_LEFT_MS) return;
  try {
    const res = await axios.post(`${API_URL}/api/auth/refresh`, {}, { headers: { Authorization: `Bearer ${token}` } });
    if (res.data && res.data.token) setToken(res.data.token);
  } catch (err) {
    console.error("[auth] refresh error:", err.response ? err.response.status : err.message);
  }
};
if (typeof window !== "undefined") {
  setTimeout(refreshIfNeeded, 5000);
  setInterval(refreshIfNeeded, 10 * 60 * 1000);
}

// บัญชีที่ login ไว้ก่อนมีระบบ token: ล้างแล้วไปหน้า login เพื่อรับ token
if (typeof window !== "undefined") {
  try {
    const hasUser = !!localStorage.getItem("user_id");
    if (hasUser && !getToken() && !PUBLIC_PAGES.includes(window.location.pathname)) {
      redirecting = true;
      clearUserLocalStorage();
      window.location.assign("/login");
    }
  } catch { /* storage blocked */ }
}
