import { createRequire } from "module";

const require = createRequire(import.meta.url);
const ZKLib = require("node-zklib");
const { COMMANDS } = require("node-zklib/constants");

/**
 * Guards paused before exclusive TCP work and resumed after.
 * Used by the RT attendance listener so sync/enrollment do not open a second session.
 * @type {{ before?: () => Promise<void> | void, after?: () => Promise<void> | void }[]}
 */
const exclusiveGuards = [];

/**
 * Register pause/resume hooks around DeviceConnectionManager.runExclusive.
 * @param {{ before?: () => Promise<void> | void, after?: () => Promise<void> | void }} guard
 * @returns {() => void} unregister
 */
export function registerExclusiveGuard(guard) {
  if (!guard || typeof guard !== "object") {
    return () => {};
  }
  exclusiveGuards.push(guard);
  return () => {
    const index = exclusiveGuards.indexOf(guard);
    if (index >= 0) exclusiveGuards.splice(index, 1);
  };
}

/** @typedef {"ONLINE" | "OFFLINE" | "UNAVAILABLE" | "UNKNOWN"} ConnectionStatus */

/**
 * @typedef {object} ZkDeviceConfig
 * @property {string} ip
 * @property {number} port
 * @property {number} timeout
 * @property {number} inport
 */

/**
 * @typedef {object} DeviceHealthStatus
 * @property {ConnectionStatus} connectionStatus
 * @property {boolean} isOnline
 * @property {string | null} ipAddress
 * @property {number | null} port
 * @property {string | null} lastSeenAt
 * @property {string | null} lastDisconnectedAt
 * @property {string | null} lastDisconnectReason
 * @property {string} checkedAt
 * @property {string | null} [lastError]
 * @property {unknown} [lastInfo]
 * @property {string | null} [connectionType]
 * @property {number} [probeTimeoutMs]
 */

/**
 * Read ZK TCP connection settings from environment variables.
 * @returns {ZkDeviceConfig}
 */
function assertProductionOnlyDeviceAccess() {
  const profile = String(process.env.GYM_ENV_PROFILE || "").toLowerCase();
  const stagingForbidden =
    String(process.env.ZK_STAGING_HARDWARE_FORBIDDEN || "").toLowerCase() ===
      "true" ||
    profile === "staging" ||
    String(process.env.STAGING_SMOKE_ENABLED || "").toLowerCase() === "true";
  if (!stagingForbidden) return;
  const err = new Error(
    "Staging hardware access is forbidden: physical K40 is production-only"
  );
  err.code = "STAGING_HARDWARE_FORBIDDEN";
  err.statusCode = 503;
  throw err;
}

export function getZkDeviceConfig() {
  assertProductionOnlyDeviceAccess();

  const ip = (process.env.ZK_DEVICE_IP || "").trim();
  const port = Number(process.env.ZK_DEVICE_PORT || 4370);
  const timeout = Number(process.env.ZK_DEVICE_TIMEOUT || 10000);
  const inport = Number(process.env.ZK_DEVICE_INPORT || 4000);

  if (!ip) {
    const err = new Error(
      "ZK_DEVICE_IP is not configured. Add it to backend/.env before connecting to the device."
    );
    err.statusCode = 500;
    throw err;
  }

  if (!Number.isFinite(port) || port <= 0) {
    const err = new Error("ZK_DEVICE_PORT must be a positive number");
    err.statusCode = 500;
    throw err;
  }

  if (!Number.isFinite(timeout) || timeout <= 0) {
    const err = new Error("ZK_DEVICE_TIMEOUT must be a positive number");
    err.statusCode = 500;
    throw err;
  }

  if (!Number.isFinite(inport) || inport <= 0) {
    const err = new Error("ZK_DEVICE_INPORT must be a positive number");
    err.statusCode = 500;
    throw err;
  }

  return { ip, port, timeout, inport };
}

/**
 * Timeout for a single active health probe command (ms).
 * Falls back to ZK_DEVICE_TIMEOUT.
 */
export function getZkProbeTimeoutMs() {
  const configTimeout = Number(process.env.ZK_DEVICE_TIMEOUT || 10000);
  const probeTimeout = Number(
    process.env.ZK_DEVICE_PROBE_TIMEOUT || configTimeout
  );
  if (!Number.isFinite(probeTimeout) || probeTimeout <= 0) {
    return configTimeout > 0 ? configTimeout : 10000;
  }
  return probeTimeout;
}

/**
 * Optional background probe interval. `0` disables background monitoring.
 */
export function getZkProbeIntervalMs() {
  const value = Number(process.env.ZK_DEVICE_PROBE_INTERVAL_MS || 0);
  if (!Number.isFinite(value) || value < 0) return 0;
  return value;
}

