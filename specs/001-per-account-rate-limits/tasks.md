# Tasks: Per-account rate limits for signed-in routes

**Input**: Design documents from `specs/001-per-account-rate-limits/`
**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/rate-limits.md, quickstart.md

**Tests**: Requested (spec SC-003 and the task brief). Tests are written first in each story and must
fail before the implementation task that makes them pass.

**Organization**: Grouped by user story. US1 and US3 are P1, US2 is P2. US3 (security) is checked on
top of US1 and US2, so it comes last.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependency on an unfinished task)
- **[Story]**: US1, US2, US3 from spec.md

---

## Phase 1: Setup

- [X] T001 Add `RATE_LIMIT_OFFICE_PER_MINUTE` (int 1..1,000,000, default 6000) and `AUTH_RATE_LIMIT_PER_MINUTE` (int 1..100,000, default 300) with one-line doc comments to the Zod schema in `backend/src/config/env.ts` (`data-model.md` Validation.RATE_LIMIT_OFFICE_PER_MINUTE, Validation.AUTH_RATE_LIMIT_PER_MINUTE); add both, commented with their defaults, to `.env.example` without touching its other pending edits

---

## Phase 2: Foundational (blocks every story)

- [X] T002 [P] Write unit tests for `addressKey(ip)` in `backend/src/common/rate-share.test.ts` (new): IPv4 unchanged and lower-cased; `2001:db8::1` and `2001:db8::2` give the same key; `2001:db8:0:1::1` differs; `::ffff:10.1.2.3` equals `10.1.2.3`; zone id ignored (research R3)
- [X] T003 Implement `addressKey(ip)` in `backend/src/common/rate-share.ts` with `net.isIPv6`: IPv4-mapped to IPv4, other IPv6 expanded and cut to the /64 prefix; make T002 pass
- [X] T004 Add `verifiedUserId(token): Promise<string | null>` to the service in `backend/src/modules/auth/auth.service.ts`: `accessTokens.verify(token)` only, no database, `null` on any failure (research R1)
- [X] T005 In `backend/src/modules/auth/authenticate.ts`: extract `bearerToken(request)` (the existing `Bearer` regex) and use it in `createAuthenticate`; add `rateKeyOf(auth)` returning `async (request) => 'user:<id>' | addressKey(request.ip)`, cached per request in a module-level `WeakMap` so it verifies once per request (data-model.md Counting key)
- [X] T006 In `backend/src/app.ts`, after the root `rateLimit` registration, create ONE office-ceiling hook with `app.rateLimit({ max: () => perInstance(env.RATE_LIMIT_OFFICE_PER_MINUTE), timeWindow: '1 minute', keyGenerator: (r) => addressKey(r.ip), allowList: async (r) => !(await key(r)).startsWith('user:') })` (key from `rateKeyOf(deps.auth)`, only when `deps.auth` is set) and expose it to the route groups as a root decorator `officeCeiling` (typed via `declare module 'fastify'`); it must exist before the groups load (research R2)

**Checkpoint**: typecheck green; no behaviour change yet.

---

## Phase 3: User Story 1 - A whole office works through one address (P1) MVP

**Goal**: signed-in groups count per user, with the office ceiling per address.

**Independent test**: 245 users behind one address work at a normal pace with no 429; one user over
the group allowance gets 429 while a second user on the same address does not.

### Tests (write first, must fail)

- [X] T007 [US1] In `backend/src/rate-limits.test.ts` add a `describe('signed-in route groups')` with a stub `AuthService` (`verifiedUserId` maps fake tokens `t-<n>` to user ids, `authenticate` returns a tenant principal for them) and a stub `companyProfile` repository; tests: (a) users A and B on one address, A sends 61 `GET /api/v1/company/profile`: A's 61st is 429 with `TOO_MANY_REQUESTS` and `Retry-After`, B's next is not 429; (b) 245 users on one address, 20 requests each: no 429

### Implementation

- [X] T008 [P] [US1] `backend/src/modules/company/company.routes.ts`, `backend/src/modules/members/members.routes.ts`, `backend/src/modules/subscriptions/subscriptions.routes.ts`: add `keyGenerator: rateKeyOf(auth)` to the group's `rateLimit` options and `app.addHook('onRequest', app.officeCeiling)` before the plugin's route hooks; numbers unchanged (data-model.md Allowances)
- [X] T009 [P] [US1] Same change in the 9 admin groups `backend/src/modules/admin/{audit,catalog,dashboard,media,overview,platform-users,site,subscriptions,tenants}-admin.routes.ts`; confirm the dashboard route-level export/search limits inherit the group `keyGenerator`
- [X] T010 [US1] Run the T007 tests and the existing backend unit tests; fix until green

**Checkpoint**: US1 works on its own (MVP).

---

## Phase 4: User Story 2 - The morning sign-in of an office (P2)

**Goal**: pre-session auth routes allow `AUTH_RATE_LIMIT_PER_MINUTE` per address; auth session routes count per user.

**Independent test**: 300 sign-ins from one address within a minute are not rate-limited; an invalid setting stops start-up.

### Tests (write first, must fail)

- [X] T011 [P] [US2] In `backend/src/app.test.ts` (where `loadEnv` validation is tested today): `AUTH_RATE_LIMIT_PER_MINUTE` / `RATE_LIMIT_OFFICE_PER_MINUTE` set to `abc`, `0` and too large make `loadEnv` throw; the message names the variable and does not contain the value; defaults are 300 and 6000
- [X] T012 [US2] In `backend/src/rate-limits.test.ts` with a stub `AuthService` whose `login` succeeds: 300 `POST /api/v1/auth/login` from one address (trusted `Origin`) give no 429; the 301st gives 429; with `AUTH_RATE_LIMIT_PER_MINUTE: 50` the 51st gives 429

