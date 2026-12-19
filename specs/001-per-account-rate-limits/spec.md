# Feature Specification: Per-account rate limits for signed-in routes

**Feature Branch**: `001-per-account-rate-limits`
**Created**: 2026-12-14
**Status**: Draft
**Input**: User description: "Per-account rate limits for signed-in routes. Today every route group of
the AXOR API counts its rate limit per client IP address, so a whole company office behind one router
is refused with 429 in normal use (load test: 245 people behind one address, 100% refused; proposal
P1). On routes that require a session, count per signed-in user and add a per-address ceiling sized
for an office. Pre-session auth routes stay per address with a higher, configurable allowance; the
failed-login counters stay. Keep guessing and scraping slowed down, work with several instances, keep
the 429 body and Retry-After, and come with tests and an ADR."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A whole office works through one address (Priority: P1)

A company of a few hundred employees uses AXOR from one office. Their router shows the platform one
network address. Each employee works in the company panel through the day: profile, members,
subscriptions. Today the whole office shares one allowance, it is used up in seconds, and everyone gets
"too many requests". After this change each employee has their own allowance, so the office works
normally.

**Why this priority**: This blocks every B2B customer larger than a few dozen people. It is the first
fix named in the load report before onboarding a large company.

**Independent Test**: Sign in many different users from the same address and have each send requests
at a normal working pace to the company, members and subscriptions groups. None is refused.

**Acceptance Scenarios**:

1. **Given** 245 signed-in users behind one address, **When** each sends one request every 3 seconds
   to the company panel for one minute, **Then** no request is refused for rate limiting.
2. **Given** one signed-in user, **When** that user sends more requests to one route group in a minute
   than that group allows (today 60 for company, members and subscriptions), **Then** the extra
   requests are refused with the same 429 body and `Retry-After` header as today.
3. **Given** two users behind the same address, **When** the first uses up their allowance in a group,
   **Then** the second user's requests to that group still succeed.

---

### User Story 2 - The morning sign-in of an office (Priority: P2)

At the start of the day the whole office signs in within a few minutes, and every open tab renews its
session every 15 minutes. Today the sign-in routes allow 30 requests a minute per address, so only 30
people can sign in each minute. After this change the per-address allowance for sign-in routes is
higher and set by the operator per deployment.

**Why this priority**: The day starts with sign-in. If sign-in is refused, the per-account fix in story
1 does not help.

**Independent Test**: From one address, sign in 300 different accounts within 5 minutes with the
correct password. All succeed.

**Acceptance Scenarios**:

1. **Given** the default settings, **When** 300 different accounts sign in from one address within
   5 minutes, **Then** none is refused for rate limiting.
2. **Given** an operator sets a different per-address allowance for sign-in routes, **When** the server
   starts, **Then** that allowance applies; an invalid value stops the server from starting with a
   message that names the setting.

---

### User Story 3 - Guessing and scraping stay slow (Priority: P1)

An attacker tries passwords for one account, sprays one password over many accounts, or scrapes data
with a stolen session. The protections that slow them down today keep working.

**Why this priority**: Rate limits are a security control. The change must not open a gap.

**Independent Test**: Run the existing guessing tests and new tests for spraying and for a single
session flooding a group. All are refused at the expected points.

**Acceptance Scenarios**:

1. **Given** the failed-login counters (per address and email, and per email), **When** wrong passwords
   are sent for one account, **Then** they lock exactly as today.
2. **Given** one address, **When** it sends more sign-in requests in a minute than the per-address
   allowance, **Then** the extra requests are refused with 429.
3. **Given** one valid session, **When** it sends requests faster than its group allows, **Then** it is
   refused, whatever addresses it comes from.
4. **Given** one address, **When** it sends more signed-in requests in a minute than the office
   ceiling, **Then** the extra requests are refused, even if they belong to many different accounts.
5. **Given** a request to a signed-in route with a missing, expired or forged session, **When** it is
   counted, **Then** it counts against its address with the per-group allowance, as today.

---

### Edge Cases

- A session expires in the middle of a minute: later requests count against the address, not the user.
- A forged or tampered token must never be used as the counting key; only a session the server accepts
  counts as a user.
- A user whose account or company is disabled: their requests are refused by the existing checks; they
  must not get a larger allowance than an anonymous caller.
- One user signed in from several devices or addresses shares one allowance per group.
- Several API instances: each counts its share of the limit (ADR-0044), so a cluster of N instances
  keeps the total near the documented number.
- Platform staff routes (admin groups) are signed-in routes and follow the same per-account rule.
- Routes that are partly signed in (sign-in group routes that need a session, such as the current user
  and the sessions list) count per user when the session is valid.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: On every route group that requires a session, the system MUST count the rate limit per
  signed-in user when the request carries a session the server accepts.
- **FR-002**: The per-user allowance of each group MUST equal that group's current per-address number
  (for example 60 a minute for company, members and subscriptions; 120 or 30 for the admin groups).
- **FR-003**: On the same groups the system MUST also enforce a per-address ceiling for all signed-in
  traffic from one address, set by the operator, with a default sized for an office.
- **FR-004**: A request to a signed-in route without a session the server accepts MUST be counted per
  address with the group's current per-address number.
- **FR-005**: Sign-in group routes that do not need a session (register, sign-in, session renewal,
  sign-out, password reset, email confirmation) MUST stay counted per address, with an allowance set by
  the operator and a default higher than today's 30 a minute.
- **FR-006**: The failed-login counters (per address and email, and per email) MUST stay unchanged.
- **FR-007**: When requests are refused, the response MUST keep today's 429 body and `Retry-After`
  header.
- **FR-008**: The limits MUST keep working with several API instances, as today: shared through the
  database where they are today, and divided by the instance count where they are counted in memory.
- **FR-009**: New settings MUST be validated at start-up; an invalid value MUST stop the server and the
  message MUST name the setting without echoing its value.
- **FR-010**: The rate limit key MUST never contain a password, token or email in clear text.
- **FR-011**: Public route groups (catalog, site, media, health, unknown paths) MUST keep their current
  per-address limits.
- **FR-012**: The change MUST be recorded in an ADR, and the load report and deployment docs MUST point
  to it.

### Key Entities

- **Counting key**: what a request is counted against: a signed-in user or a network address, inside
  one route group.
- **Allowance**: the number of requests a key may send to a group per minute.
- **Office ceiling**: the allowance for all signed-in requests from one address together.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In the load test "one company of 245 people behind one address, a request every 3
  seconds", the refusal rate drops from 100% to 0%.
- **SC-002**: 300 people signing in from one address within 5 minutes all succeed with default
  settings.
- **SC-003**: All existing guessing, throttling and rate-limit tests still pass, and new tests show
  that one session and one address are each still refused above their allowance.
- **SC-004**: No added database work for signed-in requests that are counted in memory today.

## Assumptions

- Default office ceiling: 6,000 signed-in requests a minute per address. The proposal said about 3,000,
  but the load scenario in SC-001 needs about 4,900 a minute (245 people, one request every 3 seconds),
  so 3,000 would still refuse that office. The operator can lower it.
- Default per-address allowance for pre-session sign-in routes: 300 a minute. Targeted guessing is
  still stopped by the per-email counters; this allowance only slows spraying across many accounts.
- "A session the server accepts" means the same check the route already uses to sign the user in, so
  no second definition of a valid session is added.
- Public routes keep per-address limits: an office browsing the public site at the same time is not a
  normal pattern today. Revisit if the load report shows it.
- Signed-in limits that are counted in memory today stay in memory (no new database writes per
  request), divided by the instance count as in ADR-0044.