/**
 * Singleton TCP connection manager for a ZKTeco device (K40 Pro).
 * Serializes work through an exclusive queue and clears state on socket death.
 */
class DeviceConnectionManager {
  constructor() {
    /** @type {InstanceType<typeof ZKLib> | null} */
    this.zk = null;
    /** @type {ZkDeviceConfig | null} */
    this.config = null;
    /** @type {ZkDeviceConfig | null} */
    this.overrideConfig = null;
    this.connected = false;
    /** @type {ConnectionStatus} */
    this.connectionStatus = "UNKNOWN";
    this.connectionType = null;
    this.lastError = null;
    this.lastConnectedAt = null;
    this.lastDisconnectedAt = null;
    this.lastInfo = null;
    this.lastDisconnectReason = null;
    /** Last time the device answered a real ZK command. */
    this.lastSeenAt = null;
    /** Last time an active health probe finished (success or failure). */
    this.lastCheckedAt = null;
    /** @type {Promise<unknown>} */
    this.queue = Promise.resolve();
    /** @type {Promise<DeviceHealthStatus> | null} */
    this.probeInFlight = null;
    /** Monotonic session id so stale socket callbacks cannot clear a newer session. */
    this.sessionId = 0;
    /** True while we are intentionally closing the current socket. */
    this.intentionalClose = false;
    /** @type {ReturnType<typeof setInterval> | null} */
    this.backgroundProbeTimer = null;
    /**
     * Optional RT-session voice player. When set and it returns a result, playTestVoice
     * skips opening a second TCP session (faster post-auth feedback).
     * @type {((config: ZkDeviceConfig, index: number) => Promise<object | null>) | null}
     */
    this.realtimeVoiceHandler = null;
  }

  /**
   * Run exclusive device work so concurrent requests do not fight over one socket.
   * Invokes registered exclusive guards so RT attendance listeners release the TCP
   * session before sync/enrollment/voice-fallback claims the device.
   * @template T
   * @param {() => Promise<T>} task
   * @returns {Promise<T>}
   */
  runExclusive(task) {
    const run = this.queue.then(
      () => this.#runExclusiveGuarded(task),
      () => this.#runExclusiveGuarded(task)
    );
    this.queue = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  /**
   * @template T
   * @param {() => Promise<T>} task
   * @returns {Promise<T>}
   */
  async #runExclusiveGuarded(task) {
    for (const guard of exclusiveGuards) {
      if (typeof guard.before === "function") {
        await guard.before();
      }
    }
    try {
      return await task();
    } finally {
      for (let i = exclusiveGuards.length - 1; i >= 0; i -= 1) {
        const guard = exclusiveGuards[i];
        if (typeof guard.after === "function") {
          await guard.after();
        }
      }
    }
  }

  /**
   * Prefer an RT-session voice handler when a live RegEvent socket owns the device.
   * Falls back to a short exclusive connect when RT is unavailable.
   * @param {ZkDeviceConfig} config
   * @param {number} index
   */
  async playTestVoice(config, index) {
    const voiceIndex = Number(index);
    if (!Number.isInteger(voiceIndex) || voiceIndex < 0) {
      const err = new Error(`Invalid voice index: ${index}`);
      err.statusCode = 400;
      throw err;
    }

    if (typeof this.realtimeVoiceHandler === "function") {
      const viaRt = await this.realtimeVoiceHandler(config, voiceIndex);
      if (viaRt) return viaRt;
    }

    return this.#playTestVoiceExclusive(config, voiceIndex);
  }

  /**
   * Register a handler that plays CMD_TESTVOICE on a live RT socket when possible.
   * @param {((config: ZkDeviceConfig, index: number) => Promise<object | null>) | null} handler
   */
  setRealtimeVoiceHandler(handler) {
    this.realtimeVoiceHandler = typeof handler === "function" ? handler : null;
  }

  /**
   * Snapshot of manager state. `connected` is only true when status is ONLINE
   * and a live socket still exists.
   */
  getStatus() {
    const live = this.#hasLiveSocket();
    if (this.connected && !live) {
      this.#markOffline("Socket no longer alive", null, { unexpected: true });
    }

    return {
      connected: this.connected && live,
      connectionStatus: this.connectionStatus,
      connectionType: this.connectionType,
      config: this.config
        ? {
            ip: this.config.ip,
            port: this.config.port,
            timeout: this.config.timeout,
            inport: this.config.inport,
          }
        : null,
      lastConnectedAt: this.lastConnectedAt,
      lastSeenAt: this.lastSeenAt,
      lastCheckedAt: this.lastCheckedAt,
      lastDisconnectedAt: this.lastDisconnectedAt,
      lastDisconnectReason: this.lastDisconnectReason,
      lastError: this.lastError,
      lastInfo: this.lastInfo,
      sessionId: this.sessionId,
    };
  }

