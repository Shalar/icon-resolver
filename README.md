# @diademwom/icon-resolver

Turns a Dashy-style icon string (`fa-rocket`, `mdi-alien`, `hl-plex`, `:rocket:`, …) into a typed
description of what to render. It renders nothing itself, has no framework or DOM dependency,
and never touches the network during `resolve()`.

It is built for apps where an admin types an icon string per item: every string is treated as
untrusted, bad strings return a fallback instead of throwing, and `explain()` tells the admin
UI why a fallback was used.

## Install

Published privately on Verdaccio for now. Point the scope at it in your app's `.npmrc`,
and keep the auth token in `~/.npmrc`:

```ini
@diademwom:registry=https://registry.example.invalid/
```

```sh
npm install @diademwom/icon-resolver
```

## Usage

```ts
import { IconResolver, getDefaultProviders, CustomProvider } from '@diademwom/icon-resolver';
import { loadMaterialDesignIcons } from '@diademwom/icon-resolver/mdi';

const resolver = new IconResolver({
  providers: [
    new CustomProvider((id) => uploads.urlFor(id)),
    ...getDefaultProviders(),
    await loadMaterialDesignIcons(),
  ],
  fallback: 'fa-circle-question',
});

resolver.resolve('mdi-alien');                // { kind: 'svg', body, viewBox }
resolver.resolve('favicon', { url: item.url }); // { kind: 'image', src: 'https://host/favicon.ico' }
resolver.explain('mdi-nope');                 // { icon, provider, usedFallback: true, reason: 'unknown-icon' }
```

Render each result kind like this, and you need no escaping rules of your own:

| kind | Render with |
|---|---|
| `font` | `<i class={className} aria-hidden="true">` (the app loads Font Awesome CSS or kit) |
| `svg` | `<svg viewBox={viewBox}>` with `body` as its inner markup (only from trusted packages or the local generator) |
| `image` | `<img src={src}>`. Never `<object>` or inline, since `<img>` blocks scripts inside SVG files. Try `fallbackSrc` on error |
| `text` | a text node |
| `none` | nothing |

## Icon strings and providers

| String | Provider | Result | Network |
|---|---|---|---|
| `fa-rocket`, `fas fa-rocket`, `fab fa-monero`, `fa-solid fa-rocket` | `FontAwesomeProvider` | font | none; the app loads the font |
| `mdi-alien` | `RemoteIconSetProvider({ set: 'mdi' })` (one cached SVG per icon), or `/mdi` → `loadMaterialDesignIcons()` (whole set, inline SVG) | image / svg | cached by the server / none |
| `si-portainer` | `RemoteIconSetProvider({ set: 'simple-icons' })`, or `/simple-icons` → `loadSimpleIcons()` | image / svg | cached by the server / none |
| `hl-adguard-home` | `DashboardIconsProvider` | image | browser → jsDelivr or your mirror |
| `sh-home-assistant` | `SelfHstProvider` | image | browser → jsDelivr or your mirror |
| `🚀`, `U+1F680`, `:rocket:` | `EmojiProvider` (`/emoji-shortcodes` for `:rocket:`) | text | none |
| `generative` | `GenerativeProvider` (seed from `context.seed` or URL host) | svg | none |
| `favicon`, `favicon-local` | `FaviconProvider` | image | the item's own site (directly, or grabbed by the server) |
| `favicon-google` … | `FaviconApiProvider({ enabled: [...] })` | image | browser → that third party |
| `custom:my-logo` | `CustomProvider(lookup)` | image | depends on the app |
| `maltrail.png`, `networking/monit.png` | `LocalImageProvider`, or `loadLocalImageProvider()` from `/server` | image | the app's own server |
| `https://…` | `DirectUrlProvider({ allowedHosts })` | image | browser → that host |

`getDefaultProviders()` includes only providers that need no data and contact no third party:
dashboard-icons, emoji (no shortcodes), favicon, Font Awesome Free, generative, and selfh.st.
Add everything else explicitly.

`hl-`/`sh-` mirrors: `new DashboardIconsProvider({ baseUrl: 'https://mirror.lan/dashboard-icons', format: 'svg', fallbackFormat: 'png' })`.
The mirror must use the upstream `<format>/<slug>.<format>` layout.

## Grab and cache (`/server`)

Image results that come from another site carry `remote: { key, sources, discoverFrom? }`.
Give the resolver a `cacheUrl` and those images point at your own route instead, so browsers
never contact jsDelivr, favicon APIs or the item's site:

```ts
const resolver = new IconResolver({
  providers: [...getDefaultProviders(), new RemoteIconSetProvider({ set: 'mdi' }), new RemoteIconSetProvider({ set: 'simple-icons' })],
  cacheUrl: (key) => `/icons/${key}`,   // e.g. /icons/hl/adguard-home, /icons/favicon/http_3anas.lan_3a5000
});
```

