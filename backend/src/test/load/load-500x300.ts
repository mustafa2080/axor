/**
 * Load scenario "hundreds of companies x hundreds of users" (docs/performance/load-500x300.md).
 *
 *   pnpm --filter backend load500            # build + seed + every scenario, one and two instances
 *
 * or step by step:
 *
 *   pnpm --filter backend build
 *   pnpm --filter backend load500:seed       # 500 companies, about 150,000 users, in axor_load
 *   pnpm --filter backend load500:test -- --label=mine --out=/tmp/mine.json
 *   pnpm --filter backend load500:test -- --instances=2 --only=working-day,login-rush
 *
 * Same engine as load-test.ts (the BUILT server started as production would run it, node:http with
 * keep-alive, no dependency), with what that file does not have:
 *   - virtual USERS with think time instead of connections that never pause, each one a real
 *     account of a real seeded company with its own address;
 *   - an open-loop arrival rate for sign-ins (a fixed number arrive per second whether or not the
 *     server keeps up), and a "rush" of N people who retry until they are in;
 *   - errors split by kind: 503 busy, 429 rate limited, 5xx, timeouts;
 *   - latency per kind of request, the database's own counters, and how much CPU OTHER processes
 *     on the machine were using while each stage ran.
 *
 * Scenarios: working-day, login-rush, login-clear, staff-desk, busy-company, busy-company-one-address.
 * Options: --label= --out= --only=a,b --instances=1 --seconds=30 --warmup=5 --think=3000
 *          --users=100,300,600,1000 --rates=10,20,40,80 --rush=300:10,1000:30,1000:10
 *          --repeat=2 --env=KEY=VALUE (repeatable, passed to the server)
 * It refuses to run with NODE_ENV=production in its own environment and only ever touches axor_load.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { cpus, tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import mysql, { type RowDataPacket } from 'mysql2/promise';
import { uuidv7 } from '../../common/id.js';
import { createAccessTokenService } from '../../modules/auth/access-token.js';
import { hashPassword } from '../../modules/auth/password.js';
import { generateRefreshToken } from '../../modules/auth/refresh-token.js';
import { BUSY_COMPANY_INDEX, loadDatabaseUrl } from './seed-500x300.js';

const ORIGIN = 'https://load.axor.test';
const PASSWORD = `Load-${randomBytes(9).toString('base64url')}-9x`; // secret-scan:allow: generated per run for the seeded load-test users, never stored
const USER_AGENT = 'axor-load-test';
const COOKIE_NAME = '__Secure-axor_rt'; // the server runs with NODE_ENV=production
const BASE_PORT = 4330;
const REQUEST_TIMEOUT_MS = 15_000;
const here = path.dirname(fileURLToPath(import.meta.url));
const backendRoot = path.resolve(here, '../../..');

function option(name: string): string | undefined {
  const prefix = `--${name}=`;
  return process.argv.find((arg) => arg.startsWith(prefix))?.slice(prefix.length);
}
function options(name: string): string[] {
  const prefix = `--${name}=`;
  return process.argv.filter((arg) => arg.startsWith(prefix)).map((arg) => arg.slice(prefix.length));
}
const print = (text: string): void => void process.stdout.write(`${text}\n`);
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const INSTANCES = Number(option('instances') ?? '1');
const SECONDS = Number(option('seconds') ?? '30');
const WARMUP = Number(option('warmup') ?? '5');
const THINK_MS = Number(option('think') ?? '3000');
const USERS = (option('users') ?? '100,300,600,1000').split(',').map(Number);
const RATES = (option('rates') ?? '10,20,40,80').split(',').map(Number);
const RUSHES = (option('rush') ?? '300:10,1000:30,1000:10').split(',').map((pair) => {
  const [people, within] = pair.split(':').map(Number);
  return { people: people ?? 300, withinSeconds: within ?? 10 };
});
const REPEAT = Number(option('repeat') ?? '2');

// ---------------------------------------------------------------- HTTP client (keep-alive)
interface Reply {
  status: number;
  headers: http.IncomingHttpHeaders;
}
interface Call {
  /** What the request is, for the per-kind latency table. */
  name: string;
  method: 'GET' | 'POST' | 'PATCH';
  path: string;
  token?: string;
  cookie?: string;
  body?: unknown;
  ip?: string;
}

function send(agent: http.Agent, port: number, ip: string, call: Call): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const payload = call.body === undefined ? undefined : JSON.stringify(call.body);
    const request = http.request(
      {
        agent,
        host: '127.0.0.1',
        port,
        method: call.method,
        path: `/api/v1${call.path}`,
        timeout: REQUEST_TIMEOUT_MS,
        headers: {
          'x-forwarded-for': call.ip ?? ip,
          origin: ORIGIN,
          'user-agent': USER_AGENT,
          'accept-encoding': 'gzip, br',
          ...(call.token !== undefined && { authorization: `Bearer ${call.token}` }),
          ...(call.cookie !== undefined && { cookie: call.cookie }),
          ...(payload !== undefined && {
            'content-type': 'application/json',
            'content-length': String(Buffer.byteLength(payload)),
          }),
        },
      },
      (response) => {
        response.on('data', () => undefined);
        response.on('end', () => resolve({ status: response.statusCode ?? 0, headers: response.headers }));
        response.on('error', reject);
      },
    );
    request.on('timeout', () => request.destroy(new Error('client timeout')));
    request.on('error', reject);
    if (payload !== undefined) request.write(payload);
    request.end();
  });
}

function refreshCookie(reply: Reply): string | undefined {
  for (const line of reply.headers['set-cookie'] ?? []) {
    const pair = line.split(';')[0] ?? '';
    if (pair.startsWith(`${COOKIE_NAME}=`) && !pair.endsWith('=')) return pair;
  }
  return undefined;
}

