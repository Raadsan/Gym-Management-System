-- Biometric devices + member attendance (applied via db execute + migrate resolve;
-- do not rely on `prisma migrate dev` while early migrations lack base table CREATE statements).

CREATE TABLE IF NOT EXISTS `biometric_devices` (
  `id` VARCHAR(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `name` VARCHAR(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `serialNumber` VARCHAR(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `branchId` VARCHAR(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `connectionMode` ENUM('TCP', 'ADMS') NOT NULL DEFAULT 'TCP',
  `ipAddress` VARCHAR(45) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL,
  `port` INT NOT NULL DEFAULT 4370,
  `status` ENUM('ACTIVE', 'INACTIVE') NOT NULL DEFAULT 'ACTIVE',
  `connectionStatus` ENUM('ONLINE', 'OFFLINE', 'UNKNOWN') NOT NULL DEFAULT 'UNKNOWN',
  `lastSeenAt` DATETIME(3) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `biometric_devices_serialNumber_key` (`serialNumber`),
  INDEX `biometric_devices_branchId_idx` (`branchId`),
  INDEX `biometric_devices_status_connectionStatus_idx` (`status`, `connectionStatus`),
  CONSTRAINT `biometric_devices_branchId_fkey`
    FOREIGN KEY (`branchId`) REFERENCES `branches` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `member_biometrics` (
  `id` VARCHAR(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `memberId` VARCHAR(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `deviceId` VARCHAR(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `deviceUserId` VARCHAR(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `enrolledAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `status` ENUM('ACTIVE', 'INACTIVE') NOT NULL DEFAULT 'ACTIVE',
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `member_biometrics_deviceId_deviceUserId_key` (`deviceId`, `deviceUserId`),
  UNIQUE INDEX `member_biometrics_memberId_deviceId_key` (`memberId`, `deviceId`),
  INDEX `member_biometrics_memberId_idx` (`memberId`),
  CONSTRAINT `member_biometrics_memberId_fkey`
    FOREIGN KEY (`memberId`) REFERENCES `members` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `member_biometrics_deviceId_fkey`
    FOREIGN KEY (`deviceId`) REFERENCES `biometric_devices` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `device_attendance_logs` (
  `id` VARCHAR(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `deviceId` VARCHAR(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `memberId` VARCHAR(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL,
  `memberBiometricId` VARCHAR(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL,
  `deviceLogId` VARCHAR(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL,
  `deviceUserId` VARCHAR(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `scannedAt` DATETIME(3) NOT NULL,
  `decision` ENUM('ALLOWED', 'DENIED') NOT NULL,
  `attendanceCreated` BOOLEAN NOT NULL DEFAULT false,
  `denialReason` ENUM(
    'MEMBER_NOT_FOUND',
    'BIOMETRIC_NOT_REGISTERED',
    'DEVICE_INACTIVE',
    'MEMBERSHIP_NOT_FOUND',
    'MEMBERSHIP_PENDING',
    'MEMBERSHIP_SUSPENDED',
    'MEMBERSHIP_CANCELLED',
    'MEMBERSHIP_EXPIRED',
    'MEMBERSHIP_NOT_STARTED',
    'PAYMENT_INCOMPLETE'
  ) NULL,
  `rawPayload` LONGTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE INDEX `device_attendance_logs_deviceId_deviceLogId_key` (`deviceId`, `deviceLogId`),
  INDEX `device_attendance_logs_memberId_scannedAt_idx` (`memberId`, `scannedAt`),
  INDEX `device_attendance_logs_deviceId_scannedAt_idx` (`deviceId`, `scannedAt`),
  INDEX `device_attendance_logs_decision_scannedAt_idx` (`decision`, `scannedAt`),
  INDEX `device_attendance_logs_denialReason_idx` (`denialReason`),
  CONSTRAINT `device_attendance_logs_deviceId_fkey`
    FOREIGN KEY (`deviceId`) REFERENCES `biometric_devices` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `device_attendance_logs_memberId_fkey`
    FOREIGN KEY (`memberId`) REFERENCES `members` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `device_attendance_logs_memberBiometricId_fkey`
    FOREIGN KEY (`memberBiometricId`) REFERENCES `member_biometrics` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `member_attendances` (
  `id` VARCHAR(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `memberId` VARCHAR(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `membershipId` VARCHAR(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `deviceId` VARCHAR(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `attendanceDate` DATE NOT NULL,
  `firstScanAt` DATETIME(3) NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE INDEX `member_attendances_memberId_attendanceDate_key` (`memberId`, `attendanceDate`),
  INDEX `member_attendances_attendanceDate_idx` (`attendanceDate`),
  INDEX `member_attendances_membershipId_idx` (`membershipId`),
  INDEX `member_attendances_deviceId_attendanceDate_idx` (`deviceId`, `attendanceDate`),
  CONSTRAINT `member_attendances_memberId_fkey`
    FOREIGN KEY (`memberId`) REFERENCES `members` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `member_attendances_membershipId_fkey`
    FOREIGN KEY (`membershipId`) REFERENCES `memberships` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `member_attendances_deviceId_fkey`
    FOREIGN KEY (`deviceId`) REFERENCES `biometric_devices` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
