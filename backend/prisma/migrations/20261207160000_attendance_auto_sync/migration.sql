ALTER TABLE `biometric_devices`
  ADD COLUMN `lastSyncAllowed` INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN `lastSyncDenied` INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN `lastSuccessfulSyncAt` DATETIME(3) NULL;