  /**
   * Active health probe using node-zklib `getInfo()` (CMD_GET_FREE_SIZES).
   * Reuses the live session when possible; coalesces overlapping probe calls.
   * Does not implement retry/auto-reconnect loops.
   * @returns {Promise<DeviceHealthStatus>}
   */
  async probeHealth() {
    if (this.probeInFlight) {
      return this.probeInFlight;
    }

    this.probeInFlight = this.runExclusive(() => this.#probeHealthInternal()).finally(
      () => {
        this.probeInFlight = null;
      }
    );

    return this.probeInFlight;
  }

  /**
   * @returns {Promise<DeviceHealthStatus>}
   */
  async #probeHealthInternal() {
    const checkedAt = new Date().toISOString();
    const probeTimeoutMs = getZkProbeTimeoutMs();
    let config;
    try {
      config = getZkDeviceConfig();
    } catch (error) {
      this.lastCheckedAt = checkedAt;
      this.connectionStatus = "UNAVAILABLE";
      this.connected = false;
      this.lastError = formatZkError(error);
      return this.#buildHealthPayload(checkedAt, {
        probeTimeoutMs,
        config: null,
      });
    }

    try {
      // Open a session only if needed so the probe can send a real command.
      // This is a one-shot probe path, not background auto-reconnect.
      if (!this.connected || !this.#hasLiveSocket()) {
        await withTimeout(
          this.#connectInternal(false),
          probeTimeoutMs,
          "Health probe timed out while opening device session"
        );
      }

      if (!this.zk || !this.#hasLiveSocket()) {
        throw Object.assign(new Error("No live ZK session available for probe"), {
          code: "PROBE_NO_SESSION",
        });
      }

      const info = await withTimeout(
        this.zk.getInfo(),
        probeTimeoutMs,
        "Health probe timed out waiting for device response"
      );

      const seenAt = new Date().toISOString();
      this.lastInfo = info;
      this.lastSeenAt = seenAt;
      this.lastCheckedAt = seenAt;
      this.lastError = null;
      this.connected = true;
      this.connectionStatus = "ONLINE";
      this.config = config;

      return this.#buildHealthPayload(seenAt, { probeTimeoutMs, config });
    } catch (error) {
      const timedOut = isTimeoutError(error);
      const reason = timedOut
        ? "Health probe timeout"
        : "Health probe failed";

      // Invalidate any in-flight connect/getInfo that lost the race with the probe timeout.
      this.sessionId += 1;

      try {
        await this.#disconnectInternal(reason, error);
      } catch {
        // never let cleanup throw out of the probe
      }

      this.connectionStatus = timedOut ? "UNAVAILABLE" : "OFFLINE";
      this.connected = false;
      this.lastCheckedAt = checkedAt;
      this.lastError = formatZkError(error);

      return this.#buildHealthPayload(checkedAt, { probeTimeoutMs, config });
    }
  }

  /**
   * @param {string} checkedAt
   * @param {{ probeTimeoutMs: number, config: ZkDeviceConfig | null }} options
   * @returns {DeviceHealthStatus}
   */
  #buildHealthPayload(checkedAt, options) {
    const config = options.config || this.config;
    const isOnline =
      this.connectionStatus === "ONLINE" &&
      this.connected &&
      this.#hasLiveSocket();

    return {
      connectionStatus: this.connectionStatus,
      isOnline,
      ipAddress: config?.ip ?? null,
      port: config?.port ?? null,
      lastSeenAt: this.lastSeenAt,
      lastDisconnectedAt: this.lastDisconnectedAt,
      lastDisconnectReason: this.lastDisconnectReason,
      checkedAt,
      lastError: this.lastError,
      lastInfo: this.lastInfo,
      connectionType: this.connectionType,
      probeTimeoutMs: options.probeTimeoutMs,
    };
  }

  /**
   * Start optional background probing when ZK_DEVICE_PROBE_INTERVAL_MS > 0.
   */
  startBackgroundHealthProbe() {
    const intervalMs = getZkProbeIntervalMs();
    if (intervalMs <= 0) return false;
    if (this.backgroundProbeTimer) return true;

    this.backgroundProbeTimer = setInterval(() => {
      void this.probeHealth().catch(() => {
        // Probe failures are recorded in manager state; never crash the process.
      });
    }, intervalMs);

    if (typeof this.backgroundProbeTimer.unref === "function") {
      // Allow clean process exit in scripts; the HTTP server keeps the process alive.
      this.backgroundProbeTimer.unref();
    }

    return true;
  }

  stopBackgroundHealthProbe() {
    if (!this.backgroundProbeTimer) return;
    clearInterval(this.backgroundProbeTimer);
    this.backgroundProbeTimer = null;
  }

  /**
   * Open a ZK protocol session (TCP preferred; UDP fallback is inside node-zklib).
   * @param {boolean} [forceReconnect=false]
   */
  async connect(forceReconnect = false) {
    return this.runExclusive(() => this.#connectInternal(forceReconnect));
  }

  async #connectInternal(forceReconnect) {
    const config = this.overrideConfig ?? getZkDeviceConfig();

    if (!forceReconnect && this.connected && this.#hasLiveSocket()) {
      const sameTarget =
        this.config &&
        this.config.ip === config.ip &&
        this.config.port === config.port;

      if (sameTarget) {
        return {
          connected: true,
          reused: true,
          connectionStatus: this.connectionStatus,
          connectionType: this.connectionType,
          config: this.getStatus().config,
        };
      }
    }

    await this.#disconnectInternal("reconnect");

    const sessionId = this.sessionId + 1;
    this.sessionId = sessionId;
    this.intentionalClose = false;

    const zk = new ZKLib(config.ip, config.port, config.timeout, config.inport);

    try {
      // node-zklib API: createSocket(cbErr, cbClose) — TCP uses once('error'/'close').
      await zk.createSocket(
        (error) => this.#onSocketError(sessionId, error),
        (transport) => this.#onSocketClose(sessionId, transport)
      );
    } catch (error) {
      await this.#destroyZkInstance(zk);
      this.#markOffline("Connection failed", error, { unexpected: true });
      this.zk = null;

      const err = new Error(
        `Failed to open ZK protocol session on ${config.ip}:${config.port}. ${formatZkError(error)}`
      );
      err.statusCode = 503;
      err.details = {
        ip: config.ip,
        port: config.port,
        connectionStatus: "OFFLINE",
        hint: "TCP may be open while the ZK handshake still fails (wrong protocol mode, busy device, or incompatible firmware).",
      };
      throw err;
    }

    // Reinforce lifecycle after handshake. Package listeners are once(); keep
    // process-safe handlers on the live TCP socket when present.
    this.#bindRawSocketGuards(zk, sessionId);

    if (!this.#socketLooksLive(zk)) {
      await this.#destroyZkInstance(zk);
      this.#markOffline("Socket missing after handshake", null, {
        unexpected: true,
      });
      const err = new Error(
        "ZK handshake reported success but no live socket remained"
      );
      err.statusCode = 503;
      throw err;
    }

    // A timed-out probe may have invalidated this session while handshake ran.
    if (sessionId !== this.sessionId) {
      await this.#destroyZkInstance(zk);
      const err = new Error("ZK connect aborted because the session was superseded");
      err.code = "CONNECT_ABORTED";
      throw err;
    }

    this.zk = zk;
    this.config = config;
    this.connected = true;
    this.connectionStatus = "ONLINE";
    this.connectionType = zk.connectionType || "tcp";
    this.lastConnectedAt = new Date().toISOString();
    this.lastError = null;
    this.lastDisconnectReason = null;

    return {
      connected: true,
      reused: false,
      connectionStatus: this.connectionStatus,
      connectionType: this.connectionType,
      config: this.getStatus().config,
    };
  }

  /**
   * Connect (if needed) and fetch device info via ZK commands.
   */
  async getInfo() {
    return this.runExclusive(async () => {
      if (!this.connected || !this.#hasLiveSocket()) {
        await this.#connectInternal(false);
      }

      try {
        const info = await this.zk.getInfo();
        const seenAt = new Date().toISOString();
        this.lastInfo = info;
        this.lastSeenAt = seenAt;
        this.lastError = null;
        this.connectionStatus = "ONLINE";
        this.connected = true;
        return {
          connected: true,
          connectionStatus: this.connectionStatus,
          connectionType: this.connectionType,
          config: this.getStatus().config,
          info,
        };
      } catch (error) {
        await this.#disconnectInternal("getInfo failed", error);
        const err = new Error(
          `Connected TCP/session failed while reading device info. ${formatZkError(error)}`
        );
        err.statusCode = 503;
        err.details = {
          connectionStatus: "OFFLINE",
          hint: "Port 4370 can accept TCP without a valid ZK reply. Check device communication settings and that ADMS cloud mode is not blocking local ZK commands.",
        };
        throw err;
      }
    });
  }

  /**
   * Read attendance logs with node-zklib `getAttendances()`.
   * The library always downloads the full log; limit/offset are applied afterward.
   * Never clears device logs.
   * @param {{ limit?: number, offset?: number }} [options]
   */
  async getAttendanceLogs(options = {}) {
    return this.runExclusive(async () => {
      const { limit, offset } = normalizeLogPage(options);
      const timeoutMs = getZkLogTimeoutMs();

      if (!this.connected || !this.#hasLiveSocket()) {
        await withTimeout(
          this.#connectInternal(false),
          timeoutMs,
          "Timed out while opening device session for attendance logs"
        );
      }

      if (!this.zk || typeof this.zk.getAttendances !== "function") {
        const err = new Error("Installed node-zklib does not expose getAttendances()");
        err.statusCode = 500;
        throw err;
      }

      let result;
      try {
        result = await withTimeout(
          this.zk.getAttendances(),
          timeoutMs,
          "Timed out while reading attendance logs from the device"
        );
      } catch (error) {
        await this.#disconnectInternal("getAttendances failed", error);
        const err = new Error(
          `Failed to read attendance logs. ${formatZkError(error)}`
        );
        err.statusCode = 503;
        err.details = { connectionStatus: "OFFLINE" };
        throw err;
      }

      const seenAt = new Date().toISOString();
      this.lastSeenAt = seenAt;
      this.lastError = null;
      this.connectionStatus = "ONLINE";
      this.connected = true;

      const rawRecords = Array.isArray(result?.data) ? result.data : [];
      const { records, skipped } = normalizeAttendanceRecords(rawRecords);
      const page = records.slice(offset, offset + limit);

      return {
        connectionStatus: this.connectionStatus,
        connectionType: this.connectionType,
        retrievedAt: seenAt,
        total: records.length,
        skipped,
        offset,
        limit,
        count: page.length,
        deviceWarning: result?.err ? formatZkError(result.err) : null,
        libraryMethod: "ZKLib.getAttendances",
        fields: ["index", "userSn", "deviceUserId", "recordTime", "ip"],
        records: page,
      };
    });
  }

  /**
   * Test connection by completing a ZK handshake and reading device info.
   */
  async testConnection() {
    return this.runExclusive(async () => {
      await this.#connectInternal(true);

      try {
        const info = await this.zk.getInfo();
        const seenAt = new Date().toISOString();
        this.lastInfo = info;
        this.lastSeenAt = seenAt;
        this.lastError = null;
        this.connectionStatus = "ONLINE";
        this.connected = true;

        return {
          ok: true,
          message: "K40 Pro ZK protocol connection succeeded",
          connectionStatus: this.connectionStatus,
          connectionType: this.connectionType,
          config: this.getStatus().config,
          info,
          connectedAt: this.lastConnectedAt,
        };
      } catch (error) {
        await this.#disconnectInternal("testConnection failed", error);
        const err = new Error(
          `ZK handshake or getInfo failed. ${formatZkError(error)}`
        );
        err.statusCode = 503;
        err.details = {
          connectionStatus: "OFFLINE",
          hint: "Do not treat a successful TCP connect as a successful ZKTeco session.",
        };
        throw err;
      }
    });
  }

  /**
   * Run one exclusive device operation against a stored device, not the env default.
   * @param {ZkDeviceConfig} config
   * @param {() => Promise<unknown>} task
   */
  async runForDevice(config, task) {
    return this.runExclusive(async () => {
      const previous = this.overrideConfig;
      this.overrideConfig = config;
      const switched =
        this.config &&
        (this.config.ip !== config.ip || Number(this.config.port) !== Number(config.port));
      if (switched) {
        await this.#disconnectInternal("switched biometric device");
      }
      try {
        return await task();
      } finally {
        this.overrideConfig = previous;
      }
    });
  }

  /**
   * Close the live session when it targets this IP and port.
   * @param {string} ip
   * @param {number} port
   */
  /**
   * Connect to a stored device, read getInfo(), then disconnect.
   * @param {ZkDeviceConfig} config
   */
  async testStoredDevice(config) {
    return this.runForDevice(config, async () => {
      await this.#connectInternal(true);
      const info = await this.zk.getInfo();
      const seenAt = new Date().toISOString();
      this.lastSeenAt = seenAt;
      this.lastInfo = info;
      this.lastError = null;
      const connectionType = this.connectionType;
      await this.#disconnectInternal("connection test finished");
      return {
        connectionStatus: "ONLINE",
        isOnline: true,
        connectionType,
        info,
        lastSeenAt: seenAt,
        lastError: null,
        checkedAt: seenAt,
      };
    });
  }

  /**
   * Active probe for one stored device. Does not persist by itself.
   * @param {ZkDeviceConfig} config
   */
  async probeStoredDevice(config) {
    return this.runForDevice(config, async () => {
      const checkedAt = new Date().toISOString();
      try {
        if (!this.connected || !this.#hasLiveSocket() || this.config?.ip !== config.ip) {
          await withTimeout(
            this.#connectInternal(false),
            getZkProbeTimeoutMs(),
            "Health probe timed out while opening device session"
          );
        }
        const info = await withTimeout(
          this.zk.getInfo(),
          getZkProbeTimeoutMs(),
          "Health probe timed out waiting for device response"
        );
        const seenAt = new Date().toISOString();
        this.lastSeenAt = seenAt;
        this.lastInfo = info;
        this.lastError = null;
        this.connectionStatus = "ONLINE";
        this.connected = true;
        return {
          connectionStatus: "ONLINE",
          isOnline: true,
          connectionType: this.connectionType,
          info,
          lastSeenAt: seenAt,
          lastError: null,
          checkedAt: seenAt,
        };
      } catch (error) {
        const timedOut = isTimeoutError(error);
        await this.#disconnectInternal(
          timedOut ? "Health probe timeout" : "Health probe failed",
          error
        );
        return {
          connectionStatus: timedOut ? "UNAVAILABLE" : "OFFLINE",
          isOnline: false,
          connectionType: null,
          info: null,
          lastSeenAt: this.lastSeenAt,
          lastError: formatZkError(error),
          checkedAt,
        };
      }
    });
  }

  /**
   * Download the full attendance log for one stored device.
   * Exclusive lock covers only this read (RT pauses briefly, then resumes).
   * Callers must process/authorize records OUTSIDE the lock and filter via
   * attendance.poll-cursor watermark so historical rows are not re-handled slowly.
   * Never clears device logs. When device logCounts matches storedCount, skip download.
   * @param {ZkDeviceConfig} config
   * @param {{ storedCount?: number }} [options]
   */
  async fetchStoredAttendanceLogs(config, options = {}) {
    return this.runForDevice(config, async () => {
      await this.#connectInternal(true);
      if (!this.zk || typeof this.zk.getAttendances !== "function") {
        const err = new Error("Installed node-zklib does not expose getAttendances()");
        err.statusCode = 500;
        throw err;
      }
      const timeoutMs = getZkLogTimeoutMs();
      let deviceLogCount = null;
      try {
        const info = await withTimeout(
          this.zk.getInfo(),
          timeoutMs,
          "Timed out while reading device log count"
        );
        deviceLogCount = Number.isFinite(Number(info?.logCounts))
          ? Number(info.logCounts)
          : null;
      } catch {
        deviceLogCount = null;
      }
      const storedCount = Number(options.storedCount);
      if (
        deviceLogCount !== null &&
        Number.isInteger(storedCount) &&
        storedCount >= 0 &&
        deviceLogCount === storedCount
      ) {
        const seenAt = new Date().toISOString();
        this.lastSeenAt = seenAt;
        this.connectionStatus = "ONLINE";
        await this.#disconnectInternal("attendance log count unchanged");
        return {
          retrievedAt: seenAt,
          total: deviceLogCount,
          deviceLogCount,
          skipped: 0,
          records: [],
          unchanged: true,
          libraryMethod: "ZKLib.getInfo",
        };
      }
      let result;
      try {
        result = await withTimeout(
          this.zk.getAttendances(),
          timeoutMs,
          "Timed out while reading attendance logs from the device"
        );
      } catch (error) {
        await this.#disconnectInternal("getAttendances failed", error);
        const err = new Error(`Failed to read attendance logs. ${formatZkError(error)}`);
        err.statusCode = 503;
        throw err;
      }
      const seenAt = new Date().toISOString();
      this.lastSeenAt = seenAt;
      this.connectionStatus = "ONLINE";
      await this.#disconnectInternal("attendance sync finished");
      const rawRecords = Array.isArray(result?.data) ? result.data : [];
      const { records, skipped } = normalizeAttendanceRecords(rawRecords);
      return {
        retrievedAt: seenAt,
        total: records.length,
        deviceLogCount,
        skipped,
        records,
        unchanged: false,
        libraryMethod: "ZKLib.getAttendances",
      };
    });
  }

  /**
   * Read users stored on one device via node-zklib getUsers().
   * TCP records are decoded by decodeUserData72: uid, role, name, userId, cardno.
   * @param {ZkDeviceConfig} config
   */
  async listStoredDeviceUsers(config) {
    return this.runForDevice(config, async () => {
      await this.#connectInternal(true);
      if (typeof this.zk.getUsers !== "function") {
        const err = new Error("Installed node-zklib does not expose getUsers()");
        err.statusCode = 500;
        throw err;
      }
      const timeoutMs = getZkLogTimeoutMs();
      let result;
      try {
        result = await withTimeout(
          this.zk.getUsers(),
          timeoutMs,
          "Timed out while reading users from the device"
        );
      } catch (error) {
        await this.#disconnectInternal("getUsers failed", error);
        const err = new Error(`Failed to read device users. ${formatZkError(error)}`);
        err.statusCode = 503;
        throw err;
      }
      const seenAt = new Date().toISOString();
      this.lastSeenAt = seenAt;
      this.connectionStatus = "ONLINE";
      await this.#disconnectInternal("device user list finished");
      const users = Array.isArray(result?.data) ? result.data : [];
      return {
        users: users
          .map((user) => ({
            uid: user?.uid ?? null,
            userId: String(user?.userId ?? "").trim(),
            name: String(user?.name ?? "").trim(),
            role: user?.role ?? null,
          }))
          .filter((user) => user.userId),
        retrievedAt: seenAt,
        libraryMethod: "ZKLib.getUsers",
      };
    });
  }

  async releaseIfMatches(ip, port) {
    return this.runExclusive(async () => {
      if (
        this.config &&
        this.config.ip === ip &&
        Number(this.config.port) === Number(port)
      ) {
        await this.#disconnectInternal("device configuration changed");
      }
      return { released: true };
    });
  }

  async disconnect() {
    return this.runExclusive(async () => {
      await this.#disconnectInternal("client disconnect");
      return {
        connected: false,
        connectionStatus: this.connectionStatus,
        message: "Device disconnected",
      };
    });
  }

  /**
   * Disconnect the node-zklib socket and hold the exclusive queue while an
   * external 32-bit SDK process uses the same device. Attendance sync and
   * health checks wait until this task finishes.
   * @template T
   * @param {() => Promise<T>} task
   * @returns {Promise<T>}
   */
  runWhileSdkOwnsDevice(task) {
    return this.runExclusive(async () => {
      await this.#disconnectInternal("standalone SDK enrollment");
      return task();
    });
  }

  /**
   * Play a built-in device voice by index via CMD_TESTVOICE (1017) on a short exclusive session.
   * Prefer playTestVoice() so RT-session playback can win when available.
   * Never call from inside another runExclusive task.
   *
   * @param {ZkDeviceConfig} config
   * @param {number} voiceIndex
   * @returns {Promise<{ ok: boolean, code: number | null, name: string, voiceIndex: number }>}
   */
  async #playTestVoiceExclusive(config, voiceIndex) {
    return this.runForDevice(config, async () => {
      await this.#connectInternal(true);
      if (!this.zk || typeof this.zk.executeCmd !== "function") {
        const err = new Error("Installed node-zklib does not expose executeCmd()");
        err.statusCode = 500;
        throw err;
      }

      // pyzk zkvoice.py: pack('<hbH', index, 0, 0) — verified on this K40 Pro bench PoC
      const payload = Buffer.alloc(5);
      payload.writeInt16LE(voiceIndex, 0);
      payload.writeInt8(0, 2);
      payload.writeUInt16LE(0, 3);

      let reply;
      try {
        reply = await this.zk.executeCmd(COMMANDS.CMD_TESTVOICE, payload);
      } catch (error) {
        await this.#disconnectInternal("playTestVoice failed", error);
        throw error;
      }

      await this.#disconnectInternal("playTestVoice finished");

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
        viaRealtime: false,
      };
    });
  }

  /**
   * @param {number} sessionId
   * @param {unknown} error
   */
  #onSocketError(sessionId, error) {
    if (sessionId !== this.sessionId) return;
    if (this.intentionalClose) return;

    this.#markOffline("Socket error", error, { unexpected: true });
    this.zk = null;
  }

  /**
   * @param {number} sessionId
   * @param {string} [transport]
   */
  #onSocketClose(sessionId, transport = "tcp") {
    if (sessionId !== this.sessionId) return;

    const reason = this.intentionalClose
      ? "Intentional disconnect"
      : `Socket closed unexpectedly (${transport})`;

    this.#markOffline(reason, null, { unexpected: !this.intentionalClose });
    this.zk = null;
  }

  /**
   * @param {string} reason
   * @param {unknown} [error]
   * @param {{ unexpected?: boolean }} [options]
   */
  #markOffline(reason, error = null, options = {}) {
    this.connected = false;
    this.connectionStatus = "OFFLINE";
    this.connectionType = null;
    this.lastDisconnectedAt = new Date().toISOString();
    this.lastDisconnectReason = reason;

    if (error) {
      this.lastError = formatZkError(error);
    } else if (options.unexpected) {
      this.lastError = reason;
    }
  }

  #hasLiveSocket() {
    return this.#socketLooksLive(this.zk);
  }

  /**
   * @param {InstanceType<typeof ZKLib> | null} zk
   */
  #socketLooksLive(zk) {
    if (!zk) return false;

    if (zk.connectionType === "udp") {
      return Boolean(zk.zklibUdp?.socket);
    }

    const socket = zk.zklibTcp?.socket;
    return Boolean(socket && !socket.destroyed);
  }

  /**
   * Attach durable error/close guards on the raw TCP socket after handshake.
   * node-zklib registers once() listeners during createSocket; these backups
   * keep manager state correct if the package listeners already fired.
   * @param {InstanceType<typeof ZKLib>} zk
   * @param {number} sessionId
   */
  #bindRawSocketGuards(zk, sessionId) {
    const socket = zk.zklibTcp?.socket;
    if (!socket || typeof socket.on !== "function") return;

    const onError = (error) => this.#onSocketError(sessionId, error);
    const onClose = () => this.#onSocketClose(sessionId, "tcp");

    socket.on("error", onError);
    socket.on("close", onClose);
  }

  /**
   * @param {string} reason
   * @param {unknown} [error]
   */
  async #disconnectInternal(reason = "disconnect", error = null) {
    const zk = this.zk;
    if (!zk) {
      if (this.connectionStatus === "ONLINE" || this.connected) {
        this.#markOffline(reason, error, { unexpected: Boolean(error) });
      } else if (this.connectionStatus === "UNKNOWN") {
        this.connectionStatus = "OFFLINE";
      }
      this.connected = false;
      this.connectionType = null;
      return;
    }

    this.intentionalClose = true;
    try {
      await this.#destroyZkInstance(zk);
    } finally {
      this.zk = null;
      this.#markOffline(reason, error, { unexpected: Boolean(error) });
      this.intentionalClose = false;
    }
  }

  /**
   * Best-effort ZK + raw socket cleanup. Never throws to callers.
   * @param {InstanceType<typeof ZKLib>} zk
   */
  async #destroyZkInstance(zk) {
    try {
      await Promise.race([
        zk.disconnect(),
        new Promise((resolve) => setTimeout(resolve, 3000)),
      ]);
    } catch {
      // ignore protocol exit failures
    }

    try {
      const tcpSocket = zk.zklibTcp?.socket;
      if (tcpSocket) {
        tcpSocket.removeAllListeners();
        tcpSocket.destroy();
        zk.zklibTcp.socket = null;
      }
    } catch {
      // ignore
    }

    try {
      const udpSocket = zk.zklibUdp?.socket;
      if (udpSocket) {
        udpSocket.removeAllListeners();
        udpSocket.close();
        zk.zklibUdp.socket = null;
      }
    } catch {
      // ignore
    }

    try {
      zk.connectionType = null;
    } catch {
      // ignore
    }
  }
}

