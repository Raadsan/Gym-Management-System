-- Ensure at least one active branch exists for backfilling existing records.
INSERT INTO `branches` (
  `id`,
  `branchCode`,
  `branchName`,
  `phone`,
  `email`,
  `address`,
  `city`,
  `managerId`,
  `openingDate`,
  `status`,
  `description`,
  `createdAt`,
  `updatedAt`
)
SELECT
  REPLACE(UUID(), '-', ''),
  'BR-00001',
  'Main Branch',
  '000000000',
  NULL,
  'Default main branch for existing records',
  'Main',
  NULL,
  CURDATE(),
  'ACTIVE',
  'Auto-created so existing members, trainers, and employees can be assigned a branch.',
  CURRENT_TIMESTAMP(3),
  CURRENT_TIMESTAMP(3)
WHERE NOT EXISTS (SELECT 1 FROM `branches` LIMIT 1);

SET @mainBranchId := (
  SELECT `id` FROM `branches` ORDER BY `createdAt` ASC LIMIT 1
);

ALTER TABLE `members`
  ADD COLUMN `branchId` VARCHAR(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL;

UPDATE `members`
SET `branchId` = @mainBranchId
WHERE `branchId` IS NULL;

ALTER TABLE `members`
  MODIFY `branchId` VARCHAR(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  ADD INDEX `members_branchId_idx` (`branchId`),
  ADD CONSTRAINT `members_branchId_fkey`
    FOREIGN KEY (`branchId`) REFERENCES `branches` (`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `trainers`
  ADD COLUMN `branchId` VARCHAR(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL;

UPDATE `trainers`
SET `branchId` = @mainBranchId
WHERE `branchId` IS NULL;

ALTER TABLE `trainers`
  MODIFY `branchId` VARCHAR(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  ADD INDEX `trainers_branchId_idx` (`branchId`),
  ADD CONSTRAINT `trainers_branchId_fkey`
    FOREIGN KEY (`branchId`) REFERENCES `branches` (`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `employees`
  ADD COLUMN `branchId` VARCHAR(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL;

UPDATE `employees`
SET `branchId` = @mainBranchId
WHERE `branchId` IS NULL;

ALTER TABLE `employees`
  MODIFY `branchId` VARCHAR(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  ADD INDEX `employees_branchId_idx` (`branchId`),
  ADD CONSTRAINT `employees_branchId_fkey`
    FOREIGN KEY (`branchId`) REFERENCES `branches` (`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE;
