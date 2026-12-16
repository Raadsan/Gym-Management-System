import "dotenv/config";
import { prisma } from "../src/lib/prisma.js";

const email = (process.argv[2] || "").trim().toLowerCase();
const user = await prisma.user.findUnique({
  where: { email },
  select: { id: true, email: true, password: true },
});
if (!user) {
  console.log(JSON.stringify({ found: false, email }, null, 2));
  await prisma.$disconnect();
  process.exit(0);
}

const accounts = await prisma.account.findMany({
  where: { userId: user.id },
  select: {
    id: true,
    accountId: true,
    providerId: true,
    password: true,
    userId: true,
  },
});

console.log(
  JSON.stringify(
    {
      userId: user.id,
      email: user.email,
      userPassPrefix: user.password?.slice(0, 12) ?? null,
      accounts: accounts.map((a) => ({
        id: a.id,
        accountId: a.accountId,
        providerId: a.providerId,
        accountIdEqualsUserId: a.accountId === user.id,
        passPrefix: a.password?.slice(0, 12) ?? null,
        sameAsUserPassword: a.password === user.password,
      })),
    },
    null,
    2
  )
);

await prisma.$disconnect();
