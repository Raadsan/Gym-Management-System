/**
 * Persist lifecycle audit rows. Never logs plaintext templates.
 */

import { assertStrictDryRunNoWrite, isStrictLifecycleDryRun } from "./lifecycle.strict-dry-run.js";

export async function writeLifecycleAudit(db, input, env = process.env) {
  if (isStrictLifecycleDryRun(env)) {
    assertStrictDryRunNoWrite(env, "biometricLifecycleAudit.create");
  }
  if (!db?.biometricLifecycleAudit?.create) {
    return {
      id: `audit-mock-${Date.now()}`,
      ...input,
      createdAt: new Date(),
    };
  }
  return db.biometricLifecycleAudit.create({
    data: {
      jobId: input.jobId ?? null,
      memberBiometricId: input.memberBiometricId ?? null,
      deviceId: input.deviceId,
      deviceUserId: String(input.deviceUserId),
      backupId: input.backupId ?? null,
      operation: input.operation,
      success: Boolean(input.success),
      applied: Boolean(input.applied),
      dryRun: input.dryRun !== false,
      detail: input.detail ?? null,
      errorMessage: input.errorMessage ?? null,
    },
  });
}
