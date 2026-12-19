# Research: Per-account rate limits

No open "NEEDS CLARIFICATION" in the plan. These are the design decisions, checked against the
installed `@fastify/rate-limit` 11.2.1 source (`backend/node_modules/@fastify/rate-limit/index.js`).

## R1. Where the user id for the key comes from

- **Decision**: In the rate-limit `keyGenerator` (runs in `onRequest`), read `Authorization: Bearer`
  with the same pattern `authenticate` uses, and verify it with the existing access-token check
  (`accessTokens.verify`: signature, `typ`, issuer, audience, expiry, previous key during rotation).
  Valid: key `user:<sub>`. Missing or invalid: the address key. The result is cached per request
  (`WeakMap<FastifyRequest, ...>`) so the group limit and the office ceiling verify once.
- **Rationale**: No database work before the limit (SC-004; a flood is refused before
  `authenticate` reads the user). The token is never trusted unverified (forged = address key). Same
  verification code, so no second definition of a valid token. The plugin awaits an async
  `keyGenerator` (`applyRateLimit`, line ~251).
- **Alternatives rejected**:
  - Run the limit after `authenticate` (`hook: 'preHandler'`): every over-limit request would still
    read the database, and a request without a session would get 401 before being counted (breaks
    FR-004).
  - Decode the token without verifying: anyone could pick another user's counter or a fresh one per
    request.
  - Full `auth.authenticate` in the key generator: one more DB read per request.
- **Accepted limit**: a disabled user, or a token issued before a password change, still verifies
  until it expires (access-token lifetime, at most 1 hour). Such a request is counted on the user's own
  counter with the group's normal allowance and is then refused with 401 by `authenticate`. It never
  gets more than an anonymous address gets.

## R2. Office ceiling: one counter across all signed-in groups

- **Decision**: One hook created once with the root instance's `app.rateLimit({...})` (the root
  already registers the plugin with `global: false` for 404s). One call = one child store, so all
  groups share it. Key: the address. `allowList` skips requests whose key is not a user key, so it
  counts signed-in traffic only (FR-003). `max: () => perInstance(RATE_LIMIT_OFFICE_PER_MINUTE)`.
  Exposed to the groups as a root decorator; each signed-in group adds it as an instance `onRequest`
  hook, which runs before the group's own route-level limit.
- **Rationale**: Reuses the plugin, its 429 path (`errorResponseBuilder` -> `tooManyRequests`) and its
  `Retry-After`. The run-once flag is per plugin registration (`rateLimitRan` symbol), so the root
  ceiling and the group limit do not skip each other.
- **Alternatives rejected**: registering the plugin a second time in each group (one ceiling per
  group, not per address, and two registrations in one context); a hand-written counter (duplicates
  the plugin).

## R3. Address key must keep IPv6 grouping

- **Decision**: A custom `keyGenerator` replaces the plugin default, which groups IPv6 by /64 and
  maps IPv4-mapped IPv6 to IPv4. Add `addressKey(ip)` in `common/rate-share.ts` with the same rules
  (Node `net.isIPv6`, expand `::`, first 4 groups), with unit tests.
- **Rationale**: Without it a client with an IPv6 /64 would get a fresh counter per address.
- **Alternative rejected**: import `ip-address` (only a transitive dependency; a direct one needs
  justification for ~15 lines).

## R4. Auth group: per address before the session, per user after

- **Decision**: One plugin registration as today. `keyGenerator`: routes marked
  `config: { perUser: true }` (`GET/PATCH /auth/me`, `/auth/change-password`, `/auth/sessions`,
  `/auth/sessions/revoke-others`) use R1; every other route uses the address key even when a valid
  bearer is attached. `max(request, key)`: user key 30, address key `AUTH_RATE_LIMIT_PER_MINUTE`
  (default 300). Shared DB store: the number as is; memory: `perInstance(...)`, as today. The marked
  routes also get the office ceiling.
- **Rationale**: Tokens cannot buy extra sign-in or reset attempts (spraying stays per address).
  Failed-login throttles live in the service and are not touched (FR-006).

## R5. Defaults and settings

- **Decision**: `RATE_LIMIT_OFFICE_PER_MINUTE` int 1..1,000,000 default 6000;
  `AUTH_RATE_LIMIT_PER_MINUTE` int 1..100,000 default 300. Zod in `config/env.ts`; the existing
  start-up error names the variable, not the value.
- **Rationale**: Owner-approved defaults (spec Assumptions). 6,000 > ~4,900 a minute needed by
  SC-001; 300 lets 300 people sign in within 5 minutes (SC-002) even with refreshes.

## R6. Existing tests

- **Finding**: `auth.integration.test.ts` (around lines 393-499, 817-840) asserts 429 at the 31st auth
  request from one address. Those tests set `AUTH_RATE_LIMIT_PER_MINUTE: 30` in their env (keeps them
  testing the mechanism) or count to the new default. Failed-login lockout tests stay as they are.
