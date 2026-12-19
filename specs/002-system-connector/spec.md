# Feature Specification: General system connector (CAPRINA first)

**Feature Branch**: `002-system-connector`

**Created**: 2026-12-15

**Status**: Draft

**Input**: User description: "A general system connector in AXOR to link any external system (first
CAPRINA for orders and inventory, then STARK for shipping with the same mechanism). CAPRINA is a system
inside AXOR: a catalog product with code `caprina`; any company subscribes and opens it with single
sign-on. AXOR is the source of truth for the company, logo, plan and subscription status. Provisioning
is server to server with an HMAC-signed request, one shared secret per system, and the system's address
in an allowlist; the system stores `axor_tenant_id`. Single sign-on: an 'Open the system' button in the
company panel, a random one-time code valid 60 seconds sent by form POST (not a JWT, not in the URL);
the system exchanges it with AXOR directly and opens its own session. The system checks the subscription
on every request; an expired or canceled subscription gets 403 and the data stays. Fix company isolation
in CAPRINA (files and tables without a tenant filter) before shared operation. CAPRINA stays locked in
the catalog until the link is complete. Tests for integration failure, session expiry and subscription
cancellation, and a test that adding a new system needs no essential change to accounts and
subscriptions. CAPRINA code in `Caprina-Orders/caprina-push`. Builds on ADR-0059 §6 and section 15 of
TASKS.md."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A company owner opens CAPRINA from AXOR with one click (Priority: P1)

A company owner has an AXOR account and a trial or paid subscription to CAPRINA. In the company panel
they see CAPRINA among their systems with an "Open the system" button. One click takes them into
CAPRINA, already signed in, inside their own company's data, showing their company name (and logo, once AXOR stores one). They
never create a second account or type a second password.

**Why this priority**: This is the whole point of the link. Without it, a subscription to CAPRINA in
AXOR gives the customer nothing they can use.

**Independent Test**: Create a company in AXOR, subscribe it to CAPRINA, press "Open the system", and
check that CAPRINA opens signed in as that owner, in that company, with its name.

**Acceptance Scenarios**:

1. **Given** a company owner with an active or trial CAPRINA subscription, **When** they press "Open
   the system", **Then** CAPRINA opens signed in, within 5 seconds, showing only that company's data.
2. **Given** the same owner, **When** they press the button a second time on another day, **Then** they
   land in the same CAPRINA company, with all data they entered before.
3. **Given** a sign-in code that was already used, or is older than 60 seconds, **When** anyone submits
   it to CAPRINA, **Then** CAPRINA refuses it and no session opens.
4. **Given** a company member without access to the system (see FR-012), **When** they view the company
   panel, **Then** the button is not offered, and a direct attempt is refused.

---

### User Story 2 - The company's details reach the system automatically (Priority: P1)

When a company subscribes to CAPRINA, CAPRINA gets that company created on its side without anyone
doing it by hand. When the company later changes its name, or its subscription changes state,
CAPRINA learns about it.

**Why this priority**: Sign-in (Story 1) needs the company to exist in CAPRINA first, and access control
(Story 3) needs the current subscription state.

**Independent Test**: Subscribe a company to CAPRINA and check the company exists in CAPRINA, linked to
its AXOR id. Change the company name in AXOR and check CAPRINA shows the new name.

**Acceptance Scenarios**:

1. **Given** a company that subscribed to CAPRINA, **When** its first user opens the system,
   **Then** a matching company exists in CAPRINA, linked to the AXOR company.
2. **Given** a linked company, **When** its name or subscription state changes in AXOR, **Then**
   CAPRINA reflects the change within 1 minute.
3. **Given** AXOR is unreachable for a while, **When** it comes back, **Then** CAPRINA picks up the
   latest state within 1 minute with no manual step. If AXOR stays unreachable for more than 24 hours,
   CAPRINA refuses access until it can check again.
