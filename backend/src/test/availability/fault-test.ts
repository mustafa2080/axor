/**
 * Fault-injection test for the built API (docs/availability/availability-review.md).
 *
 *   pnpm --filter backend perf:seed          # data in axor_perf (once)
 *   pnpm --filter backend build
 *   pnpm --filter backend fault:test -- --label=after --out=../docs/availability/fault-after.json \
 *        --db-start-cmd="systemctl start mariadb"
 *
 * It starts the BUILT server (dist/server.js) against axor_perf the way production runs it, sends a
 * light, steady stream of requests (a cached public read, a signed-in read, readiness, liveness),
 * breaks something on purpose and records what clients saw every second and how long recovery took:
 *
 *   db-paused        the database process is frozen (SIGSTOP) for --fault-seconds, then resumed
 *   db-killed        the database process is killed (SIGKILL), then started again with --db-start-cmd
 *   instance-killed  two API instances behind a tiny health-checking balancer; one is killed (SIGKILL)
 *   instance-drained two API instances; one gets SIGTERM with a drain delay (a rolling restart)
 *
 * The database scenarios signal the LOCAL `mariadbd` process, so they need a database on this
 * machine and the right to signal it. Never point this at a shared or production database: it
 * refuses to run with NODE_ENV=production and only ever uses the axor_perf database.
 *
 * Options: --label= --out= --only=a,b --fault-seconds=8 --db-start-cmd="..." --env=KEY=VALUE
 */
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql, { type RowDataPacket } from 'mysql2/promise';
import { createAccessTokenService } from '../../modules/auth/access-token.js';

const PERF_DATABASE = 'axor_perf';
const ORIGIN = 'https://fault.axor.test';
const BASE_PORT = 4410;
const here = path.dirname(fileURLToPath(import.meta.url));
const backendRoot = path.resolve(here, '../../..');
const print = (text: string): void => void process.stdout.write(`${text}\n`);
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function option(name: string): string | undefined {
  const prefix = `--${name}=`;
  return process.argv.find((arg) => arg.startsWith(prefix))?.slice(prefix.length);
}
const FAULT_SECONDS = Number(option('fault-seconds') ?? '8');
const TICK_MS = 250;
const CLIENT_TIMEOUT_MS = 40_000;

function perfDatabaseUrl(): string {
  if (process.env['NODE_ENV'] === 'production') throw new Error('The fault test never runs in production');
  const raw = process.env['DATABASE_URL'];
  if (raw === undefined || raw === '') throw new Error('DATABASE_URL is not set (see .env.example)');
  const url = new URL(raw);
  url.pathname = `/${PERF_DATABASE}`;
  return url.toString();
}

const jwtSecret = randomBytes(48).toString('base64url');
const tokens = createAccessTokenService({ secret: jwtSecret, ttlSeconds: 3600, issuer: 'axor-api', audience: 'axor-web' });

interface Reply {
  status: number; // 0 = no HTTP answer (refused, reset, client timeout)
  ms: number;
  stale: boolean;
}

function get(port: number, route: string, token?: string): Promise<Reply> {
  const started = Date.now();
  return new Promise((resolve) => {
    const request = http.request(
      {
        host: '127.0.0.1',
        port,
        method: 'GET',
        path: `/api/v1${route}`,
        timeout: CLIENT_TIMEOUT_MS,
        agent: false,
        headers: {
          origin: ORIGIN,
          'x-forwarded-for': `10.9.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`,
          ...(token !== undefined && { authorization: `Bearer ${token}` }),
        },
      },
      (response) => {
        response.resume();
        response.on('end', () =>
          resolve({
            status: response.statusCode ?? 0,
            ms: Date.now() - started,
            stale: response.headers['warning'] !== undefined,
          }),
        );
        response.on('error', () => resolve({ status: 0, ms: Date.now() - started, stale: false }));
      },
    );
    request.on('timeout', () => request.destroy(new Error('client timeout')));
    request.on('error', () => resolve({ status: 0, ms: Date.now() - started, stale: false }));
    request.end();
  });
}

interface Server {
  port: number;
  child: ChildProcess;
  alive: boolean;
}

