-- Biometric lifecycle: encrypted template backups, durable jobs, audits.
-- APPLY/hardware ops are gated in application code (default OFF).

ALTER TABLE `member_biometrics`
  ADD COLUMN `activeBackupId` VARCHAR(191) NULL,
  ADD COLUMN `deviceTemplateState` ENUM('ON_DEVICE', 'REMOVED', 'UNKNOWN') NOT NULL DEFAULT 'UNKNOWN';

CREATE UNIQUE INDEX `member_biometrics_activeBackupId_key` ON `member_biometrics`(`activeBackupId`);
CREATE INDEX `member_biometrics_deviceTemplateState_idx` ON `member_biometrics`(`deviceTemplateState`);

CREATE TABLE `member_biometric_template_backups` (
  `id` VARCHAR(191) NOT NULL,
  `memberBiometricId` VARCHAR(191) NOT NULL,
  `deviceId` VARCHAR(191) NOT NULL,
  `deviceUserId` VARCHAR(100) NOT NULL,
  `deviceSerialNumber` VARCHAR(100) NOT NULL,
  `fingerIndexes` JSON NOT NULL,
  `encryptedFingers` JSON NOT NULL,
  `envelopeChecksum` VARCHAR(64) NOT NULL,
  `keyVersion` VARCHAR(32) NOT NULL DEFAULT 'v1',
  `templateFormat` VARCHAR(64) NOT NULL DEFAULT 'GetUserTmpExStr',
  `status` ENUM('STORED', 'VERIFIED', 'DELETED_ON_DEVICE', 'RESTORED', 'INVALID') NOT NULL DEFAULT 'STORED',
  `verifiedAt` DATETIME(3) NULL,
  `deletedAt` DATETIME(3) NULL,
  `restoredAt` DATETIME(3) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE INDEX `member_biometric_template_backups_memberBiometricId_status_idx`
  ON `member_biometric_template_backups`(`memberBiometricId`, `status`);
CREATE INDEX `member_biometric_template_backups_deviceId_deviceUserId_idx`
  ON `member_biometric_template_backups`(`deviceId`, `deviceUserId`);

CREATE TABLE `biometric_lifecycle_jobs` (
  `id` VARCHAR(191) NOT NULL,
  `type` ENUM('EXPIRE_DELETE', 'RENEW_RESTORE') NOT NULL,
  `status` ENUM('PENDING', 'RUNNING', 'SUCCEEDED', 'FAILED', 'SKIPPED_NO_BACKUP', 'PENDING_DEVICE_OFFLINE', 'SKIPPED_NOT_ELIGIBLE') NOT NULL DEFAULT 'PENDING',
  `memberId` VARCHAR(191) NOT NULL,
  `memberBiometricId` VARCHAR(191) NOT NULL,
  `backupId` VARCHAR(191) NULL,
  `deviceId` VARCHAR(191) NOT NULL,
  `idempotencyKey` VARCHAR(191) NOT NULL,
  `attempts` INTEGER NOT NULL DEFAULT 0,
  `maxAttempts` INTEGER NOT NULL DEFAULT 8,
  `lastError` TEXT NULL,
  `resultJson` JSON NULL,
  `nextAttemptAt` DATETIME(3) NULL,
  `lockedAt` DATETIME(3) NULL,
  `completedAt` DATETIME(3) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE UNIQUE INDEX `biometric_lifecycle_jobs_idempotencyKey_key` ON `biometric_lifecycle_jobs`(`idempotencyKey`);
CREATE INDEX `biometric_lifecycle_jobs_status_nextAttemptAt_idx` ON `biometric_lifecycle_jobs`(`status`, `nextAttemptAt`);
CREATE INDEX `biometric_lifecycle_jobs_type_status_idx` ON `biometric_lifecycle_jobs`(`type`, `status`);
CREATE INDEX `biometric_lifecycle_jobs_memberId_createdAt_idx` ON `biometric_lifecycle_jobs`(`memberId`, `createdAt`);

CREATE TABLE `biometric_lifecycle_audits` (
  `id` VARCHAR(191) NOT NULL,
  `jobId` VARCHAR(191) NULL,
  `memberBiometricId` VARCHAR(191) NULL,
  `deviceId` VARCHAR(191) NOT NULL,
  `deviceUserId` VARCHAR(100) NOT NULL,
  `backupId` VARCHAR(191) NULL,
  `operation` ENUM('BACKUP_VERIFY', 'DEVICE_DELETE', 'DEVICE_RESTORE', 'AUTH_DISABLE', 'AUTH_ENABLE', 'SKIP', 'PROBE') NOT NULL,
  `success` BOOLEAN NOT NULL DEFAULT false,
  `applied` BOOLEAN NOT NULL DEFAULT false,
  `dryRun` BOOLEAN NOT NULL DEFAULT true,
  `detail` TEXT NULL,
  `errorMessage` TEXT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE INDEX `biometric_lifecycle_audits_deviceId_createdAt_idx` ON `biometric_lifecycle_audits`(`deviceId`, `createdAt`);
CREATE INDEX `biometric_lifecycle_audits_deviceUserId_createdAt_idx` ON `biometric_lifecycle_audits`(`deviceUserId`, `createdAt`);
CREATE INDEX `biometric_lifecycle_audits_jobId_idx` ON `biometric_lifecycle_audits`(`jobId`);
CREATE INDEX `biometric_lifecycle_audits_success_createdAt_idx` ON `biometric_lifecycle_audits`(`success`, `createdAt`);

-- Foreign keys
ALTER TABLE `member_biometric_template_backups`
  ADD CONSTRAINT `member_biometric_template_backups_memberBiometricId_fkey`
    FOREIGN KEY (`memberBiometricId`) REFERENCES `member_biometrics`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT `member_biometric_template_backups_deviceId_fkey`
    FOREIGN KEY (`deviceId`) REFERENCES `biometric_devices`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `member_biometrics`
  ADD CONSTRAINT `member_biometrics_activeBackupId_fkey`
    FOREIGN KEY (`activeBackupId`) REFERENCES `member_biometric_template_backups`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE `biometric_lifecycle_jobs`
  ADD CONSTRAINT `biometric_lifecycle_jobs_memberId_fkey`
    FOREIGN KEY (`memberId`) REFERENCES `members`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT `biometric_lifecycle_jobs_memberBiometricId_fkey`
    FOREIGN KEY (`memberBiometricId`) REFERENCES `member_biometrics`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT `biometric_lifecycle_jobs_backupId_fkey`
    FOREIGN KEY (`backupId`) REFERENCES `member_biometric_template_backups`(`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT `biometric_lifecycle_jobs_deviceId_fkey`
    FOREIGN KEY (`deviceId`) REFERENCES `biometric_devices`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `biometric_lifecycle_audits`
  ADD CONSTRAINT `biometric_lifecycle_audits_jobId_fkey`
    FOREIGN KEY (`jobId`) REFERENCES `biometric_lifecycle_jobs`(`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT `biometric_lifecycle_audits_memberBiometricId_fkey`
    FOREIGN KEY (`memberBiometricId`) REFERENCES `member_biometrics`(`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT `biometric_lifecycle_audits_deviceId_fkey`
    FOREIGN KEY (`deviceId`) REFERENCES `biometric_devices`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
