import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConfigurationError } from '../src/errors.js';
import { IconResolver } from '../src/IconResolver.js';
import { DirectUrlProvider } from '../src/providers/DirectUrlProvider.js';
import { FaviconProvider } from '../src/providers/FaviconProvider.js';
import { RemoteIconSetProvider } from '../src/providers/RemoteIconSetProvider.js';
import { DashboardIconsProvider } from '../src/providers/SlugImageProvider.js';
import {
  FileSystemIconStore,
  IconFetcher,
  MemoryIconStore,
  discoverIconLinks,
  iconResponseHeaders,
  isPrivateAddress,
  loadLocalImageProvider,
  scanIconFolder,
  sniffImageType,
  type FetchLike,
} from '../src/server/index.js';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const SVG = new TextEncoder().encode('<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/></svg>');

type Route = () => Response;

function server(routes: Record<string, Route>): FetchLike & ReturnType<typeof vi.fn> {
  return vi.fn((url: string): Promise<Response> => {
    const route = routes[url];
    return Promise.resolve(route === undefined ? new Response('not found', { status: 404 }) : route());
  });
}

const image = (bytes: Uint8Array<ArrayBuffer>, type = 'image/png'): Route => (): Response => new Response(bytes, { headers: { 'content-type': type } });
const html = (body: string): Route => (): Response => new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8' } });
const redirect = (location: string): Route => (): Response => new Response(null, { status: 302, headers: { location } });

const resolver = new IconResolver({
  providers: [new DashboardIconsProvider(), new FaviconProvider(), new DirectUrlProvider(), new RemoteIconSetProvider({ set: 'mdi' })],
  cacheUrl: (key: string): string => `/icons/${key}`,
});

