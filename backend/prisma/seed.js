import "dotenv/config";
import { prisma } from "../src/lib/prisma.js";
import { DEFAULT_SHIFTS } from "../src/modules/shift/defaultShifts.js";
import { ensureDefaultShifts } from "../src/modules/shift/ensureDefaultShifts.js";

const TRAINING_TYPES = [
  {
    name: "Self Training",
    slug: "self-training",
    description: "Member trains independently without a personal coach.",
    status: "ACTIVE",
  },
  {
    name: "Coach Training",
    slug: "coach-training",
    description: "Member receives training and guidance from a personal coach.",
    status: "ACTIVE",
  },
];

const MEMBERSHIP_PLANS = [
  {
    name: "Basic",
    description: "Essential gym access with standard facilities.",
    durationType: "MONTHLY",
    status: "ACTIVE",
  },
  {
    name: "Standard",
    description: "Full access plus extended hours and group sessions.",
    durationType: "MONTHLY",
    status: "ACTIVE",
  },
  {
    name: "Premium",
    description: "All-access membership with priority coaching support.",
    durationType: "MONTHLY",
    status: "ACTIVE",
  },
];

/** plan name + training type slug → monthly price (USD) */
const PLAN_PRICES = [
  { planName: "Basic", trainingSlug: "self-training", monthlyPrice: 25 },
  { planName: "Basic", trainingSlug: "coach-training", monthlyPrice: 45 },
  { planName: "Standard", trainingSlug: "self-training", monthlyPrice: 35 },
  { planName: "Standard", trainingSlug: "coach-training", monthlyPrice: 55 },
  { planName: "Premium", trainingSlug: "self-training", monthlyPrice: 50 },
  { planName: "Premium", trainingSlug: "coach-training", monthlyPrice: 75 },
];

async function seedTrainingTypes() {
  for (const row of TRAINING_TYPES) {
    await prisma.trainingType.upsert({
      where: { slug: row.slug },
      create: row,
      update: {
        name: row.name,
        description: row.description,
        status: row.status,
      },
    });
  }
  console.log(`Training types: ${TRAINING_TYPES.length} upserted`);
}

async function seedShifts() {
  await ensureDefaultShifts();
  const dayCount = await prisma.shiftDay.count();
  console.log(
    `Shifts: ${DEFAULT_SHIFTS.length} configured, shift days total: ${dayCount}`
  );
}

async function seedMembershipPlans() {
  for (const plan of MEMBERSHIP_PLANS) {
    await prisma.membershipPlan.upsert({
      where: { name: plan.name },
      create: plan,
      update: {
        description: plan.description,
        durationType: plan.durationType,
        status: plan.status,
      },
    });
  }
  console.log(`Membership plans: ${MEMBERSHIP_PLANS.length} upserted`);
}

async function seedPlanPrices() {
  for (const row of PLAN_PRICES) {
    const plan = await prisma.membershipPlan.findUnique({
      where: { name: row.planName },
    });
    const trainingType = await prisma.trainingType.findUnique({
      where: { slug: row.trainingSlug },
    });
    if (!plan || !trainingType) {
      console.warn(
        `Skip price ${row.planName}/${row.trainingSlug}: missing plan or training type`
      );
      continue;
    }

    await prisma.membershipPlanPrice.upsert({
      where: {
        planId_trainingTypeId: {
          planId: plan.id,
          trainingTypeId: trainingType.id,
        },
      },
      create: {
        planId: plan.id,
        trainingTypeId: trainingType.id,
        monthlyPrice: row.monthlyPrice,
      },
      update: { monthlyPrice: row.monthlyPrice },
    });
  }
  const count = await prisma.membershipPlanPrice.count();
  console.log(`Plan prices: ${PLAN_PRICES.length} upserted (table total: ${count})`);
}

async function main() {
  console.log("Seeding gym data…");
  await seedTrainingTypes();
  await seedShifts();
  await seedMembershipPlans();
  await seedPlanPrices();
  console.log("Seed finished.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });