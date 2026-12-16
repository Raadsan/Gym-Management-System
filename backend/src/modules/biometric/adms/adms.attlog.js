/**
 * Parse ZKTeco ADMS ATTLOG plain-text bodies.
 *
 * Verified field layout (PUSH / ADMS wire docs used by K40-class devices):
 *   UserID \t Timestamp \t Status \t VerifyMode \t WorkCode
 * Timestamp: "YYYY-MM-DD HH:mm:ss" (local device time as sent).
 *
 * Does not invent extra fields. Extra trailing columns are ignored.
 */

/**
 * @typedef {object} AdmsAttlogRecord
 * @property {string} deviceUserId
 * @property {string} recordTime ISO-8601 string
 * @property {null} userSn  ADMS ATTLOG does not carry TCP userSn; keep null for eventKey parity
 * @property {number | null} status
 * @property {number | null} verifyMode
 * @property {string | null} workCode
 * @property {string} rawLine
 */

/**
 * Parse one ATTLOG line into a normalized TCP-compatible record shape.
 * @param {string} line
 * @returns {{ ok: true, record: AdmsAttlogRecord } | { ok: false, error: string, rawLine: string }}
 */
export function parseAttlogLine(line) {
  const rawLine = String(line ?? "").replace(/\r$/, "");
  if (!rawLine.trim()) {
    return { ok: false, error: "EMPTY_LINE", rawLine };
  }

  const parts = rawLine.split("\t");
  if (parts.length < 2) {
    return { ok: false, error: "TOO_FEW_FIELDS", rawLine };
  }

  const deviceUserId = String(parts[0] ?? "").trim();
  const timestampRaw = String(parts[1] ?? "").trim();
  if (!deviceUserId) {
    return { ok: false, error: "MISSING_USER_ID", rawLine };
  }
  if (!timestampRaw) {
    return { ok: false, error: "MISSING_TIMESTAMP", rawLine };
  }

  const recordTime = parseAttlogTimestamp(timestampRaw);
  if (!recordTime) {
    return { ok: false, error: "INVALID_TIMESTAMP", rawLine };
  }

  const status =
    parts[2] != null && String(parts[2]).trim() !== ""
      ? Number(parts[2])
      : null;
  const verifyMode =
    parts[3] != null && String(parts[3]).trim() !== ""
      ? Number(parts[3])
      : null;
  const workCode =
    parts[4] != null && String(parts[4]).trim() !== ""
      ? String(parts[4]).trim()
      : null;

  return {
    ok: true,
    record: {
      deviceUserId,
      recordTime,
      userSn: null,
      status: Number.isFinite(status) ? status : null,
      verifyMode: Number.isFinite(verifyMode) ? verifyMode : null,
      workCode,
      rawLine,
    },
  };
}

/**
 * @param {string} body
 * @returns {{
 *   records: AdmsAttlogRecord[],
 *   invalid: Array<{ error: string, rawLine: string }>,
 *   totalLines: number
 * }}
 */
export function parseAttlogBody(body) {
  const text = Buffer.isBuffer(body)
    ? body.toString("utf8")
    : String(body ?? "");
  const lines = text.split(/\n/);
  const records = [];
  const invalid = [];
  let totalLines = 0;

  for (const line of lines) {
    if (!String(line).replace(/\r$/, "").trim()) continue;
    totalLines += 1;
    const parsed = parseAttlogLine(line);
    if (parsed.ok) records.push(parsed.record);
    else invalid.push({ error: parsed.error, rawLine: parsed.rawLine });
  }

  return { records, invalid, totalLines };
}

/**
 * Device sends "YYYY-MM-DD HH:mm:ss" without timezone.
 * Interpret as local wall time → ISO by treating as UTC-naive then marking Z
 * is wrong for Mogadishu; prefer appending offset only if we know TZ.
 * Existing TCP path stores Date from device strings similarly via new Date().
 * Use the same Date parse approach: replace space with T and parse.
 * @param {string} value
 * @returns {string | null} ISO string
 */
export function parseAttlogTimestamp(value) {
  const raw = String(value).trim();
  // Standard ADMS datetime
  const m = raw.match(
    /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/
  );
  if (m) {
    const isoLocal = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`;
    // Africa/Mogadishu is UTC+3 year-round; encode explicit offset for stable eventKey
    const withOffset = `${isoLocal}+03:00`;
    const d = new Date(withOffset);
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  // Unix seconds (some firmwares)
  if (/^\d{10}$/.test(raw)) {
    const d = new Date(Number(raw) * 1000);
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  const fallback = new Date(raw);
  if (!Number.isNaN(fallback.getTime())) return fallback.toISOString();
  return null;
}
