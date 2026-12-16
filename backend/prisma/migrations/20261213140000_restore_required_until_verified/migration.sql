-- V4: Separate durable restore-required auth hold from physical deviceTemplateState.
-- Do NOT apply automatically; review then deploy with prisma migrate deploy when approved.
-- APPLY/hardware remain gated in application code (default OFF).

ALTER TABLE `member_biometrics`
  ADD COLUMN `restoreRequiredUntilVerified` BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX `member_biometrics_restoreRequiredUntilVerified_idx`
  ON `member_biometrics`(`restoreRequiredUntilVerified`);

-- Backfill: preserve existing authorization holds without rewriting physical device state.
-- 1) Mappings with blocking RENEW_RESTORE jobs (open or FAILED, or dry SUCCEEDED without authEnabled).
UPDATE `member_biometrics` mb
INNER JOIN (
  SELECT j.`memberBiometricId`
  FROM `biometric_lifecycle_jobs` j
  INNER JOIN (
    SELECT `memberBiometricId`, MAX(`createdAt`) AS maxCreated
    FROM `biometric_lifecycle_jobs`
    WHERE `type` = 'RENEW_RESTORE'
    GROUP BY `memberBiometricId`
  ) latest
    ON latest.`memberBiometricId` = j.`memberBiometricId`
   AND latest.maxCreated = j.`createdAt`
  WHERE j.`type` = 'RENEW_RESTORE'
    AND (
      j.`status` IN ('PENDING', 'RUNNING', 'PENDING_DEVICE_OFFLINE', 'FAILED')
      OR (
        j.`status` = 'SUCCEEDED'
        AND (
          JSON_EXTRACT(j.`resultJson`, '$.authEnabled') IS NULL
          OR JSON_EXTRACT(j.`resultJson`, '$.authEnabled') = false
          OR JSON_EXTRACT(j.`resultJson`, '$.authEnabled') = 0
        )
      )
    )
) holds ON holds.`memberBiometricId` = mb.`id`
SET mb.`restoreRequiredUntilVerified` = true;

-- 2) V3 interim: REMOVED was overloaded as hold when a restorable backup exists.
--    Set the new flag; do NOT change deviceTemplateState (physical evidence untouched).
UPDATE `member_biometrics` mb
SET mb.`restoreRequiredUntilVerified` = true
WHERE mb.`deviceTemplateState` = 'REMOVED'
  AND mb.`restoreRequiredUntilVerified` = false
  AND (
    mb.`activeBackupId` IS NOT NULL
    OR EXISTS (
      SELECT 1
      FROM `member_biometric_template_backups` b
      WHERE b.`memberBiometricId` = mb.`id`
        AND b.`status` IN ('VERIFIED', 'DELETED_ON_DEVICE')
    )
  );
