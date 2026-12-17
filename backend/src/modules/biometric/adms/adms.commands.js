/**
 * ADMS / PUSH command queue: enqueue → device GET /iclock/getrequest →
 * POST /iclock/devicecmd ACK. Used by lifecycle ADMS device port.
 */
import { randomBytes } from "node:crypto";
import { prisma } from "../../../lib/prisma.js";

/** @type {Map<string, { resolve: Function, reject: Function, timer: NodeJS.Timeout }>} */
const waiters = new Map();

let cmdSeq = 0;

/** ZK docs: CmdID length should not exceed 16. */
export function nextAdmsCmdId() {
  cmdSeq = (cmdSeq + 1) % 10000;
  // 10-digit time slice + 4-digit seq = 14 chars
  return `${String(Date.now() % 10_000_000_000).padStart(10, "0")}${String(cmdSeq).padStart(4, "0")}`;
}

/**
 * Parse device /iclock/devicecmd reply from query and/or body.
 * Body is often: ID=123&Return=0&CMD=ENROLL_FP
 */
export function parseAdmsDeviceCmdPayload(query = {}, body = "") {
  const q = query && typeof query === "object" ? query : {};
  let cmdId = q.CmdID ?? q.ID ?? q.id ?? q.CmdId ?? null;
  let returnCode = q.Return ?? q.return ?? q.RETURN ?? null;

  const raw =
    typeof body === "string"
      ? body
      : Buffer.isBuffer(body)
        ? body.toString("utf8")
        : body == null
          ? ""
          : String(body);
  if (raw.trim()) {
    const params = new URLSearchParams(
      raw.includes("=") && !raw.trim().startsWith("{")
        ? raw.trim().replace(/^\?/, "")
        : ""
    );
    if (!cmdId) cmdId = params.get("ID") || params.get("CmdID") || params.get("id");
    if (returnCode == null || returnCode === "") {
      returnCode = params.get("Return") || params.get("return");
    }
    // Also accept "ID=1&Return=0" split manually if URLSearchParams missed
    if (!cmdId) {
      const idMatch = raw.match(/(?:^|[&?])ID=([^&\s]+)/i);
      if (idMatch) cmdId = idMatch[1];
    }
    if (returnCode == null || returnCode === "") {
      const retMatch = raw.match(/(?:^|[&?])Return=([^&\s]+)/i);
      if (retMatch) returnCode = retMatch[1];
    }
  }

  return {
    cmdId: cmdId != null ? String(cmdId).trim() : "",
    returnCode: returnCode != null ? String(returnCode).trim() : "",
  };
}

export function nextAdmsBatchId() {
  return `b_${Date.now().toString(36)}_${randomBytes(4).toString("hex")}`;
}

/**
 * ZK PUSH wire line for one command.
 * @param {string} cmdId
 * @param {string} body e.g. "DATA DELETE FINGERTMP PIN=3\tFID=0"
 */
export function formatAdmsCommandLine(cmdId, body) {
  const id = String(cmdId || "").trim();
  const payload = String(body || "").trim();
  if (!id || !payload) throw new Error("ADMS command requires cmdId and body");
  return `C:${id}:${payload}`;
}

export function buildDeleteFingerCommand({ pin, fingerIndex }) {
  const FID = Number(fingerIndex);
  return `DATA DELETE FINGERTMP PIN=${String(pin)}\tFID=${FID}`;
}

/** Delete all fingerprint templates for a PIN (keep USERINFO). */
export function buildDeleteAllFingersCommand({ pin }) {
  return `DATA DELETE FINGERTMP PIN=${String(pin)}`;
}

/** Remove user (and templates) from device — used for ADMS expire without backup. */
export function buildDeleteUserCommand({ pin }) {
  return `DATA DELETE USERINFO PIN=${String(pin)}`;
}

/** Ask device to resync users/FP to server via OPERLOG (pull templates). */
export function buildCheckCommand() {
  return "CHECK";
}

