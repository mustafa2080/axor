# Data model: Per-account rate limits

No database entity changes. The "data" is counters in memory (or `shared_counters` for the auth group
when `SHARED_STATE=database`, unchanged).

## Counting key

| Key | When | Form |
|-----|------|------|
| User key | Signed-in group route, valid bearer access token | `user:<users.id>` (UUID; no token, email or password) |
| Address key | No or invalid token, or a pre-session auth route | IPv4 as is; IPv6 by /64 prefix; IPv4-mapped IPv6 as IPv4 |

The DB store hashes every key with SHA-256 before writing (`shared-counters.repository.ts`).

## Allowances (per minute; memory counters are divided by `API_INSTANCES`, ADR-0044)

| Group | File | User key | Address key (no session) |
|-------|------|----------|--------------------------|
| company | `modules/company/company.routes.ts` | 60 | 60 |
| members | `modules/members/members.routes.ts` | 60 | 60 |
| subscriptions | `modules/subscriptions/subscriptions.routes.ts` | 60 | 60 |
| admin: audit, catalog, dashboard, overview, site, subscriptions, tenants | `modules/admin/*-admin.routes.ts` | 120 | 120 |
| admin: media, platform-users | same | 30 | 30 |
| admin dashboard export / search (route level) | `dashboard-admin.routes.ts` | 10 / 60 (inherit the group key) | 10 / 60 |
| auth, session routes (`/auth/me`, change-password, sessions, revoke-others, email-verification/request) | `modules/auth/auth.routes.ts` | 30 | `AUTH_RATE_LIMIT_PER_MINUTE` |
| auth, pre-session routes | same | never | `AUTH_RATE_LIMIT_PER_MINUTE` (300) |
| office ceiling (all signed-in groups and auth session routes together) | `app.ts` | counts user-key requests, keyed by address | `RATE_LIMIT_OFFICE_PER_MINUTE` (6000) |
| catalog, site, media, health, 404 | unchanged | — | unchanged |

## Validation (start-up, `config/env.ts`)

- `RATE_LIMIT_OFFICE_PER_MINUTE`: integer 1..1,000,000, default 6000.
- `AUTH_RATE_LIMIT_PER_MINUTE`: integer 1..100,000, default 300.
- Invalid: the server does not start; the message names the variable, not its value.

## State transitions

A key's counter starts on its first request, resets at the end of its 1-minute window. When it is over
its allowance: 429 + `Retry-After` (seconds left). A session that expires mid-window moves its later
requests to the address key.
