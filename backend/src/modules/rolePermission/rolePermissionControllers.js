import { prisma } from "../../lib/prisma.js";
import { serialize } from "../../utils/serialize.js";

export async function permissionsSummary(_req, res) {
  const roles = await prisma.role.findMany({
    orderBy: { name: "asc" },
    include: {
      rolePermissions: true,
      _count: { select: { users: true } },
    },
  });

  const data = roles.map((role) => {
    const counts = { view: 0, create: 0, edit: 0, delete: 0 };
    for (const item of role.rolePermissions) {
      if (item.canView) counts.view += 1;
      if (item.canCreate) counts.create += 1;
      if (item.canEdit) counts.edit += 1;
      if (item.canDelete) counts.delete += 1;
    }
    return {
      roleId: role.id,
      name: role.name,
      description: role.description,
      status: role.status,
      userCount: role._count.users,
      viewCount: counts.view,
      createCount: counts.create,
      editCount: counts.edit,
      deleteCount: counts.delete,
    };
  });

  res.json({ ok: true, data: serialize(data) });
}

export async function listRolePermissions(req, res) {
  const { roleId } = req.validated.query;
  const role = await prisma.role.findUnique({ where: { id: roleId } });
  if (!role) {
    const err = new Error("Role not found");
    err.statusCode = 404;
    throw err;
  }

  let rows = await prisma.rolePermission.findMany({
    where: { roleId },
    include: {
      menu: { select: { id: true, title: true, url: true, parentId: true, order: true } },
    },
  });

  if (rows.length === 0 && role.name.toLowerCase().includes("admin")) {
    const menus = await prisma.menu.findMany({ select: { id: true, url: true } });
    if (menus.length) {
      await prisma.rolePermission.createMany({
        data: menus.map((menu) => ({
          roleId,
          menuId: menu.id,
          canView: true,
          canCreate: true,
          canEdit: true,
          canDelete: true,
        })),
      });
      rows = await prisma.rolePermission.findMany({
        where: { roleId },
        include: {
          menu: { select: { id: true, title: true, url: true, parentId: true, order: true } },
        },
      });
    }
  }

  res.json({ ok: true, data: serialize(rows) });
}

export async function saveRolePermissions(req, res) {
  const { roleId, permissions } = req.validated.body;
  const role = await prisma.role.findUnique({ where: { id: roleId } });
  if (!role) {
    const err = new Error("Role not found");
    err.statusCode = 404;
    throw err;
  }

  await prisma.$transaction([
    prisma.rolePermission.deleteMany({ where: { roleId } }),
    prisma.rolePermission.createMany({
      data: permissions.map((item) => ({
        roleId,
        menuId: item.menuId,
        canView: item.canView,
        canCreate: item.canCreate,
        canEdit: item.canEdit,
        canDelete: item.canDelete,
      })),
    }),
  ]);

  res.json({
    ok: true,
    message: "Role permissions saved",
    data: { count: permissions.length },
  });
}
