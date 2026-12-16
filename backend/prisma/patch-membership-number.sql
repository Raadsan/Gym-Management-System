-- Adds membershipNumber only (safe incremental patch).
ALTER TABLE `memberships`
  ADD COLUMN `membershipNumber` VARCHAR(32) NULL;