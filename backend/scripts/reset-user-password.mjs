import "dotenv/config";
import bcrypt from "bcrypt";
import { prisma } from "../src/lib/prisma.js";
import { syncCredentialAccount } from "../src/lib/credentialAccount.js";

const email = (process.argv[2] || "").trim().toLowerCase();
const password = process.argv[3] || "";

if (!email || !password) {
  console.error("Usage: node scripts/reset-user-password.mjs <email> <password>");
  process.exit(1);
}

try {
  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, email: true, fullName: true, status: true },
  });

  if (!user) {
    console.log(JSON.stringify({ ok: false, message: "User not found", email }, null, 2));
    process.exit(1);
  }

  const passwordHash = await bcrypt.hash(password, 10);
  await prisma.user.update({
    where: { id: user.id },
    data: { password: passwordHash },
  });
  await syncCredentialAccount(user.id, passwordHash);

  const matches = await bcrypt.compare(password, passwordHash);
  console.log(
    JSON.stringify(
      {
        ok: true,
        email: user.email,
        fullName: user.fullName,
        status: user.status,
        passwordUpdated: true,
        passwordVerified: matches,
      },
      null,
      2
    )
  );
} finally {
  await prisma.$disconnect();
}
