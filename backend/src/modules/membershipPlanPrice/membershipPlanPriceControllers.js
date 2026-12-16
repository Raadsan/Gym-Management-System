import { prisma } from "../../lib/prisma.js";
import { serialize } from "../../utils/serialize.js";

const detailInclude = {
  plan: true,
  trainingType: true,
  priceHistory: { orderBy: { changedAt: "desc" }, take: 10 },
};

export async function listMembershipPlanPrices(req, res) {
  const { planId, trainingTypeId } = req.validated.query;
  const where = {};
  if (planId) where.planId = planId;
  if (trainingTypeId) where.trainingTypeId = trainingTypeId;

  const data = await prisma.membershipPlanPrice.findMany({
    where,
    include: detailInclude,
    orderBy: { createdAt: "desc" },
  });

  res.json({ ok: true, data: serialize(data) });
}

export async function getMembershipPlanPrice(req, res) {
  const { id } = req.validated.params;

  const data = await prisma.membershipPlanPrice.findUniqueOrThrow({
    where: { id },
    include: detailInclude,
  });

  res.json({ ok: true, data: serialize(data) });
}

export async function createMembershipPlanPrice(req, res) {
  const { planId, trainingTypeId, monthlyPrice } = req.validated.body;

  const data = await prisma.membershipPlanPrice.create({
    data: { planId, trainingTypeId, monthlyPrice },
    include: detailInclude,
  });

  res.status(201).json({ ok: true, data: serialize(data) });
}

export async function updateMembershipPlanPrice(req, res) {
  const { id } = req.validated.params;
  const { monthlyPrice, reason, changedBy } = req.validated.body;

  const existing = await prisma.membershipPlanPrice.findUniqueOrThrow({
    where: { id },
  });

  const data = await prisma.$transaction(async (tx) => {
    await tx.membershipPriceHistory.create({
      data: {
        planPriceId: id,
        oldPrice: existing.monthlyPrice,
        newPrice: monthlyPrice,
        reason,
        changedBy,
      },
    });

    return tx.membershipPlanPrice.update({
      where: { id },
      data: { monthlyPrice },
      include: detailInclude,
    });
  });

  res.json({ ok: true, data: serialize(data) });
}

export async function deleteMembershipPlanPrice(req, res) {
  const { id } = req.validated.params;

  await prisma.membershipPlanPrice.delete({ where: { id } });

  res.json({ ok: true, message: "Plan price deleted" });
}