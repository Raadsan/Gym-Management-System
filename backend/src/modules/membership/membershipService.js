import { assertBranch } from "../../lib/assertBranch.js";
import { prisma } from "../../lib/prisma.js";
import {
  attendanceDateValue,
  calendarDate,
} from "../biometric/attendance/attendance.helpers.js";
import { resolveMembershipBiometricStatus } from "../biometric/device-authorization/biometric-status.helper.js";
import {
  addMonths,
  calcPricing,
  paymentStatus,
  resolveMembershipStatus,
  sumPayments,
  toMembershipCalendarDate,
} from "../../utils/membershipCalcs.js";
import {
  generateMemberCode,
  generateMembershipNumber,
} from "../../utils/generateCodes.js";
import {
  filterLatestMemberships,
  orderMembershipHistory,
  paginateMembershipRows,
  selectLastIssuedMembershipPerMember,
  selectLatestMembershipPerMember,
  summarizeLatestMembershipStats,
} from "./membership-latest.helper.js";
import {
  applyRenewalAuthorizationDbUpdate,
  decideLifecycleOwnedRenewalSkip,
  planRenewalBiometricReactivation,
} from "./membership-renewal-reactivation.helper.js";
import { filterActivationCandidates } from "./membership-expiry-activation.helper.js";
import { evaluateEnrollmentAffordance } from "../biometric/enrollment/enrollment-affordance.helper.js";

const membershipIncludeBase = {
  member: { include: { branch: true } },
  plan: true,
  planPrice: true,
  trainingType: true,
  shift: { include: { workingDays: true } },
  renewals: { orderBy: { renewalNumber: "desc" } },
};

/** Full include when DB + Prisma client have the payments relation. */
export const membershipInclude = {
  ...membershipIncludeBase,
  payments: { orderBy: { paymentDate: "desc" } },
};

let paymentsRelationReady = null;

async function resolvePaymentsSupport() {
  if (paymentsRelationReady !== null) return paymentsRelationReady;
  try {
    await prisma.membership.findFirst({
      include: { payments: true },
    });
    paymentsRelationReady = true;
  } catch {
    paymentsRelationReady = false;
  }
  return paymentsRelationReady;
}

export async function membershipListInclude() {
  return (await resolvePaymentsSupport())
    ? membershipInclude
    : membershipIncludeBase;
}

export async function findMemberships(args) {
  const include = await membershipListInclude();
  try {
    return await prisma.membership.findMany({ ...args, include });
  } catch (error) {
    const msg = error?.message ?? "";
    if (msg.includes("payments") || msg.includes("membership_payments")) {
      return prisma.membership.findMany({ ...args, include: membershipIncludeBase });
    }
    throw error;
  }
}

export async function findMembershipById(id) {
  const include = await membershipListInclude();
  try {
    return await prisma.membership.findUniqueOrThrow({ where: { id }, include });
  } catch (error) {
    const msg = error?.message ?? "";
    if (msg.includes("payments") || msg.includes("membership_payments")) {
      return prisma.membership.findUniqueOrThrow({
        where: { id },
        include: membershipIncludeBase,
      });
    }
    throw error;
  }
}

export function mapMembershipRow(m, biometrics, options = {}) {
  const paidAmount = sumPayments(m.payments ?? []);
  const totalAmount = Number(m.totalAmount);
  const remainingBalance = Math.max(
    0,
    Number((totalAmount - paidAmount).toFixed(2))
  );
  const payStatus = paymentStatus(totalAmount, paidAmount);
  const effectiveStatus =
    m.status === "SUSPENDED" || m.status === "CANCELLED"
      ? m.status
      : resolveMembershipStatus({ expiryDate: m.expiryDate });

  const mapped = {
    ...m,
    status: effectiveStatus,
    paidAmount,
    remainingBalance,
    paymentStatus: payStatus,
    memberCode: m.member?.memberCode,
    fullName: m.member?.fullName,
    phone: m.member?.phone,
    gender: m.member?.gender,
    branchId: m.member?.branchId,
    branchName: m.member?.branch?.branchName,
    planName: m.plan?.name,
    trainingTypeName: m.trainingType?.name,
    shiftName: m.shift?.name,
  };

  if (biometrics !== undefined) {
    const bio = resolveMembershipBiometricStatus({
      membership: { ...m, status: effectiveStatus },
      biometrics,
    });
    mapped.enrollmentStatus = bio.enrollmentStatus;
    mapped.authorizationStatus = bio.authorizationStatus;
    mapped.biometricStatus = bio.biometricStatus;
    mapped.restoreRequiredUntilVerified = Boolean(
      bio.restoreRequiredUntilVerified ??
        (Array.isArray(biometrics) &&
          biometrics.some((b) => b && b.restoreRequiredUntilVerified === true))
    );
    mapped.deviceTemplateState =
      bio.deviceTemplateState ??
      (Array.isArray(biometrics)
        ? biometrics.find((b) => b && b.enrollmentStatus !== "NOT_ENROLLED")
            ?.deviceTemplateState ?? null
        : null);

    const membershipEligible =
      effectiveStatus === "ACTIVE" &&
      payStatus === "PAID" &&
      remainingBalance <= 0;
    const affordance = evaluateEnrollmentAffordance({
      membershipEligible,
      biometricStatus: bio.biometricStatus,
      biometrics,
      openLifecycleJobs: options.openLifecycleJobs ?? [],
    });
    mapped.canEnrollFingerprint = affordance.canEnroll;
    mapped.enrollmentBlockReason = affordance.reason;
  }

  return mapped;
}

