/**
 * SVG safety for cached and uploaded icons.
 *
 * `findSvgActiveContent` is the strict check: it finds anything that could run code or load
 * other resources when the file is opened as a document. `prepareSvg` adds narrow repairs for
 * leftovers that export tools commonly emit, then runs the strict check again on the result,
 * so a repair can never produce something the strict check would reject.
 */

const RASTER = 'image\\/(?:png|jpe?g|gif|webp|avif)';
const FONT = '(?:font\\/[a-z0-9.+-]+|application\\/(?:x-)?font-[a-z0-9.+-]+|application\\/vnd\\.ms-fontobject)';
const SAFE_DATA = new RegExp(`^data:(?:${RASTER}|${FONT})[;,]`, 'u');
const ACTIVE_ELEMENT = /<\s*\/?\s*(?:[a-z_][\w.-]*:)?(script|foreignobject|iframe|embed|object|handler|listener|applet|meta|link|base|frame|frameset)\b/iu;
const MAX_ENTITIES = 20;
const MAX_NESTING = 2;

/** Returns why an SVG is unsafe, or null. Never modifies anything. */
export function findSvgActiveContent(bytes: Uint8Array): string | null {
  const decoded = decodeSvg(bytes, false);
  return 'reason' in decoded ? decoded.reason : checkText(decoded.text, 0);
}

export type PreparedSvg =
  | { readonly ok: true; readonly bytes: Uint8Array; readonly cleaned: readonly string[] }
  | { readonly ok: false; readonly reason: string };

/**
 * Accepts an SVG as-is if it passes the strict check. Otherwise applies repairs for known
 * export-tool leftovers that don't change how the icon looks in `<img>` (which never runs
 * scripts or loads external resources), and accepts the result only if it passes the strict
 * check. `cleaned` lists what was repaired; empty means the original bytes are returned.
 */
export function prepareSvg(bytes: Uint8Array): PreparedSvg {
  const strict = findSvgActiveContent(bytes);
  if (strict === null) return { ok: true, bytes, cleaned: [] };

  const decoded = decodeSvg(bytes, true);
  if ('reason' in decoded) return { ok: false, reason: decoded.reason };
  const cleaned: string[] = decoded.converted ? ['converted encoding to UTF-8'] : [];
  let text = decoded.text;
  for (const repair of REPAIRS) {
    const next = repair.apply(text);
    if (next !== text) {
      cleaned.push(repair.label);
      text = next;
    }
  }
  const reason = checkText(text, 0);
  if (reason !== null) return { ok: false, reason: strict === reason ? strict : `${strict}; after cleaning: ${reason}` };
  return { ok: true, bytes: new TextEncoder().encode(text), cleaned };
}

interface Repair {
  readonly label: string;
  apply(text: string): string;
}

