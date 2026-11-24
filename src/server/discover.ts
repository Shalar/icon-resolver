/**
 * Extracts icon URLs from `<link rel="icon">`-style tags, best first: SVG, then `sizes="any"`,
 * then the largest declared size. Only http(s) URLs are returned.
 */
export function discoverIconLinks(html: string, pageUrl: URL, limit = 5): string[] {
  const found: { readonly url: string; readonly score: number }[] = [];
  const head = html.slice(0, 512 * 1024);
  for (const tag of head.match(/<link\b[^>]*>/giu) ?? []) {
    const attributes = parseAttributes(tag);
    const rel = (attributes.get('rel') ?? '').toLowerCase().split(/\s+/u);
    const href = attributes.get('href');
    if (href === undefined || !(rel.includes('icon') || rel.includes('apple-touch-icon'))) continue;
    let url: URL;
    try {
      url = new URL(decodeEntities(href.trim()), pageUrl);
    } catch {
      continue;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') continue;
    found.push({ url: url.href, score: score(attributes, url, rel.includes('apple-touch-icon')) });
  }
  const unique = new Map<string, number>();
  for (const entry of found) unique.set(entry.url, Math.max(entry.score, unique.get(entry.url) ?? -1));
  return [...unique.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([url]) => url);
}

function score(attributes: ReadonlyMap<string, string>, url: URL, appleTouch: boolean): number {
  const type = (attributes.get('type') ?? '').toLowerCase();
  if (type === 'image/svg+xml' || url.pathname.toLowerCase().endsWith('.svg')) return 10_000;
  const sizes = (attributes.get('sizes') ?? '').toLowerCase();
  if (sizes === 'any') return 9_000;
  const largest = Math.max(0, ...[...sizes.matchAll(/(\d+)x\d+/gu)].map((match) => Number(match[1])));
  return largest > 0 ? largest : appleTouch ? 180 : 16;
}

function parseAttributes(tag: string): Map<string, string> {
  const attributes = new Map<string, string>();
  for (const match of tag.matchAll(/([a-z-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/giu)) {
    const name = match[1]?.toLowerCase();
    if (name !== undefined && !attributes.has(name)) attributes.set(name, match[2] ?? match[3] ?? match[4] ?? '');
  }
  return attributes;
}

function decodeEntities(value: string): string {
  return value.replace(/&amp;/gu, '&').replace(/&#x2f;/giu, '/').replace(/&#47;/gu, '/');
}
