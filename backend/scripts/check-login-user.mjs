import "dotenv/config";
import bcrypt from "bcrypt";
import { prisma } from "../src/lib/prisma.js";

const email = (process.argv[2] || "").trim().toLowerCase();
const password = process.argv[3] || "";

if (!email) {
  console.error("Usage: node scripts/check-login-user.mjs <email> <password>");
  process.exit(1);
}

try {
  const user = await prisma.user.findUnique({
    where: { email },
    select: {
      id: true,
      email: true,
      fullName: true,
      status: true,
      roleId: true,
      password: true,
      username: true,
      role: { select: { name: true } },
    },
  });

  if (!user) {
    console.log(JSON.stringify({ found: false, email }, null, 2));
    process.exit(0);
  }

  const hasUserPassword = Boolean(user.password);
  const userPasswordMatches = hasUserPassword
    ? await bcrypt.compare(password, user.password)
    : false;

  const account = await prisma.account.findFirst({
    where: { userId: user.id, providerId: "credential" },
    select: { id: true, password: true },
  });

  const hasAccountCredential = Boolean(account);
  const accountPasswordMatches = account?.password
    ? await bcrypt.compare(password, account.password)
    : false;

  console.log(
    JSON.stringify(
      {
        found: true,
        email: user.email,
        fullName: user.fullName,
        username: user.username,
        status: user.status,
        role: user.role?.name ?? null,
        hasUserPassword,
        userPasswordMatches,
        hasAccountCredential,
        accountPasswordMatches,
        canSignIn:
          user.status === "ACTIVE" &&
          Boolean(user.roleId) &&
          (userPasswordMatches || accountPasswordMatches),
      },
      null,
      2
    )
  );
} finally {
  await prisma.$disconnect();
}