const ADOBE_EXTENSION = /requiredExtensions\s*=\s*["']http:\/\/ns\.adobe\.com\/AdobeIllustrator\/10\.0\/?["']/iu;

const REPAIRS: readonly Repair[] = [
  {
    // Comments never render; exporters leave old markup (including links) in them.
    label: 'removed comments',
    apply: (text) => text.replace(/<!--[\s\S]*?-->/gu, ''),
  },
  {
    // <script/> or <script></script> with no src and no content (exporters, browser extensions).
    label: 'removed empty <script>',
    apply: (text) => text.replace(
      /<script((?:\s+(?:xmlns(?::[\w.-]+)?|id|type)\s*=\s*(?:"[^"<>]*"|'[^'<>]*'))*)\s*(?:\/>|>\s*<\/script\s*>)/giu,
      '',
    ),
  },
  {
    // Illustrator's private-data placeholder: never rendered by browsers.
    label: 'removed Illustrator <foreignObject> placeholder',
    apply: (text) => text.replace(
      /<foreignObject((?:\s[^<>]*)?)(?:\/>|>\s*(?:<i:(?:aipgfRef|pgfRef)\s+xlink:href\s*=\s*["']#[\w-]+["']\s*(?:\/>|>\s*<\/i:(?:aipgfRef|pgfRef)\s*>)\s*)?<\/foreignObject\s*>)/giu,
      (whole, attributes: string) => (ADOBE_EXTENSION.test(attributes) ? '' : whole),
    ),
  },
  {
    // Ignored by current browsers; carries an ICC profile as a non-image data: URL.
    label: 'removed <color-profile>',
    apply: (text) => text.replace(/<color-profile(?=[\s/>])[^<>]*(?:\/>|>[^<]*<\/color-profile\s*>)/giu, ''),
  },
  {
    // Links do nothing inside <img>. Only plain web, relative or #fragment links are unwrapped;
    // anything else (javascript:, data:, ...) is left in place and rejected.
    label: 'unwrapped <a> links',
    apply: (text: string): string => {
      const openings = [...text.matchAll(/<a((?:\s[^<>]*)?)>/giu)];
      if (openings.length === 0) return text;
      const targets = openings.map((match) => /(?:^|\s)(?:xlink:)?href\s*=\s*(?:"([^"]*)"|'([^']*)')/iu.exec(match[1] ?? ''));
      if (!targets.every((target) => target === null || /^(?:https?:\/\/|\/|\.|#|[\w-]+(?:\/[\w.-]+)*(?:\.[\w]+)?(?:[?#][^"'<>]*)?$)/iu.test((target[1] ?? target[2] ?? '').trim()))) {
        return text;
      }
      return text
        .replace(/<a((?:\s[^<>]*)?)>/giu, (_whole, attributes: string) =>
          `<g${attributes.replace(/\s(?:xlink:)?(?:href|target|title|show|actuate|role|arcrole)\s*=\s*(?:"[^"]*"|'[^']*')/giu, '')}>`)
        .replace(/<\/a\s*>/giu, '</g>');
    },
  },
  {
    // <img> never loads external images from inside an SVG, so these can never render.
    label: 'removed external <image> references',
    apply: (text) => text.replace(
      /<image(?=[\s/>])[^<>]*?\s(?:xlink:)?href\s*=\s*["'](?!data:|#)[^"']*["'][^<>]*?(?:\/>|>\s*<\/image\s*>)/giu,
      '',
    ),
  },
  {
    // Mislabelled embedded rasters (data:img/png). Relabelled only if the bytes match the type.
    label: 'fixed embedded image type',
    apply: (text) => text.replace(
      /(["'])data:(?!image\/(?:png|jpe?g|gif|webp|avif)[;,])[a-z0-9.+/-]*;base64,([A-Za-z0-9+/=\s]+)\1/giu,
      (whole, quote: string, payload: string) => {
        const type = rasterType(payload);
        return type === null ? whole : `${quote}data:${type};base64,${payload}${quote}`;
      },
    ),
  },
  {
    // <img> never loads external fonts, so @font-face rules pointing elsewhere can't apply.
    label: 'removed external @font-face rules',
    apply: (text) => text.replace(/<style((?:\s[^<>]*)?)>([\s\S]*?)<\/style\s*>/giu, (_whole, attributes: string, css: string) => {
      const kept = css.replace(/@font-face\s*\{[^{}]*\}/giu, (rule) =>
        [...rule.matchAll(/url\(\s*(["']?)([^"')]*)\1\s*\)/giu)].some((match) => !SAFE_DATA.test((match[2] ?? '').trim())) ? '' : rule);
      return `<style${attributes}>${kept}</style>`;
    }),
  },
];

function rasterType(base64: string): string | null {
  let head: string;
  try {
    head = atob(base64.replace(/\s+/gu, '').slice(0, 24));
  } catch {
    return null;
  }
  const code = (index: number): number => head.charCodeAt(index);
  if (code(0) === 0x89 && head.slice(1, 4) === 'PNG') return 'image/png';
  if (code(0) === 0xff && code(1) === 0xd8 && code(2) === 0xff) return 'image/jpeg';
  if (head.startsWith('GIF8')) return 'image/gif';
  if (head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP') return 'image/webp';
  return null;
}

type Decoded = { readonly text: string; readonly converted: boolean } | { readonly reason: string };

/** UTF-8 only in strict mode; when repairing, single-byte Latin encodings are converted. */
function decodeSvg(bytes: Uint8Array, convert: boolean): Decoded {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 256));
  const declaration = /^(?:\ufeff|\u00ef\u00bb\u00bf)?\s*<\?xml\b[^>]*\bencoding\s*=\s*["']([^"']*)["']/iu.exec(head);
  const encoding = declaration?.[1]?.trim().toLowerCase();
  if (encoding !== undefined && !/^(?:utf-?8|us-ascii)$/u.test(encoding)) {
    if (convert && /^(?:iso-8859-1|iso8859-1|latin-?1|windows-1252|cp1252)$/u.test(encoding)) {
      // Browsers treat ISO-8859-1 as windows-1252 (WHATWG Encoding), so decode the same way.
      const text = new TextDecoder('windows-1252').decode(bytes)
        .replace(/(<\?xml\b[^>]*\bencoding\s*=\s*)(["'])[^"']*\2/iu, '$1"UTF-8"');
      return { text, converted: true };
    }
    return { reason: `unsupported encoding "${declaration?.[1] ?? ''}"` };
  }
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\ufeff/u, ''), converted: false };
  } catch {
    return { reason: 'not valid UTF-8' };
  }
}

function checkText(text: string, depth: number): string | null {
  if (/<\?xml-stylesheet\b/iu.test(text)) return 'xml-stylesheet instruction';
  const entities = checkEntities(text);
  if (entities !== null) return entities;

  // Everything below also runs on the text with character references decoded, so encoded
  // markup (&#60;script&#62;) or &#106;avascript: can't slip through, and with comments removed,
  // so markup split by a comment (<scr<!-- -->ipt>) is caught too. Closing tags count as well.
  const decoded = decodeReferences(text);
  const uncommented = text.replace(/<!--[\s\S]*?-->/gu, '');
  for (const source of [text, decoded, uncommented, decodeReferences(uncommented)]) {
    // Element names can carry a namespace prefix (<x:script>).
    const element = ACTIVE_ELEMENT.exec(source);
    if (element?.[1] !== undefined) return `<${element[1].toLowerCase()}> element`;
    // Event handler attributes (onload=, onclick=, ...), including after `/` as in <svg/onload=...>.
    const handler = /[\s"'/](?:[a-z_][\w.-]*:)?(on[a-z]+)\s*=/iu.exec(source);
    if (handler?.[1] !== undefined) return `${handler[1].toLowerCase()} attribute`;
  }

  // Animations that rewrite links or handlers (<set attributeName="href" to="javascript:...">).
  if (/\battributename\s*=\s*["']?\s*(?:[a-z_][\w.-]*:)?(?:href|on[a-z]+)\b/iu.test(text)) return 'animated link or handler';

  // Remove whitespace too, so java&#x09;script: can't slip through.
  const compact = decoded.replace(/[\s\u0000-\u001f]+/gu, '').toLowerCase();
  for (const scheme of ['javascript:', 'vbscript:', 'livescript:']) {
    if (compact.includes(scheme)) return `${scheme} URL`;
  }
  if (compact.includes('@import')) return 'CSS @import';
  if (compact.includes('expression(')) return 'CSS expression()';

  // data: URLs may only hold rasters, fonts, or (in an href) a nested SVG that passes this check.
  const nestedSvg = new Set<string>();
  for (const match of decoded.matchAll(/(?:^|[\s"'/])(?:[a-z_][\w.-]*:)?(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/giu)) {
    const target = (match[1] ?? match[2] ?? match[3] ?? '').replace(/[\s\u0000-\u001f]+/gu, '');
    const lower = target.toLowerCase();
    if (lower === '' || lower.startsWith('#') || SAFE_DATA.test(lower)) continue;
    if (lower.startsWith('data:image/svg+xml')) {
      const problem = checkNestedSvg(target, depth);
      if (problem !== null) return problem;
      nestedSvg.add(lower);
      continue;
    }
    if (lower.startsWith('data:')) return `${/^data:[a-z0-9.+/-]*/u.exec(lower)?.[0] ?? 'data:'} URL`;
    return 'external reference';
  }
  for (const match of compact.matchAll(/data:[a-z0-9.+/-]*[;,][^"'()<>]*/gu)) {
    if (!SAFE_DATA.test(match[0]) && !nestedSvg.has(match[0])) return `${/^data:[a-z0-9.+/-]*/u.exec(match[0])?.[0] ?? 'data:'} URL`;
  }

  // CSS url() may point only inside the file or at embedded rasters and fonts.
  for (const match of compact.matchAll(/url\(([^)]*)\)/gu)) {
    const target = (match[1] ?? '').replace(/^["']|["']$/gu, '');
    if (!target.startsWith('#') && !SAFE_DATA.test(target)) return 'external CSS url()';
  }
  return null;
}

/** A nested SVG in an href is allowed only if it passes the same check (to a limited depth). */
function checkNestedSvg(url: string, depth: number): string | null {
  if (depth >= MAX_NESTING) return 'nested SVG too deep';
  const comma = url.indexOf(',');
  if (comma < 0) return 'malformed data: URL';
  const meta = url.slice(0, comma).toLowerCase();
  const payload = url.slice(comma + 1);
  let inner: string;
  try {
    inner = meta.endsWith(';base64')
      ? new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(atob(payload), (char) => char.charCodeAt(0)))
      : decodeURIComponent(payload);
  } catch {
    return 'malformed nested SVG';
  }
  const problem = checkText(inner, depth + 1);
  return problem === null ? null : `nested SVG: ${problem}`;
}

/**
 * Allows only simple internal entities whose values are plain text, as Adobe Illustrator emits
 * (<!ENTITY ns_flows "http://ns.adobe.com/Flows/1.0/">). Values without `<`, `&` or `%` can't
 * carry markup or reference other entities, so there's no hidden code and no expansion bomb.
 */
function checkEntities(text: string): string | null {
  const declarations = text.match(/<!ENTITY\b[^>]*>/giu) ?? [];
  if (declarations.length > MAX_ENTITIES) return 'too many entity declarations';
  for (const declaration of declarations) {
    if (!/^<!ENTITY\s+[a-z_][\w.-]*\s+(?:"[^"<&%]*"|'[^'<&%]*')\s*>$/iu.test(declaration)) {
      return 'entity declaration';
    }
  }
  return null;
}

const NAMED: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", colon: ':', tab: '\t', newline: '\n', sol: '/', lpar: '(', rpar: ')' };

function decodeReferences(text: string): string {
  // Repeat so double-encoded input (&amp;#106;) is decoded fully too.
  let current = text;
  for (let pass = 0; pass < 3; pass += 1) {
    const next = current.replace(/&(?:#x([0-9a-f]+)|#(\d+)|([a-z]+));?/giu, (whole, hex: string | undefined, dec: string | undefined, name: string | undefined) => {
      const point = hex !== undefined ? Number.parseInt(hex, 16) : dec !== undefined ? Number.parseInt(dec, 10) : Number.NaN;
      if (Number.isInteger(point)) return point >= 0 && point <= 0x10ffff ? String.fromCodePoint(point) : '';
      return name === undefined ? whole : (NAMED[name.toLowerCase()] ?? whole);
    });
    if (next === current) break;
    current = next;
  }
  return current;
}