/**
 * Trigger single-member biometric authorization & device sync (non-fatal).
 * Preserves fingerprint templates and never touches staff or historical records.
 */
export async function triggerMemberBiometricSync(memberId, reason, options = {}) {
  if (!memberId) return null;
  try {
    const { syncMemberDeviceUsers } = await import(
      "../biometric/device-authorization/device-authorization.service.js"
    );
    return await syncMemberDeviceUsers(memberId, {
      reason,
      at: options.at,
      apply: options.apply !== false,
    });
  } catch (error) {
    console.error(
      `[biometric-sync:${reason}] failed for member ${memberId}:`,
      error instanceof Error ? error.message : error
    );
    return null;
  }
}

/**
 * Align Membership.status with expiry using Africa/Mogadishu calendar day
 * (same boundary as attendance chooseMembership / classifyMembership).
 *
 * When memberships transition between ACTIVE and EXPIRED, immediately updates
 * MemberBiometric.authorizationStatus and (unless syncDevice: false) queues
 * targeted device authorization sync for ONLY those transitioned members.
 */
export async function syncMembershipStatuses(at = new Date(), options = {}) {
  // Optional `options.db` / sync hooks for isolated tests; production defaults unchanged.
  const db = options.db ?? prisma;
  const startOfToday = attendanceDateValue(at);

  const expiring = await db.membership.findMany({
    where: {
      expiryDate: { lt: startOfToday },
      status: { not: "EXPIRED" },
    },
    select: { id: true, memberId: true },
  });

  if (expiring.length > 0) {
    await db.membership.updateMany({
      where: { id: { in: expiring.map((r) => r.id) } },
      data: { status: "EXPIRED" },
    });
  }

  const activatingCandidates = await db.membership.findMany({
    where: {
      expiryDate: { gte: startOfToday },
      status: { in: ["EXPIRED", "PENDING"] },
    },
    select: { id: true, memberId: true, status: true },
  });

  // Dual-ACTIVE guard: never reactivate EXPIRED/PENDING when the member
  // already has an ACTIVE row (e.g. early renewal marked previous EXPIRED,
  // but previous.expiryDate is still >= today).
  const candidateMemberIds = [
    ...new Set(activatingCandidates.map((r) => r.memberId)),
  ];
  const existingActive =
    candidateMemberIds.length > 0
      ? await db.membership.findMany({
          where: {
            memberId: { in: candidateMemberIds },
            status: "ACTIVE",
          },
          select: { memberId: true },
        })
      : [];
  const activating = filterActivationCandidates(
    activatingCandidates,
    existingActive.map((r) => r.memberId)
  );

  if (activating.length > 0) {
    await db.membership.updateMany({
      where: { id: { in: activating.map((r) => r.id) } },
      data: { status: "ACTIVE" },
    });
  }

  const expiredMemberIds = [...new Set(expiring.map((r) => r.memberId))];
  const activatedMemberIds = [...new Set(activating.map((r) => r.memberId))];
  const changedMemberIds = [
    ...new Set([...expiredMemberIds, ...activatedMemberIds]),
  ];

  if (changedMemberIds.length > 0) {
    if (typeof options.syncMemberBiometricAuthorizationDb === "function") {
      await options.syncMemberBiometricAuthorizationDb(changedMemberIds, at);
    } else {
      const { syncMemberBiometricAuthorizationDb } = await import(
        "../biometric/device-authorization/device-authorization.service.js"
      );
      await syncMemberBiometricAuthorizationDb(changedMemberIds, at);
    }

    if (options.syncDevice !== false) {
      // Targeted non-blocking device sync only for members whose status actually changed.
      const triggerSync =
        typeof options.triggerMemberBiometricSync === "function"
          ? options.triggerMemberBiometricSync
          : triggerMemberBiometricSync;
      const runDeviceSync = async () => {
        for (const memberId of changedMemberIds) {
          const reason = expiredMemberIds.includes(memberId)
            ? "membership_expired_transition"
            : "membership_active_transition";
          await triggerSync(memberId, reason, { at, apply: true });
        }
      };
      if (options.awaitDeviceSync) {
        await runDeviceSync();
      } else {
        void runDeviceSync();
      }
    }
  }

  return {
    expiredCount: expiring.length,
    activatedCount: activating.length,
    changedMemberIds,
    expiredMemberIds,
    activatedMemberIds,
  };
}

/**
 * Midnight job: mark expired memberships, then synchronize biometric
 * authorizationStatus and device Enabled flags for affected members.
 * Staff users are never touched and templates are never deleted inline.
 * When lifecycle is enabled, EXPIRE_DELETE jobs are enqueued (APPLY off = dry-run).
 */
