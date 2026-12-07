import { beforeAll, describe, expect, it } from 'vitest';
import { BUILTIN_FALLBACK_ICON } from '../src/builtinIcon.js';
import { IconResolver } from '../src/IconResolver.js';
import { CustomProvider } from '../src/providers/CustomProvider.js';
import { DirectUrlProvider } from '../src/providers/DirectUrlProvider.js';
import { FaviconProvider } from '../src/providers/FaviconProvider.js';
import { FontAwesomeProvider } from '../src/providers/FontAwesomeProvider.js';
import { LocalImageProvider } from '../src/providers/LocalImageProvider.js';
import { DashboardIconsProvider, SelfHstProvider } from '../src/providers/SlugImageProvider.js';
import { ConfigurationError } from '../src/errors.js';
import { loadDataProviders } from './helpers.js';
import { hashKey } from '../src/cacheKey.js';

let resolver: IconResolver;

beforeAll(async () => {
  resolver = new IconResolver({
    providers: [
      new CustomProvider((id) => (id === 'evil' ? 'javascript:alert(1)' : id === 'proto' ? '//evil.example/x.png' : `/icons/${id}.png`)),
      new DirectUrlProvider(),
      new LocalImageProvider({ baseUrl: '/item-icons' }),
      new DashboardIconsProvider(),
      new FaviconProvider(),
      new FontAwesomeProvider(),
      new SelfHstProvider(),
      ...(await loadDataProviders()),
    ],
  });
});

function rejected(value: string): void {
  const result = resolver.explain(value, { url: 'https://ok.example' });
  expect(result.usedFallback, value).toBe(true);
  expect(result.icon).toBe(BUILTIN_FALLBACK_ICON);
}

describe('safety rules', () => {
  it.each([
    'fa-rocket" onmouseover="alert(1)',
    'fas fa-rocket fa-spin fa-x fa-y',
    'fas fa-<b>',
    'fas fa-rocket evil-class',
    'fas fas fa-rocket',
    'fa-',
  ])('rejects class-name injection: %s', rejected);

  it.each([
    'hl-../../etc/passwd',
    'sh-..%2f..%2fsecret',
    'hl-plex/../../x',
    'mdi-../alien',
    'si-portainer"',
    '../../etc/passwd.png',
    'icons/../../secret.png',
    'a/b/c/d/e.png',
    'custom-../secret',
    'custom-a..b',
  ])('rejects path traversal: %s', rejected);

  it.each([
    'javascript:alert(1)',
    'JaVaScRiPt:alert(1)',
    'data:image/svg+xml,<svg onload=alert(1)>',
    'file:///etc/passwd',
    'vbscript:msgbox',
    'http://',
    'https://user:pass@example.com/a.png',
    'https:// example.com/a.png',
    'https://exa mple.com/a.png',
    'http:\\\\evil.example\\a.png',
    'custom-evil',
    'custom-proto',
  ])('rejects unsafe URLs: %s', rejected);

  it('rejects SVG markup and long input', () => {
    rejected('<svg onload="alert(1)"></svg>');
    rejected(`mdi-${'a'.repeat(300)}`);
    rejected('🚀'.repeat(40));
  });

  it('does not treat U+ control characters or letters as emoji', () => {
    rejected('U+0041');
    rejected('U+0000');
    rejected('U+110000');
  });

  it('direct URLs follow the host allowlist', () => {
    const allow = new IconResolver({ providers: [new DirectUrlProvider({ allowedHosts: ['cdn.example.com', '*.images.example.org'] })] });
    expect(allow.resolve('https://cdn.example.com/a.png')).toEqual({
      kind: 'image',
      src: 'https://cdn.example.com/a.png',
      remote: { key: `url/${hashKey('https://cdn.example.com/a.png')}`, sources: ['https://cdn.example.com/a.png'] },
    });
    expect(allow.resolve('https://x.images.example.org/a.png').kind).toBe('image');
    expect(allow.resolve('https://images.example.org.evil.example/a.png')).toBe(BUILTIN_FALLBACK_ICON);
    expect(allow.resolve('https://evil.example/a.png')).toBe(BUILTIN_FALLBACK_ICON);
    expect(() => new DirectUrlProvider({ allowedHosts: ['bad host'] })).toThrow(ConfigurationError);
  });

  it('direct URLs are off unless the provider is enabled', () => {
    const off = new IconResolver({ providers: [new FontAwesomeProvider()] });
    expect(off.explain('https://cdn.example.com/a.png')).toMatchObject({ usedFallback: true, reason: 'provider-disabled' });
  });

  it('SVG results come only from trusted data', () => {
    const icon = resolver.resolve('mdi-alien');
    expect(icon.kind).toBe('svg');
    expect(resolver.resolve('<svg><path d="M0 0"/></svg>')).toBe(BUILTIN_FALLBACK_ICON);
  });
});
