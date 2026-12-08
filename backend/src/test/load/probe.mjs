// Preloaded into the API process by the load test (`node --import probe.mjs dist/server.js`).
// Writes one JSON line every 500 ms with what only the process itself can see: event-loop delay,
// memory and CPU. Test tooling only: nothing in the application imports it.
import { appendFileSync } from 'node:fs';
import { monitorEventLoopDelay } from 'node:perf_hooks';

const file = process.env.LOAD_PROBE_FILE;
if (file !== undefined && file !== '') {
  const delay = monitorEventLoopDelay({ resolution: 10 });
  delay.enable();
  let cpu = process.cpuUsage();
  let at = process.hrtime.bigint();
  const timer = setInterval(() => {
    const now = process.hrtime.bigint();
    const used = process.cpuUsage(cpu);
    const elapsedMicros = Number(now - at) / 1000;
    const memory = process.memoryUsage();
    const line = {
      t: Date.now(),
      pid: process.pid,
      rssMb: Math.round(memory.rss / 1048576),
      heapMb: Math.round(memory.heapUsed / 1048576),
      // The histogram counts the 10 ms timer resolution too, so an idle loop reads about 10 ms.
      loopP99Ms: Math.max(0, Math.round(delay.percentile(99) / 1e6 - 10)),
      loopMaxMs: Math.max(0, Math.round(delay.max / 1e6 - 10)),
      cpuPct: Math.round(((used.user + used.system) / elapsedMicros) * 100),
    };
    delay.reset();
    cpu = process.cpuUsage();
    at = now;
    try {
      appendFileSync(file, `${JSON.stringify(line)}\n`);
    } catch {
      // The probe must never take the server down.
    }
  }, 500);
  timer.unref();
}
