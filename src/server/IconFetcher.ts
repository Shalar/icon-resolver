import { isValidCacheKey } from '../cacheKey.js';
import { ConfigurationError } from '../errors.js';
import { UrlGuard } from '../safety/urlGuard.js';
import type { RemoteSource, ResolvedIcon } from '../types.js';
import { discoverIconLinks } from './discover.js';
import { HostPolicy, type HostLookup, type HostPolicyOptions } from './hostPolicy.js';
import { sniffImageType } from './sniff.js';
import { findSvgActiveContent, prepareSvg } from './svgSafety.js';
import type { IconStore, StoredIcon } from './stores.js';

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export interface IconFetcherOptions {
  readonly store: IconStore;
  /** Which hosts may be contacted. Default: any http(s) host, private addresses included. */
  readonly hosts?: HostPolicyOptions;
  /** Injected fetch; defaults to the global one. */
  readonly fetch?: FetchLike;
  /** Injected DNS lookup, used only when `hosts.blockPrivate` is true. */
  readonly lookup?: HostLookup;
  /** Per-request timeout. Default 8000 ms. */
  readonly timeoutMs?: number;
  /** Largest accepted icon. Default 1 MiB. */
  readonly maxBytes?: number;
  /** Largest HTML page read for `<link rel="icon">`. Default 512 KiB. */
  readonly maxHtmlBytes?: number;
  /** Redirects followed per request, each checked against the host policy. Default 3. */
  readonly maxRedirects?: number;
  /** Cached icons younger than this are not fetched again. Default 7 days. */
  readonly maxAgeMs?: number;
  readonly userAgent?: string;
  /**
   * Repair known export-tool leftovers in SVGs that fail the safety check (empty scripts,
   * Illustrator placeholders, comments, dead links, remote fonts, ...) and re-check the result.
   * Clean SVGs are always stored unchanged. Default true; false rejects anything not clean.
   */
  readonly cleanSvgJunk?: boolean;
}

export type WarmStatus = 'stored' | 'cached' | 'not-remote' | 'failed';

export interface WarmResult {
  readonly status: WarmStatus;
  readonly key?: string;
  readonly sourceUrl?: string;
  /** Why each attempt failed, for showing to an admin. */
  readonly errors?: readonly string[];
  /** On failure: an older cached copy exists and was left untouched, so it is still served. */
  readonly keptStale?: boolean;
  /** What was repaired in a stored SVG, when it needed cleaning. */
  readonly cleaned?: readonly string[];
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Server-side grab-and-cache for remote image icons. `warm()` fetches an icon once and stores it;
 * `get()` only reads the store, so a public icon route built on it can never be used to make the
 * server fetch arbitrary URLs.
 */
export class IconFetcher {
  private readonly store: IconStore;
  private readonly policy: HostPolicy;
  private readonly fetchFn: FetchLike;
  private readonly timeoutMs: number;
  private readonly maxBytes: number;
  private readonly maxHtmlBytes: number;
  private readonly maxRedirects: number;
  private readonly maxAgeMs: number;
  private readonly userAgent: string;
  private readonly cleanSvgJunk: boolean;
  private readonly inFlight = new Map<string, Promise<WarmResult>>();

  public constructor(options: IconFetcherOptions) {
    this.store = options.store;
    this.policy = options.lookup === undefined ? new HostPolicy(options.hosts) : new HostPolicy(options.hosts, options.lookup);
    this.fetchFn = options.fetch ?? ((url: string, init: RequestInit): Promise<Response> => fetch(url, init));
    this.timeoutMs = IconFetcher.positive(options.timeoutMs ?? 8000, 'timeoutMs');
    this.maxBytes = IconFetcher.positive(options.maxBytes ?? 1024 * 1024, 'maxBytes');
    this.maxHtmlBytes = IconFetcher.positive(options.maxHtmlBytes ?? 512 * 1024, 'maxHtmlBytes');
    this.maxRedirects = options.maxRedirects ?? 3;
    this.maxAgeMs = options.maxAgeMs ?? 7 * DAY_MS;
    this.userAgent = options.userAgent ?? 'diademwom-icon-resolver';
    this.cleanSvgJunk = options.cleanSvgJunk !== false;
  }

