CREATE TABLE `trainer_shifts` (
  `id` VARCHAR(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `trainerId` VARCHAR(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `shiftId` VARCHAR(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE INDEX `trainer_shifts_trainerId_shiftId_key` (`trainerId`, `shiftId`),
  INDEX `trainer_shifts_shiftId_idx` (`shiftId`),
  CONSTRAINT `trainer_shifts_trainerId_fkey` FOREIGN KEY (`trainerId`) REFERENCES `trainers` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `trainer_shifts_shiftId_fkey` FOREIGN KEY (`shiftId`) REFERENCES `shifts` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
);

INSERT INTO `trainer_shifts` (`id`, `trainerId`, `shiftId`, `createdAt`)
SELECT REPLACE(UUID(), '-', ''), `id`, `shiftId`, CURRENT_TIMESTAMP(3)
FROM `trainers`
WHERE `shiftId` IS NOT NULL AND `shiftId` <> '';

ALTER TABLE `trainers`
  DROP FOREIGN KEY `trainers_shiftId_fkey`,
  DROP INDEX `trainers_shiftId_idx`,
  DROP COLUMN `shiftId`;
