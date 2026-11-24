import { isIP } from 'node:net';
import { lookup as dnsLookup } from 'node:dns/promises';
import { ConfigurationError } from '../errors.js';

export interface HostPolicyOptions {
  /** Only these hosts (exact, or `*.example.com`). Empty or absent allows any host. */
  readonly allow?: readonly string[];
  /** Never these hosts (exact, or `*.example.com`). Checked before `allow`. */
  readonly deny?: readonly string[];
  /**
   * Refuse loopback, private, link-local and similar addresses, including hostnames that resolve
   * to them. Off by default because homelab services usually live on private addresses.
   */
  readonly blockPrivate?: boolean;
}

export type HostLookup = (hostname: string) => Promise<readonly string[]>;

const RULE = /^(?:\*\.)?[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/;

async function systemLookup(hostname: string): Promise<readonly string[]> {
  const results = await dnsLookup(hostname, { all: true, order: 'verbatim' });
  return results.map((entry) => entry.address);
}

/** Decides which hosts the server-side fetcher may contact. */
export class HostPolicy {
  private readonly allow: readonly string[];
  private readonly deny: readonly string[];
  private readonly blockPrivate: boolean;
  private readonly lookup: HostLookup;

  public constructor(options: HostPolicyOptions = {}, lookup: HostLookup = systemLookup) {
    this.allow = HostPolicy.rules(options.allow, 'allow');
    this.deny = HostPolicy.rules(options.deny, 'deny');
    this.blockPrivate = options.blockPrivate === true;
    this.lookup = lookup;
  }

  /** Returns null if allowed, or a reason. */
  public async check(url: URL): Promise<string | null> {
    const host = url.hostname.replace(/^\[|\]$/gu, '').toLowerCase();
    if (this.deny.some((rule) => HostPolicy.matches(rule, host))) return `Host ${host} is denied`;
    if (this.allow.length > 0 && !this.allow.some((rule) => HostPolicy.matches(rule, host))) return `Host ${host} is not allowed`;
    if (!this.blockPrivate) return null;
    let addresses: readonly string[];
    if (isIP(host) !== 0) {
      addresses = [host];
    } else {
      try {
        addresses = await this.lookup(host);
      } catch {
        return `Could not resolve ${host}`;
      }
    }
    return addresses.some(isPrivateAddress) ? `Host ${host} is a private address` : null;
  }

  private static matches(rule: string, host: string): boolean {
    return rule.startsWith('*.') ? host.endsWith(rule.slice(1)) : host === rule;
  }

  private static rules(list: readonly string[] | undefined, name: string): readonly string[] {
    const rules = (list ?? []).map((rule) => rule.trim().toLowerCase());
    for (const rule of rules) {
      if (!RULE.test(rule) && isIP(rule) === 0) throw new ConfigurationError(`Invalid ${name} host rule "${rule}"`);
    }
    return rules;
  }
}

/** True for loopback, private, link-local, CGNAT, unspecified and unique-local addresses. */
export function isPrivateAddress(address: string): boolean {
  const lower = address.toLowerCase();
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/u.exec(lower);
  if (mapped?.[1] !== undefined) return isPrivateAddress(mapped[1]);
  if (isIP(lower) === 4) {
    const [a = 0, b = 0] = lower.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254)
      || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224;
  }
  if (isIP(lower) === 6) {
    return lower === '::' || lower === '::1' || /^f[cd]/u.test(lower) || /^fe[89ab]/u.test(lower) || lower.startsWith('ff');
  }
  return true;
}
