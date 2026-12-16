import { prisma } from "../../../lib/prisma.js";

export const STAFF_BIOMETRIC_MENU_URL = "/dashboard/biometric/staff";

/**
 * Navigable management menu for Staff Biometric enrollment.
 */
export async function ensureStaffBiometricMenu() {
  const existing = await prisma.menu.findFirst({
    where: { url: STAFF_BIOMETRIC_MENU_URL },
  });
  if (existing) return existing;

  const parent = await prisma.menu.findFirst({
    where: { title: "Gym Setup", parentId: null },
  });

  const menu = await prisma.menu.create({
    data: {
      title: "Staff Biometric",
      url: STAFF_BIOMETRIC_MENU_URL,
      icon: "Fingerprint",
      order: 6,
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
