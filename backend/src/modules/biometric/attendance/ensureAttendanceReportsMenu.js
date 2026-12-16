import { prisma } from "../../../lib/prisma.js";

const MENU_URL = "/dashboard/biometric/attendance/reports";

export async function ensureAttendanceReportsMenu() {
  const existing = await prisma.menu.findFirst({ where: { url: MENU_URL } });
  if (existing) return existing;

  const parent = await prisma.menu.findFirst({
    where: { title: "Gym Setup", parentId: null },
  });
  const menu = await prisma.menu.create({
    data: {
      title: "Attendance Reports",
      url: MENU_URL,
      icon: "BarChart3",
      order: 7,
      parentId: parent?.id ?? null,
    },
  });

  const roles = await prisma.role.findMany({ select: { id: true, name: true } });
  for (const role of roles) {
    if (!/admin/i.test(role.name)) continue;
    await prisma.rolePermission.upsert({
      where: { roleId_menuId: { roleId: role.id, menuId: menu.id } },
      update: { canView: true, canCreate: false, canEdit: false, canDelete: false },
      create: {
        roleId: role.id,
        menuId: menu.id,
        canView: true,
        canCreate: false,
        canEdit: false,
        canDelete: false,
      },
    });
  }
  return menu;
}
