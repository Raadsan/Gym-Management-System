import { prisma } from "../../lib/prisma.js";
import { serialize } from "../../utils/serialize.js";
import {
  getMembershipStats,
  getMembershipWithHistory,
  listLatestMembershipsForBoard,
  mapMembershipRow,
  membershipInclude,
  registerMembership,
  renewMembership,
  syncMembershipStatuses,
  triggerMemberBiometricSync,
  updateMembershipFull,
} from "./membershipService.js";

async function loadBiometricsForMember(memberId) {
  return prisma.memberBiometric.findMany({
    where: { memberId },
    select: {
      id: true,
      memberId: true,
      status: true,
      enrollmentStatus: true,
      authorizationStatus: true,
      restoreRequiredUntilVerified: true,
      deviceTemplateState: true,
      activeBackupId: true,
    },
  });
}

async function loadOpenLifecycleJobsForMember(memberId) {
  return prisma.biometricLifecycleJob.findMany({
    where: {
      memberId,
      status: { in: ["PENDING", "RUNNING", "PENDING_DEVICE_OFFLINE"] },
    },
    select: {
      id: true,
      type: true,
      status: true,
      memberId: true,
      memberBiometricId: true,
    },
  });
}

async function mapMemberRowWithAffordance(data, memberId) {
  const [biometrics, openLifecycleJobs] = await Promise.all([
    loadBiometricsForMember(memberId),
    loadOpenLifecycleJobsForMember(memberId),
  ]);
  return mapMembershipRow(data, biometrics, { openLifecycleJobs });
}

export async function membershipStats(_req, res) {
  const data = await getMembershipStats();
  res.json({ ok: true, data });
}

export async function listMemberships(req, res) {
  await syncMembershipStatuses();
  const {
    memberId,
    status,
    shiftId,
    planId,
    trainingTypeId,
    branchId,
    gender,
    search,
    page,
    pageSize,
  } = req.validated.query;

  const { items: rows, meta } = await listLatestMembershipsForBoard({
    memberId,
    status,
    shiftId,
    planId,
    trainingTypeId,
    branchId,
    gender,
    search,
    page,
    pageSize,
  });

  const memberIds = [...new Set(rows.map((row) => row.memberId))];
  const biometricRows = memberIds.length
    ? await prisma.memberBiometric.findMany({
        where: { memberId: { in: memberIds } },
        select: {
          id: true,
          memberId: true,
          status: true,
          enrollmentStatus: true,
          authorizationStatus: true,
          restoreRequiredUntilVerified: true,
          deviceTemplateState: true,
          activeBackupId: true,
        },
      })
    : [];

  const biometricsByMember = new Map();
  for (const bio of biometricRows) {
    const list = biometricsByMember.get(bio.memberId) ?? [];
    list.push(bio);
    biometricsByMember.set(bio.memberId, list);
  }

  const mappingIds = biometricRows.map((b) => b.id);
  const openJobs =
    mappingIds.length > 0
      ? await prisma.biometricLifecycleJob.findMany({
          where: {
            memberBiometricId: { in: mappingIds },
            status: { in: ["PENDING", "RUNNING", "PENDING_DEVICE_OFFLINE"] },
          },
          select: {
            id: true,
            type: true,
            status: true,
            memberId: true,
            memberBiometricId: true,
          },
        })
      : [];
  const openJobsByMember = new Map();
  for (const job of openJobs) {
    const list = openJobsByMember.get(job.memberId) ?? [];
    list.push(job);
    openJobsByMember.set(job.memberId, list);
  }

  const withBiometric = rows.map((row) =>
    mapMembershipRow(row, biometricsByMember.get(row.memberId) ?? [], {
      openLifecycleJobs: openJobsByMember.get(row.memberId) ?? [],
    })
  );
  res.json({ ok: true, data: serialize(withBiometric), meta });
}

export async function getMembership(req, res) {
  const { id } = req.validated.params;

  const data = await getMembershipWithHistory(id);

  res.json({ ok: true, data: serialize(data) });
}

export async function editMembershipHandler(req, res) {
  const { id } = req.validated.params;
  const data = await updateMembershipFull(id, req.validated.body);
  res.json({
    ok: true,
    data: serialize(await mapMemberRowWithAffordance(data, data.memberId)),
  });
}

export async function renewMembershipHandler(req, res) {
  const { id } = req.validated.params;
  const { payment, ...memInput } = req.validated.body;

  const data = await renewMembership(id, memInput, payment ?? { amountPaid: 0 });

  res.status(201).json({
    ok: true,
    data: serialize(await mapMemberRowWithAffordance(data, data.memberId)),
  });
}

export async function createMembershipRegistration(req, res) {
  const data = await registerMembership(req.validated.body);
  res.status(201).json({
    ok: true,
    data: serialize(await mapMemberRowWithAffordance(data, data.memberId)),
  });
}

export async function createMembership(req, res) {
  const data = await prisma.membership.create({
    data: req.validated.body,
    include: membershipInclude,
  });

  await triggerMemberBiometricSync(data.memberId, "membership_created");

  res.status(201).json({
    ok: true,
    data: serialize(await mapMemberRowWithAffordance(data, data.memberId)),
  });
}

export async function updateMembership(req, res) {
  const { id } = req.validated.params;

  const data = await prisma.membership.update({
    where: { id },
    data: req.validated.body,
    include: membershipInclude,
  });

  await triggerMemberBiometricSync(data.memberId, "membership_status_updated");

  res.json({
    ok: true,
    data: serialize(await mapMemberRowWithAffordance(data, data.memberId)),
  });
}

export async function deleteMembership(req, res) {
  const { id } = req.validated.params;

  await prisma.$transaction(async (tx) => {
    await tx.membershipPayment.deleteMany({ where: { membershipId: id } });
    await tx.membershipRenewal.deleteMany({ where: { membershipId: id } });
    await tx.membership.delete({ where: { id } });
  });

  res.json({ ok: true, message: "Membership deleted" });
}