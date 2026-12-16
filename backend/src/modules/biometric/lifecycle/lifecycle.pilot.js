/**
 * Phase 8M — single-member (or small allowlist) lifecycle pilot.
 *
 * Enables scoped lifecycle operations WITHOUT global
 * ZK_BIOMETRIC_LIFECYCLE_ENABLED=true. When the pilot flag is on,
 * ONLY explicit member codes may be targeted for enqueue/process.
 *
 * Env:
 *   ZK_BIOMETRIC_LIFECYCLE_PILOT=true
 *   ZK_LIFECYCLE_PILOT_MEMBER_CODES=MEM-00010
 *
 * Hardware APPLY remains separately gated by ZK_BIOMETRIC_LIFECYCLE_APPLY
 * and the production hardware allowlist / APPLY_HOLD rules.
 */

export function isLifecyclePilotEnabled(env = process.env) {
  return String(env.ZK_BIOMETRIC_LIFECYCLE_PILOT || "").toLowerCase() === "true";
}

export function isGlobalLifecycleEnabled(env = process.env) {
  return String(env.ZK_BIOMETRIC_LIFECYCLE_ENABLED || "").toLowerCase() === "true";
}

/**
 * Normalized uppercase member codes for the pilot allowlist.
 * Empty list = fail closed (pilot cannot target anyone).
 */
export function getLifecyclePilotMemberCodes(env = process.env) {
  return [
    ...new Set(
      String(env.ZK_LIFECYCLE_PILOT_MEMBER_CODES || "")
        .split(",")
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean)
    ),
  ];
}

/**
 * Pilot-only mode: restrict all lifecycle ops to the allowlist.
 * Active whenever the pilot flag is on and at least one code is listed.
 */
export function isLifecyclePilotOnlyMode(env = process.env) {
  return isLifecyclePilotEnabled(env) && getLifecyclePilotMemberCodes(env).length > 0;
}

/**
 * Lifecycle may enqueue/process when global ENABLED is true, OR when a
 * non-empty pilot allowlist is active (scoped enable without global flag).
 */
export function isLifecycleEnqueueEnabled(env = process.env) {
  if (isGlobalLifecycleEnabled(env)) return true;
  return isLifecyclePilotOnlyMode(env);
}

export function normalizeMemberCode(code) {
  return String(code || "").trim().toUpperCase();
}

/**
 * When pilot-only mode is active, only allowlisted member codes pass.
 * When pilot is off, all members pass (global ENABLED path).
 */
export function isMemberCodeInLifecycleScope(memberCode, env = process.env) {
  if (!isLifecyclePilotOnlyMode(env)) return true;
  const codes = getLifecyclePilotMemberCodes(env);
  return codes.includes(normalizeMemberCode(memberCode));
}

/**
 * Filter member IDs by pilot scope using a memberId → memberCode map.
 */
export function filterMemberIdsForLifecycleScope(
  memberIds = [],
  memberCodeById = new Map(),
  env = process.env
) {
  const ids = [...new Set((memberIds || []).filter(Boolean))];
  if (!isLifecyclePilotOnlyMode(env)) return ids;
  return ids.filter((id) =>
    isMemberCodeInLifecycleScope(memberCodeById.get(id), env)
  );
}

/** Hard-coded Phase 8M proposed pilot identity (for tests / dry-run docs). */
export const PHASE8M_PILOT_MEMBER_CODE = "MEM-00010";