// ---------------------------------------------------------------- server processes
interface Server {
  port: number;
  child: ChildProcess;
}
const scratch = mkdtempSync(path.join(tmpdir(), 'axor-load500-'));
const probeFile = path.join(scratch, 'probe.jsonl');
const jwtSecret = randomBytes(48).toString('base64url');
const tokens = createAccessTokenService({
  secret: jwtSecret,
  ttlSeconds: 3600,
  issuer: 'axor-api',
  audience: 'axor-web',
});

async function startServers(databaseUrl: string, extraEnv: Record<string, string>): Promise<Server[]> {
  const servers: Server[] = [];
  for (let i = 0; i < INSTANCES; i += 1) {
    const port = BASE_PORT + i;
    const child = spawn(process.execPath, ['--import', pathToFileURL(path.join(here, 'probe.mjs')).href, 'dist/server.js'], {
      cwd: backendRoot,
      stdio: ['ignore', 'ignore', 'inherit'],
      env: {
        PATH: process.env['PATH'] ?? '',
        NODE_ENV: 'production',
        LOG_LEVEL: 'warn',
        API_HOST: '127.0.0.1',
        API_PORT: String(port),
        DATABASE_URL: databaseUrl,
        JWT_ACCESS_SECRET: jwtSecret,
        ACCESS_TOKEN_TTL_SECONDS: '3600',
        WEB_ORIGIN: ORIGIN,
        TRUST_PROXY: 'true',
        API_INSTANCES: String(INSTANCES),
        LOAD_PROBE_FILE: probeFile,
        ...extraEnv,
      },
    });
    servers.push({ port, child });
  }
  const agent = new http.Agent();
  for (const server of servers) {
    const deadline = Date.now() + 30_000;
    for (;;) {
      try {
        const reply = await send(agent, server.port, '127.0.0.1', { name: 'ready', method: 'GET', path: '/health/ready' });
        if (reply.status === 200) break;
      } catch {
        // not listening yet
      }
      if (Date.now() > deadline) throw new Error(`The API did not become ready on port ${server.port}`);
      await sleep(200);
    }
  }
  agent.destroy();
  return servers;
}

async function stopServers(servers: Server[]): Promise<void> {
  await Promise.all(
    servers.map(
      (server) =>
        new Promise<void>((resolve) => {
          const force = setTimeout(() => server.child.kill('SIGKILL'), 15_000);
          server.child.once('exit', () => {
            clearTimeout(force);
            resolve();
          });
          server.child.kill('SIGTERM');
        }),
    ),
  );
}

// ---------------------------------------------------------------- the seeded data the scenarios use
interface Person {
  id: string;
  email: string;
  role: 'owner' | 'admin' | 'member' | 'read_only';
  company: number;
}
interface Fixture {
  /** People who may read the member list (owner, admin, member), oldest first, by company index. */
  people: Map<number, Person[]>;
  /** Disabled accounts a manager may enable, re-role and disable again, by company index. */
  targets: Map<number, string[]>;
  tenantIdOf: Map<number, string>;
  staffIds: string[];
  /** Accounts the sign-in scenarios use: active people of the focus companies. */
  loginAccounts: Person[];
  bigCompany: number;
  busyCompany: number;
  focusCompanies: number[];
  sizes: { companies: number; users: number; largest: number; busy: number; loginAccounts: number; databaseMb: number };
}

const BIG_COMPANY_INDEX = 0;
const FOCUS_COMPANIES = 40;
const LOGIN_COMPANIES = 60;

async function resetRunState(pool: mysql.Pool): Promise<void> {
  // Whatever an earlier run left behind: its sessions, throttle counters and audit rows, and the
  // member accounts it enabled or re-roled. The seeded audit rows carry `seed-` request ids.
  await pool.query('DELETE FROM refresh_sessions WHERE user_agent = ?', [USER_AGENT]);
  await pool.query('DELETE FROM shared_counters');
  await pool.query("DELETE FROM audit_logs WHERE request_id IS NULL OR request_id NOT LIKE 'seed-%'");
}

