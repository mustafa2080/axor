# Tasks: General system connector (CAPRINA first)

**Input**: Design documents from `specs/002-system-connector/`
**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/axor-integration-api.md,
contracts/system-side-contract.md, quickstart.md

**Tests**: Requested by the spec (acceptance scenarios and SC-002 to SC-007). In each story, write the
tests first. They must fail before the implementation task that makes them pass.

**Two repositories**:
- `AXOR` paths are relative to this repository.
- `CAPRINA` paths are relative to `../Caprina-Orders/caprina-push`.
- Each repository gets its own commits.

**Organization**:
- US1–US4 are P1; US5 and US6 are P2.
- US4 (CAPRINA isolation) can start as soon as Phase 2 is done.
- CAPRINA must not run shared until US4 is finished.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependency on an unfinished task)
- **[Story]**: US1–US6 from spec.md

---

## Phase 1: Setup

- [X] T001 Add `vitest` as an exact-pinned dev dependency, a `test` script (`vitest run`) and a minimal `vitest.config.ts` to CAPRINA `artifacts/api-server/package.json` (research D8). Run `pnpm install` in CAPRINA. Confirm an empty run passes.
- [X] T002 [P] Add the linked-system variables to AXOR `.env.example`, all commented, with placeholder values only:
  - `LINKED_SYSTEMS=`
  - `SYSTEM_CAPRINA_URL=`
  - `SYSTEM_CAPRINA_SECRET=`
  - `SYSTEM_CAPRINA_SECRET_PREVIOUS=`
  - `VITE_LINKED_SYSTEM_ORIGINS=`

  Keep the file's other pending edits.
- [X] T003 [P] Add `AXOR_API_URL=` and `AXOR_SYSTEM_SECRET=` as placeholders to CAPRINA's env example, or create `.env.example` if it has none.
- [X] T004 Take a backup of the local CAPRINA database before any schema change. Record the file path in the PR notes, not in the repository.

---

## Phase 2: Foundational (blocks every story)

- [X] T005 [P] Write unit tests in AXOR `backend/src/config/env.test.ts` (extend the existing file if there is one) for linked systems (research D3):
  - Parsing `LINKED_SYSTEMS` with per-code URL and secret.
  - Production refuses an `http:` URL, a secret under 32 characters, or a guessable secret (ADR-0017 checker), and the error names the variable, not its value.
  - A code listed without its URL is refused.
- [X] T006 Implement `linkedSystems: Map<code, { url, secret, previousSecret }>` in AXOR `backend/src/config/env.ts`, and make T005 pass.
- [X] T007 [P] Write unit tests in AXOR `backend/src/modules/subscriptions/subscription-state.test.ts` for `hasSystemAccess(tenantStatus, subscription | null, now)` (data-model.md "Domain rule"):
  - All 3 × 5 status combinations, plus no subscription, a past end date and a null end date.
- [X] T008 Implement `hasSystemAccess` in AXOR `backend/src/domain/subscription-state.ts` on top of `isEntitled`. No drizzle or fastify imports. Make T007 pass.
- [X] T009 [P] Write unit tests in AXOR `backend/src/modules/systems/request-signature.test.ts` (research D2):
  - A valid signature passes.
  - Each of these fails: changed body, changed path or query, changed method, timestamp ±301 s, wrong system header, empty signature.
  - The previous secret is accepted only when configured.
  - The comparison uses `timingSafeEqual`, checked by a test that spies on it.
- [X] T010 Implement `verifySignature(...)` and a Fastify `preHandler` in AXOR `backend/src/modules/systems/request-signature.ts` with `node:crypto` only. Every failure answers `401 invalid_signature`, the same for all causes. Make T009 pass.
- [X] T011 Add the Drizzle schema for `system_sign_in_codes` in AXOR `backend/src/database/schema/system-sign-in-codes.ts`, following data-model.md:
  - Columns: `system_sign_in_codes.code_hash`, `.user_id`, `.tenant_id`, `.product_id`, `.expires_at`, `.used_at` and `.created_at`.
  - Constraints: a unique `code_hash` and an `expires_at` index.
  - Export it from `schema/index.ts`.
