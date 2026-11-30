import { useState, useCallback, useEffect, useMemo, useRef } from "react";
import { useSelector } from "react-redux";
import type { RootState } from "@/redux/store";
import {
  OfflinePlayer,
  OfflineMode,
  selectActiveOfflinePlayers,
  selectActiveOfflineRounds,
  selectOfflineMode,
  selectQuickPlayMatchId,
} from "@/redux/reducers/offlineSessionSlice";
import { AudioEngine } from "@/audio/audioEngine";
import { CP_FLOW_TIMINGS } from "@/constants/cpFlowTimings";
import { dealRound, planBotPoliceGuess, scoreRound } from "@/service/chorPoliceRules";
import { createGenerationGuard } from "@/utils/generationGuard";

export type OfflineGamePhase = "idle" | "dealing" | "public_reveal" | "investigation_shuffle" | "police_turn" | "result";

export interface InvestigationTarget {
  id: string;
  role: string;
  playerIndex: number | null; // null for fake Joker
}

export interface RoundResult {
  winner: "police" | "thief";
  points: number[];
}

export interface OfflineGameContext {
  players: OfflinePlayer[];
  mode: OfflineMode;
  isQuickPlay: boolean;
  /** False while a bot is Police: the human cannot tap the mystery cards. */
  canHumanGuess: boolean;
  phase: OfflineGamePhase;
  roles: string[];
  clickedIndex: number | null;
  clickedTargetId: string | null;
  policeIndex: number | null;
  kingIndex: number | null;
  thiefIndex: number | null;
  advisorIndex: number | null;
  investigationTargets: InvestigationTarget[];
  mysteryRevealStep: number;
  scores: number[];
  result: RoundResult | null;
  currentRound: number;
  totalRounds: number;
  handlePlay: () => void;
  setPhase: (phase: OfflineGamePhase) => void;
  handlePoliceGuess: (targetId: string, playerIndex: number | null) => void;
  resetGame: () => void;
  nextRound: () => void;
}

const ALL_HUMAN = [false, false, false, false];

