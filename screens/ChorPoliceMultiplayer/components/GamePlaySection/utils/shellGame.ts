/**
 * SHELL GAME — the police's investigation shuffle.
 *
 * Previously the 3 mystery cards stayed face-down and every shuffle path
 * returned each card to its own slot, so the police's pick was pure 1-in-3
 * luck. Now:
 *   1. PEEK      — the cards are shown face-up (Thief / Advisor / Joker);
 *   2. COVER     — they flip face-down;
 *   3. SWAPS     — pairs of cards swap places, faster and more often every round;
 *   4. the police must track where the Thief ended up.
 *
 * Determinism (multiplayer): every phone runs this animation locally. The swap
 * sequence is derived ONLY from the round number and the host's target order
 * (identical on every device), so all players see the same shuffle and the
 * same final positions. The host still evaluates guesses by target id, so the
 * outcome never depends on animation timing.
 *
 * Must fit inside CP_FLOW_TIMINGS.MYSTERY_SHUFFLE_DURATION_MS (4000 ms).
 */

export type ShufflePlan = {
  /** Number of swaps this round (escalates with the round). */
  swaps: number;
  /** Time the cards stay face-up before flipping down (ms). */
  peekMs: number;
  /** Time for the cover flip before the first swap (ms). */
  coverMs: number;
  /** Time per swap step (ms) — shorter in later rounds. */
  swapMs: number;
  /**
   * slotsByStep[s][cardIdx] = board slot (0..2) of card `cardIdx` after step s.
   * Step 0 = peek, step 1 = covered (both at home); step 1 + k = after swap k.
   */
  slotsByStep: number[][];
  /** Final resting slot per card (= last step). */
  finalSlots: number[];
  /** The last step index (rest state outside the shuffle phase). */
  lastStep: number;
};

export const SHUFFLE_WINDOW_MS = 4000;
const PEEK_MS = 1100;
const COVER_MS = 350;
const SETTLE_MS = 350;

/** Swaps per round: gentle start, then faster and more of them. */
export const swapsForRound = (round: number): number => {
  if (round <= 1) return 3;
  if (round === 2) return 4;
  if (round === 3) return 5;
  return 6;
};

const PAIRS: ReadonlyArray<readonly [number, number]> = [
  [0, 1],
  [1, 2],
  [0, 2],
];

const hashString = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
};

/** Small deterministic PRNG (mulberry32). */
const prng = (seed: number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

export const buildShufflePlan = (
  round: number,
  targetIds: ReadonlyArray<string>,
): ShufflePlan => {
  const swaps = swapsForRound(round);
  const swapMs = Math.floor(
    (SHUFFLE_WINDOW_MS - PEEK_MS - COVER_MS - SETTLE_MS) / swaps,
  );
  const next = prng(hashString(`${round}|${targetIds.join(",")}`));

  const home = [0, 1, 2];
  const slotsByStep: number[][] = [home.slice(), home.slice()];
  let current = home.slice();
  let lastPair = -1;

  for (let k = 0; k < swaps; k += 1) {
    // Never repeat the same pair twice in a row (looks like a no-op).
    let pairIdx = Math.floor(next() * PAIRS.length);
    if (pairIdx === lastPair) pairIdx = (pairIdx + 1) % PAIRS.length;
    lastPair = pairIdx;
    const [slotA, slotB] = PAIRS[pairIdx];
    current = current.map((slot) =>
      slot === slotA ? slotB : slot === slotB ? slotA : slot,
    );
    slotsByStep.push(current.slice());
  }

  return {
    swaps,
    peekMs: PEEK_MS,
    coverMs: COVER_MS,
    swapMs,
    slotsByStep,
    finalSlots: current.slice(),
    lastStep: slotsByStep.length - 1,
  };
};

/** Which cards are moving at a given step (for z-order / tilt). */
export const movingCardsAtStep = (plan: ShufflePlan, step: number): Set<number> => {
  const moving = new Set<number>();
  if (step < 2 || step > plan.lastStep) return moving;
  const before = plan.slotsByStep[step - 1];
  const after = plan.slotsByStep[step];
  after.forEach((slot, idx) => {
    if (slot !== before[idx]) moving.add(idx);
  });
  return moving;
};