- [X] T012 Generate migration `0016_system_sign_in_codes.sql` with `pnpm db:generate`, then run `pnpm db:lock`. Add `system_sign_in_codes.used_at` to the nullability contract in `backend/src/database/nullability.integration.test.ts` with its reason (data-model.md `system_sign_in_codes.used_at`).
- [X] T013 [P] Write unit tests in CAPRINA `artifacts/api-server/src/lib/axorClient.test.ts`, with `fetch` stubbed:
  - The signature headers match AXOR's algorithm. Use a shared test vector, also used in T009.
  - There is a 5 s timeout.
  - No secret or code appears in thrown errors.
- [X] T014 Implement CAPRINA `artifacts/api-server/src/lib/axorClient.ts`. It uses built-in `fetch`, takes `AXOR_API_URL` and `AXOR_SYSTEM_SECRET` from the environment, and refuses to start in production without them or with `http:`. Make T013 pass.
- [X] T015 Add CAPRINA columns from data-model.md:
  - `tenants.axor_tenant_id` (nullable, unique) and `tenants.axor_synced_at` in `lib/db/src/schema/tenants.ts`.
  - `users.axor_user_id`, unique with `tenant_id`, in `lib/db/src/schema/users.ts`.

  Apply with `drizzle-kit push` on the local DB, after T004.

**Checkpoint**: env, access rule, signature and both schemas exist and pass their tests.

---

## Phase 3: User Story 1 - Open CAPRINA from AXOR with one click (P1) 🎯 MVP

**Goal**: An owner or admin presses "افتح النظام" and lands in CAPRINA signed in, in their company.

**Independent Test**: quickstart.md manual steps 3–5. Integration tests for exchange, reuse, expiry
and role.

### Tests (write first, must fail)

- [X] T016 [P] [US1] Write integration tests in AXOR `backend/src/modules/systems/systems.integration.test.ts` (on `axor_test`):
  - `GET /company/systems` lists only linked products the company subscribes to, with the `canOpen` rule.
  - `POST /company/systems/:code/sign-in`:
    - returns `action` and a 43-character code for owner and admin;
    - returns 403 `forbidden` for member and read_only;
    - returns 403 `system_access_denied` without access;
    - returns 404 for an unknown code.
  - Only the hash is stored.
  - An audit row `system.sign_in` is written with no code inside.
- [X] T017 [P] [US1] In the same file, test `POST /integrations/:code/sign-in/exchange` with signed requests:
  - A valid code returns user, tenant, subscription and access (contract B).
  - A second use returns 400 `invalid_code`.
  - A code older than 60 s returns 400.
  - A code made for another product returns 400.
  - An unsigned request returns 401.
  - Two concurrent exchanges of one code produce exactly one 200.
- [X] T018 [P] [US1] Write tests in CAPRINA `artifacts/api-server/src/routes/axor.test.ts`, with AXOR stubbed:
  - `POST /api/axor/sign-in` with a good code:
    - upserts the tenant by `tenants.axor_tenant_id`, setting `tenants.slug`, `tenants.plan`, `tenants.expires_at` and `tenants.is_active` as in data-model.md;
  - upserts the user by `users.axor_user_id`, setting `users.username` and `users.display_name` as in data-model.md;
  - a username collision with an unlinked user answers 303 to `/login?axor=failed`;
    - gives the user role `admin` and an unusable password;
    - sets the `caprina_handoff` cookie (HttpOnly, Secure in production, SameSite=Lax, 60 s);
    - answers 303 to `/axor-callback`.
  - A bad code, or AXOR down, answers 303 to `/login?axor=failed`.
  - A body over 4 KB is refused.
  - `POST /api/auth/axor-handoff` returns the token once, then 401.
  - No URL contains a token.

### Implementation

- [X] T019 [US1] Add the repository in AXOR `backend/src/database/repositories/system-links.repository.ts`, with a required `productId` argument on every method:
  - `createCode(...)`;
  - `consumeCode(hash, productId)`: one conditional UPDATE, then a SELECT (research D4);
  - `tenantState(tenantId, productId)`;
  - `memberState(tenantId, userId)`.
- [X] T020 [US1] Implement AXOR `backend/src/modules/systems/company-systems.routes.ts`:
  - The two company routes.
  - The tenant always comes from the principal.
  - Per-user rate limit 10/min.
  - Audit through the existing audit helper.
  - Register in `app.ts` under `/api/v1`.
