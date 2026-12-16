import { TRAINER_COACH_TRAINING_SLUG } from "../../constants/enums.js";
import { assertBranch } from "../../lib/assertBranch.js";
import { prisma } from "../../lib/prisma.js";
import { serialize } from "../../utils/serialize.js";
import { generateTrainerCode } from "../../utils/generateCodes.js";

const trainerInclude = {
  branch: true,
  trainingType: true,
  trainerShifts: {
    include: { shift: { include: { workingDays: true } } },
  },
  biometrics: {
    select: {
      id: true,
      deviceUserId: true,
      enrollmentStatus: true,
      authorizationStatus: true,
      deviceTemplateState: true,
      restoreRequiredUntilVerified: true,
      status: true,
      deviceId: true,
    },
  },
};

function presentTrainer(row) {
  const shifts = (row.trainerShifts ?? [])
    .map((link) => link.shift)
    .filter(Boolean)
    .sort(
      (a, b) =>
        a.startTime.localeCompare(b.startTime) || a.name.localeCompare(b.name)
    );
  const { trainerShifts, biometrics, ...rest } = row;
  const enrolled = (biometrics ?? []).find(
    (b) => b && b.enrollmentStatus === "ENROLLED"
  );
  let biometricStatus = "NOT_ENROLLED";
  if (enrolled) {
    const enabled =
      rest.status === "ACTIVE" &&
      enrolled.authorizationStatus === "ENABLED" &&
      enrolled.deviceTemplateState === "ON_DEVICE" &&
      !enrolled.restoreRequiredUntilVerified;
    biometricStatus = enabled ? "ENROLLED" : "DISABLED";
  }
  return {
    ...rest,
    shifts,
    shiftIds: shifts.map((shift) => shift.id),
    biometricStatus,
    canEnrollFingerprint: rest.status === "ACTIVE" && !enrolled,
    enrollmentStatus: enrolled?.enrollmentStatus ?? "NOT_ENROLLED",
    authorizationStatus: enrolled?.authorizationStatus ?? null,
    deviceTemplateState: enrolled?.deviceTemplateState ?? null,
  };
}

async function resolveCoachTrainingType() {
  const row = await prisma.trainingType.findFirst({
    where: { slug: TRAINER_COACH_TRAINING_SLUG, status: "ACTIVE" },
  });
  if (!row) {
    const err = new Error(
      'Active "Coach Training" type not found (expected slug coach-training)'
    );
    err.statusCode = 400;
    throw err;
  }
  return row;
}

async function assertShifts(ids, gender) {
  const unique = [...new Set(ids)];
  if (unique.length === 0) {
    const err = new Error("Select at least one shift");
    err.statusCode = 400;
    throw err;
  }
  const shifts = await prisma.shift.findMany({
    where: { id: { in: unique } },
  });
  if (shifts.length !== unique.length) {
    const err = new Error("One or more shifts were not found");
    err.statusCode = 404;
    throw err;
  }
  for (const shift of shifts) {
    if (shift.status !== "ACTIVE") {
      const err = new Error(`Shift "${shift.name}" is not active`);
      err.statusCode = 400;
      throw err;
    }
    if (shift.gender !== gender) {
      const err = new Error(
        `Shift "${shift.name}" is for ${shift.gender === "MALE" ? "male" : "female"} members only; trainer gender does not match`
      );
      err.statusCode = 400;
      throw err;
    }
  }
  return unique;
}

async function replaceTrainerShifts(tx, trainerId, shiftIds) {
  await tx.trainerShift.deleteMany({ where: { trainerId } });
  await tx.trainerShift.createMany({
    data: shiftIds.map((shiftId) => ({ trainerId, shiftId })),
  });
}

async function resolveTrainerGender(trainerId, bodyGender) {
  if (bodyGender) return bodyGender;
  const t = await prisma.trainer.findUnique({
    where: { id: trainerId },
    select: { gender: true },
  });
  if (!t) {
    const err = new Error("Trainer not found");
    err.statusCode = 404;
    throw err;
  }
  return t.gender;
}

export async function trainerStats(_req, res) {
  const [total, active, inactive, male, female] = await Promise.all([
    prisma.trainer.count(),
    prisma.trainer.count({ where: { status: "ACTIVE" } }),
    prisma.trainer.count({ where: { status: "INACTIVE" } }),
    prisma.trainer.count({ where: { gender: "MALE" } }),
    prisma.trainer.count({ where: { gender: "FEMALE" } }),
  ]);

  res.json({
    ok: true,
    data: serialize({ total, active, inactive, male, female }),
  });
}