  /** Reads a cached icon. Never touches the network. Invalid keys return null. */
  public async get(key: string): Promise<StoredIcon | null> {
    if (!isValidCacheKey(key)) return null;
    return this.store.get(key);
  }

  /**
   * Fetches and stores a resolved icon if it is remote and not freshly cached. Call this when an
   * admin saves an icon, and on a schedule to refresh. Never throws for network or content errors.
   */
  public warm(icon: ResolvedIcon, options: { readonly force?: boolean } = {}): Promise<WarmResult> {
    if (icon.kind !== 'image' || icon.remote === undefined) return Promise.resolve({ status: 'not-remote' });
    const remote = icon.remote;
    if (!isValidCacheKey(remote.key)) return Promise.resolve({ status: 'failed', key: remote.key, errors: ['Invalid cache key'] });
    const running = this.inFlight.get(remote.key);
    if (running !== undefined) return running;
    const task = this.warmRemote(remote, options.force === true).finally(() => {
      this.inFlight.delete(remote.key);
    });
    this.inFlight.set(remote.key, task);
    return task;
  }

  private async warmRemote(remote: RemoteSource, force: boolean): Promise<WarmResult> {
    const existing = await this.store.get(remote.key);
    if (!force && existing !== null && Date.now() - existing.fetchedAt < this.maxAgeMs) {
      return { status: 'cached', key: remote.key, sourceUrl: existing.sourceUrl };
    }
    const errors: string[] = [];
    const candidates = [...(await this.discover(remote, errors)), ...remote.sources];
    for (const candidate of [...new Set(candidates)]) {
      const fetched = await this.fetchImage(candidate, errors);
      if (fetched === null) continue;
      // Only a fully fetched, validated icon replaces the cached copy; failures never touch the store.
      await this.store.put(remote.key, fetched.icon);
      const stored = { status: 'stored', key: remote.key, sourceUrl: fetched.icon.sourceUrl } as const;
      return fetched.cleaned.length === 0 ? stored : { ...stored, cleaned: fetched.cleaned };
    }
    return { status: 'failed', key: remote.key, errors, keptStale: existing !== null };
  }

  private async discover(remote: RemoteSource, errors: string[]): Promise<string[]> {
    if (remote.discoverFrom === undefined) return [];
    const response = await this.request(remote.discoverFrom, 'text/html,application/xhtml+xml', errors);
    if (response === null) return [];
    const type = response.response.headers.get('content-type') ?? '';
    if (!/^(?:text\/html|application\/xhtml\+xml)/iu.test(type)) {
      await response.response.body?.cancel();
      return [];
    }
    let bytes: Uint8Array | null;
    try {
      bytes = await IconFetcher.readLimited(response.response, this.maxHtmlBytes, true);
    } catch (error) {
      errors.push(`${remote.discoverFrom}: ${IconFetcher.describe(error)}`);
      return [];
    }
    if (bytes === null) return [];
    return discoverIconLinks(new TextDecoder().decode(bytes), response.url);
  }

