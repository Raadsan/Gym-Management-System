import { prisma } from "../../lib/prisma.js";
import { serialize } from "../../utils/serialize.js";

const includePrices = {
  prices: {
    include: { trainingType: true },
    orderBy: { createdAt: "asc" },
  },
};

export async function listMembershipPlans(req, res) {
  const { status } = req.validated.query;
  const where = status ? { status } : {};

  const data = await prisma.membershipPlan.findMany({
    where,
    include: includePrices,
    orderBy: { createdAt: "desc" },
  });

  res.json({ ok: true, data: serialize(data) });
}

export async function getMembershipPlan(req, res) {
  const { id } = req.validated.params;

  const data = await prisma.membershipPlan.findUniqueOrThrow({
    where: { id },
    include: includePrices,
  });

  res.json({ ok: true, data: serialize(data) });
}

export async function createMembershipPlan(req, res) {
  const data = await prisma.membershipPlan.create({
    data: req.validated.body,
  });

  res.status(201).json({ ok: true, data: serialize(data) });
}

export async function updateMembershipPlan(req, res) {
  const { id } = req.validated.params;

  const data = await prisma.membershipPlan.update({
    where: { id },
    data: req.validated.body,
  });

  res.json({ ok: true, data: serialize(data) });
}

export async function deleteMembershipPlan(req, res) {
  const { id } = req.validated.params;

  await prisma.membershipPlan.delete({ where: { id } });

  res.json({ ok: true, message: "Membership plan deleted" });
}