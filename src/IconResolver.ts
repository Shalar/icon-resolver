import { BUILTIN_FALLBACK_ICON } from './builtinIcon.js';
import { looksLikeKnownForm } from './dashyForms.js';
import { ConfigurationError } from './errors.js';
import { isFailure } from './failure.js';
import { isSafeAppUrl } from './safety/urlGuard.js';
import { isValidCacheKey } from './cacheKey.js';
import type {
  FailureReason,
  IconContext,
  IconExplanation,
  IconProvider,
  IconResolverOptions,
  ResolvedIcon,
} from './types.js';

const DEFAULT_MAX_LENGTH = 256;
const NONE: ResolvedIcon = Object.freeze({ kind: 'none' });
const EMPTY_CONTEXT: IconContext = Object.freeze({});

interface Attempt {
  readonly icon?: ResolvedIcon;
  readonly provider?: string;
  readonly reason: FailureReason;
  readonly message?: string;
}

/**
 * Turns an icon string into a typed description of what to render.
 * Synchronous and offline: providers that need data load it before construction.
 */
export class IconResolver {
  private readonly providers: readonly IconProvider[];
  private readonly fallback: string | undefined;
  private readonly maxLength: number;
  private readonly cacheUrl: ((key: string) => string) | undefined;

  public constructor(options: IconResolverOptions) {
    const candidate: unknown = options.providers;
    if (!Array.isArray(candidate)) {
      throw new ConfigurationError('options.providers must be an array of IconProvider instances');
    }
    const names = new Set<string>();
    for (const provider of options.providers) {
      if (typeof provider.name !== 'string' || typeof provider.matches !== 'function' || typeof provider.resolve !== 'function') {
        throw new ConfigurationError('Every provider must have a name, matches() and resolve()');
      }
      if (names.has(provider.name)) {
        throw new ConfigurationError(`Duplicate provider name "${provider.name}"`);
      }
      names.add(provider.name);
    }
    const maxLength = options.maxLength ?? DEFAULT_MAX_LENGTH;
    if (!Number.isInteger(maxLength) || maxLength < 1) {
      throw new ConfigurationError('options.maxLength must be a positive integer');
    }
    this.providers = [...options.providers];
    this.fallback = options.fallback;
    this.maxLength = maxLength;
    if (options.cacheUrl !== undefined && typeof options.cacheUrl !== 'function') {
      throw new ConfigurationError('options.cacheUrl must be a function');
    }
    this.cacheUrl = options.cacheUrl;
  }

  /** Names of the enabled providers, in the order they are tried. */
  public get providerNames(): readonly string[] {
    return this.providers.map((provider) => provider.name);
  }

  /** Resolves a value to an icon; never throws and never returns null. */
  public resolve(value: string | null | undefined, context?: IconContext): ResolvedIcon {
    return this.explain(value, context).icon;
  }

  /** Like resolve(), but also reports which provider answered and why a fallback was used. */
  public explain(value: string | null | undefined, context: IconContext = EMPTY_CONTEXT): IconExplanation {
    const trimmed = typeof value === 'string' ? value.trim() : '';
    if (trimmed === '') {
      return { icon: NONE, provider: 'none', usedFallback: false };
    }
    if (trimmed.length > this.maxLength) {
      return this.useFallback(context, { reason: 'too-long', message: `Longer than ${String(this.maxLength)} characters` });
    }
    const attempt = this.attempt(trimmed, context);
    if (attempt.icon !== undefined && attempt.provider !== undefined) {
      return { icon: this.applyCache(attempt.icon), provider: attempt.provider, usedFallback: false };
    }
    return this.useFallback(context, attempt);
  }

  private attempt(value: string, context: IconContext): Attempt {
    let firstFailure: Attempt | undefined;
    for (const provider of this.providers) {
      let matched = false;
      let result: ReturnType<IconProvider['resolve']>;
      try {
        matched = provider.matches(value);
        if (!matched) continue;
        result = provider.resolve(value, context);
      } catch {
        result = { kind: 'failure', reason: 'unknown-icon', message: `Provider "${provider.name}" threw` };
      }
      if (result !== null && !isFailure(result)) {
        return { icon: result, provider: provider.name, reason: 'unknown-icon' };
      }
      firstFailure ??= result === null
        ? { reason: 'unknown-icon', message: `Not found by provider "${provider.name}"` }
        : result.message === undefined
          ? { reason: result.reason }
          : { reason: result.reason, message: result.message };
    }
    if (firstFailure !== undefined) return firstFailure;
    return looksLikeKnownForm(value)
      ? { reason: 'provider-disabled', message: 'No enabled provider handles this icon type' }
      : { reason: 'unrecognized', message: 'Not a recognized icon string' };
  }

  private useFallback(context: IconContext, cause: Attempt): IconExplanation {
    const base = cause.message === undefined
      ? { usedFallback: true, reason: cause.reason }
      : { usedFallback: true, reason: cause.reason, message: cause.message };
    const fallback = this.fallback?.trim() ?? '';
    if (fallback !== '' && fallback.length <= this.maxLength) {
      const attempt = this.attempt(fallback, context);
      if (attempt.icon !== undefined && attempt.provider !== undefined) {
        return { ...base, icon: this.applyCache(attempt.icon), provider: attempt.provider };
      }
    }
    return { ...base, icon: BUILTIN_FALLBACK_ICON, provider: 'builtin' };
  }

  /** Points remote images at the app's cache route when `cacheUrl` is configured. */
  private applyCache(icon: ResolvedIcon): ResolvedIcon {
    if (this.cacheUrl === undefined || icon.kind !== 'image' || icon.remote === undefined) return icon;
    if (!isValidCacheKey(icon.remote.key)) return icon;
    let src: string;
    try {
      src = this.cacheUrl(icon.remote.key);
    } catch {
      return icon;
    }
    if (!isSafeAppUrl(src)) return icon;
    return { kind: 'image', src, remote: icon.remote };
  }
}
