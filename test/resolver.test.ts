import { describe, expect, it } from 'vitest';
import { BUILTIN_FALLBACK_ICON } from '../src/builtinIcon.js';
import { getDefaultProviders } from '../src/defaults.js';
import { ConfigurationError } from '../src/errors.js';
import { IconResolver } from '../src/IconResolver.js';
import { FaviconApiProvider } from '../src/providers/FaviconApiProvider.js';
import { FaviconProvider } from '../src/providers/FaviconProvider.js';
import { FontAwesomeProvider } from '../src/providers/FontAwesomeProvider.js';
import { GenerativeProvider } from '../src/providers/GenerativeProvider.js';
import { loadMaterialDesignIcons } from '../src/sets/mdi.js';
import { CustomProvider } from '../src/providers/CustomProvider.js';
import { DashboardIconsProvider, SelfHstProvider } from '../src/providers/SlugImageProvider.js';
import type { IconContext, IconProvider, ProviderResult } from '../src/types.js';

class StaticProvider implements IconProvider {
  public constructor(public readonly name: string, private readonly prefix: string, private readonly text: string) {}
  public matches(value: string): boolean {
    return value.startsWith(this.prefix);
  }
  public resolve(_value: string, _context: IconContext): ProviderResult {
    return { kind: 'text', text: this.text };
  }
}

const fa = new FontAwesomeProvider();

describe('IconResolver', () => {
  it('returns none for empty values', () => {
    const resolver = new IconResolver({ providers: [fa] });
    for (const value of ['', '   ', null, undefined]) {
      expect(resolver.resolve(value)).toEqual({ kind: 'none' });
    }
  });

  it('falls back when a disabled provider would have handled the value', () => {
    const resolver = new IconResolver({ providers: [fa], fallback: 'fa-circle-question' });
    expect(resolver.resolve('mdi-alien')).toEqual({ kind: 'font', className: 'fas fa-circle-question' });
    expect(resolver.explain('mdi-alien')).toMatchObject({ usedFallback: true, reason: 'provider-disabled' });
    expect(resolver.explain('hello world')).toMatchObject({ usedFallback: true, reason: 'unrecognized' });
  });

  it('falls back for an unknown icon in a known set', async () => {
    const mdi = await loadMaterialDesignIcons();
    const resolver = new IconResolver({ providers: [mdi, fa], fallback: 'fa-image' });
    expect(resolver.resolve('mdi-definitely-not-an-icon')).toEqual({ kind: 'font', className: 'fas fa-image' });
    expect(resolver.explain('mdi-definitely-not-an-icon')).toMatchObject({ provider: 'font-awesome', reason: 'unknown-icon' });
  });

  it('uses the built-in icon when the configured fallback is missing or invalid', () => {
    for (const fallback of [undefined, '', 'not-an-icon', 'javascript:alert(1)', 'mdi-alien']) {
      const resolver = new IconResolver(fallback === undefined ? { providers: [fa] } : { providers: [fa], fallback });
      expect(resolver.resolve('???')).toBe(BUILTIN_FALLBACK_ICON);
      expect(resolver.explain('???').provider).toBe('builtin');
    }
  });

  it('respects provider order and accepts custom providers', () => {
    const first = new StaticProvider('first', 'fa-', 'first');
    expect(new IconResolver({ providers: [first, fa] }).resolve('fa-rocket')).toEqual({ kind: 'text', text: 'first' });
    expect(new IconResolver({ providers: [fa, first] }).resolve('fa-rocket')).toEqual({ kind: 'font', className: 'fas fa-rocket' });
    expect(new IconResolver({ providers: [fa], fallback: 'x-1' }).providerNames).toEqual(['font-awesome']);
  });

  it('tries the next matching provider when one fails', () => {
    const custom = new CustomProvider(() => null);
    const backup = new StaticProvider('backup', 'custom:', 'backup');
    expect(new IconResolver({ providers: [custom, backup] }).resolve('custom:a')).toEqual({ kind: 'text', text: 'backup' });
  });

  it('treats a throwing provider as a failure', () => {
    const broken: IconProvider = {
      name: 'broken',
      matches: () => true,
      resolve: () => { throw new Error('boom'); },
    };
    expect(new IconResolver({ providers: [broken] }).resolve('x')).toBe(BUILTIN_FALLBACK_ICON);
  });

  it('rejects values over the length limit', () => {
    const resolver = new IconResolver({ providers: [fa], maxLength: 20 });
    expect(resolver.explain(`fa-${'a'.repeat(30)}`)).toMatchObject({ usedFallback: true, reason: 'too-long' });
  });

  it('throws ConfigurationError for configuration mistakes', () => {
    expect(() => new IconResolver({ providers: [fa, new FontAwesomeProvider()] })).toThrow(ConfigurationError);
    expect(() => new IconResolver({ providers: [fa], maxLength: 0 })).toThrow(ConfigurationError);
    expect(() => new DashboardIconsProvider({ baseUrl: 'javascript:alert(1)' })).toThrow(ConfigurationError);
    expect(() => new FaviconApiProvider({ enabled: ['nope'] })).toThrow(ConfigurationError);
    expect(() => new FaviconApiProvider({ enabled: [], customApis: { mine: 'http://x.example/{host}' } })).toThrow(ConfigurationError);
  });

  it('default providers cover the offline forms', () => {
    const resolver = new IconResolver({ providers: getDefaultProviders() });
    expect(resolver.providerNames).toEqual(['dashboard-icons', 'emoji', 'favicon', 'font-awesome', 'generative', 'selfhst-icons']);
    expect(resolver.resolve('hl-plex').kind).toBe('image');
    expect(resolver.explain('https://example.com/a.png')).toMatchObject({ usedFallback: true, reason: 'provider-disabled' });
  });
});