export function buildQueryFingerCommand({ pin, fingerIndex = 0 }) {
  return `DATA QUERY FINGERTMP PIN=${String(pin)}\tFingerID=${Number(fingerIndex)}`;
}

/**
 * Remote fingerprint enroll on device (PUSH 12.6.1).
 * Wire: C:id:ENROLL_FP PIN=..\tFID=..\tRETRY=..\tOVERWRITE=..
 */
export function buildEnrollFpCommand({
  pin,
  fingerIndex = 0,
  retry = 3,
  overwrite = 1,
} = {}) {
  const FID = Number(fingerIndex);
  const r = Number.isFinite(Number(retry)) ? Number(retry) : 3;
  const o = Number(overwrite) ? 1 : 0;
  return `ENROLL_FP PIN=${String(pin)}\tFID=${FID}\tRETRY=${r}\tOVERWRITE=${o}`;
}

export function buildUpdateUserCommand({ pin, name = "MEM", grp = 1 } = {}) {
  const safeName = String(name || "MEM")
    .replace(/[\t\r\n]/g, " ")
    .slice(0, 24);
  const group = Number(grp) ? 1 : 0;
  // Common PUSH dialect: "DATA UPDATE USERINFO PIN=..\tName=.."
  // Grp=0 disables the user on-device without deleting USERINFO / Name.
  return [
    `DATA UPDATE USERINFO PIN=${String(pin)}`,
    `Name=${safeName}`,
    "Pri=0",
    "Passwd=",
    "Card=",
    `Grp=${group}`,
    "TZ=0000000100000000",
    "Verify=0",
  ].join("\t");
}

/** Invalidate one fingerprint template (Valid=0) without removing USERINFO. */
export function buildInvalidateFingerCommand({ pin, fingerIndex = 0 } = {}) {
  const FID = Number(fingerIndex);
  return [
    `DATA UPDATE FINGERTMP PIN=${String(pin)}`,
    `FID=${FID}`,
    "Size=0",
    "Valid=0",
    "TMP=",
  ].join("\t");
}

export function buildUpdateFingerCommand({ pin, fingerIndex, template, valid = 1 }) {
  const tmp = String(template || "");
  const FID = Number(fingerIndex);
  return [
    `DATA UPDATE FINGERTMP PIN=${String(pin)}`,
    `FID=${FID}`,
    `Size=${tmp.length}`,
    `Valid=${Number(valid) ? 1 : 0}`,
    `TMP=${tmp}`,
  ].join("\t");
}

/**
 * @param {object} opts
 * @param {string} opts.sn
 * @param {string} opts.body
 * @param {string} [opts.batchId]
 * @param {string} [opts.jobId]
 * @param {string} [opts.purpose]
 * @param {string} [opts.deviceId]
 * @param {string} [opts.cmdId]
 */
export async function enqueueAdmsCommand(opts = {}) {
  const sn = String(opts.sn || "").trim();
  if (!sn) throw new Error("enqueueAdmsCommand requires sn");
  const cmdId = String(opts.cmdId || nextAdmsCmdId());
  const fullLine = formatAdmsCommandLine(cmdId, opts.body);
  const row = await prisma.admsDeviceCommand.create({
    data: {
      sn,
      cmdId,
      fullLine,
      status: "PENDING",
      batchId: opts.batchId || null,
      jobId: opts.jobId || null,
      purpose: opts.purpose || null,
      deviceId: opts.deviceId || null,
    },
  });
  return row;
}

/**
 * Enqueue several commands as one batch.
 * @returns {{ batchId: string, commands: object[] }}
 */
export async function enqueueAdmsBatch({
  sn,
  bodies = [],
  jobId = null,
  deviceId = null,
  purposes = [],
} = {}) {
  const batchId = nextAdmsBatchId();
  const commands = [];
  for (let i = 0; i < bodies.length; i += 1) {
    const row = await enqueueAdmsCommand({
      sn,
      body: bodies[i],
      batchId,
      jobId,
      deviceId,
      purpose: purposes[i] || null,
    });
    commands.push(row);
  }
  return { batchId, commands };
}

