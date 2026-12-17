/**
 * Phase 8N.17 — database-driven eligibility scans (no hardcoded member codes).
 *
 * Discovers members eligible for EXPIRE_DELETE / RENEW_RESTORE from mapping +
 * membership state, then reuses enqueueExpireDeleteJobs / enqueueRenewRestoreJobs.
 * Pilot scope, APPLY_HOLD, backup verification, and conflict rules remain in enqueue.
 */

import { calendarDate } from "../attendance/attendance.helpers.js";
import {
  isBiometricLifecycleEnabled,
  isStrictLifecycleDryRun,
} from "./lifecycle.gates.js";
import {
  filterMemberIdsForLifecycleScope,
  getLifecyclePilotMemberCodes,
  isLifecyclePilotOnlyMode,
} from "./lifecycle.pilot.js";
import { isStaffMapping } from "./lifecycle.orchestration.js";
import {
  enqueueExpireDeleteJobs,
  enqueueRenewRestoreJobs,
} from "./lifecycle.service.js";
import {
  evaluateRenewRestoreMembershipGates,
  membershipFullyPaidForRenew,
} from "./lifecycle.renew-restore-eligibility.js";
import { selectCurrentMembership } from "../../membership/membership-latest.helper.js";

export function isLifecycleAutoScanEnabled(env = process.env) {
  const flag = String(env.ZK_BIOMETRIC_LIFECYCLE_AUTO_SCAN || "true").toLowerCase();
  if (flag === "false" || flag === "0" || flag === "off") return false;
  return true;
}

/**
 * Member IDs with ON_DEVICE enrolled mappings still physically present.
 * Backup is NOT required here: ADMS enroll often has no COM/OPERLOG backup and
 * enqueueExpireDeleteJobs allows ZK_ADMS_EXPIRE_DELETE_WITHOUT_BACKUP.
 * Membership EXPIRED/no-ACTIVE gates are applied inside enqueueExpireDeleteJobs.
 *
 * @param {import("@prisma/client").PrismaClient} db
 */
export async function findExpireDeleteCandidateMemberIds(
  db,
  { env = process.env, limit = 500 } = {}
) {
  if (!db?.memberBiometric?.findMany) return [];

  const rows = await db.memberBiometric.findMany({
    where: {
      enrollmentStatus: "ENROLLED",
      deviceTemplateState: "ON_DEVICE",
      status: "ACTIVE",
    },
    select: {
      id: true,
      memberId: true,
      member: { select: { memberCode: true } },
    },
    take: Math.max(1, Math.min(Number(limit) || 500, 2000)),
  });

  const memberCodeById = new Map();
  const ids = [];
  for (const row of rows || []) {
    if (isStaffMapping(row)) continue;
    if (row.member?.memberCode) {
      memberCodeById.set(row.memberId, row.member.memberCode);
    }
    ids.push(row.memberId);
  }

  let unique = [...new Set(ids)];
  if (isLifecyclePilotOnlyMode(env)) {
    unique = filterMemberIdsForLifecycleScope(unique, memberCodeById, env);
  }
  return unique;
}

/**
 * Members whose mapping needs restore (REMOVED / restoreRequired).
 * Backup is optional: ADMS renew can RE_ENROLL via ENROLL_FP when
 * ZK_ADMS_RENEW_REENROLL_WITHOUT_BACKUP is enabled.
 *
 * @param {import("@prisma/client").PrismaClient} db
 */
