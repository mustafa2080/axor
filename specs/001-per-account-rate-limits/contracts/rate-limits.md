# Contract: rate limits of the HTTP API

What a client and an operator can rely on. No route, request or response shape changes.

## Refusal (unchanged, FR-007)

```http
HTTP/1.1 429 Too Many Requests
Retry-After: <seconds until the counter resets>
Content-Type: application/json

{ "error": { "code": "TOO_MANY_REQUESTS", "message": "..." } }
```

## Counting rules

1. A request to a signed-in group with a valid `Authorization: Bearer <access token>` is counted
   against its user (per group) **and** against its address in the office ceiling (all signed-in groups
   together). Either one over its allowance: 429.
2. A request to a signed-in group without a valid token is counted against its address with the
   group's allowance, as before, and then gets 401 from `authenticate` if still allowed.
3. Pre-session auth routes (`/auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout`,
   `/auth/password-reset/*`, `/auth/email-verification/confirm`) are always counted against the address, whatever
   `Authorization` says.
4. Failed-login throttles (per address+email, per email) are separate and unchanged: 429 from the
   service with its own `Retry-After`.
5. Public groups (catalog, site, media, health, unknown paths): per address, unchanged.

Numbers per group: [data-model.md](../data-model.md).

## Operator settings (env, validated at start-up)

| Variable | Default | Range | Meaning |
|----------|---------|-------|---------|
| `RATE_LIMIT_OFFICE_PER_MINUTE` | 6000 | 1..1,000,000 | Signed-in requests per minute from one address, all signed-in groups together |
| `AUTH_RATE_LIMIT_PER_MINUTE` | 300 | 1..100,000 | Pre-session auth requests per minute from one address |
| `API_INSTANCES` | 1 | 1..64 | Existing; in-memory limits are divided by it |

An invalid value stops the server with a message that names the variable and not the value.
