# Quickstart: validate the system connector locally

## Prerequisites

- MariaDB on 3306 with `axor_dev` and `axor_test` (AXOR), plus a separate `caprina_dev` database for
  CAPRINA.
- Shared values in both `.env` files. Use local test values only, never a real secret:
  - AXOR: `LINKED_SYSTEMS=caprina`, `SYSTEM_CAPRINA_URL=http://localhost:<caprina port>`,
    `SYSTEM_CAPRINA_SECRET=<32+ random chars>`,
    `VITE_LINKED_SYSTEM_ORIGINS=http://localhost:<caprina port>`.
  - CAPRINA: `AXOR_API_URL=http://localhost:4000/api/v1`, and `AXOR_SYSTEM_SECRET` equal to the
    AXOR value.

## Automated checks

- AXOR: `pnpm check`. It covers:
  - the signature and code unit tests;
  - the integration tests for exchange, reuse, expiry, wrong system, removed user and canceled
    subscription;
  - the fake second system test (SC-006);
  - the unchanged outbound-safety guard.
- CAPRINA: `pnpm --filter @workspace/api-server test`. It covers the isolation guard, the
  two-tenant isolation test, the sign-in route with AXOR stubbed, and the state mapping.

## Manual end-to-end check (browser)

1. Start AXOR (`api`, `frontend`) and CAPRINA (API and web).
2. In the AXOR platform dashboard, mark CAPRINA available. Then remove `SYSTEM_CAPRINA_SECRET` and
   restart: marking it available is now refused and names the missing setting. Put the secret back.
3. As a company owner, start a CAPRINA trial. The company panel shows CAPRINA with "افتح النظام".
4. Press it. CAPRINA opens signed in within 5 seconds, showing the company name. The address bar,
   history and storage hold no code and no token in a URL.
5. Resubmit the same form (browser back, then resubmit). It is refused.
6. In the platform dashboard, cancel the subscription. Within 1 minute the next CAPRINA action shows
   "subscription ended" with a link back to AXOR. Renew it. The data is still there.
7. Remove the owner from the company in AXOR. Within 1 minute their CAPRINA session ends.
8. Create a second company, open CAPRINA for it, and try ids from the first company in CAPRINA's
   API. Every attempt returns 404 or 403.
9. Check mobile and desktop width in Arabic RTL: the systems card and the error states show no
   clipping and no raw `null`.