async function prepare(pool: mysql.Pool): Promise<Fixture> {
  const [tenants] = await pool.query<RowDataPacket[]>(
    "SELECT t.id, u.email FROM tenants t JOIN users u ON u.tenant_id = t.id AND u.tenant_role = 'owner' " +
      "WHERE t.status = 'active' AND u.email LIKE 'owner@c%.load.test'",
  );
  if (tenants.length < 100) throw new Error('Seed data is missing. Run `pnpm --filter backend load500:seed` first.');
  const tenantIdOf = new Map<number, string>();
  for (const row of tenants) {
    const index = Number(/^owner@c(\d+)\.load\.test$/.exec(String(row['email']))?.[1]);
    if (Number.isInteger(index)) tenantIdOf.set(index, String(row['id']));
  }
  const active = [...tenantIdOf.keys()].sort((a, b) => a - b);
  const others = active.filter((index) => index !== BIG_COMPANY_INDEX && index !== BUSY_COMPANY_INDEX && index > BUSY_COMPANY_INDEX);
  const focusCompanies = others.slice(0, FOCUS_COMPANIES);
  const loginCompanies = [BUSY_COMPANY_INDEX, ...others.slice(0, LOGIN_COMPANIES - 1)];
  await resetRunState(pool);

  const people = new Map<number, Person[]>();
  const targets = new Map<number, string[]>();
  for (const company of [BIG_COMPANY_INDEX, BUSY_COMPANY_INDEX, ...focusCompanies]) {
    const tenantId = tenantIdOf.get(company);
    if (tenantId === undefined) throw new Error(`Company ${company} is missing or not active; reseed.`);
    const [rows] = await pool.query<RowDataPacket[]>(
      "SELECT id, email, tenant_role FROM users WHERE tenant_id = ? AND status = 'active' " +
        "AND tenant_role IN ('owner', 'admin', 'member') ORDER BY created_at, id LIMIT 600",
      [tenantId],
    );
    people.set(
      company,
      rows.map((row) => ({ id: String(row['id']), email: String(row['email']), role: row['tenant_role'] as Person['role'], company })),
    );
    // Put back what an earlier run changed, then list the accounts managers may work on.
    await pool.query(
      "UPDATE users SET status = 'disabled', tenant_role = 'member' WHERE tenant_id = ? AND email LIKE 'u%' AND full_name = 'load-target'",
      [tenantId],
    );
    await pool.query(
      "UPDATE users SET full_name = 'load-target', tenant_role = 'member' WHERE tenant_id = ? AND status = 'disabled' AND tenant_role IN ('member', 'read_only')",
      [tenantId],
    );
    const [disabled] = await pool.query<RowDataPacket[]>(
      "SELECT id FROM users WHERE tenant_id = ? AND full_name = 'load-target' ORDER BY id",
      [tenantId],
    );
    targets.set(company, disabled.map((row) => String(row['id'])));
  }

  // The sign-in accounts get this run's password: four real Argon2id hashes (four salts), spread
  // over the accounts. Verifying costs the same whichever hash an account holds.
  const pool4 = await Promise.all([0, 1, 2, 3].map(() => hashPassword(PASSWORD)));
  const loginTenantIds = loginCompanies.map((company) => tenantIdOf.get(company)!);
  await pool.query(
    "UPDATE users SET password_hash = ELT(1 + (CRC32(id) % 4), ?, ?, ?, ?) WHERE tenant_id IN (?) AND status = 'active'",
    [...pool4, loginTenantIds],
  );
  const [accounts] = await pool.query<RowDataPacket[]>(
    "SELECT id, email, tenant_role FROM users WHERE tenant_id IN (?) AND status = 'active' ORDER BY id",
    [loginTenantIds],
  );
  const loginAccounts = accounts.map((row) => ({
    id: String(row['id']),
    email: String(row['email']),
    role: row['tenant_role'] as Person['role'],
    company: Number(/@c(\d+)\.load\.test$/.exec(String(row['email']))?.[1] ?? -1),
  }));
  // Deterministic shuffle, so consecutive sign-ins come from different companies.
  loginAccounts.sort((a, b) => (a.id.slice(-12) < b.id.slice(-12) ? -1 : 1));

  const [staff] = await pool.query<RowDataPacket[]>("SELECT id FROM users WHERE email LIKE 'staff-%@load.test' ORDER BY email");
  const [[counts]] = await pool.query<RowDataPacket[]>(
    'SELECT (SELECT COUNT(*) FROM tenants) AS companies, (SELECT COUNT(*) FROM users) AS users',
  );
  const [[size]] = await pool.query<RowDataPacket[]>(
    'SELECT ROUND(SUM(data_length + index_length) / 1048576) AS mb FROM information_schema.tables WHERE table_schema = DATABASE()',
  );
  const countIn = async (company: number): Promise<number> => {
    const [[row]] = await pool.query<RowDataPacket[]>('SELECT COUNT(*) AS n FROM users WHERE tenant_id = ?', [tenantIdOf.get(company)]);
    return Number(row?.['n'] ?? 0);
  };
  return {
    people,
    targets,
    tenantIdOf,
    staffIds: staff.map((row) => String(row['id'])),
    loginAccounts,
    bigCompany: BIG_COMPANY_INDEX,
    busyCompany: BUSY_COMPANY_INDEX,
    focusCompanies,
    sizes: {
      companies: Number(counts?.['companies']),
      users: Number(counts?.['users']),
      largest: await countIn(BIG_COMPANY_INDEX),
      busy: await countIn(BUSY_COMPANY_INDEX),
      loginAccounts: loginAccounts.length,
      databaseMb: Number(size?.['mb']),
    },
  };
}

// ---------------------------------------------------------------- virtual users
interface Vu {
  index: number;
  ip: string;
  port: number;
  token: string;
  cookie?: string | undefined;
  count: number;
  next: (vu: Vu) => Call;
  after?: (vu: Vu, call: Call, reply: Reply) => void;
}
const ipOf = (n: number): string => `10.${(n >> 16) & 255}.${(n >> 8) & 255}.${n & 255}`;
let addressCursor = 100_000;
const freshIp = (): string => ipOf((addressCursor += 1));

const tokenCache = new Map<string, string>();
async function tokenFor(userId: string): Promise<string> {
  let token = tokenCache.get(userId);
  if (token === undefined) {
    token = (await tokens.sign(userId)).token;
    tokenCache.set(userId, token);
  }
  return token;
}

/** Picks an entry by weight; `roll` is a number in [0, 1). */
function weighted<T>(table: ReadonlyArray<readonly [number, T]>, roll: number): T {
  const total = table.reduce((sum, [weight]) => sum + weight, 0);
  let left = roll * total;
  for (const [weight, value] of table) {
    left -= weight;
    if (left < 0) return value;
  }
  return table[table.length - 1]![1];
}

/**
 * What one company user does on a working day. Mostly reads of the company's own screens; managers
 * (owner, admin) who were given an account to work on also enable it, change its role twice and
 * disable it again, in that order, so every write is valid when it is sent.
 */
