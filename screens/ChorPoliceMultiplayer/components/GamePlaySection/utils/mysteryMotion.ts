import { CP_FLOW_TIMINGS } from "@/constants/cpFlowTimings";

import {
  MYSTERY_CARD_HEIGHT,
  MYSTERY_CARD_WIDTH,
  MYSTERY_SLOTS,
  MYSTERY_BOARD_HEIGHT,
  MYSTERY_BOARD_WIDTH,
} from "../constants";
import { InvestigationTarget } from "../types";
import { movingCardsAtStep, ShufflePlan } from "./shellGame";

export const getMysteryCardState = (
  _target: InvestigationTarget,
  idx: number,
  flippedStates: boolean[],
  clickedCards: boolean[],
) => {
  const physicalIndex = 10 + idx;

  return {
    physicalIndex,
    isFlipped: flippedStates[physicalIndex] || false,
    isClicked: clickedCards[physicalIndex] || false,
  };
};

// ─── Smash-out: deterministic "random" so every player sees the same ─────────

const SMASH_DIRECTIONS = [
  { dx: -1.9, dy: -0.4, rot: "-70deg" },
  { dx: 1.9, dy: -0.4, rot: "70deg" },
  { dx: -1.9, dy: 0.4, rot: "-75deg" },
  { dx: 1.9, dy: 0.4, rot: "75deg" },
  { dx: -2.1, dy: 0, rot: "-88deg" },
  { dx: 2.1, dy: 0, rot: "88deg" },
  { dx: 0, dy: -1.8, rot: "10deg" },
  { dx: 0, dy: 1.8, rot: "-10deg" },
] as const;

const hashString = (s: string) => {
  let h = 0;
  for (let i = 0; i < s.length; i += 1) {
    h = (h * 31 + s.charCodeAt(i)) >>> 0;
  }
  return h;
};

/**
 * Picks a fixed fly-off target (offset + rotation) for a non-selected mystery
 * card. Seeded by round + card index + target id so ALL players compute the
 * exact same "random" direction (needed for the synced smash-out animation).
 */
export const getSmashTarget = (idx: number, targetId: string) => {
  const seed = hashString(`${idx}-${targetId}`);
  const dir = SMASH_DIRECTIONS[seed % SMASH_DIRECTIONS.length];
  return {
    left: dir.dx * MYSTERY_BOARD_WIDTH,
    top: dir.dy * MYSTERY_BOARD_HEIGHT,
    rotateZ: dir.rot,
  };
};

// ─── Motion ──────────────────────────────────────────────────────────────────

export const getMysteryMotion = (
  idx: number,
  isClicked: boolean,
  gamePhase: string,
  plan: ShufflePlan,
  mysteryShuffleStep: number,
  mysteryRevealStep = 0,
  targetId = "",
) => {
  // Where the shell game left this card — the police taps it here.
  const restingSlotIdx = plan.finalSlots[idx] ?? idx;
  // Police-reveal sequence (staged):
  //   step 1 — board freezes; the 2 unselected cards smash out of the phone.
  //   step 2 — the selected card travels to the center, then flips later.
  //
  // NOTE: gated on mysteryRevealStep alone — at reveal time gamePhase is
  // already "result", NOT "police_turn".
  if (mysteryRevealStep > 0) {
    if (isClicked) {
      if (mysteryRevealStep >= 2) {
        // Selected card rises to the center — still covered until the flip.
        return {
          animate: {
            left: (MYSTERY_BOARD_WIDTH - MYSTERY_CARD_WIDTH) / 2,
            top: (MYSTERY_BOARD_HEIGHT - MYSTERY_CARD_HEIGHT) / 2 - 6,
            opacity: 1,
            scale: 1.35,
            rotateZ: "0deg",
          },
          transition: {
            type: "timing" as const,
            duration: CP_FLOW_TIMINGS.MYSTERY_RISE_MS,
          },
        };
      }
      // Step 1: the selected card stays frozen in its slot ("stop everything").
      const slot = MYSTERY_SLOTS[restingSlotIdx] ?? MYSTERY_SLOTS[0];
      return {
        animate: {
          left: slot.left,
          top: slot.top,
          opacity: 1,
          scale: 1,
          rotateZ: "0deg",
        },
        transition: {
          type: "timing" as const,
          duration: 120,
        },
      };
    }

    // Non-selected cards get smashed off the board in a synced random direction.
    const smash = getSmashTarget(idx, targetId);
    return {
      animate: {
        left: smash.left,
        top: smash.top,
        opacity: 0,
        scale: 1.15,
        rotateZ: smash.rotateZ,
      },
      transition: {
        type: "timing" as const,
        duration: CP_FLOW_TIMINGS.MYSTERY_SMASH_OUT_MS,
      },
    };
  }

  const isShuffling = gamePhase === "investigation_shuffle";
  const route = isShuffling
    ? (plan.slotsByStep[mysteryShuffleStep]?.[idx] ?? restingSlotIdx)
    : restingSlotIdx;
  const slot = MYSTERY_SLOTS[route] ?? MYSTERY_SLOTS[0];
  const isMoving = isShuffling && movingCardsAtStep(plan, mysteryShuffleStep).has(idx);

  return {
    animate: {
      left: slot.left,
      top: slot.top,
      opacity: 1,
      // Swapping cards lift and tilt so the eye can follow them.
      scale: isClicked && gamePhase === "police_turn" ? 1.05 : isMoving ? 1.08 : 1,
      rotateZ: isMoving ? (mysteryShuffleStep % 2 === 0 ? "-7deg" : "7deg") : "0deg",
    },
    transition: {
      type: "timing" as const,
      // Each swap uses ~85% of its time slot, so faster rounds feel faster.
      duration: isShuffling ? Math.max(180, Math.round(plan.swapMs * 0.85)) : 260,
    },
  };
};
