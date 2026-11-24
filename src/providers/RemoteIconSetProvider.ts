import { cacheKey } from '../cacheKey.js';
import { ConfigurationError } from '../errors.js';
import { fail } from '../failure.js';
import { isSafeSlug, stripPrefix } from '../safety/patterns.js';
import { isSafeAppUrl } from '../safety/urlGuard.js';
import type { IconContext, IconProvider, ProviderResult } from '../types.js';

export type RemoteIconSet = 'mdi' | 'simple-icons';

interface SetDefinition {
  readonly prefix: string;
  readonly keyPrefix: string;
  readonly sources: readonly string[];
}

/** Single-SVG URLs per set, pinned to a package version. `{name}` is the icon slug. */
const SETS: Readonly<Record<RemoteIconSet, SetDefinition>> = {
  mdi: {
    prefix: 'mdi-',
    keyPrefix: 'mdi',
    sources: ['https://cdn.jsdelivr.net/npm/@mdi/svg@7.4.47/svg/{name}.svg', 'https://api.iconify.design/mdi/{name}.svg'],
  },
  'simple-icons': {
    prefix: 'si-',
    keyPrefix: 'si',
    sources: [
      'https://cdn.jsdelivr.net/npm/simple-icons@16.37.0/icons/{name}.svg',
      'https://api.iconify.design/simple-icons/{name}.svg',
    ],
  },
};

export interface RemoteIconSetProviderOptions {
  readonly set: RemoteIconSet;
  /** URL templates containing `{name}`, tried in order. Defaults to pinned jsDelivr, then the Iconify API. */
  readonly sources?: readonly string[];
}

/**
 * `mdi-alien` / `si-portainer` as one remote SVG per icon, for grab-and-cache. Nothing is bundled.
 * The resolver can't know whether the icon exists, so the fetcher reports unknown names when warming.
 * Rendered through `<img>`, so the icon keeps its file colour (use a CSS mask to tint it).
 */
export class RemoteIconSetProvider implements IconProvider {
  public readonly name: string;
  private readonly prefix: string;
  private readonly keyPrefix: string;
  private readonly sources: readonly string[];

  public constructor(options: RemoteIconSetProviderOptions) {
    const definition = (SETS as Partial<Record<string, SetDefinition>>)[options.set];
    if (definition === undefined) throw new ConfigurationError(`Unknown remote icon set "${options.set}"`);
    const sources = options.sources ?? definition.sources;
    if (sources.length === 0) throw new ConfigurationError('RemoteIconSetProvider needs at least one source');
    for (const template of sources) {
      if (!template.includes('{name}') || !isSafeAppUrl(template.replace('{name}', 'x'))) {
        throw new ConfigurationError(`Source template must be an http(s) URL or root-relative path containing {name}: "${template}"`);
      }
    }
    this.name = `${options.set}-cdn`;
    this.prefix = definition.prefix;
    this.keyPrefix = definition.keyPrefix;
    this.sources = [...sources];
  }

  public matches(value: string): boolean {
    return value.toLowerCase().startsWith(this.prefix);
  }

  public resolve(value: string, _context: IconContext): ProviderResult {
    const slug = stripPrefix(value, this.prefix)?.toLowerCase() ?? '';
    if (!isSafeSlug(slug)) return fail('unsafe', 'Icon names may only contain a-z, 0-9 and single dashes');
    const sources = this.sources.map((template) => template.replace('{name}', slug));
    return { kind: 'image', src: sources[0] ?? '', remote: { key: cacheKey(this.keyPrefix, slug), sources } };
  }
}
