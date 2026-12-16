-- Additive ENUM update for AttendanceDenialReason.
-- Preserves all existing values and NULL-ability.
-- Does not UPDATE/DELETE any attendance rows.

ALTER TABLE `device_attendance_logs`
  MODIFY `denialReason` ENUM(
    'MEMBER_NOT_FOUND',
    'BIOMETRIC_NOT_REGISTERED',
    'BIOMETRIC_INACTIVE',
    'DEVICE_INACTIVE',
    'MEMBERSHIP_NOT_FOUND',
    'MEMBERSHIP_PENDING',
    'MEMBERSHIP_SUSPENDED',
    'MEMBERSHIP_CANCELLED',
    'MEMBERSHIP_EXPIRED',
    'MEMBERSHIP_NOT_STARTED',
    'PAYMENT_INCOMPLETE',
    'MEMBER_BRANCH_MISMATCH',
    'AUTHORIZATION_DISABLED'
  ) NULL;
