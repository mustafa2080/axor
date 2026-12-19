import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { LinkedSystem } from '../../config/env.js';

/** How far a signed request's timestamp may be from the server clock (research D2). */
export const SIGNATURE_WINDOW_SECONDS = 300;

const HEX_SIGNATURE = /^[0-9a-f]{64}$/;
const UNIX_SECONDS = /^\d{1,12}$/;

/**
 * Hex HMAC-SHA256 of `timestamp \n METHOD \n path?query \n sha256hex(body)` (ADR-0063). Linked
 * systems compute the same; both test suites pin the same vectors.
 */
export function signRequest(secret: string, timestamp: string, method: string, url: string, rawBody: string): string {
  const bodyHash = createHash('sha256').update(rawBody).digest('hex');
  return createHmac('sha256', secret).update(`${timestamp}\n${method}\n${url}\n${bodyHash}`).digest('hex');
}

export interface SignedRequestInput {
  /** The configured system for the route's `:code`; undefined when the code is not linked. */
  system: LinkedSystem | undefined;
  routeCode: string;
  systemHeader: string | undefined;
  timestamp: string | undefined;
  signature: string | undefined;
  method: string;
  /** Path and query exactly as received. */
  url: string;
  rawBody: string;
  now: Date;
}

function sameHex(a: string, b: string): boolean {
  return timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}

/** True only when every check passes. Callers answer one generic 401 whatever failed. */
export function verifyRequestSignature(input: SignedRequestInput): boolean {
  const { system, signature, timestamp } = input;
  if (system === undefined || input.systemHeader !== system.code || input.routeCode !== system.code) return false;
  if (signature === undefined || !HEX_SIGNATURE.test(signature)) return false;
  if (timestamp === undefined || !UNIX_SECONDS.test(timestamp)) return false;
  if (Math.abs(input.now.getTime() / 1000 - Number(timestamp)) > SIGNATURE_WINDOW_SECONDS) return false;

  for (const secret of [system.secret, system.previousSecret]) {
    if (secret === undefined) continue;
    if (sameHex(signRequest(secret, timestamp, input.method, input.url, input.rawBody), signature)) return true;
  }
  return false;
}
