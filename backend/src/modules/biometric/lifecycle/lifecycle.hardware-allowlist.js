/**
 * Hardware allowlist for lifecycle COM APPLY.
 *
 * Staging: single-target lab allowlist (MEM-00010 / PIN 14 / finger 0).
 * Production: explicit approved mapping entries only (JSON). Empty = fail closed.
 * No wildcards. Verified-backup activation may append one exact mapping entry
 * when ZK_LIFECYCLE_AUTO_ALLOWLIST=true (default on for production APPLY fleets).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const DEFAULT_LIFECYCLE_HW_ALLOWLIST = Object.freeze({
  ip: "192.168.8.230",
  serial: "GED7253701197",
  pin: "14",
  fingerIndexes: Object.freeze([0]),
  memberCode: "MEM-00010",
  port: 4370,
});

function deny(code, message, detail = {}) {
  const err = new Error(message);
  err.code = code;
  err.detail = detail;
  return err;
}

function parseDbName(env = process.env) {
  try {
    const raw = env.DATABASE_URL;
    if (!raw) return "";
    return new URL(raw).pathname.replace(/^\//, "").split("?")[0].toLowerCase();
  } catch {
    return "";
  }
}

export function isStagingHwAllowlistProfile(env = process.env) {
  if (String(env.GYM_ENV_PROFILE || "").toLowerCase() === "staging") return true;
  if (String(env.STAGING_SMOKE_ENABLED || "").toLowerCase() === "true") return true;
  const db = parseDbName(env);
  return db === "gym_staging" || db === "gym_staging_v2" || db.startsWith("gym_staging_");
}

function normalizeFingerIndexes(raw) {
  const list = Array.isArray(raw)
    ? raw
    : String(raw || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
  return [
    ...new Set(
      list
        .map((n) => Number(n))
        .filter((n) => Number.isInteger(n) && n >= 0 && n <= 9)
    ),
  ];
}

/**
 * Parse production allowlist JSON.
 * Each entry must include exact device/member/mapping/PIN/finger identities.
 * Rejects wildcards (*), empty pins, and duplicate PINs within the list.
 */
function decodeProductionAllowlistRaw(rawJson) {
  const raw = String(rawJson ?? "").trim();
  if (!raw) return "";
  // Prefer plain JSON. Also accept base64 (safer for .env quoting).
  if (raw.startsWith("[") || raw.startsWith("{")) return raw;
  try {
    const decoded = Buffer.from(raw, "base64").toString("utf8").trim();
    if (decoded.startsWith("[") || decoded.startsWith("{")) return decoded;
  } catch {
    /* fall through */
  }
  return raw;
}

export function parseProductionHwAllowlistEntries(rawJson) {
  if (rawJson == null || String(rawJson).trim() === "") {
    return [];
  }
  let parsed;
  try {
    parsed = JSON.parse(decodeProductionAllowlistRaw(rawJson));
  } catch {
    throw deny(
      "HW_ALLOWLIST_JSON_INVALID",
      "Lifecycle hardware blocked: ZK_LIFECYCLE_PROD_ALLOWLIST_JSON is not valid JSON"
    );
  }
  if (!Array.isArray(parsed)) {
    throw deny(
      "HW_ALLOWLIST_JSON_INVALID",
      "Lifecycle hardware blocked: production allowlist must be a JSON array"
    );
  }

  const entries = [];
  const pins = new Set();
  const mappingIds = new Set();

  for (const row of parsed) {
    if (!row || typeof row !== "object") {
      throw deny("HW_ALLOWLIST_ENTRY_INVALID", "Allowlist entry must be an object");
    }
    const entry = {
      deviceId: String(row.deviceId || "").trim(),
      ip: String(row.ip || row.ipAddress || "").trim(),
      serial: String(row.serial || row.serialNumber || "").trim(),
      port: Number(row.port ?? 4370),
      memberId: String(row.memberId || "").trim(),
      mappingId: String(row.mappingId || row.memberBiometricId || "").trim(),
      memberCode: String(row.memberCode || "").trim(),
      pin: String(row.pin || row.deviceUserId || "").trim(),
      fingerIndexes: normalizeFingerIndexes(row.fingerIndexes ?? row.fingerIndex),
    };

    for (const [field, value] of Object.entries({
      deviceId: entry.deviceId,
      ip: entry.ip,
      serial: entry.serial,
      memberId: entry.memberId,
      mappingId: entry.mappingId,
      memberCode: entry.memberCode,
      pin: entry.pin,
    })) {
      if (!value || value === "*" || value.toLowerCase() === "any") {
        throw deny(
          "HW_ALLOWLIST_WILDCARD_FORBIDDEN",
          `Lifecycle hardware blocked: ${field} wildcards are forbidden`,
          { field, value: value || null }
        );
      }
    }
    if (!Number.isInteger(entry.port) || entry.port <= 0) {
      throw deny("HW_ALLOWLIST_ENTRY_INVALID", "Allowlist entry port is invalid", {
        port: entry.port,
      });
    }
    if (!entry.fingerIndexes.length) {
      throw deny(
        "HW_ALLOWLIST_ENTRY_INVALID",
        "Allowlist entry requires at least one finger index"
      );
    }
    if (pins.has(entry.pin)) {
      throw deny(
        "HW_ALLOWLIST_DUPLICATE_PIN",
        "Lifecycle hardware blocked: duplicate PIN in production allowlist",
        { pin: entry.pin }
      );
    }
    if (mappingIds.has(entry.mappingId)) {
      throw deny(
        "HW_ALLOWLIST_DUPLICATE_MAPPING",
        "Lifecycle hardware blocked: duplicate mappingId in production allowlist",
        { mappingId: entry.mappingId }
      );
    }
    pins.add(entry.pin);
    mappingIds.add(entry.mappingId);
    entries.push(Object.freeze({ ...entry, fingerIndexes: Object.freeze(entry.fingerIndexes) }));
  }

  return Object.freeze(entries);
}