### Implementation

- [X] T013 [US2] In `backend/src/modules/auth/auth.routes.ts`: `keyGenerator` = `rateKeyOf(auth)` only for routes with `config.perUser === true`, else `addressKey(request.ip)`; `max(request, key)` = 30 for user keys, `env.AUTH_RATE_LIMIT_PER_MINUTE` (`data-model.md` Validation.AUTH_RATE_LIMIT_PER_MINUTE) for address keys (as is with the shared store, `perInstance` in memory); mark `GET/PATCH /auth/me`, `/auth/change-password`, `/auth/sessions`, `/auth/sessions/revoke-others` with `config: { perUser: true }` and `onRequest: app.officeCeiling`; type `perUser` via `FastifyContextConfig` (research R4, contracts/rate-limits.md rule 3)
- [X] T014 [US2] Update existing tests that assume 30 auth requests a minute per address (`backend/src/modules/auth/auth.integration.test.ts` around the 429 assertions, and any of `change-password`, `email-tokens`, `round6-security`, `sql-injection`, `tenants-admin` integration tests and `test/multi-instance.integration.test.ts` that fail on it) by setting `AUTH_RATE_LIMIT_PER_MINUTE: '30'` in their env; do not change failed-login lockout assertions
- [X] T015 [US2] Run T011, T012 and the auth integration tests on `axor_test`; fix until green

**Checkpoint**: US1 and US2 both work.

---

## Phase 5: User Story 3 - Guessing and scraping stay slow (P1)

**Goal**: prove the security edges still hold.

**Independent test**: each refusal below happens at the expected request.

- [X] T016 [US3] In `backend/src/rate-limits.test.ts`: (a) one token from 3 addresses, 61 requests to `/api/v1/company/profile`: the 61st is 429; (b) office ceiling set to 100, 101 different users from one address: the 101st is 429; (c) forged token, one address, 61 requests: the 61st is 429 and each allowed one is 401; (d) `POST /api/v1/auth/login` with a valid bearer from one address is counted per address (429 after the address allowance); (e) a public route (`/api/v1/health`) is unaffected by a valid bearer; (f) users A and B on one address: A's 31st `GET /api/v1/auth/me` is 429, B's is not; (g) an expired token (stub returns `null`) is counted against the address like (c)
- [X] T017 [US3] Make any T016 failure pass in the files from T005, T006, T008, T013 (no new mechanism)
- [X] T018 [US3] Run the failed-login throttle tests in `backend/src/modules/auth/auth.integration.test.ts` unchanged (US3-1, FR-006); all green

---

## Phase 6: Polish and docs

- [X] T019 [P] Write `docs/adr/0062-per-account-rate-limits.md` (context: load finding P1; decision: research R1-R5; consequences: accepted limit from R1, defaults, operator settings); add a dated note to `docs/adr/0040-*.md` and `docs/adr/0044-*.md` pointing to it
- [X] T020 [P] Update `docs/performance/load-500x300.md`: mark P1 as done with a link to ADR-0062 next to the finding (~line 298) and the proposal (~line 366); state the measured evidence (T007b: 245 users x 20 requests on one address, 0 refused) and say plainly that the load scenario itself was not re-run unless it was
- [X] T021 [P] Add `RATE_LIMIT_OFFICE_PER_MINUTE` and `AUTH_RATE_LIMIT_PER_MINUTE` to the env table in `docs/runbooks/deploy.md` (Egyptian Arabic, same style as the rows around `API_INSTANCES`)
- [X] T022 [P] If `docs/api/routes.md` states per-address numbers for signed-in or auth routes, update them; otherwise leave it
- [ ] T023 Run `pnpm check` (secret scan, script tests, typecheck, lint, tests, build); all green; check `route-inventory.ts` query counts are unchanged
- [X] T024 In `TASKS.md`: mark the item at ~line 680 (per-account rate limits) `[x]` with the date and how it was verified (tests, ADR-0062); add a dated note to the item at ~line 279 that the per-address auth limit is now `AUTH_RATE_LIMIT_PER_MINUTE` (default 300)

---

## Dependencies and execution order

- Setup (T001) -> Foundational (T002-T006) -> US1 (T007-T010) -> US2 (T011-T015) -> US3 (T016-T018) -> Polish (T019-T024).
- US2 needs T004-T006 (key function, ceiling) but not US1. US3 tests need US1 and US2 code.
- T002 before T003. T007 before T008/T009. T011/T012 before T013.

## Parallel opportunities

- T002 with T004 (different files).
- T008 with T009 (different files, same pattern).
- T011 with T012 setup.
- T019, T020, T021, T022 together.

## Implementation strategy

MVP = Phases 1-3 (US1): the office is no longer refused. Then US2 (sign-in), then US3 proves no
gap opened, then docs and the full gate. Nothing is committed (owner commits).

## Phase 7: Convergence

- [X] T025 Name the real email routes in `specs/001-per-account-rate-limits/contracts/rate-limits.md` rule 3 (`/auth/email-verification/confirm` per address) and add `/auth/email-verification/request` to the auth session routes in `data-model.md` Allowances per contracts/rate-limits.md rule 3 (contradicts)
- [X] T026 Move the `declare module 'fastify'` block and `AUTH_PER_USER_PER_MINUTE` below the imports in `backend/src/modules/auth/auth.routes.ts` per plan: structure (partial)
