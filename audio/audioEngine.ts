import { createAudioPlayer, AudioPlayer } from "expo-audio";
import { AppState } from "react-native";

/* ---------------- TYPES ---------------- */

type SoundName =
  | "win"
  | "lose"
  | "next"
  | "quiz"
  | "level"
  | "select"
  | "king"
  | "timer"
  | "timesup"
  | "spin"
  | "police";


type PlayerMap = Partial<Record<SoundName, AudioPlayer>>;
type SoundCategory = "ui" | "gameplay" | "background";

/* ---------------- CONFIG ---------------- */

// let DEBUG = __DEV__;

let DEBUG = false;

let isMutedState = false;
let exitLock = false;
let appStateSubscription: any = null;

const LOOPED_SOUNDS: SoundName[] = ["quiz", "timer"];
const SOUND_COOLDOWN = 120;

const CATEGORY_VOLUME: Record<SoundCategory, number> = {
  ui: 0.6,
  gameplay: 0.9,
  background: 0.3,
};

const QUIZ_DUCK_VOLUME = 0.1;

/* ---------------- ASSETS ---------------- */

const soundPaths: Record<SoundName, any> = {
  win: require("@/assets/audio/chorPolice/won.mp3"),
  next: require("@/assets/audio/chorPolice/round.mp3"),
  quiz: require("@/assets/audio/chorPolice/quiz.mp3"),
  level: require("@/assets/audio/chorPolice/level.mp3"),
  select: require("@/assets/audio/chorPolice/select.mp3"),
  king: require("@/assets/audio/maingame/king.mp3"),
  police: require("@/assets/audio/maingame/police.mp3"),
  timer: require("@/assets/audio/QuizScreen/timer.mp3"),
  timesup: require("@/assets/audio/QuizScreen/timesup.mp3"),
  lose: require("@/assets/audio/chorPolice/lose.mp3"),
  spin: require("@/assets/audio/chorPolice/round.mp3"),
};


/* ---------------- INTERNAL STATE ---------------- */

const players: PlayerMap = {};
const lastPlayed: Partial<Record<SoundName, number>> = {};

// BUG-FIX (P2): ducking used a bare counter incremented on EVERY sound but
// only decremented by an explicit stop(). One-shot SFX end on their own, so
// after the first effect the background music stayed at 10% volume until the
// next stopAll. Each ducking sound now holds a timed "duck lease" instead.
const duckLeases: Partial<Record<SoundName, ReturnType<typeof setTimeout> | true>> = {};
const DUCK_FALLBACK_MS = 1500;
const DUCK_MAX_MS = 6000;

/* ---------------- HELPERS ---------------- */

const log = (...args: any[]) => {
  if (DEBUG) console.log("🔊 [AudioEngine]", ...args);
};

const isReady = (p?: AudioPlayer): p is AudioPlayer =>
  !!p && typeof p.play === "function";

const hardStop = (p?: AudioPlayer) => {
  if (!isReady(p)) return;
  try {
    p.pause();
    p.seekTo(0);
    p.loop = false;
  } catch {}
};

const createIfMissing = (name: SoundName) => {
  if (!players[name]) {
    const path = soundPaths[name];
    if (!path) {
      log("Error: No sound path found for", name);
      return;
    }
    try {
      players[name] = createAudioPlayer(path);
      log("Created:", name);
    } catch (e) {
      log("Failed to create player for", name, e);
    }
  }
};

const applyQuizVolume = () => {
  const quiz = players["quiz"];
  if (!isReady(quiz)) return;
  const ducked = Object.keys(duckLeases).length > 0;
  try {
    quiz.volume = ducked ? QUIZ_DUCK_VOLUME : CATEGORY_VOLUME.background;
  } catch {}
};

const releaseDuck = (name: SoundName) => {
  const lease = duckLeases[name];
  if (lease === undefined) return;
  if (lease !== true) clearTimeout(lease);
  delete duckLeases[name];
  applyQuizVolume();
};

const releaseAllDucks = () => {
  (Object.keys(duckLeases) as SoundName[]).forEach((name) => {
    const lease = duckLeases[name];
    if (lease !== undefined && lease !== true) clearTimeout(lease);
    delete duckLeases[name];
  });
  applyQuizVolume();
};

