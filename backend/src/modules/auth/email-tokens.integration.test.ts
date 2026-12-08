import { eq } from 'drizzle-orm';
import { Writable } from 'node:stream';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../app.js';
import { uuidv7 } from '../../common/id.js';
import { loadEnv } from '../../config/env.js';
import { createDatabase } from '../../database/client.js';
import { runMigrations } from '../../database/migrate.js';
import * as schema from '../../database/schema/index.js';
import { truncateDomainTables } from '../../test/db-helpers.js';
import { createAccessTokenService } from './access-token.js';
import { createAuthService, PASSWORD_RESET_TTL_MS } from './auth.service.js';
import type { MailMessage } from './mailer.js';
import { createConsoleMailer } from './mailer.js';
import { hashPassword } from './password.js';

// Password reset and email verification on a real MariaDB (axor_test), ADR-0033: the answer never
// reveals an account, a link works once, a reset signs out every device, and no token or link
// reaches the audit trail or the request log.
const env = loadEnv({ ...process.env, AUTH_EMAIL_ENABLED: 'true' });
const database = createDatabase(env.DATABASE_URL);
const { db } = database;

const ORIGIN = new URL(env.WEB_ORIGIN).origin;
const PASSWORD = 'correct horse battery staple 42';
const NEW_PASSWORD = 'a completely different passphrase 77';
const EMAIL = 'owner@alpha.test';
const COOKIE = 'axor_rt';

let passwordHash: string;
let app: ReturnType<typeof buildApp>;
let authService: ReturnType<typeof createAuthService> | undefined;
let userId: string;
let tenantId: string;
let outbox: MailMessage[] = [];
let logLines: string[] = [];
let clock: Date | null = null;

function newApp(options: { emailEnabled?: boolean } = {}) {
  const accessTokens = createAccessTokenService({
    secret: env.JWT_ACCESS_SECRET,
    ttlSeconds: env.ACCESS_TOKEN_TTL_SECONDS,
    issuer: 'axor-api',
    audience: 'axor-web',
  });
  const auth = createAuthService({
    db,
    accessTokens,
    refreshTtlDays: env.REFRESH_TOKEN_TTL_DAYS,
    mailer: createConsoleMailer({ nodeEnv: 'test', sink: (message) => outbox.push(message) }),
    webOrigin: ORIGIN,
    clock: () => clock ?? new Date(),
  });
  authService = auth;
  const stream = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      logLines.push(chunk.toString());
      callback();
    },
  });
  const appEnv = options.emailEnabled === false ? { ...env, AUTH_EMAIL_ENABLED: false } : env;
  return buildApp(appEnv, { checkDatabase: () => database.ping(), auth }, { logStream: stream });
}

function post(url: string, payload?: object, headers: Record<string, string> = {}, ip = '10.0.0.1') {
  return app.inject({
    method: 'POST',
    url: `/api/v1/auth/${url}`,
    headers: { origin: ORIGIN, ...headers },
    remoteAddress: ip,
    ...(payload !== undefined ? { payload } : {}),
  });
}

const cookieOf = (res: { cookies: Array<{ name: string; value: string }> }) =>
  res.cookies.find((c) => c.name === COOKIE)?.value;

async function login(password = PASSWORD) {
  const res = await post('login', { email: EMAIL, password });
  return res;
}

async function session() {
  const res = await login();
  expect(res.statusCode).toBe(200);
  return {
    accessToken: res.json<{ data: { accessToken: string } }>().data.accessToken,
    refreshToken: cookieOf(res) as string,
  };
}

const tokenOf = (message: MailMessage | undefined) =>
  new URL((message?.link ?? '').replace('#/', '/')).searchParams.get('token') ?? '';

async function requestReset(email = EMAIL, ip = '10.0.0.1') {
  const res = await post('password-reset/request', { email }, {}, ip);
  await authService?.drain();
  return res;
}

beforeAll(async () => {
  await runMigrations(env.DATABASE_URL);
  passwordHash = await hashPassword(PASSWORD);
});

beforeEach(async () => {
  await authService?.drain();
  await app?.close();
  await truncateDomainTables(db);
  outbox = [];
  logLines = [];
  clock = null;
  tenantId = uuidv7();
  userId = uuidv7();
  await db.insert(schema.tenants).values({ id: tenantId, name: 'Alpha' });
  await db.insert(schema.users).values({
    id: userId,
    email: EMAIL,
    passwordHash,
    tenantId,
    tenantRole: 'owner',
  });
  app = newApp();
});

afterAll(async () => {
  await authService?.drain();
  await app?.close();
  await database.close();
});