export async function runMembershipExpiryDeviceSync(at = new Date(), options = {}) {
  // Optional isolation hooks (`db`, `env`, enqueue/process/port). Production defaults unchanged.
  const db = options.db ?? prisma;
  const env = options.env ?? process.env;
  const statusSync = await syncMembershipStatuses(at, {
    syncDevice: false,
    db,
    syncMemberBiometricAuthorizationDb:
      options.syncMemberBiometricAuthorizationDb,
    triggerMemberBiometricSync: options.triggerMemberBiometricSync,
  });

  let deviceSync;
  if (typeof options.syncExpiredMembersDeviceAccess === "function") {
    deviceSync = await options.syncExpiredMembersDeviceAccess(at);
  } else {
    const { syncExpiredMembersDeviceAccess } = await import(
      "../biometric/device-authorization/device-authorization.service.js"
    );
    deviceSync = await syncExpiredMembersDeviceAccess(at);
  }

  let lifecycleEnqueue = null;
  let lifecycleTick = null;
  if (statusSync.expiredMemberIds?.length) {
    const enqueueExpire =
      typeof options.enqueueExpireDeleteJobs === "function"
        ? options.enqueueExpireDeleteJobs
        : (
            await import("../biometric/lifecycle/lifecycle.service.js")
          ).enqueueExpireDeleteJobs;
    lifecycleEnqueue = await enqueueExpire(db, {
      memberIds: statusSync.expiredMemberIds,
      at,
      env,
    });

    // Parity with renew/late-payment: process due EXPIRE_DELETE jobs immediately
    // when any were enqueued (scheduler remains the backup poller).
    if (lifecycleEnqueue?.enqueued?.length) {
      try {
        const processDue =
          typeof options.processDueLifecycleJobs === "function"
            ? options.processDueLifecycleJobs
            : (
                await import("../biometric/lifecycle/lifecycle.jobs.js")
              ).processDueLifecycleJobs;
        const createPort =
          typeof options.createDevicePort === "function"
            ? options.createDevicePort
            : (
                await import("../biometric/lifecycle/lifecycle.device-port.js")
              ).createLifecycleDevicePort;
        lifecycleTick = await processDue(db, {
          devicePort: createPort(env),
          env,
          limit: Math.max(5, lifecycleEnqueue.enqueued.length),
        });
      } catch (error) {
        console.error(
          "[membership-expiry] lifecycle tick failed:",
          error instanceof Error ? error.message : error
        );
      }
    }
  }

  console.info(
    "[membership-expiry]",
    JSON.stringify({
      event: "midnight_sync",
      timezone: env.ATTENDANCE_TIMEZONE || "Africa/Mogadishu",
      calendarDate: calendarDate(at),
      expiredTransitions: statusSync.expiredCount,
      activatedTransitions: statusSync.activatedCount,
      membersSynced: deviceSync.members ?? 0,
      skipped: Boolean(deviceSync.skipped),
      lifecycleExpireJobs: lifecycleEnqueue?.enqueued?.length ?? 0,
      lifecycleSkipped: Boolean(lifecycleEnqueue?.skipped),
      lifecycleTickClaimed: lifecycleTick?.claimed ?? 0,
    })
  );
  return {
    calendarDate: calendarDate(at),
    statusSync,
    deviceSync,
    lifecycleEnqueue,
    lifecycleTick,
  };
}

/**
 * Board/list dataset: one latest membership per member.
 * Filters for status/plan/shift/training apply AFTER latest selection.
 * Historical memberships remain in the database and are available via
 * getMembershipWithHistory.
 */
export async function listLatestMembershipsForBoard(query = {}) {
  const memberWhere = {};
  if (query.memberId) memberWhere.id = query.memberId;
  if (query.gender) memberWhere.gender = query.gender;
  if (query.branchId) memberWhere.branchId = query.branchId;
  if (query.search?.trim()) {
    const q = query.search.trim();
    memberWhere.OR = [
      { fullName: { contains: q } },
      { phone: { contains: q } },
      { memberCode: { contains: q } },
    ];
  }

  const candidates = await prisma.membership.findMany({
    where: Object.keys(memberWhere).length
      ? { member: memberWhere }
      : undefined,
    select: {
      id: true,
      memberId: true,
      membershipNumber: true,
      createdAt: true,
      activatedAt: true,
      startDate: true,
      expiryDate: true,
      status: true,
      planId: true,
      shiftId: true,
      trainingTypeId: true,
    },
  });

  // Board shows last issued membership number per member (MS-00014 before MS-00013).
  const latest = selectLastIssuedMembershipPerMember(candidates);
  const filtered = filterLatestMemberships(latest, {
    memberId: query.memberId,
    status: query.status,
    planId: query.planId,
    shiftId: query.shiftId,
    trainingTypeId: query.trainingTypeId,
  });
  const page = paginateMembershipRows(filtered, {
    page: query.page,
    pageSize: query.pageSize,
  });

  if (page.items.length === 0) {
    return { items: [], meta: page.meta };
  }

  const ids = page.items.map((row) => row.id);
  const rows = await findMemberships({
    where: { id: { in: ids } },
  });
  const byId = new Map(rows.map((row) => [row.id, row]));
  const ordered = ids.map((id) => byId.get(id)).filter(Boolean);

  return { items: ordered, meta: page.meta };
}