function startServer(port: number, databaseUrl: string, extra: Record<string, string>): Server {
  const child = spawn(process.execPath, ['dist/server.js'], {
    cwd: backendRoot,
    stdio: ['ignore', 'ignore', 'ignore'],
    env: {
      PATH: process.env['PATH'] ?? '',
      NODE_ENV: 'production',
      LOG_LEVEL: 'warn',
      API_HOST: '127.0.0.1',
      API_PORT: String(port),
      DATABASE_URL: databaseUrl,
      JWT_ACCESS_SECRET: jwtSecret,
      WEB_ORIGIN: ORIGIN,
      TRUST_PROXY: 'true',
      ...extra,
    },
  });
  const server: Server = { port, child, alive: true };
  child.once('exit', () => {
    server.alive = false;
  });
  return server;
}

async function waitReady(port: number, timeoutMs = 30_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if ((await get(port, '/health/ready')).status === 200) return true;
    await sleep(200);
  }
  return false;
}

async function stopServer(server: Server): Promise<void> {
  if (!server.alive) return;
  await new Promise<void>((resolve) => {
    const force = setTimeout(() => server.child.kill('SIGKILL'), 15_000);
    server.child.once('exit', () => {
      clearTimeout(force);
      resolve();
    });
    server.child.kill('SIGTERM');
  });
}

const databasePid = (): number | undefined => {
  try {
    const out = execFileSync('pgrep', ['-x', 'mariadbd'], { encoding: 'utf8' }).trim().split('\n')[0];
    return out === undefined || out === '' ? undefined : Number(out);
  } catch {
    return undefined;
  }
};

// ---------------------------------------------------------------- recording
type ProbeName = 'public' | 'signedIn' | 'ready' | 'live';
interface Second {
  t: number;
  phase: 'before' | 'fault' | 'after';
  probes: Record<ProbeName, { statuses: Record<string, number>; maxMs: number; stale: number }>;
}

interface Run {
  name: string;
  what: string;
  faultSeconds: number;
  timeline: Second[];
  summary: Record<string, unknown>;
}

/**
 * Sends the four probes every TICK_MS for `beforeS + faultS + afterS` seconds without waiting for
 * answers (a slow answer must not hide the requests behind it), and files each answer under the
 * second it was SENT in. `route` picks the port for a request, like a load balancer would.
 */
async function drive(
  phases: { beforeS: number; faultS: number; afterS: number },
  pickPort: () => number | undefined,
  token: string,
  onFaultStart: () => Promise<void> | void,
  onFaultEnd: () => Promise<void> | void,
  ports: number[],
): Promise<Second[]> {
  const total = phases.beforeS + phases.faultS + phases.afterS;
  const blank = (): Second['probes'][ProbeName] => ({ statuses: {}, maxMs: 0, stale: 0 });
  const timeline: Second[] = Array.from({ length: total }, (_, t) => ({
    t,
    phase: t < phases.beforeS ? 'before' : t < phases.beforeS + phases.faultS ? 'fault' : 'after',
    probes: { public: blank(), signedIn: blank(), ready: blank(), live: blank() },
  }));
  const pending: Promise<void>[] = [];
  const file = (second: number, probe: ProbeName, reply: Reply): void => {
    const slot = timeline[second]!.probes[probe];
    const key = reply.status === 0 ? 'no-answer' : String(reply.status);
    slot.statuses[key] = (slot.statuses[key] ?? 0) + 1;
    slot.maxMs = Math.max(slot.maxMs, reply.ms);
    if (reply.stale) slot.stale += 1;
  };
  const started = Date.now();
  let faultStarted = false;
  let faultEnded = false;
  for (;;) {
    const elapsed = Date.now() - started;
    const second = Math.floor(elapsed / 1000);
    if (second >= total) break;
    if (!faultStarted && second >= phases.beforeS) {
      faultStarted = true;
      void onFaultStart();
    }
    if (!faultEnded && second >= phases.beforeS + phases.faultS) {
      faultEnded = true;
      void onFaultEnd();
    }
    const port = pickPort();
    if (port === undefined) {
      file(second, 'public', { status: 0, ms: 0, stale: false });
      file(second, 'signedIn', { status: 0, ms: 0, stale: false });
    } else {
      pending.push(get(port, '/catalog/products').then((reply) => file(second, 'public', reply)));
      pending.push(get(port, '/subscriptions', token).then((reply) => file(second, 'signedIn', reply)));
    }
    // Probes go to the first port always: they describe one instance's own view.
    pending.push(get(ports[0]!, '/health/ready').then((reply) => file(second, 'ready', reply)));
    pending.push(get(ports[0]!, '/health').then((reply) => file(second, 'live', reply)));
    await sleep(TICK_MS - ((Date.now() - started) % TICK_MS));
  }
  await Promise.all(pending);
  return timeline;
}

