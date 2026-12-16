import { createRequire } from "module";
import { prisma } from "../../../lib/prisma.js";
import {
  deviceConnection,
  registerExclusiveGuard,
} from "../device.connection.js";
import { processDeviceEvent } from "./attendance.processor.js";

const require = createRequire(import.meta.url);
const ZKLib = require("node-zklib");
const { COMMANDS } = require("node-zklib/constants");
const {
  createTCPHeader,
  checkNotEventTCP,
  decodeRecordRealTimeLog52,
} = require("node-zklib/utils");

/**
 * Real-time attendance via CMD_REG_EVENT / EF_ATTLOG on a dedicated TCP session.
 *
 * Connection strategy (K40 Pro): ONE management TCP session at a time.
 * Dual concurrent TCP to the same device is treated as unsafe. Poll briefly
 * pauses RT (exclusive guard), downloads logs, releases; DB/auth/voice run
 * outside the lock so RT resubscribes immediately.
 *
 * node-zklib getRealTimeLogs only attaches when listenerCount('data')===0, which
 * fails after CMD_CONNECT/executeCmd. We always register our own EF_ATTLOG handler.
 *
 * Polling remains the fallback. Does not suppress local "Thank You".
 */

/**
 * Documented strategy for tests and operators.
 */
export const RT_CONNECTION_STRATEGY = {
  mode: "single_tcp_short_rt_pause",
  dualTcpAssumedSafe: false,
  pollHoldsLockDuringDbProcess: false,
  regEventFlags: [0x01, 0x00, 0x00, 0x00], // EF_ATTLOG
};

/**
 * Send CMD_REG_EVENT and always attach an EF_ATTLOG data listener.
 * @param {InstanceType<typeof ZKLib>} zk
 * @param {(record: { userId: string, attTime: Date | string }) => void} onRecord
 */
export async function registerAttlogRealtimeListener(zk, onRecord) {
  const tcp = zk?.zklibTcp;
  if (!tcp?.socket || tcp.socket.destroyed) {
    throw new Error("RT TCP socket is not connected");
  }

  tcp.replyId = (tcp.replyId || 0) + 1;
  const payload = Buffer.from(RT_CONNECTION_STRATEGY.regEventFlags);
  const buf = createTCPHeader(
    COMMANDS.CMD_REG_EVENT,
    tcp.sessionId,
    tcp.replyId,
    payload
  );

  await new Promise((resolve, reject) => {
    tcp.socket.write(buf, null, (err) => (err ? reject(err) : resolve()));
  });

  if (typeof tcp._gymAttlogHandler === "function") {
    tcp.socket.removeListener("data", tcp._gymAttlogHandler);
  }

  const handler = (data) => {
    try {
      if (!checkNotEventTCP(data)) return;
      if (data.length > 16) {
        onRecord(decodeRecordRealTimeLog52(data));
      }
    } catch (error) {
      console.error(
        `[attendance-rt] EF_ATTLOG decode failed: ${error?.message || error}`
      );
    }
  };
  tcp._gymAttlogHandler = handler;
  tcp.socket.on("data", handler);
  return { ok: true, command: "CMD_REG_EVENT", event: "EF_ATTLOG" };
}

const DEFAULT_RECONNECT_MS = 2000;
const MAX_RECONNECT_MS = 60000;
const HEALTH_INTERVAL_MS = 15000;
const DEVICE_REFRESH_MS = 60000;

/** @type {AttendanceRealtimeManager | null} */
let singleton = null;

export function attendanceRealtimeConfig() {
  const raw =
    process.env.ZK_RT_ATTENDANCE_ENABLED ??
    process.env.BIOMETRIC_RT_ATTENDANCE_ENABLED;
  // Opt-in: require explicit true before opening a persistent RegEvent session.
  const enabled = raw === "true";
  const reconnectMs = Number(process.env.ZK_RT_RECONNECT_MS || DEFAULT_RECONNECT_MS);
  const maxReconnectMs = Number(process.env.ZK_RT_MAX_RECONNECT_MS || MAX_RECONNECT_MS);
  return {
    enabled,
    reconnectMs:
      Number.isFinite(reconnectMs) && reconnectMs >= 500
        ? reconnectMs
        : DEFAULT_RECONNECT_MS,
    maxReconnectMs:
      Number.isFinite(maxReconnectMs) && maxReconnectMs >= reconnectMs
        ? maxReconnectMs
        : MAX_RECONNECT_MS,
  };
}