/**
 * Resolve allowlist for the active profile.
 * Staging → single lab target (optional env overlays).
 * Production → explicit JSON entries only (default empty → fail closed on assert).
 */
export function resolveLifecycleHwAllowlist(env = process.env) {
  if (isStagingHwAllowlistProfile(env)) {
    const fingersRaw = String(
      env.ZK_LIFECYCLE_HW_ALLOWED_FINGER_INDEXES ||
        DEFAULT_LIFECYCLE_HW_ALLOWLIST.fingerIndexes.join(",")
    );
    const fingerIndexes = normalizeFingerIndexes(fingersRaw);
    return Object.freeze({
      profile: "staging",
      mode: "single",
      ip: String(env.ZK_LIFECYCLE_HW_ALLOWED_IP || DEFAULT_LIFECYCLE_HW_ALLOWLIST.ip).trim(),
      serial: String(
        env.ZK_LIFECYCLE_HW_ALLOWED_SERIAL || DEFAULT_LIFECYCLE_HW_ALLOWLIST.serial
      ).trim(),
      pin: String(env.ZK_LIFECYCLE_HW_ALLOWED_PIN || DEFAULT_LIFECYCLE_HW_ALLOWLIST.pin).trim(),
      fingerIndexes:
        fingerIndexes.length > 0
          ? Object.freeze(fingerIndexes)
          : DEFAULT_LIFECYCLE_HW_ALLOWLIST.fingerIndexes,
      memberCode: String(
        env.ZK_LIFECYCLE_HW_ALLOWED_MEMBER_CODE || DEFAULT_LIFECYCLE_HW_ALLOWLIST.memberCode
      ).trim(),
      port: Number(
        env.ZK_LIFECYCLE_HW_ALLOWED_PORT || DEFAULT_LIFECYCLE_HW_ALLOWLIST.port || 4370
      ),
      entries: Object.freeze([]),
    });
  }

  // Production / default: never inherit staging single-target defaults for APPLY.
  const entries = parseProductionHwAllowlistEntries(
    env.ZK_LIFECYCLE_PROD_ALLOWLIST_JSON
  );
  // Convenience fields for callers that still read .pin / .fingerIndexes:
  // union of all approved fingers; pin left empty when multi-entry.
  const fingerIndexes = Object.freeze([
    ...new Set(entries.flatMap((e) => e.fingerIndexes.map(Number))),
  ]);
  return Object.freeze({
    profile: "production",
    mode: "entries",
    ip: "",
    serial: "",
    pin: "",
    memberCode: "",
    port: 0,
    fingerIndexes,
    entries,
  });
}

/**
 * Find the exact approved production entry for a target, or null.
 */
export function findAllowlistEntry(allowlist, target = {}) {
  if (!allowlist || allowlist.mode !== "entries") return null;
  const mappingId = String(target.mappingId || target.memberBiometricId || "").trim();
  const memberId = String(target.memberId || "").trim();
  const pin = String(target.deviceUserId || target.pin || "").trim();
  const deviceId = String(target.deviceId || "").trim();
  return (
    (allowlist.entries || []).find(
      (e) =>
        e.mappingId === mappingId &&
        e.memberId === memberId &&
        e.pin === pin &&
        (!deviceId || e.deviceId === deviceId)
    ) || null
  );
}

