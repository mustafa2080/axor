/**
 * Runs tasks that share a key one after another, in arrival order; tasks with different keys do
 * not wait for each other. Used where a decision is "read a counter, do slow work, then write the
 * counter" (the sign-in throttle, R4-04): without it a burst of parallel requests all read the
 * counter before any of them writes it, and all get through.
 *
 * It is per process. Across instances the counter itself is shared (ADR-0040), so the most a
 * burst can exceed a limit by is one attempt per extra instance, instead of the whole burst.
 * A key is forgotten as soon as its queue is empty, so the map holds only keys in flight.
 */
export function createKeyedSerial() {
  const tails = new Map<string, Promise<unknown>>();
  return {
    run<T>(key: string, task: () => Promise<T>): Promise<T> {
      const previous = tails.get(key) ?? Promise.resolve();
      // A failed predecessor must not fail or skip the next one.
      const result = previous.then(task, task);
      const tail = result.then(
        () => undefined,
        () => undefined,
      );
      tails.set(key, tail);
      void tail.then(() => {
        if (tails.get(key) === tail) tails.delete(key);
      });
      return result;
    },
    /** Keys with work in flight. For tests. */
    get size(): number {
      return tails.size;
    },
  };
}
