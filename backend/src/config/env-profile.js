/**
 * Deterministic environment profile loader.
 * Staging: loads ONLY backend/.env.staging (never .env).
 * Default/production: loads backend/.env.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const FORBIDDEN_STAGING_DBS = new Set(["gym", "gym_production", "production"]);
const REQUIRED_STAGING_DB = "gym_staging_v2";

function parseDbName(databaseUrl) {
  try {
    return new URL(databaseUrl).pathname.replace(/^\//, "").split("?")[0] || "";
  } catch {
    return "";
  }
}

function clearInheritedDatabaseSecrets() {
  // Prevent parent-shell / prior-profile leakage into staging.
  for (const key of [
    "DATABASE_URL",
    "ZK_BIOMETRIC_POC_KEY",
    "ZK_BIOMETRIC_LIFECYCLE_KEY",
    "ZK_BIOMETRIC_LIFECYCLE_APPLY",
    "ZK_BIOMETRIC_LIFECYCLE_ENABLED",
  ]) {
    delete process.env[key];
  }
}

/**
 * @returns {{ profile: "staging"|"default", databaseName: string, envFile: string }}
 */
export function loadEnvProfile() {
  if (process.env.__GYM_ENV_PROFILE_LOADED === "1") {
    return {
      profile: process.env.GYM_ENV_PROFILE === "staging" ? "staging" : "default",
      databaseName: parseDbName(process.env.DATABASE_URL || ""),
      envFile: process.env.__GYM_ENV_FILE || "",
    };
  }

  const profile = String(process.env.GYM_ENV_PROFILE || "default").toLowerCase();

  if (profile === "staging") {
    const stagingPath = path.join(backendRoot, ".env.staging");
    if (!fs.existsSync(stagingPath)) {
      throw new Error(`Staging profile requires ${stagingPath}`);
    }

    clearInheritedDatabaseSecrets();

    const parsed = dotenv.parse(fs.readFileSync(stagingPath, "utf8"));
    for (const [key, value] of Object.entries(parsed)) {
      process.env[key] = value;
    }

    // Hard staging safety — never inherit APPLY=true or prod device workers.
    // Physical K40 is production-only: staging must not connect, poll, or APPLY.
    process.env.GYM_ENV_PROFILE = "staging";
    process.env.PORT = process.env.PORT || "5001";
    process.env.ZK_STAGING_HARDWARE_FORBIDDEN = "true";
    process.env.ZK_BIOMETRIC_LIFECYCLE_ENABLED = "false";
    process.env.ZK_BIOMETRIC_LIFECYCLE_APPLY = "false";
    process.env.ZK_BIOMETRIC_LIFECYCLE_REQUIRE_DEDICATED_KEY = "true";
    process.env.ZK_RT_ATTENDANCE_ENABLED = "false";
    process.env.ZK_AUTO_SYNC_ENABLED = "false";
    process.env.ATTENDANCE_SYNC_ENABLED = "false";
    process.env.BIOMETRIC_AUTO_SYNC_ENABLED = "false";
    process.env.ZK_DEVICE_AUTH_SYNC_ENABLED = "false";
    process.env.ZK_DEVICE_AUTH_SYNC_APPLY = "false";
    // Strip any device endpoint so Connect_Net / RT cannot target the live K40.
    delete process.env.ZK_DEVICE_IP;
    delete process.env.ZK_DEVICE_PORT;
    delete process.env.ZK_DEVICE_SERIAL;
    process.env.TRUSTED_ORIGINS =
      process.env.TRUSTED_ORIGINS ||
      "http://localhost:3000,http://127.0.0.1:3000,http://localhost:3001,http://127.0.0.1:3001";

    // Never keep a production PoC key in staging process env.
    delete process.env.ZK_BIOMETRIC_POC_KEY;

    const databaseName = parseDbName(process.env.DATABASE_URL || "");
    const required =
      process.env.STAGING_SMOKE_REQUIRED_DB_NAME ||
      process.env.STAGING_REQUIRED_DB_NAME ||
      REQUIRED_STAGING_DB;

    if (!databaseName) {
      throw new Error("Staging profile: DATABASE_URL missing or invalid");
    }
    if (databaseName !== required || FORBIDDEN_STAGING_DBS.has(databaseName)) {
      throw new Error(
        `Staging profile refused database "${databaseName}". Expected "${required}" only.`
      );
    }
    if (String(process.env.ZK_BIOMETRIC_LIFECYCLE_APPLY).toLowerCase() === "true") {
      throw new Error("Staging profile refused startup: APPLY must remain false");
    }
    if (String(process.env.ZK_BIOMETRIC_LIFECYCLE_ENABLED).toLowerCase() === "true") {
      throw new Error(
        "Staging profile refused startup: lifecycle ENABLED must remain false (K40 is production-only)"
      );
    }
    if ((process.env.ZK_DEVICE_IP || "").trim()) {
      throw new Error(
        "Staging profile refused startup: ZK_DEVICE_IP must be unset (K40 is production-only)"
      );
    }

    process.env.__GYM_ENV_PROFILE_LOADED = "1";
    process.env.__GYM_ENV_FILE = stagingPath;
    return { profile: "staging", databaseName, envFile: stagingPath };
  }

  // Default / production-like: load .env only (dotenv does not override existing vars).
  const envPath = path.join(backendRoot, ".env");
  dotenv.config({ path: envPath });
  process.env.GYM_ENV_PROFILE = process.env.GYM_ENV_PROFILE || "default";
  process.env.__GYM_ENV_PROFILE_LOADED = "1";
  process.env.__GYM_ENV_FILE = envPath;
  return {
    profile: "default",
    databaseName: parseDbName(process.env.DATABASE_URL || ""),
    envFile: envPath,
  };
}

