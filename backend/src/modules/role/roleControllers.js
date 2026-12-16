import { prisma } from "../../lib/prisma.js";
import { serialize } from "../../utils/serialize.js";

function conflict(message) {
  const err = new Error(message);
  err.statusCode = 409;
  return err;
}

async function assertUniqueName(name, excludeId) {
  const existing = await prisma.role.findFirst({
    where: {
      name,
      ...(excludeId ? { NOT: { id: excludeId } } : {}),
    },
    select: { id: true },
  });
  if (existing) {
    throw conflict(`A role named "${name}" already exists`);
  }
}

export async function listRoles(req, res) {
  const { page = 1, pageSize = 10, search, status } = req.validated.query;

  const where = {};
  if (status) where.status = status;
  if (search?.trim()) {
    where.name = { contains: search.trim() };
  }

  const take = pageSize;
  const skip = (page - 1) * pageSize;

  const [total, rows] = await Promise.all([
    prisma.role.count({ where }),
    prisma.role.findMany({
      where,
      skip,
      take,
      orderBy: { createdAt: "desc" },
      include: { _count: { select: { users: true, rolePermissions: true } } },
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

export async function getRole(req, res) {
  const { id } = req.validated.params;

  const data = await prisma.role.findUniqueOrThrow({ where: { id } });

  res.json({ ok: true, data: serialize(data) });
}

export async function createRole(req, res) {
  const body = req.validated.body;
  const name = body.name.trim();

  await assertUniqueName(name);

  const data = await prisma.role.create({
    data: {
      name,
      description: body.description?.trim() || null,
      status: body.status ?? "ACTIVE",
    },
  });

  res.status(201).json({ ok: true, data: serialize(data) });
}

export async function updateRole(req, res) {
  const { id } = req.validated.params;
  const body = req.validated.body;

  const existing = await prisma.role.findUnique({ where: { id } });
  if (!existing) {
    const err = new Error("Role not found");
    err.statusCode = 404;
    throw err;
  }

  const name = body.name != null ? body.name.trim() : undefined;
  if (name) await assertUniqueName(name, id);

  const data = await prisma.role.update({
    where: { id },
    data: {
      ...(name != null ? { name } : {}),
      ...(body.description !== undefined
        ? { description: body.description?.trim() || null }
        : {}),
      ...(body.status != null ? { status: body.status } : {}),
    },
  });

  res.json({ ok: true, data: serialize(data) });
}

export async function deleteRole(req, res) {
  const { id } = req.validated.params;

  const assigned = await prisma.user.count({ where: { roleId: id } });
  if (assigned > 0) {
    throw conflict(
      `Cannot delete this role. ${assigned} user(s) are still assigned to it.`
    );
  }

  try {
    await prisma.role.delete({ where: { id } });
  } catch (error) {
    if (error.code === "P2003") {
      throw conflict(
        "Cannot delete this role because it is referenced by existing records"
      );
    }
    throw error;
  }

  res.json({ ok: true, message: "Role deleted" });
}
