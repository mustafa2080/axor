import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { Writable } from 'node:stream';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { loadEnv } from '../config/env.js';
import { CSV_BOM, CSV_CHUNK_CHARS, csvLine, csvStream, type CsvValue } from './csv.js';

// How an export leaves the server (R6-S12). No database: the rows come from a generator here, the
// application and the sockets are real. Three things are pinned:
//   1. a client that reads slowly still gets the whole file (the hang that was observed live);
//   2. a failure in the middle ends the response at once instead of leaving it open;
//   3. a client that goes away stops the reading of further batches.

const env = loadEnv({
  NODE_ENV: 'test',
  DATABASE_URL: 'mysql://user:pass@127.0.0.1:3306/axor_test',
  JWT_ACCESS_SECRET: 'unit-test-secret-that-is-long-enough-123456',
});

const HEADER = ['المعرّف', 'اسم الشركة', 'العنوان'] as const;
// About 650 bytes a row, nearly all of it two-byte characters: the case that used to hang.
const rowOf = (n: number): readonly CsvValue[] => [n, `شركة رقم ${n}`, 'شارع النيل '.repeat(28)];
const BATCH = 1000;

interface Source {
  rows: AsyncIterable<readonly CsvValue[]>;
  /** Batches "read from the database" so far. */
  batches: () => number;
  /** True once the generator was closed, by finishing or by being told to stop. */
  closed: () => boolean;
}

/** Rows in batches of 1000 with a pause before each, the shape of the real keyset reader. */
function source(total: number, options: { failAt?: number; batchDelayMs?: number } = {}): Source {
  let batches = 0;
  let closed = false;
  async function* rows(): AsyncGenerator<readonly CsvValue[]> {
    try {
      for (let sent = 0; sent < total; sent += BATCH) {
        await sleep(options.batchDelayMs ?? 0);
        batches += 1;
        for (let n = sent; n < Math.min(sent + BATCH, total); n += 1) {
          if (n === options.failAt) throw new Error('statement killed in the middle of the export');
          yield rowOf(n);
        }
      }
    } finally {
      closed = true;
    }
  }
  return { rows: rows(), batches: () => batches, closed: () => closed };
}

const logLines: string[] = [];
let app: ReturnType<typeof buildApp> | undefined;

async function serve(from: Source): Promise<string> {
  logLines.length = 0;
  const logStream = new Writable({
    write(chunk, _encoding, callback) {
      logLines.push(String(chunk));
      callback();
    },
  });
  app = buildApp(env, { checkDatabase: async () => {} }, { logStream });
  app.get('/export.csv', (_request, reply) =>
    reply.header('content-type', 'text/csv; charset=utf-8').send(csvStream(HEADER, from.rows)),
  );
  await app.listen({ port: 0, host: '127.0.0.1' });
  return `http://127.0.0.1:${(app.server.address() as AddressInfo).port}/export.csv`;
}

afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function until(condition: () => boolean, withinMs: number): Promise<boolean> {
  const deadline = Date.now() + withinMs;
  while (!condition() && Date.now() < deadline) await sleep(10);
  return condition();
}

describe('csvStream', () => {
  it('yields the byte-order mark, the header and every row, as Buffers of a bounded size', async () => {
    const pieces: unknown[] = [];
    for await (const piece of csvStream(HEADER, source(2500).rows)) pieces.push(piece);
    expect(pieces.length).toBeGreaterThan(10);
    expect(pieces.every((piece) => Buffer.isBuffer(piece))).toBe(true);
    const longestLine = csvLine(rowOf(2499)).length;
    for (const piece of pieces as Buffer[]) {
      expect(piece.toString('utf8').length).toBeLessThan(CSV_CHUNK_CHARS + longestLine);
    }
    const text = Buffer.concat(pieces as Buffer[]).toString('utf8');
    expect(text.startsWith(CSV_BOM + csvLine(HEADER))).toBe(true);
    const lines = text.split('\r\n');
    expect(lines).toHaveLength(2502); // header + 2500 rows + the final line end
    expect(lines[1]).toBe(csvLine(rowOf(0)).trimEnd());
    expect(lines[2500]).toBe(csvLine(rowOf(2499)).trimEnd());
  });

  it('sends a file with no rows as the header line alone', async () => {
    const pieces: Buffer[] = [];
    for await (const piece of csvStream(HEADER, source(0).rows)) pieces.push(piece as Buffer);
    expect(Buffer.concat(pieces).toString('utf8')).toBe(CSV_BOM + csvLine(HEADER));
  });

  it('reads the rows only as fast as they are taken', async () => {
    const from = source(20_000);
    const stream = csvStream(HEADER, from.rows);
    const iterator = stream[Symbol.asyncIterator]();
    await iterator.next();
    await sleep(100);
    // Nobody asked for more: the reader is at most a batch or two ahead, not at the end.
    expect(from.batches()).toBeLessThanOrEqual(3);
    stream.destroy();
    expect(await until(from.closed, 1000)).toBe(true);
  });
});