describe('IconFetcher', () => {
  it('discovers <link rel="icon">, preferring SVG, and stores sniffed bytes', async () => {
    const store = new MemoryIconStore();
    const fetch = server({
      'http://nas.lan:5000/': html(`<head>
        <link rel="icon" sizes="16x16" href="/small.png">
        <link rel="apple-touch-icon" href="/touch.png">
        <link rel="icon" type="image/svg+xml" href="assets/logo.svg?v=2&amp;x=1">
        <link rel="stylesheet" href="/x.css"></head>`),
      'http://nas.lan:5000/assets/logo.svg?v=2&x=1': image(SVG, 'text/plain'),
    });
    const fetcher = new IconFetcher({ store, fetch });
    const result = await fetcher.warm(resolver.resolve('favicon', { url: 'http://nas.lan:5000/' }));
    expect(result).toEqual({ status: 'stored', key: 'favicon/http_3anas.lan_3a5000', sourceUrl: 'http://nas.lan:5000/assets/logo.svg?v=2&x=1' });
    const stored = await fetcher.get('favicon/http_3anas.lan_3a5000');
    expect(stored?.contentType).toBe('image/svg+xml');
  });

  it('falls through failing candidates and rejects non-images', async () => {
    const fetch = server({
      'https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/svg/plex.svg': html('<h1>error page</h1>'),
      'https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/png/plex.png': image(PNG),
    });
    const result = await new IconFetcher({ store: new MemoryIconStore(), fetch }).warm(resolver.resolve('hl-plex'));
    expect(result).toMatchObject({ status: 'stored', sourceUrl: 'https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/png/plex.png' });
  });

  it('reports failures for the admin, e.g. an unknown mdi icon', async () => {
    const result = await new IconFetcher({ store: new MemoryIconStore(), fetch: server({}) }).warm(resolver.resolve('mdi-not-real'));
    expect(result.status).toBe('failed');
    expect(result.errors).toEqual([
      'https://cdn.jsdelivr.net/npm/@mdi/svg@7.4.47/svg/not-real.svg: HTTP 404',
      'https://api.iconify.design/mdi/not-real.svg: HTTP 404',
    ]);
  });

  it('does not refetch fresh icons unless forced, and dedupes concurrent warms', async () => {
    const fetch = server({ 'https://img.example.com/a.png': image(PNG) });
    const fetcher = new IconFetcher({ store: new MemoryIconStore(), fetch });
    const icon = resolver.resolve('https://img.example.com/a.png');
    const [first, second] = await Promise.all([fetcher.warm(icon), fetcher.warm(icon)]);
    expect(first.status).toBe('stored');
    expect(second.status).toBe('stored');
    expect(fetch).toHaveBeenCalledTimes(1);
    expect((await fetcher.warm(icon)).status).toBe('cached');
    expect((await fetcher.warm(icon, { force: true })).status).toBe('stored');
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('enforces the size limit', async () => {
    const fetch = server({ 'https://img.example.com/big.png': image(new Uint8Array([...PNG, ...new Uint8Array(5000)])) });
    const result = await new IconFetcher({ store: new MemoryIconStore(), fetch, maxBytes: 1000 }).warm(resolver.resolve('https://img.example.com/big.png'));
    expect(result).toMatchObject({ status: 'failed', errors: ['https://img.example.com/big.png: larger than 1000 bytes'] });
  });

  it('checks every redirect hop against the URL guard and host policy', async () => {
    const fetch = server({
      'https://img.example.com/a.png': redirect('https://evil.example/a.png'),
      'https://img.example.com/b.png': redirect('file:///etc/passwd'),
      'https://img.example.com/c.png': redirect('/c2.png'),
      'https://img.example.com/c2.png': image(PNG),
    });
    const fetcher = new IconFetcher({ store: new MemoryIconStore(), fetch, hosts: { deny: ['evil.example'] } });
    expect((await fetcher.warm(resolver.resolve('https://img.example.com/a.png'))).errors).toEqual(['https://evil.example/a.png: Host evil.example is denied']);
    expect((await fetcher.warm(resolver.resolve('https://img.example.com/b.png'))).errors).toEqual(['file:///etc/passwd: unsafe URL']);
    expect((await fetcher.warm(resolver.resolve('https://img.example.com/c.png'))).status).toBe('stored');
  });

  it('allows private hosts by default, and blocks them (via DNS) when configured', async () => {
    const fetch = server({ 'http://192.168.1.5/favicon.ico': image(PNG), 'http://nas.lan/favicon.ico': image(PNG) });
    const open = new IconFetcher({ store: new MemoryIconStore(), fetch });
    expect((await open.warm(resolver.resolve('favicon', { url: 'http://192.168.1.5/' }))).status).toBe('stored');
    const lookup = vi.fn(() => Promise.resolve(['10.0.0.8']));
    const closed = new IconFetcher({ store: new MemoryIconStore(), fetch, lookup, hosts: { blockPrivate: true } });
    expect((await closed.warm(resolver.resolve('favicon', { url: 'http://192.168.1.5/' }))).status).toBe('failed');
    const named = await closed.warm(resolver.resolve('favicon', { url: 'http://nas.lan/' }));
    expect(named.errors?.[0]).toContain('private address');
    expect(lookup).toHaveBeenCalledWith('nas.lan');
  });

  it('allowlist restricts hosts', async () => {
    const fetch = server({ 'https://img.example.com/a.png': image(PNG) });
    const fetcher = new IconFetcher({ store: new MemoryIconStore(), fetch, hosts: { allow: ['*.jsdelivr.net'] } });
    expect((await fetcher.warm(resolver.resolve('https://img.example.com/a.png'))).status).toBe('failed');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('get() never fetches and rejects bad keys', async () => {
    const fetch = server({});
    const fetcher = new IconFetcher({ store: new MemoryIconStore(), fetch });
    expect(await fetcher.get('hl/plex')).toBeNull();
    expect(await fetcher.get('../etc/passwd')).toBeNull();
    expect(await fetcher.get('hl/..')).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('skips icons that are not remote', async () => {
    expect(await new IconFetcher({ store: new MemoryIconStore(), fetch: server({}) }).warm({ kind: 'text', text: 'x' })).toEqual({ status: 'not-remote' });
  });

  it('serves with headers that sandbox SVG', () => {
    const headers = iconResponseHeaders({ contentType: 'image/svg+xml', body: SVG, sourceUrl: 'x', fetchedAt: 0 });
    expect(headers['content-security-policy']).toContain('sandbox');
    expect(headers['x-content-type-options']).toBe('nosniff');
  });
});

describe('server helpers', () => {
  it('sniffs image types from bytes', () => {
    expect(sniffImageType(PNG)).toBe('image/png');
    expect(sniffImageType(SVG)).toBe('image/svg+xml');
    expect(sniffImageType(new Uint8Array([0, 0, 1, 0, 1, 0]))).toBe('image/x-icon');
    expect(sniffImageType(new TextEncoder().encode('<html><svg></svg></html>'))).toBeNull();
  });

  it('classifies private addresses', () => {
    for (const address of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.0.1', '169.254.1.1', '100.64.0.1', '::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1']) {
      expect(isPrivateAddress(address), address).toBe(true);
    }
    for (const address of ['8.8.8.8', '172.32.0.1', '2606:4700::1111']) {
      expect(isPrivateAddress(address), address).toBe(false);
    }
  });

  it('ignores non-http icon links', () => {
    const links = discoverIconLinks('<link rel="icon" href="javascript:alert(1)"><link rel="shortcut icon" href="data:image/png;base64,AA"><link rel="icon" href="//cdn.example/i.png">', new URL('https://a.example/p'));
    expect(links).toEqual(['https://cdn.example/i.png']);
  });
});

describe('stores and folders', () => {
  let dir = '';
  afterEach(async () => {
    if (dir !== '') await rm(dir, { recursive: true, force: true });
    vi.unstubAllEnvs();
  });

  it('FileSystemIconStore round-trips and refuses bad keys', async () => {
    dir = await mkdtemp(join(tmpdir(), 'icon-store-'));
    const store = new FileSystemIconStore(dir);
    await store.put('hl/plex', { contentType: 'image/png', body: PNG, sourceUrl: 'https://x/plex.png', fetchedAt: 42 });
    expect(await store.get('hl/plex')).toEqual({ contentType: 'image/png', body: PNG, sourceUrl: 'https://x/plex.png', fetchedAt: 42 });
    expect(await store.get('hl/missing')).toBeNull();
    await expect(store.put('../escape', { contentType: 'image/png', body: PNG, sourceUrl: 'x', fetchedAt: 0 })).rejects.toThrow(ConfigurationError);
  });

  it('scans an icon folder from config or ICON_DIR', async () => {
    dir = await mkdtemp(join(tmpdir(), 'icon-dir-'));
    await mkdir(join(dir, 'networking'));
    await Promise.all([
      writeFile(join(dir, 'maltrail.png'), PNG),
      writeFile(join(dir, 'networking', 'monit.svg'), SVG),
      writeFile(join(dir, 'notes.txt'), 'x'),
      writeFile(join(dir, '.hidden.png'), PNG),
    ]);
    expect([...(await scanIconFolder(dir))].sort()).toEqual(['maltrail.png', 'networking/monit.svg']);
    vi.stubEnv('ICON_DIR', dir);
    const { provider } = await loadLocalImageProvider({ baseUrl: '/item-icons' });
    const local = new IconResolver({ providers: [provider] });
    expect(local.resolve('networking/monit.svg')).toEqual({ kind: 'image', src: '/item-icons/networking/monit.svg' });
    expect(local.explain('nope.png').reason).toBe('unknown-icon');
    vi.stubEnv('ICON_DIR', '');
    await expect(loadLocalImageProvider({ baseUrl: '/item-icons' })).rejects.toThrow(ConfigurationError);
  });
});