/**
 * Normalize node-zklib RT payload ({ userId, attTime }) into processDeviceEvent record shape.
 * @param {unknown} raw
 * @param {string | null} [deviceIp]
 * @returns {{ deviceUserId: string, recordTime: string, userSn: null, ip: string | null } | null}
 */
export function normalizeRealtimeAttendanceLog(raw, deviceIp = null) {
  if (!raw || typeof raw !== "object") return null;
  const row = /** @type {Record<string, unknown>} */ (raw);
  const deviceUserId = String(row.deviceUserId ?? row.userId ?? "").trim();
  const recordTime = toIsoTime(row.recordTime ?? row.attTime);
  if (!deviceUserId || !recordTime) return null;
  return {
    deviceUserId,
    recordTime,
    userSn: null,
    ip: deviceIp ? String(deviceIp) : row.ip ? String(row.ip) : null,
  };
}

export function startAttendanceRealtime() {
  const config = attendanceRealtimeConfig();
  if (!config.enabled) {
    console.log("Real-time attendance listener disabled (ZK_RT_ATTENDANCE_ENABLED=false)");
    return config;
  }
  if (!singleton) {
    singleton = new AttendanceRealtimeManager(config);
  }
  singleton.start();
  return config;
}

export function stopAttendanceRealtime() {
  if (singleton) {
    singleton.stop();
    singleton = null;
  }
}

export function getAttendanceRealtimeStatus() {
  return singleton ? singleton.getStatus() : { enabled: false, running: false, devices: [] };
}

/**
 * Test seam: process one already-normalized RT record through the shared pipeline.
 * @param {object} device
 * @param {object} record
 * @param {object} [options]
 */
export async function handleRealtimeDeviceEvent(device, record, options = {}) {
  const started = Date.now();
  const normalized =
    record?.deviceUserId != null && record?.recordTime != null
      ? {
          deviceUserId: String(record.deviceUserId).trim(),
          recordTime: toIsoTime(record.recordTime) || String(record.recordTime),
          userSn: record.userSn ?? null,
          ip: record.ip ?? device.ipAddress ?? null,
        }
      : normalizeRealtimeAttendanceLog(record, device.ipAddress);
  if (!normalized) {
    return { accepted: false, reason: "invalid_rt_payload" };
  }

  const result = await processDeviceEvent(device, normalized, {
    ...options,
    source: options.source || "realtime",
  });

  const processingMs = Date.now() - started;
  const voice = result?.voice ?? null;
  console.info(
    "[attendance-rt]",
    JSON.stringify({
      eventKey:
        result?.log?.eventKey ||
        result?.staffLog?.eventKey ||
        null,
      deviceId: device.id,
      deviceUserId: normalized.deviceUserId,
      outcome: result?.duplicate
        ? "DUPLICATE"
        : result?.decision || result?.outcome || null,
      duplicate: Boolean(result?.duplicate),
      processingMs,
      voice: voice
        ? {
            voiceIndex: voice.voiceIndex ?? null,
            ok: voice.ok ?? null,
            error: voice.error ?? null,
          }
        : null,
      source: "realtime",
    })
  );
  return { accepted: true, processingMs, result };
}

