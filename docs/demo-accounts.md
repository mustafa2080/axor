# Demo accounts (local trial only)

A ready set of accounts, one or more for every role that exists, spread over companies in every
state the dashboards show. It exists so a person can sign in and try each role by hand.
The Arabic guide for the owner, with what each role can and cannot do, is delivered separately
(`AXOR-demo-accounts-ar.md`).

## Commands

| Command | What it does |
|---|---|
| `pnpm demo:seed` | Creates the demo set in the database of `DATABASE_URL`. Running it again resets the set to its defined state (no duplicates). |
| `pnpm demo:remove` | Deletes the demo set and nothing else. |
| `pnpm demo:list` | Prints the accounts (no database needed, never prints the password). |
| `pnpm --filter backend demo:verify [report.md]` | Signs in as every demo account over HTTP against a running API (`pnpm dev:api`) and checks what each role is allowed and refused. Changes nothing. |

Prerequisites: MariaDB running, `.env` copied from `.env.example`, `pnpm db:migrate` applied.

## Safety

- **Refuses production.** `NODE_ENV=production` → exit 1, nothing written. An `https` `WEB_ORIGIN`
  on a host that is not `localhost`, `127.0.0.1`, `*.localhost` or `*.test` is refused too.
- **Never part of an install.** No migration and no server start creates a demo account; the code
  lives under `backend/src/test/demo/` next to the other test tools, and nothing in the server
  imports it (it only runs when somebody types the command).
- **Marked records.** Every demo row has an id starting with `de300000-0000-7000-8000-`, every demo
  email ends with `@demo.axor.test` (a reserved test domain: mail to it goes nowhere).
  `demo:remove` deletes by those ids. Rows of real companies are left alone; where a real company's
  history names a demo staff account as the actor, the row stays and only the actor is cleared.
- **Catalog.** If a product with code `stark` already exists the seed uses it and its active plans
  as they are and never edits them. Only when there is none does it create a demo-marked STARK
  (plans `basic`/`pro`, the same figures as the project's e2e fixture, not real prices) and CAPRINA
  as "coming soon" without plans. `demo:remove` deletes that demo catalog unless real data uses it.
- **Password.** `DEMO_SEED_PASSWORD`, or the default `Demo-Local-2468` when it is empty. It is not
  a secret; it must pass the normal password policy.
- **No forced password change.** Staff-created accounts normally must change their password on
  first sign-in. Demo accounts are stored with `must_change_password = false` so each one opens
  straight away.

## The set

3 platform accounts (`platform.owner`, `platform.admin`, `platform.support`) and 9 companies
(29 accounts in all; 25 can sign in). Dates are counted in calendar days from the day the command
runs, in `PLATFORM_TIME_ZONE`, so re-run `pnpm demo:seed` to bring the set back to "today".

| # | Company state | Accounts (`@demo.axor.test`) |
|---|---|---|
| 1 | on trial, ends in 10 days | `trial.owner` |
| 2 | active, ends in 45 days; all four company roles | `active.owner`, `active.admin`, `active.member`, `active.viewer` (read_only), `active.invited` (invited), `active.disabled` (disabled) |
| 3 | active, renewal in 4 days | `renewal.owner`, `renewal.admin` |
| 4 | overdue: expired 5 days ago | `overdue.owner` |
| 5 | canceled 12 days ago | `canceled.owner` |
| 6 | company suspended | `suspended.owner`, `suspended.member` |
| 7 | no subscription | `nosub.owner`, `nosub.member` |
| 8 | seats nearly full (9 of 10 on the e2e-fixture plan) | `seats.owner`, `seats.admin`, `seats.member1` … `seats.member7` |
| 9 | every optional field empty | `bare.owner`, `bare.viewer` (read_only) |

Refused at sign-in by design (the product answers the same 401 as a wrong password):
`active.invited`, `active.disabled`, `suspended.owner`, `suspended.member`.

Not in the set: subscription status `past_due` (no code path produces it; "overdue" in the
dashboards is an expired subscription that ended in the last 90 days) and company status `closed`.

## Tests

`backend/src/test/demo/demo-set.test.ts` (definition) and `demo-seed.integration.test.ts`
(production refusal, idempotence, reset, remove scope with real rows surviving, CLI exit codes).
