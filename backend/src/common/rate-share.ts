/**
 * The general per-address rate limits are counted in each instance's memory (ADR-0044): counting
 * them in the database would add a write to every request. Behind a balancer that spreads one
 * address over N instances, a limit of 120 a minute would really allow up to N x 120. Telling each
 * instance how many there are (API_INSTANCES) lets it enforce its share, so the total stays near
 * the documented number. Approximate by design: with sticky routing a client gets only the share.
 */
let instances = 1;

export function configureInstanceCount(count: number): void {
  instances = Number.isInteger(count) && count >= 1 ? count : 1;
}

/** This instance's share of a cluster-wide limit; never below 1. */
export function perInstance(max: number): number {
  return Math.max(1, Math.ceil(max / instances));
}