function formatZkError(error) {
  if (!error) return "Unknown device error";
  if (typeof error === "string") return error;
  if (error.err) {
    const inner = error.err;
    return [error.message, inner.message || String(inner), error.ip]
      .filter(Boolean)
      .join(" | ");
  }
  return error.message || String(error);
}

function isTimeoutError(error) {
  return Boolean(
    error &&
      (error.code === "PROBE_TIMEOUT" ||
        (typeof error.message === "string" &&
          error.message.toLowerCase().includes("timed out")))
  );
}

/**
 * @template T
 * @param {Promise<T>} promise
 * @param {number} ms
 * @param {string} message
 * @returns {Promise<T>}
 */
function getZkLogTimeoutMs() {
  const fallback = Number(process.env.ZK_DEVICE_TIMEOUT || 10000);
  const value = Number(process.env.ZK_DEVICE_LOG_TIMEOUT || fallback);
  if (!Number.isFinite(value) || value <= 0) {
    return fallback > 0 ? fallback : 10000;
  }
  return value;
}

/**
 * @param {{ limit?: number, offset?: number }} options
 */
function normalizeLogPage(options) {
  const offsetRaw = Number(options.offset ?? 0);
  const offset = Number.isFinite(offsetRaw) && offsetRaw > 0 ? Math.floor(offsetRaw) : 0;

  const limitRaw = options.limit == null ? 100 : Number(options.limit);
  const limit = Number.isFinite(limitRaw) && limitRaw > 0
    ? Math.min(Math.floor(limitRaw), 5000)
    : 100;

  return { limit, offset };
}

/**
 * Keep only fields that node-zklib TCP decodeRecordData40 actually returns.
 * @param {unknown[]} rawRecords
 */
function normalizeAttendanceRecords(rawRecords) {
  const records = [];
  let skipped = 0;

  rawRecords.forEach((raw, sourceIndex) => {
    if (!raw || typeof raw !== "object") {
      skipped += 1;
      return;
    }

    const deviceUserId = String(raw.deviceUserId ?? "").trim();
    const recordTime = toIsoTime(raw.recordTime);
    if (!deviceUserId || !recordTime) {
      skipped += 1;
      return;
    }

    records.push({
      index: sourceIndex,
      userSn: Number.isFinite(Number(raw.userSn)) ? Number(raw.userSn) : null,
      deviceUserId,
      recordTime,
      ip: raw.ip ? String(raw.ip) : null,
    });
  });

  return { records, skipped };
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

function withTimeout(promise, ms, message) {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(message);
      err.code = "PROBE_TIMEOUT";
      reject(err);
    }, ms);
  });

  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

export const deviceConnection = new DeviceConnectionManager();
