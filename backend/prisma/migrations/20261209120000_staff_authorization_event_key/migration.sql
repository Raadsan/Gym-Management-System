-- Phase C: dedupe staff authorization events with the same eventKey used by attendance sync.
-- Applied via db execute + migrate resolve when shadow DB cannot replay early migrations.

ALTER TABLE `staff_authorization_logs`
  ADD COLUMN `eventKey` VARCHAR(64) NULL;

CREATE UNIQUE INDEX `staff_authorization_logs_eventKey_key`
  ON `staff_authorization_logs`(`eventKey`);
