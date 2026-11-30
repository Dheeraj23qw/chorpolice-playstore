/**
 * End-of-match awards — fun titles computed from the round history.
 * Pure + deterministic: every device holds the same history (built from the
 * host's ROUND_RESULT packets), so every player sees the same awards.
 */
import type { RoundOutcome } from "./ChorPoliceEngine";

export type MatchAward = {
  id: "detective" | "thief" | "joker" | "royal";
  emoji: string;
  title: string;
  playerId: string;
  playerName: string;
  detail: string;
};

type Tally = Map<string, { name: string; count: number }>;

const bump = (tally: Tally, playerId: string, name: string) => {
  const cur = tally.get(playerId) ?? { name, count: 0 };
  tally.set(playerId, { name: cur.name || name, count: cur.count + 1 });
};

/** Highest count; ties broken by player id for cross-device determinism. */
const top = (tally: Tally) => {
  let best: { playerId: string; name: string; count: number } | null = null;
  for (const [playerId, { name, count }] of tally) {
    if (
      !best ||
      count > best.count ||
      (count === best.count && playerId < best.playerId)
    ) {
      best = { playerId, name, count };
    }
  }
  return best;
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export const computeMatchAwards = (history: ReadonlyArray<RoundOutcome>): MatchAward[] => {
  const catches: Tally = new Map();
  const escapes: Tally = new Map();
  const jokerPicks: Tally = new Map();
  const crowns: Tally = new Map();

  for (const round of history) {
    const police = round.roles.find((r) => r.role === "Police");
    const thief = round.roles.find((r) => r.role === "Thief");
    const king = round.roles.find((r) => r.role === "King");
    if (police && round.correct) bump(catches, police.playerId, police.playerName);
    if (thief && !round.correct) bump(escapes, thief.playerId, thief.playerName);
    if (police && round.guessedRole === "Joker") bump(jokerPicks, police.playerId, police.playerName);
    if (king) bump(crowns, king.playerId, king.playerName);
  }

  const awards: MatchAward[] = [];
  const detective = top(catches);
  if (detective) {
    awards.push({
      id: "detective", emoji: "🕵️", title: "Sharpest Detective",
      playerId: detective.playerId, playerName: detective.name,
      detail: `Caught the thief ${plural(detective.count, "time")}`,
    });
  }
  const thief = top(escapes);
  if (thief) {
    awards.push({
      id: "thief", emoji: "🦹", title: "Master Thief",
      playerId: thief.playerId, playerName: thief.name,
      detail: `Escaped ${plural(thief.count, "time")}`,
    });
  }
  const joker = top(jokerPicks);
  if (joker) {
    awards.push({
      id: "joker", emoji: "🃏", title: "Fooled by the Joker",
      playerId: joker.playerId, playerName: joker.name,
      detail: `Picked the Joker ${plural(joker.count, "time")}`,
    });
  }
  const royal = top(crowns);
  if (royal && royal.count >= 2) {
    awards.push({
      id: "royal", emoji: "👑", title: "Born Royalty",
      playerId: royal.playerId, playerName: royal.name,
      detail: `Crowned King ${plural(royal.count, "time")}`,
    });
  }
  return awards.slice(0, 3);
};
