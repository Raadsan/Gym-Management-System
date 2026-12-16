import { randomUUID } from "node:crypto";

import { prisma } from "./prisma.js";

export async function syncCredentialAccount(userId, passwordHash) {
  const existing = await prisma.account.findFirst({
    where: { userId, providerId: "credential" },
  });
  if (!existing) {
    await prisma.account.create({
      data: {
        id: randomUUID(),
        accountId: userId,
        providerId: "credential",
        userId,
        password: passwordHash,
      },
    });
    return;
  }
  if (existing.password !== passwordHash || existing.accountId !== userId) {
    await prisma.account.update({
      where: { id: existing.id },
      data: { accountId: userId, password: passwordHash },
    });
  }
}
