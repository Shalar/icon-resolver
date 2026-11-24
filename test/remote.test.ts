import { describe, expect, it } from 'vitest';
import { IconResolver } from '../src/IconResolver.js';
import { DirectUrlProvider } from '../src/providers/DirectUrlProvider.js';
import { FaviconApiProvider } from '../src/providers/FaviconApiProvider.js';
import { FaviconProvider } from '../src/providers/FaviconProvider.js';
import { LocalImageProvider } from '../src/providers/LocalImageProvider.js';
import { RemoteIconSetProvider } from '../src/providers/RemoteIconSetProvider.js';
import { DashboardIconsProvider } from '../src/providers/SlugImageProvider.js';
import { ConfigurationError } from '../src/errors.js';

const providers = [
  new DashboardIconsProvider(),
  new FaviconProvider(),
  new FaviconApiProvider({ enabled: ['google'] }),
  new DirectUrlProvider(),
  new RemoteIconSetProvider({ set: 'mdi' }),
  new RemoteIconSetProvider({ set: 'simple-icons' }),
];
const item = { url: 'http://nas.lan:5000/webman/index.cgi?x=1#top' };

describe('remote sources', () => {
  it('favicon lists the page to discover from and well-known paths', () => {
    expect(new IconResolver({ providers }).resolve('favicon', item)).toEqual({
      kind: 'image',
      src: 'http://nas.lan:5000/favicon.ico',
      remote: {
        key: 'favicon/http_3anas.lan_3a5000',
        discoverFrom: 'http://nas.lan:5000/webman/index.cgi',
        sources: ['/favicon.ico', '/favicon.svg', '/favicon.png', '/apple-touch-icon.png'].map((p) => `http://nas.lan:5000${p}`),
      },
    });
  });

  it('mdi- and si- resolve to single pinned SVGs, nothing bundled', () => {
    const resolver = new IconResolver({ providers });
    expect(resolver.resolve('mdi-alien')).toEqual({
      kind: 'image',
      src: 'https://cdn.jsdelivr.net/npm/@mdi/svg@7.4.47/svg/alien.svg',
      remote: {
        key: 'mdi/alien',
        sources: ['https://cdn.jsdelivr.net/npm/@mdi/svg@7.4.47/svg/alien.svg', 'https://api.iconify.design/mdi/alien.svg'],
      },
    });
    expect(resolver.explain('si-portainer')).toMatchObject({ provider: 'simple-icons-cdn', icon: { remote: { key: 'si/portainer' } } });
    expect(resolver.explain('mdi-../x')).toMatchObject({ usedFallback: true, reason: 'unsafe' });
    expect(() => new RemoteIconSetProvider({ set: 'mdi', sources: ['javascript:{name}'] })).toThrow(ConfigurationError);
  });

  it('cacheUrl points remote images at the app route and drops third-party URLs', () => {
    const resolver = new IconResolver({ providers, cacheUrl: (key: string): string => `/icons/${key}` });
    expect(resolver.resolve('hl-plex')).toMatchObject({ kind: 'image', src: '/icons/hl/plex' });
    expect(resolver.resolve('hl-plex')).not.toHaveProperty('fallbackSrc');
    expect(resolver.resolve('favicon-google', item)).toMatchObject({ src: '/icons/favicon-google/nas.lan' });
    const direct = resolver.resolve('https://img.example.com/logo.png');
    expect(direct.kind === 'image' ? direct.src : '').toMatch(/^\/icons\/url\/[0-9a-f]{64}$/);
  });

  it('cacheUrl is also applied to the fallback icon', () => {
    const resolver = new IconResolver({ providers, fallback: 'hl-unknown', cacheUrl: (key: string): string => `/icons/${key}` });
    expect(resolver.resolve('nonsense')).toMatchObject({ src: '/icons/hl/unknown' });
  });

  it('ignores an unsafe or throwing cacheUrl', () => {
    const unsafe = new IconResolver({ providers, cacheUrl: (): string => 'javascript:alert(1)' });
    expect(unsafe.resolve('hl-plex')).toMatchObject({ src: 'https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/svg/plex.svg' });
    const throwing = new IconResolver({ providers, cacheUrl: (): string => { throw new Error('x'); } });
    expect(throwing.resolve('hl-plex').kind).toBe('image');
  });

  it('local icons check the scanned file list', () => {
    const files = new Set(['maltrail.png', 'networking/monit.png']);
    const resolver = new IconResolver({ providers: [new LocalImageProvider({ baseUrl: '/item-icons', files })] });
    expect(resolver.resolve('networking/monit.png')).toEqual({ kind: 'image', src: '/item-icons/networking/monit.png' });
    expect(resolver.explain('missing.png')).toMatchObject({ usedFallback: true, reason: 'unknown-icon' });
    files.add('missing.png');
    expect(resolver.explain('missing.png').usedFallback).toBe(false);
  });
});
