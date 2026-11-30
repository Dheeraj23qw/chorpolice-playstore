import { buildShufflePlan, movingCardsAtStep, SHUFFLE_WINDOW_MS, swapsForRound } from "./shellGame";

const IDS = ["target_advisor", "target_joker", "target_thief"];

describe("shell game shuffle plan", () => {
  it("is deterministic for the same round + target order (multiplayer sync)", () => {
    expect(buildShufflePlan(2, IDS)).toEqual(buildShufflePlan(2, IDS));
  });

  it("differs between rounds / target orders", () => {
    const plans = [1, 2, 3, 4].map((r) => JSON.stringify(buildShufflePlan(r, IDS).slotsByStep));
    expect(new Set(plans).size).toBeGreaterThan(1);
  });

  it("escalates: more swaps and faster swaps in later rounds", () => {
    expect(swapsForRound(1)).toBeLessThan(swapsForRound(3));
    expect(buildShufflePlan(1, IDS).swapMs).toBeGreaterThan(buildShufflePlan(4, IDS).swapMs);
  });

  it("every step is a valid permutation and each swap moves exactly two cards", () => {
    for (let round = 1; round <= 6; round += 1) {
      const plan = buildShufflePlan(round, IDS);
      plan.slotsByStep.forEach((slots) => expect([...slots].sort()).toEqual([0, 1, 2]));
      for (let step = 2; step <= plan.lastStep; step += 1) {
        expect(movingCardsAtStep(plan, step).size).toBe(2);
      }
      expect(plan.finalSlots).toEqual(plan.slotsByStep[plan.lastStep]);
    }
  });

  it("starts at home for the peek and cover steps", () => {
    const plan = buildShufflePlan(1, IDS);
    expect(plan.slotsByStep[0]).toEqual([0, 1, 2]);
    expect(plan.slotsByStep[1]).toEqual([0, 1, 2]);
  });

  it("fits inside the 4 s shuffle window on every round", () => {
    for (let round = 1; round <= 10; round += 1) {
      const p = buildShufflePlan(round, IDS);
      expect(p.peekMs + p.coverMs + p.swaps * p.swapMs).toBeLessThanOrEqual(SHUFFLE_WINDOW_MS);
    }
  });

  it("ends somewhere other than home in most rounds (tracking matters)", () => {
    const moved = Array.from({ length: 40 }, (_, i) =>
      buildShufflePlan((i % 6) + 1, [IDS[i % 3], IDS[(i + 1) % 3], IDS[(i + 2) % 3]]),
    ).filter((p) => p.finalSlots.join() !== "0,1,2").length;
    expect(moved).toBeGreaterThan(25);
  });
});
