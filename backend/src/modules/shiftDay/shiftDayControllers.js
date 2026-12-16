import { prisma } from "../../lib/prisma.js";
import { serialize } from "../../utils/serialize.js";

export async function listShiftDays(req, res) {
  const { shiftId } = req.validated.query;
  const where = shiftId ? { shiftId } : {};

  const data = await prisma.shiftDay.findMany({
    where,
    include: { shift: true },
    orderBy: [{ shiftId: "asc" }, { day: "asc" }],
  });

  res.json({ ok: true, data: serialize(data) });
}

export async function getShiftDay(req, res) {
  const { id } = req.validated.params;

  const data = await prisma.shiftDay.findUniqueOrThrow({
    where: { id },
    include: { shift: true },
  });

  res.json({ ok: true, data: serialize(data) });
}

export async function createShiftDay(req, res) {
  const data = await prisma.shiftDay.create({
    data: req.validated.body,
    include: { shift: true },
  });

  res.status(201).json({ ok: true, data: serialize(data) });
}

export async function deleteShiftDay(req, res) {
  const { id } = req.validated.params;

  await prisma.shiftDay.delete({ where: { id } });

  res.json({ ok: true, message: "Shift day deleted" });
}