- [X] T021 [US1] Implement the exchange route in AXOR `backend/src/modules/systems/integration.routes.ts`:
  - Behind the signature `preHandler` from T010.
  - Per-system rate limit from `SYSTEM_RATE_LIMIT_PER_MINUTE` (Zod int, default 6000; add it to T006 and `.env.example`).
  - Register in `app.ts`.
  - Make T016 and T017 pass.
- [X] T022 [US1] Add the 3 routes to AXOR `backend/src/modules/route-inventory.ts` and `docs/performance/query-counts.md`, with the counts in contracts/axor-integration-api.md. Confirm `route-guard.integration.test.ts` and `query-counts.integration.test.ts` pass.
- [X] T023 [US1] Read the build-time origins in AXOR `frontend/src/lib/csp.ts` and `frontend/vite.config.ts`:
  - Add `VITE_LINKED_SYSTEM_ORIGINS` (comma list of `https:` origins; `http://localhost` allowed outside production) to `form-action`.
  - Extend `csp.test.ts`, and keep `frontend/scripts/check-dist.mjs` passing.
- [X] T024 [US1] Build AXOR `frontend/src/company/SystemsCard.tsx` and render it on the company home page (`MySubscriptions.tsx`, under the page header):
  - One card per system, with name, status and an "افتح النظام" button when `canOpen`.
  - On press, call sign-in, build a hidden form with DOM APIs (no `innerHTML`) and submit it. Do not keep the code.
  - Arabic error states for 403 and 404. Missing values show "—" through `lib/format.ts`.
  - Add a test in `company-screens.test.tsx`.
- [X] T025 [US1] Implement CAPRINA `artifacts/api-server/src/routes/axor.ts` (research D5):
  - Mount `express.urlencoded({ limit: '4kb' })` on that route only, and register it in `routes/index.ts` before the auth middleware.
  - Use the existing `signToken`.
  - Make T018 pass.
- [X] T026 [US1] Add CAPRINA `artifacts/caprina/src/pages/axor-callback.tsx` and register it in `App.tsx`:
  - Call `/api/auth/axor-handoff`.
  - Store the session the same way `login.tsx` and `contexts/AuthContext.tsx` do.
  - Go to `/dashboard`.
- [X] T027 [US1] Show the failure message «مش قادرين نفتح النظام دلوقتي، ارجع لـ AXOR وجرّب تاني» on `login.tsx` when `?axor=failed`.

**Checkpoint**: quickstart steps 3–5 pass in the browser.

---

## Phase 4: User Story 2 - The company's state reaches CAPRINA automatically (P1)

**Goal**: Name and subscription changes in AXOR show in CAPRINA within 60 s. If AXOR is down, CAPRINA
keeps the last state for 24 h.

**Independent Test**: Rename the company in AXOR; within 1 minute CAPRINA shows the new name.

- [X] T028 [P] [US2] Add tests to AXOR `systems.integration.test.ts` for `GET /integrations/:code/tenants/:tenantId`:
  - It returns state and access.
  - It returns 404 for a tenant that never subscribed to that product.
  - A request signed for system A asking about system B's path is refused.
- [X] T029 [P] [US2] Write unit tests in CAPRINA `artifacts/api-server/src/lib/axorSync.test.ts` for the mapping table in data-model.md (`tenants.plan_status`, `tenants.expires_at`, `tenants.axor_synced_at`, `tenants.name`). Include the "AXOR unreachable" case: the row is left unchanged, and once `expires_at` passes, access is refused.
- [X] T030 [US2] Implement the state route in AXOR `integration.routes.ts`, and add it to route-inventory and query-counts.
- [X] T031 [US2] Implement CAPRINA `artifacts/api-server/src/lib/axorSync.ts` and make T029 pass.
- [X] T032 [US2] In CAPRINA `artifacts/api-server/src/lib/tenantCache.ts`, refresh a tenant with `axor_tenant_id` from AXOR when its entry is older than 60 s:
  - Use one in-flight request per tenant, following the existing `inflight` map.
  - Write through `axorSync`.
  - Log failures without secrets.
  - Standalone tenants keep the 15 s DB-only path.

---

## Phase 5: User Story 3 - No subscription, no access; the data stays (P1)

