import { serialize } from "../../utils/serialize.js";
import { prisma } from "../../lib/prisma.js";
import { mapMembershipRow, renewMembership } from "../membership/membershipService.js";

export async function listMembershipRenewals(req, res) {
  const { membershipId } = req.validated.query;
  const where = membershipId ? { membershipId } : {};

  const data = await prisma.membershipRenewal.findMany({
    where,
    include: { membership: { include: { member: true } } },
    orderBy: { renewedAt: "desc" },
  });

  res.json({ ok: true, data: serialize(data) });
}

export async function getMembershipRenewal(req, res) {
  const { id } = req.validated.params;

  const data = await prisma.membershipRenewal.findUniqueOrThrow({
    where: { id },
    include: { membership: true },
  });

  res.json({ ok: true, data: serialize(data) });
}

export async function createMembershipRenewal(req, res) {
  const { membershipId, payment, ...memInput } = req.validated.body;

  const data = await renewMembership(membershipId, memInput, payment ?? { amountPaid: 0 });

  res.status(201).json({ ok: true, data: serialize(mapMembershipRow(data)) });
}

export async function deleteMembershipRenewal(req, res) {
  const { id } = req.validated.params;

  await prisma.membershipRenewal.delete({ where: { id } });

  res.json({ ok: true, message: "Membership renewal deleted" });
}