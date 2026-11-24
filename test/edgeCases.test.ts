import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cacheKey, isValidCacheKey } from '../src/cacheKey.js';
import { ConfigurationError } from '../src/errors.js';
import { IconResolver } from '../src/IconResolver.js';
import { FaviconProvider } from '../src/providers/FaviconProvider.js';
import { DashboardIconsProvider } from '../src/providers/SlugImageProvider.js';
import { sha256Hex } from '../src/sha256.js';
import {
  FileSystemIconStore,
  IconFetcher,
  MemoryIconStore,
  loadLocalImageProvider,
  type FetchLike,
  type IconStore,
  type StoredIcon,
} from '../src/server/index.js';
import type { ResolvedIcon } from '../src/types.js';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9, 9, 9]);
const DAY = 24 * 60 * 60 * 1000;
const resolver = new IconResolver({ providers: [new DashboardIconsProvider({ fallbackFormat: null }), new FaviconProvider()] });
const plex = resolver.resolve('hl-plex');
const PLEX_URL = 'https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/svg/plex.svg';

let dir = '';
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'icon-edge-'));
});
afterEach(async () => {
  await chmod(dir, 0o700).catch(() => undefined);
  await rm(dir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

describe('stale cache preservation', () => {
  const stale: StoredIcon = { contentType: 'image/png', body: PNG, sourceUrl: 'https://old.example/plex.png', fetchedAt: Date.now() - 30 * DAY };

  /** A body stream that delivers some bytes, then errors (e.g. a timeout mid-download). */
  function brokenBody(): Response {
    const stream = new ReadableStream<Uint8Array>({
      start(controller): void {
        controller.enqueue(new Uint8Array([0x89, 0x50]));
        controller.error(new Error('The operation was aborted due to timeout'));
      },
    });
    return new Response(stream, { headers: { 'content-type': 'image/svg+xml' } });
  }

  const notFound: FetchLike = () => Promise.resolve(new Response('missing', { status: 404 }));
  const failures: readonly (readonly [string, FetchLike])[] = [
    ['HTTP 404', notFound],
    ['HTTP 500', (): Promise<Response> => Promise.resolve(new Response('oops', { status: 500 }))],
    ['request timeout', (): Promise<Response> => Promise.reject(new DOMException('The operation was aborted due to timeout', 'TimeoutError'))],
    ['error mid-download', (): Promise<Response> => Promise.resolve(brokenBody())],
    ['invalid bytes (HTML page)', (): Promise<Response> => Promise.resolve(new Response('<html>Not an icon</html>', { headers: { 'content-type': 'image/svg+xml' } }))],
    ['empty body', (): Promise<Response> => Promise.resolve(new Response(new Uint8Array(0)))],
    ['too large', (): Promise<Response> => Promise.resolve(new Response(new Uint8Array([...PNG, ...new Uint8Array(4096)])))],
    ['redirect loop', (): Promise<Response> => Promise.resolve(new Response(null, { status: 302, headers: { location: PLEX_URL } }))],
  ];

  for (const [name, fetch] of failures) {
    it(`keeps the old copy when a refresh fails: ${name}`, async () => {
      const store = new MemoryIconStore();
      await store.put('hl/plex', stale);
      const put = vi.spyOn(store, 'put');
      const fetcher = new IconFetcher({ store, fetch, maxBytes: 1024 });
      const result = await fetcher.warm(plex);
      expect(result).toMatchObject({ status: 'failed', key: 'hl/plex', keptStale: true });
      expect(result.errors?.length).toBeGreaterThan(0);
      expect(put).not.toHaveBeenCalled();
      expect(await fetcher.get('hl/plex')).toEqual(stale);
    });
  }

  it('keeps the old copy on disk when a forced refresh fails', async () => {
    const store = new FileSystemIconStore(dir);
    await store.put('hl/plex', stale);
    const before = await readFile(join(dir, 'hl', 'plex.bin'));
    const result = await new IconFetcher({ store, fetch: notFound }).warm(plex, { force: true });
    expect(result).toMatchObject({ status: 'failed', keptStale: true });
    expect(await readFile(join(dir, 'hl', 'plex.bin'))).toEqual(before);
    expect(await store.get('hl/plex')).toEqual(stale);
  });

  it('reports keptStale: false when there was nothing cached', async () => {
    const result = await new IconFetcher({ store: new MemoryIconStore(), fetch: notFound }).warm(plex);
    expect(result).toMatchObject({ status: 'failed', keptStale: false });
  });

  it('replaces the old copy when the refresh succeeds', async () => {
    const store = new MemoryIconStore();
    await store.put('hl/plex', stale);
    const fresh = new Uint8Array([...PNG, 1]);
    const result = await new IconFetcher({ store, fetch: (): Promise<Response> => Promise.resolve(new Response(fresh)) }).warm(plex);
    expect(result.status).toBe('stored');
    expect((await store.get('hl/plex'))?.body).toEqual(fresh);
  });

  it('surfaces storage errors instead of hiding them (unlike network errors)', async () => {
    const broken: IconStore = { get: () => Promise.reject(new Error('disk gone')), put: () => Promise.resolve() };
    await expect(new IconFetcher({ store: broken, fetch: notFound }).warm(plex)).rejects.toThrow('disk gone');
  });
});

describe('cache key safety', () => {
  it('SHA-256 matches known vectors', () => {
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(sha256Hex('a'.repeat(1000))).toBe('41edece42d63e8d9bf515a9ba6932e1c20cbc9f5a5d134645adb5db1b9737ea3');
  });

  function faviconKey(url: string): string {
    const icon: ResolvedIcon = resolver.resolve('favicon', { url });
    if (icon.kind !== 'image' || icon.remote === undefined) throw new Error(`no remote for ${url}`);
    return icon.remote.key;
  }

  it('maps ports, IPv6 and case to distinct, readable keys', () => {
    expect(faviconKey('http://nas.lan:5000/')).toBe('favicon/http_3anas.lan_3a5000');
    expect(faviconKey('https://NAS.Lan/')).toBe('favicon/https_3anas.lan_3a443');
    expect(faviconKey('http://[::1]:8080/')).toBe('favicon/http_3a_5b_3a_3a1_5d_3a8080');
    expect(faviconKey('http://[FE80::1]/')).toBe('favicon/http_3a_5bfe80_3a_3a1_5d_3a80');
  });

  it('gives distinct origins distinct keys', () => {
    const origins = [
      'http://nas.lan/', 'https://nas.lan/', 'http://nas.lan:443/', 'https://nas.lan:80/', 'http://nas.lan:8080/',
      'http://nas.lan:80/', 'http://[::1]/', 'http://[::1]:80/', 'http://[::1:80]/', 'http://[1::2]:3/', 'http://[1:2::3]/',
      'http://10.0.0.1/', 'http://10.0.0.1:8080/', 'http://a.b/', 'http://a-b/', 'http://xn--bcher-kva.example/',
    ];
    const keys = new Map<string, string>();
    for (const origin of origins) {
      const key = faviconKey(origin);
      const url = new URL(origin);
      const normalized = `${url.protocol}//${url.hostname}:${url.port || (url.protocol === 'https:' ? '443' : '80')}`;
      const clash = keys.get(key);
      if (clash !== undefined) expect(clash, `${origin} vs ${key}`).toBe(normalized);
      keys.set(key, normalized);
    }
    // Same origin spelled differently (default port, case) shares a key; everything else differs.
    expect(faviconKey('http://nas.lan/')).toBe(faviconKey('http://NAS.lan:80/'));
    expect(new Set(keys.keys()).size).toBe(new Set(keys.values()).size);
  });

  it('escaping is injective on tricky ids', () => {
    const ids = [
      'a_b', 'a:b', 'a_3ab', 'a_3a', 'a__b', 'a..b', 'a._2eb', '.a', '_2ea', 'a.', 'a', 'A', '_', '', '..', '...',
      '../../etc/passwd', 'a/b', 'a\\b', 'a%2fb', 'é', '_ue9', 'ü', '🚀', '_u01f680', 'x'.repeat(200), 'x'.repeat(201), `_h${'0'.repeat(64)}`,
    ];
    const seen = new Map<string, string>();
    for (const id of ids) {
      const key = cacheKey('t', id);
      expect(isValidCacheKey(key), `${id} -> ${key}`).toBe(true);
      const previous = seen.get(key);
      // Only ids that differ by case may share a key.
      if (previous !== undefined) expect(previous.toLowerCase(), `${id} collides with ${previous}`).toBe(id.toLowerCase());
      seen.set(key, id);
    }
  });

  it('long ids become a hash that escaping can never produce', () => {
    const key = cacheKey('t', 'x'.repeat(201));
    expect(key).toMatch(/^t\/_h[0-9a-f]{64}$/);
    expect(cacheKey('t', 'x'.repeat(200))).toBe(`t/${'x'.repeat(200)}`);
  });

  it('every key stays inside the store directory', async () => {
    const store = new FileSystemIconStore(dir);
    const root = resolve(dir) + sep;
    for (const id of ['../../etc/passwd', '..', '.', '/abs', 'a/../../b', 'con', 'x'.repeat(500)]) {
      const key = cacheKey('t', id);
      await store.put(key, { contentType: 'image/png', body: PNG, sourceUrl: 'x', fetchedAt: 1 });
      expect(resolve(join(dir, ...key.split('/')))).toContain(root);
    }
    for (const bad of ['../x', 't/..', 't/../x', '/t/x', 't/x/y', 'T/x', 't/.hidden', '']) {
      expect(isValidCacheKey(bad), bad).toBe(false);
      await expect(store.put(bad, { contentType: 'image/png', body: PNG, sourceUrl: 'x', fetchedAt: 1 })).rejects.toThrow(ConfigurationError);
    }
  });
});

describe('startup scan resilience', () => {
  it('fails clearly when ICON_DIR is unset or the folder is missing', async () => {
    vi.stubEnv('ICON_DIR', '');
    await expect(loadLocalImageProvider({ baseUrl: '/i' })).rejects.toThrow(/ICON_DIR/);
    await expect(loadLocalImageProvider({ baseUrl: '/i', directory: join(dir, 'missing') })).rejects.toThrow(ConfigurationError);
  });

  it('with optional: true, starts empty without throwing and recovers on refresh', async () => {
    const folder = join(dir, 'icons');
    const local = await loadLocalImageProvider({ baseUrl: '/i', directory: folder, optional: true });
    expect(local.error).toMatch(/Could not read icon folder/);
    const icons = new IconResolver({ providers: [local.provider] });
    expect(icons.explain('logo.png')).toMatchObject({ usedFallback: true, reason: 'unknown-icon' });

    await mkdir(folder);
    await writeFile(join(folder, 'logo.png'), PNG);
    expect(await local.refresh()).toEqual({ ok: true, added: ['logo.png'], removed: [] });
    expect(icons.resolve('logo.png')).toEqual({ kind: 'image', src: '/i/logo.png' });
  });

  it('optional with no folder configured at all', async () => {
    vi.stubEnv('ICON_DIR', '');
    const local = await loadLocalImageProvider({ baseUrl: '/i', optional: true });
    expect(local.directory).toBeUndefined();
    expect(local.error).toMatch(/ICON_DIR/);
    expect((await local.refresh()).ok).toBe(false);
  });

  it('refresh picks up added and deleted files', async () => {
    await mkdir(join(dir, 'net'));
    await writeFile(join(dir, 'a.png'), PNG);
    await writeFile(join(dir, 'net', 'b.svg'), PNG);
    vi.stubEnv('ICON_DIR', dir);
    const local = await loadLocalImageProvider({ baseUrl: '/i' });
    const icons = new IconResolver({ providers: [local.provider] });
    expect([...local.files].sort()).toEqual(['a.png', 'net/b.svg']);

    await rm(join(dir, 'a.png'));
    await writeFile(join(dir, 'net', 'c.webp'), PNG);
    expect(await local.refresh()).toEqual({ ok: true, added: ['net/c.webp'], removed: ['a.png'] });
    expect(icons.explain('a.png').reason).toBe('unknown-icon');
    expect(icons.resolve('net/c.webp')).toEqual({ kind: 'image', src: '/i/net/c.webp' });
  });

  it('a failed refresh keeps the previous list', async () => {
    await writeFile(join(dir, 'a.png'), PNG);
    const local = await loadLocalImageProvider({ baseUrl: '/i', directory: dir });
    await rm(dir, { recursive: true, force: true });
    const result = await local.refresh();
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/Could not read icon folder/);
    expect([...local.files]).toEqual(['a.png']);
  });

  it.skipIf(process.getuid?.() === 0)('unreadable folder fails clearly; unreadable sub-folders are skipped', async () => {
    await mkdir(join(dir, 'locked'));
    await writeFile(join(dir, 'ok.png'), PNG);
    await writeFile(join(dir, 'locked', 'secret.png'), PNG);
    await chmod(join(dir, 'locked'), 0o000);
    const local = await loadLocalImageProvider({ baseUrl: '/i', directory: dir });
    expect([...local.files]).toEqual(['ok.png']);
    await chmod(join(dir, 'locked'), 0o700);

    await chmod(dir, 0o000);
    await expect(loadLocalImageProvider({ baseUrl: '/i', directory: dir })).rejects.toThrow(ConfigurationError);
    const optional = await loadLocalImageProvider({ baseUrl: '/i', directory: dir, optional: true });
    expect(optional.error).toMatch(/EACCES|permission/i);
  });
});