describe('password reset: request', () => {
  it('answers the same for a known and an unknown address, and mails only the known one', async () => {
    const known = await requestReset(EMAIL);
    const unknown = await requestReset('nobody@nowhere.test', '10.0.0.2');
    expect(known.statusCode).toBe(202);
    expect(unknown.statusCode).toBe(202);
    expect(unknown.body).toBe(known.body);
    expect(outbox).toHaveLength(1);
    expect(outbox[0]?.to).toBe(EMAIL);
    expect(outbox[0]?.template).toBe('password_reset');
  });

  it('builds the link from the configured web origin, never from the Host header', async () => {
    const res = await post('password-reset/request', { email: EMAIL }, { host: 'evil.example' });
    await authService?.drain();
    expect(res.statusCode).toBe(202);
    expect(outbox[0]?.link.startsWith(`${ORIGIN}/app#/reset-password?token=`)).toBe(true);
    expect(outbox[0]?.link).not.toContain('evil.example');
  });

  it('refuses a request from another origin', async () => {
    const res = await post('password-reset/request', { email: EMAIL }, { origin: 'https://evil.example' });
    expect(res.statusCode).toBe(403);
    expect(outbox).toHaveLength(0);
  });

  it('stores only a digest of the token', async () => {
    await requestReset();
    const token = tokenOf(outbox[0]);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const rows = await db.select().from(schema.authTokens);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(rows)).not.toContain(token);
  });

  it('writes the expiry from the application clock: exactly 30 minutes', async () => {
    clock = new Date('2026-03-01T10:00:00.000Z');
    await requestReset();
    const [row] = await db.select().from(schema.authTokens);
    expect(row?.createdAt.toISOString()).toBe('2026-03-01T10:00:00.000Z');
    expect(row?.expiresAt.getTime()).toBe(clock.getTime() + PASSWORD_RESET_TTL_MS);
  });

  it('sends nothing to a disabled user, a suspended company or an account without a password', async () => {
    await db.update(schema.users).set({ status: 'disabled' }).where(eq(schema.users.id, userId));
    expect((await requestReset(EMAIL, '10.0.1.1')).statusCode).toBe(202);
    await db.update(schema.users).set({ status: 'active' }).where(eq(schema.users.id, userId));
    await db.update(schema.tenants).set({ status: 'suspended' }).where(eq(schema.tenants.id, tenantId));
    app = newApp();
    expect((await requestReset(EMAIL, '10.0.1.2')).statusCode).toBe(202);
    await db.update(schema.tenants).set({ status: 'active' }).where(eq(schema.tenants.id, tenantId));
    await db.update(schema.users).set({ passwordHash: null, status: 'invited' }).where(eq(schema.users.id, userId));
    app = newApp();
    expect((await requestReset(EMAIL, '10.0.1.3')).statusCode).toBe(202);
    expect(outbox).toHaveLength(0);
  });

  it('stops mailing an address after one request a minute, still answering 202', async () => {
    expect((await requestReset(EMAIL, '10.0.2.1')).statusCode).toBe(202);
    expect((await requestReset(EMAIL, '10.0.2.2')).statusCode).toBe(202);
    expect(outbox).toHaveLength(1);
  });

  it('stops mailing an address after three requests an hour', async () => {
    const start = Date.now();
    for (let i = 0; i < 5; i += 1) {
      clock = new Date(start + i * 2 * 60 * 1000);
      // The in-memory limiters read the real clock, so move it too.
      const realNow = Date.now;
      Date.now = () => (clock as Date).getTime();
      try {
        expect((await requestReset(EMAIL, `10.0.3.${i}`)).statusCode).toBe(202);
      } finally {
        Date.now = realNow;
      }
    }
    expect(outbox).toHaveLength(3);
  });

  it('a newer link cancels the older one', async () => {
    const start = Date.now();
    const realNow = Date.now;
    try {
      await requestReset(EMAIL, '10.0.4.1');
      Date.now = () => start + 2 * 60 * 1000;
      await requestReset(EMAIL, '10.0.4.2');
    } finally {
      Date.now = realNow;
    }
    expect(outbox).toHaveLength(2);
    const old = await post('password-reset/confirm', { token: tokenOf(outbox[0]), newPassword: NEW_PASSWORD });
    expect(old.statusCode).toBe(400);
    expect(old.json<{ error: { code: string } }>().error.code).toBe('INVALID_OR_EXPIRED_TOKEN');
    const fresh = await post('password-reset/confirm', { token: tokenOf(outbox[1]), newPassword: NEW_PASSWORD });
    expect(fresh.statusCode).toBe(204);
  });
});

