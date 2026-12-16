/** Single in-process enrollment lock shared by member and staff flows. */
let activeSessionId = null;

export function isEnrollmentRunning() {
  return Boolean(activeSessionId);
}

/**
 * @param {string} sessionId
 * @returns {boolean}
 */
export function claimEnrollmentSession(sessionId) {
  if (activeSessionId) return false;
  activeSessionId = sessionId;
  return true;
}

/**
 * @param {string} sessionId
 */
export function releaseEnrollmentSession(sessionId) {
  if (activeSessionId === sessionId) activeSessionId = null;
}

export function getActiveEnrollmentSessionId() {
  return activeSessionId;
}