**Goal**: An ended subscription, or a removed or disabled user, is refused within 1 minute, including
open sessions. Nothing is deleted.

**Independent Test**: quickstart steps 6–7.

- [X] T033 [P] [US3] Add tests to AXOR `systems.integration.test.ts`:
  - The users endpoint returns `active: false` for a disabled user, a removed user, a member role or another tenant, and never 404.
  - After cancel or expire, the exchange still works but returns `access: false`.
  - After renewal, access is true.
- [X] T034 [P] [US3] Add tests in CAPRINA `artifacts/api-server/src/middlewares/requireAuth.test.ts`:
  - An AXOR user whose state turns inactive gets 401 on the next request after the 60 s cache.
  - A DB error on the custom-role path returns 503, not the token fallback (research D7).
  - A canceled tenant gets 403 `subscription_expired` from `checkSubscription`, and the row data is intact.
- [X] T035 [US3] Implement the users route in AXOR `integration.routes.ts`, and add it to route-inventory and query-counts.
- [X] T036 [US3] In CAPRINA `artifacts/api-server/src/middlewares/requireAuth.ts`:
  - Add the AXOR user check, with a 60 s cache and a 24 h stale limit.
  - Change the DB-error fallback to fail closed.
  - Make T034 pass.
- [X] T037 [US3] Make CAPRINA `artifacts/caprina/src/pages/subscription-expired.tsx` show a "ارجع لـ AXOR للتجديد" link when the tenant is linked. The AXOR URL comes from a build-time env value.
- [X] T038 [US3] Confirm that no code path deletes CAPRINA data on expiry: grep for deletes keyed on plan status, and note the result in the PR.

---

## Phase 6: User Story 4 - Companies on one CAPRINA server cannot see each other (P1)

**Goal**: No cross-company read or write anywhere in CAPRINA, and a guard keeps it that way.

**Independent Test**: The two-tenant test (SC-004) and the static guard.

- [ ] T039 [P] [US4] Write the static guard in CAPRINA `artifacts/api-server/src/tenant-isolation.test.ts` (research D8):
  - Every `routes/*.ts` must call `getTenantId`, unless it is on an allowlist with a reason (`health`, `index`, `axor`).
  - Every table in `lib/db/src/schema` must have `tenant_id`, unless it is on a child allowlist naming its parent.
  - It must fail today.
- [ ] T040 [US4] Classify each table in data-model.md "Isolation" by reading its routes:
  - `movements`, `warehouse_stock`, `shipping_financial_invoices` and `product_variants` go on the child allowlist only if every query reaches them through a tenant-filtered parent; otherwise they get `tenant_id`.
  - Record each decision with its reason in the guard's allowlist.
- [ ] T041 [US4] Add `tenant_id` to CAPRINA `app_settings`, `attendance`, `employee_kpis`, `employee_daily_logs`, `session_logs`, and any table T040 moved off the allowlist. Apply with `drizzle-kit push` after T004.
- [ ] T042 [US4] Write CAPRINA `scripts/backfill-tenant-ids.mjs`:
  - Fill the new `tenant_id` columns for existing rows.
  - Copy shared `app_settings` per tenant when there is more than one.
  - Running it twice is a no-op.
  - Dry-run by default.
- [ ] T043 [P] [US4] Add tenant filters through `getTenantId` to every query in CAPRINA `routes/attendance.ts`.
- [ ] T044 [P] [US4] Add tenant filters to `routes/settings.ts` and `routes/brand.ts`, so the brand name, logo and settings become per tenant.
- [ ] T045 [P] [US4] Add tenant filters to `routes/export.ts` and `routes/import.ts`. An import writes only into the caller's tenant.
- [ ] T046 [P] [US4] Add tenant filters to `routes/manifests.ts`.
- [ ] T047 [US4] Write a two-tenant test in CAPRINA `artifacts/api-server/src/tenant-isolation.integration.test.ts` against a local test database:
  - Seed both tenants in every area.
  - As tenant A's admin, list, get, update and delete each kind of tenant B record. Every attempt gets 404 or 403.
  - Changing A's brand and settings leaves B's unchanged.
  - Make T039 pass.

---

## Phase 7: User Story 5 - The platform team turns CAPRINA on when ready (P2)

**Goal**: CAPRINA stays "coming soon" until marked available, and that is refused without its config.

