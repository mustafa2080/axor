/**
 * HTTP load test for the built API (docs/performance/scalability-review.md).
 *
 *   pnpm --filter backend perf:seed          # realistic data in axor_perf (once)
 *   pnpm --filter backend build
 *   pnpm --filter backend load:test -- --label=baseline --out=../docs/performance/load-baseline.json
 *
 * It starts the BUILT server (dist/server.js) against axor_perf, as production would run it
 * (NODE_ENV=production, TRUST_PROXY=true), then drives each scenario at rising numbers of open
 * connections and records throughput, latency percentiles, errors by status, database
 * connections, memory, CPU and event-loop delay. One process, no dependency: the generator is
 * node:http with keep-alive, so the numbers are repeatable by anyone with the repository.
 *
 * Rate limits are per client address, so every virtual user sends its own X-Forwarded-For (the
 * server trusts it only because this test starts it with TRUST_PROXY=true). That is how real
 * traffic looks behind a load balancer: many addresses, a few requests each.
 *
 * Options: --label= --out= --only=a,b --stages=10,50,200,500 --seconds=8 --instances=1
 *          --env=KEY=VALUE (repeatable, passed to the server)
 * It refuses to run with NODE_ENV=production in its own environment and only ever touches axor_perf.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import mysql, { type RowDataPacket } from 'mysql2/promise';
import { createAccessTokenService } from '../../modules/auth/access-token.js';
import { hashPassword } from '../../modules/auth/password.js';

const PERF_DATABASE = 'axor_perf';
const ORIGIN = 'https://load.axor.test';
const PASSWORD = `Load-${randomBytes(9).toString('base64url')}-9x`; // secret-scan:allow: generated per run for the seeded load-test users, never stored
const TRIAL_PRODUCT = 'orbit';
const TRIAL_PLAN = 'plan-0';
const BASE_PORT = 4310;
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

function perfDatabaseUrl(): string {
  if (process.env['NODE_ENV'] === 'production') throw new Error('The load test never runs in production');
  const raw = process.env['DATABASE_URL'];
  if (raw === undefined || raw === '') throw new Error('DATABASE_URL is not set (see .env.example)');
  const url = new URL(raw);
  url.pathname = `/${PERF_DATABASE}`;
  return url.toString();
}

const STAGES = (option('stages') ?? '10,50,200,500').split(',').map(Number);
const SECONDS = Number(option('seconds') ?? '8');
const INSTANCES = Number(option('instances') ?? '1');
const REQUEST_TIMEOUT_MS = 10_000;

// ---------------------------------------------------------------- HTTP client (keep-alive)
interface Reply {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}
interface Call {
  method: 'GET' | 'POST';
  path: string;
  token?: string;
  cookie?: string;
  body?: unknown;
  headers?: Record<string, string>;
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
          'x-forwarded-for': ip,
          origin: ORIGIN,
          'accept-encoding': 'gzip, br',
          ...(call.token !== undefined && { authorization: `Bearer ${call.token}` }),
          ...(call.cookie !== undefined && { cookie: call.cookie }),
          ...(payload !== undefined && {
            'content-type': 'application/json',
            'content-length': String(Buffer.byteLength(payload)),
          }),
          ...call.headers,
        },
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('end', () =>
          resolve({
            status: response.statusCode ?? 0,
            headers: response.headers,
            body: Buffer.concat(chunks).toString('latin1'),
          }),
        );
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
    if (pair.includes('axor_rt=') && !pair.endsWith('=')) return pair;
  }
  return undefined;
}

// ---------------------------------------------------------------- server processes
interface Server {
  port: number;
  child: ChildProcess;
}
const scratch = mkdtempSync(path.join(tmpdir(), 'axor-load-'));
const probeFile = path.join(scratch, 'probe.jsonl');
const jwtSecret = randomBytes(48).toString('base64url');
const tokens = createAccessTokenService({
  secret: jwtSecret,
  ttlSeconds: 3600,
  issuer: 'axor-api',
  audience: 'axor-web',
});

async function startServers(databaseUrl: string): Promise<Server[]> {
  const extra = Object.fromEntries(
    options('env').map((pair) => {
      const at = pair.indexOf('=');
      return [pair.slice(0, at), pair.slice(at + 1)];
    }),
  );
  const servers: Server[] = [];
  for (let i = 0; i < INSTANCES; i += 1) {
    const port = BASE_PORT + i;
    const child = spawn(process.execPath, ['--import', pathToFileURL(path.join(here, 'probe.mjs')).href, 'dist/server.js'], {
      cwd: backendRoot,
      stdio: ['ignore', 'ignore', 'inherit'],
      env: {
        PATH: process.env['PATH'] ?? '',
        NODE_ENV: 'production',
        LOG_LEVEL: 'info',
        API_HOST: '127.0.0.1',
        API_PORT: String(port),
        DATABASE_URL: databaseUrl,
        JWT_ACCESS_SECRET: jwtSecret,
        ACCESS_TOKEN_TTL_SECONDS: '3600',
        WEB_ORIGIN: ORIGIN,
        TRUST_PROXY: 'true',
        LOAD_PROBE_FILE: probeFile,
        ...extra,
      },
    });
    servers.push({ port, child });
  }
  const agent = new http.Agent();
  for (const server of servers) {
    const deadline = Date.now() + 20_000;
    for (;;) {
      try {
        const reply = await send(agent, server.port, '127.0.0.1', { method: 'GET', path: '/health/ready' });
        if (reply.status === 200) break;
      } catch {
        // not listening yet
      }
      if (Date.now() > deadline) throw new Error(`The API did not become ready on port ${server.port}`);
      await new Promise((resolve) => setTimeout(resolve, 200));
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

// ---------------------------------------------------------------- data the scenarios use
interface Fixture {
  owners: Array<{ id: string; email: string }>;
  bigOwnerId: string;
  staffId: string;
  searchWords: string[];
}

async function prepare(pool: mysql.Pool): Promise<Fixture> {
  const [owners] = await pool.query<RowDataPacket[]>(
    "SELECT u.id, u.email FROM users u JOIN tenants t ON t.id = u.tenant_id " +
      "WHERE u.tenant_role = 'owner' AND u.status = 'active' AND t.status = 'active' AND u.email LIKE 'owner-%@perf.test' " +
      'ORDER BY u.id LIMIT 12000',
  );
  if (owners.length < 2000) throw new Error('Seed data is missing. Run `pnpm --filter backend perf:seed` first.');
  // What earlier runs wrote: trials of the product kept free for this test, and companies it registered.
  await pool.query(
    'DELETE e FROM subscription_events e JOIN subscriptions s ON s.id = e.subscription_id JOIN products p ON p.id = s.product_id WHERE p.code = ?',
    [TRIAL_PRODUCT],
  );
  await pool.query('DELETE s FROM subscriptions s JOIN products p ON p.id = s.product_id WHERE p.code = ?', [TRIAL_PRODUCT]);
  await pool.query('DELETE c FROM trial_claims c JOIN products p ON p.id = c.product_id WHERE p.code = ?', [TRIAL_PRODUCT]);
  const [registered] = await pool.query<RowDataPacket[]>("SELECT tenant_id FROM users WHERE email LIKE 'load-%@load.test'");
  if (registered.length > 0) {
    const ids = registered.map((row) => row['tenant_id'] as string);
    await pool.query('SET FOREIGN_KEY_CHECKS = 0');
    for (const table of ['audit_logs', 'subscription_events', 'subscriptions', 'trial_claims', 'users']) {
      await pool.query(`DELETE FROM \`${table}\` WHERE tenant_id IN (?)`, [ids]);
    }
    await pool.query('DELETE FROM tenants WHERE id IN (?)', [ids]);
    await pool.query('SET FOREIGN_KEY_CHECKS = 1');
  }
  await pool.query("DELETE FROM refresh_sessions WHERE user_agent = 'axor-load-test'");
  // One real Argon2id hash, shared by the accounts the test signs in with (their seed rows have none).
  const passwordHash = await hashPassword(PASSWORD);
  const loginIds = owners.slice(0, 2000).map((row) => row['id'] as string);
  await pool.query('UPDATE users SET password_hash = ? WHERE id IN (?)', [passwordHash, loginIds]);
  const [big] = await pool.query<RowDataPacket[]>("SELECT id FROM users WHERE email = 'owner-0@perf.test'");
  const [staff] = await pool.query<RowDataPacket[]>("SELECT id FROM users WHERE email = 'staff-0@perf.test'");
  if (big[0] === undefined || staff[0] === undefined) throw new Error('Seed data is missing (owner-0 / staff-0).');
  return {
    owners: owners.map((row) => ({ id: row['id'] as string, email: row['email'] as string })),
    bigOwnerId: big[0]['id'] as string,
    staffId: staff[0]['id'] as string,
    searchWords: ['Nile', 'Delta', 'النور', 'Cairo Trading', 'الأمل', 'Zephyrine', 'Giza', 'Logistics'],
  };
}

// ---------------------------------------------------------------- scenarios
interface Vu {
  index: number;
  ip: string;
  port: number;
  agent: http.Agent;
  token?: string;
  cookie?: string;
  count: number;
}
interface Scenario {
  name: string;
  what: string;
  /** Statuses that are a correct answer for this scenario. Anything else is counted as an error. */
  ok: number[];
  setup?: (vu: Vu) => Promise<void>;
  next: (vu: Vu) => Promise<Call> | Call;
  after?: (vu: Vu, reply: Reply) => void;
}

