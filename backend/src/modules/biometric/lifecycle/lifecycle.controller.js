import { prisma } from "../../../lib/prisma.js";
import {
  getLifecycleHistoryForMapping,
  getLifecycleMonitoringSnapshot,
  requeueFailedLifecycleJob,
} from "./lifecycle.monitoring.js";

export async function getMonitoring(_req, res) {
  const data = await getLifecycleMonitoringSnapshot(prisma, {
    env: process.env,
  });
  res.json({ ok: true, data });
}

export async function getHistory(req, res) {
  const memberBiometricId = String(req.params.memberBiometricId || "").trim();
  if (!memberBiometricId) {
    res.status(400).json({ ok: false, error: "memberBiometricId required" });
    return;
  }
  const data = await getLifecycleHistoryForMapping(prisma, memberBiometricId);
  res.json({ ok: true, data });
}

export async function requeueJob(req, res) {
  const id = String(req.params.id || "").trim();
  if (!id) {
    res.status(400).json({ ok: false, error: "job id required" });
    return;
  }
  try {
    const job = await requeueFailedLifecycleJob(prisma, id, { env: process.env });
    res.json({
      ok: true,
      data: {
        id: job.id,
        type: job.type,
        status: job.status,
        attempts: job.attempts,
        nextAttemptAt: job.nextAttemptAt,
      },
    });
  } catch (error) {
    const status = error?.statusCode || 500;
    res.status(status).json({
      ok: false,
      error: error?.code || "REQUEUE_FAILED",
      message: error instanceof Error ? error.message : String(error),
    });
  }
}
