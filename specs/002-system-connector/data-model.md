# Data Model: General system connector

## AXOR (MariaDB, forward-only migration `0016_system_sign_in_codes`)

### `system_sign_in_codes` (new)

| Column | Type | Rule |
|---|---|---|
| `id` | char(36) PK | UUIDv7, like every AXOR id |
| `code_hash` | char(64) | SHA-256 hex of the code; unique. The code itself is never stored. |
| `user_id` | FK `users.id` | the AXOR user who pressed "Open the system" |
| `tenant_id` | FK `tenants.id` | taken from the signed-in user, never from the request |
| `product_id` | FK `products.id` | the linked system |
| `expires_at` | datetime | `created_at` + 60 s |
| `used_at` | datetime NULL | set once by the exchange; NULL until then (add to the nullability contract) |
| `created_at` | datetime | |

- Index `(expires_at)` for the purge.
- Exchange: one conditional `UPDATE` (research D4). One affected row = success.
- Purge: rows with `expires_at` older than 24 h, in the existing purge job.

### No other AXOR table changes

- Linked systems live in configuration (`LINKED_SYSTEMS`, `SYSTEM_<CODE>_URL`,
  `SYSTEM_<CODE>_SECRET`), keyed by `products.code`.
- Access comes from the existing `tenants.status` and `subscriptions.status`.

### Domain rule (pure, `backend/src/domain/`)

`hasSystemAccess(tenantStatus, subscription | null, now) → boolean` in
`backend/src/domain/subscription-state.ts`, next to `isEntitled`.

- true when tenant is `active` AND `isEntitled(subscription, now)`: `trialing` or `active` with a
  future period end.
- false otherwise, including `past_due` and no subscription to that product.

## CAPRINA (MySQL, `drizzle-kit push` after a backup)

### `tenants` (changed)

| Column | Change |
|---|---|
| `axor_tenant_id` | new, char(36) NULL, unique (AXOR ids are UUIDs). NULL = standalone tenant, managed as today. |
| `axor_synced_at` | new, datetime NULL: last successful state read from AXOR |

Sync mapping (research D6):

| AXOR state | `plan_status` | `expires_at` |
|---|---|---|
| access = true | `active` | now + 24 h |
| access = false, company suspended or closed | `suspended` | unchanged |
| access = false, otherwise | `expired` | unchanged |

Values set when the sign-in creates a tenant (CAPRINA requires them):

- `tenants.slug` = `axor-<axorTenantId>`: unique and stable, never derived from the name.
- `tenants.plan` = `pro`: limits come from AXOR, and `pro` is the widest non-enterprise tier.
- `tenants.expires_at` = now + 24 h, as in the mapping above.
- `tenants.is_active` = true.

### `users` (changed)

| Column | Change |
|---|---|
| `axor_user_id` | new, char(36) NULL. Unique together with `tenant_id` (`users_tenant_axor_user_uq`). |

- AXOR users get role `admin` and a random password hash nobody knows; they sign in only through
  AXOR.
- `users.username` = `axor-<axorUserId>`: unique and stable. If that username already belongs to a
  user that is not linked to the same AXOR user, the sign-in fails. The fail page shows, and the
  sign-in never links to the existing user.
- `users.display_name` = the AXOR full name, or the email when the name is empty.

### Isolation (research D8)

- Gets `tenant_id` (company data held directly): `app_settings`, `attendance`, `employee_kpis`,
  `employee_daily_logs`, `session_logs`.
- Each checked during implementation: `movements`, `warehouse_stock`, `shipping_financial_invoices`,
  `product_variants`.
  - If always reached through a filtered parent (product, warehouse, manifest), it goes on the child
    allowlist with its parent named.
  - Otherwise it gets `tenant_id`.
- Backfill: rows existing before the change get the id of the one tenant they belong to today. A
  server with several tenants and shared `app_settings` copies the settings per tenant.
