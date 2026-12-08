# @axor/contracts

The shapes that travel between the API and the web app, written once (ADR-0045).

- **Types only.** There is no runtime code here, so nothing is added to the browser bundle and
  nothing has to be built. Keep it that way: `export type` / `export interface` only.
- **Dates are strings.** These are the shapes *on the wire* (after JSON), not the repository views.
- **The frontend** re-exports these from `frontend/src/api/*.ts` instead of declaring its own.
- **The backend** proves in `backend/src/contracts.test.ts` (checked by `pnpm typecheck`) that every
  repository view, once serialised, is exactly the contract. Changing a field on one side only
  fails the type check.

Not covered yet (still declared by hand in the frontend): the catalog admin shapes, the public
catalog, the site content and the session/account shapes. See `docs/architecture/README.md`.