4. **Given** a message to CAPRINA that is not signed with that system's secret, or whose signature does
   not match its content, or that is older than 5 minutes, **When** it arrives, **Then** CAPRINA
   rejects it and changes nothing.

---

### User Story 3 - No subscription, no access; the data stays (Priority: P1)

When a company's CAPRINA subscription ends (expired or canceled), every user of that company is stopped
inside CAPRINA on their next action, including sessions already open. Their data is kept. If the
company renews, access returns with all data in place.

**Why this priority**: Without it, the platform cannot charge for the system. Keeping the data protects
the customer.

**Independent Test**: Open CAPRINA for a company, cancel its subscription in AXOR, and check the next
action in the open CAPRINA session is refused. Renew and check access and data come back.

**Acceptance Scenarios**:

1. **Given** an open CAPRINA session, **When** the company's subscription becomes expired or canceled,
   **Then** the next request in that session is refused with a clear "subscription ended" message and a
   link back to AXOR to renew, within 1 minute of the change.
2. **Given** an ended subscription, **When** the company renews, **Then** the next "Open the system"
   works and all earlier data is there.
3. **Given** an ended subscription, **When** any time passes, **Then** none of the company's CAPRINA
   data is deleted by this feature.

---

### User Story 4 - Companies on one CAPRINA server cannot see each other (Priority: P1)

Many companies share one CAPRINA server. A user of one company can never read or change data of another
company: orders, products, stock, employees, salaries, settings, brand name and logo.

**Why this priority**: Shared operation is unsafe until this holds. A review of the same code base
(STARK) found salary, settings and brand data with no company filter (ADR-0059, Consequences).

**Independent Test**: Create two companies in CAPRINA with data in every area. As an admin of the first,
try to list, open, edit and delete each kind of record of the second. Every attempt fails.

**Acceptance Scenarios**:

1. **Given** two companies on one CAPRINA server, **When** an admin of company A requests any record of
   company B by its id, **Then** the request fails as if the record did not exist.
2. **Given** two companies, **When** company A changes its brand name, logo or settings, **Then**
   company B's are unchanged.
3. **Given** a new CAPRINA route or table added later without a company filter, **When** the checks run,
   **Then** they fail and name the route or table.

---

### User Story 5 - The platform team turns CAPRINA on when it is ready (Priority: P2)

CAPRINA stays "coming soon" in the AXOR catalog and cannot be subscribed to until the platform team
marks it available. Until then a company cannot start a CAPRINA trial.

**Why this priority**: Prevents customers from paying for a system before the link is complete.

**Independent Test**: With CAPRINA "coming soon", try to start a trial as a company; it is refused.
Mark it available; the trial works.

**Acceptance Scenarios**:

1. **Given** CAPRINA is not marked available, **When** a company tries to subscribe, **Then** it is
   refused and the catalog shows it as coming soon.
2. **Given** CAPRINA's connection settings are missing on the AXOR server, **When** the platform team
   tries to mark it available, **Then** AXOR refuses and says which setting is missing.

---

### User Story 6 - Adding the next system is configuration, not a rewrite (Priority: P2)

After CAPRINA, the platform links STARK (shipping) the same way. Linking a new system means: a catalog
product, its connection settings, and the system implementing the same small contract on its side.
Accounts, plans, trials and subscriptions in AXOR do not change.

**Why this priority**: The platform plans several systems. A connector built for CAPRINA only would be
redone for each.

**Independent Test**: In tests, register a second fake system with its own settings and secret, and run
provisioning, sign-in and access checks against it, with no change to the accounts or subscriptions
code.

**Acceptance Scenarios**:

1. **Given** a second system registered by configuration only, **When** a company subscribes and
   opens it, **Then** provisioning and sign-in work exactly as for CAPRINA.
2. **Given** two linked systems, **When** a message or sign-in code made for one is sent to the other,
   **Then** it is refused.

### Edge Cases

