import { ConfigurationError } from '../errors.js';
import { cacheKey } from '../cacheKey.js';
import { fail } from '../failure.js';
import { UrlGuard } from '../safety/urlGuard.js';
import type { IconContext, IconProvider, ProviderResult } from '../types.js';

/**
 * Third-party favicon services, matching Dashy's names. `{host}` is replaced with the item's hostname.
 * Every one of these reveals the item's hostname to that service, so none is enabled by default.
 */
export const BUILT_IN_FAVICON_APIS: Readonly<Record<string, string>> = Object.freeze({
  allesedv: 'https://f1.allesedv.com/128/{host}',
  duckduckgo: 'https://icons.duckduckgo.com/ip3/{host}.ico',
  google: 'https://www.google.com/s2/favicons?sz=128&domain={host}',
  iconhorse: 'https://icon.horse/icon/{host}',
  yandex: 'https://favicon.yandex.net/favicon/{host}',
});

const API_NAME = /^[a-z][a-z0-9]{0,31}$/;

export interface FaviconApiProviderOptions {
  /** Names from BUILT_IN_FAVICON_APIS (or `customApis`) that may be used as `favicon-<name>`. */
  readonly enabled: readonly string[];
  /** Extra services as name to https URL template containing `{host}`. */
  readonly customApis?: Readonly<Record<string, string>>;
}

/** `favicon-google`, `favicon-iconhorse`, ...: only for APIs the app explicitly enables. */
export class FaviconApiProvider implements IconProvider {
  public readonly name: string = 'favicon-api';
  private readonly templates: ReadonlyMap<string, string>;

  public constructor(options: FaviconApiProviderOptions) {
    const available = new Map<string, string>(Object.entries(BUILT_IN_FAVICON_APIS));
    for (const [name, template] of Object.entries(options.customApis ?? {})) {
      if (!API_NAME.test(name) || name === 'local') throw new ConfigurationError(`Invalid favicon API name "${name}"`);
      const probe = UrlGuard.parseHttpUrl(template.replace('{host}', 'example.com'));
      if (!template.includes('{host}') || probe?.protocol !== 'https:') {
        throw new ConfigurationError(`Favicon API "${name}" needs an https URL template containing {host}`);
      }
      available.set(name, template);
    }
    const templates = new Map<string, string>();
    for (const name of options.enabled) {
      const template = available.get(name);
      if (template === undefined) throw new ConfigurationError(`Unknown favicon API "${name}"`);
      templates.set(name, template);
    }
    this.templates = templates;
  }

  public matches(value: string): boolean {
    return /^favicon-[a-z0-9]+$/i.test(value) && value.toLowerCase() !== 'favicon-local';
  }

  public resolve(value: string, context: IconContext): ProviderResult {
    const api = value.slice('favicon-'.length).toLowerCase();
    const template = this.templates.get(api);
    if (template === undefined) return fail('provider-disabled', `Favicon API "${api}" is not enabled`);
    if (context.url === undefined || context.url.trim() === '') return fail('missing-context', 'favicon needs the item URL');
    const url = UrlGuard.parseHttpUrl(context.url.trim());
    if (url === null) return fail('unsafe', 'Item URL is not a safe http(s) URL');
    const src = template.replace('{host}', encodeURIComponent(url.hostname));
    return { kind: 'image', src, remote: { key: cacheKey(`favicon-${api}`, url.hostname), sources: [src] } };
  }
}