export async function getMembershipStats() {
  await syncMembershipStatuses();

  const [totalMembers, candidates] = await Promise.all([
    prisma.member.count(),
    prisma.membership.findMany({
      select: {
        id: true,
        memberId: true,
        membershipNumber: true,
        createdAt: true,
        activatedAt: true,
        startDate: true,
        expiryDate: true,
        status: true,
      },
    }),
  ]);

  const latest = selectLastIssuedMembershipPerMember(candidates);
  const summary = summarizeLatestMembershipStats(latest);

  return {
    totalMembers,
    ...summary,
  };
}

export async function registerMembership(payload) {
  const { member: memberInput, membership: memInput, payment } = payload;

  const planPrice = await prisma.membershipPlanPrice.findFirst({
    where: {
      planId: memInput.planId,
      trainingTypeId: memInput.trainingTypeId,
    },
    include: { plan: true, trainingType: true },
  });

  if (!planPrice) {
    const err = new Error("No plan price found for this plan and training type");
    err.statusCode = 400;
    throw err;
  }

  const shift = await prisma.shift.findUnique({
    where: { id: memInput.shiftId },
  });

  if (!shift || shift.status !== "ACTIVE") {
    const err = new Error("Selected shift is not available");
    err.statusCode = 400;
    throw err;
  }

  if (shift.gender !== memberInput.gender) {
    const err = new Error("Shift gender does not match member gender");
    err.statusCode = 400;
    throw err;
  }

  await assertBranch(memberInput.branchId, { requireActive: true });

  const pricing = calcPricing({
    monthlyPrice: planPrice.monthlyPrice,
    durationMonths: memInput.durationMonths,
    discountType: memInput.discountType,
    discountValue: memInput.discountValue,
  });

  const startDate = toMembershipCalendarDate(memInput.startDate);
  const expiryDate = addMonths(startDate, memInput.durationMonths);
  if (expiryDate.getTime() < startDate.getTime()) {
    const err = new Error("Membership expiry date must be on or after start date");
    err.statusCode = 400;
    throw err;
  }

  const amountPaid = payment?.amountPaid != null ? Number(payment.amountPaid) : 0;
  if (amountPaid < 0) {
    const err = new Error("Payment amount cannot be negative");
    err.statusCode = 400;
    throw err;
  }
  if (amountPaid > pricing.totalAmount) {
    const err = new Error("Payment amount cannot exceed total amount due");
    err.statusCode = 400;
    throw err;
  }
  if (amountPaid > 0 && !payment?.paymentMethod) {
    const err = new Error("Payment method is required when amount is paid");
    err.statusCode = 400;
    throw err;
  }

  const membershipId = await prisma.$transaction(
    async (tx) => {
      const memberCode = await generateMemberCode(tx);
      const member = await tx.member.create({
        data: {
          memberCode,
          fullName: memberInput.fullName.trim(),
          phone: memberInput.phone.trim(),
          gender: memberInput.gender,
          branchId: memberInput.branchId,
        },
      });

      const membershipNumber = await generateMembershipNumber(tx);
      const status = resolveMembershipStatus({ expiryDate });

      const membership = await tx.membership.create({
        data: {
          membershipNumber,
          memberId: member.id,
          planId: memInput.planId,
          planPriceId: planPrice.id,
          trainingTypeId: memInput.trainingTypeId,
          shiftId: memInput.shiftId,
          durationMonths: memInput.durationMonths,
          monthlyPrice: pricing.monthlyPrice,
          subtotal: pricing.subtotal,
          discountType: memInput.discountType ?? null,
          discountValue: memInput.discountValue ?? null,
          discountAmount: pricing.discountAmount,
          discountReason: memInput.discountReason ?? null,
          totalAmount: pricing.totalAmount,
          startDate,
          expiryDate,
          status,
          activatedAt: new Date(),
        },
      });

      if (amountPaid > 0) {
        await tx.membershipPayment.create({
          data: {
            membershipId: membership.id,
            amount: amountPaid,
            paymentMethod: payment.paymentMethod,
            paymentDate: payment.paymentDate
              ? new Date(payment.paymentDate)
              : new Date(),
            referenceNumber: payment.referenceNumber ?? null,
            notes: payment.notes ?? null,
          },
        });
      }

      return membership.id;
    },
    { maxWait: 15_000, timeout: 30_000 }
  );

  return prisma.membership.findUniqueOrThrow({
    where: { id: membershipId },
    include: membershipInclude,
  });
}

async function nextRenewalNumber(tx, membershipId) {
  const last = await tx.membershipRenewal.findFirst({
    where: { membershipId },
    orderBy: { renewalNumber: "desc" },
    select: { renewalNumber: true },
  });
  return (last?.renewalNumber ?? 0) + 1;
}