let unique = 0;
const ipOf = (n: number): string => `10.${(n >> 16) & 255}.${(n >> 8) & 255}.${n & 255}`;

function scenarios(fixture: Fixture): Scenario[] {
  const tokenCache = new Map<string, string>();
  const tokenFor = async (userId: string): Promise<string> => {
    let token = tokenCache.get(userId);
    if (token === undefined) {
      token = (await tokens.sign(userId)).token;
      tokenCache.set(userId, token);
    }
    return token;
  };
  const owner = (n: number) => fixture.owners[n % fixture.owners.length]!;
  let trialCursor = 0;
  let loginCursor = 0;
  return [
    {
      name: 'public-catalog',
      what: 'GET catalog products, one product plans, site home (no sign-in)',
      ok: [200, 304],
      next: (vu) => {
        const paths = ['/catalog/products', '/catalog/products/stark/plans', '/site/home'];
        return { method: 'GET', path: paths[vu.count % 3]! };
      },
    },
    {
      name: 'company-dashboard',
      what: 'GET auth/me, subscriptions, members/usage as a company owner',
      ok: [200],
      setup: async (vu) => {
        vu.token = await tokenFor(owner(vu.index * 7 + 11).id);
      },
      next: (vu) => {
        const paths = ['/auth/me', '/subscriptions', '/members/usage'];
        return { method: 'GET', path: paths[vu.count % 3]!, token: vu.token! };
      },
    },
    {
      name: 'members-list',
      what: 'GET members (50 a page): 1 in 5 from the 2,000-person company at a random page, the rest small companies',
      ok: [200],
      setup: async (vu) => {
        vu.token = await tokenFor(vu.index % 5 === 0 ? fixture.bigOwnerId : owner(vu.index * 13 + 5).id);
      },
      next: (vu) => {
        const offset = vu.index % 5 === 0 ? ((vu.count * 37) % 39) * 50 : 0;
        return { method: 'GET', path: `/members?limit=50&offset=${offset}`, token: vu.token! };
      },
    },
    {
      name: 'admin-lists',
      what: 'Platform staff: companies page, company search, audit log page, subscriptions page, overview',
      ok: [200],
      setup: async (vu) => {
        vu.token = await tokenFor(fixture.staffId);
      },
      next: (vu) => {
        const n = vu.count + vu.index;
        const word = encodeURIComponent(fixture.searchWords[n % fixture.searchWords.length]!);
        const paths = [
          `/admin/tenants?limit=50&offset=${(n * 50) % 19000}`,
          `/admin/tenants?limit=50&q=${word}`,
          `/admin/audit-logs?limit=50&offset=${(n * 50) % 20000}`,
          `/admin/subscriptions?limit=50&offset=${(n * 50) % 20000}`,
          '/admin/overview',
        ];
        return { method: 'GET', path: paths[vu.count % 5]!, token: vu.token! };
      },
    },
    {
      name: 'login',
      what: 'POST auth/login with a correct password (Argon2id verify, new session row, audit row)',
      ok: [200],
      next: () => {
        loginCursor += 1;
        unique += 1;
        return {
          method: 'POST',
          path: '/auth/login',
          body: { email: owner(loginCursor % 2000).email, password: PASSWORD },
          headers: { 'x-forwarded-for': ipOf(1_000_000 + unique), 'user-agent': 'axor-load-test' },
        };
      },
    },
    {
      name: 'refresh',
      what: 'POST auth/refresh: each connection rotates its own session (signed in before the clock starts)',
      ok: [200],
      setup: async (vu) => {
        unique += 1;
        const reply = await send(vu.agent, vu.port, ipOf(2_000_000 + unique), {
          method: 'POST',
          path: '/auth/login',
          body: { email: owner(vu.index % 2000).email, password: PASSWORD },
          headers: { 'user-agent': 'axor-load-test' },
        });
        const cookie = refreshCookie(reply);
        if (reply.status !== 200 || cookie === undefined) throw new Error(`refresh setup: login answered ${reply.status}`);
        vu.cookie = cookie;
      },
      next: (vu) => {
        unique += 1;
        return {
          method: 'POST',
          path: '/auth/refresh',
          cookie: vu.cookie!,
          headers: { 'x-forwarded-for': ipOf(3_000_000 + unique), 'user-agent': 'axor-load-test' },
        };
      },
      after: (vu, reply) => {
        const cookie = refreshCookie(reply);
        if (cookie !== undefined) vu.cookie = cookie;
      },
    },
    {
      name: 'start-trial',
      what: 'POST subscriptions/trial: a different company owner every request (transaction with a trial claim)',
      ok: [201],
      next: async () => {
        trialCursor += 1;
        unique += 1;
        return {
          method: 'POST',
          path: '/subscriptions/trial',
          token: await tokenFor(owner(trialCursor).id),
          body: { productCode: TRIAL_PRODUCT, planCode: TRIAL_PLAN },
          headers: { 'x-forwarded-for': ipOf(4_000_000 + unique) },
        };
      },
    },
    {
      name: 'register',
      what: 'POST auth/register: new company and owner every request (Argon2id hash, 3 inserts, audit)',
      ok: [201],
      next: () => {
        unique += 1;
        return {
          method: 'POST',
          path: '/auth/register',
          body: {
            companyName: `Load Test Company ${unique}`,
            email: `load-${unique}-${randomBytes(3).toString('hex')}@load.test`,
            password: PASSWORD,
          },
          headers: { 'x-forwarded-for': ipOf(5_000_000 + unique), 'user-agent': 'axor-load-test' },
        };
      },
    },
  ];
}

