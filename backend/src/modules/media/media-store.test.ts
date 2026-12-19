import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { InvalidImageError, MEDIA_FILE, createMediaStore } from './media-store.js';

// The image store on a real folder and real sharp (ADR-0060): what is accepted, what is written,
// and that nothing outside the folder can be named.
let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'axor-media-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const picture = (format: 'jpeg' | 'png' | 'webp' | 'gif', width = 2000, height = 1000) =>
  sharp({ create: { width, height, channels: 3, background: { r: 30, g: 90, b: 160 } } })
    .toFormat(format)
    .toBuffer();

describe('the media store', () => {
  it('re-encodes a JPEG, PNG or WebP into three WebP widths with the display size in the name', async () => {
    const store = createMediaStore(dir);
    for (const format of ['jpeg', 'png', 'webp'] as const) {
      const item = await store.save(await picture(format));
      expect(item.id).toMatch(/^[0-9a-f]{32}-960x480$/);
      expect(item).toMatchObject({ width: 960, height: 480, url: `/api/v1/media/${item.id}-960.webp` });
      for (const width of [480, 960, 1440]) {
        const meta = await sharp((await store.read(`${item.id}-${width}.webp`))!).metadata();
        expect(meta.format).toBe('webp');
        expect(meta.width).toBe(width);
        expect(meta.exif).toBeUndefined();
      }
    }
  });

  it('never enlarges a small image', async () => {
    const item = await createMediaStore(dir).save(await picture('png', 300, 200));
    expect(item).toMatchObject({ width: 300, height: 200 });
  });

  it('applies the EXIF orientation and drops the metadata', async () => {
    const rotated = await sharp(await picture('jpeg', 400, 200)).withMetadata({ orientation: 6 }).jpeg().toBuffer();
    const store = createMediaStore(dir);
    const item = await store.save(rotated);
    expect(item).toMatchObject({ width: 200, height: 400 });
    expect((await sharp((await store.read(`${item.id}-960.webp`))!).metadata()).orientation).toBeUndefined();
  });

  it('refuses anything that is not a JPEG, PNG or WebP image, and writes nothing', async () => {
    const store = createMediaStore(dir);
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>alert(1)</script></svg>');
    for (const input of [Buffer.from('not an image'), svg, await picture('gif', 20, 20), (await picture('jpeg')).subarray(0, 200)]) {
      await expect(store.save(input)).rejects.toBeInstanceOf(InvalidImageError);
    }
    expect(await store.list()).toEqual([]);
  });

  it('lists the newest image first and only complete ones', async () => {
    const store = createMediaStore(dir);
    const first = await store.save(await picture('png', 100, 100));
    await new Promise((resolve) => setTimeout(resolve, 20));
    const second = await store.save(await picture('png', 120, 100));
    expect((await store.list()).map((item) => item.id)).toEqual([second.id, first.id]);
    expect((await readdir(dir)).filter((name) => name.endsWith('.tmp'))).toEqual([]);
  });

  it('reads only names of its own shape, so no path can leave the folder', async () => {
    const store = createMediaStore(dir);
    for (const name of ['../package.json', '..%2Fpackage.json', 'a.webp', `${'a'.repeat(32)}-10x10-960.webp/..`]) {
      expect(MEDIA_FILE.test(name)).toBe(false);
      expect(await store.read(name)).toBeNull();
    }
    expect(await store.read(`${'a'.repeat(32)}-10x10-960.webp`)).toBeNull();
  });

  it('lists nothing when the folder does not exist yet', async () => {
    expect(await createMediaStore(path.join(dir, 'missing')).list()).toEqual([]);
  });
});
