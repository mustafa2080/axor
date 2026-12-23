import Fastify, { type FastifyInstance } from 'fastify';

/**
 * Numbers for monitoring, in the Prometheus text format most tools can read (ADR-0065). Off unless
 * METRICS_PORT is set. Labels are the method, the route PATTERN (`/tenants/:id`), a status class
 * and fixed names, so no id, email or query string can ever become a label, and the number of
 * series is bounded by the number of routes.
 */
export interface Sample {
  name: string;
  help: string;
  type: 'counter' | 'gauge';
  labels?: Readonly<Record<string, string>>;
  value: number;
}

export interface Metrics {
  /** One finished request. */
  observe(method: string, route: string, status: number, seconds: number): void;
  /** Values read at the moment of each scrape (pool, caches, process). */
  addSource(read: () => Sample[]): void;
  render(): string;
}

/** Upper bounds in seconds. 0.5 and 2 are the targets in docs/runbooks/slo-and-alerts.md. */
const BUCKETS = [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 30] as const;
const DURATION = 'axor_http_request_duration_seconds';

const escapeLabel = (value: string) => value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
const labelText = (labels: Readonly<Record<string, string>> = {}) =>
  Object.entries(labels)
    .map(([key, value]) => `${key}="${escapeLabel(value)}"`)
    .join(',');

export function createMetrics(): Metrics {
  const requests = new Map<string, { counts: number[]; count: number; sum: number }>();
  const sources: Array<() => Sample[]> = [];

  return {
    observe(method, route, status, seconds) {
      const key = labelText({ method, route, status: `${Math.floor(status / 100)}xx` });
      let series = requests.get(key);
      if (series === undefined) {
        series = { counts: BUCKETS.map(() => 0), count: 0, sum: 0 };
        requests.set(key, series);
      }
      series.count += 1;
      series.sum += seconds;
      const bucket = BUCKETS.findIndex((bound) => seconds <= bound);
      if (bucket !== -1) series.counts[bucket]! += 1;
    },
    addSource(read) {
      sources.push(read);
    },
    render() {
      const lines = [`# HELP ${DURATION} Time to answer a request, by route pattern.`, `# TYPE ${DURATION} histogram`];
      for (const [labels, series] of requests) {
        let below = 0;
        BUCKETS.forEach((bound, index) => {
          below += series.counts[index]!;
          lines.push(`${DURATION}_bucket{${labels},le="${bound}"} ${below}`);
        });
        lines.push(`${DURATION}_bucket{${labels},le="+Inf"} ${series.count}`);
        lines.push(`${DURATION}_sum{${labels}} ${series.sum}`, `${DURATION}_count{${labels}} ${series.count}`);
      }
      const described = new Set<string>();
      for (const sample of sources.flatMap((read) => read())) {
        if (!described.has(sample.name)) {
          described.add(sample.name);
          lines.push(`# HELP ${sample.name} ${sample.help}`, `# TYPE ${sample.name} ${sample.type}`);
        }
        const labels = labelText(sample.labels);
        lines.push(`${sample.name}${labels === '' ? '' : `{${labels}}`} ${sample.value}`);
      }
      return `${lines.join('\n')}\n`;
    },
  };
}

export function processSamples(): Sample[] {
  const { rss, heapUsed } = process.memoryUsage();
  const cpu = process.cpuUsage();
  return [
    { name: 'process_resident_memory_bytes', help: 'Memory the process holds.', type: 'gauge', value: rss },
    { name: 'nodejs_heap_used_bytes', help: 'JavaScript heap in use.', type: 'gauge', value: heapUsed },
    { name: 'process_cpu_seconds_total', help: 'CPU time used.', type: 'counter', value: (cpu.user + cpu.system) / 1e6 },
    { name: 'process_uptime_seconds', help: 'Seconds since start.', type: 'gauge', value: process.uptime() },
  ];
}

/**
 * GET /metrics on its own listener, never on the API's: the reverse proxy only knows the API port,
 * so a proxy mistake cannot publish it, and a scrape is not counted, rate limited or refused by
 * backpressure exactly when the numbers matter most.
 */
export function createMetricsServer(metrics: Metrics): FastifyInstance {
  const server = Fastify({ logger: false });
  server.get('/metrics', (_request, reply) =>
    reply.header('content-type', 'text/plain; version=0.0.4; charset=utf-8').send(metrics.render()),
  );
  return server;
}