describe('an export over a real connection (R6-S12)', () => {
  it('reaches a client that stops reading for a while, complete and in order', async () => {
    const TOTAL = 20_000; // about 13 MB: far more than the sockets hold while the client is not reading
    const from = source(TOTAL);
    const url = await serve(from);
    const body = await new Promise<Buffer>((resolve, reject) => {
      const giveUp = setTimeout(() => reject(new Error('the export stalled: body not finished after 30 s')), 30_000);
      http
        .get(url, (res) => {
          const parts: Buffer[] = [];
          res.on('error', reject);
          res.on('end', () => {
            clearTimeout(giveUp);
            resolve(Buffer.concat(parts));
          });
          // Not reading yet: the server fills every buffer on the way and has to wait.
          setTimeout(() => res.on('data', (part: Buffer) => parts.push(part)), 1000);
        })
        .on('error', reject);
    });
    const lines = body.toString('utf8').split('\r\n');
    expect(lines).toHaveLength(TOTAL + 2);
    expect(lines[0]).toBe((CSV_BOM + csvLine(HEADER)).trimEnd());
    expect(lines[TOTAL]).toBe(csvLine(rowOf(TOTAL - 1)).trimEnd());
    expect(from.closed()).toBe(true);
    expect(logLines.some((line) => line.includes('"level":50'))).toBe(false);
  });

  it('ends the response at once when reading fails in the middle, and logs it', async () => {
    const from = source(20_000, { failAt: 3500 });
    const url = await serve(from);
    const started = Date.now();
    const outcome = await new Promise<{ ended: 'complete' | 'cut'; bytes: number; status: number }>((resolve) => {
      http.get(url, (res) => {
        let bytes = 0;
        res.on('data', (part: Buffer) => (bytes += part.length));
        // A response cut in the middle is an error for the client, never a normal end.
        res.on('end', () => resolve({ ended: res.complete ? 'complete' : 'cut', bytes, status: res.statusCode ?? 0 }));
        res.on('error', () => resolve({ ended: 'cut', bytes, status: res.statusCode ?? 0 }));
      });
    });
    expect(Date.now() - started).toBeLessThan(5000);
    // The headers had left before the failure, so the status cannot change any more...
    expect(outcome.status).toBe(200);
    // ...but the client can tell the file is not whole: the connection is cut, not finished.
    expect(outcome.ended).toBe('cut');
    expect(outcome.bytes).toBeLessThan(3500 * 700);
    expect(from.closed()).toBe(true);
    expect(from.batches()).toBe(4);
    const logged = logLines.filter((line) => line.includes('statement killed in the middle of the export'));
    expect(logged).toHaveLength(1);
    // Fastify's own line for a stream that failed after the headers; the export routes add an
    // error-level line of their own (export-stream.integration.test.ts).
    expect(JSON.parse(logged[0] ?? '{}')).toMatchObject({
      level: 40,
      msg: 'response terminated with an error with headers already sent',
    });
    // The process is unharmed: the next request is answered.
    const health = await app?.inject({ method: 'GET', url: '/api/v1/health' });
    expect(health?.statusCode).toBe(200);
  });

  it('stops reading further batches when the client goes away', async () => {
    const from = source(50_000, { batchDelayMs: 20 });
    const url = await serve(from);
    const atAbort = await new Promise<number>((resolve, reject) => {
      const req = http.get(url, (res) => {
        res.once('data', () => {
          req.destroy();
          resolve(from.batches());
        });
        res.on('error', () => undefined);
      });
      req.on('error', (error: NodeJS.ErrnoException) => {
        if (error.code !== 'ECONNRESET') reject(error);
      });
    });
    expect(await until(from.closed, 2000)).toBe(true);
    const whenClosed = from.batches();
    // At most the batch that was being read when the client left, plus what was already buffered.
    expect(whenClosed - atAbort).toBeLessThanOrEqual(2);
    expect(whenClosed).toBeLessThan(15);
    await sleep(200);
    expect(from.batches()).toBe(whenClosed);
  });
});
