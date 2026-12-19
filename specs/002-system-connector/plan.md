# Implementation Plan: General system connector (CAPRINA first)

**Branch**: `002-system-connector` | **Date**: 2026-12-15 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/002-system-connector/spec.md`

## Summary

AXOR becomes the identity and subscription authority for linked systems, starting with CAPRINA.
AXOR only answers requests; it never calls a system (research D1):

- A company owner or admin presses "Open the system". AXOR issues a 60-second one-time code, and the
  browser posts it to CAPRINA.
- CAPRINA exchanges the code with AXOR over a signed server-to-server request (D2). It then creates
  or updates its own tenant and user and opens its usual session through an HttpOnly hand-off cookie
  (D5).
- CAPRINA re-reads the tenant's access and the user's membership from AXOR every 60 s, through its
  existing subscription gate (D6, D7).
- In the same change, CAPRINA's company isolation gaps are closed and guarded by a test (D8).

## Technical Context

**Language/Version**: TypeScript, Node.js 22+ (AXOR), Node.js 24 (CAPRINA)

**Primary Dependencies**:
- AXOR: Fastify, Drizzle, Zod, `node:crypto`. No new dependency.
- CAPRINA: Express 5, Drizzle, `jsonwebtoken`, `cookie-parser` (already installed), Node's built-in
  `fetch` for the calls to AXOR.
- New: `vitest` (dev only) in CAPRINA `api-server`, pending owner OK.

**Storage**:
- AXOR: MariaDB, one forward-only migration.
- CAPRINA: MySQL, `drizzle-kit push` plus a backfill script.

**Testing**:
- AXOR: Vitest unit and integration tests on `axor_test`, and an e2e journey in `e2e/`.
- CAPRINA: Vitest, new.

**Target Platform**: Linux servers behind HTTPS. AXOR and CAPRINA are on separate origins.

**Project Type**: Two web services with SPAs, in two repositories.

**Performance Goals**:
- Sign-in round trip under 5 s (SC-001).
- At most one AXOR read per tenant and per AXOR user every 60 s for each CAPRINA instance.

**Constraints**:
- No outbound request from AXOR.
- No token or code in a URL, a log or browser storage.
- 64 KB JSON bodies.
- Fixed query counts per route.
- Fail closed after 24 h without AXOR.

**Scale/Scope**:
- 5 new AXOR routes, 1 table, 1 domain rule, and 1 company panel card.
- In CAPRINA, 2 routes, 2 middleware changes, about 9 tables checked for isolation, and 6 route files
  fixed.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design.*

| Principle | Status | How |
|---|---|---|
| I. Tenant isolation from the server | Pass (exception justified below) | The tenant for a code comes from the signed-in user, never the request. The integration routes take `tenantId` in the path but are authenticated as a *system*. They read only tenants subscribed to that system's product, through a repository that requires the product id. The access rule is a pure function in `domain/`. |
| II. Secure by default | Pass | Secrets come from the environment. Production refuses `http:` URLs and weak secrets and names the variable (ADR-0016/0017 style). HMAC is compared with `timingSafeEqual`. The 64 KB limit stays. No HTML is written raw: the form is built with DOM APIs, not `innerHTML`. CSP `form-action` is widened only to configured origins and checked after build. Audit log on each sign-in. **The outbound guard is unchanged**, because AXOR makes no outbound call. |
| III. Forward-only DB | Pass | One new migration (`0016`) plus `db:lock`. No destructive statements. Tests use `axor_test`. CAPRINA: backup before `push`. |
| IV. Bounded, measured performance | Pass | No list routes. Fixed statement counts are recorded (contract table). The purge job clears old codes. Rate limits per user and per system. |
| V. Stable contracts, Arabic UI | Pass | `used_at` is added to the nullability contract. `logoUrl: null` is present but empty. The systems card uses `lib/format.ts` and Arabic labels. |
| VI. Automated guards | Pass | Integration tests cover every acceptance scenario on the AXOR side. A static isolation guard in CAPRINA. An e2e journey. `pnpm check`. |
| VII. ADR | Pass | **ADR-0063** "Linked systems: pull-based provisioning and one-time sign-in". It amends ADR-0059 §6 (pull instead of push) and TASKS.md §15. `docs/api/routes.md` is updated. |

Post-design re-check: passes with the two scoped exceptions justified in Complexity Tracking.

## Project Structure

### Documentation (this feature)

```text
specs/002-system-connector/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── axor-integration-api.md
│   └── system-side-contract.md
└── tasks.md              # next step: /speckit-tasks
```

### Source Code

```text
AXOR (this repository)
backend/src/
├── config/env.ts                          # LINKED_SYSTEMS + SYSTEM_<CODE>_URL/_SECRET, production checks
├── domain/system-access.ts                # pure access rule (+ test)
├── database/schema/system-sign-in-codes.ts
├── database/migrations/0016_system_sign_in_codes.sql
├── database/repositories/system-links.repository.ts
├── modules/systems/
│   ├── request-signature.ts               # HMAC verify (+ unit test)
│   ├── company-systems.routes.ts          # GET /company/systems, POST /company/systems/:code/sign-in
│   ├── integration.routes.ts              # /integrations/:code/... (signed)
│   └── systems.integration.test.ts        # incl. fake second system (SC-006)
├── modules/admin/catalog-admin.routes.ts  # refuse "available" without config (FR-003)
├── modules/auth/session-purge.ts          # also purge old sign-in codes
└── modules/route-inventory.ts
frontend/src/
├── company/SystemsCard.tsx                # "افتح النظام" + error states
├── lib/csp.ts, vite.config.ts             # form-action from VITE_LINKED_SYSTEM_ORIGINS
docs/adr/0063-linked-systems-pull-provisioning-and-sign-in.md
docs/api/routes.md, docs/performance/query-counts.md, TASKS.md §15, .env.example

CAPRINA (Caprina-Orders/caprina-push)
lib/db/src/schema/{tenants,users,app_settings,attendance,...}.ts
artifacts/api-server/src/
├── lib/axorClient.ts                      # signed calls to AXOR with built-in fetch
├── lib/axorSync.ts                        # state → tenant row mapping (+ test)
├── lib/tenantCache.ts                     # refresh linked tenants from AXOR (60 s)
├── middlewares/requireAuth.ts             # AXOR user check, fail closed on DB error
├── routes/axor.ts                         # POST /api/axor/sign-in, POST /api/auth/axor-handoff
├── routes/{attendance,brand,settings,export,import,manifests}.ts  # tenant filters
└── tenant-isolation.test.ts               # static guard
artifacts/caprina/src/pages/axor-callback.tsx
scripts/backfill-tenant-ids.mjs
```

**Structure Decision**: The connector is a new `modules/systems` module in AXOR, following the
existing module, repository and domain layers. The CAPRINA changes stay inside its existing
middleware and routes layout. The two repositories are changed and committed separately.

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| Constitution I: `tenantId` read from the path on `/integrations/:code/tenants/:tenantId[/users/:userId]` | The caller is a linked system authenticated by its signature, not a user; it must name which company it asks about. Reads are limited to companies subscribed to that system's product, through a repository that requires the product id, so a system can never read a company that is not its customer. Recorded in ADR-0063. | Deriving the tenant from a user session is impossible for a server-to-server call; a per-tenant secret would need a secret store per company and a rotation flow, for no gain in isolation. |
| Constitution IV: `GET /company/systems` has no `limit` | The list is bounded by `LINKED_SYSTEMS` in configuration (a handful of systems), not by data. | Paging a list of 1–5 fixed items adds a contract nobody uses. |