function companyUser(person: Person, companySize: number, target: string | undefined) {
  let writeStep = 0;
  const deepOffset = Math.max(0, Math.floor((companySize - 60) / 50) * 50);
  const listLabel = companySize >= 1000 ? 'members list (2,000 company)' : 'members list (300 company)';
  return (vu: Vu): Call => {
    const token = vu.token;
    const kind = weighted(
      [
        [26, 'subscriptions'],
        [18, 'profile'],
        [22, 'members'],
        [10, 'usage'],
        [12, 'me'],
        [7, 'refresh'],
        [5, 'write'],
      ] as const,
      Math.random(),
    );
    if (kind === 'subscriptions') return { name: 'company subscriptions + renewal', method: 'GET', path: '/subscriptions', token };
    if (kind === 'profile') return { name: 'company profile', method: 'GET', path: '/company/profile', token };
    if (kind === 'usage') return { name: 'seat usage', method: 'GET', path: '/members/usage', token };
    if (kind === 'me') return { name: 'auth/me', method: 'GET', path: '/auth/me', token };
    if (kind === 'members') {
      // Two in three look at the first page; the rest are somewhere deep in the list.
      const deep = Math.random() < 0.34;
      return {
        name: `${listLabel}, ${deep ? 'deep page' : 'first page'}`,
        method: 'GET',
        path: `/members?limit=50&offset=${deep ? deepOffset : 0}`,
        token,
      };
    }
    if (kind === 'refresh' && vu.cookie !== undefined) {
      return { name: 'session refresh', method: 'POST', path: '/auth/refresh', cookie: vu.cookie };
    }
    if (kind === 'write' && target !== undefined && (person.role === 'owner' || person.role === 'admin')) {
      const step = writeStep % 4;
      writeStep += 1;
      if (step === 0) return { name: 'member write (enable, seat check)', method: 'POST', path: `/members/${target}/enable`, token, body: {} };
      if (step === 1) return { name: 'member write (role)', method: 'PATCH', path: `/members/${target}/role`, token, body: { role: 'read_only' } };
      if (step === 2) return { name: 'member write (role)', method: 'PATCH', path: `/members/${target}/role`, token, body: { role: 'member' } };
      return { name: 'member write (disable)', method: 'POST', path: `/members/${target}/disable`, token, body: {} };
    }
    return { name: 'company subscriptions + renewal', method: 'GET', path: '/subscriptions', token };
  };
}

const SEARCH_WORDS = ['النيل', 'Delta', 'النور', 'Cairo Logistics', 'للشحن', 'Giza', 'owner@c4', 'u12@c'];
function staffUser(fixture: Fixture) {
  const companies = [...fixture.tenantIdOf.values()];
  return (vu: Vu): Call => {
    const token = vu.token;
    const n = vu.count + vu.index * 7;
    const kind = weighted(
      [
        [20, 'dashboard'],
        [20, 'renewals'],
        [10, 'calendar'],
        [10, 'forecast'],
        [20, 'company'],
        [10, 'search'],
        [10, 'companies'],
      ] as const,
      Math.random(),
    );
    if (kind === 'dashboard') return { name: 'staff: dashboard counts', method: 'GET', path: '/admin/dashboard', token };
    if (kind === 'renewals') {
      return { name: 'staff: renewals list', method: 'GET', path: `/admin/renewals?within=${n % 2 === 0 ? '30' : 'all'}&includeOverdue=true&limit=50`, token };
    }
    if (kind === 'calendar') return { name: 'staff: renewals calendar', method: 'GET', path: '/admin/renewals/calendar', token };
    if (kind === 'forecast') return { name: 'staff: renewals forecast', method: 'GET', path: '/admin/renewals/forecast', token };
    if (kind === 'company') return { name: 'staff: company profile', method: 'GET', path: `/admin/tenants/${companies[n % companies.length]!}`, token };
    if (kind === 'search') {
      return { name: 'staff: search', method: 'GET', path: `/admin/search?q=${encodeURIComponent(SEARCH_WORDS[n % SEARCH_WORDS.length]!)}`, token };
    }
    return { name: 'staff: companies list', method: 'GET', path: `/admin/tenants?limit=50&offset=${(n * 50) % 450}`, token };
  };
}

async function makeVus(
  fixture: Fixture,
  pool: mysql.Pool,
  servers: Server[],
  plan: Array<{ person: Person } | { staff: string }>,
  sharedIp?: string,
): Promise<Vu[]> {
  const taken = new Map<number, number>();
  const vus: Vu[] = [];
  const sessionRows: unknown[][] = [];
  const expiresAt = new Date(Date.now() + 30 * 86_400_000);
  for (const [index, who] of plan.entries()) {
    const port = servers[index % servers.length]!.port;
    const ip = sharedIp ?? freshIp();
    if ('staff' in who) {
      vus.push({ index, ip, port, token: await tokenFor(who.staff), count: 0, next: staffUser(fixture) });
      continue;
    }
    const { person } = who;
    const companyTargets = fixture.targets.get(person.company) ?? [];
    let target: string | undefined;
    if (person.role === 'owner' || person.role === 'admin') {
      const used = taken.get(person.company) ?? 0;
      target = companyTargets[used];
      taken.set(person.company, used + 1);
    }
    const size = person.company === fixture.bigCompany ? fixture.sizes.largest : fixture.sizes.busy;
    const fresh = generateRefreshToken();
    sessionRows.push([uuidv7(), person.id, uuidv7(), fresh.tokenHash, expiresAt, USER_AGENT]);
    vus.push({
      index,
      ip,
      port,
      token: await tokenFor(person.id),
      cookie: `${COOKIE_NAME}=${fresh.token}`,
      count: 0,
      next: companyUser(person, size, target),
      after: (vu, call, reply) => {
        if (call.name !== 'session refresh') return;
        // A rotated session comes back in the cookie; a refused one leaves this user without one.
        vu.cookie = reply.status === 200 ? refreshCookie(reply) : undefined;
      },
    });
  }
  // Every company user starts the day already signed in: one live session each, written straight
  // to the table (signing 1,000 people in through the API first would be a load test of its own).
  for (let start = 0; start < sessionRows.length; start += 500) {
    await pool.query(
      'INSERT INTO refresh_sessions (id, user_id, family_id, token_hash, expires_at, user_agent) VALUES ?',
      [sessionRows.slice(start, start + 500)],
    );
  }
  return vus;
}

