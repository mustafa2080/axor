import { describe, expect, it } from 'vitest';
import { createShortCache } from './short-cache.js';

// ADR-0053: the few-second cache in front of the staff dashboard aggregates.
describe('short cache', () => {
  it('serves a key from memory until it expires, then loads again', async () => {
    let clock = 1_000;
    let loads = 0;
    const cache = createShortCache(5_000, () => clock);
    const load = async () => ({ n: (loads += 1) });
    expect(await cache.get('a', load)).toEqual({ n: 1 });
    clock += 4_999;
    expect(await cache.get('a', load)).toEqual({ n: 1 });
    clock += 1;
    expect(await cache.get('a', load)).toEqual({ n: 2 });
    expect(loads).toBe(2);
  });

  it('keeps keys apart: one permission level never gets another level entry', async () => {
    const cache = createShortCache(5_000);
    expect(await cache.get('owner:dashboard', async () => 'for owner')).toBe('for owner');
    expect(await cache.get('support:dashboard', async () => 'for support')).toBe('for support');
    expect(await cache.get('owner:dashboard', async () => 'never loaded')).toBe('for owner');
    expect(cache.size()).toBe(2);
  });

  it('shares one load between callers that arrive together', async () => {
    const cache = createShortCache(5_000);
    let loads = 0;
    let release: (value: number) => void = () => {};
    const load = () => {
      loads += 1;
      return new Promise<number>((resolve) => {
        release = resolve;
      });
    };
    const all = Promise.all([cache.get('k', load), cache.get('k', load), cache.get('k', load)]);
    release(7);
    expect(await all).toEqual([7, 7, 7]);
    expect(loads).toBe(1);
  });

  it('never stores a failure', async () => {
    const cache = createShortCache(5_000);
    await expect(cache.get('k', async () => Promise.reject(new Error('database is down')))).rejects.toThrow('database is down');
    expect(cache.size()).toBe(0);
    expect(await cache.get('k', async () => 'ok')).toBe('ok');
  });

  it('clear() forgets everything, and a read that started before it is not stored after it', async () => {
    const cache = createShortCache(5_000);
    await cache.get('a', async () => 1);
    let release: (value: string) => void = () => {};
    const slow = cache.get('b', () => new Promise<string>((resolve) => (release = resolve)));
    cache.clear();
    expect(cache.size()).toBe(0);
    release('read before the change');
    expect(await slow).toBe('read before the change');
    expect(cache.size()).toBe(0);
    expect(await cache.get('b', async () => 'read after the change')).toBe('read after the change');
    expect(await cache.get('a', async () => 2)).toBe(2);
  });

  it('a time to live of 0 turns it off', async () => {
    const cache = createShortCache(0);
    let loads = 0;
    const load = async () => (loads += 1);
    await cache.get('k', load);
    await cache.get('k', load);
    expect(loads).toBe(2);
    expect(cache.size()).toBe(0);
  });

  it('holds a bounded number of entries however many keys are asked for', async () => {
    const cache = createShortCache(5_000);
    for (let i = 0; i < 500; i += 1) await cache.get(`calendar:${i}`, async () => i);
    expect(cache.size()).toBe(64);
    // The newest are kept.
    expect(await cache.get('calendar:499', async () => -1)).toBe(499);
  });
});
