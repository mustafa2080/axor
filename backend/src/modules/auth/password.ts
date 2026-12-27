import { availableParallelism } from 'node:os';
import './argon2-memory.js';
import { hash, verify } from '@node-rs/argon2';
import { serviceBusy } from '../../common/errors.js';

/**
 * Password hashing with Argon2id (OWASP Password Storage Cheat Sheet minimum:
 * m = 19 MiB, t = 2, p = 1). Parameters live inside every hash string, so they can be raised
 * later without breaking existing hashes.
 */
const ARGON2_OPTIONS = {
  algorithm: 2, // Argon2id
  memoryCost: 19_456, // KiB
  timeCost: 2,
  parallelism: 1,
  outputLen: 32,
} as const;

/** NFKC so the same visible password always hashes the same (important for Arabic keyboards/IMEs). */
function prepare(password: string): string {
  return password.normalize('NFKC');
}

/**
 * A cap on hashes computed at the same time (ADR-0041). One Argon2id hash keeps a core busy for
 * tens of milliseconds; a burst of sign-ins without a cap takes every core (and every thread of
 * the worker pool), and all other requests wait behind it. The cap keeps a core for the rest, and
 * the queue limit turns "wait ten seconds, then time out" into an immediate 503 + Retry-After.
 * The cost of a hash is NOT lowered: the same parameters, only fewer at once.
 */
export interface HashingLimits {
  /** Hashes at the same time. */
  concurrency: number;
  /** Callers allowed to wait for a slot. 0 = no limit (nobody is refused). */
  maxQueue: number;
}

function automaticConcurrency(): number {
  return Math.min(4, Math.max(1, availableParallelism() - 1));
}

let limits: HashingLimits = { concurrency: automaticConcurrency(), maxQueue: 0 };
let active = 0;
const waiting: Array<() => void> = [];

/** Called once at start-up from the environment. `concurrency: 0` means automatic. */
export function configurePasswordHashing(next: HashingLimits): void {
  limits = {
    concurrency: next.concurrency > 0 ? next.concurrency : automaticConcurrency(),
    maxQueue: next.maxQueue,
  };
}

/** For the health of the process: how many hashes run and how many callers wait. */
export function passwordHashingLoad(): { active: number; waiting: number } {
  return { active, waiting: waiting.length };
}

/**
 * Takes the memory every hashing thread will ever need (about 160 MiB) before the server accepts
 * anyone: from then on a sign-in asks the system for nothing (ADR-0041). Awaited once at start-up.
 * Twice the threads of the default pool, so that none is missed; about 60 ms.
 */
export async function warmUpPasswordHashing(): Promise<void> {
  const threads = Math.max(4, limits.concurrency);
  await Promise.all(Array.from({ length: threads * 2 }, () => hash('warm-up', ARGON2_OPTIONS)));
}

async function withSlot<T>(work: () => Promise<T>): Promise<T> {
  if (active >= limits.concurrency) {
    if (limits.maxQueue > 0 && waiting.length >= limits.maxQueue) throw serviceBusy(2);
    await new Promise<void>((resolve) => waiting.push(resolve));
  } else {
    active += 1;
  }
  try {
    return await work();
  } finally {
    // Hand the slot straight to the next caller (active stays the same), or free it.
    const next = waiting.shift();
    if (next !== undefined) next();
    else active -= 1;
  }
}

export async function hashPassword(password: string): Promise<string> {
  return withSlot(() => hash(prepare(password), ARGON2_OPTIONS));
}

// Verified against when the account does not exist (or has no password yet), so a login for an
// unknown email costs the same time as a wrong password and cannot be used to enumerate accounts.
let dummyHash: Promise<string> | undefined;
function getDummyHash(): Promise<string> {
  // A failure (queue full at that moment, out of memory) must not be remembered: a cached rejection
  // would answer 503 for every unknown email until restart while known ones answer 401 (R4-02).
  dummyHash ??= hashPassword('axor-dummy-password-for-timing-equalization').catch((error: unknown) => {
    dummyHash = undefined;
    throw error;
  });
  return dummyHash;
}

/**
 * Returns true only when `password` matches `storedHash`. Never throws for a missing/invalid hash:
 * it returns false (after doing equivalent work for a missing hash).
 */
export async function verifyPassword(
  storedHash: string | null | undefined,
  password: string,
): Promise<boolean> {
  if (storedHash === null || storedHash === undefined || storedHash === '') {
    const dummy = await getDummyHash();
    await withSlot(() => verify(dummy, prepare(password)));
    return false;
  }
  // The slot is taken OUTSIDE the catch below: "busy" must reach the caller as 503, never be
  // mistaken for a wrong password (which would also count as a failed sign-in).
  return withSlot(async () => {
    try {
      return await verify(storedHash, prepare(password));
    } catch {
      // Malformed stored hash: treat as a failed login, never as a server error that leaks detail.
      return false;
    }
  });
}