class AttendanceRealtimeManager {
  /**
   * @param {{ enabled: boolean, reconnectMs: number, maxReconnectMs: number }} config
   */
  constructor(config) {
    this.config = config;
    /** @type {Map<string, DeviceRealtimeSession>} */
    this.sessions = new Map();
    this.running = false;
    this.pauseDepth = 0;
    this.refreshTimer = null;
    this.unregisterGuard = null;
    this.deviceRefreshInFlight = false;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.unregisterGuard = registerExclusiveGuard({
      before: () => this.pauseAll("exclusive_device_work"),
      after: () => this.resumeAll("exclusive_device_work_done"),
    });
    deviceConnection.setRealtimeVoiceHandler((cfg, index) =>
      this.playVoiceOnLiveSession(cfg, index)
    );
    console.log(
      `Real-time attendance listener started (CMD_REG_EVENT / getRealTimeLogs, reconnect ${this.config.reconnectMs}–${this.config.maxReconnectMs}ms)`
    );
    void this.refreshDevices();
    this.refreshTimer = setInterval(() => {
      void this.refreshDevices();
    }, DEVICE_REFRESH_MS);
    if (typeof this.refreshTimer.unref === "function") this.refreshTimer.unref();
  }

  stop() {
    this.running = false;
    if (this.refreshTimer) {
      clearInterval(this.refreshTimer);
      this.refreshTimer = null;
    }
    if (this.unregisterGuard) {
      this.unregisterGuard();
      this.unregisterGuard = null;
    }
    deviceConnection.setRealtimeVoiceHandler(null);
    for (const session of this.sessions.values()) {
      session.destroy();
    }
    this.sessions.clear();
  }

  getStatus() {
    return {
      enabled: this.config.enabled,
      running: this.running,
      pauseDepth: this.pauseDepth,
      devices: [...this.sessions.values()].map((s) => s.getStatus()),
    };
  }

  async pauseAll(reason) {
    this.pauseDepth += 1;
    if (this.pauseDepth !== 1) return;
    for (const session of this.sessions.values()) {
      await session.pause(reason);
    }
  }

  async resumeAll(reason) {
    if (this.pauseDepth <= 0) return;
    this.pauseDepth -= 1;
    if (this.pauseDepth !== 0) return;
    if (!this.running) return;
    for (const session of this.sessions.values()) {
      await session.resume(reason);
    }
  }

  /**
   * @param {{ ip: string, port?: number }} config
   * @param {number} voiceIndex
   */
  async playVoiceOnLiveSession(config, voiceIndex) {
    if (this.pauseDepth > 0) return null;
    const ip = String(config?.ip || "").trim();
    const port = Number(config?.port) || 4370;
    for (const session of this.sessions.values()) {
      if (session.matchesEndpoint(ip, port) && session.isListening()) {
        return session.playVoice(voiceIndex);
      }
    }
    return null;
  }

  async refreshDevices() {
    if (!this.running || this.deviceRefreshInFlight) return;
    this.deviceRefreshInFlight = true;
    try {
      const devices = await prisma.biometricDevice.findMany({
        where: {
          status: "ACTIVE",
          connectionMode: "TCP",
          ipAddress: { not: null },
        },
      });
      const activeIds = new Set(devices.map((d) => d.id));
      for (const [id, session] of this.sessions) {
        if (!activeIds.has(id)) {
          session.destroy();
          this.sessions.delete(id);
        }
      }
      for (const device of devices) {
        let session = this.sessions.get(device.id);
        if (!session) {
          session = new DeviceRealtimeSession(device, this.config, {
            onEvent: (dev, record) => handleRealtimeDeviceEvent(dev, record),
            isGloballyPaused: () => this.pauseDepth > 0,
          });
          this.sessions.set(device.id, session);
          if (this.pauseDepth === 0) {
            void session.resume("device_discovered");
          }
        } else {
          session.updateDevice(device);
        }
      }
    } catch (error) {
      console.error(`[attendance-rt] device refresh failed: ${error.message}`);
    } finally {
      this.deviceRefreshInFlight = false;
    }
  }
}

