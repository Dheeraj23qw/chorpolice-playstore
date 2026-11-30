/**
 * --- QUICK PLAY (pure) ---
 *
 * Instant offline Chor Police: 1 human + 3 bots on this device.
 * No network, room, lobby, socket, wallet or settlement code may be reached from
 * here (enforced by quickPlayIsolation.test.ts).
 */
import type { OfflinePlayer } from "@/redux/reducers/offlineSessionSlice";
import { getBotName } from "@/utils/nameGenerator";
import { shuffleInPlace, type Rng } from "@/service/chorPoliceRules";

export const QUICK_PLAY_ROUNDS = 3;
export const QUICK_PLAY_NAME_MIN = 2;
export const QUICK_PLAY_NAME_MAX = 12;
export const QUICK_PLAY_HUMAN_ID = "qp_human";
const AVATAR_COUNT = 13;

/** Same character set as the lobby name field: letters, digits and spaces. */
export const sanitizeQuickPlayName = (raw: string): string =>
  raw.replace(/[^a-zA-Z0-9 ]/g, "").replace(/\s+/g, " ").slice(0, QUICK_PLAY_NAME_MAX);

export type NameValidation = { ok: true; name: string } | { ok: false; error: string };

export const validateQuickPlayName = (raw: string): NameValidation => {
  const name = sanitizeQuickPlayName(raw ?? "").trim();
  if (name.length === 0) return { ok: false, error: "Please enter your name." };
  if (name.length < QUICK_PLAY_NAME_MIN) {
    return { ok: false, error: `Name needs at least ${QUICK_PLAY_NAME_MIN} characters.` };
  }
  return { ok: true, name };
};

const pickBotNames = (humanName: string, rng: Rng): string[] => {
  const taken = new Set([humanName.trim().toLowerCase()]);
  const names: string[] = [];
  const start = Math.floor(rng() * 1000);
  for (let i = 0; names.length < 3 && i < 100; i++) {
    const candidate = getBotName(start + i);
    const key = candidate.toLowerCase();
    if (!taken.has(key)) {
      taken.add(key);
      names.push(candidate);
    }
  }
  while (names.length < 3) names.push(`Bot ${names.length + 1}`);
  return names;
};

/** Seat 0 is the human; seats 1–3 are bots with unique names and avatars. */
export const buildQuickPlayPlayers = (
  humanName: string,
  humanAvatarId: number,
  rng: Rng = Math.random,
): OfflinePlayer[] => {
  const avatar =
    Number.isInteger(humanAvatarId) && humanAvatarId >= 1 && humanAvatarId <= AVATAR_COUNT
      ? humanAvatarId
      : 1;
  const botAvatars = shuffleInPlace(
    Array.from({ length: AVATAR_COUNT }, (_, i) => i + 1).filter((id) => id !== avatar),
    rng,
  ).slice(0, 3);
  const botNames = pickBotNames(humanName, rng);

  return [
    { id: QUICK_PLAY_HUMAN_ID, name: humanName, avatarId: avatar, isBot: false },
    ...botNames.map((name, i) => ({
      id: `qp_bot_${i + 1}`,
      name,
      avatarId: botAvatars[i],
      isBot: true,
    })),
  ];
};

let matchCounter = 0;
export const createQuickPlayMatchId = (now: number = Date.now()): string =>
  `QP_${now}_${++matchCounter}`;

/**
 * Single-flight guard for the Start button: the first tap wins until
 * `release()` (called when Home regains focus or the start fails).
 */
export const createLaunchGuard = () => {
  let inFlight = false;
  return {
    tryAcquire: (): boolean => {
      if (inFlight) return false;
      inFlight = true;
      return true;
    },
    release: (): void => {
      inFlight = false;
    },
    isBusy: (): boolean => inFlight,
  };
};

/** Shared by the Home sheet: one launch at a time across the app. */
export const quickPlayLaunchGuard = createLaunchGuard();

/** Dev timing: Start tap → first gameplay frame. */
let startTappedAt: number | null = null;
export const markQuickPlayStart = (now: number = Date.now()) => {
  startTappedAt = now;
};
export const consumeQuickPlayStartDelta = (now: number = Date.now()): number | null => {
  if (startTappedAt === null) return null;
  const delta = now - startTappedAt;
  startTappedAt = null;
  return delta;
};