export async function listTrainers(req, res) {
  const {
    page = 1,
    pageSize = 10,
    search,
    gender,
    trainingTypeId,
    shiftId,
    branchId,
    status,
  } = req.validated.query;

  const where = {};
  if (gender) where.gender = gender;
  if (trainingTypeId) where.trainingTypeId = trainingTypeId;
  if (shiftId) where.trainerShifts = { some: { shiftId } };
  if (branchId) where.branchId = branchId;
  if (status) where.status = status;
  if (search?.trim()) {
    const q = search.trim();
    where.OR = [
      { trainerCode: { contains: q } },
      { fullName: { contains: q } },
      { phone: { contains: q } },
    ];
  }

  const take = pageSize;
  const skip = (page - 1) * pageSize;

  const [total, rows] = await Promise.all([
    prisma.trainer.count({ where }),
    prisma.trainer.findMany({
      where,
      skip,
      take,
      orderBy: { createdAt: "desc" },
      include: trainerInclude,
    }),
  ]);

  res.json({
    ok: true,
    data: serialize(rows.map(presentTrainer)),
    meta: serialize({
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    }),
  });
}

export async function getTrainer(req, res) {
  const { id } = req.validated.params;

  const data = await prisma.trainer.findUniqueOrThrow({
    where: { id },
    include: trainerInclude,
  });

  res.json({ ok: true, data: serialize(presentTrainer(data)) });
}

export async function createTrainer(req, res) {
  const body = req.validated.body;

  const coachType = await resolveCoachTrainingType();
  const shiftIds = await assertShifts(body.shiftIds, body.gender);
  await assertBranch(body.branchId, { requireActive: true });

  const data = await prisma.$transaction(async (tx) => {
    const trainerCode = await generateTrainerCode(tx);
    return tx.trainer.create({
      data: {
        trainerCode,
        fullName: body.fullName.trim(),
        phone: body.phone.trim(),
        gender: body.gender,
        trainingTypeId: coachType.id,
        branchId: body.branchId,
        salary: body.salary,
        status: body.status ?? "ACTIVE",
        trainerShifts: {
          create: shiftIds.map((shiftId) => ({ shiftId })),
        },
      },
      include: trainerInclude,
    });
  });

  res.status(201).json({ ok: true, data: serialize(presentTrainer(data)) });
}

export async function updateTrainer(req, res) {
  const { id } = req.validated.params;
  const body = req.validated.body;

  const gender = await resolveTrainerGender(id, body.gender);
  const nextGender = body.gender ?? gender;

  const coachType = await resolveCoachTrainingType();
  const existingLinks = await prisma.trainerShift.findMany({
    where: { trainerId: id },
    select: { shiftId: true },
  });
  const shiftIds = await assertShifts(
    body.shiftIds ?? existingLinks.map((link) => link.shiftId),
    nextGender
  );
  if (body.branchId) {
    await assertBranch(body.branchId, { requireActive: true });
  }

  const data = await prisma.$transaction(async (tx) => {
    const updated = await tx.trainer.update({
      where: { id },
      data: {
        trainingTypeId: coachType.id,
        ...(body.fullName != null ? { fullName: body.fullName.trim() } : {}),
        ...(body.phone != null ? { phone: body.phone.trim() } : {}),
        ...(body.gender != null ? { gender: body.gender } : {}),
        ...(body.branchId != null ? { branchId: body.branchId } : {}),
        ...(body.salary != null ? { salary: body.salary } : {}),
        ...(body.status != null ? { status: body.status } : {}),
      },
    });
    if (body.shiftIds) await replaceTrainerShifts(tx, id, shiftIds);
    return tx.trainer.findUniqueOrThrow({
      where: { id: updated.id },
      include: trainerInclude,
    });
  });

  res.json({ ok: true, data: serialize(presentTrainer(data)) });
}

export async function changeTrainerShift(req, res) {
  const { id } = req.validated.params;
  const { shiftIds: requested } = req.validated.body;

  const gender = await resolveTrainerGender(id);
  const shiftIds = await assertShifts(requested, gender);

  const data = await prisma.$transaction(async (tx) => {
    await replaceTrainerShifts(tx, id, shiftIds);
    return tx.trainer.findUniqueOrThrow({
      where: { id },
      include: trainerInclude,
    });
  });

  res.json({ ok: true, data: serialize(presentTrainer(data)) });
}

export async function changeTrainerStatus(req, res) {
  const { id } = req.validated.params;
  const { status } = req.validated.body;

  const data = await prisma.trainer.update({
    where: { id },
    data: { status },
    include: trainerInclude,
  });

  // Device delete/restore runs off the request path (same pattern as membership renew).
  const { scheduleTrainerBiometricStatusSideEffects } = await import(
    "../biometric/trainer-biometric/trainer-biometric.lifecycle.js"
  );
  scheduleTrainerBiometricStatusSideEffects(id, status);

  res.json({ ok: true, data: serialize(presentTrainer(data)) });
}

export async function deleteTrainer(req, res) {
  const { id } = req.validated.params;

  await prisma.trainer.delete({ where: { id } });

  res.json({ ok: true, message: "Trainer deleted" });
}