import { describe, expect, it } from 'vitest';
import { createKeyedSerial } from './keyed-serial.js';

const tick = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('createKeyedSerial', () => {
  it('runs same-key tasks one at a time, in arrival order', async () => {
    const serial = createKeyedSerial();
    const events: string[] = [];
    let running = 0;
    let most = 0;
    const task = (name: string, ms: number) => async () => {
      running += 1;
      most = Math.max(most, running);
      events.push(`start ${name}`);
      await tick(ms);
      events.push(`end ${name}`);
      running -= 1;
      return name;
    };
    const results = await Promise.all([
      serial.run('k', task('a', 20)),
      serial.run('k', task('b', 1)),
      serial.run('k', task('c', 5)),
    ]);
    expect(results).toEqual(['a', 'b', 'c']);
    expect(most).toBe(1);
    expect(events).toEqual(['start a', 'end a', 'start b', 'end b', 'start c', 'end c']);
  });

  it('does not make different keys wait for each other', async () => {
    const serial = createKeyedSerial();
    let running = 0;
    let most = 0;
    const task = async () => {
      running += 1;
      most = Math.max(most, running);
      await tick(15);
      running -= 1;
    };
    await Promise.all([serial.run('a', task), serial.run('b', task), serial.run('c', task)]);
    expect(most).toBe(3);
  });

  it('a failing task rejects only its own caller and the next one still runs', async () => {
    const serial = createKeyedSerial();
    const first = serial.run('k', async () => {
      await tick(5);
      throw new Error('boom');
    });
    const second = serial.run('k', async () => 'still ran');
    await expect(first).rejects.toThrow('boom');
    await expect(second).resolves.toBe('still ran');
  });

  it('forgets a key once its queue is empty, so the map cannot grow with distinct keys', async () => {
    const serial = createKeyedSerial();
    await Promise.all(Array.from({ length: 500 }, (_, i) => serial.run(`key-${i}`, async () => i)));
    await tick(0);
    expect(serial.size).toBe(0);
    const pending = serial.run('held', () => tick(10));
    expect(serial.size).toBe(1);
    await pending;
    await tick(0);
    expect(serial.size).toBe(0);
  });
});
