-- CreateTable
CREATE TABLE `training_types` (
    `id` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `slug` VARCHAR(191) NOT NULL,
    `description` TEXT NULL,
    `status` ENUM('ACTIVE', 'INACTIVE') NOT NULL DEFAULT 'ACTIVE',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `training_types_name_key`(`name`),
    UNIQUE INDEX `training_types_slug_key`(`slug`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `shifts` (
    `id` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `gender` ENUM('MALE', 'FEMALE') NOT NULL,
    `startTime` VARCHAR(5) NOT NULL,
    `endTime` VARCHAR(5) NOT NULL,
    `description` TEXT NULL,
    `status` ENUM('ACTIVE', 'INACTIVE') NOT NULL DEFAULT 'ACTIVE',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `shifts_gender_status_idx`(`gender`, `status`),
    UNIQUE INDEX `shifts_name_gender_key`(`name`, `gender`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `shift_days` (
    `id` VARCHAR(191) NOT NULL,
    `shiftId` VARCHAR(191) NOT NULL,
    `day` ENUM('MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY') NOT NULL,

    UNIQUE INDEX `shift_days_shiftId_day_key`(`shiftId`, `day`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `membership_plans` (
    `id` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `description` TEXT NULL,
    `durationType` VARCHAR(20) NOT NULL DEFAULT 'MONTHLY',
    `status` ENUM('ACTIVE', 'INACTIVE') NOT NULL DEFAULT 'ACTIVE',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `membership_plans_name_key`(`name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `membership_plan_prices` (
    `id` VARCHAR(191) NOT NULL,
    `planId` VARCHAR(191) NOT NULL,
    `trainingTypeId` VARCHAR(191) NOT NULL,
    `monthlyPrice` DECIMAL(10, 2) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `membership_plan_prices_trainingTypeId_idx`(`trainingTypeId`),
    UNIQUE INDEX `membership_plan_prices_planId_trainingTypeId_key`(`planId`, `trainingTypeId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `membership_price_history` (
    `id` VARCHAR(191) NOT NULL,
    `planPriceId` VARCHAR(191) NOT NULL,
    `oldPrice` DECIMAL(10, 2) NOT NULL,
    `newPrice` DECIMAL(10, 2) NOT NULL,
    `reason` TEXT NULL,
    `changedBy` VARCHAR(191) NULL,
    `changedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `membership_price_history_planPriceId_changedAt_idx`(`planPriceId`, `changedAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `members` (
    `id` VARCHAR(191) NOT NULL,
    `memberCode` VARCHAR(191) NOT NULL,
    `fullName` VARCHAR(191) NOT NULL,
    `phone` VARCHAR(191) NOT NULL,
    `email` VARCHAR(191) NULL,
    `gender` ENUM('MALE', 'FEMALE') NOT NULL,
    `branchId` VARCHAR(191) NOT NULL,
    `dateOfBirth` DATETIME(3) NULL,
    `address` TEXT NULL,
    `profilePhoto` VARCHAR(500) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `members_memberCode_key`(`memberCode`),
    UNIQUE INDEX `members_email_key`(`email`),
    INDEX `members_fullName_idx`(`fullName`),
    INDEX `members_phone_idx`(`phone`),
    INDEX `members_gender_idx`(`gender`),
    INDEX `members_branchId_idx`(`branchId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `memberships` (
    `id` VARCHAR(191) NOT NULL,
    `membershipNumber` VARCHAR(32) NULL,
    `memberId` VARCHAR(191) NOT NULL,
    `planId` VARCHAR(191) NOT NULL,
    `planPriceId` VARCHAR(191) NOT NULL,
    `trainingTypeId` VARCHAR(191) NOT NULL,
    `shiftId` VARCHAR(191) NOT NULL,
    `durationMonths` INTEGER NOT NULL,
    `monthlyPrice` DECIMAL(10, 2) NOT NULL,
    `subtotal` DECIMAL(10, 2) NOT NULL,
    `discountType` ENUM('FIXED', 'PERCENTAGE') NULL,
    `discountValue` DECIMAL(10, 2) NULL,
    `discountAmount` DECIMAL(10, 2) NOT NULL DEFAULT 0,
    `discountReason` TEXT NULL,
    `totalAmount` DECIMAL(10, 2) NOT NULL,
    `startDate` DATETIME(3) NOT NULL,
    `expiryDate` DATETIME(3) NOT NULL,
    `activatedAt` DATETIME(3) NULL,
    `status` ENUM('PENDING', 'ACTIVE', 'EXPIRED', 'SUSPENDED', 'CANCELLED') NOT NULL DEFAULT 'PENDING',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `memberships_membershipNumber_key`(`membershipNumber`),
    INDEX `memberships_memberId_status_idx`(`memberId`, `status`),
    INDEX `memberships_expiryDate_status_idx`(`expiryDate`, `status`),
    INDEX `memberships_shiftId_idx`(`shiftId`),
    INDEX `memberships_planId_idx`(`planId`),
    INDEX `memberships_trainingTypeId_idx`(`trainingTypeId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `membership_renewals` (
    `id` VARCHAR(191) NOT NULL,
    `membershipId` VARCHAR(191) NOT NULL,
    `renewalNumber` INTEGER NOT NULL,
    `durationMonths` INTEGER NOT NULL,
    `monthlyPrice` DECIMAL(10, 2) NOT NULL,
    `subtotal` DECIMAL(10, 2) NOT NULL,
    `discountType` ENUM('FIXED', 'PERCENTAGE') NULL,
    `discountValue` DECIMAL(10, 2) NULL,
    `discountAmount` DECIMAL(10, 2) NOT NULL DEFAULT 0,
    `discountReason` TEXT NULL,
    `totalAmount` DECIMAL(10, 2) NOT NULL,
    `startDate` DATETIME(3) NOT NULL,
    `expiryDate` DATETIME(3) NOT NULL,
    `renewedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `membership_renewals_membershipId_renewedAt_idx`(`membershipId`, `renewedAt`),
    UNIQUE INDEX `membership_renewals_membershipId_renewalNumber_key`(`membershipId`, `renewalNumber`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `membership_payments` (
    `id` VARCHAR(191) NOT NULL,
    `membershipId` VARCHAR(191) NOT NULL,
    `amount` DECIMAL(10, 2) NOT NULL,
    `paymentMethod` ENUM('CASH', 'EVC', 'ZAAD', 'BANK', 'OTHER') NOT NULL,
    `paymentDate` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `referenceNumber` VARCHAR(64) NULL,
    `notes` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `membership_payments_membershipId_paymentDate_idx`(`membershipId`, `paymentDate`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `trainers` (
    `id` VARCHAR(191) NOT NULL,
    `trainerCode` VARCHAR(32) NOT NULL,
    `fullName` VARCHAR(191) NOT NULL,
    `phone` VARCHAR(32) NOT NULL,
    `gender` ENUM('MALE', 'FEMALE') NOT NULL,
    `trainingTypeId` VARCHAR(191) NOT NULL,
    `branchId` VARCHAR(191) NOT NULL,
    `salary` DECIMAL(10, 2) NOT NULL,
    `status` ENUM('ACTIVE', 'INACTIVE') NOT NULL DEFAULT 'ACTIVE',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `trainers_trainerCode_key`(`trainerCode`),
    INDEX `trainers_fullName_idx`(`fullName`),
    INDEX `trainers_phone_idx`(`phone`),
    INDEX `trainers_gender_status_idx`(`gender`, `status`),
    INDEX `trainers_trainingTypeId_idx`(`trainingTypeId`),
    INDEX `trainers_branchId_idx`(`branchId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `trainer_shifts` (
    `id` VARCHAR(191) NOT NULL,
    `trainerId` VARCHAR(191) NOT NULL,
    `shiftId` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `trainer_shifts_shiftId_idx`(`shiftId`),
    UNIQUE INDEX `trainer_shifts_trainerId_shiftId_key`(`trainerId`, `shiftId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `employees` (
    `id` VARCHAR(191) NOT NULL,
    `employeeCode` VARCHAR(32) NOT NULL,
    `fullName` VARCHAR(191) NOT NULL,
    `phone` VARCHAR(32) NOT NULL,
    `gender` ENUM('MALE', 'FEMALE') NOT NULL,
    `address` TEXT NULL,
    `position` ENUM('RECEPTIONIST', 'CLEANER', 'SECURITY', 'ACCOUNTANT', 'MANAGER', 'OTHER') NOT NULL,
    `hireDate` DATE NOT NULL,
    `branchId` VARCHAR(191) NOT NULL,
    `salary` DECIMAL(10, 2) NOT NULL,
    `salaryEffectiveDate` DATE NOT NULL,
    `status` ENUM('ACTIVE', 'INACTIVE') NOT NULL DEFAULT 'ACTIVE',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `employees_employeeCode_key`(`employeeCode`),
    INDEX `employees_fullName_idx`(`fullName`),
    INDEX `employees_phone_idx`(`phone`),
    INDEX `employees_position_idx`(`position`),
    INDEX `employees_gender_status_idx`(`gender`, `status`),
    INDEX `employees_branchId_idx`(`branchId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `employee_shifts` (
    `id` VARCHAR(191) NOT NULL,
    `employeeId` VARCHAR(191) NOT NULL,
    `shiftId` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `employee_shifts_shiftId_idx`(`shiftId`),
    UNIQUE INDEX `employee_shifts_employeeId_shiftId_key`(`employeeId`, `shiftId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `employee_salary_history` (
    `id` VARCHAR(191) NOT NULL,
    `employeeId` VARCHAR(191) NOT NULL,
    `previousSalary` DECIMAL(10, 2) NOT NULL,
    `newSalary` DECIMAL(10, 2) NOT NULL,
    `effectiveDate` DATE NOT NULL,
    `notes` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `employee_salary_history_employeeId_effectiveDate_idx`(`employeeId`, `effectiveDate`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `roles` (
    `id` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `description` TEXT NULL,
    `status` ENUM('ACTIVE', 'INACTIVE') NOT NULL DEFAULT 'ACTIVE',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `roles_name_key`(`name`),
    INDEX `roles_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `users` (
    `id` VARCHAR(191) NOT NULL,
    `fullName` VARCHAR(191) NOT NULL,
    `email` VARCHAR(191) NOT NULL,
    `password` VARCHAR(255) NOT NULL,
    `roleId` VARCHAR(191) NOT NULL,
    `status` ENUM('ACTIVE', 'INACTIVE') NOT NULL DEFAULT 'ACTIVE',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    `emailVerified` BOOLEAN NOT NULL DEFAULT false,
    `image` TEXT NULL,
    `username` VARCHAR(191) NULL,
    `displayUsername` TEXT NULL,

    UNIQUE INDEX `users_email_key`(`email`),
    INDEX `users_roleId_idx`(`roleId`),
    INDEX `users_status_idx`(`status`),
    UNIQUE INDEX `users_username_key`(`username`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `branches` (
    `id` VARCHAR(191) NOT NULL,
    `branchCode` VARCHAR(32) NOT NULL,
    `branchName` VARCHAR(191) NOT NULL,
    `phone` VARCHAR(32) NOT NULL,
    `email` VARCHAR(191) NULL,
    `address` TEXT NOT NULL,
    `city` VARCHAR(100) NOT NULL,
    `managerId` VARCHAR(191) NULL,
    `openingDate` DATE NOT NULL,
    `status` ENUM('ACTIVE', 'INACTIVE') NOT NULL DEFAULT 'ACTIVE',
    `description` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `branches_branchCode_key`(`branchCode`),
    INDEX `branches_branchName_idx`(`branchName`),
    INDEX `branches_phone_idx`(`phone`),
    INDEX `branches_city_idx`(`city`),
    INDEX `branches_status_idx`(`status`),
    INDEX `branches_managerId_idx`(`managerId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `menus` (
    `id` VARCHAR(191) NOT NULL,
    `title` VARCHAR(191) NOT NULL,
    `url` VARCHAR(255) NULL,
    `icon` VARCHAR(100) NULL,
    `order` INTEGER NOT NULL DEFAULT 0,
    `parentId` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `menus_parentId_idx`(`parentId`),
    INDEX `menus_order_idx`(`order`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `role_permissions` (
    `id` VARCHAR(191) NOT NULL,
    `roleId` VARCHAR(191) NOT NULL,
    `menuId` VARCHAR(191) NOT NULL,
    `canView` BOOLEAN NOT NULL DEFAULT true,
    `canCreate` BOOLEAN NOT NULL DEFAULT false,
    `canEdit` BOOLEAN NOT NULL DEFAULT false,
    `canDelete` BOOLEAN NOT NULL DEFAULT false,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `role_permissions_roleId_idx`(`roleId`),
    INDEX `role_permissions_menuId_idx`(`menuId`),
    UNIQUE INDEX `role_permissions_roleId_menuId_key`(`roleId`, `menuId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `session` (
    `id` VARCHAR(191) NOT NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `token` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    `ipAddress` TEXT NULL,
    `userAgent` TEXT NULL,
    `userId` VARCHAR(191) NOT NULL,

    INDEX `session_userId_idx`(`userId`(191)),
    UNIQUE INDEX `session_token_key`(`token`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `account` (
    `id` VARCHAR(191) NOT NULL,
    `accountId` TEXT NOT NULL,
    `providerId` TEXT NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `accessToken` TEXT NULL,
    `refreshToken` TEXT NULL,
    `idToken` TEXT NULL,
    `accessTokenExpiresAt` DATETIME(3) NULL,
    `refreshTokenExpiresAt` DATETIME(3) NULL,
    `scope` TEXT NULL,
    `password` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `account_userId_idx`(`userId`(191)),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `verification` (
    `id` VARCHAR(191) NOT NULL,
    `identifier` TEXT NOT NULL,
    `value` TEXT NOT NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `verification_identifier_idx`(`identifier`(191)),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `biometric_devices` (
    `id` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `serialNumber` VARCHAR(100) NOT NULL,
    `deviceModel` VARCHAR(100) NOT NULL DEFAULT 'ZKTeco',
    `branchId` VARCHAR(191) NOT NULL,
    `connectionMode` ENUM('TCP', 'ADMS') NOT NULL DEFAULT 'TCP',
    `ipAddress` VARCHAR(45) NULL,
    `port` INTEGER NOT NULL DEFAULT 4370,
    `status` ENUM('ACTIVE', 'INACTIVE') NOT NULL DEFAULT 'ACTIVE',
    `connectionStatus` ENUM('ONLINE', 'OFFLINE', 'UNKNOWN') NOT NULL DEFAULT 'UNKNOWN',
    `lastSeenAt` DATETIME(3) NULL,
    `lastSyncAt` DATETIME(3) NULL,
    `lastSyncStatus` VARCHAR(20) NULL,
    `lastSyncError` TEXT NULL,
    `lastSyncRetrieved` INTEGER NOT NULL DEFAULT 0,
    `lastSyncProcessed` INTEGER NOT NULL DEFAULT 0,
    `lastSyncDuplicates` INTEGER NOT NULL DEFAULT 0,
    `lastSyncAllowed` INTEGER NOT NULL DEFAULT 0,
    `lastSyncDenied` INTEGER NOT NULL DEFAULT 0,
    `lastSuccessfulSyncAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `biometric_devices_serialNumber_key`(`serialNumber`),
    INDEX `biometric_devices_branchId_idx`(`branchId`),
    INDEX `biometric_devices_status_connectionStatus_idx`(`status`, `connectionStatus`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `member_biometrics` (
    `id` VARCHAR(191) NOT NULL,
    `memberId` VARCHAR(191) NOT NULL,
    `deviceId` VARCHAR(191) NOT NULL,
    `deviceUserId` VARCHAR(100) NOT NULL,
    `enrolledAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `status` ENUM('ACTIVE', 'INACTIVE') NOT NULL DEFAULT 'ACTIVE',
    `enrollmentStatus` ENUM('ENROLLED', 'NOT_ENROLLED') NOT NULL DEFAULT 'ENROLLED',
    `authorizationStatus` ENUM('ENABLED', 'DISABLED') NOT NULL DEFAULT 'ENABLED',
    `activeBackupId` VARCHAR(191) NULL,
    `deviceTemplateState` ENUM('ON_DEVICE', 'REMOVED', 'UNKNOWN') NOT NULL DEFAULT 'UNKNOWN',
    `restoreRequiredUntilVerified` BOOLEAN NOT NULL DEFAULT false,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `member_biometrics_activeBackupId_key`(`activeBackupId`),
    INDEX `member_biometrics_memberId_idx`(`memberId`),
    INDEX `member_biometrics_deviceTemplateState_idx`(`deviceTemplateState`),
    INDEX `member_biometrics_restoreRequiredUntilVerified_idx`(`restoreRequiredUntilVerified`),
    UNIQUE INDEX `member_biometrics_deviceId_deviceUserId_key`(`deviceId`, `deviceUserId`),
    UNIQUE INDEX `member_biometrics_memberId_deviceId_key`(`memberId`, `deviceId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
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

    INDEX `member_biometric_template_backups_memberBiometricId_status_idx`(`memberBiometricId`, `status`),
    INDEX `member_biometric_template_backups_deviceId_deviceUserId_idx`(`deviceId`, `deviceUserId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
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

    UNIQUE INDEX `biometric_lifecycle_jobs_idempotencyKey_key`(`idempotencyKey`),
    INDEX `biometric_lifecycle_jobs_status_nextAttemptAt_idx`(`status`, `nextAttemptAt`),
    INDEX `biometric_lifecycle_jobs_type_status_idx`(`type`, `status`),
    INDEX `biometric_lifecycle_jobs_memberId_createdAt_idx`(`memberId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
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

    INDEX `biometric_lifecycle_audits_deviceId_createdAt_idx`(`deviceId`, `createdAt`),
    INDEX `biometric_lifecycle_audits_deviceUserId_createdAt_idx`(`deviceUserId`, `createdAt`),
    INDEX `biometric_lifecycle_audits_jobId_idx`(`jobId`),
    INDEX `biometric_lifecycle_audits_success_createdAt_idx`(`success`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `device_attendance_logs` (
    `id` VARCHAR(191) NOT NULL,
    `deviceId` VARCHAR(191) NOT NULL,
    `memberId` VARCHAR(191) NULL,
    `memberBiometricId` VARCHAR(191) NULL,
    `deviceLogId` VARCHAR(100) NULL,
    `deviceUserId` VARCHAR(100) NOT NULL,
    `eventKey` VARCHAR(64) NULL,
    `scannedAt` DATETIME(3) NOT NULL,
    `decision` ENUM('ALLOWED', 'DENIED') NOT NULL,
    `attendanceCreated` BOOLEAN NOT NULL DEFAULT false,
    `denialReason` ENUM('MEMBER_NOT_FOUND', 'BIOMETRIC_NOT_REGISTERED', 'BIOMETRIC_INACTIVE', 'DEVICE_INACTIVE', 'MEMBERSHIP_NOT_FOUND', 'MEMBERSHIP_PENDING', 'MEMBERSHIP_SUSPENDED', 'MEMBERSHIP_CANCELLED', 'MEMBERSHIP_EXPIRED', 'MEMBERSHIP_NOT_STARTED', 'PAYMENT_INCOMPLETE', 'MEMBER_BRANCH_MISMATCH', 'AUTHORIZATION_DISABLED') NULL,
    `rawPayload` LONGTEXT NULL,
    `reprocessedAt` DATETIME(3) NULL,
    `reprocessedByUserId` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `device_attendance_logs_eventKey_key`(`eventKey`),
    INDEX `device_attendance_logs_memberId_scannedAt_idx`(`memberId`, `scannedAt`),
    INDEX `device_attendance_logs_deviceId_scannedAt_idx`(`deviceId`, `scannedAt`),
    INDEX `device_attendance_logs_decision_scannedAt_idx`(`decision`, `scannedAt`),
    INDEX `device_attendance_logs_denialReason_idx`(`denialReason`),
    UNIQUE INDEX `device_attendance_logs_deviceId_deviceLogId_key`(`deviceId`, `deviceLogId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `member_attendances` (
    `id` VARCHAR(191) NOT NULL,
    `memberId` VARCHAR(191) NOT NULL,
    `membershipId` VARCHAR(191) NOT NULL,
    `deviceId` VARCHAR(191) NOT NULL,
    `attendanceDate` DATE NOT NULL,
    `firstScanAt` DATETIME(3) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `member_attendances_attendanceDate_idx`(`attendanceDate`),
    INDEX `member_attendances_membershipId_idx`(`membershipId`),
    INDEX `member_attendances_deviceId_attendanceDate_idx`(`deviceId`, `attendanceDate`),
    UNIQUE INDEX `member_attendances_memberId_attendanceDate_key`(`memberId`, `attendanceDate`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `user_biometrics` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `deviceId` VARCHAR(191) NOT NULL,
    `deviceUserId` VARCHAR(100) NOT NULL,
    `status` ENUM('ACTIVE', 'INACTIVE') NOT NULL DEFAULT 'ACTIVE',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `user_biometrics_userId_idx`(`userId`),
    INDEX `user_biometrics_deviceId_idx`(`deviceId`),
    INDEX `user_biometrics_status_idx`(`status`),
    UNIQUE INDEX `user_biometrics_deviceId_deviceUserId_key`(`deviceId`, `deviceUserId`),
    UNIQUE INDEX `user_biometrics_userId_deviceId_key`(`userId`, `deviceId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `staff_authorization_logs` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `deviceId` VARCHAR(191) NOT NULL,
    `deviceUserId` VARCHAR(100) NOT NULL,
    `status` ENUM('ALLOWED', 'DENIED') NOT NULL,
    `reason` ENUM('USER_INACTIVE', 'ROLE_INACTIVE', 'PERMISSION_MISSING', 'BIOMETRIC_INACTIVE', 'DEVICE_INACTIVE', 'BIOMETRIC_NOT_REGISTERED') NULL,
    `eventKey` VARCHAR(64) NULL,
    `scannedAt` DATETIME(3) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `staff_authorization_logs_eventKey_key`(`eventKey`),
    INDEX `staff_authorization_logs_userId_scannedAt_idx`(`userId`, `scannedAt`),
    INDEX `staff_authorization_logs_deviceId_scannedAt_idx`(`deviceId`, `scannedAt`),
    INDEX `staff_authorization_logs_status_scannedAt_idx`(`status`, `scannedAt`),
    INDEX `staff_authorization_logs_scannedAt_idx`(`scannedAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `device_authorization_audits` (
    `id` VARCHAR(191) NOT NULL,
    `deviceId` VARCHAR(191) NOT NULL,
    `deviceUserId` VARCHAR(100) NOT NULL,
    `personType` ENUM('MEMBER', 'STAFF', 'UNKNOWN') NOT NULL,
    `personId` VARCHAR(191) NULL,
    `previousAuthorized` BOOLEAN NULL,
    `newAuthorized` BOOLEAN NOT NULL,
    `previousDeviceEnabled` BOOLEAN NULL,
    `newDeviceEnabled` BOOLEAN NULL,
    `reason` VARCHAR(80) NULL,
    `deviceOperation` ENUM('NONE', 'ENABLE', 'DISABLE', 'READ') NOT NULL DEFAULT 'NONE',
    `success` BOOLEAN NOT NULL DEFAULT true,
    `applied` BOOLEAN NOT NULL DEFAULT false,
    `errorMessage` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `device_authorization_audits_deviceId_createdAt_idx`(`deviceId`, `createdAt`),
    INDEX `device_authorization_audits_deviceUserId_createdAt_idx`(`deviceUserId`, `createdAt`),
    INDEX `device_authorization_audits_personType_personId_idx`(`personType`, `personId`),
    INDEX `device_authorization_audits_success_createdAt_idx`(`success`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `shift_days` ADD CONSTRAINT `shift_days_shiftId_fkey` FOREIGN KEY (`shiftId`) REFERENCES `shifts`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `membership_plan_prices` ADD CONSTRAINT `membership_plan_prices_planId_fkey` FOREIGN KEY (`planId`) REFERENCES `membership_plans`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `membership_plan_prices` ADD CONSTRAINT `membership_plan_prices_trainingTypeId_fkey` FOREIGN KEY (`trainingTypeId`) REFERENCES `training_types`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `membership_price_history` ADD CONSTRAINT `membership_price_history_planPriceId_fkey` FOREIGN KEY (`planPriceId`) REFERENCES `membership_plan_prices`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `members` ADD CONSTRAINT `members_branchId_fkey` FOREIGN KEY (`branchId`) REFERENCES `branches`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `memberships` ADD CONSTRAINT `memberships_memberId_fkey` FOREIGN KEY (`memberId`) REFERENCES `members`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `memberships` ADD CONSTRAINT `memberships_planId_fkey` FOREIGN KEY (`planId`) REFERENCES `membership_plans`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `memberships` ADD CONSTRAINT `memberships_planPriceId_fkey` FOREIGN KEY (`planPriceId`) REFERENCES `membership_plan_prices`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `memberships` ADD CONSTRAINT `memberships_trainingTypeId_fkey` FOREIGN KEY (`trainingTypeId`) REFERENCES `training_types`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `memberships` ADD CONSTRAINT `memberships_shiftId_fkey` FOREIGN KEY (`shiftId`) REFERENCES `shifts`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `membership_renewals` ADD CONSTRAINT `membership_renewals_membershipId_fkey` FOREIGN KEY (`membershipId`) REFERENCES `memberships`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `membership_payments` ADD CONSTRAINT `membership_payments_membershipId_fkey` FOREIGN KEY (`membershipId`) REFERENCES `memberships`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `trainers` ADD CONSTRAINT `trainers_trainingTypeId_fkey` FOREIGN KEY (`trainingTypeId`) REFERENCES `training_types`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `trainers` ADD CONSTRAINT `trainers_branchId_fkey` FOREIGN KEY (`branchId`) REFERENCES `branches`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `trainer_shifts` ADD CONSTRAINT `trainer_shifts_trainerId_fkey` FOREIGN KEY (`trainerId`) REFERENCES `trainers`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `trainer_shifts` ADD CONSTRAINT `trainer_shifts_shiftId_fkey` FOREIGN KEY (`shiftId`) REFERENCES `shifts`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employees` ADD CONSTRAINT `employees_branchId_fkey` FOREIGN KEY (`branchId`) REFERENCES `branches`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employee_shifts` ADD CONSTRAINT `employee_shifts_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `employees`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employee_shifts` ADD CONSTRAINT `employee_shifts_shiftId_fkey` FOREIGN KEY (`shiftId`) REFERENCES `shifts`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `employee_salary_history` ADD CONSTRAINT `employee_salary_history_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `employees`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `users` ADD CONSTRAINT `users_roleId_fkey` FOREIGN KEY (`roleId`) REFERENCES `roles`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `branches` ADD CONSTRAINT `branches_managerId_fkey` FOREIGN KEY (`managerId`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `menus` ADD CONSTRAINT `menus_parentId_fkey` FOREIGN KEY (`parentId`) REFERENCES `menus`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `role_permissions` ADD CONSTRAINT `role_permissions_roleId_fkey` FOREIGN KEY (`roleId`) REFERENCES `roles`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `role_permissions` ADD CONSTRAINT `role_permissions_menuId_fkey` FOREIGN KEY (`menuId`) REFERENCES `menus`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `session` ADD CONSTRAINT `session_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `account` ADD CONSTRAINT `account_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `biometric_devices` ADD CONSTRAINT `biometric_devices_branchId_fkey` FOREIGN KEY (`branchId`) REFERENCES `branches`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `member_biometrics` ADD CONSTRAINT `member_biometrics_memberId_fkey` FOREIGN KEY (`memberId`) REFERENCES `members`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `member_biometrics` ADD CONSTRAINT `member_biometrics_deviceId_fkey` FOREIGN KEY (`deviceId`) REFERENCES `biometric_devices`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `member_biometrics` ADD CONSTRAINT `member_biometrics_activeBackupId_fkey` FOREIGN KEY (`activeBackupId`) REFERENCES `member_biometric_template_backups`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `member_biometric_template_backups` ADD CONSTRAINT `member_biometric_template_backups_memberBiometricId_fkey` FOREIGN KEY (`memberBiometricId`) REFERENCES `member_biometrics`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `member_biometric_template_backups` ADD CONSTRAINT `member_biometric_template_backups_deviceId_fkey` FOREIGN KEY (`deviceId`) REFERENCES `biometric_devices`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `biometric_lifecycle_jobs` ADD CONSTRAINT `biometric_lifecycle_jobs_memberId_fkey` FOREIGN KEY (`memberId`) REFERENCES `members`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `biometric_lifecycle_jobs` ADD CONSTRAINT `biometric_lifecycle_jobs_memberBiometricId_fkey` FOREIGN KEY (`memberBiometricId`) REFERENCES `member_biometrics`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `biometric_lifecycle_jobs` ADD CONSTRAINT `biometric_lifecycle_jobs_backupId_fkey` FOREIGN KEY (`backupId`) REFERENCES `member_biometric_template_backups`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `biometric_lifecycle_jobs` ADD CONSTRAINT `biometric_lifecycle_jobs_deviceId_fkey` FOREIGN KEY (`deviceId`) REFERENCES `biometric_devices`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `biometric_lifecycle_audits` ADD CONSTRAINT `biometric_lifecycle_audits_jobId_fkey` FOREIGN KEY (`jobId`) REFERENCES `biometric_lifecycle_jobs`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `biometric_lifecycle_audits` ADD CONSTRAINT `biometric_lifecycle_audits_memberBiometricId_fkey` FOREIGN KEY (`memberBiometricId`) REFERENCES `member_biometrics`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `biometric_lifecycle_audits` ADD CONSTRAINT `biometric_lifecycle_audits_deviceId_fkey` FOREIGN KEY (`deviceId`) REFERENCES `biometric_devices`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `device_attendance_logs` ADD CONSTRAINT `device_attendance_logs_deviceId_fkey` FOREIGN KEY (`deviceId`) REFERENCES `biometric_devices`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `device_attendance_logs` ADD CONSTRAINT `device_attendance_logs_memberId_fkey` FOREIGN KEY (`memberId`) REFERENCES `members`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `device_attendance_logs` ADD CONSTRAINT `device_attendance_logs_memberBiometricId_fkey` FOREIGN KEY (`memberBiometricId`) REFERENCES `member_biometrics`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `member_attendances` ADD CONSTRAINT `member_attendances_memberId_fkey` FOREIGN KEY (`memberId`) REFERENCES `members`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `member_attendances` ADD CONSTRAINT `member_attendances_membershipId_fkey` FOREIGN KEY (`membershipId`) REFERENCES `memberships`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `member_attendances` ADD CONSTRAINT `member_attendances_deviceId_fkey` FOREIGN KEY (`deviceId`) REFERENCES `biometric_devices`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `user_biometrics` ADD CONSTRAINT `user_biometrics_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `user_biometrics` ADD CONSTRAINT `user_biometrics_deviceId_fkey` FOREIGN KEY (`deviceId`) REFERENCES `biometric_devices`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `staff_authorization_logs` ADD CONSTRAINT `staff_authorization_logs_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `staff_authorization_logs` ADD CONSTRAINT `staff_authorization_logs_deviceId_fkey` FOREIGN KEY (`deviceId`) REFERENCES `biometric_devices`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `device_authorization_audits` ADD CONSTRAINT `device_authorization_audits_deviceId_fkey` FOREIGN KEY (`deviceId`) REFERENCES `biometric_devices`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
