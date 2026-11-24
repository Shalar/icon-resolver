import { describe, expect, it, vi } from 'vitest';
import { IconResolver } from '../src/IconResolver.js';
import { fontAwesomeLicenseFromEnv } from '../src/server/index.js';
import { FontAwesomeProvider, readFontAwesomeLicense, type LicenseFetch } from '../src/providers/FontAwesomeProvider.js';
import { networkCalls } from './networkGuard.js';

const KIT = '13014ae648';

function stubFetch(status: number): LicenseFetch & ReturnType<typeof vi.fn> {
  return vi.fn(() => Promise.resolve({ status }));
}

function resolverFor(provider: FontAwesomeProvider): IconResolver {
  return new IconResolver({ providers: [provider], fallback: 'fa-icons' });
}

describe('Font Awesome licence', () => {
  it('no licence: Free works, Pro falls back, no request', async () => {
    const fetch = stubFetch(200);
    const provider = await FontAwesomeProvider.create({ fetch });
    const resolver = resolverFor(provider);
    expect(provider.licenseStatus).toBe('missing');
    expect(fetch).not.toHaveBeenCalled();
    expect(resolver.resolve('fas fa-rocket')).toEqual({ kind: 'font', className: 'fas fa-rocket' });
    expect(resolver.resolve('fal fa-rocket')).toEqual({ kind: 'font', className: 'fas fa-icons' });
    expect(resolver.explain('fa-sharp fa-solid fa-rocket')).toMatchObject({ usedFallback: true, reason: 'license-required' });
  });

  it('malformed licence: Free only, no request', async () => {
    const fetch = stubFetch(200);
    const provider = await FontAwesomeProvider.create({ license: 'not-a-kit', fetch });
    expect(provider.licenseStatus).toBe('invalid');
    expect(provider.pro).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('rejected licence: Pro falls back', async () => {
    const provider = await FontAwesomeProvider.create({ license: KIT, fetch: stubFetch(403) });
    expect(provider.licenseStatus).toBe('invalid');
    expect(resolverFor(provider).explain('fad fa-rocket')).toMatchObject({ reason: 'license-required' });
  });

  it('unreachable licence check: Free only', async () => {
    const failing: LicenseFetch = () => Promise.reject(new Error('offline'));
    expect((await FontAwesomeProvider.create({ license: KIT, fetch: failing })).licenseStatus).toBe('unreachable');
    expect((await FontAwesomeProvider.create({ license: KIT, fetch: stubFetch(500) })).licenseStatus).toBe('unreachable');
    // With no fetch injected, the global (blocked in tests) is used and fails safely.
    expect((await FontAwesomeProvider.create({ license: KIT })).licenseStatus).toBe('unreachable');
  });

  it('valid licence: Pro classes are returned and the kit URL is exposed', async () => {
    const fetch = stubFetch(200);
    const provider = await FontAwesomeProvider.create({ license: ` ${KIT.toUpperCase()} `, fetch });
    expect(fetch).toHaveBeenCalledWith(`https://kit.fontawesome.com/${KIT}.js`, expect.objectContaining({ method: 'GET' }));
    expect(provider.licenseStatus).toBe('valid');
    expect(provider.kitScriptUrl).toBe(`https://kit.fontawesome.com/${KIT}.js`);
    const resolver = resolverFor(provider);
    expect(resolver.resolve('fal fa-rocket')).toEqual({ kind: 'font', className: 'fal fa-rocket' });
    expect(resolver.resolve('fa-sharp fa-solid fa-rocket')).toEqual({ kind: 'font', className: 'fa-sharp fa-solid fa-rocket' });
  });

  it('verify: false trusts a well-formed licence without a request', async () => {
    const fetch = stubFetch(403);
    const provider = await FontAwesomeProvider.create({ license: KIT, verify: false, fetch });
    expect(provider.pro).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('browser side can enable Pro from a server-validated flag', () => {
    expect(resolverFor(new FontAwesomeProvider({ pro: true })).resolve('fat fa-bolt')).toEqual({ kind: 'font', className: 'fat fa-bolt' });
  });

  it('resolve never makes a request, even with Pro enabled', async () => {
    const provider = await FontAwesomeProvider.create({ license: KIT, fetch: stubFetch(200) });
    resolverFor(provider).resolve('fal fa-rocket');
    expect(networkCalls).toEqual([]);
  });

  it('reads the licence from an environment record or process.env', () => {
    expect(readFontAwesomeLicense({ FONTAWESOME_LICENSE: ` ${KIT} ` })).toBe(KIT);
    expect(readFontAwesomeLicense({ VITE_FA: KIT }, 'VITE_FA')).toBe(KIT);
    expect(readFontAwesomeLicense({ FONTAWESOME_LICENSE: '  ' })).toBeUndefined();
    vi.stubEnv('FONTAWESOME_LICENSE', KIT);
    expect(fontAwesomeLicenseFromEnv()).toBe(KIT);
    vi.unstubAllEnvs();
  });
});
