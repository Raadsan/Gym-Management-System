import { prisma } from "../../lib/prisma.js";

export const MEMBERSHIP_MENU_URL = "/dashboard/membership";

/**
 * Idempotent: when menus were bootstrapped by biometric ensures first,
 * seedGymMenus never runs and Membership is absent from the sidebar.
 * Safe no-op if the menu already exists (typical production).
 */
export async function ensureMembershipMenu() {
  const existing = await prisma.menu.findFirst({
    where: { url: MEMBERSHIP_MENU_URL },
  });
  if (existing) return existing;

  const parent = await prisma.menu.findFirst({
    where: { title: "Members", parentId: null, url: null },
  });

  const menu = await prisma.menu.create({
    data: {
      title: "Membership",
      url: MEMBERSHIP_MENU_URL,
      icon: "Users",
      order: parent ? 1 : 3,
      parentId: parent?.id ?? null,
    },
  });

  console.log("Added Membership menu");
  return menu;
}