export async function renewMembership(previousMembershipId, memInput, payment) {
  const previous = await prisma.membership.findUniqueOrThrow({
    where: { id: previousMembershipId },
    include: { member: true },
  });

  const planPrice = await prisma.membershipPlanPrice.findFirst({
    where: {
      planId: memInput.planId,
      trainingTypeId: memInput.trainingTypeId,
    },
  });

  if (!planPrice) {
    const err = new Error("No plan price found for this plan and training type");
    err.statusCode = 400;
    throw err;
  }

  const shift = await prisma.shift.findUnique({
    where: { id: memInput.shiftId },
  });

  if (!shift || shift.status !== "ACTIVE") {
    const err = new Error("Selected shift is not available");
    err.statusCode = 400;
    throw err;
  }

  if (shift.gender !== previous.member.gender) {
    const err = new Error("Shift gender does not match member gender");
    err.statusCode = 400;
    throw err;
  }

  const pricing = calcPricing({
    monthlyPrice: planPrice.monthlyPrice,
    durationMonths: memInput.durationMonths,
    discountType: memInput.discountType,
    discountValue: memInput.discountValue,
  });

  const startDate = toMembershipCalendarDate(memInput.startDate);
  const expiryDate = addMonths(startDate, memInput.durationMonths);
  if (expiryDate.getTime() < startDate.getTime()) {
    const err = new Error("Renewal expiry date must be on or after start date");
    err.statusCode = 400;
    throw err;
  }
  const status = resolveMembershipStatus({ expiryDate });

  const amountPaid =
    payment?.amountPaid != null ? Number(payment.amountPaid) : 0;
  if (amountPaid < 0) {
    const err = new Error("Payment amount cannot be negative");
    err.statusCode = 400;
    throw err;
  }
  if (amountPaid > pricing.totalAmount) {
    const err = new Error("Payment amount cannot exceed total amount due");
    err.statusCode = 400;
    throw err;
  }
  if (amountPaid > 0 && !payment?.paymentMethod) {
    const err = new Error("Payment method is required when amount is paid");
    err.statusCode = 400;
    throw err;
  }

  // Remote staging MySQL often exceeds Prisma's default 5s interactive tx
  // timeout. Keep the transaction write-only; load includes after commit.
  const renewedId = await prisma.$transaction(
    async (tx) => {
      await tx.membership.update({
        where: { id: previousMembershipId },
        data: { status: "EXPIRED" },
      });

      const membershipNumber = await generateMembershipNumber(tx);

      const membership = await tx.membership.create({
        data: {
          membershipNumber,
          memberId: previous.memberId,
          planId: memInput.planId,
          planPriceId: planPrice.id,
          trainingTypeId: memInput.trainingTypeId,
          shiftId: memInput.shiftId,
          durationMonths: memInput.durationMonths,
          monthlyPrice: pricing.monthlyPrice,
          subtotal: pricing.subtotal,
          discountType: memInput.discountType ?? null,
          discountValue: memInput.discountValue ?? null,
          discountAmount: pricing.discountAmount,
          discountReason: memInput.discountReason ?? null,
          totalAmount: pricing.totalAmount,
          startDate,
          expiryDate,
          status,
          activatedAt: new Date(),
        },
      });

      if (amountPaid > 0) {
        await tx.membershipPayment.create({
          data: {
            membershipId: membership.id,
            amount: amountPaid,
            paymentMethod: payment.paymentMethod,
            paymentDate: payment.paymentDate
              ? new Date(payment.paymentDate)
              : new Date(),
            referenceNumber: payment.referenceNumber ?? null,
            notes: payment.notes ?? null,
          },
        });
      }

      const renewalNumber = await nextRenewalNumber(tx, previousMembershipId);
      await tx.membershipRenewal.create({
        data: {
          membershipId: previousMembershipId,
          renewalNumber,
          durationMonths: memInput.durationMonths,
          monthlyPrice: pricing.monthlyPrice,
          subtotal: pricing.subtotal,
          discountType: memInput.discountType ?? null,
          discountValue: memInput.discountValue ?? null,
          discountAmount: pricing.discountAmount,
          discountReason: memInput.discountReason ?? null,
          totalAmount: pricing.totalAmount,
          startDate,
          expiryDate,
        },
      });

      return membership.id;
    },
    { maxWait: 15_000, timeout: 30_000 }
  );

  const renewed = await prisma.membership.findUniqueOrThrow({
    where: { id: renewedId },
    include: membershipInclude,
  });

  // Lifecycle renew-restore (when enabled + verified backup + fully paid):
  // queues RENEW_RESTORE and keeps auth DISABLED until restore verification.
  // Fall back to enable-only reactivation for mappings without a restorable backup.
  const { enqueueRenewRestoreJobs } = await import(
    "../biometric/lifecycle/lifecycle.service.js"
  );
  const lifecycleRenew = await enqueueRenewRestoreJobs(prisma, {
    memberId: previous.memberId,
    renewedMembership: renewed,
    env: process.env,
  });

  // Kick RENEW_RESTORE off the request path. Device restore often exceeds the
  // frontend 30s axios timeout even when it succeeds; scheduler + UI poll cover completion.
  if (lifecycleRenew.enqueued?.length) {
    void (async () => {
      try {
        const { processDueLifecycleJobs } = await import(
          "../biometric/lifecycle/lifecycle.jobs.js"
        );
        const { createLifecycleDevicePort } = await import(
          "../biometric/lifecycle/lifecycle.device-port.js"
        );
        const tick = await processDueLifecycleJobs(prisma, {
          devicePort: createLifecycleDevicePort(),
          env: process.env,
          limit: Math.max(5, lifecycleRenew.enqueued.length),
        });
        console.info(
          "[membership-renewal]",
          JSON.stringify({
            event: "lifecycle_tick_after_renew",
            claimed: tick.claimed,
            results: (tick.results || []).map((r) => ({
              id: r.id,
              type: r.type,
              status: r.status,
            })),
          })
        );
      } catch (error) {
        console.error(
          "[membership-renewal] lifecycle tick failed:",
          error instanceof Error ? error.message : error
        );
      }
    })();
  }

  const skipEnableIds = new Set(
    (lifecycleRenew.enqueued || []).map((j) => j.memberBiometricId)
  );

  // Automatic biometric reactivation (no re-enrollment) for mappings without
  // a lifecycle restore job:
  // - Reuses the existing MemberBiometric mapping / deviceUserId.
  // - Sets authorizationStatus ENABLED only when the renewed membership is
  //   valid and fully paid AND enrollmentStatus indicates a template mapping.
  // - Partial payment / invalid membership / missing template → DISABLED.
  // - Never enrolls, deletes, or writes fingerprint templates and never creates
  //   duplicate mappings. Does not assume the template is present on the device.
  const reactivation = await reactivateBiometricsAfterRenewal(
    previous.memberId,
    renewed,
    { skipBiometricIds: skipEnableIds }
  );
  const syncResult = await triggerMemberBiometricSync(
    previous.memberId,
    "membership_renewed"
  );
  console.info(
    "[membership-renewal]",
    JSON.stringify({
      event: "biometric_reactivation_sync",
      memberId: previous.memberId,
      renewedMembershipId: renewed.id,
      renewedStatus: renewed.status,
      startDate: startDate.toISOString(),
      expiryDate: expiryDate.toISOString(),
      reason: "membership_renewed",
      reactivation,
      lifecycleRenewJobs: lifecycleRenew.enqueued?.length ?? 0,
      lifecycleRenewReason: lifecycleRenew.reason ?? null,
      lifecycleUsed: Boolean(lifecycleRenew.usedLifecycle),
      syncSuccess: syncResult?.success,
      failedOps: syncResult?.failedOps ?? null,
      dbUpdated: syncResult?.dbUpdated ?? null,
      skipped: syncResult?.skipped ?? false,
      requiresNewEnrollment: false,
    })
  );

  // One-click renew UX: surface restore job enqueue so UI can poll until
  // biometricStatus becomes ENROLLED (never claim ENROLLED before verify).
  renewed.biometricRestore = {
    enqueued: Boolean(lifecycleRenew.usedLifecycle),
    jobCount: lifecycleRenew.enqueued?.length ?? 0,
    jobIds: (lifecycleRenew.enqueued || []).map((j) => j.id),
    mode: lifecycleRenew.mode ?? null,
    reason: lifecycleRenew.reason ?? null,
  };

  return renewed;
}