/**
 * Production APPLY hold for mappings awaiting duplicate-template (or other) review.
 * Configured via ZK_LIFECYCLE_PROD_APPLY_HOLD_MAPPING_IDS (comma-separated mapping IDs).
 * Does not remove allowlist identity entries; only blocks COM delete/restore APPLY.
 * Schema has no dedicated review column — this env hold is the fail-closed control.
 */
export function getProductionApplyHoldMappingIds(env = process.env) {
  const raw = String(env.ZK_LIFECYCLE_PROD_APPLY_HOLD_MAPPING_IDS || "").trim();
  if (!raw) return Object.freeze([]);
  return Object.freeze(
    [
      ...new Set(
        raw
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      ),
    ]
  );
}

export function assertProductionApplyNotOnHold(target = {}, env = process.env) {
  const holds = getProductionApplyHoldMappingIds(env);
  if (!holds.length) return true;
  const mappingId = String(target.mappingId || target.memberBiometricId || "").trim();
  if (mappingId && holds.includes(mappingId)) {
    throw deny(
      "HW_APPLY_HOLD_DUPLICATE_TEMPLATE_REVIEW",
      "Lifecycle hardware APPLY blocked: mapping is on duplicate-template review hold",
      { mappingId }
    );
  }
  return true;
}

/**
 * Finger indexes allowed for this target under the active allowlist.
 */
export function allowlistedFingerIndexes(allowlist, target = {}) {
  if (!allowlist) return [];
  if (allowlist.mode === "single") {
    return [...(allowlist.fingerIndexes || [])];
  }
  const entry = findAllowlistEntry(allowlist, target);
  return entry ? [...entry.fingerIndexes] : [];
}

/**
 * Reject any target that is not explicitly allowlisted.
 * Staging: single MEM-00010 / PIN 14 / finger 0 contract.
 * Production: exact device/member/mapping/PIN/finger/port match; empty list fails closed.
 */
