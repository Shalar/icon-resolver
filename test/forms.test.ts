import { beforeAll, describe, expect, it } from 'vitest';
import { IconResolver } from '../src/IconResolver.js';
import { CustomProvider } from '../src/providers/CustomProvider.js';
import { DirectUrlProvider } from '../src/providers/DirectUrlProvider.js';
import { FaviconApiProvider } from '../src/providers/FaviconApiProvider.js';
import { FaviconProvider } from '../src/providers/FaviconProvider.js';
import { FontAwesomeProvider } from '../src/providers/FontAwesomeProvider.js';
import { GenerativeProvider } from '../src/providers/GenerativeProvider.js';
import { LocalImageProvider } from '../src/providers/LocalImageProvider.js';
import { DashboardIconsProvider, SelfHstProvider } from '../src/providers/SlugImageProvider.js';
import { networkCalls } from './networkGuard.js';
import { loadDataProviders } from './helpers.js';
import { hashKey } from '../src/cacheKey.js';

let resolver: IconResolver;
const item = { url: 'https://media.example.com:8443/library?x=1' };

beforeAll(async () => {
  const data = await loadDataProviders();
  resolver = new IconResolver({
    providers: [
      new CustomProvider((id) => (id === 'my-logo' ? '/uploads/my-logo.png' : null)),
      new DirectUrlProvider(),
      new LocalImageProvider({ baseUrl: '/item-icons' }),
      new DashboardIconsProvider(),
      new FaviconProvider(),
      new FaviconApiProvider({ enabled: ['google'] }),
      new FontAwesomeProvider(),
      new GenerativeProvider(),
      new SelfHstProvider(),
      ...data,
    ],
  });
});

describe('icon string forms', () => {
  it.each([
    ['fa-rocket', 'fas fa-rocket'],
    ['fas fa-rocket', 'fas fa-rocket'],
    ['fab fa-monero', 'fab fa-monero'],
    ['far fa-bell', 'far fa-bell'],
    ['fa-solid fa-rocket', 'fa-solid fa-rocket'],
    ['FAS   FA-Rocket', 'fas fa-rocket'],
  ])('Font Awesome %s', (value, className) => {
    expect(resolver.resolve(value)).toEqual({ kind: 'font', className });
  });

  it.each(['🚀', 'U+1F680', 'u+1f680', ':rocket:'])('emoji %s', (value) => {
    expect(resolver.resolve(value)).toEqual({ kind: 'text', text: '🚀' });
  });

  it('emoji sequences and flags', () => {
    expect(resolver.resolve('👩‍💻')).toEqual({ kind: 'text', text: '👩‍💻' });
    expect(resolver.resolve('🇳🇿')).toEqual({ kind: 'text', text: '🇳🇿' });
    expect(resolver.resolve('1️⃣')).toEqual({ kind: 'text', text: '1️⃣' });
  });

  it('mdi-alien returns SVG data', () => {
    const icon = resolver.resolve('mdi-alien');
    expect(icon.kind).toBe('svg');
    if (icon.kind !== 'svg') return;
    expect(icon.viewBox).toBe('0 0 24 24');
    expect(icon.body).toMatch(/^<path /);
  });

  it('si-portainer returns SVG data', () => {
    const icon = resolver.resolve('si-portainer');
    expect(icon.kind).toBe('svg');
    if (icon.kind !== 'svg') return;
    expect(icon.body).toContain('<path');
  });

  it('hl- and sh- return CDN image URLs with a PNG fallback', () => {
    expect(resolver.resolve('hl-adguard-home')).toEqual({
      kind: 'image',
      src: 'https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/svg/adguard-home.svg',
      fallbackSrc: 'https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/png/adguard-home.png',
      remote: { key: 'hl/adguard-home', sources: ['https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/svg/adguard-home.svg', 'https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/png/adguard-home.png'] },
    });
    expect(resolver.resolve('sh-home-assistant')).toEqual({
      kind: 'image',
      src: 'https://cdn.jsdelivr.net/gh/selfhst/icons/svg/home-assistant.svg',
      fallbackSrc: 'https://cdn.jsdelivr.net/gh/selfhst/icons/png/home-assistant.png',
      remote: { key: 'sh/home-assistant', sources: ['https://cdn.jsdelivr.net/gh/selfhst/icons/svg/home-assistant.svg', 'https://cdn.jsdelivr.net/gh/selfhst/icons/png/home-assistant.png'] },
    });
  });

  it('favicon and favicon-local use the item origin', () => {
    const origin = 'https://media.example.com:8443';
    const expected = {
      kind: 'image',
      src: `${origin}/favicon.ico`,
      remote: {
        key: 'favicon/https_3amedia.example.com_3a8443',
        discoverFrom: `${origin}/library`,
        sources: ['/favicon.ico', '/favicon.svg', '/favicon.png', '/apple-touch-icon.png'].map((path) => `${origin}${path}`),
      },
    };
    expect(resolver.resolve('favicon', item)).toEqual(expected);
    expect(resolver.resolve('favicon-local', item)).toEqual(expected);
  });

  it('favicon-<api> uses an enabled API with the hostname only', () => {
    const src = 'https://www.google.com/s2/favicons?sz=128&domain=media.example.com';
    expect(resolver.resolve('favicon-google', item)).toEqual({
      kind: 'image',
      src,
      remote: { key: 'favicon-google/media.example.com', sources: [src] },
    });
  });

  it('generative returns local SVG', () => {
    expect(resolver.resolve('generative', item).kind).toBe('svg');
  });

  it('custom- uses the callback', () => {
    expect(resolver.resolve('custom-my-logo')).toEqual({ kind: 'image', src: '/uploads/my-logo.png' });
    // The old colon form is gone, so it doesn't resolve to the custom icon.
    expect(resolver.resolve('custom:my-logo')).not.toEqual({ kind: 'image', src: '/uploads/my-logo.png' });
  });

  it('local filenames, including sub-folders', () => {
    expect(resolver.resolve('maltrail.png')).toEqual({ kind: 'image', src: '/item-icons/maltrail.png' });
    expect(resolver.resolve('networking/monit.png')).toEqual({ kind: 'image', src: '/item-icons/networking/monit.png' });
  });

  it('direct URLs when enabled', () => {
    const src = 'https://i.example.org/space-invader.png';
    expect(resolver.resolve(src)).toEqual({ kind: 'image', src, remote: { key: `url/${hashKey(src)}`, sources: [src] } });
    expect(hashKey(src)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('never makes a network request while resolving', () => {
    for (const value of ['fa-rocket', 'mdi-alien', 'si-portainer', 'hl-x', 'sh-x', ':rocket:', 'generative', 'favicon', 'favicon-google', 'custom-my-logo', 'https://a.example/x.png', 'nope']) {
      resolver.resolve(value, item);
    }
    expect(networkCalls).toEqual([]);
  });
});
