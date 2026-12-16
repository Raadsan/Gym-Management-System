import { prisma } from "../../../lib/prisma.js";

/** Capability + API gate under existing Devices menu permission URL. */
export const DEVICE_AUTHORIZATION_MENU_URL = "/dashboard/biometric/devices";

export async function ensureDeviceAuthorizationMenu() {
  // Reuses Devices menu permissions; no separate sidebar entry required.
  return prisma.menu.findFirst({ where: { url: DEVICE_AUTHORIZATION_MENU_URL } });
}
