import { prisma } from "../../../lib/prisma.js";

const MENU_URL = "/dashboard/biometric/devices";

export async function ensureDeviceMenu() {
  const existing = await prisma.menu.findFirst({ where: { url: MENU_URL } });
  if (existing) return existing;

  const parent = await prisma.menu.findFirst({
    where: { title: "Gym Setup", parentId: null },
  });

  const menu = await prisma.menu.create({
    data: {
      title: "Devices",
      url: MENU_URL,
      icon: "Fingerprint",
      order: 4,
      parentId: parent?.id ?? null,
    },
  });

  const roles = await prisma.role.findMany({ select: { id: true, name: true } });
  for (const role of roles) {
    if (!/admin/i.test(role.name)) continue;
    await prisma.rolePermission.upsert({
      where: { roleId_menuId: { roleId: role.id, menuId: menu.id } },
      update: {
        canView: true,
        canCreate: true,
        canEdit: true,
        canDelete: true,
      },
      create: {
        roleId: role.id,
        menuId: menu.id,
        canView: true,
        canCreate: true,
        canEdit: true,
        canDelete: true,
      },
    });
  }

  return menu;
}
