import { computeMatchAwards } from "./matchAwards";

const round = (n: number, correct: boolean, guessedRole: string, roles: Record<string, string>) => ({
  round: n,
  correct,
  guessedRole,
  roles: Object.entries(roles).map(([playerId, role]) => ({ playerId, playerName: playerId.toUpperCase(), role })),
});

describe("computeMatchAwards", () => {
  const history = [
    round(1, true, "Thief", { a: "Police", b: "Thief", c: "King", d: "Advisor" }),
    round(2, false, "Joker", { b: "Police", a: "Thief", c: "King", d: "Advisor" }),
    round(3, true, "Thief", { a: "Police", d: "Thief", b: "King", c: "Advisor" }),
  ];

  it("awards detective, thief and joker titles from the round history", () => {
    const awards = computeMatchAwards(history);
    expect(awards.map((x) => [x.id, x.playerId])).toEqual([
      ["detective", "a"],
      ["thief", "a"],
      ["joker", "b"],
    ]);
    expect(awards[0].detail).toBe("Caught the thief 2 times");
  });

  it("is deterministic regardless of map insertion order (ties by player id)", () => {
    const tie = [
      round(1, true, "Thief", { z: "Police", y: "Thief", x: "King", w: "Advisor" }),
      round(2, true, "Thief", { y: "Police", z: "Thief", x: "King", w: "Advisor" }),
    ];
    expect(computeMatchAwards(tie)[0].playerId).toBe("y");
  });

  it("returns nothing for an empty match and at most 3 awards", () => {
    expect(computeMatchAwards([])).toEqual([]);
    expect(computeMatchAwards(history).length).toBeLessThanOrEqual(3);
  });
});
