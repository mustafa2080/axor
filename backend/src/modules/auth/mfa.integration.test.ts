import { randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../app.js';
import { uuidv7 } from '../../common/id.js';
import { loadEnv } from '../../config/env.js';
import { createDatabase } from '../../database/client.js';
import { runMigrations } from '../../database/migrate.js';
import * as schema from '../../database/schema/index.js';
import { truncateDomainTables } from '../../test/db-helpers.js';
import { createAccessTokenService } from './access-token.js';
import { createAuthService } from './auth.service.js';
import { hashPassword } from './password.js';
import { base32Decode, parseMfaKey, totpCodeForStep, totpStep } from './totp.js';

// Second sign-in factor for platform staff on a real MariaDB (axor_test): set-up, the ticket between
// password and code, single-use codes, recovery codes, throttling, and "off means unchanged"
// (security review F-09, ADR-0064).
const MFA_KEY = randomBytes(32).toString('hex');
const base = { ...process.env, AUTH_RATE_LIMIT_PER_MINUTE: '300' };
const envOn = loadEnv({ ...base, PLATFORM_MFA_ENABLED: 'true', MFA_ENCRYPTION_KEY: MFA_KEY });
const envOff = loadEnv({ ...base, PLATFORM_MFA_ENABLED: 'false' });
const database = createDatabase(envOn.DATABASE_URL);
const { db } = database;

const ORIGIN = new URL(envOn.WEB_ORIGIN).origin;
const PASSWORD = 'correct horse battery staple 42';
const API = '/api/v1/auth';

let passwordHash: string;
let app: ReturnType<typeof buildApp>;
let authService: ReturnType<typeof createAuthService> | undefined;
/** The service's clock, so a test can move to the next 30-second step instead of waiting for it. */
let fakeNow = Date.now();

function newApp(on: boolean) {
  const appEnv = on ? envOn : envOff;
  const accessTokens = createAccessTokenService({
    secret: appEnv.JWT_ACCESS_SECRET,
    ttlSeconds: appEnv.ACCESS_TOKEN_TTL_SECONDS,
    issuer: 'axor-api',
    audience: 'axor-web',
  });
  const auth = createAuthService({
    db,
    accessTokens,
    refreshTtlDays: appEnv.REFRESH_TOKEN_TTL_DAYS,
    clock: () => new Date(fakeNow),
    ...(on && { mfa: { key: parseMfaKey(MFA_KEY), issuer: 'AXOR' } }),
  });
  authService = auth;
  return buildApp(appEnv, { checkDatabase: () => database.ping(), auth });
}

async function seedUsers(): Promise<void> {
  const tenantId = uuidv7();
  await db.insert(schema.tenants).values({ id: tenantId, name: 'alpha' });
  await db.insert(schema.users).values([
    { id: uuidv7(), email: 'owner@alpha.test', passwordHash, tenantId, tenantRole: 'owner' },
    { id: uuidv7(), email: 'staff@axor.test', passwordHash, platformRole: 'support' },
  ]);
}

function post(url: string, payload: unknown, accessToken?: string) {
  return app.inject({
    method: 'POST',
    url: `${API}${url}`,
    headers: {
      origin: ORIGIN,
      ...(accessToken !== undefined && { authorization: `Bearer ${accessToken}` }),
    },
    payload: payload as object,
  });
}

function get(url: string, accessToken: string) {
  return app.inject({
    method: 'GET',
    url: `${API}${url}`,
    headers: { authorization: `Bearer ${accessToken}` },
  });
}

const login = (email: string) => post('/login', { email, password: PASSWORD });

interface SessionBody {
  data: { accessToken: string; user: { mfaSetupRequired?: boolean; kind: string } };
}
interface TicketBody {
  data: { mfaRequired: true; mfaToken: string; mfaTokenExpiresAt: string };
}
const errorCode = (res: { json: <T>() => T }) => res.json<{ error: { code: string } }>().error.code;

/** The code an authenticator app shows `offset` steps from the service's current moment. */
function codeFor(secret: string, offset = 0): string {
  return totpCodeForStep(base32Decode(secret), totpStep(new Date(fakeNow)) + offset);
}

const nextStep = () => {
  fakeNow += 30_000;
};

/** Signs the staff account in without a second factor and turns the second factor on. */
async function enrol(): Promise<{ secret: string; recoveryCodes: string[]; accessToken: string }> {
  const first = await login('staff@axor.test');
  expect(first.statusCode).toBe(200);
  const { accessToken } = first.json<SessionBody>().data;
  const setup = await post('/mfa/setup', {}, accessToken);
  expect(setup.statusCode).toBe(200);
  const { secret } = setup.json<{ data: { secret: string } }>().data;
  const confirm = await post('/mfa/setup/confirm', { code: codeFor(secret) }, accessToken);
  expect(confirm.statusCode).toBe(200);
  const { recoveryCodes } = confirm.json<{ data: { recoveryCodes: string[] } }>().data;
  return { secret, recoveryCodes, accessToken };
}

/** Password step for an enrolled account: the ticket. */
async function ticket(): Promise<string> {
  const res = await login('staff@axor.test');
  expect(res.statusCode).toBe(200);
  return res.json<TicketBody>().data.mfaToken;
}

async function auditActions(): Promise<string[]> {
  await authService?.drain();
  const rows = await db.select({ action: schema.auditLogs.action }).from(schema.auditLogs);
  return rows.map((row) => row.action);
}

beforeAll(async () => {
  expect(new URL(envOn.DATABASE_URL).pathname).toBe('/axor_test');
  await runMigrations(envOn.DATABASE_URL);
  passwordHash = await hashPassword(PASSWORD);
});

beforeEach(async () => {
  await authService?.drain();
  await truncateDomainTables(db);
  await seedUsers();
  fakeNow = Date.now();
  // Fresh app per test: the throttles and rate limiter live in memory.
  app = newApp(true);
  await app.ready();
});

afterAll(async () => {
  await authService?.drain();
  await database.close();
});

describe('second factor for platform staff (flag on)', () => {
  it('lets a staff account without an app sign in, but only to set one up', async () => {
    const res = await login('staff@axor.test');
    expect(res.statusCode).toBe(200);
    const { accessToken, user } = res.json<SessionBody>().data;
    expect(user.mfaSetupRequired).toBe(true);

    // Reading who you are works; everything else says "set up two-step verification first".
    expect((await get('/me', accessToken)).statusCode).toBe(200);
    const blocked = await get('/sessions', accessToken);
    expect(blocked.statusCode).toBe(403);
    expect(errorCode(blocked)).toBe('MFA_SETUP_REQUIRED');
    expect((await get('/mfa', accessToken)).json<{ data: { enabled: boolean } }>().data.enabled).toBe(false);
  });

  it('lets a new staff account finish both first steps: its own password, then the app', async () => {
    // Created by the owner with an initial password (ADR-0048), while the second factor is on.
    await db.update(schema.users).set({ mustChangePassword: true }).where(eq(schema.users.email, 'staff@axor.test'));
    const first = (await login('staff@axor.test')).json<SessionBody>().data;
    expect(first.user).toMatchObject({ mustChangePassword: true, mfaSetupRequired: true });
    const early = await post('/mfa/setup', {}, first.accessToken);
    expect(early.statusCode).toBe(403);
    expect(errorCode(early)).toBe('PASSWORD_CHANGE_REQUIRED');

    const changed = await post(
      '/change-password',
      { currentPassword: PASSWORD, newPassword: 'my own lighthouse orchard 2026' },
      first.accessToken,
    );
    expect(changed.statusCode, changed.body).toBe(200);
    const second = changed.json<SessionBody>().data;
    expect(second.user).toMatchObject({ mustChangePassword: false, mfaSetupRequired: true });
    expect(errorCode(await get('/sessions', second.accessToken))).toBe('MFA_SETUP_REQUIRED');
    expect((await post('/mfa/setup', {}, second.accessToken)).statusCode).toBe(200);
  });

  it('turns on with a first correct code, shows recovery codes once, and stores the secret sealed', async () => {
    const first = await login('staff@axor.test');
    const { accessToken } = first.json<SessionBody>().data;
    const setup = await post('/mfa/setup', {}, accessToken);
    expect(setup.statusCode).toBe(200);
    const { secret, otpauthUri } = setup.json<{ data: { secret: string; otpauthUri: string } }>().data;
    expect(secret).toMatch(/^[A-Z2-7]+$/);
    expect(otpauthUri.startsWith('otpauth://totp/AXOR')).toBe(true);

    // A wrong code changes nothing.
    const wrong = await post('/mfa/setup/confirm', { code: codeFor(secret) === '000000' ? '111111' : '000000' }, accessToken);
    expect(wrong.statusCode).toBe(400);
    expect(errorCode(wrong)).toBe('INVALID_MFA_CODE');
    expect((await get('/sessions', accessToken)).statusCode).toBe(403);

    const confirm = await post('/mfa/setup/confirm', { code: codeFor(secret) }, accessToken);
    expect(confirm.statusCode).toBe(200);
    const { recoveryCodes } = confirm.json<{ data: { recoveryCodes: string[] } }>().data;
    expect(recoveryCodes).toHaveLength(10);
    for (const code of recoveryCodes) expect(code).toMatch(/^[A-Z2-9]{5}-[A-Z2-9]{5}$/);

    // Nothing more is required of this session, and the status shows ten unused codes.
    expect((await get('/sessions', accessToken)).statusCode).toBe(200);
    expect(
      (await get('/mfa', accessToken)).json<{ data: { enabled: boolean; recoveryCodesLeft: number } }>().data,
    ).toMatchObject({ enabled: true, recoveryCodesLeft: 10 });

    // At rest: sealed, never the secret itself; recovery codes only as 64-character hashes.
    const [row] = await db.select().from(schema.userMfa);
    expect(row?.sealedSecret.startsWith('v1.')).toBe(true);
    expect(row?.sealedSecret).not.toContain(secret);
    const stored = await db.select().from(schema.userRecoveryCodes);
    expect(stored).toHaveLength(10);
    for (const entry of stored) {
      expect(entry.codeHash).toMatch(/^[0-9a-f]{64}$/);
      for (const code of recoveryCodes) expect(entry.codeHash).not.toContain(code);
    }

    // Starting over is refused once it is on.
    expect((await post('/mfa/setup', {}, accessToken)).statusCode).toBe(409);
  });

  it('answers a correct password with a ticket and no session, then a code opens the session', async () => {
    const { secret } = await enrol();
    nextStep();

    const res = await login('staff@axor.test');
    expect(res.statusCode).toBe(200);
    expect(res.cookies).toHaveLength(0);
    const body = res.json<TicketBody & { data: Record<string, unknown> }>();
    expect(body.data.mfaRequired).toBe(true);
    expect(body.data['accessToken']).toBeUndefined();
    expect(body.data['user']).toBeUndefined();

    const verified = await post('/mfa/verify', { mfaToken: body.data.mfaToken, code: codeFor(secret) });
    expect(verified.statusCode).toBe(200);
    expect(verified.cookies.some((cookie) => cookie.name === 'axor_rt')).toBe(true);
    const session = verified.json<SessionBody>().data;
    expect(session.user).toMatchObject({ kind: 'platform', mfaSetupRequired: false });
    expect((await get('/me', session.accessToken)).statusCode).toBe(200);
  });

  it('never accepts a ticket as an access token, or an access token as a ticket', async () => {
    const { secret, accessToken } = await enrol();
    nextStep();
    const mfaToken = await ticket();

    expect((await get('/me', mfaToken)).statusCode).toBe(401);
    const swapped = await post('/mfa/verify', { mfaToken: accessToken, code: codeFor(secret) });
    expect(swapped.statusCode).toBe(401);
    expect(swapped.cookies).toHaveLength(0);
    const junk = await post('/mfa/verify', { mfaToken: 'not-a-token', code: codeFor(secret) });
    expect(junk.statusCode).toBe(401);
  });

  it('refuses a wrong code with its own error and opens no session', async () => {
    const { secret } = await enrol();
    nextStep();
    const mfaToken = await ticket();
    const right = codeFor(secret);
    const wrong = await post('/mfa/verify', { mfaToken, code: right === '123456' ? '654321' : '123456' });
    expect(wrong.statusCode).toBe(401);
    expect(errorCode(wrong)).toBe('INVALID_MFA_CODE');
    expect(wrong.cookies).toHaveLength(0);
    // The ticket is still good for the right code.
    expect((await post('/mfa/verify', { mfaToken, code: right })).statusCode).toBe(200);
  });

  it('accepts each authenticator code once, even for a second ticket in the same step', async () => {
    const { secret } = await enrol();
    nextStep();
    const code = codeFor(secret);
    expect((await post('/mfa/verify', { mfaToken: await ticket(), code })).statusCode).toBe(200);
    const replay = await post('/mfa/verify', { mfaToken: await ticket(), code });
    expect(replay.statusCode).toBe(401);
    expect(errorCode(replay)).toBe('INVALID_MFA_CODE');
    // An earlier step is no good either, only a later one.
    const earlier = await post('/mfa/verify', { mfaToken: await ticket(), code: codeFor(secret, -1) });
    expect(earlier.statusCode).toBe(401);
    nextStep();
    expect((await post('/mfa/verify', { mfaToken: await ticket(), code: codeFor(secret) })).statusCode).toBe(200);
  });

  it('lets two requests with the same code race and exactly one wins', async () => {
    const { secret } = await enrol();
    nextStep();
    const code = codeFor(secret);
    const tickets = await Promise.all([ticket(), ticket()]);
    const results = await Promise.all(tickets.map((mfaToken) => post('/mfa/verify', { mfaToken, code })));
    expect(results.map((res) => res.statusCode).sort()).toEqual([200, 401]);
  });

  it('signs in with a recovery code once, whatever its case or dashes', async () => {
    const { recoveryCodes } = await enrol();
    const [first, second] = recoveryCodes as [string, string];

    const used = await post('/mfa/verify', { mfaToken: await ticket(), code: first });
    expect(used.statusCode).toBe(200);
    const again = await post('/mfa/verify', { mfaToken: await ticket(), code: first });
    expect(again.statusCode).toBe(401);
    expect(errorCode(again)).toBe('INVALID_MFA_CODE');

    const sloppy = second.replace('-', '').toLowerCase();
    expect((await post('/mfa/verify', { mfaToken: await ticket(), code: sloppy })).statusCode).toBe(200);

    const { accessToken } = used.json<SessionBody>().data;
    expect((await get('/mfa', accessToken)).json<{ data: { recoveryCodesLeft: number } }>().data.recoveryCodesLeft).toBe(8);
  });

  it('replaces every recovery code after a fresh authenticator code, and not after a recovery code', async () => {
    const { secret, recoveryCodes } = await enrol();
    nextStep();
    const session = await post('/mfa/verify', { mfaToken: await ticket(), code: codeFor(secret) });
    const { accessToken } = session.json<SessionBody>().data;

    // A recovery code cannot mint more recovery codes.
    const viaRecovery = await post('/mfa/recovery-codes', { code: recoveryCodes[0] }, accessToken);
    expect(viaRecovery.statusCode).toBe(400);
    expect(errorCode(viaRecovery)).toBe('INVALID_MFA_CODE');

    // The code that just opened this session is spent; the next step's code is fresh.
    nextStep();
    const renewed = await post('/mfa/recovery-codes', { code: codeFor(secret) }, accessToken);
    expect(renewed.statusCode).toBe(200);
    const fresh = renewed.json<{ data: { recoveryCodes: string[] } }>().data.recoveryCodes;
    expect(fresh).toHaveLength(10);
    expect(fresh.some((code) => recoveryCodes.includes(code))).toBe(false);

    // Old codes are dead, new ones work.
    expect((await post('/mfa/verify', { mfaToken: await ticket(), code: recoveryCodes[1] })).statusCode).toBe(401);
    expect((await post('/mfa/verify', { mfaToken: await ticket(), code: fresh[0] })).statusCode).toBe(200);
  });

  it('blocks guessing: five wrong codes, then a 429 even for the right one', async () => {
    const { secret } = await enrol();
    nextStep();
    const mfaToken = await ticket();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const wrong = await post('/mfa/verify', { mfaToken, code: '000000' });
      expect(wrong.statusCode).toBe(401);
    }
    const blocked = await post('/mfa/verify', { mfaToken, code: codeFor(secret) });
    expect(blocked.statusCode).toBe(429);
    expect(blocked.headers['retry-after']).toBeDefined();
    expect(blocked.cookies).toHaveLength(0);
  });

  it('keeps a company user out of it and leaves company sign-in alone', async () => {
    const res = await login('owner@alpha.test');
    expect(res.statusCode).toBe(200);
    const { accessToken, user } = res.json<SessionBody>().data;
    expect(user.kind).toBe('tenant');
    expect(user.mfaSetupRequired).toBe(false);
    expect((await get('/sessions', accessToken)).statusCode).toBe(200);
    expect((await post('/mfa/setup', {}, accessToken)).statusCode).toBe(403);
    expect((await get('/mfa', accessToken)).statusCode).toBe(403);
  });

  it('disables nothing for a disabled account: a ticket for it no longer opens a session', async () => {
    const { secret } = await enrol();
    nextStep();
    const mfaToken = await ticket();
    await db.update(schema.users).set({ status: 'disabled' }).where(eq(schema.users.email, 'staff@axor.test'));
    const res = await post('/mfa/verify', { mfaToken, code: codeFor(secret) });
    expect(res.statusCode).toBe(401);
    expect(res.cookies).toHaveLength(0);
  });

  it('writes an audit trail without any code or secret in it', async () => {
    const { secret, recoveryCodes } = await enrol();
    nextStep();
    await post('/mfa/verify', { mfaToken: await ticket(), code: '000000' });
    await post('/mfa/verify', { mfaToken: await ticket(), code: codeFor(secret) });
    await post('/mfa/verify', { mfaToken: await ticket(), code: recoveryCodes[0] });

    const actions = await auditActions();
    for (const action of [
      'auth.mfa_setup_started',
      'auth.mfa_enabled',
      'auth.mfa_failed',
      'auth.mfa_verified',
      'auth.mfa_recovery_used',
    ]) {
      expect(actions, action).toContain(action);
    }
    const dump = JSON.stringify(await db.select().from(schema.auditLogs));
    expect(dump).not.toContain(secret);
    for (const code of recoveryCodes) expect(dump).not.toContain(code);
  });
});

describe('second factor switched off (the default)', () => {
  beforeEach(async () => {
    await authService?.drain();
    app = newApp(false);
    await app.ready();
  });

  it('signs staff in with the password alone and never mentions the second factor', async () => {
    const res = await login('staff@axor.test');
    expect(res.statusCode).toBe(200);
    const { accessToken, user } = res.json<SessionBody>().data;
    expect(user).not.toHaveProperty('mfaSetupRequired');
    expect((await get('/sessions', accessToken)).statusCode).toBe(200);
  });

  it('has no second-factor routes at all', async () => {
    const res = await login('staff@axor.test');
    const { accessToken } = res.json<SessionBody>().data;
    expect((await post('/mfa/verify', { mfaToken: 'x'.repeat(20), code: '123456' })).statusCode).toBe(404);
    expect((await post('/mfa/setup', {}, accessToken)).statusCode).toBe(404);
    expect((await get('/mfa', accessToken)).statusCode).toBe(404);
  });
});