describe('password reset: confirm', () => {
  it('sets the new password, signs out every device and opens no session', async () => {
    const before = await session();
    // JWT `iat` has one-second precision: make sure the old token predates the reset.
    await new Promise((resolve) => setTimeout(resolve, 1100));
    await requestReset();
    const res = await post('password-reset/confirm', { token: tokenOf(outbox[0]), newPassword: NEW_PASSWORD });
    expect(res.statusCode).toBe(204);
    expect(res.cookies).toHaveLength(0);
    expect(res.body).toBe('');

    const oldRefresh = await post('refresh', undefined, { cookie: `${COOKIE}=${before.refreshToken}` });
    expect(oldRefresh.statusCode).toBe(401);
    const oldAccess = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { authorization: `Bearer ${before.accessToken}` },
    });
    expect(oldAccess.statusCode).toBe(401);

    expect((await login(PASSWORD)).statusCode).toBe(401);
    expect((await login(NEW_PASSWORD)).statusCode).toBe(200);
  });

  it('marks the address as verified: the link proved control of the mailbox', async () => {
    await requestReset();
    await post('password-reset/confirm', { token: tokenOf(outbox[0]), newPassword: NEW_PASSWORD });
    const [user] = await db.select().from(schema.users).where(eq(schema.users.id, userId));
    expect(user?.emailVerifiedAt).not.toBeNull();
  });

  it('clears "must change password": the person chose this one themselves (ADR-0048)', async () => {
    await db.update(schema.users).set({ mustChangePassword: true }).where(eq(schema.users.id, userId));
    await requestReset();
    await post('password-reset/confirm', { token: tokenOf(outbox[0]), newPassword: NEW_PASSWORD });
    const [user] = await db.select().from(schema.users).where(eq(schema.users.id, userId));
    expect(user?.mustChangePassword).toBe(false);
  });

  it('works once: the same link a second time is refused', async () => {
    await requestReset();
    const token = tokenOf(outbox[0]);
    expect((await post('password-reset/confirm', { token, newPassword: NEW_PASSWORD })).statusCode).toBe(204);
    const again = await post('password-reset/confirm', { token, newPassword: `${NEW_PASSWORD} again` });
    expect(again.statusCode).toBe(400);
    expect((await login(NEW_PASSWORD)).statusCode).toBe(200);
  });

  it('lets only one of two simultaneous uses of a link win', async () => {
    await requestReset();
    const token = tokenOf(outbox[0]);
    const results = await Promise.all([
      post('password-reset/confirm', { token, newPassword: 'first winning passphrase 111' }),
      post('password-reset/confirm', { token, newPassword: 'second winning passphrase 222' }),
    ]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([204, 400]);
  });

  it('gives one answer for a malformed, unknown, expired or wrong-purpose token', async () => {
    await requestReset();
    const token = tokenOf(outbox[0]);
    const bodies: string[] = [];
    const malformed = await post('password-reset/confirm', { token: 'short', newPassword: NEW_PASSWORD });
    const unknown = await post('password-reset/confirm', { token: 'A'.repeat(43), newPassword: NEW_PASSWORD });
    const wrongPurpose = await post('email-verification/confirm', { token });
    clock = new Date(Date.now() + PASSWORD_RESET_TTL_MS + 1000);
    const expired = await post('password-reset/confirm', { token, newPassword: NEW_PASSWORD });
    for (const res of [malformed, unknown, wrongPurpose, expired]) {
      expect(res.statusCode).toBe(400);
      bodies.push(res.body);
    }
    expect(new Set(bodies).size).toBe(1);
    expect((await login(PASSWORD)).statusCode).toBe(200);
  });

  it('a refused new password does not burn the link', async () => {
    await requestReset();
    const token = tokenOf(outbox[0]);
    const weak = await post('password-reset/confirm', { token, newPassword: 'short' });
    expect(weak.statusCode).toBe(400);
    expect(weak.json<{ error: { code: string; details: Array<{ path: string }> } }>().error).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [{ path: 'newPassword' }],
    });
    expect((await post('password-reset/confirm', { token, newPassword: NEW_PASSWORD })).statusCode).toBe(204);
  });

  it('refuses the link once the account is disabled', async () => {
    await requestReset();
    await db.update(schema.users).set({ status: 'disabled' }).where(eq(schema.users.id, userId));
    const res = await post('password-reset/confirm', { token: tokenOf(outbox[0]), newPassword: NEW_PASSWORD });
    expect(res.statusCode).toBe(400);
  });

  it('a normal password change cancels a live reset link', async () => {
    const current = await session();
    await requestReset();
    const changed = await post(
      'change-password',
      { currentPassword: PASSWORD, newPassword: NEW_PASSWORD },
      { authorization: `Bearer ${current.accessToken}` },
    );
    expect(changed.statusCode).toBe(200);
    const res = await post('password-reset/confirm', { token: tokenOf(outbox[0]), newPassword: 'yet another passphrase 333' });
    expect(res.statusCode).toBe(400);
  });

  it('throttles an address that keeps sending dead tokens', async () => {
    let last = 0;
    for (let i = 0; i < 11; i += 1) {
      const res = await post('password-reset/confirm', { token: 'B'.repeat(43), newPassword: NEW_PASSWORD }, {}, '10.9.9.9');
      last = res.statusCode;
    }
    expect(last).toBe(429);
  });

  it('rejects unknown fields instead of ignoring them', async () => {
    const res = await post('password-reset/confirm', { token: 'A'.repeat(43), newPassword: NEW_PASSWORD, userId });
    expect(res.statusCode).toBe(400);
    expect(res.json<{ error: { code: string } }>().error.code).toBe('VALIDATION_ERROR');
  });
});

