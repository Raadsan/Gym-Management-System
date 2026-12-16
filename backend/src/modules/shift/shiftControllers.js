import { prisma } from "../../lib/prisma.js";
import { serialize } from "../../utils/serialize.js";

const shiftInclude = { workingDays: { orderBy: { day: "asc" } } };

export async function listShifts(req, res) {
  const { status, gender } = req.validated.query;
  const where = {};
  if (status) where.status = status;
  if (gender) where.gender = gender;

  const data = await prisma.shift.findMany({
    where,
    include: shiftInclude,
    orderBy: [{ startTime: "asc" }, { name: "asc" }, { gender: "asc" }],
  });

  res.json({ ok: true, data: serialize(data) });
}

export async function getShift(req, res) {
  const { id } = req.validated.params;

  const data = await prisma.shift.findUniqueOrThrow({
    where: { id },
    include: shiftInclude,
  });

  res.json({ ok: true, data: serialize(data) });
}

export async function createShift(req, res) {
  const { workingDays, ...fields } = req.validated.body;

  const data = await prisma.shift.create({
    data: {
      ...fields,
      workingDays: workingDays
        ? { create: workingDays.map((day) => ({ day })) }
        : undefined,
    },
    include: shiftInclude,
  });

  res.status(201).json({ ok: true, data: serialize(data) });
}

export async function updateShift(req, res) {
  const { id } = req.validated.params;
  const { workingDays, ...fields } = req.validated.body;

  if (workingDays) {
    await prisma.$transaction([
      prisma.shiftDay.deleteMany({ where: { shiftId: id } }),
      prisma.shift.update({
        where: { id },
        data: {
          ...fields,
          workingDays: { create: workingDays.map((day) => ({ day })) },
        },
      }),
    ]);
  } else {
    await prisma.shift.update({ where: { id }, data: fields });
  }

  const data = await prisma.shift.findUniqueOrThrow({
    where: { id },
    include: shiftInclude,
  });

  res.json({ ok: true, data: serialize(data) });
}

export async function listShiftDays(req, res) {
  const { id } = req.validated.params;

  const data = await prisma.shiftDay.findMany({
    where: { shiftId: id },
    orderBy: { day: "asc" },
  });

  res.json({ ok: true, data: serialize(data) });
}

export async function replaceShiftDays(req, res) {
  const { id } = req.validated.params;
  const { workingDays } = req.validated.body;

  await prisma.$transaction(async (tx) => {
    await tx.shiftDay.deleteMany({ where: { shiftId: id } });
    await tx.shiftDay.createMany({
      data: workingDays.map((day) => ({ shiftId: id, day })),
    });
  });

  const shift = await prisma.shift.findUniqueOrThrow({
    where: { id },
    include: shiftInclude,
  });

  res.json({ ok: true, data: serialize(shift) });
}

export async function patchShiftStatus(req, res) {
  const { id } = req.validated.params;
  const { status } = req.validated.body;

  const data = await prisma.shift.update({
    where: { id },
    data: { status },
    include: shiftInclude,
  });

  res.json({ ok: true, data: serialize(data) });
}

export async function deleteShift(req, res) {
  const { id } = req.validated.params;

  await prisma.shift.delete({ where: { id } });

  res.json({ ok: true, message: "Shift deleted" });
}