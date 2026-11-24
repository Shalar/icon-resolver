import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { ConfigurationError } from '../errors.js';
import {
  LOCAL_ICON_EXTENSIONS,
  LOCAL_ICON_MAX_DEPTH,
  LOCAL_ICON_SEGMENT,
  LocalImageProvider,
} from '../providers/LocalImageProvider.js';

/**
 * Lists icon files in a folder as relative paths (`networking/monit.png`), up to four levels deep.
 * Throws if the folder itself can't be read. Unreadable sub-folders are skipped. Symlinks are ignored.
 */
export async function scanIconFolder(directory: string): Promise<Set<string>> {
  const files = new Set<string>();
  async function walk(path: string, prefix: readonly string[]): Promise<void> {
    if (prefix.length >= LOCAL_ICON_MAX_DEPTH) return;
    let entries;
    try {
      entries = await readdir(path, { withFileTypes: true });
    } catch (error) {
      if (prefix.length === 0) throw error;
      return;
    }
    for (const entry of entries) {
      if (!LOCAL_ICON_SEGMENT.test(entry.name) || entry.name.includes('..')) continue;
      if (entry.isDirectory()) {
        await walk(join(path, entry.name), [...prefix, entry.name]);
      } else if (entry.isFile() && LOCAL_ICON_EXTENSIONS.some((ext) => entry.name.toLowerCase().endsWith(ext))) {
        files.add([...prefix, entry.name].join('/'));
      }
    }
  }
  await walk(directory, []);
  return files;
}

export interface LoadLocalImageProviderOptions {
  /** URL where the app serves the folder, e.g. `/item-icons`. */
  readonly baseUrl: string;
  /** Folder on disk. Defaults to the environment variable named by `envVar`. */
  readonly directory?: string;
  /** Defaults to `ICON_DIR`. */
  readonly envVar?: string;
  /**
   * If true, a missing, unset or unreadable folder doesn't throw: the provider starts with no
   * files (every local name returns `unknown-icon`), `error` says why, and `refresh()` can recover.
   * Defaults to false, which throws ConfigurationError.
   */
  readonly optional?: boolean;
}

export interface LocalIconFolderRefresh {
  readonly ok: boolean;
  readonly added: readonly string[];
  readonly removed: readonly string[];
  readonly error?: string;
}

export interface LocalIconFolder {
  readonly provider: LocalImageProvider;
  /** Live set of known files; `refresh()` updates it in place. */
  readonly files: ReadonlySet<string>;
  readonly directory: string | undefined;
  /** Why the initial scan failed, when `optional` is true. */
  readonly error?: string;
  /** Rescans the folder. On failure the previous file list is kept. */
  refresh(): Promise<LocalIconFolderRefresh>;
}

/**
 * Builds a LocalImageProvider for an app's icon folder, from config or an env var, scanned at
 * startup so a missing file reports `unknown-icon`. Call `refresh()` after uploads or deletes.
 */
export async function loadLocalImageProvider(options: LoadLocalImageProviderOptions): Promise<LocalIconFolder> {
  const envVar = options.envVar ?? 'ICON_DIR';
  const configured = options.directory ?? process.env[envVar];
  const directory = configured === undefined || configured.trim() === '' ? undefined : configured.trim();
  const files = new Set<string>();
  const provider = new LocalImageProvider({ baseUrl: options.baseUrl, files });

  const refresh = async (): Promise<LocalIconFolderRefresh> => {
    if (directory === undefined) {
      return { ok: false, added: [], removed: [], error: `No icon folder: set options.directory or ${envVar}` };
    }
    let next: Set<string>;
    try {
      next = await scanIconFolder(directory);
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'unknown error';
      return { ok: false, added: [], removed: [], error: `Could not read icon folder "${directory}": ${detail}` };
    }
    const added = [...next].filter((file) => !files.has(file));
    const removed = [...files].filter((file) => !next.has(file));
    for (const file of removed) files.delete(file);
    for (const file of added) files.add(file);
    return { ok: true, added, removed };
  };

  const initial = await refresh();
  if (!initial.ok && options.optional !== true) {
    throw new ConfigurationError(initial.error ?? 'Could not read icon folder');
  }
  const base = { provider, files, directory, refresh };
  return initial.ok || initial.error === undefined ? base : { ...base, error: initial.error };
}