class DeviceRealtimeSession {
  /**
   * @param {object} device
   * @param {{ reconnectMs: number, maxReconnectMs: number }} config
   * @param {{ onEvent: Function, isGloballyPaused: () => boolean }} hooks
   */
  constructor(device, config, hooks) {
    this.device = device;
    this.config = config;
    this.hooks = hooks;
    /** @type {InstanceType<typeof ZKLib> | null} */
    this.zk = null;
    this.listening = false;
    this.paused = false;
    this.destroyed = false;
    this.reconnectAttempt = 0;
    this.reconnectTimer = null;
    this.healthTimer = null;
    this.commandQueue = Promise.resolve();
    this.processQueue = Promise.resolve();
    this.lastEventAt = null;
    this.lastError = null;
    this.lastConnectedAt = null;
    this.disconnectReason = null;
  }

  updateDevice(device) {
    this.device = device;
  }

  matchesEndpoint(ip, port) {
    return (
      String(this.device.ipAddress || "").trim() === ip &&
      (Number(this.device.port) || 4370) === Number(port)
    );
  }

  isListening() {
    return this.listening && !!this.zk && !this.paused && !this.destroyed;
  }

  getStatus() {
    return {
      deviceId: this.device.id,
      ip: this.device.ipAddress,
      port: this.device.port,
      listening: this.listening,
      paused: this.paused,
      lastEventAt: this.lastEventAt,
      lastConnectedAt: this.lastConnectedAt,
      lastError: this.lastError,
      disconnectReason: this.disconnectReason,
      reconnectAttempt: this.reconnectAttempt,
    };
  }

  async pause(reason) {
    this.paused = true;
    this.disconnectReason = reason || "paused";
    this.#clearReconnect();
    // Drain in-flight CMD_TESTVOICE before releasing the TCP session.
    try {
      await this.commandQueue;
    } catch {
      // ignore prior command failures
    }
    await this.#disconnectSocket("paused");
  }

  async resume(reason) {
    if (this.destroyed) return;
    this.paused = false;
    this.disconnectReason = null;
    if (this.hooks.isGloballyPaused()) return;
    await this.#connectAndSubscribe(reason || "resume");
  }

  destroy() {
    this.destroyed = true;
    this.paused = true;
    this.#clearReconnect();
    if (this.healthTimer) {
      clearInterval(this.healthTimer);
      this.healthTimer = null;
    }
    void this.#disconnectSocket("destroyed");
  }