export function assertLifecycleHardwareTargetAllowed(
  target = {},
  allowlist = DEFAULT_LIFECYCLE_HW_ALLOWLIST
) {
  const ip = String(target.ip || target.ipAddress || "").trim();
  const serial = String(target.serial || target.serialNumber || "").trim();
  const pin = String(target.deviceUserId || target.pin || "").trim();
  const memberCode = target.memberCode != null ? String(target.memberCode).trim() : null;
  const port = Number(target.port ?? target.devicePort ?? 0);
  const fingers = Array.isArray(target.fingerIndexes)
    ? target.fingerIndexes.map(Number)
    : target.fingerIndex != null
      ? [Number(target.fingerIndex)]
      : [];

  // Legacy single-object allowlist (tests / staging default object without mode).
  const mode = allowlist.mode || "single";

  const isAdms = String(target.connectionMode || "").trim().toUpperCase() === "ADMS";

  if (mode === "entries") {
    if (!allowlist.entries?.length) {
      throw deny(
        "HW_ALLOWLIST_EMPTY",
        "Lifecycle hardware blocked: production allowlist is empty (fail closed)"
      );
    }
    const mappingId = String(target.mappingId || target.memberBiometricId || "").trim();
    const memberId = String(target.memberId || "").trim();
    const deviceId = String(target.deviceId || "").trim();
    if (!mappingId || !memberId || !deviceId || !pin || !memberCode) {
      throw deny(
        "HW_ALLOWLIST_IDENTITY_INCOMPLETE",
        "Lifecycle hardware blocked: deviceId, memberId, mappingId, pin, and memberCode are required",
        { mappingId: mappingId || null, memberId: memberId || null, deviceId: deviceId || null }
      );
    }
    const entry = (allowlist.entries || []).find(
      (e) =>
        e.mappingId === mappingId &&
        e.memberId === memberId &&
        e.deviceId === deviceId &&
        e.pin === pin &&
        e.memberCode === memberCode
    );
    if (!entry) {
      throw deny(
        "HW_ALLOWLIST_UNAPPROVED",
        "Lifecycle hardware blocked: mapping is not in the production allowlist",
        { mappingId, memberId, pin, memberCode }
      );
    }
    // ADMS targets are identified by serial (SN); LAN IP/port are optional.
    if (!isAdms) {
      if (!ip || ip !== entry.ip) {
        throw deny("HW_ALLOWLIST_IP", "Lifecycle hardware blocked: device IP not allowlisted", {
          expected: entry.ip,
          got: ip || null,
        });
      }
      if (!port || Number(port) !== Number(entry.port)) {
        throw deny("HW_ALLOWLIST_PORT", "Lifecycle hardware blocked: device port not allowlisted", {
          expected: entry.port,
          got: port || null,
        });
      }
    }
    if (!serial || serial !== entry.serial) {
      throw deny(
        "HW_ALLOWLIST_SERIAL",
        "Lifecycle hardware blocked: device serial not allowlisted",
        { expected: entry.serial, got: serial || null }
      );
    }
    if (!fingers.length) {
      throw deny("HW_ALLOWLIST_FINGER", "Lifecycle hardware blocked: finger index required", {});
    }
    const allowedSet = new Set(entry.fingerIndexes.map(Number));
    const primaryHit = fingers.some((f) => allowedSet.has(Number(f)));
    const extras = fingers.filter((f) => !allowedSet.has(Number(f)));
    if (!primaryHit) {
      throw deny(
        "HW_ALLOWLIST_FINGER",
        "Lifecycle hardware blocked: finger index not allowlisted",
        { expected: entry.fingerIndexes, got: fingers }
      );
    }
    // ADMS expire may wipe every slot (0–9) on an allowlisted PIN. Extra FIDs
    // beyond the enrolled allowlist entry are OK when they are normal finger slots.
    if (extras.length) {
      if (
        !isAdms ||
        extras.some((f) => !Number.isFinite(Number(f)) || Number(f) < 0 || Number(f) > 9)
      ) {
        throw deny(
          "HW_ALLOWLIST_FINGER",
          "Lifecycle hardware blocked: finger index not allowlisted",
          { expected: entry.fingerIndexes, got: extras }
        );
      }
    }
    return true;
  }

  // Staging / single-target
  if (!isAdms) {
    if (!ip || ip !== allowlist.ip) {
      throw deny("HW_ALLOWLIST_IP", "Lifecycle hardware blocked: device IP not allowlisted", {
        expected: allowlist.ip,
        got: ip || null,
      });
    }
    if (allowlist.port && port && Number(port) !== Number(allowlist.port)) {
      throw deny("HW_ALLOWLIST_PORT", "Lifecycle hardware blocked: device port not allowlisted", {
        expected: allowlist.port,
        got: port,
      });
    }
  }
  if (!serial || serial !== allowlist.serial) {
    throw deny("HW_ALLOWLIST_SERIAL", "Lifecycle hardware blocked: device serial not allowlisted", {
      expected: allowlist.serial,
      got: serial || null,
    });
  }
  if (!pin || pin !== allowlist.pin) {
    throw deny("HW_ALLOWLIST_PIN", "Lifecycle hardware blocked: PIN not allowlisted", {
      expected: allowlist.pin,
      got: pin || null,
    });
  }
  if (!memberCode || memberCode !== allowlist.memberCode) {
    throw deny(
      "HW_ALLOWLIST_MEMBER",
      "Lifecycle hardware blocked: member mapping not allowlisted",
      { expected: allowlist.memberCode, got: memberCode || null }
    );
  }
  if (!fingers.length) {
    throw deny("HW_ALLOWLIST_FINGER", "Lifecycle hardware blocked: finger index required", {});
  }
  for (const f of fingers) {
    if (!allowlist.fingerIndexes.includes(Number(f))) {
      throw deny(
        "HW_ALLOWLIST_FINGER",
        "Lifecycle hardware blocked: finger index not allowlisted",
        { expected: allowlist.fingerIndexes, got: f }
      );
    }
  }
  return true;
}

export function assertVerifiedBackupForHardware(backup) {
  if (!backup) {
    throw deny("HW_MISSING_BACKUP", "Lifecycle hardware blocked: verified backup required");
  }
  const status = String(backup.status || "");
  const hasEnvelope =
    typeof backup.envelopeChecksum === "string" && Boolean(backup.envelopeChecksum.trim());
  const okStatus =
    status === "VERIFIED" ||
    status === "DELETED_ON_DEVICE" ||
    status === "RESTORED" ||
    Boolean(backup.verifiedAt);
  if (!hasEnvelope || !okStatus || status === "INVALID" || status === "STORED") {
    throw deny("HW_UNVERIFIED_BACKUP", "Lifecycle hardware blocked: backup is not verified", {
      status: status || null,
      hasEnvelope,
    });
  }
  return true;
}

