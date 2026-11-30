import {
  pruneSettlementLedger,
  shouldApplyDismissalSettlement,
  type SettlementLedger,
  type SettlementRecord,
} from "./settlementLedger";

const rec = (settled = true): SettlementRecord => ({
  settled,
  settlementType: "completed",
  refundedPlayerIds: [],
  penalizedPlayerIds: [],
});

describe("BUG-25 pruneSettlementLedger", () => {
  it("drops only the oldest settled records beyond the cap", () => {
    const ledger: SettlementLedger = {};
    for (let i = 0; i < 5; i++) ledger[`M${i}`] = rec();
    expect(pruneSettlementLedger(ledger, [], 3)).toEqual(["M0", "M1"]);
    expect(Object.keys(ledger)).toEqual(["M2", "M3", "M4"]);
  });

  it("never removes unsettled records or protected (active) matches", () => {
    const ledger: SettlementLedger = { OLD_UNSETTLED: rec(false), ACTIVE: rec(), M1: rec(), M2: rec() };
    pruneSettlementLedger(ledger, ["ACTIVE"], 1);
    expect(ledger).toHaveProperty("OLD_UNSETTLED");
    expect(ledger).toHaveProperty("ACTIVE");
  });
});

describe("shouldApplyDismissalSettlement (financial idempotency)", () => {
  it("settles the current match exactly once", () => {
    const ledger: SettlementLedger = {};
    expect(shouldApplyDismissalSettlement(ledger, "CP_1", "CP_1")).toBe(true);
    ledger.CP_1 = rec();
    expect(shouldApplyDismissalSettlement(ledger, "CP_1", "CP_1")).toBe(false);
  });

  it("ignores late packets for an older match", () => {
    expect(shouldApplyDismissalSettlement({}, "CP_OLD", "CP_NEW")).toBe(false);
  });

  it("requires a match id", () => {
    expect(shouldApplyDismissalSettlement({}, null, "CP_1")).toBe(false);
  });
});
