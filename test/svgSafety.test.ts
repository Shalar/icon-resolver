import { describe, expect, it } from 'vitest';
import { IconResolver } from '../src/IconResolver.js';
import { DashboardIconsProvider } from '../src/providers/SlugImageProvider.js';
import { IconFetcher, MemoryIconStore, findSvgActiveContent, type FetchLike } from '../src/server/index.js';

const encode = (text: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(text);
const svg = (inner: string, attributes = ''): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 24 24"${attributes}>${inner}</svg>`;

describe('findSvgActiveContent: real icon markup passes', () => {
  it.each([
    ['plain path (mdi style)', svg('<path d="M12 2L2 22h20z"/>')],
    ['xml declaration, comment, doctype', `<?xml version="1.0" encoding="UTF-8"?>\n<!-- Generator: Sketch -->\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">${svg('<circle r="4"/>')}`],
    ['Illustrator namespace entities', `<?xml version="1.0" encoding="utf-8"?><!DOCTYPE svg [\n<!ENTITY ns_flows "http://ns.adobe.com/Flows/1.0/">\n<!ENTITY ns_svg "http://www.w3.org/2000/svg">\n]>${svg('<path d="M0 0"/>')}`],
    ['gradients, masks and internal url(#id)', svg('<defs><linearGradient id="g"><stop offset="0" stop-color="#f80"/></linearGradient><mask id="m"><rect width="24" height="24" fill="#fff"/></mask></defs><rect fill="url(#g)" mask="url(\'#m\')" style="fill:url(&quot;#g&quot;)"/>')],
    ['internal <use> references', svg('<symbol id="s"><path d="M0 0"/></symbol><use href="#s"/><use xlink:href="#s"/>')],
    ['embedded raster image', svg('<image width="24" height="24" xlink:href="data:image/png;base64,iVBORw0KGgo="/>')],
    ['inline style element', svg('<style>.a{fill:#fff;opacity:.5}</style><path class="a" d="M0 0"/>')],
    ['Inkscape metadata', svg('<metadata><rdf:RDF><cc:Work><dc:format>image/svg+xml</dc:format><cc:license rdf:resource="http://creativecommons.org/licenses/by/4.0/"/></cc:Work></rdf:RDF></metadata><sodipodi:namedview pagecolor="#fff" inkscape:zoom="1"/><path d="M0 0"/>', ' xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd"')],
    ['text that mentions words like "one" and "online"', svg('<title>Online status icon</title><text font-family="Montserrat">one</text>')],
    ['UTF-8 BOM', `\ufeff${svg('<path d="M0 0"/>')}`],
    ['clean nested SVG in a filter', svg(`<filter id="f"><feImage href="data:image/svg+xml;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg"><circle r="2"/></svg>')}"/></filter>`)],
    ['embedded web font', svg('<style>@font-face{font-family:x;src:url(data:font/woff2;base64,d09GMgABAAAAAA==)}</style><text font-family="x">A</text>')],
  ])('%s', (_name, markup) => {
    expect(findSvgActiveContent(encode(markup))).toBeNull();
  });
});

describe('findSvgActiveContent: active content is rejected', () => {
  it.each([
    ['script element', svg('<script>alert(1)</script>'), '<script> element'],
    ['empty script element', svg('<script xmlns=""/>'), '<script> element'],
    ['uppercase script', svg('<SCRIPT>alert(1)</SCRIPT>'), '<script> element'],
    ['namespaced script', svg('<x:script xmlns:x="http://www.w3.org/2000/svg">alert(1)</x:script>'), '<script> element'],
    ['XHTML script', svg('<html:script xmlns:html="http://www.w3.org/1999/xhtml">alert(1)</html:script>'), '<script> element'],
    ['script in CDATA', svg('<script><![CDATA[alert(1)]]></script>'), '<script> element'],
    ['foreignObject with HTML', svg('<foreignObject><body xmlns="http://www.w3.org/1999/xhtml"><img src="x" onerror="alert(1)"/></body></foreignObject>'), '<foreignobject> element'],
    ['iframe', svg('<iframe src="https://evil.example"/>'), '<iframe> element'],
    ['embed / object', svg('<embed src="x.swf"/>'), '<embed> element'],
    ['onload on root', svg('<path/>', ' onload="alert(1)"'), 'onload attribute'],
    ['onload after slash', '<svg/onload=alert(1)>', 'onload attribute'],
    ['onclick on element', svg('<rect onclick="alert(1)"/>'), 'onclick attribute'],
    ['handler with spacing', svg('<rect onmouseover = "alert(1)"/>'), 'onmouseover attribute'],
    ['javascript: link', svg('<a href="javascript:alert(1)"><path/></a>'), 'javascript: URL'],
    ['xlink javascript: link', svg('<a xlink:href="javascript:alert(1)"><path/></a>'), 'javascript: URL'],
    ['entity-encoded javascript:', svg('<a href="&#106;avascript:alert(1)"><path/></a>'), 'javascript: URL'],
    ['hex-encoded with tab', svg('<a href="java&#x09;script&#x3A;alert(1)"><path/></a>'), 'javascript: URL'],
    ['double-encoded', svg('<a href="&amp;#106;avascript:alert(1)"><path/></a>'), 'javascript: URL'],
    ['named-entity colon', svg('<a href="javascript&colon;alert(1)"><path/></a>'), 'javascript: URL'],
    ['vbscript:', svg('<a href="vbscript:msgbox(1)"><path/></a>'), 'vbscript: URL'],
    ['encoded markup in text', svg('<text>&#60;script&#62;alert(1)&#60;/script&#62;</text>'), '<script> element'],
    ['set animation to javascript:', svg('<a><set attributeName="href" to="javascript:alert(1)"/></a>'), 'animated link or handler'],
    ['animate onload', svg('<animate attributeName="onload" values="alert(1)"/>'), 'animated link or handler'],
    ['xlink:href animation', svg('<a><animate attributeName="xlink:href" values="https://evil.example"/></a>'), 'animated link or handler'],
    ['data:text/html link', svg('<a href="data:text/html,<script>alert(1)</script>"><path/></a>'), '<script> element'],
    ['nested SVG with a script', svg(`<image href="data:image/svg+xml;base64,${btoa('<svg><script>alert(1)</script></svg>')}"/>`), 'nested SVG: <script> element'],
    ['nested SVG, URL-encoded handler', svg(`<image href="data:image/svg+xml,${encodeURIComponent('<svg onload="x()"/>')}"/>`), 'nested SVG: onload attribute'],
    ['non-image data: link', svg('<image href="data:application/octet-stream;base64,AAAA"/>'), 'data:application/octet-stream URL'],
    ['external image', svg('<image href="https://evil.example/track.png"/>'), 'external reference'],
    ['protocol-relative use', svg('<use href="//evil.example/sprite.svg#a"/>'), 'external reference'],
    ['relative file reference', svg('<use href="other.svg#a"/>'), 'external reference'],
    ['external CSS url()', svg('<style>@font-face{src:url(https://evil.example/f.woff2)}</style>'), 'external CSS url()'],
    ['CSS @import', svg('<style>@import "https://evil.example/x.css";</style>'), 'CSS @import'],
    ['CSS expression()', svg('<rect style="width:expression(alert(1))"/>'), 'CSS expression()'],
    ['xml-stylesheet (XSLT)', `<?xml-stylesheet type="text/xsl" href="https://evil.example/x.xsl"?>${svg('')}`, 'xml-stylesheet instruction'],
    ['entity hiding markup', `<!DOCTYPE svg [<!ENTITY x "&#60;script&#62;alert(1)&#60;/script&#62;">]>${svg('&x;')}`, 'entity declaration'],
    ['external entity (XXE)', `<!DOCTYPE svg [<!ENTITY x SYSTEM "file:///etc/passwd">]>${svg('&x;')}`, 'entity declaration'],
    ['parameter entity', `<!DOCTYPE svg [<!ENTITY % p "x">]>${svg('')}`, 'entity declaration'],
    ['entity expansion bomb', `<!DOCTYPE svg [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;&a;">]>${svg('&b;')}`, 'entity declaration'],
    ['too many entities', `<!DOCTYPE svg [${Array.from({ length: 25 }, (_, i) => `<!ENTITY e${String(i)} "x">`).join('')}]>${svg('')}`, 'too many entity declarations'],
    ['non-UTF-8 encoding declared', `<?xml version="1.0" encoding="UTF-7"?>${svg('+ADw-script+AD4-')}`, 'unsupported encoding "UTF-7"'],
  ])('%s', (_name, markup, reason) => {
    expect(findSvgActiveContent(encode(markup))).toBe(reason);
  });

  it('rejects invalid UTF-8', () => {
    const bytes = new Uint8Array([...encode('<svg xmlns="http://www.w3.org/2000/svg">'), 0xc0, 0xbc, ...encode('script></svg>')]);
    expect(findSvgActiveContent(bytes)).toBe('not valid UTF-8');
  });
});

describe('IconFetcher rejects active SVGs', () => {
  const resolver = new IconResolver({ providers: [new DashboardIconsProvider()] });
  const base = 'https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons';
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7]);
  const routes = (svgBody: string): FetchLike => (url) => Promise.resolve(
    url.endsWith('.svg')
      ? new Response(encode(svgBody), { headers: { 'content-type': 'image/svg+xml' } })
      : url.endsWith('.png') ? new Response(PNG) : new Response('', { status: 404 }),
  );

  it('falls back to the PNG source and says why', async () => {
    const fetcher = new IconFetcher({ store: new MemoryIconStore(), fetch: routes(svg('<script>alert(1)</script>')) });
    const result = await fetcher.warm(resolver.resolve('hl-evil'));
    expect(result).toMatchObject({ status: 'stored', sourceUrl: `${base}/png/evil.png` });
    expect((await fetcher.get('hl/evil'))?.contentType).toBe('image/png');
  });

  it('fails, keeping any older copy, when every source is active', async () => {
    const store = new MemoryIconStore();
    const old = { contentType: 'image/png', body: PNG, sourceUrl: 'old', fetchedAt: 0 };
    await store.put('hl/evil', old);
    const fetcher = new IconFetcher({ store, fetch: (url: string): Promise<Response> => Promise.resolve(new Response(encode(svg('<path/>', ' onload="x()"')), { headers: { 'x-url': url } })) });
    const result = await fetcher.warm(resolver.resolve('hl-evil'), { force: true });
    expect(result).toMatchObject({ status: 'failed', keptStale: true });
    expect(result.errors?.[0]).toBe(`${base}/svg/evil.svg: SVG contains active content (onload attribute)`);
    expect(await store.get('hl/evil')).toEqual(old);
  });

  it('stores clean SVGs as before', async () => {
    const fetcher = new IconFetcher({ store: new MemoryIconStore(), fetch: routes(svg('<path d="M0 0"/>')) });
    expect(await fetcher.warm(resolver.resolve('hl-ok'))).toMatchObject({ status: 'stored', sourceUrl: `${base}/svg/ok.svg` });
  });
});
