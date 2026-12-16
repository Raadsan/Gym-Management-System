import { prisma } from "../../lib/prisma.js";
import { DEFAULT_SHIFTS, DEFAULT_WORKING_DAYS } from "./defaultShifts.js";

function isLockWaitTimeout(error) {
  const code = String(error?.code ?? "");
  const message = String(error?.message ?? "");
  return (
    code === "P2034" ||
    code === "P1017" ||
    message.includes("1205") ||
    message.includes("Lock wait timeout") ||
    message.includes("try restarting transaction")
  );
}

async function sleep(ms) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function withLockRetry(label, fn, attempts = 2) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (!isLockWaitTimeout(error) || attempt === attempts) throw error;
      const delayMs = 400 * attempt;
      console.warn(
        `[ensureDefaultShifts] ${label}: lock wait (attempt ${attempt}/${attempts}), retry in ${delayMs}ms`
      );
      await sleep(delayMs);
    }
  }
  throw lastError;
}

async function upsertShift(shift) {
  const workingDays = DEFAULT_WORKING_DAYS;
  const fields = {
    name: shift.name,
    gender: shift.gender,
    startTime: shift.startTime,
    endTime: shift.endTime,
    description: shift.description,
    status: "ACTIVE",
  };

  const byKey = await prisma.shift.findFirst({
    where: { name: shift.name, gender: shift.gender },
  });

  const bySchedule = await prisma.shift.findFirst({
    where: {
      gender: shift.gender,
      startTime: shift.startTime,
      endTime: shift.endTime,
    },
  });

  let byLegacy = null;
  if (shift.legacyNames?.length) {
    byLegacy = await prisma.shift.findFirst({
      where: {
        gender: shift.gender,
        name: { in: shift.legacyNames },
      },
    });
  }

  // Prefer the (name, gender) row so we never violate shifts_name_gender_key.
  // Extra schedule/legacy duplicates are deactivated after the update.
  const target = byKey || bySchedule || byLegacy;
  const duplicateIds = [byKey, bySchedule, byLegacy]
    .filter(Boolean)
    .map((row) => row.id)
    .filter((id, index, all) => all.indexOf(id) === index);

  if (target) {
    // Avoid interactive transactions: lock waits can exceed Prisma's default
    // tx timeout and leave "expired transaction" errors on boot.
    await withLockRetry(`upsert ${shift.name}/${shift.gender}`, async () => {
      await prisma.shiftDay.deleteMany({ where: { shiftId: target.id } });
      await prisma.shift.update({
        where: { id: target.id },
        data: {
          ...fields,
          workingDays: {
            create: workingDays.map((day) => ({ day })),
          },
        },
      });
      const extras = duplicateIds.filter((id) => id !== target.id);
      if (extras.length) {
        await prisma.shift.updateMany({
          where: { id: { in: extras } },
          data: { status: "INACTIVE" },
        });
      }
    });

    return { id: target.id, created: false };
  }

  const created = await withLockRetry(`create ${shift.name}/${shift.gender}`, () =>
    prisma.shift.create({
      data: {
        ...fields,
        workingDays: {
          create: workingDays.map((day) => ({ day })),
        },
      },
    })
  );
  return { id: created.id, created: true };
}

/**
 * Upserts the 5 schedule shifts and deactivates every other shift
 * so Membership / Trainer / Employee dropdowns only show these.
 * Rows are not deleted (FK history preserved).
 *
 * Lock-wait timeouts are retried. Callers may soft-fail if the DB remains locked;
 * existing ACTIVE default shifts are usually already present.
 */
export async function ensureDefaultShifts() {
  // Fail fast on contested rows instead of blocking boot for the default 50s.
  try {
    await prisma.$executeRawUnsafe("SET SESSION innodb_lock_wait_timeout = 5");
  } catch {
    // ignore if the host disallows session overrides
  }

  const keepIds = [];
  let created = 0;
  let updated = 0;

  for (const shift of DEFAULT_SHIFTS) {
    const result = await upsertShift(shift);
    keepIds.push(result.id);
    if (result.created) created += 1;
    else updated += 1;
  }

  const deactivated = await withLockRetry("deactivate extras", () =>
    prisma.shift.updateMany({
      where: {
        id: { notIn: keepIds },
        status: "ACTIVE",
      },
      data: { status: "INACTIVE" },
    })
  );

  console.log(
    `Default shifts ensured (${created} created, ${updated} updated, ${deactivated.count} other shifts deactivated)`
  );
}