/** Who is online in the "working day": staff, the 2,000 company, the busy company, 40 others. */
function workingDayPlan(fixture: Fixture, users: number): Array<{ person: Person } | { staff: string }> {
  const staff = Math.min(25, Math.max(2, Math.round(users * 0.03)));
  const big = Math.round(users * 0.12);
  const plan: Array<{ person: Person } | { staff: string }> = [];
  for (let i = 0; i < staff; i += 1) plan.push({ staff: fixture.staffIds[i % fixture.staffIds.length]! });
  const bigPeople = fixture.people.get(fixture.bigCompany)!;
  for (let i = 0; i < big; i += 1) plan.push({ person: bigPeople[i % bigPeople.length]! });
  const rest = [fixture.busyCompany, ...fixture.focusCompanies];
  const cursor = new Map<number, number>();
  for (let i = 0; plan.length < users; i += 1) {
    const company = rest[i % rest.length]!;
    const list = fixture.people.get(company)!;
    const at = cursor.get(company) ?? 0;
    cursor.set(company, at + 1);
    plan.push({ person: list[at % list.length]! });
  }
  return plan;
}

// ---------------------------------------------------------------- measuring
interface Machine {
  /** CPU used by everything on the machine, in cores (1.0 = one core fully busy). */
  totalCores: number;
  apiCores: number;
  databaseCores: number;
  generatorCores: number;
  /** total - api - database - generator: other work that shared the CPU during the stage. */
  otherCores: number;
}
interface KindStats {
  name: string;
  requests: number;
  okPct: number;
  p50: number;
  p95: number;
}
interface StageResult {
  label: string;
  seconds: number;
  requests: number;
  rps: number;
  okRps: number;
  p50: number;
  p95: number;
  p99: number;
  max: number;
  /** Percent of all requests, by kind. */
  busy503Pct: number;
  limited429Pct: number;
  server5xxPct: number;
  timeoutPct: number;
  otherPct: number;
  statuses: Record<string, number>;
  dbConnectionsMax: number;
  dbRunningMax: number;
  dbDiskReads: number;
  dbRowLockWaits: number;
  loopP99MaxMs: number;
  rssMaxMb: number;
  machine: Machine;
  kinds: KindStats[];
  extra?: Record<string, number | string>;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)]!;
}
const round = (value: number): number => Math.round(value * 10) / 10;

/** Whole-machine CPU time in 10 ms ticks, the unit of /proc. os.cpus() also works off Linux. */
function cpuTicks(): { total: number; idle: number } {
  const times = cpus().map((cpu) => cpu.times);
  const sum = (values: number[]): number => values.reduce((total, value) => total + value, 0) / 10;
  return { total: sum(times.flatMap((time) => Object.values(time))), idle: sum(times.map((time) => time.idle)) };
}
function processTicks(pid: number): number {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
    return Number(fields[11]) + Number(fields[12]);
  } catch {
    return 0;
  }
}
function databasePid(): number {
  try {
    for (const name of ['/run/mysqld/mysqld.pid', '/var/run/mysqld/mysqld.pid', '/var/lib/mysql/' + readFileSync('/proc/sys/kernel/hostname', 'utf8').trim() + '.pid']) {
      if (existsSync(name)) return Number(readFileSync(name, 'utf8').trim());
    }
  } catch {
    // not readable from here: the database CPU column stays 0
  }
  return 0;
}

class Recorder {
  private readonly latencies: number[] = [];
  private readonly okLatencies: number[] = [];
  private readonly statuses: Record<string, number> = {};
  private readonly kinds = new Map<string, { latencies: number[]; ok: number }>();
  private okCount = 0;
  record(name: string, key: string, ok: boolean, ms: number): void {
    this.latencies.push(ms);
    this.statuses[key] = (this.statuses[key] ?? 0) + 1;
    let kind = this.kinds.get(name);
    if (kind === undefined) this.kinds.set(name, (kind = { latencies: [], ok: 0 }));
    kind.latencies.push(ms);
    if (ok) {
      this.okCount += 1;
      this.okLatencies.push(ms);
      kind.ok += 1;
    }
  }
  summary(elapsed: number) {
    const all = this.latencies.sort((a, b) => a - b);
    const total = all.length;
    const pct = (count: number): number => (total === 0 ? 0 : Math.round((count / total) * 1000) / 10);
    const of = (test: (key: string) => boolean): number =>
      Object.entries(this.statuses).reduce((sum, [key, count]) => (test(key) ? sum + count : sum), 0);
    const busy = of((key) => key === '503');
    const limited = of((key) => key === '429');
    const server = of((key) => /^5\d\d$/.test(key) && key !== '503');
    const timeouts = of((key) => key === 'timeout' || key === 'socket');
    return {
      requests: total,
      rps: round(total / elapsed),
      okRps: round(this.okCount / elapsed),
      p50: round(percentile(all, 50)),
      p95: round(percentile(all, 95)),
      p99: round(percentile(all, 99)),
      max: round(all.at(-1) ?? 0),
      busy503Pct: pct(busy),
      limited429Pct: pct(limited),
      server5xxPct: pct(server),
      timeoutPct: pct(timeouts),
      otherPct: pct(total - this.okCount - busy - limited - server - timeouts),
      statuses: this.statuses,
      kinds: [...this.kinds.entries()]
        .map(([name, kind]) => {
          const sorted = kind.latencies.sort((a, b) => a - b);
          return {
            name,
            requests: sorted.length,
            okPct: Math.round((kind.ok / sorted.length) * 1000) / 10,
            p50: round(percentile(sorted, 50)),
            p95: round(percentile(sorted, 95)),
          };
        })
        .sort((a, b) => b.p95 - a.p95),
    };
  }
}

