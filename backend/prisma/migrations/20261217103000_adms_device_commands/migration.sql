-- ADMS PUSH command queue for lifecycle delete/restore without LAN TCP.
CREATE TABLE `adms_device_commands` (
    `id` VARCHAR(191) NOT NULL,
    `sn` VARCHAR(100) NOT NULL,
    `cmdId` VARCHAR(64) NOT NULL,
    `fullLine` TEXT NOT NULL,
    `status` ENUM('PENDING', 'SENT', 'ACKED', 'FAILED', 'EXPIRED') NOT NULL DEFAULT 'PENDING',
    `batchId` VARCHAR(64) NULL,
    `jobId` VARCHAR(191) NULL,
    `purpose` VARCHAR(40) NULL,
    `deviceId` VARCHAR(191) NULL,
    `returnCode` VARCHAR(20) NULL,
    `errorMessage` TEXT NULL,
    `sentAt` DATETIME(3) NULL,
    `completedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`id`),
    UNIQUE INDEX `adms_device_commands_cmdId_key`(`cmdId`),
    INDEX `adms_device_commands_sn_status_createdAt_idx`(`sn`, `status`, `createdAt`),
    INDEX `adms_device_commands_batchId_status_idx`(`batchId`, `status`),
    INDEX `adms_device_commands_jobId_idx`(`jobId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