export function isLifecycleAutoAllowlistEnabled(env = process.env) {
  if (isStagingHwAllowlistProfile(env)) return false;
  const flag = String(env.ZK_LIFECYCLE_AUTO_ALLOWLIST || "true").toLowerCase();
  if (flag === "false" || flag === "0" || flag === "off") return false;
  return true;
}

/**
 * Persist one exact mapping entry into ZK_LIFECYCLE_PROD_ALLOWLIST_JSON (.env + process.env)
 * so automatic expire-delete / renew-restore APPLY can target newly backed-up members.
 * Idempotent. Never widens to wildcards.
 *
 * @returns {{ added: boolean, entry: object|null, reason?: string }}
 */
export function ensureProductionAllowlistEntry(entryInput, env = process.env) {
  if (!isLifecycleAutoAllowlistEnabled(env)) {
    return { added: false, entry: null, reason: "AUTO_ALLOWLIST_DISABLED" };
  }
  if (isStagingHwAllowlistProfile(env)) {
    return { added: false, entry: null, reason: "STAGING_PROFILE" };
  }

  const entry = {
    deviceId: String(entryInput.deviceId || "").trim(),
    ip: String(entryInput.ip || entryInput.ipAddress || "").trim(),
    serial: String(entryInput.serial || entryInput.serialNumber || "").trim(),
    port: Number(entryInput.port ?? 4370),
    memberId: String(entryInput.memberId || "").trim(),
    mappingId: String(entryInput.mappingId || entryInput.memberBiometricId || "").trim(),
    memberCode: String(entryInput.memberCode || "").trim(),
    pin: String(entryInput.pin || entryInput.deviceUserId || "").trim(),
    fingerIndexes: normalizeFingerIndexes(
      entryInput.fingerIndexes ?? entryInput.fingerIndex ?? [0]
    ),
  };

  for (const [field, value] of Object.entries({
    deviceId: entry.deviceId,
    ip: entry.ip,
    serial: entry.serial,
    memberId: entry.memberId,
    mappingId: entry.mappingId,
    memberCode: entry.memberCode,
    pin: entry.pin,
  })) {
    if (!value) {
      return { added: false, entry: null, reason: `MISSING_${field.toUpperCase()}` };
    }
  }
  if (!entry.fingerIndexes.length) {
    return { added: false, entry: null, reason: "MISSING_FINGER_INDEXES" };
  }

  let list = [];
  try {
    list = parseProductionHwAllowlistEntries(env.ZK_LIFECYCLE_PROD_ALLOWLIST_JSON);
  } catch {
    list = [];
  }

  const exists = list.some(
    (e) =>
      e.mappingId === entry.mappingId &&
      e.memberId === entry.memberId &&
      e.pin === entry.pin &&
      e.deviceId === entry.deviceId
  );
  if (exists) {
    return { added: false, entry, reason: "ALREADY_PRESENT" };
  }

  const next = [...list, entry];
  const b64 = Buffer.from(JSON.stringify(next), "utf8").toString("base64");
  env.ZK_LIFECYCLE_PROD_ALLOWLIST_JSON = b64;

  try {
    // lifecycle/ -> biometric/ -> modules/ -> src/ -> backend/
    const backendRoot = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      "../../../.."
    );
    const envPath = path.join(backendRoot, ".env");
    if (fs.existsSync(envPath)) {
      let text = fs.readFileSync(envPath, "utf8");
      if (/^ZK_LIFECYCLE_PROD_ALLOWLIST_JSON=/m.test(text)) {
        text = text.replace(
          /^ZK_LIFECYCLE_PROD_ALLOWLIST_JSON=.*$/m,
          `ZK_LIFECYCLE_PROD_ALLOWLIST_JSON=${b64}`
        );
      } else {
        text += `\nZK_LIFECYCLE_PROD_ALLOWLIST_JSON=${b64}\n`;
      }
      fs.writeFileSync(envPath, text);
    }
  } catch (error) {
    console.error(
      "[biometric-lifecycle] auto-allowlist persist failed:",
      error instanceof Error ? error.message : error
    );
  }

  console.info(
    "[biometric-lifecycle]",
    JSON.stringify({
      event: "auto_allowlist_added",
      memberCode: entry.memberCode,
      mappingId: entry.mappingId,
      pin: entry.pin,
    })
  );
  return { added: true, entry };
}