describe('favicon', () => {
  const resolver = new IconResolver({
    providers: [new FaviconProvider(), new FaviconApiProvider({ enabled: ['iconhorse'] })],
  });

  it('needs an item URL', () => {
    expect(resolver.explain('favicon')).toMatchObject({ usedFallback: true, reason: 'missing-context' });
    expect(resolver.explain('favicon', { url: 'javascript:alert(1)' })).toMatchObject({ reason: 'unsafe' });
  });

  it('favicon-<api> needs that API enabled', () => {
    const item = { url: 'https://nas.example.net' };
    expect(resolver.resolve('favicon-iconhorse', item)).toEqual({
      kind: 'image',
      src: 'https://icon.horse/icon/nas.example.net',
      remote: { key: 'favicon-iconhorse/nas.example.net', sources: ['https://icon.horse/icon/nas.example.net'] },
    });
    expect(resolver.explain('favicon-google', item)).toMatchObject({ usedFallback: true, reason: 'provider-disabled' });
    expect(new IconResolver({ providers: [new FaviconProvider()] }).explain('favicon-google', item)).toMatchObject({ reason: 'provider-disabled' });
  });
});

describe('generative', () => {
  const resolver = new IconResolver({ providers: [new GenerativeProvider()] });

  it('is deterministic per seed and differs between seeds', () => {
    const a1 = resolver.resolve('generative', { url: 'http://192.168.1.10:8080/' });
    const a2 = resolver.resolve('generative', { url: 'http://192.168.1.10:8080/other' });
    const b = resolver.resolve('generative', { url: 'http://192.168.1.11:8080/' });
    const c = resolver.resolve('generative', { seed: 'explicit' });
    expect(a1).toEqual(a2);
    expect(a1).not.toEqual(b);
    expect(c).not.toEqual(a1);
    expect(resolver.explain('generative')).toMatchObject({ usedFallback: true, reason: 'missing-context' });
  });

  it('never puts seed text into the SVG', () => {
    const icon = resolver.resolve('generative', { seed: '"><script>alert(1)</script>' });
    expect(icon.kind === 'svg' ? icon.body : '').not.toContain('script');
  });
});

describe('configuration options', () => {
  it('base URL options change hl- and sh- results', () => {
    const resolver = new IconResolver({
      providers: [
        new DashboardIconsProvider({ baseUrl: 'https://mirror.lan/dashboard-icons/', fallbackFormat: null }),
        new SelfHstProvider({ baseUrl: '/static/selfhst', format: 'webp' }),
      ],
    });
    expect(resolver.resolve('hl-plex')).toEqual({
      kind: 'image',
      src: 'https://mirror.lan/dashboard-icons/svg/plex.svg',
      remote: { key: 'hl/plex', sources: ['https://mirror.lan/dashboard-icons/svg/plex.svg'] },
    });
    expect(resolver.resolve('sh-plex')).toEqual({
      kind: 'image',
      src: '/static/selfhst/webp/plex.webp',
      fallbackSrc: '/static/selfhst/png/plex.png',
      remote: { key: 'sh/plex', sources: ['/static/selfhst/webp/plex.webp', '/static/selfhst/png/plex.png'] },
    });
  });
});