/**
 * DB-only biometric authorization refresh after renewal.
 * Staff mappings are never touched. Templates are never written or deleted.
 * skipBiometricIds: mappings with an enqueued RENEW_RESTORE — lifecycle owns
 * authorization (Phase 8N.2.6: skip with no write; do not force DISABLED).
 */
async function reactivateBiometricsAfterRenewal(
  memberId,
  renewedMembership,
  { skipBiometricIds = new Set() } = {}
) {
  const [memberships, biometrics] = await Promise.all([
    prisma.membership.findMany({
      where: { memberId },
      include: { payments: true, plan: { select: { id: true, name: true } } },
    }),
    prisma.memberBiometric.findMany({
      where: { memberId },
      include: { device: true },
      orderBy: { enrolledAt: "desc" },
    }),
  ]);

  const memberBranchId =
    renewedMembership.member?.branchId ??
    biometrics[0]?.member?.branchId ??
    biometrics[0]?.device?.branchId ??
    null;
  const plan = planRenewalBiometricReactivation({
    membershipsAfterRenewal: memberships,
    existingBiometrics: biometrics,
    device: biometrics[0]?.device
      ? biometrics[0].device
      : {
          id: "none",
          status: "ACTIVE",
          branchId: memberBranchId,
        },
    env: process.env,
  });

  let dbUpdated = 0;
  let skippedForLifecycle = 0;
  const byMapping = new Map(
    (plan.perMapping || []).map((p) => [p.mappingId, p])
  );

  for (const row of biometrics) {
    if (skipBiometricIds.has(row.id)) {
      // Lifecycle owns authorization for RENEW_RESTORE mappings. Do not
      // enable, disable, or touch hold / deviceTemplateState here — that
      // previously overwrote a successful enableAuth back to DISABLED.
      decideLifecycleOwnedRenewalSkip(row);
      skippedForLifecycle += 1;
      continue;
    }

    // Missing template mapping → never enable.
    if (row.enrollmentStatus === "NOT_ENROLLED") {
      if (row.authorizationStatus !== "DISABLED") {
        await prisma.memberBiometric.update({
          where: { id: row.id },
          data: { authorizationStatus: "DISABLED" },
        });
        dbUpdated += 1;
      }
      continue;
    }

    // Phase 8J/8K: per-mapping decision — never DISABLED→ENABLED from renewal.
    const decided = byMapping.get(row.id);
    const desired = decided?.desired === "ENABLED" ? "ENABLED" : "DISABLED";
    const simulated = applyRenewalAuthorizationDbUpdate({
      biometricRow: row,
      desiredAuthorizationStatus: desired,
    });
    if (!simulated.updated) continue;

    const data = { authorizationStatus: desired };
    await prisma.memberBiometric.update({
      where: { id: row.id },
      data,
    });
    dbUpdated += 1;
  }

  return {
    shouldReactivate: false,
    authorizationStatus: plan.authorizationStatus,
    biometricStatus: plan.biometricStatus,
    denialReason: plan.denialReason,
    hasExistingTemplate: plan.hasExistingTemplate,
    mappingCount: plan.mappingCount,
    deviceUserId: plan.deviceUserId,
    deviceOperation: plan.deviceOperation,
    dbUpdated,
    skippedForLifecycle,
    preservesPilot: plan.preservesPilot === true,
    wouldUpgrade: plan.wouldUpgrade === true,
    requiresNewEnrollment: plan.requiresNewEnrollment,
    createsDuplicateMapping: plan.createsDuplicateMapping,
  };
}

