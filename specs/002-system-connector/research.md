# Research: General system connector (CAPRINA first)

Facts read from the code on 2026-12-15, then the decisions they lead to.

## Facts found

- **AXOR makes no outbound requests at all.** `backend/src/outbound-safety.test.ts` fails on any HTTP
  client, `fetch(`, socket or request-derived URL (ADR-0015). Pushing to a system would add the
  first outbound client, an SSRF surface, a retry worker and a new ADR-0015 exception.
- **AXOR tenants have no logo yet.** `tenants` holds name, status and contact fields only; the logo is
  part of the ADR-0059 wizard, not built.
- **AXOR CSP** sets `form-action 'self'` (`frontend/src/lib/csp.ts`). A form POST to CAPRINA's origin
  is blocked unless that origin is added at build time.
- **CAPRINA runs on MySQL/MariaDB, not PostgreSQL.** `lib/db` uses `drizzle-orm/mysql-core` and
  `mysql2`; `replit.md` is out of date. Schema changes go through `drizzle-kit push` (no migration
  files).
- **CAPRINA already has tenants and a subscription gate.** `tenants` (plan, `plan_status`
  active|grace|expired|suspended, `expires_at`, `is_active`) and `middlewares/checkSubscription.ts`
  answering 403 `subscription_expired`, backed by a 15-second in-memory cache (`lib/tenantCache.ts`).
- **CAPRINA sessions** are a 7-day JWT sent as `Authorization: Bearer`. The user's `is_active` is
  re-read from the database only for the `custom` role; on a database error it falls back to the
  token (fails open).
- **CAPRINA isolation gaps.**
  - Routes with no tenant filter: `attendance`, `brand`, `settings`, `export`, `import`, `manifests`.
  - Tables with no `tenant_id`: `app_settings`, `attendance`, `employee_kpis`,
    `employee_daily_logs`, `movements`, `product_variants`, `warehouse_stock`,
    `shipping_financial_invoices`, `session_logs`.
  - Some are children reached through a filtered parent (variants through products); each needs
    checking, not assuming.
- **CAPRINA has no test runner.** No `vitest`/`jest` in any package, no `test` script.

## Decisions

### D1. Pull, not push: the system asks AXOR

- **Decision:** AXOR exposes signed read endpoints; CAPRINA calls them. AXOR never calls CAPRINA.
  The browser carries the one-time code to CAPRINA in a form POST; CAPRINA exchanges it with AXOR.
  CAPRINA refreshes each linked tenant's state from AXOR when its cache entry expires (60 s).
- **Rationale:** keeps AXOR's "no outbound request" guard intact (no SSRF surface, no ADR-0015
  exception, no allowlist to keep). No outbox table, no retry worker: the latest state is read when
  needed, so lost, repeated or out-of-order deliveries cannot happen. AXOR restarts lose nothing.
- **Alternatives:** push with an outbox and retries (ADR-0059 §6 as written): more code in AXOR, the
  first outbound client, and still needs a fallback read when CAPRINA was down. Rejected.
- **Spec effect:** FR-002, FR-005, FR-007, Story 2 and SC-005 are reworded from "AXOR sends" to "the
  system obtains". The company appears in CAPRINA at its first sign-in, not at subscription time;
  nobody can use it before then. ADR-0059 §6 is amended by the new ADR.

### D2. Request signing

- **Decision:** every system-to-AXOR request carries `X-Axor-System`, `X-Axor-Timestamp` (Unix
  seconds) and `X-Axor-Signature` = hex HMAC-SHA256 with that system's secret over
  `timestamp + "\n" + METHOD + "\n" + path-with-query + "\n" + hex SHA-256 of the body`. AXOR rejects a
  missing or wrong signature, a timestamp more than 300 s away, and a system code that does not match
  the path. Comparison with `timingSafeEqual`. `node:crypto` only, no new dependency.
- **Rationale:** binds the secret to the exact request; the 5-minute window limits replay. The only
  write (code exchange) is single use by itself.
- **Alternatives:** a bare bearer secret (replayable, and seen in full by any proxy that logs
  headers); mTLS (operations cost, no gain at this scale).

### D3. System configuration

- **Decision:** env `LINKED_SYSTEMS=caprina` (comma list of product codes), then per code
  `SYSTEM_<CODE>_URL` (origin the browser posts to) and `SYSTEM_<CODE>_SECRET` (≥ 32 chars).
  Validated in `config/env.ts` with Zod. Production refuses a non-`https:` URL or a weak secret, in
  the ADR-0017 style. Optional `SYSTEM_<CODE>_SECRET_PREVIOUS` for rotation, verify only.
