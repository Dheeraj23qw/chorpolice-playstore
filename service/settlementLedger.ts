/**
 * Idempotent coin-settlement ledger: guarantees each match is settled at most
 * once on this device. Pure module (no RN/Redux imports) so it is unit-tested.
 *
 * BUG-25: the ledger used to grow by one record per match for the whole process
 * lifetime. Pruning rules preserve financial correctness:
 *  - UNSETTLED records are never removed;
 *  - records for protected match ids (the current/active match) are never removed;
 *  - only the OLDEST settled records beyond `maxRecords` are dropped.
 * Settlement additionally only applies to the current match (see
 * `shouldApplyDismissalSettlement`), so a pruned old record can never be
 * re-settled by a late packet.
 */

export interface SettlementRecord {
  settled: boolean;
  settlementType: "completed" | "dismissed_reconnect_failed";
  faultyPlayerId?: string;
  refundedPlayerIds: string[];
  penalizedPlayerIds: string[];
}

export type SettlementLedger = Record<string, SettlementRecord>;

export const MAX_SETTLEMENT_RECORDS = 32;

export const pruneSettlementLedger = (
  ledger: SettlementLedger,
  protectMatchIds: ReadonlyArray<string | null | undefined>,
  maxRecords: number = MAX_SETTLEMENT_RECORDS,
): string[] => {
  const ids = Object.keys(ledger); // insertion order = oldest first
  let excess = ids.length - maxRecords;
  const removed: string[] = [];
  for (const id of ids) {
    if (excess <= 0) break;
    const record = ledger[id];
    if (!record?.settled) continue; // never drop unsettled
    if (protectMatchIds.includes(id)) continue; // never drop the active match
    delete ledger[id];
    removed.push(id);
    excess -= 1;
  }
  return removed;
};

/**
 * A dismissal may only move coins for the match this device is currently in,
 * and only once. Stale/duplicate packets for older matches are ignored.
 */
export const shouldApplyDismissalSettlement = (
  ledger: SettlementLedger,
  packetMatchId: string | null | undefined,
  currentMatchId: string | null | undefined,
): boolean => {
  if (!packetMatchId) return false;
  if (ledger[packetMatchId]?.settled) return false;
  if (currentMatchId && currentMatchId !== packetMatchId) return false;
  return true;
};
