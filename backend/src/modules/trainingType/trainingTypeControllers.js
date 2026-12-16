import { prisma } from "../../lib/prisma.js";
import { serialize } from "../../utils/serialize.js";
import { slugify } from "../../utils/slugify.js";

export async function listTrainingTypes(req, res) {
  const { status } = req.validated.query;
  const where = status ? { status } : {};

  const data = await prisma.trainingType.findMany({
    where,
    orderBy: { createdAt: "desc" },
  });

  res.json({ ok: true, data: serialize(data) });
}

export async function getTrainingType(req, res) {
  const { id } = req.validated.params;

  const data = await prisma.trainingType.findUniqueOrThrow({
    where: { id },
    include: { planPrices: true },
  });

  res.json({ ok: true, data: serialize(data) });
}

export async function createTrainingType(req, res) {
  const { name, slug, description, status } = req.validated.body;

  const data = await prisma.trainingType.create({
    data: {
      name,
      slug: slug ?? slugify(name),
      description,
      status,
    },
  });

  res.status(201).json({ ok: true, data: serialize(data) });
}

export async function updateTrainingType(req, res) {
  const { id } = req.validated.params;
  const body = req.validated.body;

  const data = await prisma.trainingType.update({
    where: { id },
    data: body,
  });

  res.json({ ok: true, data: serialize(data) });
}

export async function patchTrainingTypeStatus(req, res) {
  const { id } = req.validated.params;
  const { status } = req.validated.body;

  const data = await prisma.trainingType.update({
    where: { id },
    data: { status },
  });

  res.json({ ok: true, data: serialize(data) });
}

export async function deleteTrainingType(req, res) {
  const { id } = req.validated.params;

  await prisma.trainingType.delete({ where: { id } });

  res.json({ ok: true, message: "Training type deleted" });
}