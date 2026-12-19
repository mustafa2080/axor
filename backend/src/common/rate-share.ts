import { isIPv6 } from 'node:net';

/**
 * The general per-address rate limits are counted in each instance's memory (ADR-0044): counting
 * them in the database would add a write to every request. Behind a balancer that spreads one
 * address over N instances, a limit of 120 a minute would really allow up to N x 120. Telling each
 * instance how many there are (API_INSTANCES) lets it enforce its share, so the total stays near
 * the documented number. Approximate by design: with sticky routing a client gets only the share.
 */
let instances = 1;

/**
 * The per-address rate-limit key, grouped the way @fastify/rate-limit's default key is: IPv4 as is,
 * IPv4-mapped IPv6 as IPv4, other IPv6 by its /64 prefix (one subscriber's network). Needed wherever
 * a custom keyGenerator replaces the default (ADR-0062).
 */
export function addressKey(ip: string): string {
  const address = ip.split('%')[0]!.toLowerCase();
  if (!isIPv6(address)) return address;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(address);
  if (mapped !== null) return mapped[1]!;
  const [head = '', tail] = address.split('::');
  const groups = (part: string) => (part === '' ? [] : part.split(':'));
  const left = groups(head);
  const right = tail === undefined ? [] : groups(tail);
  // A trailing dotted IPv4 part takes two groups; only the first four groups are kept anyway.
  const full = [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return `${full.slice(0, 4).map((group) => parseInt(group, 16).toString(16)).join(':')}::/64`;
}

export function configureInstanceCount(count: number): void {
  instances = Number.isInteger(count) && count >= 1 ? count : 1;
}

/** This instance's share of a cluster-wide limit; never below 1. */
export function perInstance(max: number): number {
  return Math.max(1, Math.ceil(max / instances));
}
