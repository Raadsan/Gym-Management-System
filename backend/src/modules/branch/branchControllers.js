import { prisma } from "../../lib/prisma.js";
import { serialize } from "../../utils/serialize.js";
import { generateBranchCode } from "../../utils/generateCodes.js";

const branchInclude = {
  manager: {
    select: {
      id: true,
      fullName: true,
      email: true,
      status: true,
      roleId: true,
    },
  },
};

async function assertManager(managerId) {
  if (!managerId) return null;
  const user = await prisma.user.findUnique({
    where: { id: managerId },
    select: { id: true, status: true, fullName: true },
  });
  if (!user) {
    const err = new Error("Branch manager not found");
    err.statusCode = 404;
    throw err;
  }
  if (user.status !== "ACTIVE") {
    const err = new Error("Branch manager must be an active user");
    err.statusCode = 400;
    throw err;
  }
  return user;
}

async function assertBranchDeletable(id) {
  const [members, trainers, employees] = await Promise.all([
    prisma.member.count({ where: { branchId: id } }),
    prisma.trainer.count({ where: { branchId: id } }),
    prisma.employee.count({ where: { branchId: id } }),
  ]);

  const parts = [];
  if (members) parts.push(`${members} member${members === 1 ? "" : "s"}`);
  if (trainers) parts.push(`${trainers} trainer${trainers === 1 ? "" : "s"}`);
  if (employees) parts.push(`${employees} employee${employees === 1 ? "" : "s"}`);

  if (parts.length) {
    const err = new Error(
      `Cannot delete this branch because it still has ${parts.join(", ")}. Deactivate the branch instead.`
    );
    err.statusCode = 400;
    throw err;
  }
}

export async function branchStats(_req, res) {
  const [total, active, inactive] = await Promise.all([
    prisma.branch.count(),
    prisma.branch.count({ where: { status: "ACTIVE" } }),
    prisma.branch.count({ where: { status: "INACTIVE" } }),
  ]);

  res.json({
    ok: true,
    data: serialize({ total, active, inactive }),
  });
}

export async function listBranches(req, res) {
  const { page = 1, pageSize = 10, search, status, city } = req.validated.query;

  const where = {};
  if (status) where.status = status;
  if (city?.trim()) where.city = { contains: city.trim() };
  if (search?.trim()) {
    const q = search.trim();
    where.OR = [
      { branchCode: { contains: q } },
      { branchName: { contains: q } },
      { phone: { contains: q } },
      { city: { contains: q } },
    ];
  }

  const take = pageSize;
  const skip = (page - 1) * pageSize;

  const [total, rows] = await Promise.all([
    prisma.branch.count({ where }),
    prisma.branch.findMany({
      where,
      skip,
      take,
      orderBy: { createdAt: "desc" },
      include: branchInclude,
    }),
  ]);

  res.json({
    ok: true,
    data: serialize(rows),
    meta: serialize({
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    }),
  });
}

export async function getBranch(req, res) {
  const { id } = req.validated.params;

  const data = await prisma.branch.findUniqueOrThrow({
    where: { id },
    include: branchInclude,
  });

  res.json({ ok: true, data: serialize(data) });
}

export async function getBranchDetailStats(req, res) {
  const { id } = req.validated.params;

  await prisma.branch.findUniqueOrThrow({ where: { id } });

  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const endOfToday = new Date(startOfToday);
  endOfToday.setDate(endOfToday.getDate() + 1);

  const [totalMembers, activeMemberships, totalTrainers, totalEmployees, todayPaymentsAgg] =
    await Promise.all([
      prisma.member.count({ where: { branchId: id } }),
      prisma.membership.count({
        where: { status: "ACTIVE", member: { branchId: id } },
      }),
      prisma.trainer.count({ where: { branchId: id } }),
      prisma.employee.count({ where: { branchId: id } }),
      prisma.membershipPayment.aggregate({
        where: {
          paymentDate: { gte: startOfToday, lt: endOfToday },
          membership: { member: { branchId: id } },
        },
        _sum: { amount: true },
      }),
    ]);

  res.json({
    ok: true,
    data: serialize({
      totalMembers,
      activeMemberships,
      totalTrainers,
      totalEmployees,
      todayAttendance: 0,
      todayPayments: Number(todayPaymentsAgg._sum.amount ?? 0),
      linked: true,
    }),
  });
}

export async function createBranch(req, res) {
  const body = req.validated.body;

  await assertManager(body.managerId);

  const data = await prisma.$transaction(async (tx) => {
    const branchCode = await generateBranchCode(tx);
    return tx.branch.create({
      data: {
        branchCode,
        branchName: body.branchName.trim(),
        phone: body.phone.trim(),
        email: body.email,
        address: body.address.trim(),
        city: body.city.trim(),
        managerId: body.managerId,
        openingDate: body.openingDate,
        status: body.status ?? "ACTIVE",
        description: body.description,
      },
      include: branchInclude,
    });
  });

  res.status(201).json({ ok: true, data: serialize(data) });
}

export async function updateBranch(req, res) {
  const { id } = req.validated.params;
  const body = req.validated.body;

  await prisma.branch.findUniqueOrThrow({ where: { id } });

  if (body.managerId !== undefined) {
    await assertManager(body.managerId);
  }

  const data = await prisma.branch.update({
    where: { id },
    data: {
      ...(body.branchName != null ? { branchName: body.branchName.trim() } : {}),
      ...(body.phone != null ? { phone: body.phone.trim() } : {}),
      ...(body.email !== undefined ? { email: body.email } : {}),
      ...(body.address != null ? { address: body.address.trim() } : {}),
      ...(body.city != null ? { city: body.city.trim() } : {}),
      ...(body.managerId !== undefined ? { managerId: body.managerId } : {}),
      ...(body.openingDate != null ? { openingDate: body.openingDate } : {}),
      ...(body.status != null ? { status: body.status } : {}),
      ...(body.description !== undefined ? { description: body.description } : {}),
    },
    include: branchInclude,
  });

  res.json({ ok: true, data: serialize(data) });
}

export async function changeBranchStatus(req, res) {
  const { id } = req.validated.params;
  const { status } = req.validated.body;

  const data = await prisma.branch.update({
    where: { id },
    data: { status },
    include: branchInclude,
  });

  res.json({ ok: true, data: serialize(data) });
}

export async function deleteBranch(req, res) {
  const { id } = req.validated.params;

  await prisma.branch.findUniqueOrThrow({ where: { id } });
  await assertBranchDeletable(id);

  await prisma.branch.delete({ where: { id } });

  res.json({ ok: true, message: "Branch deleted" });
}