/**
 * Device poll: oldest PENDING for SN → SENT, return wire line (or null).
 */
export async function dequeueNextAdmsCommand(sn) {
  const serial = String(sn || "").trim();
  if (!serial) return null;

  const row = await prisma.admsDeviceCommand.findFirst({
    where: { sn: serial, status: "PENDING" },
    orderBy: { createdAt: "asc" },
  });
  if (!row) return null;

  const updated = await prisma.admsDeviceCommand.updateMany({
    where: { id: row.id, status: "PENDING" },
    data: { status: "SENT", sentAt: new Date() },
  });
  if (updated.count !== 1) {
    // Lost race — try again once
    return dequeueNextAdmsCommand(serial);
  }
  return { ...row, status: "SENT", sentAt: new Date() };
}

function settleWaiter(cmdId, result) {
  const key = String(cmdId);
  const w = waiters.get(key);
  if (!w) return;
  clearTimeout(w.timer);
  waiters.delete(key);
  if (result.ok) w.resolve(result);
  else w.reject(Object.assign(new Error(result.error || "ADMS_CMD_FAILED"), result));
}

/**
 * Device command result callback.
 */
export async function acknowledgeAdmsCommand({ cmdId, returnCode, sn = null } = {}) {
  const id = String(cmdId ?? "").trim();
  if (!id) {
    return { ok: false, code: "MISSING_CMD_ID" };
  }
  const code = String(returnCode ?? "").trim();
  const success = code === "" || code === "0" || code.toLowerCase() === "ok";

  const existing = await prisma.admsDeviceCommand.findUnique({ where: { cmdId: id } });
  if (!existing) {
    settleWaiter(id, {
      ok: false,
      code: "UNKNOWN_CMD",
      error: "Unknown CmdID",
      returnCode: code || null,
    });
    return { ok: false, code: "UNKNOWN_CMD" };
  }
  if (sn && String(existing.sn) !== String(sn).trim()) {
    return { ok: false, code: "SN_MISMATCH" };
  }

  await prisma.admsDeviceCommand.update({
    where: { id: existing.id },
    data: {
      status: success ? "ACKED" : "FAILED",
      returnCode: code || (success ? "0" : "ERR"),
      errorMessage: success ? null : `Device return ${code || "ERR"}`,
      completedAt: new Date(),
    },
  });

  settleWaiter(id, {
    ok: success,
    cmdId: id,
    batchId: existing.batchId,
    returnCode: code || "0",
    error: success ? null : `Device return ${code || "ERR"}`,
  });

  return { ok: success, cmdId: id, batchId: existing.batchId };
}

/**
 * Wait until a single command is ACKED or FAILED / timeout.
 * Settles via in-process /iclock/devicecmd callback when available, and also
 * polls DB so ACK from another process (e.g. VPS) still completes the wait.
 */
export function waitForAdmsCommand(cmdId, timeoutMs = 120_000) {
  const id = String(cmdId);
  return new Promise((resolve, reject) => {
    let pollTimer = null;
    const clearPoll = () => {
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    };

    const timer = setTimeout(() => {
      clearPoll();
      waiters.delete(id);
      reject(
        Object.assign(new Error("ADMS_CMD_TIMEOUT"), {
          code: "ADMS_CMD_TIMEOUT",
          cmdId: id,
        })
      );
    }, Math.max(5_000, Number(timeoutMs) || 120_000));

    waiters.set(id, {
      resolve: (result) => {
        clearPoll();
        resolve(result);
      },
      reject: (err) => {
        clearPoll();
        reject(err);
      },
      timer,
    });

    const checkDb = () =>
      prisma.admsDeviceCommand
        .findUnique({ where: { cmdId: id } })
        .then((row) => {
          if (!row || !waiters.has(id)) return;
          if (row.status === "ACKED") {
            settleWaiter(id, {
              ok: true,
              cmdId: id,
              batchId: row.batchId,
              returnCode: row.returnCode || "0",
            });
          } else if (row.status === "FAILED" || row.status === "EXPIRED") {
            settleWaiter(id, {
              ok: false,
              cmdId: id,
              batchId: row.batchId,
              returnCode: row.returnCode,
              error: row.errorMessage || row.status,
              code: row.status,
            });
          }
        })
        .catch(() => {});

    void checkDb();
    pollTimer = setInterval(() => void checkDb(), 1500);
    if (typeof pollTimer.unref === "function") pollTimer.unref();
  });
}

