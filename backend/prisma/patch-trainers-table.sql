CREATE TABLE IF NOT EXISTS `trainers` (
  `id` VARCHAR(191) NOT NULL,
  `trainerCode` VARCHAR(32) NOT NULL,
  `fullName` VARCHAR(191) NOT NULL,
  `phone` VARCHAR(32) NOT NULL,
  `gender` ENUM('MALE', 'FEMALE') NOT NULL,
  `trainingTypeId` VARCHAR(191) NOT NULL,
  `shiftId` VARCHAR(191) NOT NULL,
  `status` ENUM('ACTIVE', 'INACTIVE') NOT NULL DEFAULT 'ACTIVE',
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `trainers_trainerCode_key` (`trainerCode`),
  INDEX `trainers_fullName_idx` (`fullName`),
  INDEX `trainers_phone_idx` (`phone`),
  INDEX `trainers_gender_status_idx` (`gender`, `status`),
  INDEX `trainers_trainingTypeId_idx` (`trainingTypeId`),
  INDEX `trainers_shiftId_idx` (`shiftId`),
  CONSTRAINT `trainers_trainingTypeId_fkey`
    FOREIGN KEY (`trainingTypeId`) REFERENCES `training_types` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `trainers_shiftId_fkey`
    FOREIGN KEY (`shiftId`) REFERENCES `shifts` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;