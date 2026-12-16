import crypto from "node:crypto";
import {
  checksumTemplate,
  decryptTemplate,
  encryptTemplate,
  loadPocEncryptionKey,
} from "../biometric-poc/biometric-poc.crypto.js";
import { isBiometricLifecycleEnabled } from "./lifecycle.gates.js";

export const LIFECYCLE_KEY_VERSION_STAGING = "v1-staging";
export const LIFECYCLE_KEY_VERSION_PRODUCTION = "v1";

/**
 * True when lifecycle must use a dedicated key and must never fall back to
 * ZK_BIOMETRIC_POC_KEY (staging DBs / staging smoke / explicit dedicated flag).
 */
export function isStagingLifecycleKeyIsolationRequired(env = process.env) {
  if (String(env.ZK_BIOMETRIC_LIFECYCLE_REQUIRE_DEDICATED_KEY || "").toLowerCase() === "true") {
    return true;
  }
  if (String(env.STAGING_SMOKE_ENABLED || "").toLowerCase() === "true") {
    return true;
  }
  try {
    const raw = env.DATABASE_URL;
    if (!raw) return false;
    const db = new URL(raw).pathname.replace(/^\//, "").split("?")[0].toLowerCase();
    return db === "gym_staging" || db === "gym_staging_v2" || db.startsWith("gym_staging_");
  } catch {
    return false;
  }
}

/**
 * Dedicated lifecycle key is required when lifecycle is enabled, staging
 * isolation applies, or REQUIRE_DEDICATED_KEY is set.
 */
export function isDedicatedLifecycleKeyRequired(env = process.env) {
  if (isStagingLifecycleKeyIsolationRequired(env)) return true;
  if (isBiometricLifecycleEnabled(env)) return true;
  return (
    String(env.ZK_BIOMETRIC_LIFECYCLE_REQUIRE_DEDICATED_KEY || "").toLowerCase() ===
    "true"
  );
}

export function isProductionLifecycleProfile(env = process.env) {
  if (String(env.GYM_ENV_PROFILE || "").toLowerCase() === "staging") return false;
  if (isStagingLifecycleKeyIsolationRequired(env)) return false;
  try {
    const raw = env.DATABASE_URL;
    if (!raw) return String(env.GYM_ENV_PROFILE || "default").toLowerCase() !== "staging";
    const db = new URL(raw).pathname.replace(/^\//, "").split("?")[0].toLowerCase();
    return db === "gym" || db === "gym_production" || db === "production";
  } catch {
    return String(env.GYM_ENV_PROFILE || "default").toLowerCase() !== "staging";
  }
}

/**
 * Expected keyVersion stored on backups for this environment.
 * Staging → v1-staging; production → v1 (override via ZK_BIOMETRIC_LIFECYCLE_KEY_VERSION).
 */
export function resolveLifecycleKeyVersion(env = process.env) {
  const override = env.ZK_BIOMETRIC_LIFECYCLE_KEY_VERSION?.trim();
  if (override) return override;
  if (isStagingLifecycleKeyIsolationRequired(env) || !isProductionLifecycleProfile(env)) {
    if (String(env.GYM_ENV_PROFILE || "").toLowerCase() === "staging") {
      return LIFECYCLE_KEY_VERSION_STAGING;
    }
    if (isStagingLifecycleKeyIsolationRequired(env)) {
      return LIFECYCLE_KEY_VERSION_STAGING;
    }
  }
  if (isProductionLifecycleProfile(env)) {
    return LIFECYCLE_KEY_VERSION_PRODUCTION;
  }
  return LIFECYCLE_KEY_VERSION_STAGING;
}

/**
 * Fail closed when backup keyVersion does not match the active profile.
 * Never logs key material.
 */
export function assertLifecycleKeyVersion(backup, env = process.env) {
  const expected = resolveLifecycleKeyVersion(env);
  const got = backup?.keyVersion != null ? String(backup.keyVersion).trim() : "";
  if (!got) {
    const err = new Error("Backup keyVersion is missing");
    err.code = "LIFECYCLE_KEY_VERSION_MISSING";
    err.statusCode = 503;
    throw err;
  }
  if (got !== expected) {
    const err = new Error(
      `Backup keyVersion mismatch (expected ${expected} for this environment)`
    );
    err.code = "LIFECYCLE_KEY_VERSION_MISMATCH";
    err.statusCode = 503;
    err.detail = { expected, got };
    throw err;
  }
  // Production must never accept staging key material version.
  if (
    isProductionLifecycleProfile(env) &&
    got === LIFECYCLE_KEY_VERSION_STAGING
  ) {
    const err = new Error("Staging lifecycle keyVersion is forbidden in production");
    err.code = "STAGING_KEY_FORBIDDEN_IN_PRODUCTION";
    err.statusCode = 503;
    throw err;
  }
  return expected;
}

function loadDedicatedKeyBuffer(dedicatedHexOrB64) {
  return loadPocEncryptionKey({ ZK_BIOMETRIC_POC_KEY: dedicatedHexOrB64 });
}

/**
 * Load lifecycle AES-256 key.
 * When dedicated key is required (lifecycle enabled / staging / flag):
 *   - ZK_BIOMETRIC_LIFECYCLE_KEY is mandatory
 *   - PoC key fallback is rejected
 *   - Staging keyVersion cannot be used as production
 * When not required (unit tests / lifecycle off): dedicated preferred, else PoC.
 * Does not mutate env. Never logs key material or templates.
 */
export function loadLifecycleEncryptionKey(env = process.env) {
  const dedicated = env.ZK_BIOMETRIC_LIFECYCLE_KEY?.trim();
  const requireDedicated = isDedicatedLifecycleKeyRequired(env);

  if (requireDedicated) {
    if (!dedicated) {
      const err = new Error(
        "ZK_BIOMETRIC_LIFECYCLE_KEY is required (PoC key fallback is forbidden when lifecycle is enabled or dedicated key is required)"
      );
      err.code = "LIFECYCLE_KEY_REQUIRED";
      err.statusCode = 503;
      throw err;
    }
    // Reject accidental reuse of the PoC key as the "dedicated" key when both are set
    // and equal — production must use a distinct secret.
    const poc = env.ZK_BIOMETRIC_POC_KEY?.trim();
    if (poc && poc === dedicated && isProductionLifecycleProfile(env)) {
      const err = new Error(
        "Production lifecycle key must not equal ZK_BIOMETRIC_POC_KEY"
      );
      err.code = "LIFECYCLE_KEY_EQUALS_POC";
      err.statusCode = 503;
      throw err;
    }
    if (
      isProductionLifecycleProfile(env) &&
      resolveLifecycleKeyVersion(env) === LIFECYCLE_KEY_VERSION_STAGING
    ) {
      const err = new Error(
        "Production must not use staging lifecycle keyVersion"
      );
      err.code = "STAGING_KEY_FORBIDDEN_IN_PRODUCTION";
      err.statusCode = 503;
      throw err;
    }
    try {
      return loadDedicatedKeyBuffer(dedicated);
    } catch (error) {
      const err = new Error(
        error instanceof Error
          ? `Invalid ZK_BIOMETRIC_LIFECYCLE_KEY: ${error.message}`
          : "Invalid ZK_BIOMETRIC_LIFECYCLE_KEY"
      );
      err.code = "LIFECYCLE_KEY_INVALID";
      err.statusCode = 503;
      throw err;
    }
  }

  if (dedicated) {
    return loadDedicatedKeyBuffer(dedicated);
  }
  // Lab/unit-test path only when lifecycle is disabled and dedicated not required.
  return loadPocEncryptionKey(env);
}

export { checksumTemplate, decryptTemplate, encryptTemplate };

export function envelopeChecksum(encryptedFingers) {
  const material = JSON.stringify(
    (encryptedFingers || []).map((f) => ({
      fingerIndex: f.fingerIndex,
      plaintextSha256: f.plaintextSha256,
      ciphertextB64: f.ciphertextB64,
    }))
  );
  return crypto.createHash("sha256").update(material, "utf8").digest("hex");
}

/**
 * Require a non-empty envelope checksum (VERIFIED backups must never skip this).
 */
export function assertEnvelopeChecksumPresent(backup) {
  const expected = backup?.envelopeChecksum;
  if (typeof expected !== "string" || !expected.trim()) {
    const err = new Error("Backup envelope checksum is missing or empty");
    err.code = "MISSING_ENVELOPE_CHECKSUM";
    throw err;
  }
  return expected.trim();
}

/**
 * Decrypt all fingers and verify each plaintextSha256 + envelope checksum.
 * Returns plaintext fingers only to the caller; never log them.
 * Missing/empty/invalid envelope checksum always fails (never silent accept).
 */
export function decryptAndVerifyBackupFingers(backup, key = loadLifecycleEncryptionKey()) {
  if (!backup?.encryptedFingers?.length) {
    const err = new Error("Backup has no encrypted fingers");
    err.code = "INVALID_BACKUP";
    throw err;
  }
  const expectedEnvelope = assertEnvelopeChecksumPresent(backup);
  const actualEnvelope = envelopeChecksum(backup.encryptedFingers);
  if (expectedEnvelope !== actualEnvelope) {
    const err = new Error("Backup envelope checksum mismatch");
    err.code = "INVALID_BACKUP_CHECKSUM";
    throw err;
  }

  const fingers = [];
  for (const enc of backup.encryptedFingers) {
    if (!enc?.plaintextSha256) {
      const err = new Error("Backup finger plaintextSha256 is missing");
      err.code = "INVALID_BACKUP";
      throw err;
    }
    // decryptTemplate validates AES-GCM auth tag + plaintextSha256
    const plaintext = decryptTemplate(enc, key);
    fingers.push({
      fingerIndex: Number(enc.fingerIndex),
      flag: enc.flag ?? 1,
      length: enc.length ?? plaintext.length,
      template: plaintext,
      plaintextSha256: enc.plaintextSha256,
    });
  }
  return fingers;
}

export function buildEncryptedFingersFromPlain(plainFingers, key = loadLifecycleEncryptionKey()) {
  const encryptedFingers = (plainFingers || []).map((f) => {
    const enc = encryptTemplate(f.template, key);
    return {
      fingerIndex: Number(f.fingerIndex),
      flag: f.flag ?? 1,
      length: f.length ?? enc.byteLength,
      ciphertextB64: enc.ciphertextB64,
      ivB64: enc.ivB64,
      tagB64: enc.tagB64,
      plaintextSha256: enc.plaintextSha256,
    };
  });
  return {
    encryptedFingers,
    fingerIndexes: encryptedFingers.map((f) => f.fingerIndex),
    envelopeChecksum: envelopeChecksum(encryptedFingers),
  };
}
