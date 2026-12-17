/**
 * Set biometric device connectionMode to ADMS by serial number.
 * Usage: node scripts/set-device-adms.mjs <SERIAL>
 */
import "../src/config/load-env.js";
import { prisma } from "../src/lib/prisma.js";

const serial = String(process.argv[2] || "").trim();
if (!serial) {
  console.error("Usage: node scripts/set-device-adms.mjs <SERIAL>");
  process.exit(1);
}

const device = await prisma.biometricDevice.findUnique({
  where: { serialNumber: serial },
});
if (!device) {
  console.error(`No device with serialNumber=${serial}`);
  process.exit(1);
}

const updated = await prisma.biometricDevice.update({
  where: { id: device.id },
  data: { connectionMode: "ADMS" },
});

console.log(
  JSON.stringify(
    {
      id: updated.id,
      name: updated.name,
      serialNumber: updated.serialNumber,
      connectionMode: updated.connectionMode,
      ipAddress: updated.ipAddress,
      previousMode: device.connectionMode,
    },
    null,
    2
  )
);

await prisma.$disconnect();