- CAPRINA is down when the owner presses "Open the system": the browser cannot reach it, and the
  code expires unused after 60 seconds. Pressing again later works.
- The sign-in code is intercepted or replayed: it is single use, expires in 60 seconds, is bound to one
  system, and is never placed in a URL, log line or browser storage.
- The owner presses the button twice quickly: each press gets its own code; only one session per press.
- The company is suspended or closed in AXOR (not only the subscription): CAPRINA treats it as no access.
- The AXOR user is disabled or removed from the company: their next CAPRINA request is refused.
- A provisioning message arrives twice, or out of order: the result is the same as delivering the
  latest state once.
- A company that used CAPRINA standalone before (existing data, no AXOR link): out of scope; see
  Assumptions.
- The shared secret is rotated: for a short overlap both old and new secrets are accepted, then only the
  new one.
- Two AXOR companies with the same name: CAPRINA links by AXOR company id, never by name.

## Requirements *(mandatory)*

### Functional Requirements

**Connector in AXOR (general, any system)**

- **FR-001**: AXOR MUST hold, per linked system, a system code that matches a catalog product, the
  system's base address, and a shared secret. The secret MUST come from server configuration, never
  from the database, the browser or the code.
- **FR-002**: AXOR MUST NOT make requests to any system. Systems call AXOR; the browser carries the
  sign-in code. AXOR's outbound safety rule (ADR-0015) stays unchanged. A system's address is used
  only as a form target and comes from server configuration.
- **FR-003**: A product MUST NOT be marked available unless its system's connection settings are
  complete and valid.
- **FR-004**: Adding a system MUST NOT require changes to accounts, plans, trials or subscriptions.

**Provisioning (AXOR to system)**

- **FR-005**: The system MUST obtain the company's current state from AXOR at first sign-in and
  again at least every 60 seconds while it is in use. The state is the AXOR company id, name, logo
  (empty until AXOR stores logos), company status, subscription status and period end.
- **FR-006**: Each message MUST carry a signature over its content and a timestamp, made with that
  system's secret. The system MUST reject a missing or wrong signature and a timestamp older than 5
  minutes.
- **FR-007**: The system MUST always apply the latest state it read. When AXOR cannot be reached,
  the system MUST keep the last state for at most 24 hours, then refuse access.
- **FR-008**: The system MUST store the AXOR company id on its company and find companies by it.

**Single sign-on**

- **FR-009**: The company panel MUST show each linked system the company subscribes to, with an "Open
  the system" action for users allowed to use it.
- **FR-010**: Opening a system MUST create a random one-time code, valid 60 seconds, bound to that
  user, company and system, and send it to the system in the body of a form submission. The code MUST
  NOT appear in a URL, and no access token MUST be passed to the system.
- **FR-011**: The system MUST exchange the code with AXOR server to server, signed as in FR-006. AXOR
  MUST answer with the user's identity, their AXOR role, the company id and the subscription state,
  and mark the code used. A used, expired or other-system code MUST be refused.
- **FR-012**: Company owners and admins MUST be able to open a linked system, and enter it as
  administrators of their company there. Other AXOR roles MUST NOT be offered the action. People who
  work only inside the system (employees, couriers) keep being managed inside that system.
- **FR-013**: The system MUST create or update its local user for the AXOR user on first sign-in,
  linked by AXOR user id, and MUST NOT need a separate password for that user.

**Access control in the system**

- **FR-014**: The system MUST refuse every request of a company whose subscription is expired or
  canceled, or whose company is suspended or closed, with a 403 and the `subscription_expired` code, before
  any other check. Open sessions MUST be refused on their next request.
- **FR-015**: Users signed in through AXOR MUST lose access within 1 minute when they are disabled or
  removed from the company in AXOR, while AXOR is reachable; otherwise FR-007 applies.
- **FR-016**: No data MUST be deleted because a subscription ended.

**CAPRINA company isolation**

