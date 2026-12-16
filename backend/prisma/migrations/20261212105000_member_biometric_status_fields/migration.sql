-- Separate template enrollment status from biometric authorization status on member_biometrics.
-- Existing rows represent enrolled fingerprint templates; authorizationStatus is synchronized
-- automatically with membership validity without deleting templates or altering history.
ALTER TABLE `member_biometrics`
  ADD COLUMN `enrollmentStatus` ENUM('ENROLLED', 'NOT_ENROLLED') NOT NULL DEFAULT 'ENROLLED',
  ADD COLUMN `authorizationStatus` ENUM('ENABLED', 'DISABLED') NOT NULL DEFAULT 'ENABLED';
