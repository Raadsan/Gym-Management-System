import { prisma } from "../../lib/prisma.js";
import { serialize } from "../../utils/serialize.js";

export async function listMembershipPriceHistory(req, res) {
  const { planPriceId } = req.validated.query;
  const where = planPriceId ? { planPriceId } : {};

  const data = await prisma.membershipPriceHistory.findMany({
    where,
    include: { planPrice: { include: { plan: true, trainingType: true } } },
    orderBy: { changedAt: "desc" },
  });

  res.json({ ok: true, data: serialize(data) });
}

export async function getMembershipPriceHistory(req, res) {
  const { id } = req.validated.params;

  const data = await prisma.membershipPriceHistory.findUniqueOrThrow({
    where: { id },
    include: { planPrice: true },
  });

  res.json({ ok: true, data: serialize(data) });
}