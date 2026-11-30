import {
  QUICK_PLAY_HUMAN_ID,
  QUICK_PLAY_NAME_MAX,
  QUICK_PLAY_ROUNDS,
  buildQuickPlayPlayers,
  consumeQuickPlayStartDelta,
  createLaunchGuard,
  createQuickPlayMatchId,
  markQuickPlayStart,
  sanitizeQuickPlayName,
  validateQuickPlayName,
} from "./quickPlay";
import { dealRound, planBotPoliceGuess, scoreRound } from "@/service/chorPoliceRules";
import { createGenerationGuard } from "@/utils/generationGuard";
import { loadUsername, saveUsername } from "@/storage/userStorage";

describe("Quick Play name", () => {
  it("rejects empty and whitespace-only names", () => {
    expect(validateQuickPlayName("")).toEqual({ ok: false, error: expect.any(String) });
    expect(validateQuickPlayName("    ").ok).toBe(false);
  });

  it("rejects names that are too short", () => {
    expect(validateQuickPlayName("A").ok).toBe(false);
    expect(validateQuickPlayName("Al")).toEqual({ ok: true, name: "Al" });
  });

  it("caps the length and strips characters the lobby also rejects", () => {
    const long = "Abcdefghijklmnopqrstuvwxyz";
    const res = validateQuickPlayName(long);
    expect(res.ok && res.name.length).toBe(QUICK_PLAY_NAME_MAX);
    expect(sanitizeQuickPlayName("Ra<b>hul!!  K")).toBe("Rabhul K");
    expect(validateQuickPlayName("  Rahul  ")).toEqual({ ok: true, name: "Rahul" });
  });

  it("persists through the existing user storage and is reused", () => {
    saveUsername("Rahul");
    expect(loadUsername()).toBe("Rahul");
    // A later launch reads the same key and does not regenerate a default.
    expect(loadUsername()).toBe("Rahul");
    saveUsername("Dheeraj"); // changing the name
    expect(loadUsername()).toBe("Dheeraj");
  });
});

describe("Quick Play roster: 1 human + 3 bots", () => {
  it("seats the human at 0 and three bots with unique ids, names and avatars", () => {
    for (let i = 0; i < 200; i++) {
      const players = buildQuickPlayPlayers("Rahul", 5);
      expect(players).toHaveLength(4);
      expect(players[0]).toEqual({ id: QUICK_PLAY_HUMAN_ID, name: "Rahul", avatarId: 5, isBot: false });
      expect(players.slice(1).every((p) => p.isBot)).toBe(true);
      expect(new Set(players.map((p) => p.id)).size).toBe(4);
      expect(new Set(players.map((p) => p.name.toLowerCase())).size).toBe(4);
      expect(new Set(players.map((p) => p.avatarId)).size).toBe(4);
      players.forEach((p) => expect(p.avatarId).toBeGreaterThanOrEqual(1));
    }
  });

  it("never gives a bot the human's name", () => {
    // "Niraj" is the first fallback bot name.
    for (let i = 0; i < 100; i++) {
      const names = buildQuickPlayPlayers("niraj", 1).slice(1).map((p) => p.name.toLowerCase());
      expect(names).not.toContain("niraj");
    }
  });

  it("falls back to a valid avatar when the saved one is out of range", () => {
    expect(buildQuickPlayPlayers("Rahul", 99)[0].avatarId).toBe(1);
  });
});

describe("Repeated Start taps", () => {
  it("only the first tap launches until the guard is released", () => {
    const guard = createLaunchGuard();
    const launches: number[] = [];
    const tap = () => {
      if (guard.tryAcquire()) launches.push(launches.length);
    };
    tap();
    tap();
    tap();
    expect(launches).toHaveLength(1);
    guard.release(); // back on Home
    tap();
    expect(launches).toHaveLength(2);
  });

  it("every start gets a distinct match id, even within the same millisecond", () => {
    expect(createQuickPlayMatchId(1000)).not.toBe(createQuickPlayMatchId(1000));
  });

  it("measures Start tap → first frame once", () => {
    markQuickPlayStart(1000);
    expect(consumeQuickPlayStartDelta(1120)).toBe(120);
    expect(consumeQuickPlayStartDelta(2000)).toBeNull();
  });
});

describe("A full offline match with the engine's rules", () => {
  /** Mirrors useOfflineChorPolice: deal → (bot or human) guess → score, per round. */
  const playMatch = () => {
    const players = buildQuickPlayPlayers("Rahul", 3);
    const isBot = players.map((p) => !!p.isBot);
    const scores = [0, 0, 0, 0];
    let botGuesses = 0;
    let rounds = 0;
    for (let round = 1; round <= QUICK_PLAY_ROUNDS; round++) {
      const deal = dealRound(isBot);
      const plan = planBotPoliceGuess(players, deal.policeIndex, deal.investigationTargets);
      const targetId = plan ? plan.targetId : deal.investigationTargets[0].id; // human taps a card
      if (plan) botGuesses++;
      const target = deal.investigationTargets.find((t) => t.id === targetId)!;
      const points = scoreRound(deal.roles, target.role === "Thief");
      points.forEach((p, i) => (scores[i] += p));
      rounds++;
    }
    return { scores, rounds, botGuesses };
  };

  it("terminates after exactly the configured rounds with valid totals", () => {
    for (let i = 0; i < 200; i++) {
      const { scores, rounds } = playMatch();
      expect(rounds).toBe(QUICK_PLAY_ROUNDS);
      // Each round pays exactly 1000 + 800 + 500 in total.
      expect(scores.reduce((a, b) => a + b, 0)).toBe(2300 * QUICK_PLAY_ROUNDS);
    }
  });

  it("bots take the Police turn in some rounds and the human in others", () => {
    let botRounds = 0;
    for (let i = 0; i < 200; i++) botRounds += playMatch().botGuesses;
    const share = botRounds / (200 * QUICK_PLAY_ROUNDS);
    expect(share).toBeGreaterThan(0.35);
    expect(share).toBeLessThan(0.65);
  });
});

describe("Rematch isolation: stale timers cannot touch the new match", () => {
  it("a callback armed in the old match is a no-op after rematch", () => {
    jest.useFakeTimers();
    const guard = createGenerationGuard();
    let scores = [0, 0, 0, 0];
    guard.next(); // match 1
    // Bot guess / reveal timer armed during match 1…
    setTimeout(guard.bind(() => (scores = scores.map((s) => s + 1000))), 2000);
    // …player taps Rematch before it fires.
    guard.next();
    scores = [0, 0, 0, 0];
    jest.advanceTimersByTime(5000);
    expect(scores).toEqual([0, 0, 0, 0]);

    // Timers armed in the new match still work.
    setTimeout(guard.bind(() => (scores = [1, 1, 1, 1])), 100);
    jest.advanceTimersByTime(100);
    expect(scores).toEqual([1, 1, 1, 1]);
    jest.useRealTimers();
  });
});
