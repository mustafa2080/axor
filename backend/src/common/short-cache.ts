/**
 * A very short in-memory cache for aggregate reads that cost the same for every caller and grow
 * with the size of the platform: the staff dashboard counts, the renewal calendar and the forecast
 * (ADR-0053). Same idea as the public cache (ADR-0042) without the HTTP parts: these answers are
 * for signed-in staff, so they are never given an ETag or a shared-cache header.
 *
 * - Callers arriving while a key is being loaded share that one database read (no stampede).
 * - A failed read is never stored: the next caller tries again.
 * - `clear()` forgets everything, and a read that started before it is not stored after it.
 * - `ttlMs = 0` turns it off: every call runs `load`.
 * - Per process. Another API instance catches up when its own copy expires.
 *
 * The caller owns the key. Put everything the answer depends on into it, the permission level
 * included: an entry is only ever handed to a request whose key is identical.
 */
export interface ShortCache {
  get<T>(key: string, load: () => Promise<T>): Promise<T>;
  clear(): void;
  size(): number;
  /** Since start. A caller that joined a read already running counts as a hit: it cost no query. */
  stats(): { hits: number; misses: number };
}

// Keys include a month from the query string. The number of entries is capped, so asking for
// made-up months cannot grow the cache.
const MAX_ENTRIES = 64;

export function createShortCache(ttlMs: number, now: () => number = () => Date.now()): ShortCache {
  const entries = new Map<string, { expiresAt: number; value: unknown }>();
  const loading = new Map<string, Promise<unknown>>();
  let generation = 0;
  let hits = 0;
  let misses = 0;

  return {
    async get<T>(key: string, load: () => Promise<T>): Promise<T> {
      if (ttlMs <= 0) return load();
      const cached = entries.get(key);
      const running = loading.get(key);
      const fresh = cached !== undefined && cached.expiresAt > now();
      if (fresh || running !== undefined) hits += 1;
      else misses += 1;
      if (fresh) return cached.value as T;
      if (running !== undefined) return running as Promise<T>;
      const startedIn = generation;
      const promise = load()
        .then((value) => {
          if (startedIn === generation) {
            entries.delete(key);
            if (entries.size >= MAX_ENTRIES) {
              const oldest = entries.keys().next();
              if (oldest.done !== true) entries.delete(oldest.value);
            }
            entries.set(key, { expiresAt: now() + ttlMs, value });
          }
          return value;
        })
        .finally(() => {
          if (loading.get(key) === promise) loading.delete(key);
        });
      loading.set(key, promise);
      return promise;
    },
    clear() {
      generation += 1;
      entries.clear();
      // Reads already on their way finish for whoever waits on them, but nobody new joins them.
      loading.clear();
    },
    size: () => entries.size,
    stats: () => ({ hits, misses }),
  };
}
