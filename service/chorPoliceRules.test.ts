import {
  CP_ROLES,
  assignRoles,
  botThinkDelayMs,
  buildInvestigationTargets,
  chooseBotPoliceGuess,
  dealRound,
  planBotPoliceGuess,
  roleIndices,
  scoreRound,
} from "./chorPoliceRules";

/** Deterministic PRNG (mulberry32) so distribution checks are stable. */
const seeded = (seed: number) => () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const QUICK_PLAY_SEATS = [false, true, true, true]; // human at seat 0

describe("assignRoles: four valid roles", () => {
  it.each([
    ["Pass & Play (4 humans)", [false, false, false, false]],
    ["Quick Play (1 human, 3 bots)", QUICK_PLAY_SEATS],
    ["human in a non-zero seat", [true, true, false, true]],
    ["2 humans, 2 bots", [false, true, false, true]],
  ])("%s: every deal is a permutation of King/Advisor/Police/Thief", (_label, seats) => {
    const rng = seeded(7);
    for (let i = 0; i < 2000; i++) {
      const roles = assignRoles(seats as boolean[], rng);
      expect(roles).toHaveLength(4);
      expect([...roles].sort()).toEqual([...CP_ROLES].sort());
    }
  });

  it("rejects a roster that is not exactly 4 seats", () => {
    expect(() => assignRoles([false, true, true])).toThrow();
  });

  it("single-player rule: the human is Police ~50%, King/Thief/Advisor ~1/6 each", () => {
    const rng = seeded(42);
    const N = 20000;
    const humanRoles: Record<string, number> = {};
    for (let i = 0; i < N; i++) {
      const r = assignRoles(QUICK_PLAY_SEATS, rng)[0];
      humanRoles[r] = (humanRoles[r] ?? 0) + 1;
    }
    expect(humanRoles.Police / N).toBeCloseTo(0.5, 1);
    for (const role of ["King", "Thief", "Advisor"]) {
      expect(humanRoles[role] / N).toBeCloseTo(1 / 6, 1);
    }
  });

  it("single-player rule keeps the human in their own seat when it is not seat 0", () => {
    const rng = seeded(3);
    let humanPolice = 0;
    const N = 10000;
    for (let i = 0; i < N; i++) {
      if (assignRoles([true, true, false, true], rng)[2] === "Police") humanPolice++;
    }
    expect(humanPolice / N).toBeCloseTo(0.5, 1);
  });
});

describe("investigation targets and scoring", () => {
  it("builds exactly Thief, Advisor and Joker, pointing at the right seats", () => {
    const targets = buildInvestigationTargets(2, 3, seeded(1));
    expect(targets.map((t) => t.id).sort()).toEqual(["target_advisor", "target_joker", "target_thief"]);
    expect(targets.find((t) => t.role === "Thief")!.playerIndex).toBe(2);
    expect(targets.find((t) => t.role === "Advisor")!.playerIndex).toBe(3);
    expect(targets.find((t) => t.role === "Joker")!.playerIndex).toBeNull();
  });

  it("scores King 1000 / Advisor 800 and swaps the 500 between Police and Thief", () => {
    const roles = ["Police", "King", "Thief", "Advisor"];
    expect(scoreRound(roles, true)).toEqual([500, 1000, 0, 800]);
    expect(scoreRound(roles, false)).toEqual([0, 1000, 500, 800]);
  });

  it("dealRound is self-consistent", () => {
    const rng = seeded(9);
    for (let i = 0; i < 500; i++) {
      const d = dealRound(QUICK_PLAY_SEATS, rng);
      expect(roleIndices(d.roles)).toEqual({
        kingIndex: d.kingIndex,
        policeIndex: d.policeIndex,
        thiefIndex: d.thiefIndex,
        advisorIndex: d.advisorIndex,
      });
      const thief = d.investigationTargets.find((t) => t.role === "Thief")!;
      expect(thief.playerIndex).toBe(d.thiefIndex);
    }
  });
});

describe("bot decisions", () => {
  it("a bot Police always picks one of the three mystery cards", () => {
    const rng = seeded(5);
    const targets = buildInvestigationTargets(1, 2, rng);
    const seen = new Set<string>();
    for (let i = 0; i < 300; i++) {
      const pick = chooseBotPoliceGuess(targets, rng)!;
      expect(targets[pick.mysteryIndex].id).toBe(pick.targetId);
      seen.add(pick.targetId);
    }
    expect(seen.size).toBe(3);
    expect(chooseBotPoliceGuess([], rng)).toBeNull();
  });

  it("thinks for 1.2–2.4 s, like the multiplayer bots", () => {
    expect(botThinkDelayMs(() => 0)).toBe(1200);
    expect(botThinkDelayMs(() => 0.999999)).toBeLessThan(2400);
  });

  it("plans a guess only when the Police seat is a bot", () => {
    const seats = [{ isBot: false }, { isBot: true }, { isBot: true }, { isBot: true }];
    const targets = buildInvestigationTargets(2, 3, seeded(2));
    expect(planBotPoliceGuess(seats, 0, targets)).toBeNull(); // human Police
    expect(planBotPoliceGuess(seats, null, targets)).toBeNull();
    const plan = planBotPoliceGuess(seats, 1, targets, seeded(4))!;
    const target = targets.find((t) => t.id === plan.targetId)!;
    expect(plan.playerIndex).toBe(target.playerIndex);
    expect(plan.delayMs).toBeGreaterThanOrEqual(1200);
  });
});