function summarize(timeline: Second[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const probe of ['public', 'signedIn', 'ready', 'live'] as const) {
    const totals: Record<string, number> = {};
    let firstBad: number | undefined;
    let lastBad: number | undefined;
    let maxMs = 0;
    let stale = 0;
    for (const second of timeline) {
      const slot = second.probes[probe];
      maxMs = Math.max(maxMs, slot.maxMs);
      stale += slot.stale;
      for (const [status, count] of Object.entries(slot.statuses)) {
        totals[status] = (totals[status] ?? 0) + count;
        if (status !== '200') {
          firstBad ??= second.t;
          lastBad = second.t;
        }
      }
    }
    const faultEnd = timeline.findIndex((second) => second.phase === 'after');
    out[probe] = {
      statuses: totals,
      servedStale: stale,
      slowestMs: maxMs,
      firstNon200AtSecond: firstBad ?? null,
      lastNon200AtSecond: lastBad ?? null,
      // Seconds from the END of the fault until the last request that did not get a 200 was sent.
      secondsToRecoverAfterFault: lastBad === undefined || faultEnd < 0 ? 0 : Math.max(0, lastBad - faultEnd + 1),
    };
  }
  return out;
}

// ---------------------------------------------------------------- main
async function main(): Promise<void> {
  const databaseUrl = perfDatabaseUrl();
  const only = option('only')?.split(',');
  const startCommand = option('db-start-cmd');
  const extra = Object.fromEntries(
    process.argv
      .filter((arg) => arg.startsWith('--env='))
      .map((arg) => arg.slice(6))
      .map((pair) => [pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1)]),
  );
  const pool = mysql.createPool({ uri: databaseUrl, connectionLimit: 1 });
  const [owners] = await pool.query<RowDataPacket[]>("SELECT id FROM users WHERE email = 'owner-0@perf.test'");
  await pool.end();
  if (owners[0] === undefined) throw new Error('Seed data is missing. Run `pnpm --filter backend perf:seed` first.');
  const token = (await tokens.sign(owners[0]['id'] as string)).token;
  const phases = { beforeS: 5, faultS: FAULT_SECONDS, afterS: 40 };
  const runs: Run[] = [];
  const wanted = (name: string): boolean => only === undefined || only.includes(name);

  if (wanted('db-paused')) {
    const server = startServer(BASE_PORT, databaseUrl, extra);
    if (!(await waitReady(BASE_PORT))) throw new Error('API did not become ready');
    const pid = databasePid();
    if (pid === undefined) throw new Error('No local mariadbd process to pause');
    print(`db-paused: freezing mariadbd (pid ${pid}) for ${FAULT_SECONDS}s`);
    const timeline = await drive(
      phases,
      () => BASE_PORT,
      token,
      () => void process.kill(pid, 'SIGSTOP'),
      () => void process.kill(pid, 'SIGCONT'),
      [BASE_PORT],
    );
    runs.push({
      name: 'db-paused',
      what: `Database frozen for ${FAULT_SECONDS}s (connections stay open, nothing answers), then resumed`,
      faultSeconds: FAULT_SECONDS,
      timeline,
      summary: { ...summarize(timeline), apiProcessSurvived: server.alive },
    });
    await stopServer(server);
  }

  if (wanted('db-killed')) {
    if (startCommand === undefined) throw new Error('db-killed needs --db-start-cmd="<command that starts the database>"');
    const server = startServer(BASE_PORT, databaseUrl, extra);
    if (!(await waitReady(BASE_PORT))) throw new Error('API did not become ready');
    const pid = databasePid();
    if (pid === undefined) throw new Error('No local mariadbd process to kill');
    print(`db-killed: killing mariadbd (pid ${pid}), starting it again after ${FAULT_SECONDS}s`);
    let restartedAt = 0;
    const timeline = await drive(
      phases,
      () => BASE_PORT,
      token,
      () => void process.kill(pid, 'SIGKILL'),
      () => {
        restartedAt = Date.now();
        spawn('sh', ['-c', startCommand], { stdio: 'ignore', detached: true }).unref();
      },
      [BASE_PORT],
    );
    runs.push({
      name: 'db-killed',
      what: `Database killed (SIGKILL), started again ${FAULT_SECONDS}s later; the API is never restarted`,
      faultSeconds: FAULT_SECONDS,
      timeline,
      summary: { ...summarize(timeline), apiProcessSurvived: server.alive, restartCommandIssued: restartedAt > 0 },
    });
    await stopServer(server);
    if (!(await (async () => {
      for (let i = 0; i < 60; i += 1) {
        if (databasePid() !== undefined) return true;
        await sleep(500);
      }
      return false;
    })())) throw new Error('The database did not come back; start it by hand before continuing');
    await sleep(3000);
  }

  for (const mode of ['instance-killed', 'instance-drained'] as const) {
    if (!wanted(mode)) continue;
    const servers = [0, 1].map((i) =>
      startServer(BASE_PORT + i, databaseUrl, { SHARED_STATE: 'database', SHUTDOWN_DRAIN_DELAY_MS: '3000', ...extra }),
    );
    for (const server of servers) if (!(await waitReady(server.port))) throw new Error('API did not become ready');
    // A tiny balancer: round robin over the instances whose last readiness probe (once a second) was 200.
    const healthy = new Set(servers.map((server) => server.port));
    const checker = setInterval(() => {
      for (const server of servers) {
        void get(server.port, '/health/ready').then((reply) => {
          if (reply.status === 200) healthy.add(server.port);
          else healthy.delete(server.port);
        });
      }
    }, 1000);
    let turn = 0;
    const pickPort = (): number | undefined => {
      const list = [...healthy];
      if (list.length === 0) return undefined;
      turn += 1;
      return list[turn % list.length];
    };
    const victim = servers[1]!;
    print(`${mode}: ${mode === 'instance-killed' ? 'SIGKILL' : 'SIGTERM (3s drain)'} to instance on port ${victim.port}`);
    const timeline = await drive(
      { beforeS: 5, faultS: FAULT_SECONDS, afterS: 10 },
      pickPort,
      token,
      () => void victim.child.kill(mode === 'instance-killed' ? 'SIGKILL' : 'SIGTERM'),
      () => undefined,
      [servers[0]!.port],
    );
    clearInterval(checker);
    runs.push({
      name: mode,
      what:
        mode === 'instance-killed'
          ? 'Two instances behind a balancer that probes readiness once a second; one instance is killed without warning'
          : 'Two instances behind a balancer that probes readiness once a second; one instance is asked to stop (rolling restart) with a 3s drain',
      faultSeconds: FAULT_SECONDS,
      timeline,
      summary: { ...summarize(timeline), survivorAlive: servers[0]!.alive, victimExited: !victim.alive },
    });
    for (const server of servers) await stopServer(server);
  }

  for (const run of runs) {
    print(`\n${run.name}: ${run.what}`);
    for (const probe of ['public', 'signedIn', 'ready', 'live'] as const) {
      print(`  ${probe.padEnd(9)} ${JSON.stringify(run.summary[probe])}`);
    }
  }
  const out = option('out');
  if (out !== undefined) {
    writeFileSync(
      path.resolve(process.cwd(), out),
      `${JSON.stringify({ label: option('label') ?? 'run', at: new Date().toISOString(), tickMs: TICK_MS, runs }, null, 2)}\n`,
    );
    print(`\nwritten: ${out}`);
  }
}

await main();
