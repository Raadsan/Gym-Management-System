/**
 * Ensure allowlist + enqueue EXPIRE_DELETE for a member (ADMS, even without backup).
 * Usage: node scripts/adms-enqueue-expire.mjs MEM-00007
 */
import "../src/config/load-env.js";
import { prisma } from "../src/lib/prisma.js";
import { ensureProductionAllowlistEntry } from "../src/modules/biometric/lifecycle/lifecycle.hardware-allowlist.js";
import { enqueueExpireDeleteJobs } from "../src/modules/biometric/lifecycle/lifecycle.service.js";

const memberCode = String(process.argv[2] || "").trim();
if (!memberCode) {
  console.error("Usage: node scripts/adms-enqueue-expire.mjs <MEMBER_CODE>");
  process.exit(1);
}

const member = await prisma.member.findFirst({
  where: { memberCode },
  include: {
    biometrics: { include: { device: true } },
  },
});
if (!member) {
  console.error("Member not found:", memberCode);
  process.exit(1);
}

for (const bio of member.biometrics || []) {
  const device = bio.device;
  const result = ensureProductionAllowlistEntry(
    {
      deviceId: device.id,
      ip: device.ipAddress || "0.0.0.0",
      serial: device.serialNumber,
      port: device.port || 4370,
      memberId: member.id,
      mappingId: bio.id,
      memberCode: member.memberCode,
      pin: bio.deviceUserId,
      fingerIndexes: [0],
    },
    process.env
  );
  console.log("allowlist", bio.deviceUserId, result);
}

const enq = await enqueueExpireDeleteJobs(prisma, {
  memberIds: [member.id],
  at: new Date(),
  env: process.env,
});
console.log(JSON.stringify(enq, null, 2));
await prisma.$disconnect();
