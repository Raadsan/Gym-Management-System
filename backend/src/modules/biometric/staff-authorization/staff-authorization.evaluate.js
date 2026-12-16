/**
 * Pure staff authorization decision (no DB writes).
 * Same rules as trainers: active user + enabled biometric mapping.
 * Does NOT check Staff Full Access role permission.
 *
 * @param {{
 *   device: { id: string, status: string },
 *   mapping: {
 *     id: string,
 *     userId: string,
 *     deviceUserId: string,
 *     status: string,
 *     authorizationStatus?: string | null,
 *     deviceTemplateState?: string | null,
 *     restoreRequiredUntilVerified?: boolean | null,
 *     user?: { id: string, fullName?: string | null, status?: string | null } | null
 *   },
 * }} input
 */
export function resolveStaffAuthorization(input) {
  const { device, mapping } = input;
  const userId = mapping.userId;
  const staffName = mapping.user?.fullName ?? null;

  const base = {
    kind: "staff",
    userId,
    staffName,
    deviceId: device.id,
    deviceUserId: String(mapping.deviceUserId),
    userBiometricId: mapping.id,
  };

  if (device.status !== "ACTIVE") {
    return {
      ...base,
      outcome: "STAFF_DENIED",
      decision: "DENIED",
      status: "DENIED",
      reason: "DEVICE_INACTIVE",
    };
  }

  if (
    mapping.status !== "ACTIVE" ||
    (mapping.authorizationStatus ?? "ENABLED") === "DISABLED" ||
    mapping.deviceTemplateState === "REMOVED" ||
    mapping.restoreRequiredUntilVerified === true
  ) {
    return {
      ...base,
      outcome: "STAFF_DENIED",
      decision: "DENIED",
      status: "DENIED",
      reason: "BIOMETRIC_INACTIVE",
    };
  }

  if (!mapping.user || mapping.user.status !== "ACTIVE") {
    return {
      ...base,
      outcome: "STAFF_DENIED",
      decision: "DENIED",
      status: "DENIED",
      reason: "USER_INACTIVE",
    };
  }

  return {
    ...base,
    outcome: "STAFF_AUTHORIZED",
    decision: "ALLOWED",
    status: "ALLOWED",
    reason: null,
  };
}
