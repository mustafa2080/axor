import { randomBytes } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

/**
 * Images the platform staff upload for the public site (ADR-0060). Files only, no database table:
 * one server, one folder outside the web root (`MEDIA_DIR`), kept in the backup.
 *
 * Every upload is decoded and re-encoded by sharp, never stored as sent: only JPEG, PNG and WebP
 * are accepted (by content, not by name or header), EXIF orientation is applied, all metadata
 * (camera, GPS) is dropped, and three WebP widths are written. The name is random and carries the
 * display size of the 960 copy, so a page can reserve the space from the URL alone:
 *   <32 hex>-<W>x<H>-<480|960|1440>.webp
 */
export const MEDIA_WIDTHS = [480, 960, 1440] as const;
export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
/** Decoded size cap (about 40 megapixels): a small file can still expand into a huge bitmap. */
const MAX_INPUT_PIXELS = 40_000_000;
/** The list in the dashboard shows the newest images up to this many. */
const MAX_LISTED = 300;
const ACCEPTED_FORMATS = new Set(['jpeg', 'png', 'webp']);

/** An image id as the library hands it out: `<32 hex>-<W>x<H>`. */
export const MEDIA_ID = /^[0-9a-f]{32}-[1-9]\d{0,3}x[1-9]\d{0,4}$/;
export const MEDIA_FILE = /^([0-9a-f]{32}-[1-9]\d{0,3}x[1-9]\d{0,4})-(480|960|1440)\.webp$/;
export const MEDIA_URL_PREFIX = '/api/v1/media/';

export interface MediaItem {
  id: string;
  /** The 960 copy; the page builds the other widths from it. */
  url: string;
  width: number;
  height: number;
  createdAt: string;
}

/** The bytes are not a JPEG, PNG or WebP image sharp can decode within the limits. */
export class InvalidImageError extends Error {}

function itemOf(id: string, createdAt: Date): MediaItem {
  const [, size = ''] = id.split('-');
  const [width = 0, height = 0] = size.split('x').map(Number);
  return { id, url: `${MEDIA_URL_PREFIX}${id}-960.webp`, width, height, createdAt: createdAt.toISOString() };
}

const isMissing = (error: unknown): boolean => (error as NodeJS.ErrnoException)?.code === 'ENOENT';

export function createMediaStore(dir: string) {
  const root = path.resolve(dir);

  async function encode(input: Buffer) {
    const meta = await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS }).metadata();
    if (!ACCEPTED_FORMATS.has(meta.format ?? '')) throw new InvalidImageError();
    const copies = [];
    for (const width of MEDIA_WIDTHS) {
      const { data, info } = await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, autoOrient: true })
        .resize({ width, withoutEnlargement: true })
        .webp({ quality: 80 })
        .toBuffer({ resolveWithObject: true });
      copies.push({ width, data, info });
    }
    return copies;
  }

  return {
    async save(input: Buffer): Promise<MediaItem> {
      let copies: Awaited<ReturnType<typeof encode>>;
      try {
        copies = await encode(input);
      } catch {
        // Corrupt, truncated, too many pixels or not an accepted format: all the same to the caller.
        throw new InvalidImageError();
      }
      const display = copies.find((copy) => copy.width === 960)!.info;
      const id = `${randomBytes(16).toString('hex')}-${display.width}x${display.height}`;
      await mkdir(root, { recursive: true });
      // The 960 copy is written last: the list shows an image only once that file exists, so a
      // half-written upload never appears.
      for (const copy of [...copies].sort((a, b) => (a.width === 960 ? 1 : b.width === 960 ? -1 : 0))) {
        const file = path.join(root, `${id}-${copy.width}.webp`);
        await writeFile(`${file}.tmp`, copy.data);
        await rename(`${file}.tmp`, file);
      }
      return itemOf(id, new Date());
    },

    /** Newest first. */
    async list(): Promise<MediaItem[]> {
      let names: string[];
      try {
        names = await readdir(root);
      } catch (error) {
        if (isMissing(error)) return [];
        throw error;
      }
      const ids = names.flatMap((name) => {
        const match = MEDIA_FILE.exec(name);
        return match !== null && match[2] === '960' ? [match[1]!] : [];
      });
      const items = await Promise.all(
        ids.map(async (id) => itemOf(id, (await stat(path.join(root, `${id}-960.webp`))).mtime)),
      );
      return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, MAX_LISTED);
    },

    /** Removes every width of one image. The 960 copy goes first, so the list drops it at once. False if it was not there. */
    async remove(id: string): Promise<boolean> {
      if (!MEDIA_ID.test(id)) return false;
      const display = path.join(root, `${id}-960.webp`);
      try {
        await stat(display);
      } catch (error) {
        if (isMissing(error)) return false;
        throw error;
      }
      for (const width of [960, ...MEDIA_WIDTHS.filter((w) => w !== 960)]) {
        await rm(path.join(root, `${id}-${width}.webp`), { force: true });
      }
      return true;
    },

    /** The file's bytes, or null. Only names that match MEDIA_FILE are ever joined to the folder. */
    async read(name: string): Promise<Buffer | null> {
      if (!MEDIA_FILE.test(name)) return null;
      try {
        return await readFile(path.join(root, name));
      } catch (error) {
        if (isMissing(error)) return null;
        throw error;
      }
    },
  };
}

export type MediaStore = ReturnType<typeof createMediaStore>;
