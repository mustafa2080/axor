# Quickstart: validate per-account rate limits

Prerequisites: Node 22, dependencies installed, local MariaDB with `axor_test` for integration tests.
pnpm from corepack (see the repo README). Run from the repo root.

## 1. Unit and integration tests

```powershell
pnpm --filter backend test -- rate-limits
pnpm --filter backend test -- auth.integration
```

Expected, in `backend/src/rate-limits.test.ts` (no database, stubbed auth):

| Scenario | Spec | Expected |
|----------|------|----------|
| 2 users, same address; user A sends 61 to `/company/profile` | US1-2, US1-3 | A's 61st: 429 + `Retry-After`; B: not 429 |
| 245 users, same address, 20 requests each | US1-1, SC-001 | no 429 |
| One token from 3 addresses, 61 requests | US3-3 | 61st: 429 |
| Office ceiling set to 100, 101 users from one address | US3-4 | 101st: 429 |
| Forged / expired token, one address, 61 requests | US3-5 | 61st: 429 (address key) |
| `/auth/login` with a valid bearer, from one address, over the address allowance | US3-2, R4 | 429 |
| 300 sign-ins from one address in a minute | US2-1, SC-002 | no rate-limit 429 |
| `AUTH_RATE_LIMIT_PER_MINUTE=abc` / `0` | US2-2, FR-009 | `loadEnv` throws, message names the variable, not the value |
| IPv6 `2001:db8::1` and `2001:db8::2` share a counter; IPv4-mapped equals IPv4 | R3 | same key |

Integration (`auth.integration.test.ts`): failed-login lockout tests unchanged and green (US3-1).

## 2. Repo gates

```powershell
pnpm typecheck
pnpm lint
pnpm --filter backend test
```

All green.

## 3. Load check (optional, SC-001)

`backend/src/test/load/load-500x300.ts`, scenario "one company, same address": before this change
100% refused; after, expected 0% refused at one request every 3 s per user. Record the measured result
in `docs/performance/load-500x300.md` under P1.
