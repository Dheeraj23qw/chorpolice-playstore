/**
 * --- CHOR POLICE RULES (pure) ---
 *
 * The single implementation of the Chor Police round rules, shared by:
 * - the LAN/host engine (`ChorPoliceEngine`) and its bots (`ChorPoliceBotBehavior`),
 * - the on-device offline engine (`useOfflineChorPolice`: Pass & Play and Quick Play).
 *
 * No React, Redux, storage or network imports. Every random choice takes an
 * injectable `rng` so the rules are deterministic under test.
 */

export const CP_ROLES = ["King", "Police", "Thief", "Advisor"] as const;
export type CPRole = (typeof CP_ROLES)[number];

export type Rng = () => number;

/** Fisher–Yates, in place. */
export const shuffleInPlace = <T>(arr: T[], rng: Rng = Math.random): T[] => {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
};

/**
 * Assigns the four roles to four seats. `isBot[i]` says whether seat i is a bot.
 *
 * - Any mix other than exactly one human: a uniform shuffle.
 * - Exactly one human (single player vs 3 bots): the human is Police exactly
 *   50% of the time. Otherwise the human gets King, Thief or Advisor (uniformly)
 *   and a random bot is Police.
 */
export const assignRoles = (isBot: boolean[], rng: Rng = Math.random): CPRole[] => {
  if (isBot.length !== 4) {
    throw new Error(`Chor Police needs exactly 4 players, got ${isBot.length}`);
  }

  const humanIndices = isBot.reduce<number[]>((acc, bot, i) => (bot ? acc : [...acc, i]), []);
  if (humanIndices.length !== 1) {
    return shuffleInPlace([...CP_ROLES], rng);
  }

  const humanIndex = humanIndices[0];
  const botIndices = [0, 1, 2, 3].filter((i) => i !== humanIndex);
  const otherRoles: CPRole[] = ["King", "Thief", "Advisor"];
  const roles = new Array<CPRole>(4);

  if (rng() < 0.5) {
    roles[humanIndex] = "Police";
    const rest = shuffleInPlace([...otherRoles], rng);
    botIndices.forEach((seat, k) => (roles[seat] = rest[k]));
  } else {
    const humanRole = otherRoles[Math.floor(rng() * otherRoles.length)];
    roles[humanIndex] = humanRole;
    const policeSeat = botIndices[Math.floor(rng() * botIndices.length)];
    roles[policeSeat] = "Police";
    const rest = shuffleInPlace(otherRoles.filter((r) => r !== humanRole), rng);
    botIndices.filter((s) => s !== policeSeat).forEach((seat, k) => (roles[seat] = rest[k]));
  }
  return roles;
};

export interface RoleIndices {
  kingIndex: number;
  policeIndex: number;
  thiefIndex: number;
  advisorIndex: number;
}

export const roleIndices = (roles: readonly string[]): RoleIndices => ({
  kingIndex: roles.indexOf("King"),
  policeIndex: roles.indexOf("Police"),
  thiefIndex: roles.indexOf("Thief"),
  advisorIndex: roles.indexOf("Advisor"),
});

export interface InvestigationTargetSpec {
  id: string;
  type: "THIEF" | "ADVISOR" | "JOKER";
  role: string;
  playerIndex: number | null;
}

/** The three mystery cards (Thief, Advisor, a fake Joker), in random order. */
export const buildInvestigationTargets = (
  thiefIndex: number | null,
  advisorIndex: number | null,
  rng: Rng = Math.random,
): InvestigationTargetSpec[] =>
  shuffleInPlace<InvestigationTargetSpec>(
    [
      { id: "target_thief", role: "Thief", type: "THIEF", playerIndex: thiefIndex },
      { id: "target_advisor", role: "Advisor", type: "ADVISOR", playerIndex: advisorIndex },
      { id: "target_joker", role: "Joker", type: "JOKER", playerIndex: null },
    ],
    rng,
  );

/**
 * Round points per role.
 * Caught:  King 1000, Advisor 800, Police 500, Thief 0.
 * Escaped: King 1000, Advisor 800, Police 0,   Thief 500.
 */
export const roundPointMap = (caughtThief: boolean): Record<CPRole, number> =>
  caughtThief
    ? { King: 1000, Advisor: 800, Police: 500, Thief: 0 }
    : { King: 1000, Advisor: 800, Police: 0, Thief: 500 };

/** Points for each seat, in seat order. */
export const scoreRound = (roles: readonly string[], caughtThief: boolean): number[] => {
  const map = roundPointMap(caughtThief);
  return roles.map((role) => map[role as CPRole] ?? 0);
};

/** A bot Police's guess: a uniform pick among the mystery cards. */
export const chooseBotPoliceGuess = <T extends { id: string }>(
  targets: readonly T[],
  rng: Rng = Math.random,
): { targetId: string; mysteryIndex: number } | null => {
  if (!targets || targets.length === 0) return null;
  const mysteryIndex = Math.floor(rng() * targets.length);
  return { targetId: targets[mysteryIndex].id, mysteryIndex };
};

/** A bot's natural "thinking" delay before guessing: 1.2–2.4 s. */
export const botThinkDelayMs = (rng: Rng = Math.random): number =>
  1200 + Math.floor(rng() * 1200);

export interface DealtRound extends RoleIndices {
  roles: CPRole[];
  investigationTargets: Array<{ id: string; role: string; playerIndex: number | null }>;
}

/** One round's deal: roles for the four seats plus the three mystery cards. */
export const dealRound = (isBot: boolean[], rng: Rng = Math.random): DealtRound => {
  const roles = assignRoles(isBot, rng);
  const idx = roleIndices(roles);
  return {
    roles,
    ...idx,
    investigationTargets: buildInvestigationTargets(idx.thiefIndex, idx.advisorIndex, rng).map(
      ({ id, role, playerIndex }) => ({ id, role, playerIndex }),
    ),
  };
};

/**
 * What a bot Police will do this turn, or null when the Police seat is human
 * (or there is nothing to guess).
 */
export const planBotPoliceGuess = (
  seats: ReadonlyArray<{ isBot?: boolean }>,
  policeIndex: number | null,
  targets: ReadonlyArray<{ id: string; playerIndex: number | null }>,
  rng: Rng = Math.random,
): { targetId: string; playerIndex: number | null; delayMs: number } | null => {
  if (policeIndex === null || !seats[policeIndex]?.isBot) return null;
  const pick = chooseBotPoliceGuess(targets, rng);
  if (!pick) return null;
  return {
    targetId: pick.targetId,
    playerIndex: targets[pick.mysteryIndex].playerIndex,
    delayMs: botThinkDelayMs(rng),
  };
};
