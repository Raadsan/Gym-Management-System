import { prisma } from "../../../lib/prisma.js";

/**
 * Device user IDs already claimed in MemberBiometric, UserBiometric, or
 * TrainerBiometric for one device. Cross-table uniqueness is application-enforced.
 * @param {string} deviceId
 * @returns {Promise<string[]>}
 */
export async function loadDatabaseDeviceUserIds(deviceId) {
  const [memberRows, userRows, trainerRows] = await Promise.all([
    prisma.memberBiometric.findMany({
      where: { deviceId },
      select: { deviceUserId: true },
    }),
    prisma.userBiometric.findMany({
      where: { deviceId },
      select: { deviceUserId: true },
    }),
    prisma.trainerBiometric.findMany({
      where: { deviceId },
      select: { deviceUserId: true },
    }),
  ]);
  return [
    ...memberRows.map((row) => row.deviceUserId),
    ...userRows.map((row) => row.deviceUserId),
    ...trainerRows.map((row) => row.deviceUserId),
  ];
}
