import { assertBranch } from "../../lib/assertBranch.js";
import { prisma } from "../../lib/prisma.js";
import { serialize } from "../../utils/serialize.js";

const memberInclude = {
  branch: true,
  memberships: {
    orderBy: { createdAt: "desc" },
    take: 5,
    include: { plan: true, shift: true, trainingType: true },
  },
};

export async function listMembers(req, res) {
  const { gender, branchId, search } = req.validated.query;
  const where = {};

  if (gender) where.gender = gender;
  if (branchId) where.branchId = branchId;
  if (search) {
    where.OR = [
      { fullName: { contains: search } },
      { phone: { contains: search } },
      { memberCode: { contains: search } },
      { email: { contains: search } },
    ];
  }

  const data = await prisma.member.findMany({
    where,
    orderBy: { createdAt: "desc" },
    include: { branch: true },
  });

  res.json({ ok: true, data: serialize(data) });
}

export async function getMember(req, res) {
  const { id } = req.validated.params;

  const data = await prisma.member.findUniqueOrThrow({
    where: { id },
    include: memberInclude,
  });

  res.json({ ok: true, data: serialize(data) });
}

export async function createMember(req, res) {
  await assertBranch(req.validated.body.branchId, { requireActive: true });

  const data = await prisma.member.create({
    data: req.validated.body,
    include: { branch: true },
  });

  res.status(201).json({ ok: true, data: serialize(data) });
}

export async function updateMember(req, res) {
  const { id } = req.validated.params;
  if (req.validated.body.branchId) {
    await assertBranch(req.validated.body.branchId, { requireActive: true });
  }

  const data = await prisma.member.update({
    where: { id },
    data: req.validated.body,
    include: { branch: true },
  });

  res.json({ ok: true, data: serialize(data) });
}

export async function deleteMember(req, res) {
  const { id } = req.validated.params;

  await prisma.member.delete({ where: { id } });

  res.json({ ok: true, message: "Member deleted" });
}