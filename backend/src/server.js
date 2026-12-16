import "./config/load-env.js";
import app from "./app.js";
import { prisma } from "./lib/prisma.js";
import { getRuntimeDbIdentity, REQUIRED_STAGING_DB } from "./config/env-profile.js";
import { ensureAccessSetup } from "./modules/access/ensureAccess.js";
import { ensureDefaultShifts } from "./modules/shift/ensureDefaultShifts.js";
import {
  startAttendanceSync,
  stopAttendanceSync,
} from "./modules/biometric/attendance/attendance.scheduler.js";
import {
  startAttendanceRealtime,
  stopAttendanceRealtime,
} from "./modules/biometric/attendance/attendance.realtime.js";
import {
  startDeviceAuthorizationSync,
  stopDeviceAuthorizationSync,
} from "./modules/biometric/device-authorization/device-authorization.scheduler.js";
import {
  startMembershipExpirySync,
  stopMembershipExpirySync,
} from "./modules/membership/membership-expiry.scheduler.js";
import {
  startBiometricLifecycleScheduler,
  stopBiometricLifecycleScheduler,
} from "./modules/biometric/lifecycle/lifecycle.scheduler.js";

const PORT = Number(process.env.PORT) || 8008;

function databaseLabel() {
  try {
    const url = new URL(process.env.DATABASE_URL);
    const dbName = url.pathname.replace(/^\//, "") || "unknown";
    return `${url.hostname}:${url.port || "3306"}/${dbName}`;
  } catch {
    return "MySQL";
  }
}

async function assertConnectedDatabaseIdentity() {
  const rows = await prisma.$queryRaw`SELECT DATABASE() AS db`;
  const connected = String(rows?.[0]?.db || "");
  const identity = getRuntimeDbIdentity();

  console.log("----------------------------------------");
  console.log(
    JSON.stringify({
      event: "runtime_db_identity",
      profile: identity.profile,
      configuredDatabase: identity.databaseName,
      connectedDatabase: connected,
      port: identity.port,
      lifecycleEnabled: identity.lifecycleEnabled,
      lifecycleApply: identity.lifecycleApply,
      rtAttendance: identity.rtAttendance,
      attendanceSync: identity.attendanceSync,
    })
  );

  if (identity.profile === "staging") {
    if (connected !== REQUIRED_STAGING_DB || identity.databaseName !== REQUIRED_STAGING_DB) {
      throw new Error(
        `Staging startup refused: connected database is "${connected}", expected "${REQUIRED_STAGING_DB}"`
      );
    }
    if (identity.lifecycleApply) {
      throw new Error("Staging startup refused: ZK_BIOMETRIC_LIFECYCLE_APPLY must be false");
    }
  }

  if (connected === "gym" && identity.profile === "staging") {
    throw new Error("Staging startup refused: resolved to production database gym");
  }

  return connected;
}

async function verifyDatabase() {
  await prisma.$connect();
  await prisma.$queryRaw`SELECT 1`;
  await assertConnectedDatabaseIdentity();
}

let httpServer;

async function shutdown(signal) {
  console.log(`\n${signal}: closing server and database pool…`);
  stopAttendanceRealtime();
  stopAttendanceSync();
  stopDeviceAuthorizationSync();
  stopMembershipExpirySync();
  stopBiometricLifecycleScheduler();
  if (httpServer) {
    await new Promise((resolve) => httpServer.close(resolve));
  } 
  await prisma.$disconnect();
  process.exit(0);
}

process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));

async function start() {
  try {
    await verifyDatabase();
    await ensureAccessSetup();
    try {
      await ensureDefaultShifts();
    } catch (error) {
      // Do not block API/RT boot on transient InnoDB lock waits (common under nodemon churn).
      console.warn("----------------------------------------");
      console.warn("Default shifts ensure skipped after lock/error:");
      console.warn(error.message);
    }

    console.log("----------------------------------------");
    console.log(`Database connection successful (${databaseLabel()})`);

    httpServer = app.listen(PORT, "0.0.0.0", () => {
      console.log(`Server running on http://0.0.0.0:${PORT}`);
      // Device/LAN jobs must never prevent the HTTP API from staying up (VPS has no K40).
      try {
        startAttendanceSync();
        startAttendanceRealtime();
        startDeviceAuthorizationSync();
        startMembershipExpirySync();
        startBiometricLifecycleScheduler();
      } catch (error) {
        console.warn("Background biometric schedulers failed to start:", error?.message || error);
      }
    });
  } catch (error) {
    console.error("----------------------------------------");
    console.error("Database connection failed");
    console.error(error.message);
    await prisma.$disconnect().catch(() => {});
    process.exit(1);
  }
}

start();