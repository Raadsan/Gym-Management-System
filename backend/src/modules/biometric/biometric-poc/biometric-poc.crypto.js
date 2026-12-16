import crypto from "node:crypto";

const ALGO = "aes-256-gcm";
const IV_BYTES = 12;
const KEY_BYTES = 32;

/**
 * Load AES-256 key from env. Never hardcode.
 * Accepts 64-char hex or base64 of 32 raw bytes.
 */
export function loadPocEncryptionKey(env = process.env) {
  const raw = env.ZK_BIOMETRIC_POC_KEY?.trim();
  if (!raw) {
    const err = new Error(
      "ZK_BIOMETRIC_POC_KEY is required (32-byte key as 64 hex chars or base64)"
    );
    err.statusCode = 503;
    throw err;
  }
  let key;
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    key = Buffer.from(raw, "hex");
  } else {
    key = Buffer.from(raw, "base64");
  }
  if (key.length !== KEY_BYTES) {
    const err = new Error("ZK_BIOMETRIC_POC_KEY must decode to exactly 32 bytes");
    err.statusCode = 503;
    throw err;
  }
  return key;
}

/** SHA-256 hex of UTF-8 template string (stable for GetUserTmpExStr payloads). */
export function checksumTemplate(templateStr) {
  return crypto.createHash("sha256").update(String(templateStr), "utf8").digest("hex");
}

/**
 * Encrypt a UTF-8 template string with AES-256-GCM.
 * @returns {{ ciphertextB64: string, ivB64: string, tagB64: string, plaintextSha256: string, byteLength: number }}
 */
export function encryptTemplate(templateStr, key = loadPocEncryptionKey()) {
  const plaintext = Buffer.from(String(templateStr), "utf8");
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv(ALGO, key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    ciphertextB64: ciphertext.toString("base64"),
    ivB64: iv.toString("base64"),
    tagB64: tag.toString("base64"),
    plaintextSha256: checksumTemplate(templateStr),
    byteLength: plaintext.length,
  };
}

/**
 * Decrypt and verify SHA-256. Returns plaintext string only (caller must not log it).
 */
export function decryptTemplate(payload, key = loadPocEncryptionKey()) {
  const { ciphertextB64, ivB64, tagB64, plaintextSha256 } = payload;
  if (!ciphertextB64 || !ivB64 || !tagB64 || !plaintextSha256) {
    const err = new Error("Encrypted backup payload is incomplete");
    err.statusCode = 400;
    throw err;
  }
  const decipher = crypto.createDecipheriv(
    ALGO,
    key,
    Buffer.from(ivB64, "base64")
  );
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  let plaintext;
  try {
    plaintext = Buffer.concat([
      decipher.update(Buffer.from(ciphertextB64, "base64")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    const err = new Error("Backup decryption failed (auth tag or ciphertext invalid)");
    err.statusCode = 400;
    throw err;
  }
  const actual = checksumTemplate(plaintext);
  if (actual !== plaintextSha256) {
    const err = new Error("Backup checksum mismatch after decrypt");
    err.statusCode = 400;
    throw err;
  }
  return plaintext;
}

export function generatePocKeyHex() {
  return crypto.randomBytes(KEY_BYTES).toString("hex");
}