export async function findRenewRestoreCandidateMemberIds(
  db,
  { env = process.env, at = new Date(), limit = 500 } = {}
) {
  if (!db?.memberBiometric?.findMany) return [];

  const rows = await db.memberBiometric.findMany({
    where: {
      enrollmentStatus: "ENROLLED",
      status: "ACTIVE",
      OR: [
        { deviceTemplateState: "REMOVED" },
        { restoreRequiredUntilVerified: true },
      ],
    },
    select: {
      id: true,
      memberId: true,
      member: { select: { memberCode: true } },
    },
    take: Math.max(1, Math.min(Number(limit) || 500, 2000)),
  });

  const memberCodeById = new Map();
  const candidateIds = [];
  for (const row of rows || []) {
    if (isStaffMapping(row)) continue;
    if (row.member?.memberCode) {
      memberCodeById.set(row.memberId, row.member.memberCode);
    }
    candidateIds.push(row.memberId);
  }

  let unique = [...new Set(candidateIds)];
  if (isLifecyclePilotOnlyMode(env)) {
    unique = filterMemberIdsForLifecycleScope(unique, memberCodeById, env);
  }
  if (!unique.length) return [];

  if (!db?.membership?.findMany) return unique;

  const memberships = await db.membership.findMany({
    where: { memberId: { in: unique } },
    include: { payments: true },
  });
  const byMember = new Map();
  for (const m of memberships || []) {
    const list = byMember.get(m.memberId) || [];
    list.push(m);
    byMember.set(m.memberId, list);
  }

  const eligible = [];
  for (const memberId of unique) {
    const list = byMember.get(memberId) || [];
    const selected = selectCurrentMembership(list, {
      now: at,
      requireFullyPaid: true,
    });
    const current =
      selected?.membership ||
      list.find((x) => String(x.status) === "ACTIVE") ||
      null;
    const gates = evaluateRenewRestoreMembershipGates({
      renewedMembership: current,
      lifecycleEnabled: true,
      at,
    });
    if (!gates.allowed) continue;
    if (!membershipFullyPaidForRenew(current)) continue;
    eligible.push(memberId);
  }
  return eligible;
}

/**
 * One automatic scan tick: enqueue expire + renew for DB-discovered candidates.
 * Idempotent via enqueue services. Never bypasses ENABLED/pilot/strict dry-run.
 *
 * @param {import("@prisma/client").PrismaClient} db
 */
export async function runAutomaticLifecycleEligibilityScan(
  db,
  {
    env = process.env,
    at = new Date(),
    enqueueExpire = enqueueExpireDeleteJobs,
    enqueueRenew = enqueueRenewRestoreJobs,
    limit = 200,
  } = {}
) {
  if (!isBiometricLifecycleEnabled(env)) {
    return { skipped: true, reason: "LIFECYCLE_DISABLED" };
  }
  if (!isLifecycleAutoScanEnabled(env)) {
    return { skipped: true, reason: "AUTO_SCAN_DISABLED" };
  }
  if (isStrictLifecycleDryRun(env)) {
    return { skipped: true, reason: "STRICT_DRY_RUN" };
  }

  const expireMemberIds = await findExpireDeleteCandidateMemberIds(db, {
    env,
    limit,
  });
  const renewMemberIds = await findRenewRestoreCandidateMemberIds(db, {
    env,
    at,
    limit,
  });

  const expireResult =
    expireMemberIds.length > 0
      ? await enqueueExpire(db, { memberIds: expireMemberIds, at, env })
      : { skipped: false, enqueued: [], reason: "NO_EXPIRE_CANDIDATES" };

  const renewResults = [];
  for (const memberId of renewMemberIds) {
    // Load latest ACTIVE membership for enqueueRenewRestoreJobs shape.
    let renewedMembership = null;
    if (db?.membership?.findMany) {
      const list = await db.membership.findMany({
        where: { memberId },
        include: { payments: true },
      });
      const selected = selectCurrentMembership(list || [], {
        now: at,
        requireFullyPaid: true,
      });
      renewedMembership =
        selected?.membership ||
        (list || []).find((m) => String(m.status) === "ACTIVE") ||
        null;
    }
    if (!renewedMembership) continue;
    const result = await enqueueRenew(db, {
      memberId,
      renewedMembership,
      at,
      env,
    });
    renewResults.push({
      memberId,
      enqueued: result.enqueued?.length ?? 0,
      skipped: Boolean(result.skipped),
      reason: result.reason || null,
    });
  }

  return {
    skipped: false,
    at: at.toISOString(),
    calendarDate: calendarDate(at),
    pilotOnly: isLifecyclePilotOnlyMode(env),
    pilotCodes: getLifecyclePilotMemberCodes(env),
    expireCandidates: expireMemberIds.length,
    expireEnqueued: expireResult.enqueued?.length ?? 0,
    expireSkipped: Boolean(expireResult.skipped),
    expireReason: expireResult.reason || null,
    renewCandidates: renewMemberIds.length,
    renewEnqueued: renewResults.reduce((n, r) => n + r.enqueued, 0),
    renewResults,
  };
}
