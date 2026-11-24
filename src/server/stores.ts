import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { isValidCacheKey } from '../cacheKey.js';
import { ConfigurationError } from '../errors.js';

/** A cached icon file. */
export interface StoredIcon {
  /** Content type detected from the bytes, never taken from the remote server. */
  readonly contentType: string;
  readonly body: Uint8Array;
  readonly sourceUrl: string;
  /** Milliseconds since the epoch. */
  readonly fetchedAt: number;
}

/** Storage for cached icons. Implement this for S3, a database, etc. */
export interface IconStore {
  get(key: string): Promise<StoredIcon | null>;
  put(key: string, icon: StoredIcon): Promise<void>;
}

/** In-memory store, for tests and single-process apps. */
export class MemoryIconStore implements IconStore {
  private readonly icons = new Map<string, StoredIcon>();

  public get(key: string): Promise<StoredIcon | null> {
    return Promise.resolve(this.icons.get(key) ?? null);
  }

  public put(key: string, icon: StoredIcon): Promise<void> {
    this.icons.set(key, icon);
    return Promise.resolve();
  }
}

interface Metadata {
  readonly contentType: string;
  readonly sourceUrl: string;
  readonly fetchedAt: number;
}

/** Stores each icon as `<dir>/<namespace>/<id>.bin` plus a `.json` metadata file. */
export class FileSystemIconStore implements IconStore {
  private readonly directory: string;

  public constructor(directory: string) {
    if (directory.trim() === '') throw new ConfigurationError('FileSystemIconStore needs a directory');
    this.directory = resolve(directory);
  }

  public async get(key: string): Promise<StoredIcon | null> {
    const base = this.pathFor(key);
    try {
      const [body, meta] = await Promise.all([readFile(`${base}.bin`), readFile(`${base}.json`, 'utf8')]);
      const parsed = JSON.parse(meta) as Partial<Metadata>;
      if (typeof parsed.contentType !== 'string' || typeof parsed.sourceUrl !== 'string' || typeof parsed.fetchedAt !== 'number') {
        return null;
      }
      return { contentType: parsed.contentType, sourceUrl: parsed.sourceUrl, fetchedAt: parsed.fetchedAt, body: new Uint8Array(body) };
    } catch {
      return null;
    }
  }

  public async put(key: string, icon: StoredIcon): Promise<void> {
    const base = this.pathFor(key);
    await mkdir(dirname(base), { recursive: true });
    const meta: Metadata = { contentType: icon.contentType, sourceUrl: icon.sourceUrl, fetchedAt: icon.fetchedAt };
    const suffix = `.tmp-${String(process.pid)}-${String(Date.now())}`;
    await writeFile(`${base}.bin${suffix}`, icon.body);
    await writeFile(`${base}.json${suffix}`, JSON.stringify(meta));
    await rename(`${base}.bin${suffix}`, `${base}.bin`);
    await rename(`${base}.json${suffix}`, `${base}.json`);
  }

  private pathFor(key: string): string {
    if (!isValidCacheKey(key)) throw new ConfigurationError(`Invalid cache key "${key}"`);
    const path = join(this.directory, ...key.split('/'));
    if (!path.startsWith(this.directory + sep)) throw new ConfigurationError(`Invalid cache key "${key}"`);
    return path;
  }
}