- **Frontend:** the build reads the same origins (`VITE_LINKED_SYSTEM_ORIGINS`) into CSP
  `form-action`. `check-dist.mjs` keeps checking the built CSP.
- **Catalog gate (FR-003):** marking a product `available` is refused when its code is in
  `LINKED_SYSTEMS` but its URL or secret is missing. A product not in `LINKED_SYSTEMS` behaves as
  today (no "Open the system" button).

### D4. Sign-in code

- **Decision:** 32 random bytes, base64url. Only its SHA-256 is stored, in a new table
  `system_sign_in_codes`, with user, tenant, product, `expires_at` = now + 60 s, `used_at`. The
  exchange is one `UPDATE ... SET used_at = now WHERE hash = ? AND used_at IS NULL AND expires_at >
  now AND product_id = ?`; one affected row means success. Rows older than a day are purged by the
  existing purge job pattern (ADR-0025).
- **Who may create one:** tenant role `owner` or `admin`, company `active`, a subscription to that
  product with access (D6). Audit log `system.sign_in` with tenant, user, product; never the code.

### D5. Session hand-off inside CAPRINA

- **Decision:** `POST /api/axor/sign-in` (urlencoded, 4 KB limit) exchanges the code. It upserts the
  tenant by `axor_tenant_id` and the user by `axor_user_id` (role `admin`, random unusable password
  hash), signs CAPRINA's usual JWT, and puts it in an HttpOnly, Secure, SameSite=Lax cookie
  `caprina_handoff` valid 60 s. Then 303 to `/axor-callback`. That page calls
  `POST /api/auth/axor-handoff` (same origin), which returns the token as `/api/auth/login` does and
  clears the cookie.
- **Rationale:** the token never appears in a URL, and the SPA keeps its current token handling.
- **Alternatives:** token in a redirect URL fragment (leaks to history and extensions); an HTML page
  with inline script (CSP inline script). Rejected.

### D6. Access rule and mapping into CAPRINA

- **Decision:** access = AXOR company `active` AND the existing `isEntitled` rule for the
  subscription to that product (`trialing` or `active` with a future period end; `past_due` has no
  access, as everywhere else in AXOR). `hasSystemAccess` in `domain/subscription-state.ts` returns
  this; the exchange and state endpoints use it.
- **CAPRINA mapping** for linked tenants:
  - access → `plan_status = active` and `expires_at = now + 24 h`, refreshed on every sync.
  - no access → `plan_status = expired`, or `suspended` when the company is suspended or closed.
  - `name` ← AXOR name.
  - The existing `checkSubscription` then works unchanged.
- **AXOR down:** CAPRINA keeps the last synced row, so access lasts at most 24 h after the last
  successful sync, then fails closed. Errors are logged, never a 500 to the user.

### D7. Users removed or disabled in AXOR (FR-015)

- **Decision:** for users with `axor_user_id`, `requireAuth` checks
  `GET /integrations/{code}/tenants/{t}/users/{u}` through a 60-second cache: not a member with
  owner/admin role, or not `active`, means 401 and the session ends. On AXOR error, the last answer
  is used for up to 24 h, then fail closed.
- The `custom`-role fallback that trusts the token on a database error becomes fail-closed (503).

### D8. Isolation fix in CAPRINA (FR-017, FR-018)

- **Decision:**
  - Add `tenant_id` to the tables in "Facts" that hold company data directly.
  - Backfill existing rows to the single existing tenant, or to NULL for super-admin-only rows. The
    backfill is a script, run after a backup.
  - Filter every query through `getTenantId`.
  - For child tables, filter through a join to the parent.
- **Guard:** a static test lists every route file and every schema table. A route file must call
  `getTenantId`, or be on a short allowlist with a reason (`health`, `index`). A table must have
  `tenant_id`, or be on a child allowlist naming its parent.
- **Test runner:** add `vitest` as a dev dependency of `api-server` (new dependency; needs owner OK),
  matching AXOR's runner.

### D9. Who is in scope

- CAPRINA modules per plan: out of scope (spec Assumptions).
- Logo: out of scope until AXOR stores a company logo (ADR-0059 wizard). The state contract keeps a
  `logoUrl: null` field so adding it later is not a contract change.
