/**
 * Poll watermark helpers. node-zklib cannot fetch attendance incrementally, so
 * we download under a short exclusive lock then filter before DB processing.
 *
 * Overlap keeps crash/restart and same-second punches safe; eventKey dedupes.
 */

/** Default overlap behind the latest stored scannedAt (ms). */
export const POLL_WATERMARK_OVERLAP_MS = 2000;

/**
 * @param {Date | string | null | undefined} a
 * @param {Date | string | null | undefined} b
 * @returns {Date | null}
 */
export function maxDate(a, b) {
  const ta = a ? new Date(a).getTime() : NaN;
  const tb = b ? new Date(b).getTime() : NaN;
  if (Number.isNaN(ta) && Number.isNaN(tb)) return null;
  if (Number.isNaN(ta)) return new Date(tb);
  if (Number.isNaN(tb)) return new Date(ta);
  return new Date(Math.max(ta, tb));
}

/**
 * Build an ISO watermark from the newest member + staff + trainer punch times.
 * @param {{ scannedAt?: Date | string | null } | null} memberLatest
 * @param {{ scannedAt?: Date | string | null } | null} staffLatest
 * @param {{ scannedAt?: Date | string | null } | null} [trainerLatest]
 * @returns {string | null}
 */
export function buildPollWatermark(memberLatest, staffLatest, trainerLatest = null) {
  const latest = maxDate(
    maxDate(memberLatest?.scannedAt, staffLatest?.scannedAt),
    trainerLatest?.scannedAt
  );
  return latest && !Number.isNaN(latest.getTime()) ? latest.toISOString() : null;
}

/**
 * Keep records at/after (watermark - overlap). Null watermark → all records.
 * @param {Array<{ recordTime: string }>} records
 * @param {string | null | undefined} watermarkIso
 * @param {number} [overlapMs]
 */
export function selectRecordsForPoll(
  records,
  watermarkIso,
  overlapMs = POLL_WATERMARK_OVERLAP_MS
) {
  if (!Array.isArray(records) || records.length === 0) {
    return { candidates: [], skippedHistorical: 0, cutoffIso: null };
  }
  if (!watermarkIso) {
    return {
      candidates: records.slice(),
      skippedHistorical: 0,
      cutoffIso: null,
    };
  }
  const watermarkMs = new Date(watermarkIso).getTime();
  if (Number.isNaN(watermarkMs)) {
    return {
      candidates: records.slice(),
      skippedHistorical: 0,
      cutoffIso: null,
    };
  }
  const overlap = Number.isFinite(overlapMs) && overlapMs >= 0 ? overlapMs : 0;
  const cutoffMs = watermarkMs - overlap;
  const cutoffIso = new Date(cutoffMs).toISOString();
  const candidates = [];
  let skippedHistorical = 0;
  for (const record of records) {
    const t = new Date(record.recordTime).getTime();
    if (Number.isNaN(t) || t < cutoffMs) {
      skippedHistorical += 1;
      continue;
    }
    candidates.push(record);
  }
  return { candidates, skippedHistorical, cutoffIso };
}

/**
 * Contract: exclusive device lock must only cover the download, not DB/auth/voice.
 * @param {{ lockHeldDuringProcess: boolean }} input
 */
export function assertPollProcessingOutsideLock(input) {
  return input.lockHeldDuringProcess === false;
}

/**
 * Detect device attendance log clear / counter drop so watermark cannot hide
 * post-reset punches that reuse earlier wall-clock timestamps.
 * @param {{
 *   deviceLogCount?: number | null,
 *   storedCount?: number | null,
 *   lastSyncRetrieved?: number | null,
 * }} input
 * @returns {{ bypass: boolean, reason: string | null }}
 */
export function shouldBypassPollWatermark(input = {}) {
  const deviceLogCount = Number(input.deviceLogCount);
  const storedCount = Number(input.storedCount);
  const lastSyncRetrieved = Number(input.lastSyncRetrieved);

  if (
    Number.isInteger(deviceLogCount) &&
    deviceLogCount >= 0 &&
    Number.isInteger(storedCount) &&
    storedCount > 0 &&
    deviceLogCount < storedCount
  ) {
    return { bypass: true, reason: "device_log_count_below_stored_count" };
  }

  if (
    Number.isInteger(deviceLogCount) &&
    deviceLogCount >= 0 &&
    Number.isInteger(lastSyncRetrieved) &&
    lastSyncRetrieved > 0 &&
    deviceLogCount < lastSyncRetrieved
  ) {
    return { bypass: true, reason: "device_log_count_below_last_sync_retrieved" };
  }

  return { bypass: false, reason: null };
}

/**
 * Simulate crash-after-download recovery: watermark stays at last committed DB
 * punch; uncommitted downloaded punches remain candidates on the next poll.
 * @param {{
 *   committedWatermarkIso: string | null,
 *   downloadedRecords: Array<{ recordTime: string, deviceUserId?: string }>,
 *   overlapMs?: number,
 * }} input
 */
export function recoverCandidatesAfterCrashBeforeProcess(input) {
  return selectRecordsForPoll(
    input.downloadedRecords,
    input.committedWatermarkIso,
    input.overlapMs
  );
}