On the server, `IconFetcher` grabs each icon once and stores it:

```ts
import { IconFetcher, FileSystemIconStore, iconResponseHeaders } from '@diademwom/icon-resolver/server';

const fetcher = new IconFetcher({ store: new FileSystemIconStore('/data/icon-cache') });

// When an admin saves an item: grab now, and show problems in the admin form.
const result = await fetcher.warm(resolver.resolve(item.icon, { url: item.url }));
// { status: 'stored' | 'cached' | 'not-remote' | 'failed', key, sourceUrl?, errors?, keptStale?, cleaned? }

// Public route GET /icons/:namespace/:id. It only reads the store and never fetches.
const icon = await fetcher.get(`${namespace}/${id}`);
if (icon === null) return notFound();          // the app shows its fallback
return new Response(icon.body, { headers: iconResponseHeaders(icon) });
```

- **Favicons**: the fetcher reads the item page's `<link rel="icon">` / `apple-touch-icon` tags (SVG first, then the largest size), then tries `/favicon.ico`, `/favicon.svg`, `/favicon.png` and `/apple-touch-icon.png`.
- **mdi- / si-**: one SVG per icon from pinned jsDelivr packages, with the Iconify API as a second source. Nothing is bundled, and unknown names fail at `warm()` with both 404s listed. Through `<img>` the icon keeps its file colour; use a CSS mask to tint it.
- **Why warm and not fetch-on-miss**: the public route can't be used to make your server fetch arbitrary URLs. Re-run `warm()` on a schedule to refresh. Icons older than `maxAgeMs` (7 days by default) are fetched again, and `force: true` refetches now.
- **Limits**: every request and redirect hop goes through the URL guard and the host policy. The defaults are 8 s timeout, 1 MiB per icon, 512 KiB of HTML and 3 redirects. The type is detected from the bytes (PNG, JPEG, GIF, ICO, WebP, SVG), and anything else is rejected.
- **Host policy**: any http(s) host is allowed by default, private addresses included, because homelab services live there. Restrict with `hosts: { allow: [...], deny: [...], blockPrivate: true }`. `blockPrivate` also resolves hostnames through DNS.
- **SVG safety**: fetched SVGs are cached only if they contain nothing that could run code or load other resources: no `<script>`, `<foreignObject>`, `<iframe>`/`<embed>`/`<object>`, `on…=` handlers, `javascript:`/`vbscript:` URLs, links or `url()`s outside the file, `@import`, XSLT stylesheets or unsafe entities. Nested SVGs and `data:` images and fonts are allowed only if they pass the same rules. The check sees through encoded characters (`&#106;avascript:`), comments, namespace prefixes and declared encodings.
- **Export-tool leftovers are repaired, then checked again**: SVGs that already pass are stored byte for byte. For those that don't, the fetcher removes known harmless junk (empty `<script/>` tags, Illustrator `<foreignObject>` placeholders, comments, `<color-profile>`, dead external `<image>`s and remote `@font-face` rules that `<img>` never loads), unwraps plain `<a>` links, relabels mislabelled embedded PNGs, and converts Latin-1 to UTF-8. Then it runs the full check again, so a repair can never let something unsafe through. `warm()` lists what it repaired in `cleaned`. Turn this off with `cleanSvgJunk: false`.
- **Tested on 22,333 real icons** (every SVG in dashboard-icons, selfh.st, mdi and simple-icons): 22,308 pass untouched, 24 are repaired and render pixel-identically in Chromium, and 1 is rejected (an icon drawn entirely in HTML), which falls back to its PNG. A rejected file counts as a failed source, so `hl-`/`sh-` fall back to the PNG and the admin sees `SVG contains active content (<reason>)`.
- **Serving**: `iconResponseHeaders()` adds `Content-Security-Policy: sandbox` and `nosniff`, so a fetched SVG can't run scripts even when opened directly.
- **Failed refreshes keep the old copy**: only a fully downloaded, validated icon replaces a cached one. A 404, timeout, broken download or non-image leaves the old file in place and returns `failed` with `keptStale: true`. Network and content errors never make `warm()` reject; storage errors do.
- **Cache keys**: `<namespace>/<id>`, lowercase. Characters outside `[a-z0-9.-]` (including `_`, `:` and IPv6 brackets) are escaped reversibly as `_xx`, so different inputs can't collide or traverse paths. Favicon keys include the scheme and effective port (`favicon/https_3anas.lan_3a443`), direct URLs use SHA-256, and ids over 200 characters become `_h<sha256>`.
- **Storage**: `FileSystemIconStore`, `MemoryIconStore`, or implement `IconStore` (`get`/`put`) for S3 or a database.

## Local icon folder

Each app keeps its own icons folder. Set it in code, or with the `ICON_DIR` env var:

