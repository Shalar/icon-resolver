import { describe, expect, it } from 'vitest';
import { IconResolver } from '../src/IconResolver.js';
import { DashboardIconsProvider } from '../src/providers/SlugImageProvider.js';
import { IconFetcher, MemoryIconStore, prepareSvg, type FetchLike } from '../src/server/index.js';

const encode = (text: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(text);
const decode = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);
const NS = 'xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"';
const svg = (inner: string, attributes = ''): string => `<svg ${NS} viewBox="0 0 24 24"${attributes}>${inner}</svg>`;
const PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const ILLUSTRATOR_FO = '<foreignObject requiredExtensions="http://ns.adobe.com/AdobeIllustrator/10.0/" x="0" y="0" width="1" height="1">\n\t<i:pgfRef xlink:href="#adobe_illustrator_pgf"/>\n</foreignObject>';

function cleaned(markup: string): { readonly text: string; readonly cleaned: readonly string[] } {
  const result = prepareSvg(encode(markup));
  if (!result.ok) throw new Error(`rejected: ${result.reason}`);
  return { text: decode(result.bytes), cleaned: result.cleaned };
}
function rejected(markup: string): string {
  const result = prepareSvg(encode(markup));
  if (result.ok) throw new Error(`accepted: ${decode(result.bytes)}`);
  return result.reason;
}

describe('prepareSvg leaves clean files alone', () => {
  it('returns the very same bytes with nothing cleaned', () => {
    const bytes = encode(`<?xml version="1.0"?><!-- Generator: Inkscape -->${svg('<path d="M0 0"/>')}`);
    const result = prepareSvg(bytes);
    expect(result).toEqual({ ok: true, bytes, cleaned: [] });
    if (result.ok) expect(result.bytes).toBe(bytes);
  });
});

describe('prepareSvg repairs export-tool leftovers', () => {
  it('removes empty <script> elements (exporters, browser extensions)', () => {
    for (const junk of ['<script xmlns=""/>', '<script id="bw-fido2-page-script"/>', '<script type="text/javascript"></script>', '<script>\n</script>']) {
      const result = cleaned(svg(`${junk}<path d="M0 0"/>`));
      expect(result.cleaned).toEqual(['removed empty <script>']);
      expect(result.text).not.toMatch(/script/i);
    }
  });

  it('removes Illustrator <foreignObject> placeholders, keeping the <switch> fallback', () => {
    const result = cleaned(svg(`<switch>${ILLUSTRATOR_FO}<g i:extraneous="self"><path d="M1 1"/></g></switch>`, ' xmlns:i="http://ns.adobe.com/AdobeIllustrator/10.0/"'));
    expect(result.cleaned).toEqual(['removed Illustrator <foreignObject> placeholder']);
    expect(result.text).toContain('<switch><g i:extraneous="self"><path d="M1 1"/></g></switch>');
    expect(cleaned(svg('<foreignObject requiredExtensions="http://ns.adobe.com/AdobeIllustrator/10.0/" width="1" height="1"> </foreignObject>')).cleaned)
      .toEqual(['removed Illustrator <foreignObject> placeholder']);
  });

  it('leaves Illustrator namespaced elements such as <a:...> intact (regression)', () => {
    const markup = svg(`${ILLUSTRATOR_FO}<a:midPointStop offset="0" style="stop-color:#fff"/><path d="M0 0" a:adobe-blending-mode="normal"/>`, ' xmlns:a="http://ns.adobe.com/AdobeSVGViewerExtensions/3.0/"');
    const result = cleaned(markup);
    expect(result.text).toContain('<a:midPointStop offset="0" style="stop-color:#fff"/>');
    expect(result.text).not.toContain('<g:');
  });

  it('removes <color-profile> with an embedded ICC profile', () => {
    const result = cleaned(svg('<defs><color-profile name="sRGB" xlink:href="data:application/vnd.iccprofile;base64,AAAMbExp"/></defs><path d="M0 0"/>'));
    expect(result.cleaned).toEqual(['removed <color-profile>']);
    expect(result.text).toContain('<defs></defs>');
  });

  it('converts ISO-8859-1 files to UTF-8, characters included', () => {
    const latin1 = Uint8Array.from(`<?xml version="1.0" encoding="iso-8859-1"?>${svg('<title>Café</title><path d="M0 0"/>')}`, (char) => char.charCodeAt(0));
    const result = prepareSvg(latin1);
    expect(result.ok && result.cleaned).toEqual(['converted encoding to UTF-8']);
    expect(result.ok && decode(result.bytes)).toContain('encoding="UTF-8"');
    expect(result.ok && decode(result.bytes)).toContain('<title>Café</title>');
  });

  it('removes comments when they hide leftovers', () => {
    const result = cleaned(svg('<!-- <image xlink:href="orig.png"/> --><path d="M0 0"/>'));
    expect(result.cleaned).toEqual(['removed comments']);
    expect(result.text).not.toContain('orig.png');
  });

  it('unwraps plain web links into groups, keeping other attributes', () => {
    const result = cleaned(svg('<a xlink:href="http://example.org/" target="_blank" transform="scale(2)"><path d="M0 0"/></a>'));
    expect(result.cleaned).toEqual(['unwrapped <a> links']);
    expect(result.text).toContain('<g transform="scale(2)"><path d="M0 0"/></g>');
  });

  it('removes external <image> references but keeps embedded ones', () => {
    const result = cleaned(svg(`<image xlink:href="C6672D13.png" width="8" height="8"/><image href="data:image/png;base64,${PNG_BASE64}"/>`));
    expect(result.cleaned).toEqual(['removed external <image> references']);
    expect(result.text).not.toContain('C6672D13.png');
    expect(result.text).toContain('data:image/png;base64');
  });

  it('relabels mislabelled embedded rasters only when the bytes match', () => {
    const result = cleaned(svg(`<image xlink:href="data:img/png;base64,${PNG_BASE64}"/>`));
    expect(result.cleaned).toEqual(['fixed embedded image type']);
    expect(result.text).toContain(`data:image/png;base64,${PNG_BASE64}`);
    expect(rejected(svg(`<image xlink:href="data:img/png;base64,${btoa('<html><script>x</script>')}"/>`))).toContain('data:img/png URL');
  });

  it('removes @font-face rules that load remote fonts, keeping embedded ones', () => {
    const result = cleaned(svg('<style>@font-face{font-family:a;src:url("https://fonts.example/a.woff2")}@font-face{font-family:b;src:url(data:font/woff2;base64,AAAA)}.t{font-family:a}</style><text class="t">x</text>'));
    expect(result.cleaned).toEqual(['removed external @font-face rules']);
    expect(result.text).toContain('<style>@font-face{font-family:b;src:url(data:font/woff2;base64,AAAA)}.t{font-family:a}</style>');
  });

  it('reports several repairs together', () => {
    const result = cleaned(`<?xml version="1.0" encoding="iso-8859-1"?><!-- Generator: Adobe Illustrator -->${svg(`<script xmlns=""/>${ILLUSTRATOR_FO}<path d="M0 0"/>`)}`);
    expect(result.cleaned).toEqual(['converted encoding to UTF-8', 'removed comments', 'removed empty <script>', 'removed Illustrator <foreignObject> placeholder']);
  });
});

