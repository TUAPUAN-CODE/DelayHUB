// Cold room check-out (PUT /api/coldstorage/outcoldstorage): an exit time other than "now" needs the Setting password
// (permit from POST /api/sheet/setting-unlock, header x-setting-unlock). The page sends no time while the field is locked.
// NOW_TOLERANCE_MS lets a page that was not refreshed yet (it always sends the time the dialog opened) still check out.
const { verifyToken } = require("./auth");

const NOW_TOLERANCE_MS = 15 * 60000;

const SETTING_PERMIT = { header: "x-setting-unlock", typ: "setting", code: "SETTING_UNLOCK_REQUIRED" };

/**
 * the 403 body when the request has no usable permit (null = it has one). error = what the user is told
 * permit = the password it must come from (scope of POST /api/sheet/setting-unlock); default: the Setting one
 */
const unlockDenied = (req, error, permit = SETTING_PERMIT) => {
  let reason = "admin_or_password";
  const token = req.headers[permit.header];
  if (typeof token === "string") {
    const v = verifyToken(token);
    if (!v.ok) reason = v.reason === "expired" ? "unlock_expired" : "unlock_invalid";
    else if (v.payload.typ !== permit.typ) reason = "unlock_invalid";
    // req.user is missing for a caller without a login token (AUTH_MODE warn / off): the permit alone counts
    else if (req.user && Number(v.payload.user_id) !== Number(req.user.user_id)) reason = "unlock_other_user";
    else return null;
  }
  return { success: false, code: permit.code, reason, error, message: error };
};

/** null = allowed, else the body of the 403. stamp = { text, ms } of parseStamp */
const exitTimeLock = (req, stamp) => {
  if (!stamp.text || Math.abs(Date.now() - stamp.ms) <= NOW_TOLERANCE_MS) return null;
  return unlockDenied(req, "ต้องใส่รหัสผ่านก่อนจึงจะเปลี่ยนเวลาออกห้องเย็นได้");
};

module.exports = { exitTimeLock, unlockDenied, NOW_TOLERANCE_MS };
