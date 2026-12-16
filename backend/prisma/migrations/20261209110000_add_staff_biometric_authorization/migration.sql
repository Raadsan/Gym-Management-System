-- Staff Biometric Full Access Authorization (Phase A).
-- Applied via db execute + migrate resolve when shadow DB cannot replay early migrations.
-- Does not modify MemberBiometric, DeviceAttendanceLog, or MemberAttendance.

CREATE TABLE IF NOT EXISTS `user_biometrics` (
  `id` VARCHAR(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `userId` VARCHAR(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `deviceId` VARCHAR(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `deviceUserId` VARCHAR(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `status` ENUM('ACTIVE', 'INACTIVE') NOT NULL DEFAULT 'ACTIVE',
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  INDEX `user_biometrics_userId_idx` (`userId`),
  INDEX `user_biometrics_deviceId_idx` (`deviceId`),
  INDEX `user_biometrics_status_idx` (`status`),
  UNIQUE INDEX `user_biometrics_deviceId_deviceUserId_key` (`deviceId`, `deviceUserId`),
  UNIQUE INDEX `user_biometrics_userId_deviceId_key` (`userId`, `deviceId`),
  CONSTRAINT `user_biometrics_userId_fkey`
    FOREIGN KEY (`userId`) REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `user_biometrics_deviceId_fkey`
    FOREIGN KEY (`deviceId`) REFERENCES `biometric_devices` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `staff_authorization_logs` (
  `id` VARCHAR(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `userId` VARCHAR(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `deviceId` VARCHAR(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `deviceUserId` VARCHAR(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `status` ENUM('ALLOWED', 'DENIED') NOT NULL,
  `reason` ENUM(
    'USER_INACTIVE',
    'ROLE_INACTIVE',
    'PERMISSION_MISSING',
    'BIOMETRIC_INACTIVE',
    'DEVICE_INACTIVE',
    'BIOMETRIC_NOT_REGISTERED'
  ) NULL,
  `scannedAt` DATETIME(3) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  INDEX `staff_authorization_logs_userId_scannedAt_idx` (`userId`, `scannedAt`),
  INDEX `staff_authorization_logs_deviceId_scannedAt_idx` (`deviceId`, `scannedAt`),
  INDEX `staff_authorization_logs_status_scannedAt_idx` (`status`, `scannedAt`),
  INDEX `staff_authorization_logs_scannedAt_idx` (`scannedAt`),
  CONSTRAINT `staff_authorization_logs_userId_fkey`
    FOREIGN KEY (`userId`) REFERENCES `users` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `staff_authorization_logs_deviceId_fkey`
    FOREIGN KEY (`deviceId`) REFERENCES `biometric_devices` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