- **FR-017**: Every CAPRINA table holding company data MUST carry the company id, and every query MUST
  filter by the signed-in user's company. Today's gaps, starting with salaries and attendance,
  settings, brand and site content, MUST be closed.
- **FR-018**: An automated check MUST fail when a CAPRINA route reads company data without the company
  filter, or a company table lacks the company id.

**Catalog**

- **FR-019**: CAPRINA MUST stay "coming soon" in the catalog until the platform team marks it
  available, and no company MUST be able to subscribe before that.

**Audit and failure**

- **FR-020**: AXOR MUST record in the audit log each sign-in into a system, and MUST log each system
  request refused for a bad signature. Secrets and sign-in codes MUST NOT appear in logs.
- **FR-021**: When a sign-in fails or AXOR cannot be reached, the user MUST see a clear Arabic message
  with a way back to AXOR. The system MUST log each failed call to AXOR, without secrets or codes.

### Key Entities

- **Linked system**: a catalog product that runs as a separate application. Has a code (e.g.
  `caprina`), a base address and a shared secret held in server configuration.
- **Tenant state**: the company's current state, read by the system from AXOR on demand with a
  signed, timestamped request.
- **Sign-in code**: single use, 60 seconds, bound to one user, company and system.
- **System company (in CAPRINA)**: CAPRINA's company record, carrying the AXOR company id and the
  latest subscription state.
- **System user (in CAPRINA)**: CAPRINA's user for an AXOR owner or admin, linked by AXOR user id.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A subscribed company owner reaches their CAPRINA dashboard from the AXOR company panel in
  one click and under 5 seconds, without a second password.
- **SC-002**: 100% of sign-in codes that are reused, older than 60 seconds or meant for another system
  are refused in tests.
- **SC-003**: After a subscription ends, 100% of requests in open CAPRINA sessions of that company are
  refused within 1 minute; after renewal, 100% of earlier data is present.
- **SC-004**: In a two-company test covering every CAPRINA data area, 0 cross-company reads or writes
  succeed.
- **SC-005**: Changes to company name or subscription state reach CAPRINA within 1 minute while both
  are up, and within 1 minute of AXOR coming back after an outage, with no manual step.
- **SC-006**: A second, fake system is linked in tests with configuration only, and 0 lines change in
  the accounts, plans, trials or subscriptions code.
- **SC-007**: 0 secrets or sign-in codes appear in AXOR or CAPRINA logs, URLs or browser storage during
  the test runs.

## Assumptions

- "Access allowed" means company status `active` and a subscription to that system that AXOR's
  existing entitlement rule (`isEntitled`, ADR-0007) accepts: `trialing` or `active` with a future
  period end. `past_due`, `canceled` and `expired`, or company `suspended` or `closed`, mean no access.
  (Corrected 2026-12-15 during implementation: the first draft let `past_due` keep access, which would
  have duplicated and contradicted the platform rule.)
- CAPRINA keeps its own database (MySQL, despite its old notes saying PostgreSQL); AXOR keeps MariaDB. There is no shared
  database; all exchange is server to server.
- The CAPRINA code base to change is `Caprina-Orders/caprina-push` (latest, linked to the GitHub
  repository). Its existing tenants table is reused.
- CAPRINA modules per plan (locking sections like ADR-0059 §3 and §7) are out of scope here; every
  subscribed company gets all of CAPRINA. That can follow with the same plan features mechanism.
- CAPRINA shows the company name from AXOR. AXOR has no company logo yet (ADR-0059 wizard), so
  CAPRINA keeps its own per-company logo until then; the state carries an empty logo field.
- Existing standalone CAPRINA customers and their data are not migrated into AXOR by this feature.
- Linking STARK itself is a later feature that reuses this connector; only a fake second system is
  tested here.
- Both servers' clocks are kept in sync (NTP), which the 5-minute message window relies on.
- Online payment is out of scope; renewal stays manual (ADR-0052).
