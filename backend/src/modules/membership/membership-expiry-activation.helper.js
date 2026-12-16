/**
 * Pure helpers for membership status sync activation decisions.
 * Prevents dual ACTIVE when an early renewal left a previous row EXPIRED
 * while its expiryDate is still in the future.
 */

/**
 * Filter activation candidates so we never create a second ACTIVE membership.
 *
 * @param {Array<{ id: string, memberId: string, status?: string }>} candidates
 *   Rows with status EXPIRED|PENDING and expiryDate >= startOfToday
 * @param {Set<string>|string[]} membersWithActive
 *   Member IDs that already have at least one ACTIVE membership
 * @returns {typeof candidates}
 */
export function filterActivationCandidates(candidates, membersWithActive) {
  const blocked =
    membersWithActive instanceof Set
      ? membersWithActive
      : new Set(membersWithActive || []);
  return (candidates || []).filter((row) => {
    if (!row?.memberId) return false;
    return !blocked.has(row.memberId);
  });
}
