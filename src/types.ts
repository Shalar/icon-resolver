/**
 * What an app should render for an icon string. Each variant is safe to render
 * with the matching primitive: `font` as a class attribute, `svg` inside an
 * `<svg viewBox>` element (body comes only from trusted packages or the local
 * generator), `image` through `<img src>`, and `text` as a text node.
 */
export type ResolvedIcon =
  | { readonly kind: 'font'; readonly className: string }
  | { readonly kind: 'svg'; readonly body: string; readonly viewBox: string }
  | {
      readonly kind: 'image';
      readonly src: string;
      readonly fallbackSrc?: string;
      /** Present when the image comes from another site and can be grabbed and cached by the `/server` fetcher. */
      readonly remote?: RemoteSource;
    }
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'none' };

/** Where a remote image can be fetched from, for grab-and-cache. */
export interface RemoteSource {
  /** Stable, URL-safe cache key: `<namespace>/<id>`, e.g. `hl/adguard-home` or `favicon/nas.lan_8443`. */
  readonly key: string;
  /** Candidate URLs to try, in order. */
  readonly sources: readonly string[];
  /** Page whose `<link rel="icon">` tags are tried before `sources` (favicons only). */
  readonly discoverFrom?: string;
}

export type ResolvedIconKind = ResolvedIcon['kind'];

/** Optional per-item details that some providers need. */
export interface IconContext {
  /** The item's link, used by `favicon`, `favicon-<api>` and as the default `generative` seed. */
  readonly url?: string;
  /** Explicit seed for `generative`; takes precedence over `url`. */
  readonly seed?: string;
}

/** Why a value did not resolve to its own icon. */
export type FailureReason =
  | 'unrecognized'
  | 'provider-disabled'
  | 'unknown-icon'
  | 'unsafe'
  | 'too-long'
  | 'missing-context'
  | 'license-required';

/** Returned by a provider that matched a value but cannot resolve it, to say why. */
export interface ProviderFailure {
  readonly kind: 'failure';
  readonly reason: FailureReason;
  readonly message?: string;
}

/** `null` is treated as `unknown-icon`. */
export type ProviderResult = ResolvedIcon | ProviderFailure | null;

export interface IconProvider {
  readonly name: string;
  matches(value: string): boolean;
  resolve(value: string, context: IconContext): ProviderResult;
}

export interface IconResolverOptions {
  /** Providers tried in order; the first that matches decides the result. */
  readonly providers: readonly IconProvider[];
  /** Icon string used when a value cannot be resolved. Falls back to a built-in icon if missing or invalid. */
  readonly fallback?: string;
  /**
   * Maps a remote image's cache key to the app's own icon route, e.g. ``(key) => `/icons/${key}` ``.
   * When set, remote images get `src` from this and no `fallbackSrc`, so browsers never contact
   * third parties; the `/server` IconFetcher fills the cache.
   */
  readonly cacheUrl?: (key: string) => string;
  /** Maximum accepted input length in characters. Defaults to 256. */
  readonly maxLength?: number;
}

/** Detailed result for admin interfaces that need to show why a fallback was used. */
export interface IconExplanation {
  readonly icon: ResolvedIcon;
  /** Name of the provider that produced `icon`, or `builtin`/`none`. */
  readonly provider: string;
  readonly usedFallback: boolean;
  /** Set when `usedFallback` is true. */
  readonly reason?: FailureReason;
  readonly message?: string;
}
