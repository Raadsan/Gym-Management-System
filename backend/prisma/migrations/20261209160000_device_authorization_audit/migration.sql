-- Device authorization-by-presence audit (enable/disable sync).
-- Does not modify fingerprints, attendance logs, or punch authorization tables.

CREATE TABLE IF NOT EXISTS `device_authorization_audits` (
  `id` VARCHAR(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `deviceId` VARCHAR(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `deviceUserId` VARCHAR(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `personType` ENUM('MEMBER', 'STAFF', 'UNKNOWN') NOT NULL,
  `personId` VARCHAR(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL,
  `previousAuthorized` BOOLEAN NULL,
  `newAuthorized` BOOLEAN NOT NULL,
  `previousDeviceEnabled` BOOLEAN NULL,
  `newDeviceEnabled` BOOLEAN NULL,
  `reason` VARCHAR(80) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL,
  `deviceOperation` ENUM('NONE', 'ENABLE', 'DISABLE', 'READ') NOT NULL DEFAULT 'NONE',
  `success` BOOLEAN NOT NULL DEFAULT true,
  `applied` BOOLEAN NOT NULL DEFAULT false,
  `errorMessage` TEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  INDEX `device_authorization_audits_deviceId_createdAt_idx` (`deviceId`, `createdAt`),
  INDEX `device_authorization_audits_deviceUserId_createdAt_idx` (`deviceUserId`, `createdAt`),
  INDEX `device_authorization_audits_personType_personId_idx` (`personType`, `personId`),
  INDEX `device_authorization_audits_success_createdAt_idx` (`success`, `createdAt`),
  CONSTRAINT `device_authorization_audits_deviceId_fkey`
    FOREIGN KEY (`deviceId`) REFERENCES `biometric_devices` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
