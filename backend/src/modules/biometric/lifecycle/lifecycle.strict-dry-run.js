/**
 * Strict no-write lifecycle dry-run.
 *
 * When ZK_BIOMETRIC_LIFECYCLE_STRICT_DRY_RUN=true:
 * - No DB INSERT/UPDATE/DELETE/UPSERT (enforced via write-blocking db proxy)
 * - No job/audit/auth/hold mutations
 * - No hardware COM (device port forced to noop)
 * - Returns in-memory simulated plans only
 *
 * When the flag is false/absent, callers keep existing behavior unchanged.
 */

import {
  allowlistedFingerIndexes,
  assertProductionApplyNotOnHold,
  resolveLifecycleHwAllowlist,
} from "./lifecycle.hardware-allowlist.js";
import {
  backupIdentityMatches,
  fingerIndexesFromBackup,
  isRestorableBackup,
  isStaffMapping,
  isVerifiedBackup,
  planExpireDelete,
  planRenewRestore,
} from "./lifecycle.orchestration.js";
import { isBiometricLifecycleEnabled } from "./lifecycle.gates.js";
import {
  decryptAndVerifyBackupFingers,
  loadLifecycleEncryptionKey,
} from "./lifecycle.crypto.js";

const WRITE_METHODS = new Set([
  "create",
  "createMany",
  "update",
  "updateMany",
  "upsert",
  "delete",
  "deleteMany",
  "executeRaw",
  "executeRawUnsafe",
]);

export function isStrictLifecycleDryRun(env = process.env) {
  return String(env.ZK_BIOMETRIC_LIFECYCLE_STRICT_DRY_RUN || "").toLowerCase() === "true";
}

export function assertStrictDryRunNoWrite(env = process.env, operation = "write") {
  if (!isStrictLifecycleDryRun(env)) return;
  const err = new Error(`Strict dry-run forbids database write: ${operation}`);
  err.code = "STRICT_DRY_RUN_WRITE_FORBIDDEN";
  err.statusCode = 503;
  throw err;
}

export function assertStrictDryRunNoHardware(env = process.env, operation = "hardware") {
  if (!isStrictLifecycleDryRun(env)) return;
  const err = new Error(`Strict dry-run forbids hardware operation: ${operation}`);
  err.code = "STRICT_DRY_RUN_HARDWARE_FORBIDDEN";
  err.statusCode = 503;
  throw err;
}

/**
 * Proxy a Prisma-like db so any mutating model method throws in strict mode.
 * Read methods (find*, count, aggregate, $queryRaw) pass through.
 */
