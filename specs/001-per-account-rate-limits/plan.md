# Implementation Plan: Per-account rate limits for signed-in routes

**Branch**: `001-per-account-rate-limits` | **Date**: 2026-12-14 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/001-per-account-rate-limits/spec.md`

## Summary

Signed-in route groups count their rate limit per user id instead of per client address, with one
per-address "office ceiling" (default 6,000 a minute) shared by all signed-in groups. The pre-session
auth routes stay per address with a configurable allowance (default 300 a minute, was 30). The user id
comes from the access token's signature and expiry check (the first half of `auth.authenticate`, no
database), done once per request in an `onRequest` hook, so a refused request still costs no database
work. Everything else (stores, `perInstance`, 429 body, `Retry-After`, failed-login throttles) is the
existing code, unchanged. Details and rejected options: [research.md](research.md).

## Technical Context

**Language/Version**: TypeScript on Node.js 22 (ESM)

**Primary Dependencies**: Fastify 5, `@fastify/rate-limit` 11.2.1 (installed), `jose` (access tokens),
Zod (env). No new dependency.

**Storage**: Memory for the signed-in limits (as today, ADR-0044). Auth routes keep the optional
`shared_counters` store (ADR-0040). No migration.

**Testing**: Vitest. Unit tests with `buildApp` and `app.inject` (`remoteAddress` per request, as in
`backend/src/rate-limits.test.ts`); integration tests on MariaDB `axor_test` where real sessions are
needed.

**Target Platform**: Linux server behind nginx, 1..64 API instances (`API_INSTANCES`).

**Project Type**: Web service (pnpm monorepo, `backend/` only for this feature).

**Performance Goals**: SC-001: 245 users behind one address, one request every 3 s each (~4,900 a
minute), 0% refused. SC-004: no added database work per signed-in request.

**Constraints**: One extra HMAC verification of the access token per signed-in request (microseconds,
no I/O). Rate-limit key never holds a token, password or email (FR-010). Same 429 body and
`Retry-After` (FR-007).

**Scale/Scope**: 12 signed-in route groups (company, members, subscriptions and 9 admin groups, listed
in data-model), the auth group, `config/env.ts`, one ADR, three docs.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Check | Result |
|-----------|-------|--------|
| I. Tenant isolation, Principal from DB | The rate-limit key uses only the token's `sub` (identity). No role, tenant or permission is read from the token; `authenticate` still builds the Principal from the database and still refuses disabled users. The key decides only *which counter*, never *access*. | Pass |
| II. Secure by default | Forged, tampered or expired tokens fail the same `jose` verification as today and fall back to the address key (FR-004). Pre-session auth routes always count per address, even when a valid bearer is sent, so tokens cannot buy extra sign-in attempts. Failed-login throttles untouched (FR-006). New env vars validated with Zod; the error names the variable, never the value (FR-009). Keys are `user:<uuid>` or an address; the DB store already hashes keys with SHA-256. | Pass |
| III. Forward-only DB | No schema change, no migration. | Pass (n/a) |
| IV. Bounded, measured performance | No new SQL: query counts in `route-inventory.ts` / `query-counts.md` unchanged. A refused request is refused in `onRequest`, before `authenticate` reads the database. Claim backed by the load scenario in quickstart (before: 100% refused, after: measured). | Pass |
| V. Data contracts | 429 body and headers unchanged; no new response fields. | Pass |
| VI. Automated guards | New tests: per-user split, one session limited across addresses, office ceiling, forged token counted per address, pre-session per address with a bearer attached, env validation. Existing guessing tests stay green (adjusted only where they assumed the old 30 a minute per address on auth routes). `pnpm typecheck`, `pnpm lint`, backend tests. | Pass |
| VII. ADR | New ADR-0062; notes added to ADR-0040 and ADR-0044 that point to it; `docs/performance/load-500x300.md` P1, `docs/runbooks/deploy.md` env list, `docs/api/routes.md` if it states limits. | Pass |

No violations. Complexity Tracking empty.

**Post-design re-check (after Phase 1)**: still passes. The one judgement call: "a session the server
accepts" for *counting* is the token check without the database read (see research R1). A disabled user
with a still-valid token (at most the access-token lifetime) gets their own counter with the same
allowance an address gets, and every request is still refused by `authenticate`, so the edge case
"never a larger allowance than an anonymous caller" holds.

## Project Structure

### Documentation (this feature)

```text
specs/001-per-account-rate-limits/
├── plan.md              # This file
├── research.md          # Phase 0
├── data-model.md        # Phase 1
├── quickstart.md        # Phase 1
├── contracts/
│   └── rate-limits.md   # Phase 1: limits, keys, env, 429 contract
└── tasks.md             # Phase 2 (/speckit-tasks)
```

### Source Code (repository root)

```text
backend/src/
├── common/rate-share.ts                 # + addressKey(ip): IPv4 as is, IPv6 by /64 (same as the plugin default)
├── modules/auth/authenticate.ts         # + bearerToken(request) (shared with authenticate), rateKeyOf(auth)(request)
├── modules/auth/auth.service.ts         # + verifiedUserId(token): string | null (token check only, no DB)
├── modules/auth/auth.routes.ts          # pre-session per address (AUTH_RATE_LIMIT_PER_MINUTE); session routes per user (30) + office ceiling
├── app.ts                               # one shared office-ceiling hook (app.rateLimit, one store) exposed to the groups
├── config/env.ts                        # + RATE_LIMIT_OFFICE_PER_MINUTE (6000), AUTH_RATE_LIMIT_PER_MINUTE (300)
├── modules/{company,members,subscriptions}/*.routes.ts   # keyGenerator per user + ceiling hook
├── modules/admin/*-admin.routes.ts      # same, 9 groups
├── rate-limits.test.ts                  # unit tests (no DB)
└── modules/auth/auth.integration.test.ts   # adjust tests that assumed 30/min per address
docs/adr/0062-per-account-rate-limits.md
docs/performance/load-500x300.md, docs/runbooks/deploy.md, .env.example
```

**Structure Decision**: Backend only, inside the existing layers. No new module, no new dependency.
Public groups (catalog, site, media, health, 404) are not touched.

## Complexity Tracking

None.
