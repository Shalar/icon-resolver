import { ConfigurationError } from '../errors.js';

export interface UrlGuardOptions {
  /** Exact hostnames, or `*.example.com` to allow subdomains. Empty or absent means any host. */
  readonly allowedHosts?: readonly string[];
}

const MAX_URL_LENGTH = 2048;
const HOST_RULE = /^(?:\*\.)?[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/;
const HOSTNAME = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$|^\[[0-9a-f:.]+\]$/;

/**
 * Validates absolute http(s) URLs: rejects every other scheme (javascript:, data:, file:, ...),
 * embedded credentials, malformed input, and hosts outside an optional allowlist.
 */
export class UrlGuard {
  private readonly allowedHosts: readonly string[];

  public constructor(options: UrlGuardOptions = {}) {
    const hosts = (options.allowedHosts ?? []).map((host) => host.trim().toLowerCase());
    for (const host of hosts) {
      if (!HOST_RULE.test(host)) {
        throw new ConfigurationError(`Invalid allowed host rule: "${host}"`);
      }
    }
    this.allowedHosts = hosts;
  }

  /** Returns the normalized URL if safe, otherwise null. */
  public check(value: string): URL | null {
    const url = UrlGuard.parseHttpUrl(value);
    if (url === null) return null;
    return this.isHostAllowed(url.hostname) ? url : null;
  }

  /** Parses an absolute http(s) URL with no credentials, or returns null. */
  public static parseHttpUrl(value: string): URL | null {
    if (value.length === 0 || value.length > MAX_URL_LENGTH) return null;
    // Reject whitespace and control characters outright instead of letting URL() normalize them.
    if (/[\s\u0000-\u001f\u007f\\]/u.test(value)) return null;
    if (!/^https?:\/\//i.test(value)) return null;
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      return null;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (url.username !== '' || url.password !== '') return null;
    if (!HOSTNAME.test(url.hostname)) return null;
    return url;
  }

  private isHostAllowed(hostname: string): boolean {
    if (this.allowedHosts.length === 0) return true;
    return this.allowedHosts.some((rule) =>
      rule.startsWith('*.') ? hostname.endsWith(rule.slice(1)) : hostname === rule,
    );
  }
}

/**
 * Validates a URL or root-relative path supplied by app code (custom: callbacks, mirror base URLs).
 * Allows `https://...`, `http://...` and `/path`, never `//host`, `javascript:`, `data:` and the like.
 */
export function isSafeAppUrl(value: string): boolean {
  if (value.startsWith('/')) {
    if (value.startsWith('//') || value.length > MAX_URL_LENGTH) return false;
    if (/[\s\u0000-\u001f\u007f\\]/u.test(value)) return false;
    return !(value.split(/[?#]/u)[0] ?? '').split('/').some((segment) => segment === '..' || segment === '.');
  }
  return UrlGuard.parseHttpUrl(value) !== null;
}

/** Validates a base URL from configuration, returning it without a trailing slash. */
export function normalizeBaseUrl(value: string, optionName: string): string {
  const trimmed = value.trim().replace(/\/+$/u, '');
  if (!isSafeAppUrl(trimmed === '' ? '/' : trimmed)) {
    throw new ConfigurationError(`${optionName} must be an http(s) URL or a root-relative path, got "${value}"`);
  }
  return trimmed;
}
