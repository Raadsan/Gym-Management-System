/**
 * Ask K40 to push all FP templates via OPERLOG (CHECK command).
 * Usage: node scripts/adms-pull-templates.mjs [SERIAL]
 */
import "../src/config/load-env.js";
import { prisma } from "../src/lib/prisma.js";
import {
  buildCheckCommand,
  enqueueAdmsCommand,
} from "../src/modules/biometric/adms/adms.commands.js";

const serial =
  String(process.argv[2] || "").trim() ||
  String(process.env.ZK_DEVICE_SERIAL || "GED7253701197").trim();

const device = await prisma.biometricDevice.findUnique({
  where: { serialNumber: serial },
});
if (!device) {
  console.error("Device not found:", serial);
  process.exit(1);
}

const row = await enqueueAdmsCommand({
  sn: serial,
  body: buildCheckCommand(),
  deviceId: device.id,
  purpose: "CHECK_PULL_FP",
});
console.log(
  JSON.stringify(
    {
      cmdId: row.cmdId,
      sn: serial,
      note: "Wait for OPERLOG FP uploads; backups appear on member biometrics",
    },
    null,
    2
  )
);
await prisma.$disconnect();