/** Watches the database, the API processes and the machine for the length of one stage. */
async function observe<T>(
  monitor: mysql.Pool,
  servers: Server[],
  baselineDbConnections: number,
  work: () => Promise<T>,
): Promise<{ value: T; dbConnectionsMax: number; dbRunningMax: number; dbDiskReads: number; dbRowLockWaits: number; loopP99MaxMs: number; rssMaxMb: number; machine: Machine }> {
  const counters = async (): Promise<Record<string, number>> => {
    const [rows] = await monitor.query<RowDataPacket[]>(
      "SHOW GLOBAL STATUS WHERE Variable_name IN ('Threads_connected', 'Threads_running', 'Innodb_buffer_pool_reads', 'Innodb_row_lock_waits')",
    );
    return Object.fromEntries(rows.map((row) => [String(row['Variable_name']), Number(row['Value'])]));
  };
  const before = await counters();
  let dbMax = 0;
  let dbRunningMax = 0;
  const sampler = setInterval(() => {
    void counters()
      .then((now) => {
        dbMax = Math.max(dbMax, (now['Threads_connected'] ?? 0) - baselineDbConnections);
        dbRunningMax = Math.max(dbRunningMax, (now['Threads_running'] ?? 1) - 1);
      })
      .catch(() => undefined);
  }, 500);
  const dbPid = databasePid();
  const started = Date.now();
  const cpu0 = cpuTicks();
  const db0 = processTicks(dbPid);
  const api0 = servers.reduce((sum, server) => sum + processTicks(server.child.pid ?? 0), 0);
  const gen0 = process.cpuUsage();
  let value: T;
  try {
    value = await work();
  } finally {
    clearInterval(sampler);
  }
  const elapsed = (Date.now() - started) / 1000;
  const cpu1 = cpuTicks();
  const hz = 100;
  const gen = process.cpuUsage(gen0);
  const totalCores = (cpu1.total - cpu0.total - (cpu1.idle - cpu0.idle)) / hz / elapsed;
  const apiCores = (servers.reduce((sum, server) => sum + processTicks(server.child.pid ?? 0), 0) - api0) / hz / elapsed;
  const databaseCores = (processTicks(dbPid) - db0) / hz / elapsed;
  const generatorCores = (gen.user + gen.system) / 1e6 / elapsed;
  const after = await counters();
  const probe = existsSync(probeFile)
    ? readFileSync(probeFile, 'utf8')
        .split('\n')
        .filter((line) => line !== '')
        .map((line) => JSON.parse(line) as { t: number; pid: number; rssMb: number; loopP99Ms: number })
        .filter((line) => line.t >= started)
    : [];
  const rss = new Map<number, number>();
  for (const line of probe) rss.set(line.pid, Math.max(rss.get(line.pid) ?? 0, line.rssMb));
  const two = (n: number): number => Math.round(n * 100) / 100;
  return {
    value,
    dbConnectionsMax: dbMax,
    dbRunningMax,
    dbDiskReads: (after['Innodb_buffer_pool_reads'] ?? 0) - (before['Innodb_buffer_pool_reads'] ?? 0),
    dbRowLockWaits: (after['Innodb_row_lock_waits'] ?? 0) - (before['Innodb_row_lock_waits'] ?? 0),
    loopP99MaxMs: probe.reduce((max, line) => Math.max(max, line.loopP99Ms), 0),
    rssMaxMb: [...rss.values()].reduce((sum, mb) => sum + mb, 0),
    machine: {
      totalCores: two(totalCores),
      apiCores: two(apiCores),
      databaseCores: two(databaseCores),
      generatorCores: two(generatorCores),
      otherCores: two(Math.max(0, totalCores - apiCores - databaseCores - generatorCores)),
    },
  };
}

function keyOf(error: unknown): string {
  return error instanceof Error && error.message === 'client timeout' ? 'timeout' : 'socket';
}

/** Virtual users with think time: each waits (exponential, mean `thinkMs`) between its requests. */
async function runUsers(vus: Vu[], ok: (call: Call, status: number) => boolean, thinkMs: number): Promise<{ recorder: Recorder; elapsed: number }> {
  const agent = new http.Agent({ keepAlive: true, maxSockets: vus.length, maxFreeSockets: vus.length });
  const recorder = new Recorder();
  const measureFrom = Date.now() + WARMUP * 1000;
  const end = measureFrom + SECONDS * 1000;
  const think = (): number => Math.min(thinkMs * 5, -Math.log(1 - Math.random()) * thinkMs);
  await Promise.all(
    vus.map(async (vu) => {
      // People do not all click at the same instant: start spread over one think time.
      await sleep(Math.random() * thinkMs);
      while (Date.now() < end) {
        const call = vu.next(vu);
        vu.count += 1;
        const t0 = performance.now();
        let key: string;
        let good = false;
        try {
          const reply = await send(agent, vu.port, vu.ip, call);
          key = String(reply.status);
          good = ok(call, reply.status);
          vu.after?.(vu, call, reply);
        } catch (error) {
          key = keyOf(error);
        }
        if (t0 + performance.timeOrigin >= measureFrom) recorder.record(call.name, key, good, performance.now() - t0);
        await sleep(think());
      }
    }),
  );
  agent.destroy();
  return { recorder, elapsed: SECONDS };
}

// ---------------------------------------------------------------- scenarios
type StageRunner = (servers: Server[]) => Promise<StageResult>;
interface Scenario {
  name: string;
  what: string;
  env?: Record<string, string>;
  stages: (fixture: Fixture, pool: mysql.Pool, monitor: mysql.Pool, baseline: () => number) => StageRunner[];
}

const anyOk = (_call: Call, status: number): boolean => status === 200 || status === 201 || status === 204;