/**
 * Wait for every command in a batch to finish successfully.
 * @param {object} [opts]
 * @param {string[]} [opts.tolerateReturnCodes] device Return codes treated as OK
 * @param {string[]|null} [opts.requirePurposes] purposes that must be ACKED (not merely tolerated)
 */
export async function waitForAdmsBatch(batchId, timeoutMs = 180_000, opts = {}) {
  const tolerate = new Set(
    (opts.tolerateReturnCodes || []).map((c) => String(c))
  );
  const requirePurposes = Array.isArray(opts.requirePurposes)
    ? opts.requirePurposes.map(String)
    : null;

  const rows = await prisma.admsDeviceCommand.findMany({
    where: { batchId: String(batchId) },
    orderBy: { createdAt: "asc" },
  });
  if (!rows.length) {
    return { ok: false, code: "EMPTY_BATCH", error: "No commands in batch" };
  }
  const perCmd = Math.max(
    10_000,
    Math.floor((Number(timeoutMs) || 180_000) / Math.max(1, rows.length))
  );

  const isToleratedFailure = (rowOrErr) => {
    const code = String(rowOrErr?.returnCode ?? "").trim();
    return code !== "" && tolerate.has(code);
  };

  try {
    for (const row of rows) {
      if (row.status === "ACKED") continue;
      if (row.status === "FAILED" || row.status === "EXPIRED") {
        if (isToleratedFailure(row)) continue;
        return {
          ok: false,
          code: row.status,
          error: row.errorMessage || row.status,
          cmdId: row.cmdId,
          returnCode: row.returnCode,
        };
      }
      try {
        await waitForAdmsCommand(row.cmdId, perCmd);
      } catch (error) {
        if (isToleratedFailure(error)) continue;
        return {
          ok: false,
          code: error.code || "ADMS_BATCH_FAILED",
          error: error.message || String(error),
          cmdId: error.cmdId || row.cmdId,
          returnCode: error.returnCode || null,
        };
      }
    }

    if (requirePurposes?.length) {
      const fresh = await prisma.admsDeviceCommand.findMany({
        where: { batchId: String(batchId) },
      });
      for (const purpose of requirePurposes) {
        const hit = fresh.find((r) => String(r.purpose || "") === purpose);
        if (!hit || hit.status !== "ACKED") {
          return {
            ok: false,
            code: "REQUIRED_PURPOSE_NOT_ACKED",
            error: `Required purpose ${purpose} was not ACKED`,
            purpose,
          };
        }
      }
    }

    return { ok: true, batchId, count: rows.length };
  } catch (error) {
    return {
      ok: false,
      code: error.code || "ADMS_BATCH_FAILED",
      error: error.message || String(error),
      cmdId: error.cmdId || null,
    };
  }
}

export function admsOnlineWindowMs(env = process.env) {
  const n = Number(env.ZK_ADMS_ONLINE_WINDOW_MS);
  return Number.isFinite(n) && n > 0 ? n : 180_000;
}

export function admsCommandTimeoutMs(env = process.env) {
  const n = Number(env.ZK_ADMS_CMD_TIMEOUT_MS);
  return Number.isFinite(n) && n > 0 ? n : 120_000;
}

/** @internal test helper */
export function _clearAdmsWaitersForTests() {
  for (const [, w] of waiters) clearTimeout(w.timer);
  waiters.clear();
}
