import { useEffect, useState } from "react";

import { ShufflePlan } from "../utils/shellGame";

/**
 * Drives the shell-game shuffle (see utils/shellGame.ts):
 *   step 0            — cards face-up at home (peek)
 *   step 1            — cards flip face-down (cover)
 *   step 1 + k        — after swap k
 * Outside the shuffle phase the board rests on the plan's final step, so the
 * police taps the cards exactly where the shuffle left them.
 */
export const useMysteryShuffle = (gamePhase: string, plan: ShufflePlan) => {
  const [step, setStep] = useState(plan.lastStep);

  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = [];

    if (gamePhase === "investigation_shuffle") {
      setStep(0);
      timers.push(setTimeout(() => setStep(1), plan.peekMs));
      for (let k = 1; k <= plan.swaps; k += 1) {
        timers.push(
          setTimeout(
            () => setStep(1 + k),
            plan.peekMs + plan.coverMs + (k - 1) * plan.swapMs,
          ),
        );
      }
    } else {
      setStep(plan.lastStep);
    }

    return () => {
      timers.forEach(clearTimeout);
    };
  }, [gamePhase, plan]);

  return {
    mysteryShuffleStep: step,
    /** True while the cards are shown face-up before the shuffle. */
    isPeeking: gamePhase === "investigation_shuffle" && step === 0,
  };
};
