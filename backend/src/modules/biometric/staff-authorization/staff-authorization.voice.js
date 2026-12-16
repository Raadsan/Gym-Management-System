import { deviceConnection } from "../device.connection.js";

/**
 * Confirmed K40 Pro voice indexes for staff authorization feedback.
 * Index 1 (Incorrect Password) is intentionally unused.
 */
export const STAFF_AUTH_VOICE = {
  ALLOWED: 0,
  DENIED: 2,
  INVALID_BIOMETRIC: 3,
};

/**
 * Map a staff authorization decision/reason to a device voice index.
 * Index 3 only for staff BIOMETRIC_INACTIVE (inactive UserBiometric).
 * Member-path BIOMETRIC_NOT_REGISTERED is not handled here.
 *
 * @param {{ decision?: string | null, reason?: string | null }} input
 * @returns {number | null}
 */
export function resolveStaffAuthVoiceIndex(input = {}) {
  const decision = input.decision ?? null;
  const reason = input.reason ?? null;

  if (decision === "ALLOWED") {
    return STAFF_AUTH_VOICE.ALLOWED;
  }

  if (decision === "DENIED") {
    if (reason === "BIOMETRIC_INACTIVE") {
      return STAFF_AUTH_VOICE.INVALID_BIOMETRIC;
    }
    return STAFF_AUTH_VOICE.DENIED;
  }

  return null;
}

/**
 * Build TCP config for a stored biometric device row.
 * @param {{ ipAddress?: string | null, port?: number | null }} device
 */
function deviceTcpConfig(device) {
  return {
    ip: String(device.ipAddress || "").trim(),
    port: Number(device.port) || 4370,
    timeout: Number(process.env.ZK_DEVICE_TIMEOUT) || 10000,
    inport: Number(process.env.ZK_DEVICE_INPORT) || 4000,
  };
}

/**
 * Play post-authorization voice on the K40 Pro after a new auth decision.
 * Used by staff punches and member ALLOWED (index 0) / DENIED (index 2) punches.
 * Never throws — sync/authorization must continue if the speaker fails.
 * Cannot prevent the device's local Thank You (post-hoc only).
 *
 * @param {{
 *   device: { id: string, ipAddress?: string | null, port?: number | null, connectionMode?: string | null },
 *   decision: string,
 *   reason?: string | null,
 *   eventKey: string,
 *   playTestVoice?: (config: object, index: number) => Promise<unknown>,
 * }} input
 */
export async function playStaffAuthorizationVoice(input) {
  const voiceIndex = resolveStaffAuthVoiceIndex({
    decision: input.decision,
    reason: input.reason,
  });

  if (voiceIndex == null) {
    return { played: false, voiceIndex: null, ok: false, error: "NO_VOICE_MAPPING" };
  }

  const device = input.device;
  if (!device?.id) {
    return { played: false, voiceIndex, ok: false, error: "MISSING_DEVICE" };
  }
  if (device.connectionMode && device.connectionMode !== "TCP") {
    return { played: false, voiceIndex, ok: false, error: "DEVICE_NOT_TCP" };
  }
  if (!String(device.ipAddress || "").trim()) {
    return { played: false, voiceIndex, ok: false, error: "MISSING_DEVICE_IP" };
  }

  const config = deviceTcpConfig(device);
  const play =
    typeof input.playTestVoice === "function"
      ? input.playTestVoice
      : (cfg, index) => deviceConnection.playTestVoice(cfg, index);

  try {
    const result = await play(config, voiceIndex);
    const ok = result?.ok !== false;
    if (!ok) {
      console.error(
        "[staff-auth-voice]",
        JSON.stringify({
          deviceId: device.id,
          eventKey: input.eventKey,
          voiceIndex,
          error: result?.name || result?.error || "VOICE_NACK",
          reply: result ?? null,
        })
      );
    } else {
      console.info(
        "[staff-auth-voice]",
        JSON.stringify({
          deviceId: device.id,
          eventKey: input.eventKey,
          voiceIndex,
          ok: true,
        })
      );
    }
    return { played: true, voiceIndex, ok, error: ok ? null : result?.name || "VOICE_NACK", result };
  } catch (error) {
    const message = error?.message || String(error);
    console.error(
      "[staff-auth-voice]",
      JSON.stringify({
        deviceId: device.id,
        eventKey: input.eventKey,
        voiceIndex,
        error: message,
      })
    );
    return { played: true, voiceIndex, ok: false, error: message };
  }
}