export async function updateMembershipFull(membershipId, payload) {
  const { member: memberInput, membership: memInput, payment } = payload;

  const existing = await prisma.membership.findUniqueOrThrow({
    where: { id: membershipId },
    include: { member: true, payments: true },
  });

  const planPrice = await prisma.membershipPlanPrice.findFirst({
    where: {
      planId: memInput.planId,
      trainingTypeId: memInput.trainingTypeId,
    },
  });

  if (!planPrice) {
    const err = new Error("No plan price found for this plan and training type");
    err.statusCode = 400;
    throw err;
  }

  const shift = await prisma.shift.findUnique({
    where: { id: memInput.shiftId },
  });

  if (!shift || shift.status !== "ACTIVE") {
    const err = new Error("Selected shift is not available");
    err.statusCode = 400;
    throw err;
  }

  if (shift.gender !== memberInput.gender) {
    const err = new Error("Shift gender does not match member gender");
    err.statusCode = 400;
    throw err;
  }

  const pricing = calcPricing({
    monthlyPrice: planPrice.monthlyPrice,
    durationMonths: memInput.durationMonths,
    discountType: memInput.discountType,
    discountValue: memInput.discountValue,
  });

  const startDate = toMembershipCalendarDate(memInput.startDate);
  const expiryDate = addMonths(startDate, memInput.durationMonths);
  if (expiryDate.getTime() < startDate.getTime()) {
    const err = new Error("Membership expiry date must be on or after start date");
    err.statusCode = 400;
    throw err;
  }
  const status = resolveMembershipStatus({ expiryDate });

  const alreadyPaid = sumPayments(existing.payments ?? []);
  const additionalPaid =
    payment?.amountPaid != null ? Number(payment.amountPaid) : 0;

  if (additionalPaid < 0) {
    const err = new Error("Payment amount cannot be negative");
    err.statusCode = 400;
    throw err;
  }
  if (alreadyPaid + additionalPaid > pricing.totalAmount) {
    const err = new Error("Total payments cannot exceed amount due");
    err.statusCode = 400;
    throw err;
  }
  if (additionalPaid > 0 && !payment?.paymentMethod) {
    const err = new Error("Payment method is required when amount is paid");
    err.statusCode = 400;
    throw err;
  }

  await assertBranch(memberInput.branchId, { requireActive: true });

  const wasFullyPaid =
    paymentStatus(existing.totalAmount, alreadyPaid) === "PAID";

  const updated = await prisma.$transaction(async (tx) => {
    await tx.member.update({
      where: { id: existing.memberId },
      data: {
        fullName: memberInput.fullName.trim(),
        phone: memberInput.phone.trim(),
        gender: memberInput.gender,
        branchId: memberInput.branchId,
      },
    });

    await tx.membership.update({
      where: { id: membershipId },
      data: {
        planId: memInput.planId,
        planPriceId: planPrice.id,
        trainingTypeId: memInput.trainingTypeId,
        shiftId: memInput.shiftId,
        durationMonths: memInput.durationMonths,
        monthlyPrice: pricing.monthlyPrice,
        subtotal: pricing.subtotal,
        discountType: memInput.discountType ?? null,
        discountValue: memInput.discountValue ?? null,
        discountAmount: pricing.discountAmount,
        discountReason: memInput.discountReason ?? null,
        totalAmount: pricing.totalAmount,
        startDate,
        expiryDate,
        status,
        activatedAt: existing.activatedAt ?? new Date(),
      },
    });

    if (additionalPaid > 0) {
      await tx.membershipPayment.create({
        data: {
          membershipId,
          amount: additionalPaid,
          paymentMethod: payment.paymentMethod,
          paymentDate: payment.paymentDate
            ? new Date(payment.paymentDate)
            : new Date(),
          referenceNumber: payment.referenceNumber ?? null,
          notes: payment.notes ?? null,
        },
      });
    }

    return tx.membership.findUniqueOrThrow({
      where: { id: membershipId },
      include: membershipInclude,
    });
  });

  // Phase 8K follow-up: when a late payment first completes the balance,
  // enqueue the same RENEW_RESTORE path used by renewMembership (no second
  // restore implementation). Partial updates still sync only.
  const nowFullyPaid =
    paymentStatus(updated.totalAmount, sumPayments(updated.payments || [])) ===
    "PAID";
  if (
    shouldEnqueueRestoreAfterMembershipPaymentUpdate({
      wasFullyPaid,
      isFullyPaid: nowFullyPaid,
      membershipStatus: updated.status,
    })
  ) {
    const { enqueueRenewRestoreJobs } = await import(
      "../biometric/lifecycle/lifecycle.service.js"
    );
    const lifecycleRenew = await enqueueRenewRestoreJobs(prisma, {
      memberId: existing.memberId,
      renewedMembership: updated,
      env: process.env,
    });

    if (lifecycleRenew.enqueued?.length) {
      void (async () => {
        try {
          const { processDueLifecycleJobs } = await import(
            "../biometric/lifecycle/lifecycle.jobs.js"
          );
          const { createLifecycleDevicePort } = await import(
            "../biometric/lifecycle/lifecycle.device-port.js"
          );
          const tick = await processDueLifecycleJobs(prisma, {
            devicePort: createLifecycleDevicePort(),
            env: process.env,
            limit: Math.max(5, lifecycleRenew.enqueued.length),
          });
          console.info(
            "[membership-payment]",
            JSON.stringify({
              event: "lifecycle_tick_after_full_payment",
              membershipId,
              claimed: tick.claimed,
              results: (tick.results || []).map((r) => ({
                id: r.id,
                type: r.type,
                status: r.status,
              })),
            })
          );
        } catch (error) {
          console.error(
            "[membership-payment] lifecycle tick failed:",
            error instanceof Error ? error.message : error
          );
        }
      })();
    }

    updated.biometricRestore = {
      enqueued: Boolean(lifecycleRenew.usedLifecycle),
      jobCount: lifecycleRenew.enqueued?.length ?? 0,
      jobIds: (lifecycleRenew.enqueued || []).map((j) => j.id),
      mode: lifecycleRenew.mode ?? null,
      reason: lifecycleRenew.reason ?? null,
      trigger: "late_full_payment",
    };
  }

  // Synchronize biometric authorizationStatus and device Enabled flag after
  // payment completion, date changes, or status updates (never deletes templates).
  // Phase 8J: this sync never upgrades DISABLED → ENABLED.
  await triggerMemberBiometricSync(existing.memberId, "membership_updated");

  return updated;
}