export function getRuntimeDbIdentity() {
  const databaseName = parseDbName(process.env.DATABASE_URL || "");
  // Inline pilot/enabled checks (same rules as lifecycle.gates / lifecycle.pilot)
  // to avoid ESM cycles with biometric modules at health-check time.
  const globalEnabled =
    String(process.env.ZK_BIOMETRIC_LIFECYCLE_ENABLED || "").toLowerCase() === "true";
  const pilotOn =
    String(process.env.ZK_BIOMETRIC_LIFECYCLE_PILOT || "").toLowerCase() === "true";
  const lifecyclePilotCodes = [
    ...new Set(
      String(process.env.ZK_LIFECYCLE_PILOT_MEMBER_CODES || "")
        .split(",")
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean)
    ),
  ];
  const lifecyclePilotOnly = pilotOn && lifecyclePilotCodes.length > 0;
  const lifecycleEnabledEffective = globalEnabled || lifecyclePilotOnly;
  const applyConfigured =
    String(process.env.ZK_BIOMETRIC_LIFECYCLE_APPLY || "").toLowerCase() === "true";
  const strictDryRun =
    String(process.env.ZK_BIOMETRIC_LIFECYCLE_STRICT_DRY_RUN || "").toLowerCase() ===
    "true";
  const stagingForbidden =
    String(process.env.ZK_STAGING_HARDWARE_FORBIDDEN || "").toLowerCase() === "true" ||
    String(process.env.GYM_ENV_PROFILE || "").toLowerCase() === "staging";
  const lifecycleApplyEffective =
    !stagingForbidden &&
    !strictDryRun &&
    lifecycleEnabledEffective &&
    applyConfigured;

  return {
    profile: process.env.GYM_ENV_PROFILE || "default",
    databaseName,
    port: Number(process.env.PORT) || 5000,
    lifecycleEnabled: globalEnabled,
    lifecycleEnabledEffective,
    lifecycleApply: applyConfigured,
    lifecycleApplyEffective,
    lifecyclePilotOnly,
    lifecyclePilotCodes,
    rtAttendance:
      String(process.env.ZK_RT_ATTENDANCE_ENABLED || "").toLowerCase() === "true",
    attendanceSync:
      String(
        process.env.ZK_AUTO_SYNC_ENABLED ||
          process.env.ATTENDANCE_SYNC_ENABLED ||
          ""
      ).toLowerCase() === "true",
  };
}

export { backendRoot, REQUIRED_STAGING_DB, parseDbName };