  playVoice(voiceIndex) {
    return this.#enqueueCommand(async () => {
      if (!this.isListening() || !this.zk || typeof this.zk.executeCmd !== "function") {
        return null;
      }
      const payload = Buffer.alloc(5);
      payload.writeInt16LE(voiceIndex, 0);
      payload.writeInt8(0, 2);
      payload.writeUInt16LE(0, 3);
      const reply = await this.zk.executeCmd(COMMANDS.CMD_TESTVOICE, payload);
      const code =
        reply && Buffer.isBuffer(reply) && reply.length >= 2
          ? reply.readUInt16LE(0)
          : null;
      const ok = code === COMMANDS.CMD_ACK_OK;
      return {
        ok,
        code,
        name: ok
          ? "CMD_ACK_OK"
          : code === 65535
            ? "CMD_ACK_ERROR_DATA"
            : code == null
              ? "NO_REPLY"
              : `CODE_${code}`,
        voiceIndex,
        libraryMethod: "ZKLib.executeCmd",
        command: "CMD_TESTVOICE",
        viaRealtime: true,
      };
    });
  }

  #enqueueCommand(task) {
    const run = this.commandQueue.then(task, task);
    this.commandQueue = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  #enqueueProcess(task) {
    const run = this.processQueue.then(task, task);
    this.processQueue = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  async #connectAndSubscribe(reason) {
    if (this.destroyed || this.paused || this.hooks.isGloballyPaused()) return;
    this.#clearReconnect();
    try {
      await this.#disconnectSocket("reconnect");
      const ip = String(this.device.ipAddress || "").trim();
      const port = Number(this.device.port) || 4370;
      const timeout = Number(process.env.ZK_DEVICE_TIMEOUT) || 10000;
      const inport = Number(process.env.ZK_DEVICE_INPORT) || 4000;
      if (!ip) {
        throw new Error("Device has no IP address");
      }

      const zk = new ZKLib(ip, port, timeout, inport);
      await zk.createSocket(
        (err) => {
          this.lastError = err?.message || String(err);
          this.listening = false;
          this.#scheduleReconnect("socket_error");
        },
        () => {
          this.listening = false;
          if (!this.paused && !this.destroyed) {
            this.#scheduleReconnect("socket_closed");
          }
        }
      );
      this.zk = zk;
      // Always attach our EF_ATTLOG listener (do not rely on node-zklib listenerCount===0).
      await registerAttlogRealtimeListener(zk, (raw) => {
        this.#onRealtimePayload(raw);
      });
      this.listening = true;
      this.reconnectAttempt = 0;
      this.lastConnectedAt = new Date().toISOString();
      this.lastError = null;
      this.disconnectReason = null;
      this.#ensureHealthTimer();
      console.info(
        "[attendance-rt]",
        JSON.stringify({
          deviceId: this.device.id,
          ip,
          port,
          listening: true,
          reason,
        })
      );
    } catch (error) {
      this.lastError = error?.message || String(error);
      this.listening = false;
      console.error(
        `[attendance-rt] subscribe failed device=${this.device.id}: ${this.lastError}`
      );
      this.#scheduleReconnect("subscribe_failed");
    }
  }

  #onRealtimePayload(raw) {
    if (this.paused || this.destroyed || this.hooks.isGloballyPaused()) return;
    const record = normalizeRealtimeAttendanceLog(raw, this.device.ipAddress);
    if (!record) return;
    this.lastEventAt = new Date().toISOString();
    void this.#enqueueProcess(async () => {
      try {
        await this.hooks.onEvent(this.device, record);
      } catch (error) {
        console.error(
          `[attendance-rt] process failed device=${this.device.id} user=${record.deviceUserId}: ${error.message}`
        );
      }
    });
  }

  #ensureHealthTimer() {
    if (this.healthTimer) return;
    this.healthTimer = setInterval(() => {
      if (this.destroyed || this.paused) return;
      if (!this.listening || !this.#socketAlive()) {
        this.listening = false;
        this.#scheduleReconnect("health_check");
      }
    }, HEALTH_INTERVAL_MS);
    if (typeof this.healthTimer.unref === "function") this.healthTimer.unref();
  }

  #socketAlive() {
    try {
      const tcp = this.zk?.zklibTcp;
      const socket = tcp?.socket;
      return Boolean(socket && !socket.destroyed);
    } catch {
      return false;
    }
  }

  #scheduleReconnect(reason) {
    if (this.destroyed || this.paused || this.hooks.isGloballyPaused()) return;
    if (this.reconnectTimer) return;
    const attempt = this.reconnectAttempt;
    const delay = Math.min(
      this.config.reconnectMs * 2 ** Math.min(attempt, 5),
      this.config.maxReconnectMs
    );
    this.reconnectAttempt = attempt + 1;
    this.disconnectReason = reason;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.#connectAndSubscribe(reason);
    }, delay);
    if (typeof this.reconnectTimer.unref === "function") this.reconnectTimer.unref();
  }

  #clearReconnect() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  async #disconnectSocket(reason) {
    this.listening = false;
    const zk = this.zk;
    this.zk = null;
    if (!zk) return;
    try {
      const tcp = zk.zklibTcp;
      if (tcp?.socket && typeof tcp._gymAttlogHandler === "function") {
        tcp.socket.removeListener("data", tcp._gymAttlogHandler);
        tcp._gymAttlogHandler = null;
      }
    } catch {
      // ignore listener cleanup
    }
    try {
      if (typeof zk.disconnect === "function") {
        await zk.disconnect();
      }
    } catch {
      // ignore close errors
    }
    this.disconnectReason = reason;
  }
}

function toIsoTime(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString();
  }
  if (typeof value === "string" || typeof value === "number") {
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) return date.toISOString();
  }
  return null;
}