describe('email verification', () => {
  it('sends a link to the signed-in person and confirms it without a session', async () => {
    const current = await session();
    const asked = await post('email-verification/request', undefined, { authorization: `Bearer ${current.accessToken}` });
    await authService?.drain();
    expect(asked.statusCode).toBe(204);
    expect(outbox[0]?.template).toBe('email_verify');
    expect(outbox[0]?.link.startsWith(`${ORIGIN}/app#/verify-email?token=`)).toBe(true);

    const meBefore = await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: { authorization: `Bearer ${current.accessToken}` } });
    expect(meBefore.json<{ data: { emailVerified: boolean } }>().data.emailVerified).toBe(false);

    const confirmed = await post('email-verification/confirm', { token: tokenOf(outbox[0]) });
    expect(confirmed.statusCode).toBe(204);
    const meAfter = await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: { authorization: `Bearer ${current.accessToken}` } });
    expect(meAfter.json<{ data: { emailVerified: boolean } }>().data.emailVerified).toBe(true);

    expect((await post('email-verification/confirm', { token: tokenOf(outbox[0]) })).statusCode).toBe(400);
  });

  it('needs a signed-in user to ask for a link', async () => {
    expect((await post('email-verification/request')).statusCode).toBe(401);
  });

  it('sends nothing once the address is verified', async () => {
    await db.update(schema.users).set({ emailVerifiedAt: new Date() }).where(eq(schema.users.id, userId));
    const current = await session();
    const res = await post('email-verification/request', undefined, { authorization: `Bearer ${current.accessToken}` });
    await authService?.drain();
    expect(res.statusCode).toBe(204);
    expect(outbox).toHaveLength(0);
  });

  it('limits one person to three links an hour', async () => {
    const current = await session();
    const codes: number[] = [];
    for (let i = 0; i < 4; i += 1) {
      const res = await post('email-verification/request', undefined, { authorization: `Bearer ${current.accessToken}` });
      codes.push(res.statusCode);
    }
    expect(codes).toEqual([204, 204, 204, 429]);
  });

  it('a verification token cannot reset a password', async () => {
    const current = await session();
    await post('email-verification/request', undefined, { authorization: `Bearer ${current.accessToken}` });
    await authService?.drain();
    const res = await post('password-reset/confirm', { token: tokenOf(outbox[0]), newPassword: NEW_PASSWORD });
    expect(res.statusCode).toBe(400);
    expect((await login(PASSWORD)).statusCode).toBe(200);
  });

  it('mails a verification link to a newly registered owner', async () => {
    const res = await post('register', { companyName: 'Beta Co', email: 'new.owner@beta.test', password: PASSWORD }, {}, '10.5.5.5');
    await authService?.drain();
    expect(res.statusCode).toBe(201);
    expect(outbox.map((m) => [m.to, m.template])).toEqual([['new.owner@beta.test', 'email_verify']]);
  });
});