// ---------------------------------------------------------------- measuring one stage
interface StageResult {
  connections: number;
  seconds: number;
  requests: number;
  rps: number;
  okRps: number;
  p50: number;
  p95: number;
  p99: number;
  max: number;
  errorPct: number;
  statuses: Record<string, number>;
  dbConnectionsMax: number;
  dbRunningMax: number;
  rssMaxMb: number;
  loopP99MaxMs: number;
  cpuAvgPct: number;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)]!;
}

function probeLines(from: number, to: number): Array<{ t: number; pid: number; rssMb: number; loopP99Ms: number; cpuPct: number }> {
  if (!existsSync(probeFile)) return [];
  return readFileSync(probeFile, 'utf8')
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line) as { t: number; pid: number; rssMb: number; loopP99Ms: number; cpuPct: number })
    .filter((line) => line.t >= from && line.t <= to);
}

async function runStage(
  scenario: Scenario,
  servers: Server[],
  connections: number,
  monitor: mysql.Pool,
  baselineDbConnections: number,
): Promise<StageResult> {
  const agent = new http.Agent({ keepAlive: true, maxSockets: connections, maxFreeSockets: connections });
  const vus: Vu[] = Array.from({ length: connections }, (_, index) => ({
    index,
    ip: ipOf(100_000 + index),
    port: servers[index % servers.length]!.port,
    agent,
    count: 0,
  }));
  if (scenario.setup !== undefined) {
    // Setup is not measured; 8 at a time so it is not a load test of its own.
    for (let i = 0; i < vus.length; i += 8) await Promise.all(vus.slice(i, i + 8).map((vu) => scenario.setup!(vu)));
  }
  const latencies: number[] = [];
  const statuses: Record<string, number> = {};
  let okCount = 0;
  let dbMax = 0;
  let dbRunningMax = 0;
  const sampler = setInterval(() => {
    void monitor
      .query<RowDataPacket[]>("SHOW GLOBAL STATUS WHERE Variable_name IN ('Threads_connected', 'Threads_running')")
      .then(([rows]) => {
        for (const row of rows) {
          const value = Number(row['Value']);
          if (row['Variable_name'] === 'Threads_connected') dbMax = Math.max(dbMax, value - baselineDbConnections);
          else dbRunningMax = Math.max(dbRunningMax, value - 1);
        }
      })
      .catch(() => undefined);
  }, 500);
  const started = Date.now();
  const end = started + SECONDS * 1000;
  await Promise.all(
    vus.map(async (vu) => {
      while (Date.now() < end) {
        const call = await scenario.next(vu);
        vu.count += 1;
        // A new client address every 20 requests: the per-address limits (30 to 120 a minute) are
        // not what this test measures, and real traffic is many addresses with a few requests each.
        if (vu.count % 20 === 0) vu.ip = ipOf(100_000 + vu.index + connections * (vu.count / 20));
        const t0 = performance.now();
        let key: string;
        try {
          const reply = await send(agent, vu.port, vu.ip, call);
          key = String(reply.status);
          if (scenario.ok.includes(reply.status)) okCount += 1;
          scenario.after?.(vu, reply);
        } catch (error) {
          key = error instanceof Error && error.message === 'client timeout' ? 'timeout' : 'socket';
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
        latencies.push(performance.now() - t0);
        statuses[key] = (statuses[key] ?? 0) + 1;
      }
    }),
  );
  const elapsed = (Date.now() - started) / 1000;
  clearInterval(sampler);
  agent.destroy();
  latencies.sort((a, b) => a - b);
  const probe = probeLines(started, Date.now());
  const byPid = new Map<number, number>();
  for (const line of probe) byPid.set(line.pid, Math.max(byPid.get(line.pid) ?? 0, line.rssMb));
  const round = (value: number): number => Math.round(value * 10) / 10;
  return {
    connections,
    seconds: round(elapsed),
    requests: latencies.length,
    rps: round(latencies.length / elapsed),
    okRps: round(okCount / elapsed),
    p50: round(percentile(latencies, 50)),
    p95: round(percentile(latencies, 95)),
    p99: round(percentile(latencies, 99)),
    max: round(latencies.at(-1) ?? 0),
    errorPct: latencies.length === 0 ? 0 : round(((latencies.length - okCount) / latencies.length) * 100),
    statuses,
    dbConnectionsMax: dbMax,
    dbRunningMax,
    rssMaxMb: [...byPid.values()].reduce((sum, value) => sum + value, 0),
    loopP99MaxMs: probe.reduce((max, line) => Math.max(max, line.loopP99Ms), 0),
    cpuAvgPct: probe.length === 0 ? 0 : Math.round((probe.reduce((sum, line) => sum + line.cpuPct, 0) / probe.length) * servers.length),
  };
}

async function main(): Promise<void> {
  const databaseUrl = perfDatabaseUrl();
  if (!existsSync(path.join(backendRoot, 'dist/server.js'))) throw new Error('Build the backend first: pnpm --filter backend build');
  const monitor = mysql.createPool({ uri: databaseUrl, connectionLimit: 1, timezone: 'Z' });
  const only = option('only')?.split(',');
  const report: Array<{ name: string; what: string; stages: StageResult[] }> = [];
  try {
    const fixture = await prepare(monitor);
    for (const scenario of scenarios(fixture)) {
      if (only !== undefined && !only.includes(scenario.name)) continue;
      // A fresh process per scenario: throttles and caches in memory start empty every time.
      const [before] = await monitor.query<RowDataPacket[]>("SHOW GLOBAL STATUS LIKE 'Threads_connected'");
      const baseline = Number(before[0]?.['Value'] ?? 1);
      const servers = await startServers(databaseUrl);
      const stages: StageResult[] = [];
      print(`\n${scenario.name}: ${scenario.what}`);
      print('  conns     req/s   ok/s    p50    p95    p99    max  err%  db  loopP99  rssMB  cpu%  statuses');
      try {
        for (const connections of STAGES) {
          const result = await runStage(scenario, servers, connections, monitor, baseline);
          stages.push(result);
          const cells = [
            String(result.connections).padStart(7),
            String(result.rps).padStart(9),
            String(result.okRps).padStart(6),
            String(result.p50).padStart(6),
            String(result.p95).padStart(6),
            String(result.p99).padStart(6),
            String(result.max).padStart(6),
            String(result.errorPct).padStart(5),
            String(result.dbConnectionsMax).padStart(3),
            String(result.loopP99MaxMs).padStart(8),
            String(result.rssMaxMb).padStart(6),
            String(result.cpuAvgPct).padStart(5),
          ];
          print(`${cells.join(' ')}  ${JSON.stringify(result.statuses)}`);
          await new Promise((resolve) => setTimeout(resolve, 1500));
        }
      } finally {
        await stopServers(servers);
      }
      report.push({ name: scenario.name, what: scenario.what, stages });
    }
    await prepare(monitor);
  } finally {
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
      serverEnv: options('env'),
      scenarios: report,
    };
    writeFileSync(out, `${JSON.stringify(document, null, 2)}\n`, 'utf8');
    print(`\nReport written to ${out}`);
  }
}

await main();
