import { cacheKey } from '../cacheKey.js';
import { fail } from '../failure.js';
import { UrlGuard } from '../safety/urlGuard.js';
import type { IconContext, IconProvider, ProviderResult } from '../types.js';

/** Well-known favicon paths, tried in order after any `<link rel="icon">` found on the page. */
export const FAVICON_PATHS: readonly string[] = ['/favicon.ico', '/favicon.svg', '/favicon.png', '/apple-touch-icon.png'];

/**
 * `favicon` and `favicon-local`: the item site's own icon. No third party involved.
 * In the browser `src` is `/favicon.ico`; the `/server` fetcher also reads the page's
 * `<link rel="icon">` tags and tries the other well-known paths.
 */
export class FaviconProvider implements IconProvider {
  public readonly name: string = 'favicon';

  public matches(value: string): boolean {
    const lower = value.toLowerCase();
    return lower === 'favicon' || lower === 'favicon-local';
  }

  public resolve(_value: string, context: IconContext): ProviderResult {
    if (context.url === undefined || context.url.trim() === '') {
      return fail('missing-context', 'favicon needs the item URL');
    }
    const url = UrlGuard.parseHttpUrl(context.url.trim());
    if (url === null) return fail('unsafe', 'Item URL is not a safe http(s) URL');
    const sources = FAVICON_PATHS.map((path) => `${url.origin}${path}`);
    return {
      kind: 'image',
      src: sources[0] ?? `${url.origin}/favicon.ico`,
      remote: { key: cacheKey('favicon', FaviconProvider.originId(url)), sources, discoverFrom: `${url.origin}${url.pathname}` },
    };
  }

  /** `scheme:host:port` with the effective port, so http://x and https://x get different keys. */
  private static originId(url: URL): string {
    const port = url.port !== '' ? url.port : url.protocol === 'https:' ? '443' : '80';
    return `${url.protocol.slice(0, -1)}:${url.hostname}:${port}`;
  }
}