describe('secrecy and the feature switch', () => {
  it('keeps tokens and links out of the audit trail and the request log', async () => {
    const current = await session();
    await requestReset();
    await post('email-verification/request', undefined, { authorization: `Bearer ${current.accessToken}` });
    await authService?.drain();
    const resetToken = tokenOf(outbox.find((m) => m.template === 'password_reset'));
    const verifyToken = tokenOf(outbox.find((m) => m.template === 'email_verify'));
    await post('email-verification/confirm', { token: verifyToken });
    await post('password-reset/confirm', { token: resetToken, newPassword: NEW_PASSWORD });
    await authService?.drain();

    const audit = await db.select().from(schema.auditLogs);
    const actions = audit.map((row) => row.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        'auth.password_reset_requested',
        'auth.password_reset_completed',
        'auth.email_verification_requested',
        'auth.email_verified',
      ]),
    );
    const haystack = JSON.stringify(audit) + logLines.join('');
    for (const secret of [resetToken, verifyToken, 'reset-password?token', 'verify-email?token', NEW_PASSWORD]) {
      expect(haystack).not.toContain(secret);
    }
  });

  it('answers 404 on all four routes while the feature is off', async () => {
    await app.close();
    app = newApp({ emailEnabled: false });
    const current = await session();
    const codes = [
      (await post('password-reset/request', { email: EMAIL })).statusCode,
      (await post('password-reset/confirm', { token: 'A'.repeat(43), newPassword: NEW_PASSWORD })).statusCode,
      (await post('email-verification/request', undefined, { authorization: `Bearer ${current.accessToken}` })).statusCode,
      (await post('email-verification/confirm', { token: 'A'.repeat(43) })).statusCode,
    ];
    expect(codes).toEqual([404, 404, 404, 404]);
  });
});

describe('own sessions', () => {
  const sessions = (accessToken: string, refreshToken?: string) =>
    app.inject({
      method: 'GET',
      url: '/api/v1/auth/sessions',
      headers: {
        authorization: `Bearer ${accessToken}`,
        ...(refreshToken !== undefined && { cookie: `${COOKIE}=${refreshToken}` }),
      },
    });

  it('lists live sessions and marks this device', async () => {
    const first = await session();
    const second = await session();
    const res = await sessions(second.accessToken, second.refreshToken);
    expect(res.statusCode).toBe(200);
    const list = res.json<{ data: Array<{ id: string; current: boolean; createdAt: string; lastUsedAt: string }> }>().data;
    expect(list).toHaveLength(2);
    expect(list.filter((s) => s.current)).toHaveLength(1);
    expect(JSON.stringify(list)).not.toContain(first.refreshToken);
    expect(res.body).not.toMatch(/tokenHash|token_hash/);
    for (const item of list) {
      // Stored by the database default: must be the real instant, not shifted by a server time zone.
      expect(Math.abs(Date.now() - new Date(item.createdAt).getTime())).toBeLessThan(60_000);
    }
  });

  it('signs out the other devices and keeps this one', async () => {
    const other = await session();
    const mine = await session();
    const res = await post('sessions/revoke-others', undefined, {
      authorization: `Bearer ${mine.accessToken}`,
      cookie: `${COOKIE}=${mine.refreshToken}`,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json<{ data: { revoked: number } }>().data.revoked).toBe(1);
    expect((await post('refresh', undefined, { cookie: `${COOKIE}=${other.refreshToken}` })).statusCode).toBe(401);
    expect((await post('refresh', undefined, { cookie: `${COOKIE}=${mine.refreshToken}` })).statusCode).toBe(200);
    const audit = await db.select().from(schema.auditLogs).where(eq(schema.auditLogs.action, 'auth.sessions_revoked'));
    expect(audit).toHaveLength(1);
  });

  it('refuses to sign out other devices without this device\'s own session cookie', async () => {
    const other = await session();
    const mine = await session();
    const res = await post('sessions/revoke-others', undefined, { authorization: `Bearer ${mine.accessToken}` });
    expect(res.statusCode).toBe(400);
    expect(res.json<{ error: { code: string } }>().error.code).toBe('NO_CURRENT_SESSION');
    expect((await post('refresh', undefined, { cookie: `${COOKIE}=${other.refreshToken}` })).statusCode).toBe(200);
  });

  it('never uses another person\'s cookie as "this device"', async () => {
    const otherUser = uuidv7();
    await db.insert(schema.users).values({ id: otherUser, email: 'second@alpha.test', passwordHash, tenantId, tenantRole: 'member' });
    const theirs = await post('login', { email: 'second@alpha.test', password: PASSWORD }, {}, '10.7.7.7');
    const mine = await session();
    const res = await post('sessions/revoke-others', undefined, {
      authorization: `Bearer ${mine.accessToken}`,
      cookie: `${COOKIE}=${cookieOf(theirs) as string}`,
    });
    expect(res.statusCode).toBe(401);
    expect((await post('refresh', undefined, { cookie: `${COOKIE}=${cookieOf(theirs) as string}` })).statusCode).toBe(200);
  });

  it('needs authentication', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/v1/auth/sessions' })).statusCode).toBe(401);
  });
});