export const useOfflineChorPolice = (): OfflineGameContext => {
  const players = useSelector((state: RootState) => selectActiveOfflinePlayers(state));
  const totalRounds = useSelector((state: RootState) => selectActiveOfflineRounds(state));
  const mode = useSelector((state: RootState) => selectOfflineMode(state));
  const matchId = useSelector((state: RootState) => selectQuickPlayMatchId(state));
  const isQuickPlay = mode === "quick_play";

  const [phase, setPhase] = useState<OfflineGamePhase>("idle");
  const [currentRound, setCurrentRound] = useState(1);
  const [roles, setRoles] = useState<string[]>([]);
  const [clickedIndex, setClickedIndex] = useState<number | null>(null);
  const [clickedTargetId, setClickedTargetId] = useState<string | null>(null);
  const [scores, setScores] = useState<number[]>([0, 0, 0, 0]);
  const [policeIndex, setPoliceIndex] = useState<number | null>(null);
  const [kingIndex, setKingIndex] = useState<number | null>(null);
  const [thiefIndex, setThiefIndex] = useState<number | null>(null);
  const [advisorIndex, setAdvisorIndex] = useState<number | null>(null);
  const [investigationTargets, setInvestigationTargets] = useState<InvestigationTarget[]>([]);
  const [mysteryRevealStep, setMysteryRevealStep] = useState(0);
  const [result, setResult] = useState<RoundResult | null>(null);
  const revealTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const botTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  /** Bumped on every new round / match: callbacks from an older one are ignored. */
  const guardRef = useRef<ReturnType<typeof createGenerationGuard> | null>(null);
  if (!guardRef.current) guardRef.current = createGenerationGuard();
  const guard = guardRef.current;
  const playersRef = useRef(players);
  playersRef.current = players;

  const clearTimers = useCallback(() => {
    if (revealTimeoutRef.current) {
      clearTimeout(revealTimeoutRef.current);
      revealTimeoutRef.current = null;
    }
    if (botTimeoutRef.current) {
      clearTimeout(botTimeoutRef.current);
      botTimeoutRef.current = null;
    }
  }, []);

  useEffect(() => clearTimers, [clearTimers]);

  const initRoles = useCallback(() => {
    clearTimers();
    guard.next();

    // Shared rules: uniform for Pass & Play; 1 human + 3 bots uses the
    // single-player rule (human is Police exactly 50% of the time).
    const seats = playersRef.current;
    const deal = dealRound(seats.length === 4 ? seats.map((p) => !!p.isBot) : ALL_HUMAN);

    setRoles(deal.roles);
    setPoliceIndex(deal.policeIndex);
    setKingIndex(deal.kingIndex);
    setThiefIndex(deal.thiefIndex);
    setAdvisorIndex(deal.advisorIndex);
    setInvestigationTargets(deal.investigationTargets);

    setClickedIndex(null);
    setClickedTargetId(null);
    setResult(null);
    setMysteryRevealStep(0);
  }, [clearTimers, guard]);

  const resetGame = useCallback(() => {
    initRoles();
    setPhase("idle");
    setCurrentRound(1);
    setScores([0, 0, 0, 0]);
  }, [initRoles]);

  // Mount, and every new Quick Play match (start / rematch): a completely fresh
  // match. Pass & Play has matchId null, so this runs once on mount.
  useEffect(() => {
    resetGame();
  }, [matchId, resetGame]);

  const handlePlay = useCallback(() => {
    if (phase !== "idle") return;
    setPhase("dealing");
  }, [phase]);

  // Quick Play: no "pass the phone" pause; each round deals immediately.
  useEffect(() => {
    if (isQuickPlay && phase === "idle" && roles.length === 4) {
      setPhase("dealing");
    }
  }, [isQuickPlay, phase, roles]);

  const policeIsBot = policeIndex !== null && !!players[policeIndex]?.isBot;
  const canHumanGuess = !policeIsBot;

  const submitGuess = useCallback((targetId: string, playerIndex: number | null) => {
    if (phase !== "police_turn" || clickedTargetId !== null) return;

    const target = investigationTargets.find(t => t.id === targetId);
    if (!target) return;

    if (revealTimeoutRef.current) {
      clearTimeout(revealTimeoutRef.current);
      revealTimeoutRef.current = null;
    }

    setClickedTargetId(targetId);
    setClickedIndex(playerIndex);

    const isCorrect = target.role === "Thief";
    const winner = isCorrect ? "police" : "thief";
    const roundPoints = scoreRound(roles, isCorrect);

    // Smash-out reveal sequence — identical to multiplayer:
    //   step 1 — board freezes; the 2 unselected cards smash off the phone.
    //   step 2 — the selected card travels to the center.
    //   step 3 — the selected card flips.
    //   then the result cinematic starts.
    setMysteryRevealStep(1);

    const T_RISE = CP_FLOW_TIMINGS.MYSTERY_FREEZE_MS;
    revealTimeoutRef.current = setTimeout(guard.bind(() => {
      setMysteryRevealStep(2);
      revealTimeoutRef.current = setTimeout(guard.bind(() => {
        setMysteryRevealStep(3);
        AudioEngine.play("select", "ui");
        revealTimeoutRef.current = setTimeout(guard.bind(() => {
          setResult({ winner, points: roundPoints });
          setScores(prev => prev.map((s, i) => s + (roundPoints[i] ?? 0)));
          setMysteryRevealStep(0);
          setPhase("result");
          revealTimeoutRef.current = null;
        }), CP_FLOW_TIMINGS.CARD_FLIP_DURATION_MS);
      }), CP_FLOW_TIMINGS.MYSTERY_RISE_MS + CP_FLOW_TIMINGS.MYSTERY_CENTER_HOLD_MS);
    }), T_RISE);
  }, [phase, clickedTargetId, investigationTargets, roles, guard]);

  /** Tap from the UI: only the human Police may guess. */
  const handlePoliceGuess = useCallback((targetId: string, playerIndex: number | null) => {
    if (!canHumanGuess) return;
    submitGuess(targetId, playerIndex);
  }, [canHumanGuess, submitGuess]);

  const submitGuessRef = useRef(submitGuess);
  submitGuessRef.current = submitGuess;

  // Bot Police: same decision rule and thinking delay as multiplayer bots.
  useEffect(() => {
    if (phase !== "police_turn") return;
    const plan = planBotPoliceGuess(playersRef.current, policeIndex, investigationTargets);
    if (!plan) return;

    botTimeoutRef.current = setTimeout(guard.bind(() => {
      botTimeoutRef.current = null;
      submitGuessRef.current(plan.targetId, plan.playerIndex);
    }), plan.delayMs);

    return () => {
      if (botTimeoutRef.current) {
        clearTimeout(botTimeoutRef.current);
        botTimeoutRef.current = null;
      }
    };
  }, [phase, policeIndex, investigationTargets, guard]);

  const nextRound = useCallback(() => {
    clearTimers();

    if (currentRound < totalRounds) {
      setCurrentRound(prev => prev + 1);
      initRoles();
      setPhase("idle");
    }
  }, [currentRound, totalRounds, initRoles, clearTimers]);

  return useMemo(() => ({
    players,
    mode,
    isQuickPlay,
    canHumanGuess,
    phase,
    roles,
    clickedIndex,
    clickedTargetId,
    policeIndex,
    kingIndex,
    thiefIndex,
    advisorIndex,
    investigationTargets,
    mysteryRevealStep,
    scores,
    result,
    currentRound,
    totalRounds,
    handlePlay,
    setPhase,
    handlePoliceGuess,
    resetGame,
    nextRound,
  }), [
    players, mode, isQuickPlay, canHumanGuess, phase, roles, clickedIndex, clickedTargetId,
    policeIndex, kingIndex, thiefIndex, advisorIndex, investigationTargets, mysteryRevealStep,
    scores, result, currentRound, totalRounds, handlePlay, handlePoliceGuess, resetGame,
    nextRound
  ]);
};
