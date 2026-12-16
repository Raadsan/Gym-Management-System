-- Run once on the `gym` database (phpMyAdmin / MySQL client) if `prisma db push` is not used.

CREATE TABLE IF NOT EXISTS `membership_payments` (
  `id` VARCHAR(191) NOT NULL,
  `membershipId` VARCHAR(191) NOT NULL,
  `amount` DECIMAL(10, 2) NOT NULL,
  `paymentMethod` ENUM('CASH', 'EVC', 'ZAAD', 'BANK', 'OTHER') NOT NULL,
  `paymentDate` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `referenceNumber` VARCHAR(64) NULL,
  `notes` TEXT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  INDEX `membership_payments_membershipId_paymentDate_idx` (`membershipId`, `paymentDate`),
  CONSTRAINT `membership_payments_membershipId_fkey`
    FOREIGN KEY (`membershipId`) REFERENCES `memberships`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `memberships`
  ADD COLUMN IF NOT EXISTS `membershipNumber` VARCHAR(32) NULL;

CREATE UNIQUE INDEX `memberships_membershipNumber_key`
  ON `memberships`(`membershipNumber`);

ALTER TABLE `memberships`
  MODIFY `status` ENUM('PENDING','ACTIVE','EXPIRED','SUSPENDED','CANCELLED') NOT NULL DEFAULT 'PENDING';