  private async fetchImage(url: string, errors: string[]): Promise<{ readonly icon: StoredIcon; readonly cleaned: readonly string[] } | null> {
    const result = await this.request(url, 'image/*', errors);
    if (result === null) return null;
    let bytes: Uint8Array | null;
    try {
      bytes = await IconFetcher.readLimited(result.response, this.maxBytes, false);
    } catch (error) {
      errors.push(`${url}: ${IconFetcher.describe(error)}`);
      return null;
    }
    if (bytes === null) {
      errors.push(`${url}: larger than ${String(this.maxBytes)} bytes`);
      return null;
    }
    const contentType = sniffImageType(bytes);
    if (contentType === null) {
      errors.push(`${url}: not an image`);
      return null;
    }
    let body: Uint8Array = bytes;
    let cleaned: readonly string[] = [];
    if (contentType === 'image/svg+xml') {
      if (this.cleanSvgJunk) {
        const prepared = prepareSvg(bytes);
        if (!prepared.ok) {
          errors.push(`${url}: SVG contains active content (${prepared.reason})`);
          return null;
        }
        body = prepared.bytes;
        cleaned = prepared.cleaned;
      } else {
        const problem = findSvgActiveContent(bytes);
        if (problem !== null) {
          errors.push(`${url}: SVG contains active content (${problem})`);
          return null;
        }
      }
    }
    return { icon: { contentType, body, sourceUrl: result.url.href, fetchedAt: Date.now() }, cleaned };
  }

  /** GET with manual redirects; every hop is checked against UrlGuard and the host policy. */
  private async request(start: string, accept: string, errors: string[]): Promise<{ readonly response: Response; readonly url: URL } | null> {
    let current = start;
    for (let hop = 0; hop <= this.maxRedirects; hop += 1) {
      const url = UrlGuard.parseHttpUrl(current);
      if (url === null) {
        errors.push(`${current}: unsafe URL`);
        return null;
      }
      const denied = await this.policy.check(url);
      if (denied !== null) {
        errors.push(`${url.href}: ${denied}`);
        return null;
      }
      let response: Response;
      try {
        response = await this.fetchFn(url.href, {
          method: 'GET',
          redirect: 'manual',
          credentials: 'omit',
          headers: { accept, 'user-agent': this.userAgent },
          signal: AbortSignal.timeout(this.timeoutMs),
        });
      } catch (error) {
        errors.push(`${url.href}: ${IconFetcher.describe(error)}`);
        return null;
      }
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        await response.body?.cancel();
        if (location === null) {
          errors.push(`${url.href}: redirect without location`);
          return null;
        }
        current = new URL(location, url).href;
        continue;
      }
      if (response.status !== 200) {
        await response.body?.cancel();
        errors.push(`${url.href}: HTTP ${String(response.status)}`);
        return null;
      }
      return { response, url };
    }
    errors.push(`${start}: too many redirects`);
    return null;
  }

  /** Reads at most `max` bytes. Returns null if larger, or the truncated prefix when `truncate` is set. */
  private static async readLimited(response: Response, max: number, truncate: boolean): Promise<Uint8Array | null> {
    const declared = Number(response.headers.get('content-length') ?? '0');
    if (!truncate && declared > max) {
      await response.body?.cancel();
      return null;
    }
    if (response.body === null) return new Uint8Array(0);
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > max) {
        await reader.cancel();
        if (!truncate) return null;
        chunks.push(value.subarray(0, value.byteLength - (total - max)));
        total = max;
        break;
      }
      chunks.push(value);
    }
    const body = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      body.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return body;
  }

  private static describe(error: unknown): string {
    return error instanceof Error ? error.message : 'request failed';
  }

  private static positive(value: number, name: string): number {
    if (!Number.isFinite(value) || value <= 0) throw new ConfigurationError(`${name} must be a positive number`);
    return value;
  }
}

/**
 * Headers for serving a cached icon. The CSP sandbox stops scripts inside a fetched SVG from
 * running even if someone opens the icon URL directly.
 */
export function iconResponseHeaders(icon: StoredIcon, maxAgeSeconds = 86_400): Record<string, string> {
  return {
    'content-type': icon.contentType,
    'content-length': String(icon.body.byteLength),
    'cache-control': `public, max-age=${String(maxAgeSeconds)}`,
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox",
    'x-content-type-options': 'nosniff',
    'cross-origin-resource-policy': 'same-origin',
  };
}
