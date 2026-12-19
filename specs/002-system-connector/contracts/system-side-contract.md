# Contract: what a linked system implements (CAPRINA first)

Any system linked to AXOR implements these four things. STARK will implement the same.

1. **`POST {SYSTEM_URL}/api/axor/sign-in`**
   - Takes `application/x-www-form-urlencoded` with one field `code`, at most 4 KB.
   - Exchanges the code with AXOR, signed (axor-integration-api.md B).
   - Upserts the tenant by AXOR tenant id and the user by AXOR user id.
   - Opens the system's own session without putting any token in a URL. In CAPRINA: the
     `caprina_handoff` cookie, then a 303 to `/axor-callback` (research D5).
   - On any failure it answers 303 to `/login?axor=failed`, and the page shows: «مش قادرين نفتح
     النظام دلوقتي، ارجع لـ AXOR وجرّب تاني».
2. **Per-request access check**
   - For a linked tenant, refresh the state from `GET /integrations/{code}/tenants/{id}` when it is
     older than 60 s, and refuse with 403 `subscription_expired` when there is no access.
   - Keep the last state for 24 h when AXOR cannot be reached.
3. **Per-request user check**
   - For a user signed in through AXOR, the same rule through `GET .../users/{id}`. Not active means
     401.
4. **Secret handling**
   - `AXOR_API_URL` and `AXOR_SYSTEM_SECRET` come from the environment.
   - The system refuses to start in production without them, or with an `http:` URL.
   - Neither the secret nor the code is ever logged.
