CREATE TABLE `employee_shifts` (
  `id` VARCHAR(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `employeeId` VARCHAR(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `shiftId` VARCHAR(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE INDEX `employee_shifts_employeeId_shiftId_key` (`employeeId`, `shiftId`),
  INDEX `employee_shifts_shiftId_idx` (`shiftId`),
  CONSTRAINT `employee_shifts_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `employees` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `employee_shifts_shiftId_fkey` FOREIGN KEY (`shiftId`) REFERENCES `shifts` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE
);

INSERT INTO `employee_shifts` (`id`, `employeeId`, `shiftId`, `createdAt`)
SELECT REPLACE(UUID(), '-', ''), `id`, `shiftId`, CURRENT_TIMESTAMP(3)
FROM `employees`
WHERE `shiftId` IS NOT NULL AND `shiftId` <> '';

ALTER TABLE `employees`
  DROP FOREIGN KEY `employees_shiftId_fkey`,
  DROP INDEX `employees_shiftId_idx`,
  DROP COLUMN `shiftId`;