function usersStage(
  label: string,
  pool: mysql.Pool,
  monitor: mysql.Pool,
  baseline: () => number,
  fixture: Fixture,
  plan: () => Array<{ person: Person } | { staff: string }>,
  thinkMs: number,
  sharedIp?: string,
): StageRunner {
  return async (servers) => {
    await pool.query('DELETE FROM refresh_sessions WHERE user_agent = ?', [USER_AGENT]);
    const vus = await makeVus(fixture, pool, servers, plan(), sharedIp);
    const seen = await observe(monitor, servers, baseline(), () => runUsers(vus, anyOk, thinkMs));
    const { value, ...rest } = seen;
    return { label, seconds: value.elapsed, ...value.recorder.summary(value.elapsed), ...rest, extra: { users: vus.length, thinkMs } };
  };
}

function scenarios(): Scenario[] {
  return [
    {
      name: 'working-day',
      what:
        `Signed-in people at work, one request every ${THINK_MS / 1000} s on average each: 3% platform staff (dashboard, renewals, calendar, forecast, ` +
        'company profile, search, companies), 12% in the 2,000-person company, the rest spread over the 300-person company and 40 others ' +
        '(subscriptions with renewal, company profile, members list first and deep page, seat usage, auth/me, session refresh, member writes by managers)',
      stages: (fixture, pool, monitor, baseline) =>
        USERS.map((users) =>
          usersStage(`${users} users`, pool, monitor, baseline, fixture, () => workingDayPlan(fixture, users), THINK_MS),
        ),
    },
    {
      name: 'login-rush',
      what:
        'Morning sign-ins at a fixed arrival rate (open loop: they keep arriving whether or not the server keeps up), every one a different person ' +
        'of 60 companies from a different address, correct password (Argon2id verify + session row + audit row)',
      stages: (fixture, _pool, monitor, baseline) => {
        let cursor = 0;
        return RATES.map((rate): StageRunner => async (servers) => {
          const agent = new http.Agent({ keepAlive: true, maxSockets: Infinity });
          const recorder = new Recorder();
          const total = rate * SECONDS;
          const seen = await observe(monitor, servers, baseline(), async () => {
            const started = Date.now();
            const pending: Array<Promise<void>> = [];
            for (let n = 0; n < total; n += 1) {
              const due = started + (n / rate) * 1000;
              const wait = due - Date.now();
              if (wait > 0) await sleep(wait);
              const account = fixture.loginAccounts[(cursor += 1) % fixture.loginAccounts.length]!;
              const call: Call = { name: 'sign-in', method: 'POST', path: '/auth/login', body: { email: account.email, password: PASSWORD } };
              const t0 = performance.now();
              pending.push(
                send(agent, servers[n % servers.length]!.port, freshIp(), call)
                  .then((reply) => recorder.record(call.name, String(reply.status), reply.status === 200, performance.now() - t0))
                  .catch((error: unknown) => recorder.record(call.name, keyOf(error), false, performance.now() - t0)),
              );
            }
            await Promise.all(pending);
            return (Date.now() - started) / 1000;
          });
          agent.destroy();
          const { value: elapsed, ...rest } = seen;
          // Throughput over the arrival window: what matters is how many got in per second offered.
          return { label: `${rate} sign-ins/s offered`, seconds: round(elapsed), ...recorder.summary(SECONDS), ...rest, extra: { offeredPerSecond: rate, offered: total } };
        });
      },
    },
    {
      name: 'login-clear',
      what:
        'A rush of N different people who all want in within a short window and do not give up: a refused sign-in (503 busy or 429) is tried again ' +
        'after the Retry-After the server sent plus up to one second. Measures how long until the last one is in',
      stages: (fixture, _pool, monitor, baseline) => {
        let cursor = 20_000;
        return RUSHES.map(({ people, withinSeconds }): StageRunner => async (servers) => {
          const agent = new http.Agent({ keepAlive: true, maxSockets: Infinity });
          const recorder = new Recorder();
          const waits: number[] = [];
          let gaveUp = 0;
          const giveUpAfterMs = 300_000;
          const seen = await observe(monitor, servers, baseline(), async () => {
            const started = Date.now();
            await Promise.all(
              Array.from({ length: people }, async (_, n) => {
                await sleep((n / people) * withinSeconds * 1000);
                const arrived = Date.now();
                const account = fixture.loginAccounts[(cursor += 1) % fixture.loginAccounts.length]!;
                const ip = freshIp();
                const call: Call = { name: 'sign-in', method: 'POST', path: '/auth/login', body: { email: account.email, password: PASSWORD } };
                for (;;) {
                  const t0 = performance.now();
                  let retryAfter = 1;
                  try {
                    const reply = await send(agent, servers[n % servers.length]!.port, ip, call);
                    recorder.record(call.name, String(reply.status), reply.status === 200, performance.now() - t0);
                    if (reply.status === 200) {
                      waits.push(Date.now() - arrived);
                      return;
                    }
                    retryAfter = Math.max(1, Number(reply.headers['retry-after'] ?? '1') || 1);
                  } catch (error) {
                    recorder.record(call.name, keyOf(error), false, performance.now() - t0);
                  }
                  if (Date.now() - arrived > giveUpAfterMs) {
                    gaveUp += 1;
                    return;
                  }
                  await sleep(retryAfter * 1000 + Math.random() * 1000);
                }
              }),
            );
            return (Date.now() - started) / 1000;
          });
          agent.destroy();
          const { value: elapsed, ...rest } = seen;
          waits.sort((a, b) => a - b);
          return {
            label: `${people} people within ${withinSeconds} s`,
            seconds: round(elapsed),
            ...recorder.summary(elapsed),
            ...rest,
            extra: {
              people,
              withinSeconds,
              secondsUntilEveryoneIsIn: round(elapsed),
              waitP50Ms: Math.round(percentile(waits, 50)),
              waitP95Ms: Math.round(percentile(waits, 95)),
              waitMaxMs: Math.round(waits.at(-1) ?? 0),
              attemptsPerPerson: Math.round(((waits.length === 0 ? 0 : recorder.summary(elapsed).requests) / Math.max(1, people)) * 100) / 100,
              gaveUp,
            },
          };
        });
      },
    },
    {
      name: 'staff-desk',
      what:
        'Platform staff only, 20 of them with a request every half second each (far more than a real team): dashboard counts, renewals list, ' +
        'calendar, forecast, company profile, search, companies list. Used to compare DASHBOARD_CACHE_TTL_MS=0 with the default',
      stages: (fixture, pool, monitor, baseline) => [
        usersStage(
          '20 staff, a request every 0.5 s each',
          pool,
          monitor,
          baseline,
          fixture,
          () => Array.from({ length: 20 }, (_, i) => ({ staff: fixture.staffIds[i % fixture.staffIds.length]! })),
          500,
        ),
      ],
    },
    {
      name: 'busy-company',
      what:
        'Everyone of the 300-person company who may open the member list is online at once, each from their own address ' +
        '(people working from different places): company screens, member lists, refreshes, managers enabling and disabling accounts (seat check)',
      stages: (fixture, pool, monitor, baseline) =>
        [3000, 1000].map((thinkMs) =>
          usersStage(
            `all of one company, a request every ${thinkMs / 1000} s each`,
            pool,
            monitor,
            baseline,
            fixture,
            () => fixture.people.get(fixture.busyCompany)!.map((person) => ({ person })),
            thinkMs,
          ),
        ),
    },
    {
      name: 'busy-company-one-address',
      what:
        'The same company, but everyone behind ONE public address (an office network): the per-address rate limits ' +
        '(60 a minute for members, subscriptions and the company profile, 30 a minute for the session endpoints) now count the whole office together',
      stages: (fixture, pool, monitor, baseline) => [
        usersStage(
          'all of one company behind one address, a request every 3 s each',
          pool,
          monitor,
          baseline,
          fixture,
          () => fixture.people.get(fixture.busyCompany)!.map((person) => ({ person })),
          3000,
          '203.0.113.77',
        ),
      ],
    },
  ];
}