/**
 * Pure gate: enqueue restore only when payment newly becomes complete on an
 * ACTIVE membership (Phase 8K late-payment follow-up).
 */
export function shouldEnqueueRestoreAfterMembershipPaymentUpdate({
  wasFullyPaid = false,
  isFullyPaid = false,
  membershipStatus = null,
} = {}) {
  if (membershipStatus !== "ACTIVE") return false;
  if (isFullyPaid !== true) return false;
  if (wasFullyPaid === true) return false;
  return true;
}

export async function getMembershipWithHistory(id) {
  await syncMembershipStatuses();
  const requested = await findMembershipById(id);
  const [historyRows, biometrics, openLifecycleJobs] = await Promise.all([
    findMemberships({
      where: { memberId: requested.memberId },
      orderBy: { createdAt: "desc" },
    }),
    prisma.memberBiometric.findMany({
      where: { memberId: requested.memberId },
      select: {
        id: true,
        status: true,
        enrollmentStatus: true,
        authorizationStatus: true,
        restoreRequiredUntilVerified: true,
        deviceTemplateState: true,
        activeBackupId: true,
      },
    }),
    prisma.biometricLifecycleJob.findMany({
      where: {
        memberId: requested.memberId,
        status: { in: ["PENDING", "RUNNING", "PENDING_DEVICE_OFFLINE"] },
      },
      select: {
        id: true,
        type: true,
        status: true,
        memberId: true,
        memberBiometricId: true,
      },
    }),
  ]);

  // Detail "Current membership" matches board: last issued MS-#####.
  const [selected] = selectLastIssuedMembershipPerMember(historyRows);
  const currentRow =
    historyRows.find((row) => row.id === selected?.id) ?? requested;
  const mapOpts = { openLifecycleJobs };
  const current = mapMembershipRow(currentRow, biometrics, mapOpts);
  // History list: highest MS-##### first (MS-00014 before MS-00013).
  const orderedHistory = orderMembershipHistory(historyRows);
  return {
    ...current,
    membershipHistory: orderedHistory.map((h) =>
      mapMembershipRow(h, biometrics, mapOpts)
    ),
  };
}