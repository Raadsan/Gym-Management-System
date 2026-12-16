const PROTECTED_DEVICE_USER_ID = "999";
const MAX_DEVICE_USER_ID = 30000;

/**
 * Next numeric device user ID that is not on the device, not already stored,
 * and not the protected SDK test user 999.
 * @param {string[]} deviceUserIds
 * @param {string[]} databaseUserIds
 * @returns {string | null}
 */
export function allocateDeviceUserId(deviceUserIds, databaseUserIds) {
  const blocked = new Set(
    [...deviceUserIds, ...databaseUserIds, PROTECTED_DEVICE_USER_ID].map((id) =>
      String(id).trim()
    )
  );
  for (let n = 1; n <= MAX_DEVICE_USER_ID; n += 1) {
    const id = String(n);
    if (!blocked.has(id)) return id;
  }
  return null;
}

export { PROTECTED_DEVICE_USER_ID };
