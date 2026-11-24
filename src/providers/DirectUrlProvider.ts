import { cacheKey, hashKey } from '../cacheKey.js';
import { fail } from '../failure.js';
import { UrlGuard, type UrlGuardOptions } from '../safety/urlGuard.js';
import type { IconContext, IconProvider, ProviderResult } from '../types.js';

/**
 * `https://example.com/logo.png`. Not enabled by default: only http(s), no credentials,
 * and an optional host allowlist. Render the result with `<img>`.
 */
export class DirectUrlProvider implements IconProvider {
  public readonly name: string = 'direct-url';
  private readonly guard: UrlGuard;

  public constructor(options: UrlGuardOptions = {}) {
    this.guard = new UrlGuard(options);
  }

  public matches(value: string): boolean {
    return /^https?:/i.test(value);
  }

  public resolve(value: string, _context: IconContext): ProviderResult {
    const url = this.guard.check(value);
    if (url === null) return fail('unsafe', 'URL rejected: needs http(s), no credentials, and an allowed host');
    return { kind: 'image', src: url.href, remote: { key: cacheKey('url', hashKey(url.href)), sources: [url.href] } };
  }
}