describe('prepareSvg never lets repairs produce something unsafe', () => {
  it.each([
    ['a script assembled by removing an inner empty script', svg('<scr<script/>ipt>alert(1)</script>')],
    ['a script assembled by removing a comment', svg('<scr<!-- x -->ipt>alert(1)</script>')],
    ['a script assembled by removing a color-profile', svg('<scr<color-profile/>ipt>alert(1)</script>')],
    ['a handler assembled by removing a comment', svg('<rect on<!-- -->load="alert(1)"/>')],
    ['javascript: assembled by removing a comment', svg('<a href="java<!-- -->script:alert(1)"><path/></a>')],
    ['an empty-looking script with src', svg('<script src="https://evil.example/x.js"/>')],
    ['a script with content', svg('<script>alert(1)</script>')],
    ['a script with an unexpected attribute', svg('<script defer=""/>')],
    ['a non-Illustrator foreignObject', svg('<foreignObject width="1" height="1"></foreignObject>')],
    ['an Illustrator foreignObject with HTML in it', svg('<foreignObject requiredExtensions="http://ns.adobe.com/AdobeIllustrator/10.0/"><div xmlns="http://www.w3.org/1999/xhtml">x</div></foreignObject>')],
    ['a javascript: link (not unwrapped)', svg('<a href="javascript:alert(1)"><path/></a>')],
    ['a data: link (not unwrapped)', svg('<a href="data:text/html,x"><path/></a>')],
    ['an external CSS url() outside @font-face', svg('<rect style="fill:url(https://evil.example/x.svg#p)"/>')],
    ['a declared UTF-7 encoding', `<?xml version="1.0" encoding="UTF-7"?>${svg('+ADw-script+AD4-')}`],
    ['an HTML document drawn in foreignObject', svg('<foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml">logo</div></foreignObject>')],
  ])('%s', (_name, markup) => {
    expect(rejected(markup)).not.toBe('');
  });
});

describe('IconFetcher with cleaning', () => {
  const resolver = new IconResolver({ providers: [new DashboardIconsProvider()] });
  const base = 'https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons';
  const serve = (body: string): FetchLike => (url: string): Promise<Response> =>
    Promise.resolve(url.endsWith('.svg') ? new Response(encode(body)) : new Response('', { status: 404 }));
  const junk = svg('<script xmlns=""/><path d="M0 0"/>');

  it('stores the cleaned SVG and reports what was cleaned', async () => {
    const store = new MemoryIconStore();
    const result = await new IconFetcher({ store, fetch: serve(junk) }).warm(resolver.resolve('hl-x'));
    expect(result).toEqual({ status: 'stored', key: 'hl/x', sourceUrl: `${base}/svg/x.svg`, cleaned: ['removed empty <script>'] });
    expect(decode((await store.get('hl/x'))?.body ?? new Uint8Array())).not.toContain('script');
  });

  it('stores clean SVGs byte for byte, with no cleaned field', async () => {
    const store = new MemoryIconStore();
    const body = svg('<path d="M0 0"/>');
    const result = await new IconFetcher({ store, fetch: serve(body) }).warm(resolver.resolve('hl-y'));
    expect(result).not.toHaveProperty('cleaned');
    expect(decode((await store.get('hl/y'))?.body ?? new Uint8Array())).toBe(body);
  });

  it('cleanSvgJunk: false rejects anything not already clean', async () => {
    const result = await new IconFetcher({ store: new MemoryIconStore(), fetch: serve(junk), cleanSvgJunk: false }).warm(resolver.resolve('hl-x'));
    expect(result.status).toBe('failed');
    expect(result.errors?.[0]).toContain('SVG contains active content (<script> element)');
  });

  it('explains both the original problem and what is left after cleaning', async () => {
    const result = await new IconFetcher({ store: new MemoryIconStore(), fetch: serve(svg('<script xmlns=""/><rect onclick="x()"/>')) }).warm(resolver.resolve('hl-z'));
    expect(result.errors?.[0]).toContain('<script> element; after cleaning: onclick attribute');
  });
});
