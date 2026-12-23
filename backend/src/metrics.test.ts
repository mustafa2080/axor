import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { createMetrics, createMetricsServer, processSamples } from './common/metrics.js';
import { createShortCache } from './common/short-cache.js';
import { loadEnv } from './config/env.js';

const env = loadEnv({
  NODE_ENV: 'test',
  DATABASE_URL: 'mysql://axor_app:pw@127.0.0.1:3306/axor_test',
  JWT_ACCESS_SECRET: 'a'.repeat(40),
});

describe('metrics (ADR-0065)', () => {
  const metrics = createMetrics();
  metrics.addSource(processSamples);
  const app = buildApp(env, { checkDatabase: async () => undefined }, { metrics });
  const server = createMetricsServer(metrics);
  beforeAll(async () => {
    await app.ready();
  });
  afterAll(async () => {
    await app.close();
    await server.close();
  });

  it('does not exist on the API itself', async () => {
    for (const url of ['/metrics', '/api/v1/metrics']) expect((await app.inject({ url })).statusCode).toBe(404);
  });

  it('counts requests by route pattern and never by address or query string', async () => {
    await app.inject({ url: '/api/v1/health?email=person@example.test' });
    await app.inject({ url: '/api/v1/no-such/019a0000-0000-7000-8000-000000000001?token=secret' });
    const res = await server.inject({ url: '/metrics' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/plain; version=0.0.4');
    expect(res.body).toContain('axor_http_request_duration_seconds_count{method="GET",route="/api/v1/health",status="2xx"} 1');
    expect(res.body).toMatch(/_count\{method="GET",route="unmatched",status="4xx"\} [1-9]/);
    expect(res.body).not.toMatch(/person@|token=|019a0000/);
    expect(res.body).toMatch(/^axor_http_inflight_requests 0$/m);
    expect(res.body).toMatch(/^axor_cache_lookups_total\{cache="public",result="hit"\} 0$/m);
    expect(res.body).toMatch(/^process_resident_memory_bytes [1-9]\d+$/m);
  });

  it('writes cumulative buckets, one HELP per name and nothing a scraper cannot parse', () => {
    const one = createMetrics();
    for (const seconds of [0.02, 0.02, 0.4, 60]) one.observe('GET', '/x', 200, seconds);
    one.addSource(() => ['a', 'b"\\'].map((kind) => ({ name: 'axor_test', help: 'Test.', type: 'gauge' as const, labels: { kind }, value: 1 })));
    const lines = one.render().trimEnd().split('\n');
    const bucket = (le: string) => Number(lines.find((line) => line.includes(`le="${le}"`))?.split(' ').at(-1));
    expect([bucket('0.01'), bucket('0.05'), bucket('0.5'), bucket('30'), bucket('+Inf')]).toEqual([0, 2, 3, 3, 4]);
    expect(lines.filter((line) => line.startsWith('# HELP axor_test'))).toHaveLength(1);
    expect(lines).toContain('axor_test{kind="b\\"\\\\"} 1');
    for (const line of lines) expect(line).toMatch(/^(# (HELP|TYPE) \S+ .+|[a-z_]+(\{.*\})? [\d.e+-]+)$/);
  });

  it('the short cache reports hits and misses, and a caller that joins a running read is a hit', async () => {
    const cache = createShortCache(5000);
    const load = async () => 1;
    await Promise.all([cache.get('k', load), cache.get('k', load)]);
    await cache.get('k', load);
    expect(cache.stats()).toEqual({ hits: 2, misses: 1 });
  });
});