/** Looped sounds duck until stopped; one-shots duck for their own duration. */
const duckQuiz = (name: SoundName, player: AudioPlayer, looped: boolean) => {
  const existing = duckLeases[name];
  if (existing !== undefined && existing !== true) clearTimeout(existing);

  if (looped) {
    duckLeases[name] = true;
  } else {
    const durationMs = Number.isFinite(player.duration) && player.duration > 0
      ? player.duration * 1000
      : DUCK_FALLBACK_MS;
    duckLeases[name] = setTimeout(
      () => releaseDuck(name),
      Math.min(DUCK_MAX_MS, Math.max(300, durationMs)),
    );
  }
  applyQuizVolume();
};

/* ---------------- ENGINE ---------------- */

export const AudioEngine = {
  /* ---------- GLOBAL LOAD ---------- */
  loadAll() {
    // This pre-creates the players for all sounds so there's no lag when playing
    (Object.keys(soundPaths) as SoundName[]).forEach((name) => {
      createIfMissing(name);
    });
    log("All sounds pre-loaded");
  },
  /* ---------- GLOBAL QUIZ ---------- */

  ensureQuizGlobal() {
    if (isMutedState || exitLock) return;

    createIfMissing("quiz");
    const player = players["quiz"];
    if (!isReady(player)) return;

    player.loop = true;
    player.volume = CATEGORY_VOLUME.background;
    player.play();

    log("Quiz started globally");
  },

  /* ---------- CONTROL ---------- */

  isMuted() {
    return isMutedState;
  },

  setExitLock(value: boolean) {
    exitLock = value;
  },

  setMuted(value: boolean) {
    isMutedState = value;

    if (value) {
      this.forceStopAll();
    } else {
      this.ensureQuizGlobal();
    }
  },

  /* ---------- PLAY ---------- */

  play(name: SoundName, category: SoundCategory = "ui") {
    if (isMutedState || exitLock) return;

    if (name === "quiz") {
      this.ensureQuizGlobal();
      return;
    }

    createIfMissing(name);

    const now = Date.now();
    if (lastPlayed[name] && now - lastPlayed[name]! < SOUND_COOLDOWN) return;

    lastPlayed[name] = now;

    const player = players[name];
    if (!isReady(player)) return;

    hardStop(player);

    const looped = LOOPED_SOUNDS.includes(name);
    player.loop = looped;
    player.volume = CATEGORY_VOLUME[category];

    duckQuiz(name, player, looped);

    player.play();
    log("Playing:", name);
  },

  /* ---------- STOP ---------- */

  stop(name: SoundName) {
    if (name === "quiz") return;

    const player = players[name];
    if (!isReady(player)) return;

    hardStop(player);
    releaseDuck(name);

    log("Stopped:", name);
  },

  stopAllExceptQuiz() {
    Object.keys(players).forEach((key) => {
      const name = key as SoundName;
      if (name === "quiz") return;

      hardStop(players[name]);
    });

    releaseAllDucks();

    log("Stopped all except quiz");
  },

  forceStopAll() {
    Object.keys(players).forEach((key) => {
      hardStop(players[key as SoundName]);
    });

    releaseAllDucks();
    log("Force stopped ALL sounds");
  },

  /* ---------- BACKGROUND ---------- */

  enableBackgroundProtection() {
    if (appStateSubscription) return;

    appStateSubscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") {
        this.stopAllExceptQuiz();
        // Battery: also pause the looping background track while backgrounded;
        // it is resumed by ensureQuizGlobal() when the app becomes active.
        const quiz = players["quiz"];
        if (isReady(quiz)) {
          try { quiz.pause(); } catch {}
        }
      } else {
        this.ensureQuizGlobal();
      }
    });
  },

  /** 🧹 MEMORY SAFETY: Unload all players and clear maps */
  unloadAll() {
    this.forceStopAll();
    Object.keys(players).forEach((key) => {
      // Release the native player — deleting the JS reference alone leaks it.
      try { players[key as SoundName]?.remove(); } catch {}
      delete players[key as SoundName];
    });
    if (appStateSubscription) {
      appStateSubscription.remove();
      appStateSubscription = null;
    }
    log("Unloaded all sounds and subscriptions");
  },
};