function printStage(result: StageResult): void {
  const cells = [
    result.label.padEnd(44),
    String(result.rps).padStart(7),
    String(result.okRps).padStart(7),
    String(result.p50).padStart(7),
    String(result.p95).padStart(7),
    String(result.p99).padStart(7),
    `${result.busy503Pct}/${result.limited429Pct}/${result.server5xxPct}/${result.timeoutPct}`.padStart(16),
    `${result.dbConnectionsMax}/${result.dbRunningMax}`.padStart(6),
    String(result.loopP99MaxMs).padStart(6),
    `${result.machine.apiCores}/${result.machine.databaseCores}/${result.machine.generatorCores}/${result.machine.otherCores}`.padStart(20),
  ];
  print(`  ${cells.join(' ')}  ${JSON.stringify(result.statuses)}${result.extra === undefined ? '' : ` ${JSON.stringify(result.extra)}`}`);
}

async function main(): Promise<void> {
  const databaseUrl = loadDatabaseUrl();
  if (!existsSync(path.join(backendRoot, 'dist/server.js'))) throw new Error('Build the backend first: pnpm --filter backend build');
  const monitor = mysql.createPool({ uri: databaseUrl, connectionLimit: 1, timezone: 'Z' });
  const pool = mysql.createPool({ uri: databaseUrl, connectionLimit: 2, timezone: 'Z' });
  const only = option('only')?.split(',');
  const extraEnv = Object.fromEntries(
    options('env').map((pair) => {
      const at = pair.indexOf('=');
      return [pair.slice(0, at), pair.slice(at + 1)];
    }),
  );
  const report: Array<{ name: string; what: string; runs: StageResult[][] }> = [];
  let sizes: Fixture['sizes'] | undefined;
  try {
    const fixture = await prepare(pool);
    sizes = fixture.sizes;
    print(`Data: ${JSON.stringify(fixture.sizes)}; instances: ${INSTANCES}; ${SECONDS} s per stage after ${WARMUP} s warm-up; repeat ${REPEAT}`);
    for (const scenario of scenarios()) {
      if (only !== undefined && !only.includes(scenario.name)) continue;
      print(`\n${scenario.name}: ${scenario.what}`);
      print(`  ${'stage'.padEnd(44)}   req/s    ok/s     p50     p95     p99  503/429/5xx/t.o%  db c/r   loop  cpu api/db/gen/other  statuses`);
      const runs: StageResult[][] = [];
      for (let run = 0; run < REPEAT; run += 1) {
        // A fresh process and clean run state per repetition: throttles and caches start empty.
        await resetRunState(pool);
        const [before] = await monitor.query<RowDataPacket[]>("SHOW GLOBAL STATUS LIKE 'Threads_connected'");
        const baselineValue = Number(before[0]?.['Value'] ?? 1);
        const servers = await startServers(databaseUrl, { ...scenario.env, ...extraEnv });
        const results: StageResult[] = [];
        if (REPEAT > 1) print(`  run ${run + 1}`);
        try {
          for (const stage of scenario.stages(fixture, pool, monitor, () => baselineValue)) {
            const result = await stage(servers);
            results.push(result);
            printStage(result);
            await sleep(2000);
          }
        } finally {
          await stopServers(servers);
        }
        runs.push(results);
      }
      report.push({ name: scenario.name, what: scenario.what, runs });
    }
    await prepare(pool);
  } finally {
    await pool.end();
    await monitor.end();
  }
  const out = option('out');
  if (out !== undefined) {
    const document = {
      label: option('label') ?? '',
      at: new Date().toISOString(),
      node: process.version,
      instances: INSTANCES,
      secondsPerStage: SECONDS,
      warmupSeconds: WARMUP,
      thinkMs: THINK_MS,
      serverEnv: options('env'),
      data: sizes,
      scenarios: report,
    };
    writeFileSync(out, `${JSON.stringify(document, null, 2)}\n`, 'utf8');
    print(`\nReport written to ${out}`);
  }
}

await main();