export function createWriteBlockingDbProxy(db, env = process.env) {
  if (!isStrictLifecycleDryRun(env) || !db || typeof db !== "object") return db;

  const cache = new WeakMap();

  function wrapModel(model, modelName) {
    if (!model || typeof model !== "object") return model;
    if (cache.has(model)) return cache.get(model);
    const proxy = new Proxy(model, {
      get(target, prop, receiver) {
        const value = Reflect.get(target, prop, receiver);
        if (typeof value !== "function") return value;
        const name = String(prop);
        if (WRITE_METHODS.has(name) || name.startsWith("$execute")) {
          return async (...args) => {
            assertStrictDryRunNoWrite(env, `${modelName}.${name}`);
          };
        }
        return value.bind(target);
      },
    });
    cache.set(model, proxy);
    return proxy;
  }

  return new Proxy(db, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (prop === "_state") return value; // allow mock introspection in tests
      if (typeof prop === "symbol") return value;
      const key = String(prop);
      if (key === "$queryRaw" || key === "$queryRawUnsafe") {
        return typeof value === "function" ? value.bind(target) : value;
      }
      if (key === "$executeRaw" || key === "$executeRawUnsafe" || key === "$transaction") {
        if (typeof value !== "function") return value;
        return async (...args) => {
          assertStrictDryRunNoWrite(env, key);
        };
      }
      // Model namespaces (memberBiometric, biometricLifecycleJob, …)
      if (value && typeof value === "object") {
        return wrapModel(value, key);
      }
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

function membershipFullyPaidShape(membership, sumPayments, paymentStatus) {
  if (!membership) return false;
  const paid = sumPayments(membership.payments);
  return paymentStatus(membership.totalAmount, paid) === "PAID";
}

/**
 * Build in-memory expire/renew plans using read-only db access.
 * Never writes. Hardware is never invoked.
 */
export async function simulateStrictLifecycleDryRun(
  db,
  {
    env = process.env,
    expireMemberIds = [],
    renewals = [],
    at = new Date(),
    membershipHelpers = null,
  } = {}
) {
  if (!isStrictLifecycleDryRun(env)) {
    const err = new Error("simulateStrictLifecycleDryRun requires STRICT_DRY_RUN=true");
    err.code = "STRICT_DRY_RUN_REQUIRED";
    throw err;
  }
  if (!isBiometricLifecycleEnabled(env)) {
    return {
      strictDryRun: true,
      skipped: true,
      reason: "LIFECYCLE_DISABLED",
      plans: [],
    };
  }

  const guardedDb = createWriteBlockingDbProxy(db, env);
  const allowlist = resolveLifecycleHwAllowlist(env);
  const plans = [];

  // Lazy-load membership helpers to avoid circular imports at module load.
  let sumPayments;
  let paymentStatus;
  let calendarDate;
  if (membershipHelpers) {
    ({ sumPayments, paymentStatus, calendarDate } = membershipHelpers);
  } else {
    ({ sumPayments, paymentStatus } = await import("../../../utils/membershipCalcs.js"));
    ({ calendarDate } = await import("../attendance/attendance.helpers.js"));
  }

  function membershipValidNow(membership, when = at) {
    if (!membership) return false;
    if (membership.status !== "ACTIVE") return false;
    const today = calendarDate(when);
    const start = calendarDate(membership.startDate);
    const expiry = calendarDate(membership.expiryDate);
    if (today < start || today > expiry) return false;
    return true;
  }

  // --- Expire simulations ---
  const expireIds = [...new Set((expireMemberIds || []).filter(Boolean))];
  if (expireIds.length) {
    const mappings = await guardedDb.memberBiometric.findMany({
      where: { memberId: { in: expireIds } },
      include: { activeBackup: true, device: true },
    });
    for (const mapping of mappings) {
      if (isStaffMapping(mapping)) {
        plans.push({
          type: "EXPIRE_DELETE",
          memberId: mapping.memberId,
          memberBiometricId: mapping.id,
          status: "SKIPPED",
          reason: "STAFF_MAPPING",
          wouldMutateDb: false,
          wouldTouchHardware: false,
        });
        continue;
      }
      let backup = mapping.activeBackup;
      if (!backup && guardedDb.memberBiometricTemplateBackup?.findFirst) {
        backup = await guardedDb.memberBiometricTemplateBackup.findFirst({
          where: {
            memberBiometricId: mapping.id,
            status: { in: ["VERIFIED", "DELETED_ON_DEVICE", "RESTORED"] },
          },
          orderBy: { createdAt: "desc" },
        });
      }
      const plan = planExpireDelete({
        mapping,
        backup,
        device: mapping.device,
      });

      let applyHold = false;
      let applyHoldCode = null;
      try {
        assertProductionApplyNotOnHold(
          {
            mappingId: mapping.id,
            memberBiometricId: mapping.id,
          },
          env
        );
      } catch (e) {
        applyHold = true;
        applyHoldCode = e.code || "HW_APPLY_HOLD";
      }

      plans.push({
        type: "EXPIRE_DELETE",
        memberId: mapping.memberId,
        memberBiometricId: mapping.id,
        deviceId: mapping.deviceId,
        deviceUserId: String(mapping.deviceUserId),
        backupId: backup?.id ?? null,
        plan,
        applyHold,
        applyHoldCode,
        wouldDelete: Boolean(plan.mayDelete) && plan.action === "DELETE" && !applyHold,
        wouldMutateDb: false,
        wouldTouchHardware: false,
        simulated: {
          dryRun: true,
          applied: false,
          wouldDelete: plan.action === "DELETE",
          fingerIndexes: plan.fingerIndexes || [],
          authWouldDisable: Boolean(plan.disableAuth),
          note: applyHold
            ? "APPLY_HOLD blocks hardware even if APPLY later enabled"
            : "Strict dry-run: plan only",
        },
      });
    }
  }

  // --- Renew simulations ---
  for (const item of renewals || []) {
    const { memberId, renewedMembership } = item || {};
    if (!memberId || !renewedMembership) {
      plans.push({
        type: "RENEW_RESTORE",
        status: "SKIPPED",
        reason: "MISSING_INPUT",
        wouldMutateDb: false,
        wouldTouchHardware: false,
      });
      continue;
    }

    let membership = renewedMembership;
    if (!Array.isArray(membership.payments) && guardedDb.membership?.findUnique) {
      const reloaded = await guardedDb.membership.findUnique({
        where: { id: membership.id },
        include: { payments: true },
      });
      if (reloaded) membership = reloaded;
    }

    const fullyPaid = membershipFullyPaidShape(membership, sumPayments, paymentStatus);
    const valid = membershipValidNow(membership, at);
    if (!fullyPaid || !valid) {
      plans.push({
        type: "RENEW_RESTORE",
        memberId,
        status: "SKIPPED",
        reason: !fullyPaid ? "PAYMENT_INCOMPLETE" : "MEMBERSHIP_INVALID",
        fullyPaid,
        valid,
        wouldMutateDb: false,
        wouldTouchHardware: false,
      });
      continue;
    }

    const mappings = await guardedDb.memberBiometric.findMany({
      where: { memberId },
      include: { activeBackup: true, device: true },
    });

    if (guardedDb.member?.findUnique) {
      const member = await guardedDb.member.findUnique({
        where: { id: memberId },
        select: { memberCode: true },
      });
      if (member?.memberCode) {
        for (const mapping of mappings) mapping.memberCode = member.memberCode;
      }
    }

    for (const mapping of mappings) {
      if (isStaffMapping(mapping) || mapping.enrollmentStatus === "NOT_ENROLLED") {
        continue;
      }
      let backup = mapping.activeBackup;
      if (!isRestorableBackup(backup) && guardedDb.memberBiometricTemplateBackup?.findFirst) {
        backup = await guardedDb.memberBiometricTemplateBackup.findFirst({
          where: {
            memberBiometricId: mapping.id,
            status: { in: ["VERIFIED", "DELETED_ON_DEVICE"] },
          },
          orderBy: { createdAt: "desc" },
        });
      }
      if (!isRestorableBackup(backup) && !isVerifiedBackup(backup)) {
        plans.push({
          type: "RENEW_RESTORE",
          memberId,
          memberBiometricId: mapping.id,
          status: "SKIPPED",
          reason: "NO_RESTORABLE_BACKUP",
          wouldMutateDb: false,
          wouldTouchHardware: false,
        });
        continue;
      }
      if (!backupIdentityMatches({ backup, device: mapping.device, mapping })) {
        plans.push({
          type: "RENEW_RESTORE",
          memberId,
          memberBiometricId: mapping.id,
          status: "SKIPPED",
          reason: "BACKUP_IDENTITY_MISMATCH",
          wouldMutateDb: false,
          wouldTouchHardware: false,
        });
        continue;
      }

      const backupFingers = fingerIndexesFromBackup(backup);
      const allowedSet = new Set(
        allowlistedFingerIndexes(allowlist, {
          mappingId: mapping.id,
          memberId: mapping.memberId,
          deviceId: mapping.deviceId,
          deviceUserId: mapping.deviceUserId,
          memberCode: mapping.memberCode,
        }).map(Number)
      );
      const allowedFingers = backupFingers.filter((f) => allowedSet.has(Number(f)));
      if (!allowedFingers.length) {
        plans.push({
          type: "RENEW_RESTORE",
          memberId,
          memberBiometricId: mapping.id,
          status: "SKIPPED",
          reason: "NO_ALLOWLISTED_FINGER_INDEX",
          wouldMutateDb: false,
          wouldTouchHardware: false,
        });
        continue;
      }

      let decryptOk = false;
      let decryptError = null;
      try {
        const plain = decryptAndVerifyBackupFingers(backup, loadLifecycleEncryptionKey(env));
        decryptOk = plain.length > 0;
        for (const p of plain) p.template = null;
      } catch (e) {
        decryptError = e.code || (e instanceof Error ? e.message : String(e));
      }

      let applyHold = false;
      let applyHoldCode = null;
      try {
        assertProductionApplyNotOnHold({ mappingId: mapping.id }, env);
      } catch (e) {
        applyHold = true;
        applyHoldCode = e.code || "HW_APPLY_HOLD";
      }

      const plan = planRenewRestore({
        mapping,
        backup,
        device: mapping.device,
        membershipFullyPaid: fullyPaid,
        membershipValid: valid,
        deviceOnline: true,
        restoreVerified: false,
        alreadyOnDeviceVerified: false,
        checksumValid: decryptOk,
      });

      plans.push({
        type: "RENEW_RESTORE",
        memberId,
        memberBiometricId: mapping.id,
        deviceId: mapping.deviceId,
        deviceUserId: String(mapping.deviceUserId),
        backupId: backup.id,
        membershipId: membership.id,
        plan,
        decryptOk,
        decryptError,
        applyHold,
        applyHoldCode,
        allowedFingers,
        wouldRestore:
          plan.action === "RESTORE" && decryptOk && !applyHold,
        wouldMutateDb: false,
        wouldTouchHardware: false,
        simulated: {
          dryRun: true,
          applied: false,
          wouldRestore: plan.action === "RESTORE",
          fingerIndexes: allowedFingers,
          authEnabled: false,
          restoreRequiredUntilVerified: true,
          note: applyHold
            ? "APPLY_HOLD blocks hardware restore"
            : "Strict dry-run: plan only",
        },
      });
    }
  }

  return {
    strictDryRun: true,
    skipped: false,
    plans,
    summary: {
      total: plans.length,
      expire: plans.filter((p) => p.type === "EXPIRE_DELETE").length,
      renew: plans.filter((p) => p.type === "RENEW_RESTORE").length,
      applyHolds: plans.filter((p) => p.applyHold).length,
      wouldTouchHardware: 0,
      wouldMutateDb: 0,
    },
  };
}