```ts
import { loadLocalImageProvider } from '@diademwom/icon-resolver/server';

const local = await loadLocalImageProvider({ baseUrl: '/item-icons', directory: config.iconDir }); // or ICON_DIR
const resolver = new IconResolver({ providers: [local.provider, ...getDefaultProviders()] });

// After an upload or delete (or on a timer):
const { ok, added, removed, error } = await local.refresh();
```

- If the folder is unset, missing or unreadable, startup throws `ConfigurationError` with a clear message.
- Pass `optional: true` to start anyway: every local name returns `unknown-icon`, `local.error` says why, and `refresh()` recovers once the folder exists.
- A failed `refresh()` keeps the previous file list. Unreadable sub-folders are skipped, and symlinks are ignored.

The folder is scanned at startup, up to four levels deep, for svg, png, jpg, webp, gif and ico files.
An admin who types a file that isn't there gets `unknown-icon`. The app serves the folder at `baseUrl` itself.

## Font Awesome Pro

Free styles (`fa-`, `fas`, `far`, `fab`, `fa-solid`, `fa-regular`, `fa-brands`) always work.
Pro styles (`fal`, `fat`, `fad`, `fass`, `fa-light`, `fa-sharp`, `fa-duotone`, `fa-kit`, …) need a
licence, which is a Font Awesome **Kit code** (10 hex characters, the same value Dashy calls `fontAwesomeKey`).

```ts
import { FontAwesomeProvider, readFontAwesomeLicense } from '@diademwom/icon-resolver';
import { fontAwesomeLicenseFromEnv } from '@diademwom/icon-resolver/server';

// From code, from process.env.FONTAWESOME_LICENSE, or from any env record (e.g. import.meta.env):
const fa = await FontAwesomeProvider.create({ license: fontAwesomeLicenseFromEnv() });
const fa2 = await FontAwesomeProvider.create({ license: readFontAwesomeLicense(import.meta.env, 'VITE_FONTAWESOME_LICENSE') });

fa.licenseStatus; // 'missing' | 'invalid' | 'unreachable' | 'valid'
fa.kitScriptUrl;  // load this <script> when Pro is enabled
```

`create()` checks the kit once, at startup, by requesting `https://kit.fontawesome.com/<code>.js`
(`verify: false` checks only the format). A missing, malformed, rejected or unreachable licence
gives a Free-only provider, and Pro strings return the fallback with reason `license-required`.
`resolve()` never contacts Font Awesome. To validate on the server and enable Pro in the browser,
send the browser `{ pro: true }` and build `new FontAwesomeProvider({ pro: true })` there.

Kit codes are embedded in web pages anyway, so they are not secret. Don't put a Font Awesome
*API token* or npm registry token here.

## Safety

- Slugs must match `^[a-z0-9]+(-[a-z0-9]+)*$`. Font Awesome class lists may contain only known style classes plus one `fa-<slug>`.
- Only `http:`/`https:` URLs are accepted, with no credentials, whitespace or backslashes. `javascript:`, `data:`, `file:` and malformed URLs are rejected everywhere.
- Direct URLs and third-party favicon APIs are off unless the app adds their providers.
- The `/server` fetcher fetches only during `warm()`, which the app calls. Fetched SVGs with active content are rejected, and cached icons are served with a sandboxing CSP. For SVGs your app accepts by upload, use `prepareSvg(bytes)` from `/server` (repair and check) or `findSvgActiveContent(bytes)` (check only).
- Input is limited to 256 characters by default (`maxLength`).
- SVG results come only from Iconify packages or the local generator, never from the icon string.
- Configuration mistakes throw `ConfigurationError`. Bad icon strings never throw.

## Bundle size (esbuild, minified / gzipped)

The core and each provider are 1–4 KB gzipped, and `getDefaultProviders()` with the resolver is 4.6 KB.
With grab-and-cache, `mdi-`/`si-` cost 1.2 KB (`RemoteIconSetProvider`), because no icon data ships.
The data sets load on demand: emoji shortcodes 15.8 KB, mdi **795 KB**, and simple-icons **1.9 MB**.
Use those only on the server, or where inline, tintable SVG is worth the size.
Run `npm run measure` to reproduce.

## Licences and attribution

| Source | Licence | Notes |
|---|---|---|
| Dashboard Icons (`hl-`) | Apache-2.0 | |
| selfh.st icons (`sh-`) | CC BY 4.0 | **Attribution required**: credit selfh.st/icons in your app |
| Material Design Icons (`mdi-`) | Apache-2.0 | |
| Simple Icons (`si-`) | CC0-1.0 | Brand trademarks still apply |
| emojibase-data | MIT | Shortcode data only |
| Font Awesome Free | Icons CC BY 4.0, fonts OFL, code MIT | Loaded by the app, not bundled |

Dashy (MIT) was used as a reference for behaviour only. No code was copied.

This package: MIT, © 2026 Shalar (see `LICENSE`).

## Development

```sh
npm run typecheck && npm run lint && npm test   # test builds dist/ first
npm run measure
```
