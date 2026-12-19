# Contract: AXOR endpoints for linked systems

Base: `/api/v1`. JSON only, 64 KB limit (ADR-0015). Same shapes as the rest of the API: success is
`{ "data": ... }`, an error is `{ "error": { "code": "UPPER_SNAKE", "message": "..." } }`. The codes
below are the `error.code` values; the success bodies below are the `data` value.

## A. Company panel (signed-in AXOR user, access token)

### `GET /company/systems`

Linked systems the company subscribes to.

```json
{ "items": [ { "code": "caprina", "name": "CAPRINA", "access": true, "canOpen": true } ] }
```

- `canOpen` is false for roles other than owner/admin, or when `access` is false.
- Only products in `LINKED_SYSTEMS` are listed.

### `POST /company/systems/:code/sign-in`

Creates a one-time code. Requires owner/admin, company active, access true.

```json
{ "action": "https://caprina.example/api/axor/sign-in", "code": "<43 chars base64url>", "expiresInSeconds": 60 }
```

| Status | `error` | When |
|---|---|---|
| 403 | `FORBIDDEN` | role is not owner/admin |
| 403 | `SYSTEM_ACCESS_DENIED` | no subscription with access, or company not active |
| 404 | `NOT_FOUND` | code is not a linked system |

- Rate limit: per user, 10 per minute.
- Audit: `system.sign_in`.
- The frontend builds a hidden form with `action` and one field `code`, then submits it at once. It
  never stores the code.

## B. System to AXOR (signed, research D2)

Headers on every request:

- `X-Axor-System: caprina`
- `X-Axor-Timestamp: <unix seconds>`
- `X-Axor-Signature: <hex HMAC-SHA256>`

Any signature failure answers 401 `INVALID_SIGNATURE`, with no detail about which
check failed. Rate limit: per system, `SYSTEM_RATE_LIMIT_PER_MINUTE` (default 6000; each CAPRINA instance reads each active tenant and user about once a minute).

### `POST /integrations/:code/sign-in/exchange`

Request:

```json
{ "code": "<the code from the form>" }
```

Response 200:

```json
{
  "user": { "id": 17, "fullName": "…", "email": "…", "role": "owner" },
  "tenant": { "id": 42, "name": "…", "status": "active", "logoUrl": null },
  "subscription": { "status": "trialing", "currentPeriodEnd": "2027-01-14T00:00:00Z" },
  "access": true
}
```

- `currentPeriodEnd` may be null.
- 400 `INVALID_CODE` covers an unknown, used, expired or other-system code, all with
  the same answer.

### `GET /integrations/:code/tenants/:tenantId`

- 200: the `tenant`, `subscription` and `access` parts above.
- 404 when the tenant never subscribed to this system.

### `GET /integrations/:code/tenants/:tenantId/users/:userId`

- 200: `{ "active": true, "role": "owner" }`.
- `active` is false when the user is disabled, is no longer in that tenant, or is not owner/admin.
  The answer is never 404, so it does not reveal whether a user exists.

## Query counts

The new routes are added to `route-inventory.ts` and `docs/performance/query-counts.md`. Measured counts include the user-token check (1 statement) and transaction control:

| Route | Statements |
|---|---|
| `GET /company/systems` | 2 (auth + 1) |
| `POST /company/systems/:code/sign-in` | 6 (auth + read + BEGIN, code, audit, COMMIT) |
| `POST /integrations/:code/sign-in/exchange` | 2 |
| `GET /integrations/:code/tenants/:tenantId` | 1 |
| `GET /integrations/:code/tenants/:tenantId/users/:userId` | 1 |
