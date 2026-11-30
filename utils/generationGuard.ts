/**
 * Invalidates callbacks from an older round or match. Take a token when a
 * timer is armed; the callback runs only if no newer generation began since.
 */
export const createGenerationGuard = () => {
  let generation = 0;
  return {
    next: (): number => ++generation,
    current: (): number => generation,
    isCurrent: (token: number): boolean => token === generation,
    /** Wraps `fn` so it becomes a no-op once a newer generation starts. */
    bind:
      <A extends unknown[]>(fn: (...args: A) => void) => {
        const token = generation;
        return (...args: A): void => {
          if (token === generation) fn(...args);
        };
      },
  };
};
