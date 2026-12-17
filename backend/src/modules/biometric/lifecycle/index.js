export {
  isBiometricLifecycleApplyEnabled,
  isStagingHardwareForbidden,
  assertStagingHardwareForbidden,
  isBiometricLifecycleEnabled,
  isStrictLifecycleDryRun,
  lifecyclePollIntervalMs,
} from "./lifecycle.gates.js";
export {
  assertStrictDryRunNoHardware,
  assertStrictDryRunNoWrite,
  createWriteBlockingDbProxy,
  simulateStrictLifecycleDryRun,
} from "./lifecycle.strict-dry-run.js";
export {
  applyLifecycleRenewAuthHold,
  BLOCKING_RENEW_RESTORE_STATUSES,
  evaluateBiometricEnableGate,
  isBackupValidForRestoreEnable,
  isDeviceTemplateRemoved,
  isRenewJobBlocking,
  isRestoreRequired,
  loadOpenRenewRestoreHolds,
  OPEN_RENEW_RESTORE_STATUSES,
} from "./lifecycle.auth-hold.js";
export {
  backoffMs,
  expireIdempotencyKey,
  finalizeRestoreAuthorization,
  isRestorableBackup,
  isStaffMapping,
  isVerifiedBackup,
  jobAllowsHardware,
  lifecycleModeFromJob,
  normalizeLifecycleJobMode,
  planExpireDelete,
  planRenewRestore,
  reconcileExpireProbe,
  reconcileRestoreProbe,
  renewIdempotencyKey,
  verifyReadbackAgainstBackup,
} from "./lifecycle.orchestration.js";
export {
  enqueueExpireDeleteJobs,
  enqueueRenewRestoreJobs,
  lifecycleApplyMode,
  storeVerifiedBackup,
  verifyExistingBackup,
} from "./lifecycle.service.js";
export {
  evaluateRenewRestoreMappingEligibility,
  evaluateRenewRestoreMembershipGates,
  isOpenLifecycleJobBlocking,
  membershipActiveValidNow,
  membershipFullyPaidForRenew,
  RENEW_RESTORE_BLOCK,
} from "./lifecycle.renew-restore-eligibility.js";
export {
  evaluateExpireDeleteMappingEligibility,
  evaluateExpireDeleteMembershipGates,
  isOpenExpireJobBlocking,
  EXPIRE_DELETE_BLOCK,
} from "./lifecycle.expire-delete-eligibility.js";
export {
  filterMemberIdsForLifecycleScope,
  getLifecyclePilotMemberCodes,
  isGlobalLifecycleEnabled,
  isLifecycleEnqueueEnabled,
  isLifecyclePilotEnabled,
  isLifecyclePilotOnlyMode,
  isMemberCodeInLifecycleScope,
  normalizeMemberCode,
  PHASE8M_PILOT_MEMBER_CODE,
} from "./lifecycle.pilot.js";
export {
  claimDueLifecycleJobs,
  processDueLifecycleJobs,
  processLifecycleJob,
} from "./lifecycle.jobs.js";
export {
  startBiometricLifecycleScheduler,
  stopBiometricLifecycleScheduler,
} from "./lifecycle.scheduler.js";
export {
  findExpireDeleteCandidateMemberIds,
  findRenewRestoreCandidateMemberIds,
  isLifecycleAutoScanEnabled,
  runAutomaticLifecycleEligibilityScan,
} from "./lifecycle.eligibility-scan.js";
export {
  captureVerifiedBackupForMapping,
  findFingerprintShaConflict,
  isBiometricLifecycleAutoBackupEnabled,
  tryCaptureVerifiedBackupAfterEnrollment,
} from "./lifecycle.auto-backup.js";
export {
  getLifecycleHistoryForMapping,
  getLifecycleMonitoringSnapshot,
  requeueFailedLifecycleJob,
} from "./lifecycle.monitoring.js";
export {
  createComLifecycleDevicePort,
  createLifecycleDevicePort,
  createNoopDevicePort,
} from "./lifecycle.device-port.js";
export {
  createAdmsLifecycleDevicePort,
  createAdmsLifecycleDevicePortIfEnabled,
} from "./lifecycle.adms-device-port.js";
export {
  assertLifecycleHardwareTargetAllowed,
  assertProductionApplyNotOnHold,
  assertVerifiedBackupForHardware,
  allowlistedFingerIndexes,
  DEFAULT_LIFECYCLE_HW_ALLOWLIST,
  findAllowlistEntry,
  getProductionApplyHoldMappingIds,
  parseProductionHwAllowlistEntries,
  resolveLifecycleHwAllowlist,
} from "./lifecycle.hardware-allowlist.js";
export {
  assertLifecycleKeyVersion,
  isDedicatedLifecycleKeyRequired,
  isStagingLifecycleKeyIsolationRequired,
  loadLifecycleEncryptionKey,
  resolveLifecycleKeyVersion,
} from "./lifecycle.crypto.js";
export {
  activateProductionBackup,
  assertRealFingerprintTemplate,
  prepareProductionBackupPayload,
} from "./lifecycle.production-backup.js";
