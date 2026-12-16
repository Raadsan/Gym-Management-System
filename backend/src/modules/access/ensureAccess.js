import bcrypt from "bcrypt";

import { syncCredentialAccount } from "../../lib/credentialAccount.js";
import { prisma } from "../../lib/prisma.js";
import { ensureMembershipMenu } from "../menu/ensureMembershipMenu.js";
import { seedGymMenus } from "../menu/seedGymMenus.js";

async function ensureBranchesMenu() {
  const existing = await prisma.menu.findFirst({
    where: { url: "/dashboard/branches" },
  });
  if (existing) return;

  await prisma.menu.updateMany({
    where: { parentId: null, order: { gte: 2 } },
    data: { order: { increment: 1 } },
  });

  await prisma.menu.create({
    data: {
      title: "Branches",
      url: "/dashboard/branches",
      icon: "Building2",
      order: 2,
      parentId: null,
    },
  });
  console.log("Added Branches menu");
}

export async function ensureAccessSetup() {
  if ((await prisma.menu.count()) === 0) {
    await seedGymMenus();
    console.log("Seeded default gym menus");
  } else {
    await ensureBranchesMenu();
    // Biometric-first staging DBs skip seedGymMenus; restore Membership when missing.
    await ensureMembershipMenu();
  }

  let adminRole = await prisma.role.findFirst({
    where: { name: "Administrator" },
  });
  if (!adminRole) {
    adminRole = await prisma.role.create({
      data: {
        name: "Administrator",
        description: "Full access to the gym system",
        status: "ACTIVE",
      },
    });
    console.log("Created Administrator role");
  }

  const menus = await prisma.menu.findMany({ select: { id: true, url: true } });
  const existing = await prisma.rolePermission.findMany({
    where: { roleId: adminRole.id },
    select: { menuId: true },
  });
  const have = new Set(existing.map((row) => row.menuId));
  const missing = menus.filter((menu) => !have.has(menu.id));
  if (missing.length) {
    await prisma.rolePermission.createMany({
      data: missing.map((menu) => ({
        roleId: adminRole.id,
        menuId: menu.id,
        canView: true,
        canCreate: true,
        canEdit: true,
        canDelete: true,
      })),
    });
  }

  if ((await prisma.user.count()) === 0) {
    await prisma.user.create({
      data: {
        fullName: "Gym Admin",
        email: "admin@gym.local",
        password: await bcrypt.hash("Admin@123", 10),
        roleId: adminRole.id,
        status: "ACTIVE",
      },
    });
    console.log("Created default admin user admin@gym.local");
  }

  await linkAdminCredential();
}

async function linkAdminCredential() {
  const adminUser = await prisma.user.findUnique({
    where: { email: "admin@gym.local" },
  });
  if (!adminUser) return;

  if (!adminUser.username) {
    const taken = await prisma.user.findUnique({ where: { username: "admin" } });
    if (!taken) {
      await prisma.user.update({
        where: { id: adminUser.id },
        data: {
          username: "admin",
          displayUsername: "admin",
          emailVerified: true,
        },
      });
      adminUser.username = "admin";
    }
  }

  await syncCredentialAccount(adminUser.id, adminUser.password);
}
