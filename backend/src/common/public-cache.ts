import { createHash } from 'node:crypto';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import type { FastifyReply, FastifyRequest } from 'fastify';

interface Entry {
  expiresAt: number;
  etag: string;
  identity: Buffer;
  gzip: Buffer | null;
  brotli: Buffer | null;
  /** Served past its life because the database did not answer. */
  stale?: boolean;
}

export interface PublicCache {
  /**
   * Sends the JSON of `load()` for `key`, from memory while it is fresh. Handles ETag /
   * If-None-Match (304) and gzip / brotli. `load` returning null means "not found": nothing is
   * cached and null is returned so the route can answer 404 its usual way.
   */
  send(
    request: FastifyRequest,
    reply: FastifyReply,
    key: string,
    load: () => Promise<unknown | null>,
  ): Promise<FastifyReply | null>;
  /** Forget everything: called after any successful admin change to catalog or site content. */
  clear(): void;
  size(): number;
  /** Since start. A caller that joined a read already running counts as a hit: it cost no query. */
  stats(): { hits: number; misses: number };
}

const MIN_COMPRESS_BYTES = 512;
// Keys include a product and activity code from the URL. Only FOUND answers are stored and the
// number of entries is capped, so nobody can grow the cache by asking for made-up codes.
const MAX_ENTRIES = 500;

/**
 * A short in-memory cache for answers that are the same for every visitor: the public catalog and
 * the site content (ADR-0042). A home page view asks for all of them; without a cache each view
 * costs several database queries for data that changes a few times a month.
 *
 * - Serialized and compressed ONCE per refresh, not per request.
 * - Concurrent requests for a stale key share one database read (no stampede).
 * - Cleared in this process on every admin change; other instances catch up within `ttlMs`,
 *   which is shorter than the Cache-Control max-age browsers were already told to use.
 * - `ttlMs = 0` turns it off: every request reads the database, ETag and compression still work.
 * - `staleIfErrorMs`: when the database read FAILS, the last good copy is served for up to this
 *   long past its expiry, marked with a `Warning: 110` header (ADR-0043). 0 = never.
 */
/** How long a visitor waits for a slow database read before getting the last good copy instead. */
export const STALE_IF_SLOW_MS = 1_500;

export function createPublicCache(
  ttlMs: number,
  now: () => number = () => Date.now(),
  options: { staleIfErrorMs?: number; onStale?: (key: string, error: unknown) => void } = {},
): PublicCache {
  const staleIfErrorMs = options.staleIfErrorMs ?? 0;
  const entries = new Map<string, Entry>();
  const loading = new Map<string, Promise<Entry | null>>();
  // Bumped by clear(): a read that started before an admin change must not be stored after it.
  let generation = 0;
  let hits = 0;
  let misses = 0;

  function build(value: unknown): Entry {
    const identity = Buffer.from(JSON.stringify(value), 'utf8');
    const big = identity.length >= MIN_COMPRESS_BYTES;
    return {
      expiresAt: now() + ttlMs,
      etag: `"${createHash('sha256').update(identity).digest('base64url').slice(0, 27)}"`,
      identity,
      gzip: big ? gzipSync(identity, { level: 6 }) : null,
      brotli: big
        ? brotliCompressSync(identity, { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } })
        : null,
    };
  }

  /** A copy exists, no admin change cleared it since, and it is not older than the limit. */
  function canServeStale(cached: Entry | undefined, startedIn: number): cached is Entry {
    return (
      cached !== undefined &&
      startedIn === generation &&
      staleIfErrorMs > 0 &&
      now() - cached.expiresAt < staleIfErrorMs
    );
  }

  async function entryFor(key: string, load: () => Promise<unknown | null>): Promise<Entry | null> {
    const cached = entries.get(key);
    const running = loading.get(key);
    const fresh = cached !== undefined && cached.expiresAt > now();
    if (fresh || running !== undefined) hits += 1;
    else misses += 1;
    if (fresh) return cached;
    const startedIn = generation;
    // A database that hangs instead of failing (frozen, dead network path): do not make the visitor
    // wait for the statement timeout when a recent copy exists. The read keeps running and
    // refreshes the cache if it ever finishes.
    const orStaleWhenSlow = (work: Promise<Entry | null>): Promise<Entry | null> => {
      if (!canServeStale(cached, startedIn)) return work;
      let timer: NodeJS.Timeout | undefined;
      const slow = new Promise<Entry>((resolve) => {
        timer = setTimeout(() => {
          options.onStale?.(key, new Error(`public read took longer than ${STALE_IF_SLOW_MS} ms`));
          resolve({ ...cached, stale: true });
        }, STALE_IF_SLOW_MS);
        timer.unref();
      });
      work.catch(() => undefined);
      return Promise.race([work, slow]).finally(() => clearTimeout(timer));
    };
    if (running !== undefined) return orStaleWhenSlow(running);
    const promise = (async () => {
      let value: unknown;
      try {
        value = await load();
      } catch (error) {
        // The database did not answer (ADR-0043). The last good copy is public content that was
        // true a moment ago: serving it for a few minutes beats a broken home page. Only a copy
        // younger than `staleIfErrorMs` past its expiry is used, and an admin change still clears it.
        if (canServeStale(cached, startedIn)) {
          options.onStale?.(key, error);
          return { ...cached, stale: true };
        }
        throw error;
      }
      if (value === null) return null;
      const entry = build(value);
      if (ttlMs > 0 && startedIn === generation) {
        if (!entries.has(key) && entries.size >= MAX_ENTRIES) {
          const oldest = entries.keys().next();
          if (oldest.done !== true) entries.delete(oldest.value);
        }
        entries.set(key, entry);
      }
      return entry;
    })().finally(() => loading.delete(key));
    loading.set(key, promise);
    return orStaleWhenSlow(promise);
  }

  return {
    async send(request, reply, key, load) {
      const entry = await entryFor(key, load);
      if (entry === null) return null;
      // Origin stays in Vary: with CORS in front, a shared cache must not hand one origin's copy
      // (or a copy without CORS headers) to another (R4-09).
      void reply.header('etag', entry.etag).header('vary', 'Origin, Accept-Encoding');
      // RFC 7234 warn-code 110: tells caches and operators this answer is older than it should be.
      if (entry.stale === true) void reply.header('warning', '110 - "Response is Stale"');
      const ifNoneMatch = request.headers['if-none-match'];
      if (typeof ifNoneMatch === 'string') {
        const tags = ifNoneMatch.split(',').map((tag) => tag.trim().replace(/^W\//, ''));
        if (tags.includes(entry.etag) || tags.includes('*')) return reply.code(304).send();
      }
      const accepted = String(request.headers['accept-encoding'] ?? '').toLowerCase();
      void reply.type('application/json; charset=utf-8');
      if (entry.brotli !== null && /(^|[,\s])br(\s*;\s*q=(?!0(\.0+)?\s*(,|$))[\d.]+)?\s*(,|$)/.test(accepted)) {
        return reply.header('content-encoding', 'br').send(entry.brotli);
      }
      if (entry.gzip !== null && /(^|[,\s])gzip(\s*;\s*q=(?!0(\.0+)?\s*(,|$))[\d.]+)?\s*(,|$)/.test(accepted)) {
        return reply.header('content-encoding', 'gzip').send(entry.gzip);
      }
      return reply.send(entry.identity);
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