**Independent Test**: quickstart step 2.

- [ ] T048 [P] [US5] Add a test to AXOR `backend/src/modules/admin/catalog-admin.integration.test.ts`:
  - Setting a product in `LINKED_SYSTEMS` to `available` without its URL or secret answers 400 with the variable named.
  - With both set, it succeeds.
  - Products not in `LINKED_SYSTEMS` are unchanged.
- [ ] T049 [US5] Implement the check in AXOR `backend/src/modules/admin/catalog-admin.routes.ts`, and make T048 pass.
- [ ] T050 [US5] Confirm that the `caprina` product in seed and demo data stays `coming_soon` (`backend/src/test/demo/demo-set.ts`), and that subscribing to a `coming_soon` product is refused by the existing catalog rule. Add an assertion if none exists.

---

## Phase 8: User Story 6 - The next system is configuration, not a rewrite (P2)

**Goal**: A second system links with configuration only (SC-006).

**Independent Test**: The fake-system test.

- [ ] T051 [US6] Add a test to AXOR `systems.integration.test.ts`:
  - Configure a second code (e.g. `fake`) with its own product and secret.
  - Run list, sign-in, exchange, state and users for it.
  - Assert that a code or signature made for `caprina` is refused on `fake`, and the reverse.
- [ ] T052 [US6] Confirm the files under `backend/src/modules/subscriptions/`, `modules/auth/` and the plan or trial repositories have no diff for this feature (`git diff --stat`). Record the check in the PR (SC-006).

---

## Phase 9: Polish & cross-cutting

- [ ] T053 [P] Write AXOR `docs/adr/0063-linked-systems-pull-provisioning-and-sign-in.md`:
  - Cover the decisions D1–D9.
  - Record the two Complexity Tracking exceptions in plan.md: `tenantId` in the integration paths, and the unpaged systems list.
  - Add a dated amendment note to ADR-0059 §6 saying it is replaced by pull.
  - Add a note to ADR-0015 confirming no outbound client was added.
- [ ] T054 [P] Update AXOR `docs/api/routes.md` with the 5 routes. Update `TASKS.md` §15: mark the done items `[x]` with the date and how each was checked.
- [ ] T055 [P] Add the purge of `system_sign_in_codes` rows expired over 24 h to AXOR `backend/src/modules/auth/session-purge.ts`, with a test.
- [ ] T056 Add an e2e journey to AXOR `e2e/journeys.test.mjs`. An owner opens the system and the form posts to a stub system server. Assert that the code never appears in a URL or in storage (SC-007). Measure the time from the press to the stub's signed-in page and assert it is under 5 s (SC-001).
- [ ] T057 Run `pnpm check` in AXOR and `pnpm -r typecheck` plus `pnpm --filter @workspace/api-server test` in CAPRINA. All must pass.
- [ ] T058 Run quickstart.md steps 1–9 in the browser. Check mobile and desktop width in Arabic RTL, including clipping, overlap and no raw `null`. Take screenshots.
- [ ] T059 Run a log check over the test runs of both systems: grep the logs for the test secret and the issued codes, expecting 0 hits (SC-007).

---

## Dependencies & Execution Order

- **Setup (T001–T004)** → **Foundational (T005–T015)** → stories.
- **US1** needs Phase 2.
- **US2** and **US3** need US1's repository (T019) and the integration routes file (T021).
- **US4** needs only T001, T004 and T015. It can run in parallel with US1–US3, but it must be done before any shared CAPRINA deployment.
- **US5** needs T006 only.
- **US6** needs US1–US3.
- **Polish** comes last. T053 and T054 can start any time.

## Parallel examples

- **Phase 2**: T005, T007, T009 and T013 together (different files, tests first).
- **US1 tests**: T016, T017 and T018 together. Then the AXOR (T019–T024) and CAPRINA (T025–T027) streams run side by side.
- **US4**: T043–T046 together after T041 and T042.

## Implementation Strategy

1. **MVP** = Phases 1–3 (US1). The owner opens CAPRINA from AXOR. Demo it locally only, with a single company.
2. Add US2 and US3, so state and access follow AXOR.
3. US4 must finish before more than one company uses the same CAPRINA server.
4. US5 and US6, then polish. After that CAPRINA can be marked available.
